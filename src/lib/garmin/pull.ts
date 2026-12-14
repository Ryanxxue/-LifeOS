import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types";
import { getGarminToken, isGarminAuthError, type GarminSecret } from "./auth";
import { syncGarmin, type GarminSyncResult } from "./sync";

type Admin = SupabaseClient<Database>;

export interface GarminPullResult {
  result: GarminSyncResult;
  secret: GarminSecret;
}

/** 拉取 Garmin 数据；令牌 401 时强制换一次 token 再重试。 */
export async function pullGarmin(
  admin: Admin,
  ownerId: string,
  secret: GarminSecret,
  days = 7,
  endDay?: string,
  signal?: AbortSignal,
): Promise<GarminPullResult> {
  const first = await getGarminToken(admin, ownerId, secret, { signal });
  try {
    return {
      result: await syncGarmin(first.secret.base_url, first.token, days, endDay, signal),
      secret: first.secret,
    };
  } catch (e) {
    if (!isGarminAuthError(e)) throw e;
    const fresh = await getGarminToken(admin, ownerId, first.secret, { force: true, signal });
    return {
      result: await syncGarmin(fresh.secret.base_url, fresh.token, days, endDay, signal),
      secret: fresh.secret,
    };
  }
}
