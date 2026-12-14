import { describe, expect, it } from "vitest";
import { mapGarminActivities, mapGarminHealth } from "./parse";
import { GarminAuthError, garminRegionOf, isGarminAuthError, jwtExpiryMs, parseGarminToken } from "./auth";

function jwt(exp: number, extra: Record<string, unknown> = {}) {
  const payload = Buffer.from(JSON.stringify({ exp, ...extra }))
    .toString("base64")
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  return `header.${payload}.signature`;
}

describe("mapGarminHealth", () => {
  it("合并日常汇总、HRV、睡眠，并换算成 health_daily 单位", () => {
    const rows = mapGarminHealth({
      summaries: {
        data: [
          {
            calendarDate: "2026-12-14",
            movement: { steps: { value: 8123 } },
            heartRate: { restingValue: 51 },
            stress: { avgLevel: 30 },
          },
          {
            date: "2026-12-13",
            totalSteps: 7000,
            restingHeartRate: 52,
            averageStressLevel: -1,
          },
        ],
      },
      hrvs: {
        hrvSummaries: [
          { calendarDate: "2026-12-14", lastNightAvg: 64, weeklyAvg: 61 },
          { calendarDate: "2026-12-12", lastNightAvg: 0 },
        ],
      },
      sleeps: [
        {
          calendarDate: "2026-12-14",
          sleepTimeSeconds: 27000,
          deepSleepSeconds: 5400,
          remSleepSeconds: 7200,
          lightSleepSeconds: 14400,
        },
      ],
    });

    expect(rows).toEqual([
      {
        day: "2026-12-13",
        row: { steps: 7000, resting_hr: 52 },
      },
      {
        day: "2026-12-14",
        row: {
          steps: 8123,
          resting_hr: 51,
          stress: 30,
          hrv: 64,
          sleep_total: 7.5,
          sleep_deep: 1.5,
          sleep_rem: 2,
          sleep_light: 4,
        },
      },
    ]);
  });

  it("兼容 dailySleepDTO 嵌套和只给分期的睡眠", () => {
    const rows = mapGarminHealth({
      sleeps: [
        {
          calendarDate: "2026-12-11",
          dailySleepDTO: {
            deepSleepSeconds: 3600,
            remSleepSeconds: 3600,
            lightSleepSeconds: 7200,
          },
        },
      ],
    });
    expect(rows[0].row).toEqual({
      sleep_total: 4,
      sleep_deep: 1,
      sleep_rem: 1,
      sleep_light: 2,
    });
  });

  it("不认识的日期和空数据直接跳过", () => {
    expect(mapGarminHealth({})).toEqual([]);
    expect(
      mapGarminHealth({
        summaries: [{ foo: "bar" }],
        hrvs: { hrvSummaries: [{ calendarDate: "2026-12-14", lastNightAvg: 60 }] },
      }),
    ).toEqual([{ day: "2026-12-14", row: { hrv: 60 } }]);
  });
});

describe("mapGarminActivities", () => {
  it("映射运动记录并生成稳定的 external_id", () => {
    const rows = mapGarminActivities([
      {
        activityId: 42,
        activityName: "Morning Run",
        startTimeLocal: "2026-12-14 07:00:00",
        activityType: { typeKey: "trail_running" },
        duration: 2700.4,
        distance: 10000,
        averageHR: 148.2,
        calories: 512,
      },
      { activityId: 43, activityType: "cycling", startTimeLocal: "bad" },
    ]);
    expect(rows).toEqual([
      {
        external_id: "garmin-42",
        day: "2026-12-14",
        type: "trail_running",
        name: "Morning Run",
        duration_sec: 2700,
        distance_m: 10000,
        avg_hr: 148,
        calories: 512,
      },
    ]);
  });
});

describe("Garmin token helpers", () => {
  it("解析裸 JWT、带引号和 JSON 三种令牌响应", () => {
    const token = jwt(2_000_000_000);
    expect(parseGarminToken(token).token).toBe(token);
    expect(parseGarminToken(`"${token}"\n`).token).toBe(token);
    expect(parseGarminToken(JSON.stringify({ access_token: token, expires_in: 86400 })).token).toBe(
      token,
    );
    expect(parseGarminToken(token).expiresAt).toBe(2_000_000_000_000);
  });

  it("无效响应抛错", () => {
    expect(() => parseGarminToken("")).toThrow(/空令牌/);
    expect(() => parseGarminToken("<html>bad</html>")).toThrow(/没有可用令牌/);
  });

  it("读取 JWT 过期时间和区域", () => {
    expect(jwtExpiryMs(jwt(1_700_000_000))).toBe(1_700_000_000_000);
    expect(jwtExpiryMs("not-a-jwt")).toBe(null);
    expect(garminRegionOf("https://personal.connectapi.garmin.cn")).toBe("cn");
    expect(garminRegionOf("https://personal.connectapi.garmin.com")).toBe("com");
  });

  it("只有 Key 被拒/令牌被拒才算认证失败", () => {
    expect(isGarminAuthError(new GarminAuthError("x", "key_refused"))).toBe(true);
    expect(isGarminAuthError(new GarminAuthError("x", "token_refused"))).toBe(true);
    expect(isGarminAuthError(new GarminAuthError("x", "token_http"))).toBe(false);
    expect(isGarminAuthError(new Error("Garmin 令牌服务返回 HTTP 500"))).toBe(false);
    expect(isGarminAuthError(new Error("Garmin 接口返回 HTTP 401"))).toBe(true);
  });
});
