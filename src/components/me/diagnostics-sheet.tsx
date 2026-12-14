"use client";

import { Sheet } from "@/components/ui/sheet";
import { useLifeData } from "@/lib/use-life";
import { fmtClock } from "@/lib/date";
import { Icon } from "@/components/ui/icon";

interface Issue {
  tool: string;
  field: string;
  reason: string;
  sample: string;
  count: number;
}

interface SourceDiag {
  connected?: boolean;
  ok?: boolean;
  days?: number;
  error?: string | null;
  issues?: string[];
  warnings?: Issue[];
  log?: string[];
  tools?: string[];
}

interface Diag {
  at?: string;
  ok?: boolean;
  partial?: boolean;
  days?: number;
  writeErrors?: string[];
  sources?: { garmin?: SourceDiag; coros?: SourceDiag };
}

interface LegacyDiag {
  at?: string;
  ok?: boolean;
  error?: string;
  tools?: string[];
  log?: string[];
  warnings?: Issue[];
  parsed?: { healthDays?: number };
  writeErrors?: string[];
}

function SourceCard({ name, diag }: { name: string; diag?: SourceDiag }) {
  if (!diag) return null;
  const pending = diag.connected === false;
  return (
    <div className="card" style={{ margin: "0 14px 10px", padding: "12px 16px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span className={"dot" + (diag.ok ? "" : " off")} />
        <span style={{ fontWeight: 600 }}>{name}</span>
        <span style={{ fontSize: 12, color: "var(--text-3)" }}>
          {pending ? "未连接" : diag.ok ? "同步成功" : "同步失败"}
        </span>
        <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--text-3)" }}>
          {diag.days ? `${diag.days} 天` : ""}
        </span>
      </div>
      {diag.error && (
        <div style={{ color: "var(--red)", fontSize: 12.5, marginTop: 8, lineHeight: 1.6 }}>
          {diag.error}
        </div>
      )}
      {diag.issues && diag.issues.length > 0 && (
        <div style={{ color: "var(--orange)", fontSize: 12, marginTop: 6, lineHeight: 1.6 }}>
          {diag.issues.slice(0, 3).join("；")}
        </div>
      )}
      {diag.tools && diag.tools.length > 0 && (
        <div style={{ color: "var(--text-2)", fontSize: 12, marginTop: 6 }}>
          调用 {diag.tools.length} 个只读接口
        </div>
      )}
      {diag.warnings && diag.warnings.length > 0 && (
        <details style={{ marginTop: 8 }}>
          <summary style={{ fontSize: 12.5, cursor: "pointer", color: "var(--text-2)" }}>
            未识别字段 · {diag.warnings.length}
          </summary>
          <div style={{ marginTop: 6 }}>
            {diag.warnings.map((w, i) => (
              <div key={i} style={{ padding: "6px 0", borderTop: i ? "1px solid var(--sep)" : 0 }}>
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
        </details>
      )}
      {diag.log && diag.log.length > 0 && (
        <details style={{ marginTop: 8 }}>
          <summary style={{ fontSize: 12.5, cursor: "pointer", color: "var(--text-2)" }}>
            同步日志
          </summary>
          <div style={{ marginTop: 6 }}>
            {diag.log.map((line, i) => (
              <div
                key={i}
                style={{
                  fontSize: 12,
                  color: "var(--text-2)",
                  lineHeight: 1.7,
                  fontFamily: "ui-monospace, monospace",
                }}
              >
                {line}
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

export function DiagnosticsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data } = useLifeData();
  const diag = data?.kv["sources_last_run"] as unknown as Diag | undefined;
  const legacy = data?.kv["coros_last_run"] as unknown as LegacyDiag | undefined;

  const sources: { garmin?: SourceDiag; coros?: SourceDiag } =
    diag?.sources ??
    (legacy
      ? {
          coros: {
            connected: true,
            ok: legacy.ok,
            days: legacy.parsed?.healthDays,
            error: legacy.error || null,
            warnings: legacy.warnings,
            log: legacy.log,
            tools: legacy.tools,
          },
        }
      : {});

  const hasAny = Boolean(diag || legacy);

  return (
    <Sheet open={open} onClose={onClose} title="同步诊断">
      {!hasAny ? (
        <div className="card" style={{ margin: "0 14px" }}>
          <div className="empty">
            还没有同步记录。连接 Garmin 或 COROS 后点一次「同步全部数据源」。
          </div>
        </div>
      ) : (
        <>
          <div className="card" style={{ margin: "0 14px 10px", padding: "12px 16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className={"dot" + ((diag?.ok ?? legacy?.ok) ? "" : " off")} />
              <span style={{ fontWeight: 600 }}>
                {(diag?.ok ?? legacy?.ok) ? "上次同步成功" : "上次同步有问题"}
              </span>
              <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--text-3)" }}>
                {fmtClock(diag?.at || legacy?.at || null)}
              </span>
            </div>
            <div style={{ color: "var(--text-2)", fontSize: 12.5, marginTop: 8 }}>
              写入 {diag?.days ?? legacy?.parsed?.healthDays ?? 0} 天身体数据
            </div>
            {diag?.partial && (
              <div style={{ color: "var(--orange)", fontSize: 12, marginTop: 6 }}>
                部分数据写入失败，下次同步会重试。
              </div>
            )}
            {(diag?.writeErrors?.length ?? legacy?.writeErrors?.length) ? (
              <div style={{ color: "var(--orange)", fontSize: 12, marginTop: 6 }}>
                {(diag?.writeErrors || legacy?.writeErrors || []).slice(0, 3).join("；")}
              </div>
            ) : null}
          </div>

          <SourceCard name="Garmin" diag={sources.garmin} />
          <SourceCard name="COROS" diag={sources.coros} />

          <div className="sheet-note">
            <Icon name="info" size={13} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
            两个源同时拉取，同一天同一字段 Garmin 优先、COROS 补齐。只读，不会修改设备或云端的数据。
          </div>
        </>
      )}
    </Sheet>
  );
}
