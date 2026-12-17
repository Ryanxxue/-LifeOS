/** 同步诊断日志的截断工具：诊断会写入数据库并下发，不能无限增长。 */

export function capText(value: unknown, max = 300): string {
  let s: string;
  if (typeof value === "string") {
    s = value;
  } else if (value instanceof Error) {
    s = value.message;
  } else {
    try {
      s = JSON.stringify(value) ?? String(value);
    } catch {
      s = String(value);
    }
  }
  return s.length > max ? s.slice(0, max) + "…" : s;
}

/** 保留最后 max 条（通常最新的在末尾），并把每条截到 maxLen。 */
export function capLines(value: unknown, max = 30, maxLen = 300): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-max).map((item) => capText(item, maxLen));
}

/** 保留最后 max 项，用于结构化告警等数组。 */
export function capItems<T>(value: T[] | null | undefined, max = 20): T[] {
  return Array.isArray(value) ? value.slice(-max) : [];
}
