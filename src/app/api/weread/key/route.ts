import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchWereadShelf } from "@/lib/weread";
import { writeWereadSecret } from "@/lib/weread-server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** 保存前先真实拉一次书架：Key 无效就不要写进库。 */
export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  let key = "";
  try {
    const body = (await req.json()) as { key?: string };
    key = String(body?.key || "").trim();
  } catch {}
  if (!key) return jsonError("请填写微信读书 API Key");
  if (!/^wrk-/.test(key) && key.length < 8) return jsonError("Key 格式看起来不对");

  try {
    const rows = await fetchWereadShelf(key);
    const admin = createAdminClient();
    await writeWereadSecret(admin, user.id, {
      key,
      hint: key.slice(-4),
      last_sync: new Date().toISOString(),
    });
    return NextResponse.json({ ok: true, books: rows.length });
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : String(e), 502);
  }
}

export async function DELETE() {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);
  try {
    const admin = createAdminClient();
    const { error } = await admin
      .from("integration_secrets")
      .delete()
      .eq("owner_id", user.id)
      .eq("provider", "weread");
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : String(e), 500);
  }
}
