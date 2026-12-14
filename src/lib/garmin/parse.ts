import type { HealthPatch } from "@/lib/coros/parse";

type Rec = Record<string, unknown>;

function isRec(v: unknown): v is Rec {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function records(value: unknown, ...keys: string[]): Rec[] {
  if (Array.isArray(value)) return value.filter(isRec);
  if (!isRec(value)) return [];
  for (const key of keys) {
    const v = value[key];
    if (Array.isArray(v)) return v.filter(isRec);
    if (isRec(v)) return [v];
  }
  return [value];
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function firstNum(...values: unknown[]): number | null {
  for (const v of values) {
    const n = num(v);
    if (n !== null) return n;
  }
  return null;
}

function hours(sec: number | null): number | null {
  if (sec === null || sec <= 0) return null;
  return Math.round((sec / 3600) * 100) / 100;
}

function dayOf(rec: Rec): string | null {
  const d = rec.calendarDate ?? rec.date ?? rec.day ?? rec.summaryDate;
  const s = typeof d === "string" ? d.slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

/**
 * Garmin Personal API 的三种返回合并成 health_daily 的补丁。
 * 只认明确字段，遇到不认识的结构就跳过，不猜单位。
 */
export function mapGarminHealth(input: {
  summaries?: unknown;
  sleeps?: unknown;
  hrvs?: unknown;
}): { day: string; row: HealthPatch }[] {  const rows = new Map<string, HealthPatch>();
  const get = (day: string) => {
    const old = rows.get(day);
    if (old) return old;
    const fresh: HealthPatch = {};
    rows.set(day, fresh);
    return fresh;
  };

  for (const rec of records(input.summaries, "data", "summaries")) {
    const day = dayOf(rec);
    if (!day) continue;
    const movement = isRec(rec.movement) ? rec.movement : {};
    const stepsObj = isRec(movement.steps) ? movement.steps : null;
    const steps =
      firstNum(stepsObj?.value, typeof movement.steps === "number" ? movement.steps : null, rec.totalSteps) ?? null;
    const heart = isRec(rec.heartRate) ? rec.heartRate : {};
    const resting = firstNum(heart.restingValue, rec.restingHeartRate);
    const stressObj = isRec(rec.stress) ? rec.stress : {};
    const stress = firstNum(stressObj.avgLevel, rec.averageStressLevel);
    const load = firstNum(rec.trainingLoad, rec.training_load, rec.activityTrainingLoad);

    const row = get(day);
    if (steps !== null && steps >= 0) row.steps = Math.round(steps);
    if (resting !== null && resting >= 20 && resting <= 250) row.resting_hr = Math.round(resting);
    // Garmin 用 -1 / -2 表示“数据不足”
    if (stress !== null && stress >= 0 && stress <= 100) row.stress = Math.round(stress);
    if (load !== null && load >= 0) row.training_load = Math.round(load);
  }

  for (const rec of records(input.hrvs, "hrvSummaries", "data")) {
    const day = dayOf(rec);
    if (!day) continue;
    const nested = isRec(rec.hrvSummary) ? rec.hrvSummary : {};
    const hrv = firstNum(rec.lastNightAvg, nested.lastNightAvg, rec.averageHrv);
    if (hrv !== null && hrv > 0 && hrv <= 500) {
      get(day).hrv = Math.round(hrv);
    }
  }

  for (const outer of records(input.sleeps, "data", "sleepSummaries", "sleeps")) {
    const day = dayOf(outer);
    if (!day) continue;
    const dto = isRec(outer.dailySleepDTO) ? outer.dailySleepDTO : outer;
    const deep = num(dto.deepSleepSeconds);
    const rem = num(dto.remSleepSeconds);
    const light = num(dto.lightSleepSeconds);
    const total =
      firstNum(dto.sleepTimeSeconds, dto.totalSleepSeconds) ??
      (deep || rem || light ? (deep || 0) + (rem || 0) + (light || 0) : null);
    const row = get(day);
    const totalHours = hours(total);
    if (totalHours !== null) row.sleep_total = totalHours;
    const deepHours = hours(deep);
    const remHours = hours(rem);
    const lightHours = hours(light);
    if (deepHours !== null) row.sleep_deep = deepHours;
    if (remHours !== null) row.sleep_rem = remHours;
    if (lightHours !== null) row.sleep_light = lightHours;
  }

  return Array.from(rows.entries())
    .filter(([, row]) => Object.keys(row).length > 0)
    .map(([day, row]) => ({ day, row }))
    .sort((a, b) => (a.day < b.day ? -1 : 1));
}

export interface GarminActivityRow {
  external_id: string;
  day: string;
  type: string | null;
  name: string | null;
  duration_sec: number | null;
  distance_m: number | null;
  avg_hr: number | null;
  calories: number | null;
}

/** Garmin 运动记录 → activities 表；只取必要字段，按 garmin-<activityId> 去重。 */
export function mapGarminActivities(input: unknown): GarminActivityRow[] {
  const out: GarminActivityRow[] = [];
  for (const rec of records(input, "activities", "activityList", "data")) {
    const id = rec.activityId ?? rec.activityID;
    if (typeof id !== "string" && typeof id !== "number") continue;
    const started = String(rec.startTimeLocal ?? rec.startTimeGMT ?? "");
    const day = started.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;

    const at = rec.activityType;
    const type = isRec(at)
      ? typeof at.typeKey === "string"
        ? at.typeKey
        : null
      : typeof at === "string"
        ? at
        : null;
    const name =
      typeof rec.activityName === "string" && rec.activityName.trim()
        ? rec.activityName.trim().slice(0, 80)
        : null;
    const duration = firstNum(rec.duration, rec.elapsedDuration);
    const distance = num(rec.distance);
    const avgHr = num(rec.averageHR);
    const calories = num(rec.calories);

    out.push({
      external_id: `garmin-${id}`,
      day,
      type,
      name,
      duration_sec: duration !== null && duration > 0 ? Math.round(duration) : null,
      distance_m: distance !== null && distance > 0 ? Math.round(distance * 10) / 10 : null,
      avg_hr: avgHr !== null && avgHr > 0 ? Math.round(avgHr) : null,
      calories: calories !== null && calories > 0 ? Math.round(calories) : null,
    });
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : 1));
}
