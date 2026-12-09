import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/types";
import { McpError } from "./mcp";

export interface CorosSecret {
  access_token: string;
  refresh_token: string | null;
  expires_at: number;
  client_id: string;
  redirect_uri: string;
  refreshed_at?: number | null;
  needs_reconnect?: boolean;
  last_sync?: string | null;
  last_error?: string | null;
  last_warnings?: unknown[];
  last_run?: unknown;
}

export class CorosAuthError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "CorosAuthError";
  }
}

/** 15 分钟内到期就续期；其余情况按调用方给的「最大年龄」判断。 */
const EXPIRY_SKEW_MS = 15 * 60_000;

export function isCorosAuthError(e: unknown): boolean {
  if (e instanceof CorosAuthError) return true;
  if (e instanceof McpError && (e.status === 401 || e.status === 403)) return true;
  const msg = e instanceof Error ? e.message : String(e);
  return /(^|\D)(401|403)(\D|$)|unauthor|invalid[_ -]?token|token.*(expired|invalid)|session (expired|invalid)|high risk of session|授权.*(失效|过期)/i.test(
    msg,
  );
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
  if (!secret.refresh_token) {
    throw new CorosAuthError("COROS 授权已失效，请重新连接", "missing_refresh_token");
  }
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
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    const detail = data.error_description || data.error || `HTTP ${res.status}`;
    throw new CorosAuthError(`COROS 授权续期失败（${detail}），请重新连接`, data.error);
  }
  return {
    ...secret,
    access_token: data.access_token,
    refresh_token: data.refresh_token || secret.refresh_token,
    // COROS 每次刷新都会换新的 refresh_token；刷新时间要一起存，避免并发请求把新 token 覆盖回旧的。
    expires_at: Date.now() + Number(data.expires_in || 3600) * 1000,
    refreshed_at: Date.now(),
    needs_reconnect: false,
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

/**
 * 刷新后写入时带上旧 refresh_token 做条件更新。
 * COROS 的 refresh_token 是一次性轮换的：并发刷新时只有一个请求能写成功，
 * 另一个请求必须重新读库，不能拿旧 token 把新 token 盖掉。
 */
async function persistRefreshedSecret(
  admin: Admin,
  ownerId: string,
  previous: CorosSecret,
  next: CorosSecret,
): Promise<CorosSecret> {
  const { data, error } = await admin
    .from("integration_secrets")
    .update({
      data: next as unknown as Json,
      updated_at: new Date().toISOString(),
    })
    .eq("owner_id", ownerId)
    .eq("provider", "coros")
    .eq("data->>refresh_token", previous.refresh_token || "")
    .select("owner_id");

  if (error) throw error;
  if (data && data.length > 0) return next;

  const latest = await readCorosSecret(admin, ownerId);
  if (latest && latest.access_token !== previous.access_token) return latest;

  // 没有 refresh_token 可选（或条件过滤没命中）时退回普通写入。
  await writeCorosSecret(admin, ownerId, next);
  return next;
}

export async function getFreshCorosToken(
  admin: Admin,
  ownerId: string,
  opts: { force?: boolean; refreshAgeMs?: number } = {},
): Promise<{ token: string; secret: CorosSecret }> {
  const secret = await readCorosSecret(admin, ownerId);
  if (!secret) throw new Error("还没有连接 COROS");

  const now = Date.now();
  const expired = now >= secret.expires_at - EXPIRY_SKEW_MS;
  const reconnect = secret.needs_reconnect === true;
  const aged = opts.refreshAgeMs
    ? now - (secret.refreshed_at || 0) >= opts.refreshAgeMs
    : false;

  if (!opts.force && !reconnect && !expired && !aged) {
    return { token: secret.access_token, secret };
  }

  try {
    const refreshed = await refreshSecret(corosBase(), secret);
    const saved = await persistRefreshedSecret(admin, ownerId, secret, refreshed);
    return { token: saved.access_token, secret: saved };
  } catch (e) {
    // 并发刷新时另一个请求可能已经换好了新 token，直接用它。
    const latest = await readCorosSecret(admin, ownerId);
    if (latest && latest.access_token !== secret.access_token && !latest.needs_reconnect) {
      return { token: latest.access_token, secret: latest };
    }
    // 只是「提前续期」失败、access_token 还没到期时，继续用旧的，不阻断同步。
    if (!opts.force && !expired) {
      return { token: secret.access_token, secret };
    }
    throw e;
  }
}
