import type { Activity, HealthDay } from "@/lib/types";

export type HealthPatch = Partial<
  Pick<
    HealthDay,
    | "sleep_total"
    | "sleep_deep"
    | "sleep_rem"
    | "sleep_light"
    | "hrv"
    | "resting_hr"
    | "stress"
    | "training_load"
    | "steps"
  >
>;

export interface ParsedActivity {
  external_id: string;
  day: string;
  name: string | null;
  type: string | null;
  duration_sec?: number;
  distance_m?: number;
  avg_hr?: number;
  calories?: number;
}

export interface Issue {
  tool: string;
  field: string;
  reason: string;
  sample: string;
  count: number;
}

export interface ParseOutcome {
  health: { day: string; row: HealthPatch }[];
  activities: ParsedActivity[];
  issues: Issue[];
}

export const READ_TOOLS: Record<string, "daily" | "sleepOverview" | "hrv" | "rhr" | "stress" | "load" | "sport"> = {
  queryDailyHealthData: "daily",
  querySleepOverview: "sleepOverview",
  querySleepHrv: "hrv",
  queryRestingHeartRate: "rhr",
  queryStressLevel: "stress",
  queryTrainingLoadAssessment: "load",
  querySportRecords: "sport",
};

function num(s: string | null | undefined): number | null {
  if (s === null || s === undefined || s === "") return null;
  const n = Number(String(s).replace(/,/g, "").trim());
  return isFinite(n) ? n : null;
}

function minutesOf(s: string | null | undefined): number | null {
  if (s === null || s === undefined) return null;
  const str = String(s);
  const h = /(\d+(?:\.\d+)?)\s*h(?:our)?s?/i.exec(str);
  const m =
    /(\d+(?:\.\d+)?)\s*(?:min(?:ute)?s?|m)\b/i.exec(str);
  if (!h && !m) return num(str);
  return (h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0);
}

function clockSeconds(s: string | null): number | null {
  if (!s) return null;
  const parts = String(s).trim().split(":").map(Number);
  if (!parts.length || parts.some((x) => !isFinite(x))) return null;
  let sec = 0;
  for (const x of parts) sec = sec * 60 + x;
  return sec;
}

