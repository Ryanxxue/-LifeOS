import { addDays, todayInTimeZone } from "@/lib/date";
import type { HealthPatch } from "@/lib/coros/parse";
import { garminGet } from "./client";
import { isGarminAuthError } from "./auth";
import {
  mapGarminActivities,
  mapGarminHealth,
  type GarminActivityRow,
} from "./parse";

export interface GarminSyncResult {
  health: { day: string; row: HealthPatch }[];
  activities: GarminActivityRow[];
  days: number;
  issues: string[];
  debug: string[];
}

function windows(from: string, to: string, max: number): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  let start = from;
  while (start <= to) {
    const end = addDays(start, max - 1);
    out.push({ from: start, to: end < to ? end : to });
    start = addDays(end, 1);
  }
  return out;
}

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    const v = value as Record<string, unknown>;
    for (const key of ["activities", "activityList", "data"]) {
      if (Array.isArray(v[key])) return v[key];
    }
  }
  return [];
}

async function fetchActivities(
  baseUrl: string,
  token: string,
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let page = 0; page < 5; page++) {
    const value = await garminGet(
      baseUrl,
      token,
      "/activitylist-service/activities/search/activities",
      { start: page * 100, limit: 100, startDate: from, endDate: to },
      signal,
    );
    const rows = asArray(value);
    out.push(...rows);
    if (rows.length < 100) break;
  }
  return out;
}

async function fetchRange(
  baseUrl: string,
  token: string,
  from: string,
  to: string,
  max: number,
  path: (w: { from: string; to: string }) => string,
  signal?: AbortSignal,
): Promise<{ values: unknown[]; errors: string[] }> {
  const chunks = windows(from, to, max);
  const results = await Promise.allSettled(
    chunks.map((w) => garminGet(baseUrl, token, path(w), undefined, signal)),
  );
  const values: unknown[] = [];
  const errors: string[] = [];
  results.forEach((r) => {
    if (r.status === "rejected") {
      if (isGarminAuthError(r.reason)) throw r.reason;
      errors.push(r.reason instanceof Error ? r.reason.message : String(r.reason));
    } else {
      values.push(r.value);
    }
  });
  return { values, errors };
}

function mergeHealth(rows: { day: string; row: HealthPatch }[]) {
  const map = new Map<string, HealthPatch>();
  for (const item of rows) {
    const old = map.get(item.day);
    map.set(item.day, old ? { ...old, ...item.row } : item.row);
  }
  return Array.from(map.entries())
    .filter(([, row]) => Object.keys(row).length > 0)
    .map(([day, row]) => ({ day, row }))
    .sort((a, b) => (a.day < b.day ? -1 : 1));
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}超时`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export async function syncGarmin(
  baseUrl: string,
  token: string,
  days = 7,
  endDay?: string,
  signal?: AbortSignal,
): Promise<GarminSyncResult> {
  const n = Math.max(1, Math.min(366, Math.floor(days) || 7));
  const to =
    endDay && /^\d{4}-\d{2}-\d{2}$/.test(endDay) ? endDay : todayInTimeZone();
  const from = addDays(to, -(n - 1));
  const debug: string[] = [`窗口 ${from} → ${to}（${n} 天）`];
  const issues: string[] = [];

  const [summaries, sleepRange, hrvRange, activities] = await Promise.allSettled([
    garminGet(baseUrl, token, "/usersummary-service/v2/dailysummaries", {
      startDate: from,
      endDate: to,
    }, signal),
    fetchRange(
      baseUrl,
      token,
      from,
      to,
      31,
      (w) => `/sleep-service/sleep/dailySleepSummariesByDate?startDate=${w.from}&endDate=${w.to}`,
      signal,
    ),
    fetchRange(baseUrl, token, from, to, 31, (w) => `/hrv-service/hrv/daily/${w.from}/${w.to}`, signal),
    withTimeout(fetchActivities(baseUrl, token, from, to, signal), 15_000, "Garmin 运动"),
  ]);

  const settled = [
    ["日常汇总", summaries],
    ["睡眠", sleepRange],
    ["HRV", hrvRange],
    ["运动", activities],
  ] as const;

  for (const [name, r] of settled) {
    if (r.status === "rejected") {
      const reason = r.reason;
      if (isGarminAuthError(reason)) throw reason;
      const msg = reason instanceof Error ? reason.message : String(reason);
      issues.push(`${name}：${msg}`);
      debug.push(`${name}: 失败 ${msg}`);
    } else {
      debug.push(`${name}: 已拉取`);
    }
  }

  if (settled.every(([, r]) => r.status === "rejected")) {
    throw new Error(issues.join("；") || "Garmin 接口都失败了");
  }

  const healthRows: { day: string; row: HealthPatch }[] = [];
  if (summaries.status === "fulfilled") {
    healthRows.push(...mapGarminHealth({ summaries: summaries.value }));
  }
  if (sleepRange.status === "fulfilled") {
    for (const value of sleepRange.value.values) {
      healthRows.push(...mapGarminHealth({ sleeps: value }));
    }
    issues.push(...sleepRange.value.errors);
  }
  if (hrvRange.status === "fulfilled") {
    for (const value of hrvRange.value.values) {
      healthRows.push(...mapGarminHealth({ hrvs: value }));
    }
    issues.push(...hrvRange.value.errors);
  }

  const health = mergeHealth(healthRows);
  const activityRows =
    activities.status === "fulfilled" ? mapGarminActivities(activities.value) : [];

  debug.push(`合并出 ${health.length} 天身体数据、${activityRows.length} 条运动`);
  return { health, activities: activityRows, days: health.length, issues, debug };
}
