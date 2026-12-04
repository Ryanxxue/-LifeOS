import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchWereadShelf } from "@/lib/weread";
import { readWereadSecret, writeWereadSecret } from "@/lib/weread-server";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ ok: true, hasKey: false, lastSyncAt: null, keyHint: null });
  }
  try {
    const admin = createAdminClient();
    const secret = await readWereadSecret(admin, user.id);
    return NextResponse.json({
      ok: true,
      hasKey: Boolean(secret),
      lastSyncAt: secret?.last_sync || null,
      keyHint: secret?.hint || null,
    });
  } catch (e) {
    return NextResponse.json({
      ok: true,
      hasKey: false,
      lastSyncAt: null,
      keyHint: null,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}
