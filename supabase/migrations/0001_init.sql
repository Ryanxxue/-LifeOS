-- LifeOS · Supabase 初始化迁移
-- 在 Supabase SQL Editor 里整段执行，或 `supabase db push`。
-- 约定：所有业务表都有 owner_id uuid default auth.uid()，RLS 只授予 authenticated；
--      删除一律软删除（deleted_at / archived），历史统计不会被删除项改写。

-- ============================================================
-- 1. 表
-- ============================================================

create table if not exists public.habits (
  id          bigint generated always as identity primary key,
  owner_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  name        text        not null,
  icon        text        not null default 'circle',
  color       text        not null default '#0A84FF',
  target      text        not null default '每天',
  sort_order  integer     not null default 0,
  archived    boolean     not null default false,
  created_at  timestamptz not null default now(),
  archived_at timestamptz
);
create index if not exists habits_owner_idx on public.habits (owner_id, sort_order);

create table if not exists public.checkins (
  id         bigint generated always as identity primary key,
  owner_id   uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  habit_id   bigint      not null references public.habits(id) on delete cascade,
  day        date        not null,
  note       text,
  created_at timestamptz not null default now(),
  constraint checkins_owner_habit_day_key unique (owner_id, habit_id, day)
);
create index if not exists checkins_owner_day_idx on public.checkins (owner_id, day);

create table if not exists public.health_daily (
  id            bigint generated always as identity primary key,
  owner_id      uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  day           date        not null,
  sleep_total   numeric,
  sleep_deep    numeric,
  sleep_rem     numeric,
  sleep_light   numeric,
  hrv           integer,
  resting_hr    integer,
  stress        integer,
  training_load integer,
  steps         integer,
  source        text        not null default 'coros',
  updated_at    timestamptz not null default now(),
  constraint health_daily_owner_day_key unique (owner_id, day)
);

create table if not exists public.activities (
  id           bigint generated always as identity primary key,
  owner_id     uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  external_id  text        not null,
  day          date        not null,
  type         text,
  name         text,
  duration_sec integer,
  distance_m   numeric,
  avg_hr       integer,
  calories     integer,
  created_at   timestamptz not null default now(),
  constraint activities_owner_external_key unique (owner_id, external_id)
);
create index if not exists activities_owner_day_idx on public.activities (owner_id, day desc);

create table if not exists public.books (
  id          bigint generated always as identity primary key,
  owner_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  title       text        not null,
  author      text,
  status      text        not null default 'reading',
  progress    integer     not null default 0,
  total_pages integer,
  cover_a     text,
  cover_b     text,
  source      text        not null default 'manual',
  external_id text,
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  constraint books_status_check check (status in ('reading', 'done')),
  constraint books_progress_check check (progress between 0 and 100)
);
create unique index if not exists books_owner_ext_key
  on public.books (owner_id, external_id)
  where external_id is not null and deleted_at is null;
create unique index if not exists books_owner_title_key
  on public.books (owner_id, lower(btrim(title)))
  where deleted_at is null;

create table if not exists public.notes (
  id          bigint generated always as identity primary key,
  owner_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  book_id     bigint      not null references public.books(id) on delete cascade,
  chapter     text,
  content     text        not null,
  page        integer,
  external_id text,
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists notes_book_idx on public.notes (owner_id, book_id);
create unique index if not exists notes_dedupe_idx
  on public.notes (owner_id, book_id, md5(content))
  where deleted_at is null;

create table if not exists public.study_plans (
  id              bigint generated always as identity primary key,
  owner_id        uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  title           text        not null,
  target_per_week integer     not null default 3,
  total_weeks     integer,
  sort_order      integer     not null default 0,
  archived        boolean     not null default false,
  created_at      timestamptz not null default now(),
  deleted_at      timestamptz
);

create table if not exists public.study_logs (
  id         bigint generated always as identity primary key,
  owner_id   uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  plan_id    bigint      not null references public.study_plans(id) on delete cascade,
  day        date        not null,
  note       text,
  created_at timestamptz not null default now()
);
create unique index if not exists study_logs_dedupe_idx on public.study_logs (owner_id, plan_id, day);
create index if not exists study_logs_plan_idx on public.study_logs (owner_id, plan_id, day);

-- 客户端可读写的轻量 KV：同步诊断、上次导出时间等。不要放令牌 / API Key。
create table if not exists public.app_kv (
  id         bigint generated always as identity primary key,
  owner_id   uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  k          text        not null,
  v          jsonb       not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint app_kv_owner_k_key unique (owner_id, k)
);

-- 服务端专用：COROS / 微信读书凭据。开启 RLS 且不建任何策略，
-- 只有 service_role（服务端 API Route）能读写，浏览器拿不到。
create table if not exists public.integration_secrets (
  owner_id   uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  provider   text        not null,
  data       jsonb       not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (owner_id, provider)
);

-- ============================================================
-- 2. updated_at 触发器
-- ============================================================

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists health_daily_touch on public.health_daily;
create trigger health_daily_touch before update on public.health_daily
  for each row execute function public.touch_updated_at();

drop trigger if exists app_kv_touch on public.app_kv;
create trigger app_kv_touch before update on public.app_kv
  for each row execute function public.touch_updated_at();

drop trigger if exists integration_secrets_touch on public.integration_secrets;
create trigger integration_secrets_touch before update on public.integration_secrets
  for each row execute function public.touch_updated_at();

-- ============================================================
-- 3. RLS：只授予 authenticated，匿名请求一律拒绝
-- ============================================================

alter table public.habits              enable row level security;
alter table public.checkins            enable row level security;
alter table public.health_daily        enable row level security;
alter table public.activities          enable row level security;
alter table public.books               enable row level security;
alter table public.notes               enable row level security;
alter table public.study_plans         enable row level security;
alter table public.study_logs          enable row level security;
alter table public.app_kv              enable row level security;
alter table public.integration_secrets enable row level security;

drop policy if exists habits_owner on public.habits;
create policy habits_owner on public.habits for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists checkins_owner on public.checkins;
create policy checkins_owner on public.checkins for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists health_daily_owner on public.health_daily;
create policy health_daily_owner on public.health_daily for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists activities_owner on public.activities;
create policy activities_owner on public.activities for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists books_owner on public.books;
create policy books_owner on public.books for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists notes_owner on public.notes;
create policy notes_owner on public.notes for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists study_plans_owner on public.study_plans;
create policy study_plans_owner on public.study_plans for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists study_logs_owner on public.study_logs;
create policy study_logs_owner on public.study_logs for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists app_kv_owner on public.app_kv;
create policy app_kv_owner on public.app_kv for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- integration_secrets 不建策略：service_role 绕过 RLS，anon/authenticated 无权限。

-- ============================================================
-- 4. 便利视图（可选，方便排查；不暴露给 anon）
-- ============================================================
-- 无需额外视图。需要时在 SQL Editor 里查 public.*。

comment on table public.integration_secrets is '服务端专用凭据：COROS OAuth token、微信读书 API Key。无 RLS 策略，仅 service_role 可访问。';

-- ============================================================
-- 5. 表 / 序列权限
-- Supabase 项目不一定自动给 public 下的新表授权；缺了会直接 403
-- （permission denied for table habits），与 RLS 无关。
-- 只授权 authenticated；anon 保持无权限，RLS 再按 owner_id 过滤。
-- ============================================================

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- 服务端 API Route 用 service_role 读写 integration_secrets / 身体数据；
-- 它绕过 RLS，但仍需要表级权限。
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
