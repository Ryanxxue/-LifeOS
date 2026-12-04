import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  dayKey,
  fmtClock,
  lastDays,
  monthGrid,
  parseDay,
  weekStart,
} from "@/lib/date";

describe("date", () => {
  it("跨月加减不跑偏", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
  });

  it("本地日期不会因时区少一天", () => {
    const d = new Date(2026, 11, 3, 23, 30);
    expect(dayKey(d)).toBe("2026-12-03");
    expect(parseDay("2026-12-03").getDate()).toBe(3);
  });

  it("周一是一周第一天（周日 -6）", () => {
    // 2026-12-03 是周四
    expect(weekStart("2026-12-03")).toBe("2026-11-29");
  });

  it("月视图补齐整周", () => {
    const weeks = monthGrid(2026, 12);
    expect(weeks.length).toBeGreaterThanOrEqual(5);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks.flat().filter(Boolean)).toContain("2026-12-31");
  });

  it("addMonths 总落在月初", () => {
    expect(addMonths("2026-01-31", 1).getMonth()).toBe(1);
    expect(addMonths("2026-01-31", 1).getDate()).toBe(1);
  });

  it("lastDays 包含今天且升序", () => {
    const d = lastDays(3, "2026-12-03");
    expect(d).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
  });

  it("fmtClock 处理空值", () => {
    expect(fmtClock(null)).toBe("");
    expect(fmtClock("2026-12-03T09:05:00Z")).toMatch(/12月3日/);
  });
});