export function isoDay(s: string | null | undefined): string | null {
  const t = String(s || "").trim();
  const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(t);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function compactDay(s: string): string {
  return String(s).replace(/-/g, "");
}

function hours(min: number): number {
  return Math.round(min / 6) / 10;
}

function inRange(v: number | null, lo: number, hi: number): v is number {
  return v !== null && isFinite(v) && v >= lo && v <= hi;
}

function grab(re: RegExp, text: string): string | null {
  const m = re.exec(text);
  return m ? m[1] : null;
}

function issueBucket() {
  const m = new Map<string, Issue>();
  return {
    add(tool: string, field: string, reason: string, sample = "") {
      const k = `${tool}|${field}|${reason}`;
      const cur = m.get(k);
      if (cur) cur.count++;
      else m.set(k, { tool, field, reason, sample, count: 1 });
    },
    list() {
      return Array.from(m.values());
    },
  };
}

/* ---------------- 文本报告解析（COROS 官方 MCP 目前返回纯文本） ---------------- */

function parseDailyHealth(text: string, issues: ReturnType<typeof issueBucket>) {
  const out: { day: string; row: HealthPatch }[] = [];
  const re = /---\s*(\d{8})\s*---/g;
  const marks: { day: string; start: number; headLen: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    marks.push({ day: isoDay(m[1]) || "", start: re.lastIndex, headLen: m[0].length });
  }
  for (let i = 0; i < marks.length; i++) {
    const stop =
      i + 1 < marks.length ? marks[i + 1].start - marks[i + 1].headLen : text.length;
    const block = text.slice(marks[i].start, stop);
    const row: HealthPatch = {};
    const steps = num(grab(/Steps:\s*([\d,]+)/, block));
    if (inRange(steps, 0, 100000)) row.steps = Math.round(steps);
    const stress = num(grab(/Stress:\s*Avg\s*([\d,]+)/, block));
    if (inRange(stress, 0, 100)) row.stress = Math.round(stress);
    const total = minutesOf(grab(/\bTotal:\s*([^|\n]+)/i, block));
    if (inRange(total, 120, 840)) row.sleep_total = hours(total);
    const deep = minutesOf(grab(/\bDeep:\s*([^|\n]+)/i, block));
    if (inRange(deep, 0, 840)) row.sleep_deep = hours(deep);
    const light = minutesOf(grab(/\bLight:\s*([^|\n]+)/i, block));
    if (inRange(light, 0, 840)) row.sleep_light = hours(light);
    const rem = minutesOf(grab(/\bREM:\s*([^|\n]+)/i, block));
    if (inRange(rem, 0, 840)) row.sleep_rem = hours(rem);
    if (marks[i].day && Object.keys(row).length) out.push({ day: marks[i].day, row });
    else if (marks[i].day) {
      issues.add("queryDailyHealthData", "(整条)", "该日报告没有可识别字段", marks[i].day);
    }
  }
  return out;
}

function parseSleepOverview(text: string) {
  const out: { day: string; row: HealthPatch }[] = [];
  for (const b of String(text).split(/\n\s*\n/)) {
    const dm = /^\s*(\d{4}-\d{2}-\d{2})\s*$/m.exec(b);
    if (!dm) continue;
    const main = minutesOf(grab(/Main Sleep \(asleep\):\s*([^\n]+)/, b));
    const daily = minutesOf(grab(/Daily Sleep:\s*([^\n]+)/, b));
    const total = inRange(main, 120, 840) ? main : inRange(daily, 120, 840) ? daily : null;
    if (total === null) continue;
    const row: HealthPatch = { sleep_total: hours(total) };
    const ratios: [keyof HealthPatch, RegExp][] = [
      ["sleep_deep", /Deep Sleep Ratio:\s*(\d+)\s*%/i],
      ["sleep_light", /Light Sleep Ratio:\s*(\d+)\s*%/i],
      ["sleep_rem", /REM Ratio:\s*(\d+)\s*%/i],
    ];
    for (const [key, re] of ratios) {
      const p = num(grab(re, b));
      if (inRange(p, 0, 100)) row[key] = hours((total * p) / 100);
    }
    out.push({ day: dm[1], row });
  }
  return out;
}

function parseDailyPairs(
  text: string,
  re: RegExp,
  key: keyof HealthPatch,
  lo: number,
  hi: number,
) {
  const out: { day: string; row: HealthPatch }[] = [];
  const rx = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  let m: RegExpExecArray | null;
  while ((m = rx.exec(String(text)))) {
    const day = isoDay(m[1]);
    const v = num(m[2]);
    if (day && inRange(v, lo, hi)) {
      const row: HealthPatch = {};
      (row as Record<string, number>)[key] = Math.round(v);
      out.push({ day, row });
    }
  }
  return out;
}

function parseHrv(text: string) {
  const seg = String(text).split(/Sleep HRV Time Series/i)[0];
  return parseDailyPairs(seg, /(\d{4}-\d{2}-\d{2}):\s*\n\s*HRV Avg:\s*(\d+(?:\.\d+)?)\s*ms/i, "hrv", 1, 300);
}

function parseRestingHr(text: string) {
  return parseDailyPairs(text, /(\d{4}-\d{2}-\d{2}):\s*(\d+)\s*bpm/i, "resting_hr", 25, 120);
}

function parseStress(text: string) {
  return parseDailyPairs(text, /(\d{4}-\d{2}-\d{2}):\s*\n\s*Average Stress:\s*(\d+)/i, "stress", 0, 100);
}

function parseLoad(text: string) {
  const out: { day: string; row: HealthPatch }[] = [];
  for (const b of String(text).split(/\n\s*\n/)) {
    const dm = /^\s*(\d{4}-\d{2}-\d{2})\s*$/m.exec(b);
    const v = num(grab(/Short-Term Load:\s*(\d+)/, b));
    const day = dm ? isoDay(dm[1]) : null;
    if (day && inRange(v, 0, 1000)) {
      out.push({ day, row: { training_load: Math.round(v) } });
    }
  }
  return out;
}

function parseSportRecords(text: string): ParsedActivity[] {
  const out: ParsedActivity[] = [];
  const re = /^\s*\d+\.\s*(.+?)\s+—\s+(\d{4}-\d{2}-\d{2})\s*$/gm;
  const marks: { name: string; day: string; start: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    marks.push({ name: m[1].trim(), day: m[2], start: re.lastIndex });
  }
  for (let i = 0; i < marks.length; i++) {
    const b = text.slice(marks[i].start, i + 1 < marks.length ? marks[i + 1].start : text.length);
    const ext = grab(/LabelId:\s*(\S+)/, b);
    const row: ParsedActivity = {
      external_id: ext || `${marks[i].day}|${marks[i].name}`,
      day: marks[i].day,
      name: marks[i].name,
      type: grab(/SportType:\s*(\S+)/, b) || null,
    };
    const dur = clockSeconds(grab(/Duration:\s*([^\s|]+)/, b));
    if (inRange(dur, 60, 86400)) row.duration_sec = Math.round(dur);
    const km = num(grab(/Distance:\s*([\d.,]+)\s*km/i, b));
    if (inRange(km, 0, 1000)) row.distance_m = Math.round(km * 1000);
    const hr = num(grab(/Avg HR:\s*(\d+)\s*bpm/i, b));
    if (inRange(hr, 25, 250)) row.avg_hr = Math.round(hr);
    const kcal = num(grab(/Calories:\s*([\d,]+)\s*kcal/i, b));
    if (inRange(kcal, 0, 20000)) row.calories = Math.round(kcal);
    out.push(row);
  }
  return out;
}

/* ---------------- 结构化 JSON 兼容（官方若改回 JSON 仍可用） ---------------- */

const UNIT_ALIAS: Record<string, string> = {
  s: "s", sec: "s", secs: "s", second: "s", seconds: "s",
  min: "min", mins: "min", minute: "min", minutes: "min",
  h: "h", hr: "h", hour: "h", hours: "h",
  ms: "ms", millisecond: "ms", milliseconds: "ms",
};
const TIME_FACTOR: Record<string, { min: number; sec: number }> = {
  s: { min: 1 / 60, sec: 1 },
  min: { min: 1, sec: 60 },
  h: { min: 60, sec: 3600 },
  ms: { min: 1 / 60000, sec: 0.001 },
};
const DIST_ALIAS: Record<string, string> = {
  m: "m", meter: "m", meters: "m",
  km: "km", kilometer: "km", kilometers: "km",
  mi: "mi", mile: "mi",
};
const DIST_FACTOR: Record<string, number> = { m: 1, km: 1000, mi: 1609.34 };

interface FieldDef {
  key: string;
  target: "min" | "sec" | "m" | "raw";
  unit: string;
  min: number;
  max: number;
  paths: string[];
}

const SCHEMAS: Record<string, FieldDef[]> = {
  sleep: [
    { key: "sleep_total", target: "min", unit: "s", min: 120, max: 840, paths: ["sleepDuration", "totalSleepTime", "totalSleep", "sleepTime"] },
    { key: "sleep_deep", target: "min", unit: "s", min: 0, max: 840, paths: ["deepSleepDuration", "deepSleep", "sleepDeep"] },
    { key: "sleep_rem", target: "min", unit: "s", min: 0, max: 840, paths: ["remSleepDuration", "remSleep", "sleepRem"] },
    { key: "sleep_light", target: "min", unit: "s", min: 0, max: 840, paths: ["lightSleepDuration", "lightSleep", "sleepLight"] },
  ],
  health: [
    { key: "hrv", target: "raw", unit: "ms", min: 1, max: 300, paths: ["hrv", "hrvValue", "avgHrv", "rmssd", "sdnn"] },
    { key: "resting_hr", target: "raw", unit: "bpm", min: 25, max: 120, paths: ["restingHeartRate", "resting_hr", "restHr", "rhr"] },
    { key: "stress", target: "raw", unit: "score", min: 0, max: 100, paths: ["stress", "stressValue", "avgStress", "stressLevel"] },
    { key: "training_load", target: "raw", unit: "score", min: 0, max: 1000, paths: ["trainingLoad", "load", "exerciseLoad", "tss"] },
    { key: "steps", target: "raw", unit: "count", min: 0, max: 100000, paths: ["steps", "step", "totalSteps", "stepCount"] },
  ],
  activity: [
    { key: "duration_sec", target: "sec", unit: "s", min: 60, max: 86400, paths: ["duration", "durationSeconds", "totalTime", "workoutTime"] },
    { key: "distance_m", target: "m", unit: "m", min: 0, max: 1000000, paths: ["distance", "distanceMeter", "totalDistance"] },
    { key: "avg_hr", target: "raw", unit: "bpm", min: 25, max: 250, paths: ["avgHeartRate", "avgHr"] },
    { key: "calories", target: "raw", unit: "kcal", min: 0, max: 20000, paths: ["calorie", "calories", "kcal"] },
  ],
};

const DATE_PATHS = ["date", "day", "sleepDate", "happenDay", "startTime", "timestamp"];

function getByPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    const rec = cur as Record<string, unknown>;
    const key = Object.keys(rec).find((k) => k.toLowerCase() === part.toLowerCase());
    if (key === undefined) return undefined;
    cur = rec[key];
  }
  return cur;
}

