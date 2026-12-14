/** COROS 官方 MCP 客户端（服务端专用）。 */

import { anySignal } from "@/lib/abort";

export class McpError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly body?: string,
  ) {
    super(message);
    this.name = "McpError";
  }
}

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: { properties?: Record<string, unknown> };
}

export interface ToolResult {
  kind: "json" | "text";
  value: unknown;
  raw: string;
}

let reqId = 1;

async function post(
  base: string,
  token: string,
  payload: Record<string, unknown>,
  sessionId: string | null,
  signal?: AbortSignal,
): Promise<{ json: Record<string, unknown>; sessionId: string | null }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${token}`,
  };
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;

  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    cache: "no-store",
    signal: anySignal([AbortSignal.timeout(25_000), signal]),
  });
  const sid =
    res.headers.get("mcp-session-id") || res.headers.get("Mcp-Session-Id") || null;
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  const raw = await res.text();

  if (!res.ok && !ct.includes("event-stream")) {
    throw new McpError(`MCP 请求失败 ${res.status}：${raw.slice(0, 160)}`, res.status, raw);
  }
  if (ct.includes("event-stream")) {
    for (const line of raw.split(/\r?\n/)) {
      if (line.startsWith("data:")) {
        const body = line.slice(5).trim();
        if (!body) continue;
        try {
          const j = JSON.parse(body);
          if (j && (j.result !== undefined || j.error)) return { json: j, sessionId: sid };
        } catch {}
      }
    }
    throw new Error("未能解析 MCP 流式响应");
  }
  try {
    return { json: JSON.parse(raw), sessionId: sid };
  } catch {
    throw new Error("MCP 响应不是 JSON");
  }
}

export class McpSession {
  private sessionId: string | null = null;

  constructor(
    private base: string,
    private token: string,
    private signal?: AbortSignal,
  ) {}

  async init(): Promise<void> {
    const { json, sessionId } = await post(
      this.base,
      this.token,
      {
        jsonrpc: "2.0",
        id: reqId++,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "lifeos", version: "1.0.0" },
        },
      },
      null,
      this.signal,
    );
    this.sessionId = sessionId;
    if (json.error) {
      const err = json.error as { message?: string };
      throw new Error(`MCP 初始化失败：${err.message || ""}`);
    }
    try {
      await post(
        this.base,
        this.token,
        { jsonrpc: "2.0", method: "notifications/initialized" },
        this.sessionId,
        this.signal,
      );
    } catch {
      // 通知失败不致命
    }
  }

  async listTools(): Promise<McpTool[]> {
    const { json } = await post(
      this.base,
      this.token,
      { jsonrpc: "2.0", id: reqId++, method: "tools/list", params: {} },
      this.sessionId,
      this.signal,
    );
    if (json.error) {
      const err = json.error as { message?: string };
      throw new Error(`获取工具列表失败：${err.message || ""}`);
    }
    const result = (json.result || {}) as { tools?: McpTool[] };
    return result.tools || [];
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    const { json } = await post(
      this.base,
      this.token,
      {
        jsonrpc: "2.0",
        id: reqId++,
        method: "tools/call",
        params: { name, arguments: args },
      },
      this.sessionId,
      this.signal,
    );
    if (json.error) {
      const err = json.error as { message?: string };
      throw new Error(err.message || "MCP 调用失败");
    }
    const result = (json.result || {}) as {
      structuredContent?: unknown;
      content?: { type: string; text?: string }[];
    };

    if (result.structuredContent !== undefined) {
      return {
        kind: "json",
        value: result.structuredContent,
        raw: JSON.stringify(result.structuredContent).slice(0, 400),
      };
    }

    let txt = "";
    if (Array.isArray(result.content)) {
      txt = result.content.filter((x) => x && x.type === "text").map((x) => x.text || "").join("\n");
    } else if (typeof result === "string") {
      txt = result;
    } else {
      return { kind: "json", value: result, raw: JSON.stringify(result).slice(0, 400) };
    }

    const t = txt.trim();
    if (t.startsWith('"')) {
      try {
        const parsed = JSON.parse(t);
        if (typeof parsed === "string") {
          return { kind: "text", value: parsed, raw: parsed.slice(0, 400) };
        }
      } catch {}
    }
    try {
      return { kind: "json", value: JSON.parse(t), raw: t.slice(0, 400) };
    } catch {}
    return { kind: "text", value: txt, raw: txt.slice(0, 400) };
  }
}
