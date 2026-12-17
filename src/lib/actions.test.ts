import { describe, expect, it } from "vitest";
import { isDupError, isNetworkError } from "./actions";

describe("isNetworkError", () => {
  it("PostgREST / Postgres 带 code 的错误不算网络错误", () => {
    expect(isNetworkError({ code: "23503", message: "violates foreign key" })).toBe(false);
    expect(isNetworkError({ code: "42501", message: "permission denied" })).toBe(false);
  });

  it("fetch TypeError 与网络文案算网络错误", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkError(new Error("NetworkError when attempting to fetch resource"))).toBe(true);
    expect(isNetworkError(new Error("The operation was aborted"))).toBe(true);
  });

  it("普通业务错误不算网络错误", () => {
    expect(isNetworkError(new Error("保存失败"))).toBe(false);
  });
});

describe("isDupError", () => {
  it("识别唯一键冲突", () => {
    expect(isDupError({ code: "23505", message: "duplicate key value" })).toBe(true);
    expect(isDupError(new Error("保存失败"))).toBe(false);
  });
});
