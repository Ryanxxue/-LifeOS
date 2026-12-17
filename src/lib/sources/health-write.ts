import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, HealthDay, Json } from "@/lib/types";
import { HEALTH_FIELDS, type HealthField } from "@/lib/health-api";

type Admin = SupabaseClient<Database>;

export interface HealthWriteRow {
  day: string;
  source: string;
  values: Partial<Record<HealthField, number | null>>;
}

/**
 * 来源优先级：手动 > Garmin > COROS > 外部 API。
 * 与数据库函数 public.health_source_rank 保持一致；比较是按字段进行的。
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

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 规范写入来源：小写、限长、只保留安全字符；空值回退 api。 */
export function normalizeWriteSource(source: string | null | undefined): string {
  const raw = String(source ?? "").trim().toLowerCase().slice(0, 32);
  const clean = raw.replace(/[^a-z0-9._+-]/g, "");
  return clean || "api";
}

/**
 * 清洗待写入的行：过滤非法日期、未知字段和非数字值，保留输入顺序。
 * 同一天多行不做合并——由 SQL 函数按字段来源优先级逐行合并。
 */
export function prepareHealthWriteRows(rows: HealthWriteRow[]): HealthWriteRow[] {
  const out: HealthWriteRow[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const day = String(row.day || "").slice(0, 10);
    if (!DAY_RE.test(day)) continue;

    const values: Partial<Record<HealthField, number | null>> = {};
    let count = 0;
    for (const field of HEALTH_FIELDS) {
      const v = row.values?.[field];
      if (v === undefined || v === null) continue;
      if (typeof v !== "number" || !Number.isFinite(v)) continue;
      values[field] = v;
      count++;
    }
    if (!count) continue;
    out.push({ day, source: normalizeWriteSource(row.source), values });
  }
  return out;
}

export const HEALTH_WRITE_CHUNK = 200;

export function chunkHealthRows<T>(rows: T[], size = HEALTH_WRITE_CHUNK): T[][] {
  if (size <= 0) return [rows];
  const chunks: T[][] = [];
  for (let i = 0; i < rows.length; i += size) {
    chunks.push(rows.slice(i, i + size));
  }
  return chunks;
}

/**
 * 统一健康数据写入：所有入口（外部 API、手动、Garmin/COROS 同步）都走这里。
 * 字段级合并（旧值保留、来源优先级、行锁）在数据库函数 merge_health_rows 里完成，
 * 避免「读旧行 → JS 合并 → 整行 upsert」在并发时互相覆盖。
 */
export async function writeHealthRows(
  admin: Admin,
  ownerId: string,
  rows: HealthWriteRow[],
): Promise<{ written: number; errors: string[]; saved: HealthDay[] }> {
  const prepared = prepareHealthWriteRows(rows);
  if (!prepared.length) return { written: 0, errors: [], saved: [] };

  const errors: string[] = [];
  const saved: HealthDay[] = [];
  let written = 0;

  for (const chunk of chunkHealthRows(prepared)) {
    const { data, error } = await admin.rpc("merge_health_rows", {
      p_owner_id: ownerId,
      p_rows: chunk as unknown as Json,
    });
    if (error) {
      errors.push(error.message);
      continue;
    }
    const out = (data ?? []) as unknown as HealthDay[];
    written += out.length;
    for (const row of out) saved.push(row);
  }
  return { written, errors, saved };
}
