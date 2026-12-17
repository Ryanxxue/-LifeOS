import { describe, expect, it } from "vitest";
import {
  dedupeActivities,
  garminFieldUsable,
  isSameActivity,
  mergeHealthSources,
  sourceLabel,
} from "./merge";
import { sourceRank } from "./health-write";

describe("mergeHealthSources", () => {
  it("同一天 Garmin 优先，COROS 只补缺失字段", () => {
    const out = mergeHealthSources(
      [
        {
          day: "2026-12-14",
          row: { sleep_total: 7.5, steps: 9000, hrv: 64 },
        },
      ],
      [
        {
          day: "2026-12-14",
          row: { steps: 8000, training_load: 61, stress: 30 },
        },
      ],
    );

    expect(out).toEqual([
      {
        day: "2026-12-14",
        row: {
          sleep_total: 7.5,
          steps: 9000,
          hrv: 64,
          training_load: 61,
          stress: 30,
        },
        source: "garmin+coros",
      },
    ]);
  });

  it("只有一边有数据时标出真实来源", () => {
    const out = mergeHealthSources(
      [{ day: "2026-12-13", row: { steps: 7000 } }],
      [{ day: "2026-12-12", row: { sleep_total: 6.8 } }],
    );
    expect(out.map((x) => [x.day, x.source])).toEqual([
      ["2026-12-12", "coros"],
      ["2026-12-13", "garmin"],
    ]);
  });

  it("空行不会写入", () => {
    const out = mergeHealthSources(
      [{ day: "2026-12-14", row: {} }],
      [{ day: "2026-12-13", row: {} }],
    );
    expect(out).toEqual([]);
  });
});

describe("isSameActivity", () => {
  it("同一天、同类、时长接近视为同一场", () => {
    expect(
      isSameActivity(
        { day: "2026-12-14", type: "running", duration_sec: 2700 },
        { day: "2026-12-14", type: "run", duration_sec: 2640 },
      ),
    ).toBe(true);
    expect(
      isSameActivity(
        { day: "2026-12-14", type: "lap_swimming", duration_sec: 1800 },
        { day: "2026-12-14", type: "swim", duration_sec: 2000 },
      ),
    ).toBe(true);
  });

  it("不同天、不同类型或时长差太多不合并", () => {
    expect(
      isSameActivity(
        { day: "2026-12-14", type: "running", duration_sec: 2700 },
        { day: "2026-12-15", type: "running", duration_sec: 2700 },
      ),
    ).toBe(false);
    expect(
      isSameActivity(
        { day: "2026-12-14", type: "running", duration_sec: 2700 },
        { day: "2026-12-14", type: "cycling", duration_sec: 2700 },
      ),
    ).toBe(false);
    expect(
      isSameActivity(
        { day: "2026-12-14", type: "running", duration_sec: 1200 },
        { day: "2026-12-14", type: "running", duration_sec: 3600 },
      ),
    ).toBe(false);
  });
});

describe("garminFieldUsable", () => {
  it("拒绝会把 COROS 有效值覆盖掉的 0 / 异常值", () => {
    expect(garminFieldUsable("steps", 0)).toBe(false);
    expect(garminFieldUsable("sleep_total", 0.1)).toBe(false);
    expect(garminFieldUsable("hrv", 0)).toBe(false);
    expect(garminFieldUsable("resting_hr", 0)).toBe(false);
    expect(garminFieldUsable("steps", 8000)).toBe(true);
    expect(garminFieldUsable("sleep_total", 7.5)).toBe(true);
    expect(garminFieldUsable("stress", 0)).toBe(true);
  });
});

describe("dedupeActivities", () => {
  it("读取时隐藏 COROS 重复记录，Garmin 全部保留", () => {
    const rows = [
      { external_id: "coros-1", day: "2026-12-14", type: "run", duration_sec: 1800 },
      { external_id: "garmin-1", day: "2026-12-14", type: "running", duration_sec: 1800 },
      { external_id: "coros-2", day: "2026-12-14", type: "cycling", duration_sec: 1800 },
      { external_id: "garmin-2", day: "2026-12-14", type: "running", duration_sec: 3000 },
    ];
    expect(dedupeActivities(rows).map((r) => r.external_id)).toEqual([
      "garmin-1",
      "coros-2",
      "garmin-2",
    ]);
  });

  it("没有 Garmin 记录时原样返回", () => {
    const rows = [{ external_id: "coros-1", day: "2026-12-14", type: "run" }];
    expect(dedupeActivities(rows)).toBe(rows);
  });
});

describe("sourceLabel", () => {
  it("展示用来源名称", () => {
    expect(sourceLabel("garmin")).toBe("Garmin");
    expect(sourceLabel("coros")).toBe("COROS");
    expect(sourceLabel("garmin+coros")).toBe("Garmin + COROS");
    expect(sourceLabel("apple-health")).toBe("apple-health");
    expect(sourceLabel("manual")).toBe("手动");
    expect(sourceLabel("manual+garmin+coros")).toBe("手动 + Garmin + COROS");
  });
});

describe("sourceRank", () => {
  it("手动 > Garmin > COROS > 外部 API", () => {
    expect(sourceRank("manual")).toBeGreaterThan(sourceRank("garmin"));
    expect(sourceRank("garmin")).toBeGreaterThan(sourceRank("coros"));
    expect(sourceRank("coros")).toBeGreaterThan(sourceRank("apple-health"));
    expect(sourceRank("manual")).toBeGreaterThan(sourceRank("garmin+coros"));
  });
});
