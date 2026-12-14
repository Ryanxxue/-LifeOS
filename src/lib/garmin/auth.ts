import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/types";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { anySignal } from "@/lib/abort";

export const GARMIN_BASE_COM = "https://personal.connectapi.garmin.com";
export const GARMIN_BASE_CN = "https://personal.connectapi.garmin.cn";
export const GARMIN_TOKEN_PATH =
  "/personalapitoken-service/personal-api/personal-api-key/token";

export type GarminRegion = "com" | "cn";

export function garminBase(region: GarminRegion): string {
  return region === "cn" ? GARMIN_BASE_CN : GARMIN_BASE_COM;
}

export function garminRegionOf(baseUrl: string | null | undefined): GarminRegion {
  return String(baseUrl || "").includes("garmin.cn") ? "cn" : "com";
}

export interface GarminSecret {
  api_key: string;
  base_url: string;
  hint: string;
  connected_at: string;
  access_token?: string;
  token_expires_at?: number;
  last_sync?: string | null;
  last_error?: string | null;
  last_run?: unknown;
  needs_reconnect?: boolean;
}

export class GarminAuthError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "GarminAuthError";
  }
}

export function isGarminAuthError(e: unknown): boolean {
  if (e instanceof GarminAuthError) {
    return e.code === "key_refused" || e.code === "token_refused";
  }
  const msg = e instanceof Error ? e.message : String(e);
  return /(^|\D)(401|403)(\D|$)|unauthor|invalid.*token|token.*(expired|invalid)/i.test(
    msg,
  );
}

type Admin = SupabaseClient<Database>;

export async function readGarminSecret(admin: Admin, ownerId: string): Promise<GarminSecret | null> {
  const { data } = await admin
    .from("integration_secrets")
    .select("data")
    .eq("owner_id", ownerId)
    .eq("provider", "garmin")
    .maybeSingle();
  if (!data?.data) return null;
  const raw = data.data as unknown as Partial<GarminSecret> & {
    api_key_enc?: string;
  };
  let apiKey = typeof raw.api_key === "string" ? raw.api_key : "";
  if (!apiKey && raw.api_key_enc) {
    try {
      apiKey = decryptSecret(raw.api_key_enc);
    } catch {
      throw new Error("Garmin Key 解密失败，请重新填写 API Key");
    }
  }
  if (!apiKey) return null;
  const { api_key_enc: _enc, ...rest } = raw;
  return { ...rest, api_key: apiKey } as GarminSecret;
}

export async function writeGarminSecret(
  admin: Admin,
  ownerId: string,
  secret: GarminSecret,
): Promise<void> {
  const { api_key, ...rest } = secret;
  const { error } = await admin.from("integration_secrets").upsert(
    {
      owner_id: ownerId,
      provider: "garmin",
      data: {
        ...rest,
        api_key_enc: encryptSecret(api_key),
      } as unknown as Json,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "owner_id,provider" },
  );
  if (error) throw error;
}

export function jwtExpiryMs(token: string): number | null {
  const parts = String(token).split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(Buffer.from(payload, "base64").toString("utf8")) as {
      exp?: unknown;
    };
    return typeof claims.exp === "number" && Number.isFinite(claims.exp)
      ? claims.exp * 1000
      : null;
  } catch {
    return null;
  }
}

export function parseGarminToken(text: string): { token: string; expiresAt: number } {
  const body = String(text ?? "").trim();
  if (!body) throw new Error("Garmin 返回了空令牌");
  let token = "";
  let expiresIn: number | null = null;
  if (body.startsWith("{")) {
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(body) as Record<string, unknown>;
    } catch {
      throw new Error("Garmin 令牌响应不是合法 JSON");
    }
    token = String(json.access_token ?? json.accessToken ?? json.token ?? "");
    expiresIn = Number(json.expires_in ?? json.expiresIn) || null;
  } else {
    token = body.replace(/^"|"$/g, "");
  }
  if (!/^[A-Za-z0-9._~+/=-]+$/.test(token)) {
    throw new Error("Garmin 令牌响应里没有可用令牌");
  }
  const expiresAt =
    jwtExpiryMs(token) ??
    (expiresIn ? Date.now() + expiresIn * 1000 : Date.now() + 23 * 3600 * 1000);
  return { token, expiresAt };
}

export async function exchangeGarminToken(
  apiKey: string,
  baseUrl: string,
  signal?: AbortSignal,
): Promise<{ token: string; expiresAt: number }> {
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}${GARMIN_TOKEN_PATH}`, {
    method: "POST",
    headers: {
      Authorization: `ApiKey ${apiKey}`,
      Accept: "text/plain, application/json",
    },
    cache: "no-store",
    signal: anySignal([AbortSignal.timeout(20_000), signal]),
  });
  const text = await res.text();
  if (res.status === 401 || res.status === 403) {
    throw new GarminAuthError(
      "Garmin 拒绝了 Personal API Key：Key 不正确、已过期或已删除",
      "key_refused",
    );
  }
  if (!res.ok) {
    throw new Error(`Garmin 令牌服务返回 HTTP ${res.status}`);
  }
  return parseGarminToken(text);
}

/** 缓存 24 小时令牌；提前一小时换新。 */
export async function getGarminToken(
  admin: Admin,
  ownerId: string,
  secret: GarminSecret,
  opts: { force?: boolean; signal?: AbortSignal } = {},
): Promise<{ token: string; secret: GarminSecret }> {
  const now = Date.now();
  if (
    !opts.force &&
    secret.access_token &&
    secret.token_expires_at &&
    secret.token_expires_at - 3600_000 > now
  ) {
    return { token: secret.access_token, secret };
  }

  const { token, expiresAt } = await exchangeGarminToken(
    secret.api_key,
    secret.base_url,
    opts.signal,
  );
  const next: GarminSecret = {
    ...secret,
    access_token: token,
    token_expires_at: expiresAt,
    needs_reconnect: false,
  };
  await writeGarminSecret(admin, ownerId, next);
  return { token, secret: next };
}
