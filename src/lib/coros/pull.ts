import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types";
import {
  corosBase,
  getFreshCorosToken,
  isCorosAuthError,
  readCorosSecret,
  type CorosSecret,
} from "./auth";
import { syncCoros, type CorosSyncResult } from "./sync";

type Admin = SupabaseClient<Database>;

export interface CorosPullResult {
  result: CorosSyncResult;
  secret: CorosSecret;
}

/** 拉取 COROS 数据，不写 health_daily；401 时用一次新 token 重试。 */
export async function pullCoros(
  admin: Admin,
  ownerId: string,
  days = 7,
  endDay?: string,
  signal?: AbortSignal,
): Promise<CorosPullResult> {
  const base = corosBase();
  let { token, secret } = await getFreshCorosToken(admin, ownerId, {
    refreshAgeMs: 12 * 60 * 60 * 1000,
  });

  try {
    return { result: await syncCoros(base, token, days, endDay, signal), secret };
  } catch (e) {
    if (!isCorosAuthError(e)) throw e;

    const latest = await readCorosSecret(admin, ownerId);
    if (latest?.access_token && latest.access_token !== token) {
      token = latest.access_token;
      secret = latest;
    } else {
      const refreshed = await getFreshCorosToken(admin, ownerId, { force: true });
      token = refreshed.token;
      secret = refreshed.secret;
    }
    return { result: await syncCoros(base, token, days, endDay, signal), secret };
  }
}
