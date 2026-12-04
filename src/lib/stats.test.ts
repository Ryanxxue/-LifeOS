import { describe, expect, it } from "vitest";
import { mean, pValue, pearson, slope, strengthOf } from "@/lib/stats";

describe("stats", () => {
  it("mean 和空数组", () => {
    expect(mean([1, 2, 3])).toBe(2);
    expect(mean([])).toBeNull();
  });

  it("完全正相关 r=1", () => {
    const r = pearson([1, 2, 3, 4], [2, 4, 6, 8]);
    expect(r).toBeCloseTo(1, 6);
  });

  it("完全负相关 r=-1", () => {
    const r = pearson([1, 2, 3, 4], [8, 6, 4, 2]);
    expect(r).toBeCloseTo(-1, 6);
  });

  it("常数序列返回 null", () => {
    expect(pearson([1, 1, 1], [1, 2, 3])).toBeNull();
    expect(pearson([1, 2], [1, 2])).toBeNull();
  });

  it("p 值：强相关 + 足够样本应显著", () => {
    const xs = [1, 2, 3, 4, 5, 6, 7, 8];
    const ys = [2, 4, 6, 8, 10, 12, 14, 16];
    expect(pValue(0.99, xs.length)).toBeLessThan(0.01);
  });

  it("相关系数强度文案", () => {
    expect(strengthOf(0.05)).toBe("几乎没有");
    expect(strengthOf(0.4)).toBe("中等");
    expect(strengthOf(-0.8)).toBe("强");
  });

  it("斜率方向", () => {
    expect(slope([1, 2, 3], [3, 5, 7])).toBeCloseTo(2);
    expect(slope([1, 2, 3], [7, 5, 3])).toBeCloseTo(-2);
  });
});
