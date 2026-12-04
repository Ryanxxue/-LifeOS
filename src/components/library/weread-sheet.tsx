"use client";

import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm";
import { useLifeCache } from "@/lib/use-life";
import { fmtClock } from "@/lib/date";
import type { WereadStatus } from "@/lib/types";

export function WereadSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { invalidate } = useLifeCache();
  const [status, setStatus] = useState<WereadStatus | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!open) return;
    setErr("");
    fetch("/api/weread/status")
      .then((r) => r.json())
      .then((j) => setStatus(j))
      .catch(() => setStatus({ hasKey: false, lastSyncAt: null, keyHint: null }));
  }, [open]);

  async function saveKey() {
    const k = key.trim();
    if (!k) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/weread/key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: k }),
      });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || "保存失败");
      toast(`Key 已验证，读到 ${j.books} 本书`);
      setKey("");
      const s = await fetch("/api/weread/status").then((x) => x.json());
      setStatus(s);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function syncShelf() {
    setSyncing(true);
    setErr("");
    try {
      const r = await fetch("/api/weread/shelf", { method: "POST" });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || "同步失败");
      toast(
        `书架已同步：新增 ${j.inserted} 本，更新 ${j.updated} 本` +
          (j.errors?.length ? `，${j.errors.length} 本失败` : ""),
      );
      await invalidate();
      const s = await fetch("/api/weread/status").then((x) => x.json());
      setStatus(s);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  }

  async function removeKey() {
    const ok = await confirm({
      title: "移除微信读书 Key？",
      body: "已导入的书和划线不受影响，只是之后不能再一键同步。",
      danger: true,
      okText: "移除",
    });
    if (!ok) return;
    try {
      const r = await fetch("/api/weread/key", { method: "DELETE" });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || "移除失败");
      setStatus({ hasKey: false, lastSyncAt: null, keyHint: null });
      toast("已移除 Key");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="微信读书">
      <div className="card" style={{ margin: "0 14px 12px" }}>
        <div className="rowbtn" style={{ cursor: "default" }}>
          <div className="icbox" style={{ background: "var(--teal)" }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>W</span>
          </div>
          <div style={{ flex: 1 }}>
            <div className="rb-t">Agent Gateway</div>
            <div className="rb-s">
              {status?.hasKey
                ? `已配置 · Key 尾号 ${status.keyHint || "****"}${
                    status.lastSyncAt ? ` · 上次同步 ${fmtClock(status.lastSyncAt)}` : ""
                  }`
                : "未配置 Key"}
            </div>
          </div>
          <div className={"dot" + (status?.hasKey ? "" : " off")} />
        </div>
      </div>

      {!status?.hasKey ? (
        <>
          <div className="card" style={{ margin: "0 14px 12px" }}>
            <label className="field">
              <span className="label">API Key</span>
              <input
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="wrk-..."
                autoComplete="off"
              />
            </label>
          </div>
          <div style={{ padding: "0 16px" }}>
            <button className="btn primary block" disabled={busy || !key.trim()} onClick={saveKey}>
              {busy ? "验证中…" : "验证并保存"}
            </button>
          </div>
          <div className="sheet-note">
            Key 只存在服务端（Supabase 的 integration_secrets，浏览器读不到）。
            保存前会真实拉一次书架，Key 无效不会被写进库。
          </div>
        </>
      ) : (
        <>
          <div style={{ padding: "0 16px", display: "flex", flexDirection: "column", gap: 10 }}>
            <button className="btn primary block" disabled={syncing} onClick={syncShelf}>
              {syncing ? "同步中…" : "同步书架"}
            </button>
            <button className="btn block" onClick={removeKey}>
              移除 Key
            </button>
          </div>
          <div className="sheet-note">
            服务端代拉书架，按 external_id / 书名合并：只更新进度和状态，不会覆盖你手动改过的数据。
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
