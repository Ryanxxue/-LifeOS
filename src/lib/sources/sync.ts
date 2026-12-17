import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/types";
import { anySignal } from "@/lib/abort";
import type { ActivityRow } from "@/lib/coros/parse";
import type { GarminActivityRow } from "@/lib/garmin/parse";
import { todayInTimeZone } from "@/lib/date";
import {
  isCorosAuthError,
  readCorosSecret,
  writeCorosSecret,
  type CorosSecret,
} from "@/lib/coros/auth";
import { pullCoros } from "@/lib/coros/pull";
import {
  isGarminAuthError,
  readGarminSecret,
  writeGarminSecret,
  type GarminSecret,
} from "@/lib/garmin/auth";
import { pullGarmin } from "@/lib/garmin/pull";
import {
  isSameActivity,
  mergeHealthSources,
  type HealthSourceRow,
  type MergedHealthRow,
} from "./merge";
import { writeHealthRows } from "./health-write";
import { capItems, capLines, capText } from "./diag";

type Admin = SupabaseClient<Database>;

const LOCK_KEY = "sync_lock";
const LOCK_STALE_MS = 120_000;
const SOURCE_TIMEOUT_MS = 40_000;
const SYNC_COOLDOWN_MS = 8_000;

export class NoSourceError extends Error {
  constructor() {
    super("还没有连接 Garmin 或 COROS");
    this.name = "NoSourceError";
  }
}

export class SyncBusyError extends Error {
  constructor() {
    super("正在同步中，请稍后再试");
    this.name = "SyncBusyError";
  }
}

export class SyncCooldownError extends Error {
  constructor() {
    super("刚同步过，请稍后再试");
    this.name = "SyncCooldownError";
  }
}

interface GarminOutcome {
  connected: boolean;
  ok: boolean;
  days: number;
  error: string | null;
  issues: string[];
  log: string[];
  secret: GarminSecret | null;
  rows: HealthSourceRow[];
  activities: GarminActivityRow[];
  auth: boolean;
}

interface CorosOutcome {
  connected: boolean;
  ok: boolean;
  days: number;
  error: string | null;
  warnings: unknown[];
  log: string[];
  tools: string[];
  secret: CorosSecret | null;
  rows: HealthSourceRow[];
  activities: ActivityRow[];
  auth: boolean;
}

