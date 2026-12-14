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
};

/** Supabase 默认单次最多返回 1000 行，这里按 id 稳定分页取全。 */
export async function fetchAllRows<T>(
  supabase: Client,
  table: TableName,
  max: number,
): Promise<T[]> {
  const page = 1000;
  const rows: T[] = [];
  let from = 0;
  while (from < max) {
    const to = Math.min(from + page - 1, max - 1);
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
  return rows;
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
  const snap = loadSnapshot(userId);

  async function grab<T>(table: TableName, max: number, fallback: T): Promise<T> {
    try {
      return (await fetchAllRows<T>(supabase, table, max)) as T;
    } catch {
      warnings.push(table);
      if (!snap) return fallback;
      switch (table) {
        case "health_daily":
          return (snap.health ? Object.values(snap.health) : fallback) as T;
        case "app_kv":
          return (snap.kv
            ? Object.entries(snap.kv).map(([k, v]) => ({ k, v }))
            : fallback) as T;
        case "study_plans":
          return (snap.plans ?? fallback) as T;
        case "study_logs":
          return (snap.logs ?? fallback) as T;
        case "habits":
          return (snap.habits ?? fallback) as T;
        case "checkins":
          return (snap.checkins ?? fallback) as T;
        case "activities":
          return (snap.activities ?? fallback) as T;
        case "books":
          return (snap.books ?? fallback) as T;
        case "notes":
          return (snap.notes ?? fallback) as T;
        default:
          return fallback;
      }
    }
  }

  const [habits, checkins, healthRows, activities, books, notes, plans, logs, kvRows] =
    await Promise.all([
      grab<Habit[]>("habits", 500, []),
      grab<Checkin[]>("checkins", 8000, []),
      grab<HealthDay[]>("health_daily", 2000, []),
      grab<Activity[]>("activities", 3000, []),
      grab<LifeData["books"]>("books", 2000, []),
      grab<Note[]>("notes", 6000, []),
      grab<StudyPlan[]>("study_plans", 500, []),
      grab<StudyLog[]>("study_logs", 6000, []),
      grab<AppKv[]>("app_kv", 300, []),
    ]);

  const health: Record<string, HealthDay> = {};
  for (const row of healthRows) {
    const day = String(row.day).slice(0, 10);
    health[day] = normalizeHealth({ ...row, day });
  }

  const kv: Record<string, import("./types").Json> = {};
  for (const row of kvRows) kv[row.k] = row.v;

  const data: LifeData = {
    habits,
    checkins,
    health,
    activities: dedupeActivities(activities),
    books,
    notes,
    plans,
    logs,
    kv,
    loadedAt: new Date().toISOString(),
    offline: warnings.length > 0 && Boolean(snap),
    warnings,
  };

  if (warnings.length === 0) saveSnapshot(userId, data);
  return data;
}

/** 供「数据健康」展示：最近 N 天有多少天有身体数据。 */
export function countHealthDays(data: LifeData, days: string[]): number {
  return days.filter((d) => Boolean(data.health[d])).length;
}
