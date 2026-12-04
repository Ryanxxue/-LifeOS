import { describe, expect, it } from "vitest";
import {
  compactDay,
  isoDay,
  mapCorosJson,
  mergeHealthMap,
  parseCorosText,
} from "@/lib/coros/parse";

describe("COROS 文本报告解析", () => {
  it("每日健康：日期块、步数、压力、睡眠", () => {
    const text = `---20261202---
Steps: 8,123
Stress: Avg 32
Sleep: Total: 7h 12m | Deep: 1h 20m | Light: 4h 10m | REM: 1h 42m
---20261203---
Steps: 1200
Stress: Avg 55`;
    const out = parseCorosText("queryDailyHealthData", text);
    expect(out.health).toHaveLength(2);
    expect(out.health[0]).toMatchObject({
      day: "2026-12-02",
      row: { steps: 8123, stress: 32, sleep_total: 7.2, sleep_deep: 1.3 },
    });
    expect(out.health[1].row.steps).toBe(1200);
  });

  it("睡眠概览按比例换算深睡/REM", () => {
    const text = `2026-12-02
Main Sleep (asleep): 8h 0m
Deep Sleep Ratio: 20%
Light Sleep Ratio: 50%
REM Ratio: 25%`;
    const out = parseCorosText("querySleepOverview", text);
    expect(out.health[0].day).toBe("2026-12-02");
    expect(out.health[0].row.sleep_total).toBe(8);
    expect(out.health[0].row.sleep_deep).toBe(1.6);
    expect(out.health[0].row.sleep_rem).toBe(2);
  });

  it("HRV / 静息心率 / 压力", () => {
    const hrv = parseCorosText(
      "querySleepHrv",
      `2026-12-02:
HRV Avg: 56 ms
2026-12-03:
HRV Avg: 61 ms

Sleep HRV Time Series`,
    );
    expect(hrv.health.map((x) => x.row.hrv)).toEqual([56, 61]);

    const rhr = parseCorosText("queryRestingHeartRate", "2026-12-02: 52 bpm");
    expect(rhr.health[0].row.resting_hr).toBe(52);

    const stress = parseCorosText(
      "queryStressLevel",
      "2026-12-02:\nAverage Stress: 40",
    );
    expect(stress.health[0].row.stress).toBe(40);
  });

  it("训练负荷", () => {
    const text = `2026-12-02
Short-Term Load: 320

2026-12-03
Short-Term Load: 410`;
    const out = parseCorosText("queryTrainingLoadAssessment", text);
    expect(out.health.map((x) => x.row.training_load)).toEqual([320, 410]);
  });

  it("运动记录：只保留白名单字段", () => {
    const text = `1. Morning Run — 2026-12-02
LabelId: act-1
SportType: run
Duration: 00:32:10
Distance: 5.2 km
Avg HR: 145 bpm
Calories: 320 kcal`;
    const out = parseCorosText("querySportRecords", text);
    expect(out.activities).toHaveLength(1);
    expect(out.activities[0]).toMatchObject({
      external_id: "act-1",
      day: "2026-12-02",
      type: "run",
      duration_sec: 1930,
      distance_m: 5200,
      avg_hr: 145,
      calories: 320,
    });
  });

  it("越界值不写入，并记录诊断", () => {
    const text = `---20261202---
Steps: 999999999
Stress: Avg 400`;
    const out = parseCorosText("queryDailyHealthData", text);
    expect(out.health).toHaveLength(0);
    expect(out.issues.length).toBeGreaterThan(0);
  });

  it("date helpers", () => {
    expect(isoDay("20261202")).toBe("2026-12-02");
    expect(isoDay("2026-12-02")).toBe("2026-12-02");
    expect(isoDay("bad")).toBeNull();
    expect(compactDay("2026-12-02")).toBe("20261202");
  });
});

describe("COROS JSON 兼容路径", () => {
  it("结构化返回按 schema 映射", () => {
    const out = mapCorosJson(
      "queryDailyHealthData",
      [{ date: "2026-12-02", steps: 5000, hrv: 60, restingHeartRate: 50 }],
      "2026-12-03",
    );
    expect(out.health[0].day).toBe("2026-12-02");
    expect(out.health[0].row).toMatchObject({ steps: 5000, hrv: 60, resting_hr: 50 });
  });

  it("mergeHealthMap 可只填空缺", () => {
    const map: Record<string, Record<string, number>> = {};
    mergeHealthMap(map, [{ day: "d1", row: { sleep_total: 7 } }]);
    mergeHealthMap(map, [{ day: "d1", row: { sleep_total: 9, hrv: 50 } }], true);
    expect(map.d1).toMatchObject({ sleep_total: 7, hrv: 50 });
  });
});
