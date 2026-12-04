import type { Activity, Book, Habit, HealthDay, LifeData, Note, StudyPlan } from "./types";
import { addDays, parseDay, today, weekStart } from "./date";
import { pendingKey } from "./pending";
import { mean, pearson, pValue } from "./stats";

export function activeHabits(data: LifeData): Habit[] {
  return data.habits.filter((h) => !h.archived);
}

export function habitsForDay(data: LifeData, day: string): Habit[] {
  const end = parseDay(day).getTime() + 86399000;
  return data.habits.filter((h) => {
    const born = h.created_at ? new Date(h.created_at).getTime() : 0;
    if (born > end) return false;
    if (h.archived) {
      const gone = h.archived_at ? new Date(h.archived_at).getTime() : 0;
      if (gone <= end) return false;
    }
    return true;
  });
}

/** 打卡状态：本机队列（pending）优先于云端数据。 */
export function isDone(
  data: LifeData,
  pending: Record<string, boolean>,
  habitId: number,
  day: string,
): boolean {
  const key = pendingKey(habitId, day);
  if (key in pending) return pending[key];
  return data.checkins.some((c) => c.habit_id === habitId && c.day === day);
}

export function doneCount(
  data: LifeData,
  pending: Record<string, boolean>,
  day: string,
): number {
  return habitsForDay(data, day).reduce(
    (n, h) => n + (isDone(data, pending, h.id, day) ? 1 : 0),
    0,
  );
}

export function rateOfDay(
  data: LifeData,
  pending: Record<string, boolean>,
  day: string,
): number | null {
  const n = habitsForDay(data, day).length;
  return n ? doneCount(data, pending, day) / n : null;
}

export function hasCheckins(data: LifeData, day: string): boolean {
  return data.checkins.some((c) => c.day === day);
}

export function streak(data: LifeData, pending: Record<string, boolean>): number {
  let n = 0;
  let day = today();
  for (let i = 0; i < 400; i++) {
    const rate = rateOfDay(data, pending, day);
    if (rate === null) {
      day = addDays(day, -1);
      continue;
    }
    if (rate >= 1) {
      n++;
      day = addDays(day, -1);
    } else if (i === 0) {
      day = addDays(day, -1);
    } else {
      break;
    }
  }
  return n;
}

export function hasCoreHealth(h: HealthDay | undefined): boolean {
  return (
    !!h &&
    [h.sleep_total, h.hrv, h.resting_hr].some(
      (v) => v !== null && v !== undefined && Number(v) > 0,
    )
  );
}

/** 最近一个含睡眠/HRV/静息心率的日子；只有步数/压力/训练负荷不算。 */
export function latestHealthDay(data: LifeData, catchDays = 7): string | null {
  let day = today();
  for (let i = 0; i < catchDays; i++) {
    if (hasCoreHealth(data.health[day])) return day;
    day = addDays(day, -1);
  }
  return null;
}

export function habitStreak(
  data: LifeData,
  pending: Record<string, boolean>,
  habitId: number,
  max = 400,
): number {
  let day = today();
  if (!isDone(data, pending, habitId, day)) day = addDays(day, -1);
  let n = 0;
  for (let i = 0; i < max; i++) {
    if (isDone(data, pending, habitId, day)) {
      n++;
      day = addDays(day, -1);
    } else {
      break;
    }
  }
  return n;
}

export function activitiesForDay(data: LifeData, day: string): Activity[] {
  return data.activities.filter((a) => String(a.day).slice(0, 10) === day);
}

export function activeBooks(data: LifeData): Book[] {
  return data.books.filter((b) => !b.deleted_at);
}

export function activeNotes(data: LifeData): Note[] {
  return data.notes.filter((n) => !n.deleted_at);
}

export function activePlans(data: LifeData): StudyPlan[] {
  return data.plans.filter((p) => !p.archived && !p.deleted_at);
}

export function bookNotes(data: LifeData, bookId: number): Note[] {
  return data.notes.filter((n) => n.book_id === bookId && !n.deleted_at);
}

export function logsThisWeek(data: LifeData, planId?: number): number {
  const from = weekStart(today());
  return data.logs.filter(
    (l) =>
      String(l.day).slice(0, 10) >= from &&
      (planId === undefined || l.plan_id === planId),
  ).length;
}

export interface ReviewRow {
  k: string;
  cur: number | null;
  prev: number | null;
  fmt: (v: number | null) => string;
}

