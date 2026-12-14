import { GarminAuthError } from "./auth";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Personal API GET，401 抛 GarminAuthError，429/5xx 短暂重试两次。 */
export async function garminGet(
  baseUrl: string,
  token: string,
  path: string,
  query: Record<string, string | number | undefined> = {},
): Promise<unknown> {
  const url = new URL(`${baseUrl.replace(/\/$/, "")}${path}`);
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }

  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      throw new Error(
        `连接 Garmin 失败：${e instanceof Error ? e.message : String(e)}`,
      );
    }

    if (res.status === 401 || res.status === 403) {
      throw new GarminAuthError("Garmin 令牌被拒绝，需要重新生成 Key", "token_refused");
    }

    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      const raw = res.headers.get("retry-after");
      const retry = raw && Number.isFinite(Number(raw)) ? Math.min(30, Number(raw)) : 1;
      await sleep(retry * 1000 * (attempt + 1));
      continue;
    }

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(
        `Garmin 接口返回 HTTP ${res.status}${text ? `：${text.slice(0, 160)}` : ""}`,
      );
    }

    const text = await res.text();
    if (!text.trim()) return null;
    try {
      return JSON.parse(text);
    } catch {
      throw new Error("Garmin 返回的不是 JSON");
    }
  }
}
