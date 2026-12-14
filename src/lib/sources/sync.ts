import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, HealthDay, Json } from "@/lib/types";
import type { ActivityRow } from "@/lib/coros/parse";
import type { GarminActivityRow } from "@/lib/garmin/parse";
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
import { mergeHealthSources, isSameActivity, type HealthSourceRow, type MergedHealthRow } from "./merge";

type Admin = SupabaseClient<Database>;

export class NoSourceError extends Error {
  constructor() {
    super("还没有连接 Garmin 或 COROS");
    this.name = "NoSourceError";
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
  days: number;
  activities: number;
  writeErrors: string[];
  sources: {
    garmin: Omit<GarminOutcome, "secret" | "rows" | "activities">;
    coros: Omit<CorosOutcome, "secret" | "rows" | "activities">;  };
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function writeHealth(admin: Admin, ownerId: string, rows: MergedHealthRow[]) {
  if (!rows.length) return { written: 0, errors: [] as string[] };

  const existing = new Map<string, HealthDay>();
  const { data, error } = await admin
    .from("health_daily")
    .select("*")
    .eq("owner_id", ownerId)
    .in(
      "day",
      rows.map((r) => r.day),
    );
  if (error) return { written: 0, errors: [error.message] };
  for (const row of data ?? []) existing.set(row.day, row);

  const errors: string[] = [];
  let written = 0;
  for (const item of rows) {
    const old = existing.get(item.day);
    const { error: writeError } = await admin.from("health_daily").upsert(
      {
        owner_id: ownerId,
        day: item.day,
        sleep_total: item.row.sleep_total ?? old?.sleep_total ?? null,
        sleep_deep: item.row.sleep_deep ?? old?.sleep_deep ?? null,
        sleep_rem: item.row.sleep_rem ?? old?.sleep_rem ?? null,
        sleep_light: item.row.sleep_light ?? old?.sleep_light ?? null,
        hrv: item.row.hrv ?? old?.hrv ?? null,
        resting_hr: item.row.resting_hr ?? old?.resting_hr ?? null,
        stress: item.row.stress ?? old?.stress ?? null,
        training_load: item.row.training_load ?? old?.training_load ?? null,
        steps: item.row.steps ?? old?.steps ?? null,
        source: item.source,
      },
      { onConflict: "owner_id,day" },
    );
    if (writeError) errors.push(`${item.day}：${writeError.message}`);
    else written++;
  }
  return { written, errors };
}

/**
 * 同时拉 Garmin 与 COROS，按天/字段合并（Garmin 优先），写入 health_daily。
 * 两个源的网络请求并发执行；单个源失败不影响另一个源落库。
 */
export async function pullAndStoreSources(
  admin: Admin,
  ownerId: string,
  days = 7,
): Promise<SourceSyncResult> {
  const n = Math.max(1, Math.min(14, Math.floor(days) || 7));
  const [garminSecret, corosSecret] = await Promise.all([
    readGarminSecret(admin, ownerId),
    readCorosSecret(admin, ownerId),
  ]);
  if (!garminSecret && !corosSecret) throw new NoSourceError();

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
    try {
      const pulled = await pullGarmin(admin, ownerId, garminSecret, n);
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
    try {
      const pulled = await pullCoros(admin, ownerId, n);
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

  // 之前由 COROS 写入、现在 Garmin 也有同一场的旧记录，删掉以免日历里出现两条
  const garminDays = Array.from(new Set(garmin.activities.map((a) => a.day)));
  if (garminDays.length) {
    const { data: oldActivities, error } = await admin
      .from("activities")
      .select("id,external_id,day,type,duration_sec")
      .eq("owner_id", ownerId)
      .in("day", garminDays);
    if (error) {
      writeErrors.push(`读取旧运动记录：${error.message}`);
    } else {
      for (const old of oldActivities ?? []) {
        if (old.external_id.startsWith("garmin-")) continue;
        if (!garmin.activities.some((g) => isSameActivity(g, old))) continue;
        const del = await admin
          .from("activities")
          .delete()
          .eq("id", old.id)
          .eq("owner_id", ownerId);
        if (del.error) writeErrors.push(`清理重复运动 ${old.external_id}：${del.error.message}`);
      }
    }
  }

  for (const a of coros.activities) {
    if (garmin.activities.some((g) => isSameActivity(g, a))) continue;
    const { error } = await admin.from("activities").upsert(
      { owner_id: ownerId, ...a },
      { onConflict: "owner_id,external_id" },
    );
    if (error) writeErrors.push(`运动 ${a.external_id}：${error.message}`);
    else activities++;
  }

  const ok = garmin.ok || coros.ok;
  const diagnostics = {
    at,
    ok,
    days: write.written,
    writeErrors,
    sources: {
      garmin: {
        connected: garmin.connected,
        ok: garmin.ok,
        days: garmin.days,
        error: garmin.error,
        issues: garmin.issues,
        log: garmin.log,
        auth: garmin.auth,
      },
      coros: {
        connected: coros.connected,
        ok: coros.ok,
        days: coros.days,
        error: coros.error,
        warnings: coros.warnings,
        tools: coros.tools,
        log: coros.log,
        auth: coros.auth,
      },
    },
  };

  await admin.from("app_kv").upsert(
    {
      owner_id: ownerId,
      k: "sources_last_run",
      v: diagnostics as unknown as Json,
      updated_at: at,
    },
    { onConflict: "owner_id,k" },
  );

  // 兼容旧的「趋势 / 今日」读取 coros_last_run
  await admin.from("app_kv").upsert(
    {
      owner_id: ownerId,
      k: "coros_last_run",
      v: {
        at,
        ok: coros.ok,
        tools: coros.tools,
        log: coros.log,
        warnings: coros.warnings,
        parsed: { healthDays: coros.days, activities: coros.activities.length },
        writeErrors,
      } as unknown as Json,
      updated_at: at,
    },
    { onConflict: "owner_id,k" },
  );

  if (garmin.secret) {
    await writeGarminSecret(admin, ownerId, {
      ...garmin.secret,
      last_sync: garmin.ok ? at : garmin.secret.last_sync || null,
      last_error: garmin.error,
      last_run: diagnostics.sources.garmin,
      needs_reconnect: garmin.ok ? false : garmin.auth,
    });
  }

  if (coros.secret) {
    await writeCorosSecret(admin, ownerId, {
      ...coros.secret,
      last_sync: coros.ok ? at : coros.secret.last_sync || null,
      last_error: coros.error,
      last_warnings: coros.warnings,
      last_run: diagnostics.sources.coros,
      needs_reconnect: coros.ok ? false : coros.auth,
    });
  }

  return {
    at,
    ok,
    days: write.written,
    activities,
    writeErrors,
    sources: diagnostics.sources,
  };
}
