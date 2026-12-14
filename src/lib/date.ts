export const WK = ["日", "一", "二", "三", "四", "五", "六"];

export function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** 本地时区的 YYYY-MM-DD（不要用 toISOString，会跨天）。 */
export function dayKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function today(): string {
  return dayKey(new Date());
}

/** 按指定时区取“今天”，用于服务端同步窗口；默认 Asia/Shanghai。 */
export function todayInTimeZone(tz = process.env.APP_TIMEZONE || "Asia/Shanghai"): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const get = (type: "year" | "month" | "day") =>
      parts.find((p) => p.type === type)?.value || "";
    const value = `${get("year")}-${get("month")}-${get("day")}`;
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : today();
  } catch {
    return today();
  }
}

/** 用用户/部署时区算「今天」，避免 Vercel UTC 把中国早上的同步算成昨天。 */
export function parseDay(day: string): Date {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(day: string | Date, n: number): string {
  const d = typeof day === "string" ? parseDay(day) : new Date(day);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

export function addMonths(day: string | Date, n: number): Date {
  const d = typeof day === "string" ? parseDay(day) : new Date(day);
  return new Date(d.getFullYear(), d.getMonth() + n, 1);
}

export function monthKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86400000);
}

/** 「12月3日」 */
export function fmtCN(day: string): string {
  const d = parseDay(day);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

/** 「12月3日 周三」 */
export function fmtCNWeek(day: string): string {
  const d = parseDay(day);
  return `${d.getMonth() + 1}月${d.getDate()}日 周${WK[d.getDay()]}`;
}

export function fmtClock(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtDate(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** 月视图：按周（周日开头）补齐前后空位。 */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = new Date(year, month - 1, 1);
  const startPad = first.getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const cells: (string | null)[] = [];
  for (let i = 0; i < startPad; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(fmtDate(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function weekStart(day: string): string {
  const d = parseDay(day);
  return addDays(day, -d.getDay());
}

export function lastDays(n: number, end: string = today()): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(addDays(end, -i));
  return out;
}

export function duration(sec: number | null | undefined): string {
  if (!sec || sec <= 0) return "";
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} 分钟`;
  return `${Math.floor(m / 60)} 小时 ${m % 60} 分`;
}