export function weekReview(
  data: LifeData,
  pending: Record<string, boolean>,
): ReviewRow[] {
  const ws = weekStart(today());
  const thisDays: string[] = [];
  for (let i = 0; i < 7; i++) {
    const k = addDays(ws, i);
    if (k <= today()) thisDays.push(k);
  }
  const prevDays = thisDays.map((k) => addDays(k, -7));

  const avgRate = (days: string[]) => {
    const v = days.map((d) => rateOfDay(data, pending, d)).filter((x): x is number => x !== null);
    return v.length ? mean(v) : null;
  };
  const avgSleep = (days: string[]) => {
    const v = days
      .map((d) => {
        const h = data.health[d];
        return h && h.sleep_total !== null ? Number(h.sleep_total) : null;
      })
      .filter((x): x is number => x !== null && isFinite(x));
    return v.length ? mean(v) : null;
  };
  const actN = (days: string[]) =>
    days.reduce((n, d) => n + activitiesForDay(data, d).length, 0);
  const logN = (days: string[]) =>
    data.logs.filter((l) => days.includes(String(l.day).slice(0, 10))).length;

  return [
    {
      k: "打卡完成率",
      cur: avgRate(thisDays),
      prev: avgRate(prevDays),
      fmt: (v) => (v === null ? "—" : `${Math.round(v * 100)}%`),
    },
    {
      k: "平均睡眠",
      cur: avgSleep(thisDays),
      prev: avgSleep(prevDays),
      fmt: (v) => (v === null ? "—" : `${v.toFixed(1)}h`),
    },
    { k: "运动次数", cur: actN(thisDays), prev: actN(prevDays), fmt: (v) => `${v ?? 0} 次` },
    { k: "学习记录", cur: logN(thisDays), prev: logN(prevDays), fmt: (v) => `${v ?? 0} 次` },
  ];
}

const CORR_FIELDS: [keyof HealthDay, string][] = [
  ["sleep_total", "睡眠时长"],
  ["hrv", "HRV"],
  ["resting_hr", "静息心率"],
  ["training_load", "训练负荷"],
  ["steps", "步数"],
  ["stress", "压力"],
];

export function factorInsights(
  data: LifeData,
  pending: Record<string, boolean>,
  days: string[],
) {
  return CORR_FIELDS.map(([field, label]) => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const d of days) {
      const h = data.health[d];
      if (!h || h[field] === null || h[field] === undefined) continue;
      const v = Number(h[field]);
      if (!isFinite(v)) continue;
      if (field === "sleep_total" && (v <= 0 || v > 16)) continue;
      const next = addDays(d, 1);
      const rate = rateOfDay(data, pending, next);
      if (rate === null || !hasCheckins(data, next)) continue;
      xs.push(v);
      ys.push(rate);
    }
    const r = xs.length >= 3 ? pearson(xs, ys) : null;
    return {
      field,
      label,
      n: xs.length,
      r,
      p: r === null ? null : pValue(r, xs.length),
    };
  }).sort((a, b) => Math.abs(b.r || 0) - Math.abs(a.r || 0));
}

export function avgHealth(data: LifeData, days: string[], field: keyof HealthDay) {
  const vals = days
    .map((d) => data.health[d]?.[field])
    .filter((v): v is number => v !== null && v !== undefined && isFinite(Number(v)))
    .map(Number);
  return vals.length ? mean(vals) : null;
}

export function seriesOf(
  days: string[],
  get: (day: string) => number | null,
): (number | null)[] {
  return days.map((d) => {
    const v = get(d);
    return v === null || !isFinite(v) ? null : v;
  });
}

const SPORT_ICONS = {
  run: "run",
  bike: "bike",
  swim: "swim",
  hike: "hike",
  walk: "walk",
  strength: "strength",
  yoga: "yoga",
  row: "row",
  sport: "sport",
} as const;

const SPORT_MAP: [RegExp, string, keyof typeof SPORT_ICONS][] = [
  [/run|jog|trail/i, "跑步", "run"],
  [/bike|cycl/i, "骑行", "bike"],
  [/swim/i, "游泳", "swim"],
  [/hike/i, "徒步", "hike"],
  [/walk/i, "步行", "walk"],
  [/strength|gym|weight/i, "力量", "strength"],
  [/yoga/i, "瑜伽", "yoga"],
  [/row/i, "划船", "row"],
];

export function sportName(a: Activity): string {
  if (a.name) return a.name;
  const t = String(a.type || "");
  for (const [re, name] of SPORT_MAP) if (re.test(t)) return name;
  return t || "运动";
}

export function sportIcon(a: Activity): (typeof SPORT_ICONS)[keyof typeof SPORT_ICONS] {
  const t = String(a.type || "") + " " + String(a.name || "");
  for (const [re, , icon] of SPORT_MAP) if (re.test(t)) return icon;
  return "sport";
}