function readField(item: unknown, def: FieldDef) {
  for (const path of def.paths) {
    const v = getByPath(item, path);
    if (v === null || v === undefined || v === "") continue;
    const n = Number(v);
    if (isFinite(n)) return n;
  }
  return null;
}

function resolveUnit(item: unknown, def: FieldDef) {
  if (def.target === "raw") return def.unit;
  const paths = def.target === "m" ? ["distanceUnit", "unit", "units"] : ["timeUnit", "sleepUnit", "durationUnit", "unit", "units"];
  for (const p of paths) {
    const v = getByPath(item, p);
    if (v === null || v === undefined || v === "") continue;
    const t = String(v).trim().toLowerCase();
    const u = def.target === "m" ? DIST_ALIAS[t] : UNIT_ALIAS[t];
    return u || null;
  }
  return def.unit;
}

function convert(v: number, unit: string, def: FieldDef): number | null {
  if (def.target === "raw") return v;
  if (def.target === "m") {
    const f = DIST_FACTOR[unit];
    return f ? v * f : null;
  }
  const f = TIME_FACTOR[unit];
  return f ? v * f[def.target] : null;
}

export function mapJsonItem(
  category: "sleep" | "health" | "activity",
  item: unknown,
  tool: string,
  bucket: ReturnType<typeof issueBucket>,
): { day: string | null; row: Record<string, number | string | null> } | null {
  if (!item || typeof item !== "object") return null;
  const row: Record<string, number | string | null> = {};
  let mapped = 0;
  for (const def of SCHEMAS[category]) {
    const raw = readField(item, def);
    if (raw === null) continue;
    const unit = resolveUnit(item, def);
    if (!unit) {
      bucket.add(tool, def.key, "单位不在白名单，已跳过", String(raw));
      continue;
    }
    const val = convert(raw, unit, def);
    if (val === null || !isFinite(val) || val < def.min || val > def.max) {
      bucket.add(tool, def.key, `取值 ${raw} 超出合理区间 ${def.min}–${def.max}`, def.paths[0]);
      continue;
    }
    row[def.key] = Math.round(val);
    mapped++;
  }
  if (!mapped) return null;
  if (category !== "activity") {
    for (const k of ["sleep_total", "sleep_deep", "sleep_rem", "sleep_light"]) {
      if (typeof row[k] === "number") row[k] = Math.round((row[k] as number) / 6) / 10;
    }
  }
  let day: string | null = null;
  for (const p of DATE_PATHS) {
    day = isoDay(String(getByPath(item, p) ?? ""));
    if (day) break;
  }
  return { day, row };
}

