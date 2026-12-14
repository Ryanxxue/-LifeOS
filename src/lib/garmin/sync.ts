import { addDays, today } from "@/lib/date";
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

export async function syncGarmin(
  baseUrl: string,
  token: string,
  days = 7,
): Promise<GarminSyncResult> {
  const n = Math.max(1, Math.min(31, Math.floor(days) || 7));
  const to = today();
  const from = addDays(to, -(n - 1));
  const debug: string[] = [`窗口 ${from} → ${to}（${n} 天）`];
  const issues: string[] = [];

  const [summaries, sleeps, hrvs, activities] = await Promise.allSettled([
    garminGet(baseUrl, token, "/usersummary-service/v2/dailysummaries", {
      startDate: from,
      endDate: to,
    }),
    garminGet(baseUrl, token, "/sleep-service/sleep/dailySleepSummariesByDate", {
      startDate: from,
      endDate: to,
    }),
    garminGet(baseUrl, token, `/hrv-service/hrv/daily/${from}/${to}`),
    garminGet(baseUrl, token, "/activitylist-service/activities/search/activities", {
      start: 0,
      limit: 100,
      startDate: from,
      endDate: to,
    }),
  ]);

  const settled = [
    ["日常汇总", summaries],
    ["睡眠", sleeps],
    ["HRV", hrvs],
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
    throw new Error(issues.join("；") || "Garmin 三个接口都失败了");
  }

  const health = mapGarminHealth({
    summaries: summaries.status === "fulfilled" ? summaries.value : null,
    sleeps: sleeps.status === "fulfilled" ? sleeps.value : null,
    hrvs: hrvs.status === "fulfilled" ? hrvs.value : null,
  });
  const activityRows =
    activities.status === "fulfilled" ? mapGarminActivities(activities.value) : [];

  debug.push(`合并出 ${health.length} 天身体数据、${activityRows.length} 条运动`);
  return { health, activities: activityRows, days: health.length, issues, debug };
}
