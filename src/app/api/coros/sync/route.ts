import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  CorosAuthError,
  corosBase,
  getFreshCorosToken,
  isCorosAuthError,
  readCorosSecret,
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
    let { token, secret } = await getFreshCorosToken(admin, user.id, {
      // COROS 的 access token 名义上 30 天，但实际经常在第二天就被服务端判失效。
      // 每天第一次同步主动换一次 token，避免一直拿旧 token 重试到失败。
      refreshAgeMs: 12 * 60 * 60 * 1000,
    });

    let result: Awaited<ReturnType<typeof syncCoros>>;
    try {
      result = await syncCoros(base, token, days);
    } catch (e) {
      if (!isCorosAuthError(e)) throw e;

      // 如果是并发同步，另一个请求可能已经刷新过 token，先用最新的。
      const latest = await readCorosSecret(admin, user.id);
      if (latest && latest.access_token && latest.access_token !== token) {
        token = latest.access_token;
        secret = latest;
      } else {
        const refreshed = await getFreshCorosToken(admin, user.id, { force: true });
        token = refreshed.token;
        secret = refreshed.secret;
      }
      result = await syncCoros(base, token, days);
    }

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
      needs_reconnect: false,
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
    const auth = e instanceof CorosAuthError || isCorosAuthError(e);
    try {
      const secret = await readCorosSecret(admin, user.id);
      if (secret) {
        await writeCorosSecret(admin, user.id, {
          ...secret,
          last_error: msg,
          needs_reconnect: auth ? true : secret.needs_reconnect,
        });
      }
    } catch {}
    return jsonError(msg, auth ? 401 : 502);
  }
}
