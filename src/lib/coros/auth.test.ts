import { describe, expect, it } from "vitest";
import { CorosAuthError, isCorosAuthError } from "./auth";
import { McpError } from "./mcp";

describe("isCorosAuthError", () => {
  it("识别 MCP 的 401/403", () => {
    expect(isCorosAuthError(new McpError("MCP 请求失败 401", 401))).toBe(true);
    expect(isCorosAuthError(new McpError("MCP 请求失败 403", 403))).toBe(true);
    expect(isCorosAuthError(new McpError("MCP 请求失败 500", 500))).toBe(false);
  });

  it("识别令牌/toKen 失效文案", () => {
    expect(isCorosAuthError(new Error("MCP 初始化失败：High risk of session"))).toBe(true);
    expect(isCorosAuthError(new Error("session expired"))).toBe(true);
    expect(isCorosAuthError(new CorosAuthError("授权已失效"))).toBe(true);
  });

  it("不把普通网络错误当成授权失败", () => {
    expect(isCorosAuthError(new Error("fetch failed"))).toBe(false);
    expect(isCorosAuthError(new Error("MCP 响应不是 JSON"))).toBe(false);
  });
});
