import { describe, expect, it } from "vitest";
import { mergeHealthSources } from "./merge";
import { isSameActivity } from "./merge";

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
