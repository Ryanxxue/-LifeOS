"use client";

import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { Segmented } from "@/components/ui/controls";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { fmtClock } from "@/lib/date";
import type { GarminStatus } from "@/lib/types";

export function GarminSheet({
  open,
  onClose,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [status, setStatus] = useState<GarminStatus | null>(null);
  const [key, setKey] = useState("");
  const [region, setRegion] = useState<"com" | "cn">("com");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function load() {
    try {
      const r = await fetch("/api/garmin/status", { cache: "no-store" });
      const j = (await r.json()) as GarminStatus;
      setStatus(j);
      if (j.region === "cn" || j.region === "com") setRegion(j.region);
    } catch {
      setStatus({
        configured: false,
        connected: false,
        hint: null,
        region: "com",
        lastSyncAt: null,
        lastError: "状态读取失败",
      });
    }
  }

  useEffect(() => {
    if (!open) return;
    setErr("");
    setEditing(false);
    setKey("");
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function save() {
    const k = key.trim();
    if (!k) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/garmin/key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: k, region }),
      });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || "保存失败");
      toast(`Garmin 已连接 · Key 尾号 ${j.hint}`);
      setKey("");
      setEditing(false);
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const ok = await confirm({
      title: "断开 Garmin？",
      body: "已同步的数据会保留，只是不再从 Garmin 拉取；之后仍可重新填 Key。",
      danger: true,
      okText: "断开",
    });
    if (!ok) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/garmin/key", { method: "DELETE" });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || "断开失败");
      toast("已断开 Garmin");
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const showForm = !status?.connected || editing;
  const ageDays =
    status?.connectedAt && Number.isFinite(Date.parse(status.connectedAt))
      ? Math.floor((Date.now() - Date.parse(status.connectedAt)) / 86400000)
      : null;

  return (
    <Sheet open={open} onClose={onClose} title="Garmin">
      <div className="card" style={{ margin: "0 14px 12px" }}>
        <div className="rowbtn" style={{ cursor: "default" }}>
          <div className="icbox" style={{ background: "var(--blue)" }}>
            <span style={{ fontSize: 12, fontWeight: 700 }}>G</span>
          </div>
          <div style={{ flex: 1 }}>
            <div className="rb-t">Garmin Connect</div>
            <div className="rb-s">
              {!status
                ? "读取中…"
                : status.connected
                  ? `已连接 · Key 尾号 ${status.hint || "****"}${
                      status.lastSyncAt ? ` · 上次同步 ${fmtClock(status.lastSyncAt)}` : ""
                    }`
                  : status.needsReconnect
                    ? "Key 已失效，请重新生成并填写"
                    : "未连接"}
            </div>
          </div>
          <div className={"dot" + (status?.connected ? "" : " off")} />
        </div>
        {status?.lastError && (
          <div style={{ color: "var(--red)", fontSize: 12.5, padding: "0 16px 12px", lineHeight: 1.6 }}>
            {status.lastError}
          </div>
        )}
        {ageDays !== null && ageDays >= 25 && (
          <div style={{ color: "var(--orange)", fontSize: 12.5, padding: "0 16px 12px", lineHeight: 1.6 }}>
            Key 已使用 {ageDays} 天。Garmin 生成时如果选了较短有效期，可能即将过期；失效后同步会提示重新生成。
          </div>
        )}
      </div>

      {showForm ? (
        <>
          <div className="card" style={{ margin: "0 14px 12px" }}>
            <label className="field">
              <span className="label">API Key</span>
              <input
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="Personal API Key"
                autoComplete="off"
              />
            </label>
            <div className="field" style={{ gap: 12 }}>
              <span className="label">账号区域</span>
              <Segmented
                mini
                value={region}
                onChange={(v) => setRegion(v)}
                options={[
                  { value: "com", label: "国际版 .com" },
                  { value: "cn", label: "中国版 .cn" },
                ]}
              />
            </div>
          </div>
          <div style={{ padding: "0 16px" }}>
            <button className="btn primary block" disabled={busy || !key.trim()} onClick={save}>
              {busy ? "验证中…" : "验证并连接"}
            </button>
            {editing && status?.connected && (
              <button
                className="btn block"
                style={{ marginTop: 10 }}
                onClick={() => {
                  setEditing(false);
                  setKey("");
                }}
              >
                取消
              </button>
            )}
          </div>
          <div className="sheet-note">
            到 Garmin Connect 网页版「设置 → Personal API」生成只读 Key：
            <br />
            <a
              href={
                region === "cn"
                  ? "https://connect.garmin.cn/app/settings/personalApiToken"
                  : "https://connect.garmin.com/app/settings/personalApiToken"
              }
              target="_blank"
              rel="noreferrer"
            >
              {region === "cn" ? "connect.garmin.cn" : "connect.garmin.com"} → personalApiToken
            </a>
            <br />
            Key 只存在服务端，浏览器读不到；和 COROS 同时拉取，同一天优先用 Garmin。
          </div>
        </>
      ) : (
        <>
          <div style={{ padding: "0 16px", display: "flex", flexDirection: "column", gap: 10 }}>
            <button className="btn block" onClick={() => setEditing(true)}>
              更换 API Key
            </button>
            <button className="btn block" style={{ color: "var(--red)" }} onClick={remove}>
              断开 Garmin
            </button>
          </div>
          <div className="sheet-note">
            Garmin 提供睡眠、深睡/REM/浅睡、HRV、静息心率、压力、步数；训练负荷由 COROS 补。
            同步时会同时拉两个源，Garmin 有值的字段优先。
          </div>
        </>
      )}

      {err && (
        <div style={{ color: "var(--red)", fontSize: 13, padding: "6px 18px 10px", lineHeight: 1.6 }}>
          {err}
        </div>
      )}
    </Sheet>
  );
}
