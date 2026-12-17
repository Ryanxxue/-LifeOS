-- LifeOS · 0002：字段级健康来源 + 服务端同步状态
-- 依赖 0001_init.sql。整段执行，可重复运行。
--
-- 1) health_daily.field_sources：每个字段实际采用的来源，覆盖优先级按「字段」比较：
--       manual(5) > garmin(4)/garmin+coros(4) > coros(3) > 其他/api(1)
--    旧行按原来的行级 source 回填。
-- 2) merge_health_rows()：把按字段合并 + upsert 收进单事务行锁里，避免并发写丢字段。
--    只授权给 service_role（security definer，绕过 RLS）。
-- 3) sync_state：同步锁与诊断状态从客户端可读写的 app_kv 迁出，客户端只读。

-- ============================================================
-- 1. field_sources 列 + 回填
-- ============================================================

alter table public.health_daily
  add column if not exists field_sources jsonb not null default '{}'::jsonb;

comment on column public.health_daily.field_sources is
  '字段 → 实际来源（manual/garmin/coros/api…）；字段级覆盖优先级据此判断';

update public.health_daily h
set field_sources = s.built
from (
  select
    id,
    jsonb_strip_nulls(
      jsonb_build_object(
        'sleep_total',  case when sleep_total  is not null then source end,
        'sleep_deep',   case when sleep_deep   is not null then source end,
        'sleep_rem',    case when sleep_rem    is not null then source end,
        'sleep_light',  case when sleep_light  is not null then source end,
        'hrv',          case when hrv          is not null then source end,
        'resting_hr',   case when resting_hr   is not null then source end,
        'stress',       case when stress       is not null then source end,
        'training_load',case when training_load is not null then source end,
        'steps',        case when steps        is not null then source end
      )
    ) as built
  from public.health_daily
  where field_sources = '{}'::jsonb
) s
where h.id = s.id
  and h.field_sources = '{}'::jsonb;

-- ============================================================
-- 2. 来源优先级 + 事务化合并写入
-- ============================================================

create or replace function public.health_source_rank(p_source text)
returns integer
language sql
immutable
as $$
  select case lower(coalesce(p_source, ''))
    when 'manual' then 5
    when 'garmin' then 4
    when 'garmin+coros' then 4
    when 'coros' then 3
    else 1
  end
$$;

-- p_rows: [{ "day": "YYYY-MM-DD", "source": "garmin", "values": { "hrv": 45, ... } }]
-- 同一字段：值为空可补；来源优先级 >= 旧来源的可覆盖；低优先级不能覆盖高优先级非空值。
-- 每行用 SELECT ... FOR UPDATE 串行化；返回最终写入/命中的 health_daily 行。
create or replace function public.merge_health_rows(p_owner_id uuid, p_rows jsonb)
returns setof public.health_daily
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_fields constant text[] := array[
    'sleep_total', 'sleep_deep', 'sleep_rem', 'sleep_light',
    'hrv', 'resting_hr', 'stress', 'training_load', 'steps'
  ];
  r jsonb;
  v_day date;
  v_src text;
  v_vals jsonb;
  v_field text;
  v_in jsonb;
  v_cur_null boolean;
  v_sources jsonb;
  v_row public.health_daily;
  v_new public.health_daily;
  v_summary text;
  v_try integer;
  v_done boolean;
  v_emit boolean;
