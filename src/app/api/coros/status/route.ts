import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { corosBase, readCorosSecret } from "@/lib/coros/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await requireUser();
  if (!user) return NextResponse.json({ ok: false, error: "未登录" }, { status: 401 });

  const configured = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  try {
    const admin = createAdminClient();
    const secret = await readCorosSecret(admin, user.id);
    return NextResponse.json({
      ok: true,
      configured,
      base: corosBase(),
      connected: Boolean(secret) && !secret?.needs_reconnect,
      needsReconnect: Boolean(secret?.needs_reconnect),
      lastSyncAt: secret?.last_sync || null,
      lastError: secret?.last_error || null,
      warnCount: Array.isArray(secret?.last_warnings) ? secret!.last_warnings!.length : 0,
    });
  } catch (e) {
    return NextResponse.json({
      ok: true,
      configured: false,
      connected: false,
      lastSyncAt: null,
      lastError: e instanceof Error ? e.message : String(e),
      warnCount: 0,
    });
  }
}