/** 把一个工具的报告文本解析成可写入的行。 */
export function parseCorosText(tool: string, text: string): ParseOutcome {
  const bucket = issueBucket();
  const kind = READ_TOOLS[tool];
  const health: { day: string; row: HealthPatch }[] = [];
  let activities: ParsedActivity[] = [];

  switch (kind) {
    case "daily":
      health.push(...parseDailyHealth(text, bucket));
      break;
    case "sleepOverview":
      health.push(...parseSleepOverview(text));
      break;
    case "hrv":
      health.push(...parseHrv(text));
      break;
    case "rhr":
      health.push(...parseRestingHr(text));
      break;
    case "stress":
      health.push(...parseStress(text));
      break;
    case "load":
      health.push(...parseLoad(text));
      break;
    case "sport":
      activities = parseSportRecords(text);
      break;
  }

  return { health, activities, issues: bucket.list() };
}

export function mapCorosJson(
  tool: string,
  value: unknown,
  fallbackDay: string,
): ParseOutcome {
  const bucket = issueBucket();
  const health: { day: string; row: HealthPatch }[] = [];
  const activities: ParsedActivity[] = [];
  const jsonCategory: Record<string, "sleep" | "health" | "activity"> = {
    queryDailyHealthData: "health",
    querySleepOverview: "sleep",
    querySleepHrv: "health",
    queryRestingHeartRate: "health",
    queryStressLevel: "health",
    queryTrainingLoadAssessment: "health",
    querySportRecords: "activity",
  };
  const category = jsonCategory[tool];
  if (!category) return { health, activities, issues: bucket.list() };

  const v = value as Record<string, unknown> | unknown[] | null;
  const arr: unknown[] = Array.isArray(v)
    ? v
    : v && Array.isArray((v as Record<string, unknown>).data)
      ? ((v as Record<string, unknown>).data as unknown[])
      : v && Array.isArray((v as Record<string, unknown>).items)
        ? ((v as Record<string, unknown>).items as unknown[])
        : [v];

  let cnt = 0;
  for (const item of arr) {
    const mm = mapJsonItem(category, item, tool, bucket);
    if (!mm) continue;
    const day = mm.day || fallbackDay;
    if (category === "activity") {
      const it = item as Record<string, unknown>;
      activities.push({
        external_id: String(it.id || it.activityId || it.labelId || `${day}|${cnt}`),
        day,
        name: (it.name as string) || (it.title as string) || null,
        type: (it.type as string) || (it.sportType as string) || null,
        ...mm.row,
      });
    } else {
      health.push({ day, row: mm.row as HealthPatch });
    }
    cnt++;
  }
  return { health, activities, issues: bucket.list() };
}

export function mergeHealthMap(
  map: Record<string, HealthPatch>,
  entries: { day: string; row: HealthPatch }[],
  fillOnly = false,
) {
  for (const e of entries) {
    const cur = (map[e.day] = map[e.day] || {});
    for (const [k, v] of Object.entries(e.row)) {
      if (v === undefined || v === null) continue;
      if (!fillOnly || cur[k as keyof HealthPatch] === undefined) {
        (cur as Record<string, unknown>)[k] = v;
      }
    }
  }
}

export type ActivityRow = Partial<Activity> & {
  external_id: string;
  day: string;
};
