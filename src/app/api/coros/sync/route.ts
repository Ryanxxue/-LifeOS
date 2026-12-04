import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  corosBase,
  getFreshCorosToken,
  writeCorosSecret,
} from "@/lib/coros/auth";
import { syncCoros } from "@/lib/coros/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return jsonError("缺少 SUPABASE_SERVICE_ROLE_KEY，无法使用 COROS 同步", 501);
  }

  let days = 7;
  try {
    const body = (await req.json()) as { days?: number };
    if (body?.days) days = body.days;
  } catch {}

  const admin = createAdminClient();
  const base = corosBase();

  try {
    const { token, secret } = await getFreshCorosToken(admin, user.id);
    const result = await syncCoros(base, token, days);

    let writtenDays = 0;
    const writeErrors: string[] = [];
    for (const h of result.health) {
      if (!Object.keys(h.row).length) continue;
      const { error } = await admin.from("health_daily").upsert(
        { owner_id: user.id, day: h.day, source: "coros", ...h.row },
        { onConflict: "owner_id,day" },
      );
      if (error) writeErrors.push(`${h.day}：${error.message}`);
      else writtenDays++;
    }

    let writtenActivities = 0;
    for (const a of result.activities) {
      const { error } = await admin.from("activities").upsert(
        { owner_id: user.id, ...a },
        { onConflict: "owner_id,external_id" },
      );
      if (error) writeErrors.push(`运动 ${a.external_id}：${error.message}`);
      else writtenActivities++;
    }

    const diagnostics = {
      at: new Date().toISOString(),
      ok: writeErrors.length === 0,
      tools: result.toolsUsed,
      log: result.debug,
      warnings: result.issues,
      samples: result.samples,
      parsed: {
        healthDays: writtenDays,
        activities: writtenActivities,
        days: result.health.map((h) => h.day),
      },
      writeErrors,
    };

    await admin.from("app_kv").upsert(
      {
        owner_id: user.id,
        k: "coros_last_run",
        v: diagnostics as unknown as import("@/lib/types").Json,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "owner_id,k" },
    );

    await writeCorosSecret(admin, user.id, {
      ...secret,
      last_sync: new Date().toISOString(),
      last_error: writeErrors[0] || null,
      last_warnings: result.issues,
      last_run: diagnostics,
    });

    return NextResponse.json({
      ok: true,
      days: writtenDays,
      activities: writtenActivities,
      warnings: result.issues.length,
      tools: result.toolsUsed.length,
      writeErrors,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    try {
      const secret = await (
        await import("@/lib/coros/auth")
      ).readCorosSecret(admin, user.id);
      if (secret) {
        await writeCorosSecret(admin, user.id, { ...secret, last_error: msg });
      }
    } catch {}
    return jsonError(msg, 502);
  }
}
