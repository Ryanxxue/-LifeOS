import { NextResponse, type NextRequest } from "next/server";
import { originOf, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  corosBase,
  exchangeCode,
  writeCorosSecret,
} from "@/lib/coros/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const origin = originOf(req);
  const back = (q: string) => NextResponse.redirect(new URL(`/me?${q}`, origin));

  const user = await requireUser();
  if (!user) return NextResponse.redirect(new URL("/login", origin));

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state") || "";
  const error = req.nextUrl.searchParams.get("error");
  if (error) {
    return back(
      `coros_error=${encodeURIComponent(req.nextUrl.searchParams.get("error_description") || error)}`,
    );
  }
  if (!code) return back("coros_error=" + encodeURIComponent("授权回调缺少 code"));

  const raw = req.cookies.get("coros_oauth")?.value;
  if (!raw) return back("coros_error=" + encodeURIComponent("本地授权凭据已失效，请重新连接"));

  let saved: { verifier: string; state: string; client_id: string; redirect_uri: string };
  try {
    saved = JSON.parse(raw);
  } catch {
    return back("coros_error=" + encodeURIComponent("授权凭据无法解析，请重试"));
  }
  if (saved.state && state !== saved.state) {
    return back("coros_error=" + encodeURIComponent("授权状态不匹配，请重新连接"));
  }

  try {
    const base = corosBase();
    const tok = await exchangeCode({
      base,
      clientId: saved.client_id,
      redirectUri: saved.redirect_uri,
      code,
      verifier: saved.verifier,
    });

    const admin = createAdminClient();
    await writeCorosSecret(admin, user.id, {
      access_token: tok.access_token,
      refresh_token: tok.refresh_token || null,
      expires_at: Date.now() + Number(tok.expires_in || 3600) * 1000,
      refreshed_at: Date.now(),
      needs_reconnect: false,
      client_id: saved.client_id,
      redirect_uri: saved.redirect_uri,
      last_sync: null,
      last_error: null,
      last_warnings: [],
    });

    const res = back("coros=connected");
    res.cookies.set("coros_oauth", "", { path: "/", maxAge: 0 });
    return res;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return back(`coros_error=${encodeURIComponent(msg)}`);
  }
}
