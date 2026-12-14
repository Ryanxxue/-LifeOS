import { McpSession } from "./mcp";
import {
  READ_TOOLS,
  compactDay,
  mapCorosJson,
  mergeHealthMap,
  parseCorosText,
  type ActivityRow,
  type HealthPatch,
  type Issue,
} from "./parse";
import { addDays, todayInTimeZone } from "@/lib/date";

export interface CorosSyncResult {
  ok: boolean;
  health: { day: string; row: HealthPatch }[];
  activities: ActivityRow[];
  issues: Issue[];
  debug: string[];
  samples: { tool: string; kind: string; args: Record<string, unknown>; preview: string }[];
  toolsUsed: string[];
  error?: string;
}

/** 只调用白名单里的只读工具；create/update/upload 会改用户 COROS 数据，绝不触碰。 */
export async function syncCoros(
  base: string,
  token: string,
  days = 7,
  endDay?: string,
  signal?: AbortSignal,
): Promise<CorosSyncResult> {
  const n = Math.max(1, Math.min(14, days));
  const debug: string[] = [];
  const issues: Issue[] = [];
  const samples: CorosSyncResult["samples"] = [];
  const toolsUsed: string[] = [];
  const healthMap: Record<string, HealthPatch> = {};
  const activities: ActivityRow[] = [];

  const session = new McpSession(base, token, signal);
  await session.init();
  const tools = await session.listTools();
  if (!tools.length) throw new Error("没有获取到可用的数据接口");

  const to =
    endDay && /^\d{4}-\d{2}-\d{2}$/.test(endDay) ? endDay : todayInTimeZone();
  const fromDay = addDays(to, -(n - 1));

  const wanted: Record<string, (typeof tools)[number]> = {};
  for (const t of tools) if (t && READ_TOOLS[t.name]) wanted[t.name] = t;

  await Promise.all(
    Object.keys(READ_TOOLS).map(async (name) => {
      const tool = wanted[name];
      if (!tool) {
        debug.push(`${name}: 官方未提供，跳过`);
        return;
      }
      const allowed = Object.keys(tool.inputSchema?.properties || {});
      const candidate: Record<string, unknown> = {
        days: n,
        startDate: compactDay(fromDay),
        endDate: compactDay(to),
        limit: 50,
      };
      const args: Record<string, unknown> = {};
      for (const k of allowed) if (candidate[k] !== undefined) args[k] = candidate[k];

      let res;
      try {
        res = await session.callTool(name, args);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const issue: Issue = {
          tool: name,
          field: "(整条)",
          reason: `调用失败：${msg}`,
          sample: JSON.stringify(args),
          count: 1,
        };
        issues.push(issue);
        debug.push(`${name}: 调用失败 ${msg}`);
        return;
      }
      toolsUsed.push(name);
      samples.push({
        tool: name,
        kind: res.kind,
        args,
        preview: String(res.raw || "").slice(0, 400),
      });

      if (res.kind === "json") {
        const out = mapCorosJson(name, res.value, to);
        mergeHealthMap(healthMap, out.health);
        activities.push(...out.activities);
        issues.push(...out.issues);
        debug.push(`${name}: JSON 路径 ${out.health.length + out.activities.length} 条`);
        return;
      }

      const text = String(res.value || "");
      if (
        /must not be blank|must be in yyyyMMdd|anomalies detected|High risk of session/i.test(
          text,
        )
      ) {
        issues.push({
          tool: name,
          field: "(整条)",
          reason: `参数被官方拒绝：${text.slice(0, 160)}`,
          sample: JSON.stringify(args),
          count: 1,
        });
        debug.push(`${name}: 参数被拒 ${text.slice(0, 120)}`);
        return;
      }

      const out = parseCorosText(name, text);
      const fillOnly = READ_TOOLS[name] === "sleepOverview";
      mergeHealthMap(healthMap, out.health, fillOnly);
      activities.push(...out.activities);
      issues.push(...out.issues);
      debug.push(`${name}: 解析出 ${out.health.length || out.activities.length} 条`);
    }),
  );

  return {
    ok: true,
    health: Object.keys(healthMap).map((day) => ({ day, row: healthMap[day] })),
    activities,
    issues,
    debug,
    samples,
    toolsUsed,
  };
}