begin
  if p_owner_id is null then
    raise exception 'merge_health_rows: owner_id required';
  end if;

  for r in
    select value from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb))
  loop
    if jsonb_typeof(r) <> 'object' then
      continue;
    end if;

    if coalesce(r ->> 'day', '') !~ '^\d{4}-\d{2}-\d{2}$' then
      continue;
    end if;
    v_day := (r ->> 'day')::date;
    v_src := left(lower(coalesce(nullif(r ->> 'source', ''), 'api')), 32);
    v_vals := case
      when jsonb_typeof(r -> 'values') = 'object' then r -> 'values'
      else '{}'::jsonb
    end;

    v_emit := false;
    v_new := null;

    for v_try in 1..3 loop
      v_done := false;
      v_new := null;

      select * into v_row
        from public.health_daily
       where owner_id = p_owner_id
         and day = v_day
       for update;

      if found then
        v_new := v_row;
        v_sources := coalesce(v_row.field_sources, '{}'::jsonb);
        foreach v_field in array c_fields loop
          v_in := v_vals -> v_field;
          if v_in is null or jsonb_typeof(v_in) = 'null' then
            continue;
          end if;
          if jsonb_typeof(v_in) not in ('number', 'string') then
            continue;
          end if;

          v_cur_null := (to_jsonb(v_row) ->> v_field) is null;
          if v_cur_null
             or public.health_source_rank(v_src) >=
                public.health_source_rank(coalesce(v_sources ->> v_field, v_row.source))
          then
            v_new := jsonb_populate_record(v_new, jsonb_build_object(v_field, v_in));
            v_sources := jsonb_set(v_sources, array[v_field], to_jsonb(v_src), true);
          end if;
        end loop;

        select string_agg(x, '+' order by public.health_source_rank(x) desc, x)
          into v_summary
          from (select distinct value as x from jsonb_each_text(v_sources)) t;
        v_summary := coalesce(v_summary, v_src);

        if v_new is distinct from v_row or v_summary is distinct from v_row.source then
          update public.health_daily
             set sleep_total = v_new.sleep_total,
                 sleep_deep = v_new.sleep_deep,
                 sleep_rem = v_new.sleep_rem,
                 sleep_light = v_new.sleep_light,
                 hrv = v_new.hrv,
                 resting_hr = v_new.resting_hr,
                 stress = v_new.stress,
                 training_load = v_new.training_load,
                 steps = v_new.steps,
                 source = v_summary,
                 field_sources = v_sources
           where id = v_row.id
          returning * into v_new;
        end if;

        v_done := true;
      else
        -- 还没有这天的行：尝试插入；并发插入撞唯一键时重试，下一轮会走上面的锁行更新。
        begin
          v_new := jsonb_populate_record(
            null::public.health_daily,
            jsonb_build_object('owner_id', p_owner_id, 'day', v_day)
          );
          v_sources := '{}'::jsonb;
          foreach v_field in array c_fields loop
            v_in := v_vals -> v_field;
            if v_in is null or jsonb_typeof(v_in) = 'null' then
              continue;
            end if;
            if jsonb_typeof(v_in) not in ('number', 'string') then
              continue;
            end if;
            v_new := jsonb_populate_record(v_new, jsonb_build_object(v_field, v_in));
            v_sources := jsonb_set(v_sources, array[v_field], to_jsonb(v_src), true);
          end loop;

          if v_sources <> '{}'::jsonb then
            select string_agg(x, '+' order by public.health_source_rank(x) desc, x)
              into v_summary
              from (select distinct value as x from jsonb_each_text(v_sources)) t;

            insert into public.health_daily (
              owner_id, day,
              sleep_total, sleep_deep, sleep_rem, sleep_light,
              hrv, resting_hr, stress, training_load, steps,
              source, field_sources
            ) values (
              v_new.owner_id, v_new.day,
              v_new.sleep_total, v_new.sleep_deep, v_new.sleep_rem, v_new.sleep_light,
              v_new.hrv, v_new.resting_hr, v_new.stress, v_new.training_load, v_new.steps,
              v_summary, v_sources
            )
            returning * into v_new;

            v_done := true;
          else
            v_new := null;
          end if;
        exception when unique_violation then
          v_done := false;
          v_new := null;
          if v_try = 3 then
            raise;
          end if;
        end;
      end if;

      if v_done then
        v_emit := true;
        exit;
      end if;
    end loop;

    if v_emit then
      return next v_new;
    end if;
  end loop;

  return;
end;
$$;

revoke all on function public.merge_health_rows(uuid, jsonb) from public;
revoke all on function public.merge_health_rows(uuid, jsonb) from anon;
revoke all on function public.merge_health_rows(uuid, jsonb) from authenticated;
grant execute on function public.merge_health_rows(uuid, jsonb) to service_role;

-- ============================================================
-- 3. sync_state：服务端同步锁 / 诊断（客户端只读，不能写）
-- ============================================================

create table if not exists public.sync_state (
  id         bigint generated always as identity primary key,
  owner_id   uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  k          text        not null,
  v          jsonb       not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint sync_state_owner_k_key unique (owner_id, k)
);
create index if not exists sync_state_owner_idx on public.sync_state (owner_id);

alter table public.sync_state enable row level security;

drop policy if exists sync_state_read on public.sync_state;
create policy sync_state_read on public.sync_state for select to authenticated
  using (owner_id = (select auth.uid()));

grant select on public.sync_state to authenticated;
grant select, insert, update, delete on public.sync_state to service_role;
grant usage, select on sequence public.sync_state_id_seq to authenticated;
grant usage, select on sequence public.sync_state_id_seq to service_role;

drop trigger if exists sync_state_touch on public.sync_state;
create trigger sync_state_touch before update on public.sync_state
  for each row execute function public.touch_updated_at();

comment on table public.sync_state is
  '服务端同步锁与诊断（service_role 写，authenticated 只读；sync_lock 不下发客户端）';
