import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { NoSourceError, SyncBusyError, SyncCooldownError, pullAndStoreSources } from "@/lib/sources/sync";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** 同时拉 Garmin 与 COROS；Garmin 优先，COROS 补缺。 */
export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return jsonError("缺少 SUPABASE_SERVICE_ROLE_KEY，无法同步数据源", 501);
  }

  let days = 7;
  let day: string | undefined;
  try {
    const body = (await req.json()) as { days?: number; today?: string; day?: string };
    if (body?.days) days = Number(body.days);
    const raw = String(body?.today || body?.day || "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) day = raw;
  } catch {}

  try {
    const result = await pullAndStoreSources(createAdminClient(), user.id, days, day, {
      signal: req.signal,
    });
    if (!result.ok) {
      return NextResponse.json(
        { ...result, ok: false, error: "Garmin 和 COROS 都同步失败了" },
        { status: 502 },
      );
    }
    return NextResponse.json({ ...result, ok: true });
  } catch (e) {
    if (e instanceof SyncBusyError) return jsonError(e.message, 409);
    if (e instanceof SyncCooldownError) return jsonError(e.message, 429);
    if (e instanceof NoSourceError) return jsonError(e.message, 400);
    return jsonError(e instanceof Error ? e.message : String(e), 502);
  }
}
