import type { HealthPatch } from "@/lib/coros/parse";

export const MERGE_FIELDS = [
  "sleep_total",
  "sleep_deep",
  "sleep_rem",
  "sleep_light",
  "hrv",
  "resting_hr",
  "stress",
  "training_load",
  "steps",
] as const;

export type HealthSourceRow = { day: string; row: HealthPatch };

export interface MergedHealthRow {
  day: string;
  row: HealthPatch;
  source: "garmin" | "coros" | "garmin+coros";
}

/** Garmin 的 0 / 异常小值通常是「没测到」，不能拿来覆盖 COROS 的有效值。 */
export function garminFieldUsable(field: keyof HealthPatch, value: number): boolean {
  switch (field) {
    case "sleep_total":
      return value >= 0.5 && value <= 24;
    case "sleep_deep":
    case "sleep_rem":
    case "sleep_light":
      return value >= 0.05 && value <= 24;
    case "hrv":
      return value > 0 && value <= 500;
    case "resting_hr":
      return value >= 20 && value <= 250;
    case "stress":
      return value >= 0 && value <= 100;
    case "training_load":
      return value >= 0;
    case "steps":
      return value > 0;
    default:
      return true;
  }
}

const SOURCE_LABELS: Record<string, string> = {
  manual: "手动",
  garmin: "Garmin",
  coros: "COROS",
  api: "外部 API",
  "health-api": "外部 API",
};

/** 行级 `source` 现在可能是字段级来源的组合（如 manual+garmin+coros）。 */
export function sourceLabel(source: string | null | undefined): string {
  const raw = String(source || "").trim();
  if (!raw) return "";
  return raw
    .split("+")
    .map((part) => SOURCE_LABELS[part.toLowerCase()] ?? part)
    .join(" + ");
}

/**
 * 同一天按字段合并：Garmin 有值优先，COROS 只补 Garmin 没有的字段。
 * source 记录实际用到了哪些源，避免把 COROS 补的字段标成 Garmin。
 */
export function mergeHealthSources(
  garmin: HealthSourceRow[],
  coros: HealthSourceRow[],
): MergedHealthRow[] {
  const byDay = new Map<string, { garmin?: HealthPatch; coros?: HealthPatch }>();
  const bucket = (day: string) => {
    const old = byDay.get(day);
    if (old) return old;
    const fresh: { garmin?: HealthPatch; coros?: HealthPatch } = {};
    byDay.set(day, fresh);
    return fresh;
  };

  for (const item of garmin) bucket(item.day).garmin = item.row;
  for (const item of coros) bucket(item.day).coros = item.row;

  const out: MergedHealthRow[] = [];
  for (const [day, both] of byDay) {
    const row: HealthPatch = {};
    let usedGarmin = false;
    let usedCoros = false;

    for (const field of MERGE_FIELDS) {
      const g = both.garmin?.[field];
      if (g !== undefined && g !== null && garminFieldUsable(field, g)) {
        row[field] = g;
        usedGarmin = true;
        continue;
      }
      const c = both.coros?.[field];
      if (c !== undefined && c !== null) {
        row[field] = c;
        usedCoros = true;
      }
    }

    if (!Object.keys(row).length) continue;
    out.push({
      day,
      row,
      source: usedGarmin && usedCoros ? "garmin+coros" : usedGarmin ? "garmin" : "coros",
    });
  }

  return out.sort((a, b) => (a.day < b.day ? -1 : 1));
}

export function activityKind(type: string | null | undefined): string {
  const t = String(type || "").toLowerCase();
  if (/run|jog|treadmill/.test(t)) return "run";
  if (/bike|cycl/.test(t)) return "bike";
  if (/swim/.test(t)) return "swim";
  if (/walk/.test(t)) return "walk";
  if (/hik/.test(t)) return "hike";
  if (/strength|weight|gym/.test(t)) return "strength";
  if (/yoga/.test(t)) return "yoga";
  if (/row/.test(t)) return "row";
  return t || "other";
}

/** 同一天、同一类运动、时长接近 → 视为同一场（Garmin 优先保留）。 */
export function isSameActivity(
  a: { day: string; type?: string | null; duration_sec?: number | null },
  b: { day: string; type?: string | null; duration_sec?: number | null },
): boolean {
  if (a.day !== b.day) return false;
  if (activityKind(a.type) !== activityKind(b.type)) return false;
  const da = a.duration_sec ?? null;
  const db = b.duration_sec ?? null;
  if (da === null || db === null) return true;
  return Math.abs(da - db) <= Math.max(300, Math.min(da, db) * 0.1);
}

/**
 * 读取时去重：Garmin 记录优先，隐藏与之重复的 COROS 记录。
 * 不在写入时物理删除，避免误删；旧数据仍完整保留。
 */
export function dedupeActivities<
  T extends {
    external_id: string;
    day: string;
    type?: string | null;
    duration_sec?: number | null;
  },
>(rows: T[]): T[] {
  const garmin = rows.filter((r) => r.external_id.startsWith("garmin-"));
  if (!garmin.length) return rows;
  return rows.filter(
    (r) =>
      r.external_id.startsWith("garmin-") ||
      !garmin.some((g) => isSameActivity(g, r)),
  );
}
