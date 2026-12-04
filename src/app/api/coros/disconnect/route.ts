import { NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST() {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);
  try {
    const admin = createAdminClient();
    const { error } = await admin
      .from("integration_secrets")
      .delete()
      .eq("owner_id", user.id)
      .eq("provider", "coros");
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : String(e), 500);
  }
}
