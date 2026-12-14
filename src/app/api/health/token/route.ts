import { NextResponse, type NextRequest } from "next/server";
import { jsonError, originOf, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  asHealthTokenData,
  createHealthToken,
  type HealthTokenData,
} from "@/lib/health-api";
import type { Json } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PROVIDER = "health_api";

export async function GET(req: NextRequest) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("integration_secrets")
      .select("data")
      .eq("owner_id", user.id)
      .eq("provider", PROVIDER)
      .maybeSingle();
    if (error) throw error;

    const stored = asHealthTokenData(data?.data);
    return NextResponse.json(
      {
        ok: true,
        hasToken: Boolean(stored),
        hint: stored?.hint || null,
        createdAt: stored?.created_at || null,
        lastUsedAt: stored?.last_used_at || null,
        endpoint: `${originOf(req)}/api/health/sync`,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : String(e), 500);
  }
}

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return jsonError("服务端缺少 SUPABASE_SERVICE_ROLE_KEY", 501);
  }

  try {
    const { token, id, hash, hint } = createHealthToken();
    const now = new Date().toISOString();
    const data: HealthTokenData = {
      id,
      hash,
      hint,
      created_at: now,
      last_used_at: null,
      version: 1,
    };

    const admin = createAdminClient();
    const { error } = await admin.from("integration_secrets").upsert(
      {
        owner_id: user.id,
        provider: PROVIDER,
        data: data as unknown as Json,
        updated_at: now,
      },
      { onConflict: "owner_id,provider" },
    );
    if (error) throw error;

    return NextResponse.json(
      {
        ok: true,
        token,
        hint,
        createdAt: now,
        endpoint: `${originOf(req)}/api/health/sync`,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : String(e), 500);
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
      .eq("provider", PROVIDER);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : String(e), 500);
  }
}
