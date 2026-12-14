import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, HealthDay, Json } from "@/lib/types";
import {
  asHealthTokenData,
  bearerToken,
  hashHealthToken,
  healthTokenId,
  isDayString,
  parseHealthPayload,
  tokenHashMatches,
  type HealthField,
  type HealthInputRow,
  type HealthTokenData,
} from "@/lib/health-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-API-Key",
};

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { ...CORS, "Cache-Control": "no-store" },
  });
}

function fail(error: string, status = 400, extra?: Record<string, unknown>) {
  return json({ ok: false, error, ...extra }, status);
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

type Admin = SupabaseClient<Database>;

async function resolveOwner(admin: Admin, token: string) {
  const hash = hashHealthToken(token);
  const id = healthTokenId(token);

  // 新令牌带 id，直接按 id 查一行；旧令牌没有 id 时回退到全量扫描。
  if (id) {
    const { data, error } = await admin
      .from("integration_secrets")
      .select("owner_id,data")
      .eq("provider", "health_api")
      .eq("data->>id", id)
      .maybeSingle();
    if (error) throw error;
    if (data) {
      const stored = asHealthTokenData(data.data);
      if (stored && tokenHashMatches(stored.hash, hash)) {
        return { ownerId: data.owner_id, data: stored };
      }
      return null;
    }
  }

  const { data, error } = await admin
    .from("integration_secrets")
    .select("owner_id,data")
    .eq("provider", "health_api");
  if (error) throw error;
  for (const row of data ?? []) {
    const stored = asHealthTokenData(row.data);
    if (stored && tokenHashMatches(stored.hash, hash)) {
      return { ownerId: row.owner_id, data: stored };
    }
  }
  return null;
}

async function touch(admin: Admin, ownerId: string, data: HealthTokenData) {
  try {
    await admin
      .from("integration_secrets")
      .update({
        data: { ...data, last_used_at: new Date().toISOString() } as unknown as Json,
        updated_at: new Date().toISOString(),
      })
      .eq("owner_id", ownerId)
      .eq("provider", "health_api")
      .eq("data->>hash", data.hash);
  } catch {
    // last_used_at 只是展示信息，写失败不影响同步
  }
}

function pick(field: HealthField, row: HealthInputRow, existing?: HealthDay) {
  return row[field] ?? existing?.[field] ?? null;
}

export async function POST(req: NextRequest) {
  const token = bearerToken(req);
  if (!token) return fail("缺少 Bearer 令牌", 401);
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return fail("服务端缺少 SUPABASE_SERVICE_ROLE_KEY，无法使用接口", 501);
  }

  const length = Number(req.headers.get("content-length") || 0);
  if (length > 1_000_000) return fail("请求体太大（上限 1 MB）", 413);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail("请求体不是合法 JSON", 400);
  }

  const parsed = parseHealthPayload(body);
  if (!parsed.rows.length) {
    return fail("没有可写入的健康数据", 422, {
      errors: parsed.errors,
      errorCount: parsed.errorCount,
    });
  }

  try {
    const admin = createAdminClient();
    const owner = await resolveOwner(admin, token);
    if (!owner) return fail("令牌无效或已撤销", 401);

    // 先读出已有的天，未提交的字段沿用原值，避免部分同步把其他字段清空
    const existing = new Map<string, HealthDay>();
    const days = parsed.rows.map((r) => r.day);
    for (let i = 0; i < days.length; i += 100) {
      const chunk = days.slice(i, i + 100);
      const { data, error } = await admin
        .from("health_daily")
        .select("*")
        .eq("owner_id", owner.ownerId)
        .in("day", chunk);
      if (error) return fail(error.message, 502);
      for (const row of data ?? []) existing.set(row.day, row);
    }

    const merged = parsed.rows.map((row) => {
      const old = existing.get(row.day);
      return {
        owner_id: owner.ownerId,
        day: row.day,
        sleep_total: pick("sleep_total", row, old),
        sleep_deep: pick("sleep_deep", row, old),
        sleep_rem: pick("sleep_rem", row, old),
        sleep_light: pick("sleep_light", row, old),
        hrv: pick("hrv", row, old),
        resting_hr: pick("resting_hr", row, old),
        stress: pick("stress", row, old),
        training_load: pick("training_load", row, old),
        steps: pick("steps", row, old),
        source: parsed.source || old?.source || "api",
      };
    });

    let written = 0;
    for (let i = 0; i < merged.length; i += 200) {
      const chunk = merged.slice(i, i + 200);
      const { error } = await admin
        .from("health_daily")
        .upsert(chunk, { onConflict: "owner_id,day" });
      if (error) {
        return fail(error.message, 502, {
          written,
          errors: parsed.errors,
          errorCount: parsed.errorCount,
        });
      }
      written += chunk.length;
    }

    await touch(admin, owner.ownerId, owner.data);

    return json({
      ok: true,
      written,
      skipped: parsed.errorCount,
      errors: parsed.errors,
      errorCount: parsed.errorCount,
    });
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e), 500);
  }
}

export async function GET(req: NextRequest) {
  const token = bearerToken(req);
  if (!token) return fail("缺少 Bearer 令牌", 401);
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return fail("服务端缺少 SUPABASE_SERVICE_ROLE_KEY，无法使用接口", 501);
  }

  const sp = req.nextUrl.searchParams;
  const from = sp.get("from") || "";
  const to = sp.get("to") || "";
  if (from && !isDayString(from)) return fail("from 需要 YYYY-MM-DD");
  if (to && !isDayString(to)) return fail("to 需要 YYYY-MM-DD");

  const rawLimit = Number(sp.get("limit") || 2000);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(2000, Math.max(1, Math.floor(rawLimit)))
    : 2000;

  try {
    const admin = createAdminClient();
    const owner = await resolveOwner(admin, token);
    if (!owner) return fail("令牌无效或已撤销", 401);

    let query = admin
      .from("health_daily")
      .select(
        "day,sleep_total,sleep_deep,sleep_rem,sleep_light,hrv,resting_hr,stress,training_load,steps,source,updated_at",
      )
      .eq("owner_id", owner.ownerId)
      .order("day", { ascending: true })
      .limit(limit);
    if (from) query = query.gte("day", from);
    if (to) query = query.lte("day", to);

    const { data, error } = await query;
    if (error) return fail(error.message, 502);

    await touch(admin, owner.ownerId, owner.data);

    return json({ ok: true, count: data?.length ?? 0, data: data ?? [] });
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e), 500);
  }
}
