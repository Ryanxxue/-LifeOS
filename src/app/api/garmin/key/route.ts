import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  exchangeGarminToken,
  garminBase,
  GarminAuthError,
  writeGarminSecret,
  type GarminRegion,
  type GarminSecret,
} from "@/lib/garmin/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

/** 用 Garmin Personal API Key 换取令牌，先验证再保存；Key 不回传浏览器。 */
export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return jsonError("服务端缺少 SUPABASE_SERVICE_ROLE_KEY", 501);
  }

  let key = "";
  let region: GarminRegion = "com";
  try {
    const body = (await req.json()) as { key?: string; region?: string };
    key = String(body?.key || "").trim();
    region = body?.region === "cn" ? "cn" : "com";
  } catch {}
  if (!key) return jsonError("请填写 Garmin Personal API Key");
  if (key.length < 8) return jsonError("Key 格式看起来不对");

  const baseUrl = garminBase(region);
  try {
    const token = await exchangeGarminToken(key, baseUrl);
    const now = new Date().toISOString();
    const secret: GarminSecret = {
      api_key: key,
      base_url: baseUrl,
      hint: key.slice(-4),
      connected_at: now,
      access_token: token.token,
      token_expires_at: token.expiresAt,
      last_sync: null,
      last_error: null,
      needs_reconnect: false,
    };
    await writeGarminSecret(createAdminClient(), user.id, secret);
    return NextResponse.json({ ok: true, hint: secret.hint, region });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const refused =
      e instanceof GarminAuthError &&
      (e.code === "key_refused" || e.code === "token_refused");
    return jsonError(
      refused ? "Garmin 拒绝了 Key，请确认区域和 Key 是否有效" : msg,
      refused ? 400 : 502,
    );
  }
}

export async function DELETE() {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  try {
    const { error } = await createAdminClient()
      .from("integration_secrets")
      .delete()
      .eq("owner_id", user.id)
      .eq("provider", "garmin");
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : String(e), 500);
  }
}
