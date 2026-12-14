import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { readGarminSecret, garminRegionOf } from "@/lib/garmin/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await requireUser();
  if (!user) return NextResponse.json({ ok: false, error: "未登录" }, { status: 401 });

  const configured = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  try {
    const admin = createAdminClient();
    const secret = await readGarminSecret(admin, user.id);
    return NextResponse.json({
      ok: true,
      configured,
      connected: Boolean(secret) && !secret?.needs_reconnect,
      needsReconnect: Boolean(secret?.needs_reconnect),
      hint: secret?.hint || null,
      region: garminRegionOf(secret?.base_url),
      connectedAt: secret?.connected_at || null,
      lastSyncAt: secret?.last_sync || null,
      lastError: secret?.last_error || null,
    });
  } catch (e) {
    return NextResponse.json({
      ok: true,
      configured: false,
      connected: false,
      needsReconnect: false,
      hint: null,
      region: "com",
      connectedAt: null,
      lastSyncAt: null,
      lastError: e instanceof Error ? e.message : String(e),
    });
  }
}
