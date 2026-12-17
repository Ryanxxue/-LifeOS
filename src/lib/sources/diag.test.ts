import { describe, expect, it } from "vitest";
import { capItems, capLines, capText } from "./diag";

describe("capText", () => {
  it("截断长文本并保留省略号", () => {
    const out = capText("a".repeat(50), 10);
    expect(out).toBe("aaaaaaaaaa…");
    expect(capText("short", 10)).toBe("short");
  });

  it("处理 Error 与对象", () => {
    expect(capText(new Error("token expired"), 100)).toBe("token expired");
    expect(capText({ a: 1 }, 100)).toBe('{"a":1}');
    expect(capText(null, 100)).toBe("null");
  });
});

describe("capLines", () => {
  it("保留最后 N 条并限制每条长度", () => {
    const lines = Array.from({ length: 50 }, (_, i) => `line-${i}-${"x".repeat(30)}`);
    const out = capLines(lines, 5, 12);
    expect(out).toHaveLength(5);
    expect(out[0].startsWith("line-45")).toBe(true);
    expect(out[4].startsWith("line-49")).toBe(true);
    expect(out.every((s) => s.length <= 13)).toBe(true);
  });

  it("非数组返回空数组", () => {
    expect(capLines(undefined)).toEqual([]);
    expect(capLines("oops")).toEqual([]);
  });
});

describe("capItems", () => {
  it("保留最后 N 项", () => {
    expect(capItems([1, 2, 3, 4], 2)).toEqual([3, 4]);
    expect(capItems(null)).toEqual([]);
  });
});
