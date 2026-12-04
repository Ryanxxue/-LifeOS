import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types";

export interface CorosSecret {
  access_token: string;
  refresh_token: string | null;
  expires_at: number;
  client_id: string;
  redirect_uri: string;
  last_sync?: string | null;
  last_error?: string | null;
  last_warnings?: unknown[];
  last_run?: unknown;
}

type Admin = SupabaseClient<Database>;

export function corosBase(): string {
  return (process.env.NEXT_PUBLIC_COROS_BASE || "https://mcpcn.coros.com").replace(/\/$/, "");
}

export function corosClientName(): string {
  return process.env.NEXT_PUBLIC_COROS_CLIENT_NAME || "生活记录面板";
}

export function corosRedirectUri(origin: string): string {
  return `${origin.replace(/\/$/, "")}/api/coros/callback`;
}

async function form(body: Record<string, string>): Promise<string> {
  return Object.entries(body)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
}

export async function registerClient(base: string, redirectUri: string): Promise<string> {
  const res = await fetch(`${base}/connect/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: corosClientName(),
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as { client_id?: string; error?: string };
  if (!res.ok || !data.client_id) {
    throw new Error(`注册 COROS 应用失败（${res.status}）：${data.error || ""}`);
  }
  return data.client_id;
}

export function authorizeUrl(opts: {
  base: string;
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
}): string {
  const p = new URLSearchParams({
    response_type: "code",
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    scope: "openid mcp.tools offline_access",
    state: opts.state,
    code_challenge: opts.challenge,
    code_challenge_method: "S256",
    resource: opts.base,
  });
  return `${opts.base}/oauth2/authorize?${p.toString()}`;
}

export async function exchangeCode(opts: {
  base: string;
  clientId: string;
  redirectUri: string;
  code: string;
  verifier: string;
}): Promise<{ access_token: string; refresh_token?: string; expires_in?: number }> {
  const res = await fetch(`${opts.base}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: await form({
      grant_type: "authorization_code",
      code: opts.code,
      redirect_uri: opts.redirectUri,
      client_id: opts.clientId,
      code_verifier: opts.verifier,
      resource: opts.base,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(
      `换取令牌失败：${data.error_description || data.error || res.status}`,
    );
  }
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_in: data.expires_in,
  };
}

async function refreshSecret(base: string, secret: CorosSecret): Promise<CorosSecret> {
  if (!secret.refresh_token) throw new Error("授权已过期，请重新连接 COROS");
  const res = await fetch(`${base}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: await form({
      grant_type: "refresh_token",
      refresh_token: secret.refresh_token,
      client_id: secret.client_id,
      resource: base,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
  };
  if (!res.ok || !data.access_token) throw new Error("续期失败，请重新连接 COROS");
  return {
    ...secret,
    access_token: data.access_token,
    refresh_token: data.refresh_token || secret.refresh_token,
    expires_at: Date.now() + Number(data.expires_in || 3600) * 1000,
  };
}

export async function readCorosSecret(admin: Admin, ownerId: string): Promise<CorosSecret | null> {
  const { data } = await admin
    .from("integration_secrets")
    .select("data")
    .eq("owner_id", ownerId)
    .eq("provider", "coros")
    .maybeSingle();
  if (!data?.data) return null;
  const secret = data.data as unknown as CorosSecret;
  return secret?.access_token ? secret : null;
}

export async function writeCorosSecret(
  admin: Admin,
  ownerId: string,
  secret: CorosSecret,
): Promise<void> {
  const { error } = await admin.from("integration_secrets").upsert(
    {
      owner_id: ownerId,
      provider: "coros",
      data: secret as unknown as import("@/lib/types").Json,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "owner_id,provider" },
  );
  if (error) throw error;
}

export async function getFreshCorosToken(
  admin: Admin,
  ownerId: string,
): Promise<{ token: string; secret: CorosSecret }> {
  const secret = await readCorosSecret(admin, ownerId);
  if (!secret) throw new Error("还没有连接 COROS");
  if (Date.now() < secret.expires_at - 60_000) {
    return { token: secret.access_token, secret };
  }
  const base = corosBase();
  const refreshed = await refreshSecret(base, secret);
  await writeCorosSecret(admin, ownerId, refreshed);
  return { token: refreshed.access_token, secret: refreshed };
}