export interface SourceSyncResult {
  at: string;
  ok: boolean;
  partial: boolean;
  days: number;
  activities: number;
  writeErrors: string[];
  sources: {
    garmin: Omit<GarminOutcome, "secret" | "rows" | "activities">;
    coros: Omit<CorosOutcome, "secret" | "rows" | "activities">;
  };
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}超时（${Math.round(ms / 1000)} 秒）`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** 单源超时：既 abort 底层 fetch，也保留 race 作为兜底。 */
function sourceGate(outer: AbortSignal | undefined, ms: number, label: string) {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error(`${label}超时（${Math.round(ms / 1000)} 秒）`)),
    ms,
  );
  return {
    signal: anySignal([outer, controller.signal]),
    cleanup: () => clearTimeout(timer),
  };
}

/** 用 sync_state 做每用户同步锁（客户端只读）；函数崩溃留下的锁 2 分钟后可接管。 */
async function acquireLock(admin: Admin, ownerId: string): Promise<string | null> {
  const id = randomUUID();
  const now = new Date().toISOString();
  const insert = await admin.from("sync_state").insert({
    owner_id: ownerId,
    k: LOCK_KEY,
    v: { id, at: now },
  });
  if (!insert.error) return id;
  if (insert.error.code !== "23505") {
    throw new Error(`无法创建同步锁：${insert.error.message}`);
  }

  const { data } = await admin
    .from("sync_state")
    .select("v")
    .eq("owner_id", ownerId)
    .eq("k", LOCK_KEY)
    .maybeSingle();
  const old = (data?.v || {}) as { id?: string; at?: string };
  const at = Date.parse(old.at || "");
  if (Number.isFinite(at) && Date.now() - at < LOCK_STALE_MS) return null;

  if (old.id) {
    await admin
      .from("sync_state")
      .delete()
      .eq("owner_id", ownerId)
      .eq("k", LOCK_KEY)
      .eq("v->>id", old.id);
  }
  const retry = await admin.from("sync_state").insert({
    owner_id: ownerId,
    k: LOCK_KEY,
    v: { id, at: now },
  });
  return retry.error ? null : id;
}

async function releaseLock(admin: Admin, ownerId: string, id: string) {
  await admin
    .from("sync_state")
    .delete()
    .eq("owner_id", ownerId)
    .eq("k", LOCK_KEY)
    .eq("v->>id", id);
}

async function writeHealth(admin: Admin, ownerId: string, rows: MergedHealthRow[]) {
  if (!rows.length) return { written: 0, errors: [] as string[] };
  const result = await writeHealthRows(
    admin,
    ownerId,
    rows.map((row) => ({
      day: row.day,
      source: row.source,
      values: row.row,
    })),
  );
  return { written: result.written, errors: result.errors };
}

async function runSync(
  admin: Admin,
  ownerId: string,
  days: number,
  endDay?: string,
  signal?: AbortSignal,
): Promise<SourceSyncResult> {
  const garminDays = Math.max(1, Math.min(366, Math.floor(days) || 7));
  const corosDays = Math.max(1, Math.min(14, Math.floor(days) || 7));
  const day =
    endDay && /^\d{4}-\d{2}-\d{2}$/.test(endDay) ? endDay : todayInTimeZone();

  const [garminSecret, corosSecret] = await Promise.all([
    readGarminSecret(admin, ownerId),
    readCorosSecret(admin, ownerId),
  ]);
  if (!garminSecret && !corosSecret) throw new NoSourceError();

  const lastSync = Math.max(
    garminSecret?.last_sync ? Date.parse(garminSecret.last_sync) : 0,
    corosSecret?.last_sync ? Date.parse(corosSecret.last_sync) : 0,
  );
  if (Number.isFinite(lastSync) && Date.now() - lastSync < SYNC_COOLDOWN_MS) {
    throw new SyncCooldownError();
  }

  const at = new Date().toISOString();

  const garminTask = (async (): Promise<GarminOutcome> => {
    if (!garminSecret) {
      return {
        connected: false,
        ok: false,
        days: 0,
        error: null,
        issues: [],
        log: [],
        secret: null,
        rows: [],
        activities: [],
        auth: false,
      };
    }
    const gate = sourceGate(signal, SOURCE_TIMEOUT_MS, "Garmin 同步");
    try {
      const pulled = await withTimeout(
        pullGarmin(admin, ownerId, garminSecret, garminDays, day, gate.signal),
        SOURCE_TIMEOUT_MS,
        "Garmin 同步",
      );
      return {
        connected: true,
        ok: true,
        days: pulled.result.days,
        error: null,
        issues: pulled.result.issues,
        log: pulled.result.debug,
        secret: pulled.secret,
        rows: pulled.result.health,
        activities: pulled.result.activities,
        auth: false,
      };
    } catch (e) {
      const latest = await readGarminSecret(admin, ownerId);
      return {
        connected: true,
        ok: false,
        days: 0,
        error: errorText(e),
        issues: [],
        log: [],
        secret: latest ?? garminSecret,
        rows: [],
        activities: [],
        auth: isGarminAuthError(e),
      };
    } finally {
      gate.cleanup();
    }
  })();

  const corosTask = (async (): Promise<CorosOutcome> => {
    if (!corosSecret) {
      return {
        connected: false,
        ok: false,
        days: 0,
        error: null,
        warnings: [],
        log: [],
        tools: [],
        secret: null,
        rows: [],
        activities: [],
        auth: false,
      };
    }
    const gate = sourceGate(signal, SOURCE_TIMEOUT_MS, "COROS 同步");
    try {
      const pulled = await withTimeout(
        pullCoros(admin, ownerId, corosDays, day, gate.signal),
        SOURCE_TIMEOUT_MS,
        "COROS 同步",
      );
      return {
        connected: true,
        ok: true,
        days: pulled.result.health.length,
        error: null,
        warnings: pulled.result.issues,
        log: pulled.result.debug,
        tools: pulled.result.toolsUsed,
        secret: pulled.secret,
        rows: pulled.result.health,
        activities: pulled.result.activities,
        auth: false,
      };
    } catch (e) {
      const latest = await readCorosSecret(admin, ownerId);
      return {
        connected: true,
        ok: false,
        days: 0,
        error: errorText(e),
        warnings: [],
        log: [],
        tools: [],
        secret: latest ?? corosSecret,
        rows: [],
        activities: [],
        auth: isCorosAuthError(e),
      };
    } finally {
      gate.cleanup();
    }
  })();

  const [garmin, coros] = await Promise.all([garminTask, corosTask]);

  const merged = mergeHealthSources(garmin.rows, coros.rows);
  const write = await writeHealth(admin, ownerId, merged);

  let activities = 0;
  const writeErrors = [...write.errors];
  for (const a of garmin.activities) {
    const { error } = await admin.from("activities").upsert(
      { owner_id: ownerId, ...a },
      { onConflict: "owner_id,external_id" },
    );
    if (error) writeErrors.push(`运动 ${a.external_id}：${error.message}`);
    else activities++;
  }

  // 不物理删除旧的 COROS 运动；data.ts 在读取时按 Garmin 优先去重。
  for (const a of coros.activities) {
    if (garmin.activities.some((g) => isSameActivity(g, a))) continue;
    const { error } = await admin.from("activities").upsert(
      { owner_id: ownerId, ...a },
      { onConflict: "owner_id,external_id" },
    );
    if (error) writeErrors.push(`运动 ${a.external_id}：${error.message}`);
    else activities++;
  }

  const partial = writeErrors.length > 0;
  const ok = garmin.ok || coros.ok;
  const clean = ok && !partial;
  const garminDiag = {
    connected: garmin.connected,
    ok: garmin.ok,
    days: garmin.days,
    error: garmin.error ? capText(garmin.error) : null,
    issues: capLines(garmin.issues, 20),
    log: capLines(garmin.log, 30),
    auth: garmin.auth,
  };
  const corosDiag = {
    connected: coros.connected,
    ok: coros.ok,
    days: coros.days,
    error: coros.error ? capText(coros.error) : null,
    warnings: capItems(coros.warnings, 20),
    tools: capLines(coros.tools, 40, 120),
    log: capLines(coros.log, 30),
    auth: coros.auth,
  };
  const diagnostics = {
    at,
    ok: clean,
    partial,
    days: write.written,
    writeErrors: capLines(writeErrors, 20),
    sources: { garmin: garminDiag, coros: corosDiag },
  };

  await admin.from("sync_state").upsert(
    {
      owner_id: ownerId,
      k: "sources_last_run",
      v: diagnostics as unknown as Json,
      updated_at: at,
    },
    { onConflict: "owner_id,k" },
  );

  await admin.from("sync_state").upsert(
    {
      owner_id: ownerId,
      k: "coros_last_run",
      v: {
        at,
        ok: coros.ok && !partial,
        tools: corosDiag.tools,
        log: corosDiag.log,
        warnings: corosDiag.warnings,
        parsed: { healthDays: coros.days, activities: coros.activities.length },
        writeErrors: capLines(writeErrors, 20),
      } as unknown as Json,
      updated_at: at,
    },
    { onConflict: "owner_id,k" },
  );

  const firstWriteError = writeErrors[0] || null;
  if (garmin.secret) {
    await writeGarminSecret(admin, ownerId, {
      ...garmin.secret,
      last_sync: garmin.ok && !partial ? at : garmin.secret.last_sync || null,
      last_error: garmin.error || firstWriteError,
      last_run: diagnostics.sources.garmin,
      needs_reconnect: garmin.ok ? false : garmin.auth,
    });
  }

  if (coros.secret) {
    await writeCorosSecret(admin, ownerId, {
      ...coros.secret,
      last_sync: coros.ok && !partial ? at : coros.secret.last_sync || null,
      last_error: coros.error || firstWriteError,
      last_warnings: corosDiag.warnings,
      last_run: diagnostics.sources.coros,
      needs_reconnect: coros.ok ? false : coros.auth,
    });
  }

  return {
    at,
    ok,
    partial,
    days: write.written,
    activities,
    writeErrors,
    sources: diagnostics.sources,
  };
}

/**
 * 同时拉 Garmin 与 COROS，按天/字段合并（Garmin 优先），写入 health_daily。
 * 两个源的网络请求并发执行；单个源失败/超时不影响另一个源落库。
 */
export async function pullAndStoreSources(
  admin: Admin,
  ownerId: string,
  days = 7,
  endDay?: string,
  opts: { signal?: AbortSignal } = {},
): Promise<SourceSyncResult> {
  const lockId = await acquireLock(admin, ownerId);
  if (!lockId) throw new SyncBusyError();
  try {
    return await runSync(admin, ownerId, days, endDay, opts.signal);
  } finally {
    await releaseLock(admin, ownerId, lockId);
  }
}
