import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Json } from "./types";

export const HEALTH_FIELDS = [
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

export type HealthField = (typeof HEALTH_FIELDS)[number];

const INTEGER_FIELDS = new Set<HealthField>([
  "hrv",
  "resting_hr",
  "stress",
  "training_load",
  "steps",
]);

export const HEALTH_RANGES: Record<
  HealthField,
  { min: number; max: number; label: string }
> = {
  sleep_total: { min: 0, max: 24, label: "总睡眠（小时）" },
  sleep_deep: { min: 0, max: 24, label: "深睡（小时）" },
  sleep_rem: { min: 0, max: 24, label: "REM（小时）" },
  sleep_light: { min: 0, max: 24, label: "浅睡（小时）" },
  hrv: { min: 0, max: 500, label: "HRV（ms）" },
  resting_hr: { min: 20, max: 250, label: "静息心率（bpm）" },
  stress: { min: 0, max: 100, label: "压力（0–100）" },
  training_load: { min: 0, max: 5000, label: "训练负荷" },
  steps: { min: 0, max: 200000, label: "步数" },
};

export type HealthInputRow = { day: string } & Partial<Record<HealthField, number>>;

const PRIVILEGED_SOURCES = new Set(["manual", "garmin", "garmin+coros", "coros"]);

/**
 * 外部接口自报的 source 只能是低优先级来源。
 * 特权来源（manual/garmin/coros）由服务端入口决定，调用方冒充时统一落回 api。
 */
export function externalHealthSource(raw: unknown): string {
  const s = String(raw ?? "").trim().toLowerCase().slice(0, 32);
  if (!s || PRIVILEGED_SOURCES.has(s)) return "api";
  const clean = s.replace(/[^a-z0-9._+-]/g, "").slice(0, 32);
  return clean || "api";
}

export interface ParsedHealth {
  rows: HealthInputRow[];
  errors: string[];
  errorCount: number;
  /** 只有调用方显式传了 source 才返回；否则沿用库里原来的 source。 */
  source?: string;
}

export function isDayString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * 接受：
 *   - [{ day: "2026-12-14", sleep_total: 7.4, ... }]
 *   - { source: "apple-health", days: [ ... ] }
 *   - { day: "2026-12-14", ... }   （单天）
 *   - { data: [...] } / { rows: [...] } / { health: [...] }
 *
 * 未出现的字段保持库里原值；null / 空字符串视为“没提供”。
 */
export function parseHealthPayload(input: unknown, maxRows = 1000): ParsedHealth {
  let list: unknown[];
  let source: string | undefined;

  if (Array.isArray(input)) {
    list = input;
  } else if (input && typeof input === "object") {
    const root = input as Record<string, unknown>;
    if (typeof root.source === "string" && root.source.trim()) {
      source = externalHealthSource(root.source);
    }
    const raw = root.days ?? root.data ?? root.rows ?? root.health;
    if (Array.isArray(raw)) list = raw;
    else if (raw === undefined) list = [root];
    else return { rows: [], errors: ["days 必须是数组"], errorCount: 1, source };
  } else {
    return { rows: [], errors: ["请求体必须是对象或数组"], errorCount: 1 };
  }

  if (list.length > maxRows) {
    return {
      rows: [],
      errors: [`一次最多同步 ${maxRows} 天，请分批提交`],
      errorCount: 1,
      source,
    };
  }

  const errors: string[] = [];
  let errorCount = 0;
  const addError = (msg: string) => {
    errorCount++;
    if (errors.length < 20) errors.push(msg);
  };

  const byDay = new Map<string, HealthInputRow>();

  list.forEach((item, i) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      addError(`第 ${i + 1} 条：不是对象`);
      return;
    }
    const raw = item as Record<string, unknown>;
    const day = String(raw.day ?? raw.date ?? "").trim();
    if (!isDayString(day)) {
      addError(`第 ${i + 1} 条：day 需要 YYYY-MM-DD`);
      return;
    }

    const row: HealthInputRow = { day };
    let fields = 0;
    let bad = false;

    for (const field of HEALTH_FIELDS) {
      const value = raw[field];
      if (value === undefined || value === null || value === "") continue;
      const n = typeof value === "number" ? value : Number(String(value).trim());
      const { min, max, label } = HEALTH_RANGES[field];
      if (!Number.isFinite(n) || n < min || n > max) {
        addError(`${day}：${label} 需要在 ${min}–${max} 之间`);
        bad = true;
        break;
      }
      row[field] = INTEGER_FIELDS.has(field) ? Math.round(n) : Math.round(n * 100) / 100;
      fields++;
    }

    if (bad) return;
    if (!fields) {
      addError(`${day}：没有可写入的健康字段`);
      return;
    }

    // 同一天重复出现时按字段合并，后面的值覆盖前面的值
    const prev = byDay.get(day);
    byDay.set(day, prev ? { ...prev, ...row } : row);
  });

  return { rows: Array.from(byDay.values()), errors, errorCount, source };
}

export const HEALTH_TOKEN_PREFIX = "lhk_";

export function createHealthToken(): {
  token: string;
  id: string;
  hash: string;
  hint: string;
} {
  const id = randomBytes(6).toString("hex");
  const token = `${HEALTH_TOKEN_PREFIX}${id}_${randomBytes(24).toString("base64url")}`;
  return { token, id, hash: hashHealthToken(token), hint: token.slice(-4) };
}

export function healthTokenId(token: string): string | null {
  const m = /^lhk_([a-f0-9]{12})_/.exec(token);
  return m ? m[1] : null;
}

export function hashHealthToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function tokenHashMatches(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}

export function bearerToken(req: Request): string | null {
  const auth = req.headers.get("authorization") || "";
  const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
  const token = (m?.[1] || req.headers.get("x-api-key") || "").trim();
  if (!token || token.length < 20) return null;
  return token;
}

export interface HealthTokenData {
  id?: string;
  hash: string;
  hint: string;
  created_at: string;
  last_used_at?: string | null;
  version?: number;
}

export function asHealthTokenData(value: Json | null | undefined): HealthTokenData | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.hash !== "string" || !v.hash) return null;
  return {
    id: typeof v.id === "string" ? v.id : undefined,
    hash: v.hash,
    hint: typeof v.hint === "string" ? v.hint : "",
    created_at: typeof v.created_at === "string" ? v.created_at : "",
    last_used_at: typeof v.last_used_at === "string" ? v.last_used_at : null,
    version: typeof v.version === "number" ? v.version : 1,
  };
}
