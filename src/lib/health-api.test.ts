import { describe, expect, it } from "vitest";
import {
  bearerToken,
  createHealthToken,
  externalHealthSource,
  hashHealthToken,
  healthTokenId,
  isDayString,
  parseHealthPayload,
  tokenHashMatches,
} from "./health-api";

describe("parseHealthPayload", () => {
  it("接受数组并保留所有字段", () => {
    const r = parseHealthPayload([
      {
        day: "2026-12-14",
        sleep_total: 7.42,
        sleep_deep: 1.2,
        sleep_rem: 1.5,
        sleep_light: 4.7,
        hrv: 45,
        resting_hr: 52,
        stress: 30,
        training_load: 61,
        steps: 8123,
      },
    ]);
    expect(r.errorCount).toBe(0);
    expect(r.rows).toEqual([
      {
        day: "2026-12-14",
        sleep_total: 7.42,
        sleep_deep: 1.2,
        sleep_rem: 1.5,
        sleep_light: 4.7,
        hrv: 45,
        resting_hr: 52,
        stress: 30,
        training_load: 61,
        steps: 8123,
      },
    ]);
  });

  it("支持单天对象、day 别名和字符串数字", () => {
    const r = parseHealthPayload({ date: "2026-12-13", hrv: "48", steps: "9000.4" });
    expect(r.errorCount).toBe(0);
    expect(r.rows[0]).toEqual({ day: "2026-12-13", hrv: 48, steps: 9000 });
  });

  it("null 和空字符串表示没提供，不当成 0", () => {
    const r = parseHealthPayload({ day: "2026-12-12", hrv: null, steps: "" });
    expect(r.rows).toEqual([]);
    expect(r.errors[0]).toContain("没有可写入");
  });

  it("拒绝非法日期和越界值", () => {
    const r = parseHealthPayload([
      { day: "2026-02-30", hrv: 40 },
      { day: "2026-12-14", resting_hr: 5 },
      { day: "2026-12-14", steps: 999999 },
    ]);
    expect(r.rows).toEqual([]);
    expect(r.errorCount).toBe(3);
  });

  it("同一天重复时按字段合并", () => {
    const r = parseHealthPayload([
      { day: "2026-12-14", sleep_total: 7 },
      { day: "2026-12-14", hrv: 44 },
    ]);
    expect(r.rows).toEqual([{ day: "2026-12-14", sleep_total: 7, hrv: 44 }]);
  });

  it("读取 source 并限制长度", () => {
    const r = parseHealthPayload({
      source: "apple-health-shortcuts-with-a-very-long-name",
      days: [{ day: "2026-12-14", hrv: 40 }],
    });
    expect(r.source).toBe("apple-health-shortcuts-with-a-ve");
    expect(r.source?.length).toBe(32);
  });

  it("外部请求自报 manual/garmin/coros 会降级为 api", () => {
    for (const src of ["manual", "Manual", "garmin", "coros", "garmin+coros"]) {
      const r = parseHealthPayload({
        source: src,
        days: [{ day: "2026-12-14", hrv: 40 }],
      });
      expect(r.source).toBe("api");
    }
  });

  it("拒绝超过上限的批次", () => {
    const r = parseHealthPayload(
      Array.from({ length: 3 }, (_, i) => ({ day: `2026-12-0${i + 1}`, hrv: 40 })),
      2,
    );
    expect(r.rows).toEqual([]);
    expect(r.errors[0]).toContain("最多同步 2 天");
  });
});

describe("isDayString", () => {
  it("校验真实日期", () => {
    expect(isDayString("2026-12-14")).toBe(true);
    expect(isDayString("2024-02-29")).toBe(true);
    expect(isDayString("2026-02-29")).toBe(false);
    expect(isDayString("2026-1-1")).toBe(false);
  });
});

describe("token helpers", () => {
  it("生成带前缀的令牌，哈希可校验", () => {
    const { token, id, hash, hint } = createHealthToken();
    expect(token.startsWith("lhk_")).toBe(true);
    expect(token).toContain(`lhk_${id}_`);
    expect(healthTokenId(token)).toBe(id);
    expect(token.endsWith(hint)).toBe(true);
    expect(token).not.toBe(hash);
    expect(tokenHashMatches(hash, hashHealthToken(token))).toBe(true);
    expect(tokenHashMatches(hash, hashHealthToken(token + "x"))).toBe(false);
  });

  it("旧格式令牌没有 id", () => {
    expect(healthTokenId("lhk_abcdefghijklmnopqrstuvwxyz")).toBe(null);
  });

  it("从 Authorization 或 x-api-key 读取令牌", () => {
    const token = "lhk_abcdefghijklmnopqrstuvwxyz";
    expect(bearerToken(new Request("http://x", { headers: { authorization: `Bearer ${token}` } }))).toBe(token);
    expect(bearerToken(new Request("http://x", { headers: { "x-api-key": token } }))).toBe(token);
    expect(bearerToken(new Request("http://x", { headers: { authorization: "Bearer short" } }))).toBe(null);
  });
});

describe("externalHealthSource", () => {
  it("只允许低优先级来源名", () => {
    expect(externalHealthSource("manual")).toBe("api");
    expect(externalHealthSource("garmin")).toBe("api");
    expect(externalHealthSource("coros")).toBe("api");
    expect(externalHealthSource("garmin+coros")).toBe("api");
    expect(externalHealthSource("apple-health")).toBe("apple-health");
    expect(externalHealthSource("")).toBe("api");
    expect(externalHealthSource(null)).toBe("api");
    expect(externalHealthSource("bad source!")).toBe("badsource");
  });
});
