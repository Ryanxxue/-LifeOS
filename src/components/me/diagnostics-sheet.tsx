"use client";

import { Sheet } from "@/components/ui/sheet";
import { useLifeData } from "@/lib/use-life";
import { fmtClock } from "@/lib/date";
import { Icon } from "@/components/ui/icon";

interface Diag {
  at?: string;
  ok?: boolean;
  phase?: string;
  error?: string;
  tools?: string[];
  log?: string[];
  warnings?: { tool: string; field: string; reason: string; sample: string; count: number }[];
  samples?: { tool: string; kind: string; args: Record<string, unknown>; preview: string }[];
  parsed?: { healthDays?: number; activities?: number; days?: string[] };
  writeErrors?: string[];
}

export function DiagnosticsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data } = useLifeData();
  const diag = data?.kv["coros_last_run"] as unknown as Diag | undefined;

  return (
    <Sheet open={open} onClose={onClose} title="COROS 同步诊断">
      {!diag ? (
        <div className="card" style={{ margin: "0 14px" }}>
          <div className="empty">还没有同步记录。连接 COROS 后点一次「同步身体数据」。</div>
        </div>
      ) : (
        <>
          <div className="card" style={{ margin: "0 14px 10px", padding: "12px 16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className={"dot" + (diag.ok ? "" : " off")} />
              <span style={{ fontWeight: 600 }}>{diag.ok ? "上次同步成功" : "上次同步有问题"}</span>
              <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--text-3)" }}>
                {fmtClock(diag.at || null)}
              </span>
            </div>
            {diag.error && (
              <div style={{ color: "var(--red)", fontSize: 12.5, marginTop: 8, lineHeight: 1.6 }}>
                {diag.error}
              </div>
            )}
            {diag.parsed && (
              <div style={{ color: "var(--text-2)", fontSize: 12.5, marginTop: 8 }}>
                写入 {diag.parsed.healthDays ?? 0} 天身体数据 · {diag.parsed.activities ?? 0} 条运动
                {diag.tools?.length ? ` · 调用 ${diag.tools.length} 个接口` : ""}
              </div>
            )}
            {diag.writeErrors && diag.writeErrors.length > 0 && (
              <div style={{ color: "var(--orange)", fontSize: 12, marginTop: 6 }}>
                {diag.writeErrors.slice(0, 3).join("；")}
              </div>
            )}
          </div>

          {diag.warnings && diag.warnings.length > 0 && (
            <>
              <div className="gtitle" style={{ margin: "10px 20px 8px" }}>
                未识别的字段 · {diag.warnings.length}
              </div>
              <div className="card" style={{ margin: "0 14px 10px", padding: "4px 14px" }}>
                {diag.warnings.map((w, i) => (
                  <div key={i} style={{ padding: "8px 0", borderTop: i ? "1px solid var(--sep)" : 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 500 }}>
                      {w.tool} · {w.field}
                      {w.count > 1 ? ` ×${w.count}` : ""}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-3)", marginTop: 2, lineHeight: 1.5 }}>
                      {w.reason}
                      {w.sample ? `（样本：${w.sample}）` : ""}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="gtitle" style={{ margin: "10px 20px 8px" }}>
            同步日志
          </div>
          <div className="card" style={{ margin: "0 14px 10px", padding: "10px 14px" }}>
            {(diag.log || []).map((line, i) => (
              <div
                key={i}
                style={{ fontSize: 12, color: "var(--text-2)", lineHeight: 1.7, fontFamily: "ui-monospace, monospace" }}
              >
                {line}
              </div>
            ))}
            {(!diag.log || !diag.log.length) && (
              <div style={{ fontSize: 12, color: "var(--text-3)" }}>没有日志</div>
            )}
          </div>

          {diag.samples && diag.samples.length > 0 && (
            <>
              <div className="gtitle" style={{ margin: "10px 20px 8px" }}>
                原始返回样本
              </div>
              <div className="card" style={{ margin: "0 14px 10px", padding: "10px 14px" }}>
                {diag.samples.map((s, i) => (
                  <details key={i} style={{ padding: "6px 0", borderTop: i ? "1px solid var(--sep)" : 0 }}>
                    <summary style={{ fontSize: 12.5, cursor: "pointer" }}>
                      {s.tool} <span style={{ color: "var(--text-3)" }}>· {s.kind}</span>
                    </summary>
                    <pre
                      style={{
                        fontSize: 11,
                        color: "var(--text-3)",
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-all",
                        margin: "6px 0 0",
                        lineHeight: 1.5,
                      }}
                    >
                      {s.preview}
                    </pre>
                  </details>
                ))}
              </div>
            </>
          )}

          <div className="sheet-note">
            <Icon name="info" size={13} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
            只调用官方 MCP 的只读接口（query*），不会修改 COROS 里的任何数据。
          </div>
        </>
      )}
    </Sheet>
  );
}
