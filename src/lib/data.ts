"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Activity,
  AppKv,
  Checkin,
  Database,
  Habit,
  HealthDay,
  LifeData,
  Note,
  StudyLog,
  StudyPlan,
} from "./types";
import { loadSnapshot, saveSnapshot } from "./snapshot";
import { dedupeActivities } from "./sources/merge";

type Client = SupabaseClient<Database>;
type TableName = keyof Database["public"]["Tables"];

export const TABLE_LABELS: Record<string, string> = {
  habits: "打卡项",
  checkins: "打卡记录",
  health_daily: "身体数据",
  activities: "运动记录",
  books: "书架",
  notes: "划线",
  study_plans: "学习计划",
  study_logs: "学习记录",
  app_kv: "同步状态",
  sync_state: "同步状态",
};

export interface FetchAllResult<T> {
  rows: T[];
  /** 超过 max 上限：只保留了较早的 max 行，更新的记录没有加载。 */
  truncated: boolean;
}

/**
 * Supabase 默认单次最多返回 1000 行，这里按 id 稳定分页取全。
 * 多取一行用来判断是否触顶，触顶时返回 truncated 让界面提示，而不是静默丢数据。
 */
export async function fetchAllRowsMeta<T>(
  supabase: Client,
  table: TableName,
  max: number,
): Promise<FetchAllResult<T>> {
  const page = 1000;
  const cap = Math.max(1, max) + 1;
  const rows: T[] = [];
  let from = 0;
  while (from < cap) {
    const to = Math.min(from + page - 1, cap - 1);
    const { data, error } = await supabase
      .from(table)
      // id 是 identity 列，所有表都有；按它排序分页不会重复/漏行。
      .select("*")
      .order("id", { ascending: true })
      .range(from, to);
    if (error) throw error;
    const got = (data ?? []) as unknown as T[];
    rows.push(...got);
    if (got.length < to - from + 1) break;
    from += page;
  }
  const truncated = rows.length > max;
  if (truncated) rows.length = max;
  return { rows, truncated };
}

export async function fetchAllRows<T>(
  supabase: Client,
  table: TableName,
  max: number,
): Promise<T[]> {
  return (await fetchAllRowsMeta<T>(supabase, table, max)).rows;
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}

function normalizeHealth(row: HealthDay): HealthDay {
  return {
    ...row,
    sleep_total: num(row.sleep_total),
    sleep_deep: num(row.sleep_deep),
    sleep_rem: num(row.sleep_rem),
    sleep_light: num(row.sleep_light),
    hrv: num(row.hrv),
    resting_hr: num(row.resting_hr),
    stress: num(row.stress),
    training_load: num(row.training_load),
    steps: num(row.steps),
  };
}

export async function fetchLifeData(
  supabase: Client,
  userId: string,
): Promise<LifeData> {
  const warnings: string[] = [];
  const truncated: string[] = [];
  const snap = loadSnapshot(userId);

  async function grab<T extends unknown[]>(
    table: TableName,
    max: number,
    fallback: T,
  ): Promise<{ rows: T; truncated: boolean }> {
    try {
      const res = await fetchAllRowsMeta<T[number]>(supabase, table, max);
      if (res.truncated) truncated.push(TABLE_LABELS[table] ?? table);
      return { rows: res.rows as T, truncated: res.truncated };
    } catch {
      warnings.push(TABLE_LABELS[table] ?? table);
      if (!snap) return { rows: fallback, truncated: false };
      let rows: unknown;
      switch (table) {
        case "health_daily":
          rows = snap.health ? Object.values(snap.health) : fallback;
          break;
        case "app_kv":
        case "sync_state":
          rows = snap.kv
            ? Object.entries(snap.kv).map(([k, v]) => ({ k, v }))
            : fallback;
          break;
        case "study_plans":
          rows = snap.plans ?? fallback;
          break;
        case "study_logs":
          rows = snap.logs ?? fallback;
          break;
        case "habits":
          rows = snap.habits ?? fallback;
          break;
        case "checkins":
          rows = snap.checkins ?? fallback;
          break;
        case "activities":
          rows = snap.activities ?? fallback;
          break;
        case "books":
          rows = snap.books ?? fallback;
          break;
        case "notes":
          rows = snap.notes ?? fallback;
          break;
        default:
          rows = fallback;
      }
      return { rows: rows as T, truncated: false };
    }
  }

  const [
    habitsR,
    checkinsR,
    healthR,
    activitiesR,
    booksR,
    notesR,
    plansR,
    logsR,
    kvR,
    syncR,
  ] = await Promise.all([
    grab<Habit[]>("habits", 500, []),
    grab<Checkin[]>("checkins", 8000, []),
    grab<HealthDay[]>("health_daily", 2000, []),
    grab<Activity[]>("activities", 3000, []),
    grab<LifeData["books"]>("books", 2000, []),
    grab<Note[]>("notes", 6000, []),
    grab<StudyPlan[]>("study_plans", 500, []),
    grab<StudyLog[]>("study_logs", 6000, []),
    grab<AppKv[]>("app_kv", 300, []),
    grab<AppKv[]>("sync_state", 50, []),
  ]);

  const health: Record<string, HealthDay> = {};
  for (const row of healthR.rows) {
    const day = String(row.day).slice(0, 10);
    health[day] = normalizeHealth({ ...row, day });
  }

  const kv: Record<string, import("./types").Json> = {};
  for (const row of kvR.rows) kv[row.k] = row.v;
  // sync_state 是新的服务端诊断来源，覆盖 app_kv 里的旧键；同步锁不下发客户端。
  for (const row of syncR.rows) {
    if (row.k === "sync_lock") continue;
    kv[row.k] = row.v;
  }

  const data: LifeData = {
    habits: habitsR.rows,
    checkins: checkinsR.rows,
    health,
    activities: dedupeActivities(activitiesR.rows),
    books: booksR.rows,
    notes: notesR.rows,
    plans: plansR.rows,
    logs: logsR.rows,
    kv,
    loadedAt: new Date().toISOString(),
    offline: warnings.length > 0 && Boolean(snap),
    warnings,
    truncated,
  };

  if (warnings.length === 0) saveSnapshot(userId, data);
  return data;
}

/** 供「数据健康」展示：最近 N 天有多少天有身体数据。 */
export function countHealthDays(data: LifeData, days: string[]): number {
  return days.filter((d) => Boolean(data.health[d])).length;
}
