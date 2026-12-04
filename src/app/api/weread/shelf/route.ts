import { NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchWereadShelf } from "@/lib/weread";
import { readWereadSecret, writeWereadSecret } from "@/lib/weread-server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** 服务端代拉书架（绕开 CORS），按 external_id / 书名合并进 books。 */
export async function POST() {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return jsonError("缺少 SUPABASE_SERVICE_ROLE_KEY，无法同步微信读书", 501);
  }

  const admin = createAdminClient();
  try {
    const secret = await readWereadSecret(admin, user.id);
    if (!secret) return jsonError("还没有配置微信读书 API Key", 400);

    const rows = await fetchWereadShelf(secret.key);

    const { data: existing, error: readError } = await admin
      .from("books")
      .select("*")
      .eq("owner_id", user.id)
      .is("deleted_at", null);
    if (readError) throw readError;

    const byExt = new Map<string, (typeof existing)[number]>();
    const byTitle = new Map<string, (typeof existing)[number]>();
    for (const b of existing || []) {
      if (b.external_id) byExt.set(b.external_id, b);
      byTitle.set(b.title.trim().toLowerCase(), b);
    }

    let inserted = 0;
    let updated = 0;
    const errors: string[] = [];

    for (const row of rows) {
      const found =
        (row.external_id ? byExt.get(row.external_id) : undefined) ||
        byTitle.get(row.title.trim().toLowerCase());
      try {
        if (found) {
          const patch: Record<string, unknown> = {};
          if (found.progress !== row.progress) patch.progress = row.progress;
          if (found.status !== row.status) patch.status = row.status;
          if (row.author && found.author !== row.author) patch.author = row.author;
          if (!found.external_id && row.external_id) patch.external_id = row.external_id;
          if (row.external_id && found.external_id && found.external_id !== row.external_id) {
            // 同一本书换了 ID，保留原 ID，避免触发唯一索引冲突
          }
          if (Object.keys(patch).length) {
            const { error } = await admin.from("books").update(patch as never).eq("id", found.id);
            if (error) throw error;
            updated++;
          }
        } else {
          const { data, error } = await admin
            .from("books")
            .insert({ owner_id: user.id, ...row })
            .select()
            .single();
          if (error) throw error;
          inserted++;
          if (data.external_id) byExt.set(data.external_id, data);
          byTitle.set(data.title.trim().toLowerCase(), data);
        }
      } catch (e) {
        errors.push(`${row.title}：${e instanceof Error ? e.message : String(e)}`);
      }
    }

    const lastSync = new Date().toISOString();
    await writeWereadSecret(admin, user.id, { ...secret, last_sync: lastSync });

    return NextResponse.json({
      ok: true,
      total: rows.length,
      inserted,
      updated,
      errors: errors.slice(0, 5),
      lastSyncAt: lastSync,
    });
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : String(e), 502);
  }
}
