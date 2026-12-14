import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  HEALTH_FIELDS,
  isDayString,
  parseHealthPayload,
  type HealthField,
} from "@/lib/health-api";
import { writeHealthRows } from "@/lib/sources/health-write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * 登录态下的手动健康写入。和外部 API、Garmin/COROS 同步共用 writeHealthRows，
 * 来源记为 manual（优先级最高，设备同步不会覆盖）。
 */
export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return jsonError("服务端缺少 SUPABASE_SERVICE_ROLE_KEY", 501);
  }

  let day = "";
  let raw: Record<string, unknown> = {};
  try {
    const body = (await req.json()) as Record<string, unknown>;
    day = String(body?.day || "");
    const patch = body?.patch;
    raw =
      patch && typeof patch === "object" && !Array.isArray(patch)
        ? (patch as Record<string, unknown>)
        : body;
  } catch {
    return jsonError("请求体不是合法 JSON", 400);
  }

  if (!isDayString(day)) return jsonError("day 需要 YYYY-MM-DD", 400);

  const parsed = parseHealthPayload({ day, ...raw });
  if (!parsed.rows.length) {
    return jsonError(parsed.errors[0] || "没有可写入的健康字段", 422);
  }

  const row = parsed.rows[0];
  const values: Partial<Record<HealthField, number>> = {};
  for (const field of HEALTH_FIELDS) {
    if (row[field] !== undefined) values[field] = row[field]!;
  }

  try {
    const result = await writeHealthRows(createAdminClient(), user.id, [
      { day, source: "manual", values },
    ]);
    if (result.errors.length) return jsonError(result.errors[0], 502);
    return NextResponse.json({ ok: true, written: result.written, row: result.saved[0] ?? null });
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : String(e), 500);
  }
}
