import { describe, expect, it } from "vitest";
import { mean } from "@/lib/stats";

describe("stats", () => {
  it("mean 和空数组", () => {
    expect(mean([1, 2, 3])).toBe(2);
    expect(mean([0, 10])).toBe(5);
    expect(mean([])).toBeNull();
  });
});
