import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, HealthDay } from "@/lib/types";
import { HEALTH_FIELDS, type HealthField } from "@/lib/health-api";

type Admin = SupabaseClient<Database>;

export interface HealthWriteRow {
  day: string;
  source: string;
  values: Partial<Record<HealthField, number | null>>;
}

/**
 * 来源优先级：手动 > Garmin > COROS > 外部 API。
 * 低优先级来源不能覆盖高优先级来源已经写入的字段。
 */
export const SOURCE_RANK: Record<string, number> = {
  manual: 5,
  garmin: 4,
  "garmin+coros": 4,
  coros: 3,
  api: 1,
  "health-api": 1,
};

export function sourceRank(source: string | null | undefined): number {
  return SOURCE_RANK[String(source || "").toLowerCase()] ?? 1;
}

/**
 * 统一健康数据写入：读旧行、按来源优先级合并字段、再 upsert。
 * 外部 API、客户端手动写入、Garmin/COROS 同步都走这里。
 */
export async function writeHealthRows(
  admin: Admin,
  ownerId: string,
  rows: HealthWriteRow[],
): Promise<{ written: number; errors: string[]; saved: HealthDay[] }> {
  if (!rows.length) return { written: 0, errors: [], saved: [] };

  const existing = new Map<string, HealthDay>();
  const days = Array.from(new Set(rows.map((r) => r.day)));
  for (let i = 0; i < days.length; i += 100) {
    const chunk = days.slice(i, i + 100);
    const { data, error } = await admin
      .from("health_daily")
      .select("*")
      .eq("owner_id", ownerId)
      .in("day", chunk);
    if (error) return { written: 0, errors: [error.message], saved: [] };
    for (const row of data ?? []) existing.set(row.day, row);
  }

  const merged = rows.map((row) => {
    const old = existing.get(row.day);
    const oldRank = sourceRank(old?.source);
    const newRank = sourceRank(row.source);
    const values: Record<string, number | null> = {};

    for (const field of HEALTH_FIELDS) {
      const incoming = row.values[field];
      const current = old?.[field] ?? null;
      values[field] =
        incoming !== undefined && incoming !== null
          ? current === null || newRank >= oldRank
            ? incoming
            : current
          : current;
    }

    return {
      owner_id: ownerId,
      day: row.day,
      ...values,
      source: old && oldRank > newRank ? old.source : row.source,
    };
  });

  const errors: string[] = [];
  const saved: HealthDay[] = [];
  let written = 0;
  for (let i = 0; i < merged.length; i += 200) {
    const chunk = merged.slice(i, i + 200);
    const { data, error } = await admin
      .from("health_daily")
      .upsert(chunk, { onConflict: "owner_id,day" })
      .select();
    if (error) {
      errors.push(error.message);
    } else {
      written += chunk.length;
      for (const row of data ?? []) saved.push(row as HealthDay);
    }
  }
  return { written, errors, saved };
}
