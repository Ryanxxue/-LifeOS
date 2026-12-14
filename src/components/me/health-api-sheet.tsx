"use client";

import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { Icon } from "@/components/ui/icon";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";

interface ApiStatus {
  hasToken: boolean;
  hint: string | null;
  createdAt: string | null;
  lastUsedAt: string | null;
  endpoint: string;
}

interface Issued {
  token: string;
  hint: string;
  endpoint: string;
}

function fallbackEndpoint() {
  return typeof window === "undefined" ? "/api/health/sync" : `${window.location.origin}/api/health/sync`;
}

export function HealthApiSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [status, setStatus] = useState<ApiStatus | null>(null);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!open) return;
    setErr("");
    setIssued(null);
    fetch("/api/health/token", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!j.ok) throw new Error(j.error || "读取失败");
        setStatus({
          hasToken: Boolean(j.hasToken),
          hint: j.hint || null,
          createdAt: j.createdAt || null,
          lastUsedAt: j.lastUsedAt || null,
          endpoint: j.endpoint || fallbackEndpoint(),
        });
      })
      .catch((e) => {
        setErr(e instanceof Error ? e.message : String(e));
        setStatus({
          hasToken: false,
          hint: null,
          createdAt: null,
          lastUsedAt: null,
          endpoint: fallbackEndpoint(),
        });
      });
  }, [open]);

  async function createToken() {
    if (status?.hasToken) {
      const ok = await confirm({
        title: "重新生成令牌？",
        body: "旧令牌会立即失效，已经配置好的快捷指令或脚本需要换成新令牌。",
        okText: "重新生成",
      });
      if (!ok) return;
    }
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/health/token", { method: "POST" });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || "生成失败");
      setIssued({ token: j.token, hint: j.hint, endpoint: j.endpoint });
      setStatus({
        hasToken: true,
        hint: j.hint,
        createdAt: j.createdAt,
        lastUsedAt: null,
        endpoint: j.endpoint,
      });
      toast("令牌已生成，只显示这一次");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function revokeToken() {
    const ok = await confirm({
      title: "撤销健康数据 API？",
      body: "已经使用这个令牌的快捷指令或脚本会立即失效，已有健康数据不受影响。",
      danger: true,
      okText: "撤销",
    });
    if (!ok) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/health/token", { method: "DELETE" });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || "撤销失败");
      setIssued(null);
      setStatus((s) => ({
        hasToken: false,
        hint: null,
        createdAt: null,
        lastUsedAt: null,
        endpoint: s?.endpoint || fallbackEndpoint(),
      }));
      toast("已撤销接口令牌");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string, msg: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast(msg);
    } catch {
      toast("复制失败，请长按手动复制");
    }
  }

  const endpoint = issued?.endpoint || status?.endpoint || fallbackEndpoint();
  const sample = `curl -X POST ${endpoint} \\
  -H "Authorization: Bearer ${issued?.token || "你的令牌"}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "source": "apple-health",
    "days": [
      { "day": "2026-12-14", "sleep_total": 7.5, "hrv": 45, "resting_hr": 52, "steps": 8000 }
    ]
  }'`;

  return (
    <Sheet open={open} onClose={onClose} title="健康数据 API">
      <div className="card" style={{ margin: "0 14px 12px" }}>
        <div className="rowbtn" style={{ cursor: "default" }}>
          <div className="icbox" style={{ background: "var(--green)" }}>
            <Icon name="heart" size={17} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="rb-t">健康数据同步</div>
            <div className="rb-s">
              {!status
                ? "读取中…"
                : status.hasToken
                  ? `已启用 · 令牌尾号 ${status.hint || "****"}${
                      status.lastUsedAt ? ` · 最近使用 ${status.lastUsedAt.slice(0, 10)}` : ""
                    }`
                  : "未启用"}
            </div>
          </div>
          <div className={"dot" + (status?.hasToken ? "" : " off")} />
        </div>
      </div>

      {issued && (
        <>
          <div className="gtitle">新令牌（只显示这一次）</div>
          <div style={{ padding: "0 14px" }}>
            <div className="api-token">
              <code>{issued.token}</code>
              <button className="btn sm" onClick={() => copy(issued.token, "令牌已复制")}>
                复制
              </button>
            </div>
            <div className="sheet-note" style={{ padding: "10px 2px 2px" }}>
              关闭后无法再次查看，只能重新生成。请把它放进快捷指令或脚本的环境变量，不要发到公开仓库。
            </div>
          </div>
        </>
      )}

      <div className="gtitle">接口地址</div>
      <div style={{ padding: "0 14px" }}>
        <div className="api-token">
          <code>{endpoint}</code>
          <button className="btn sm" onClick={() => copy(endpoint, "接口地址已复制")}>
            复制
          </button>
        </div>
      </div>

      <div className="gtitle">写入</div>
      <pre className="api-pre" style={{ margin: "0 14px" }}>
        {sample}
      </pre>
      <div className="sheet-note" style={{ padding: "10px 18px 4px" }}>
        <b>POST</b> 用 <code>Authorization: Bearer 令牌</code>。支持
        sleep_total、sleep_deep、sleep_rem、sleep_light、hrv、resting_hr、stress、training_load、steps；
        只传需要的字段，没传的字段保持库里原值。一天一条，按 day 覆盖。
      </div>

      <div className="gtitle">读取</div>
      <div className="sheet-note" style={{ padding: "0 18px 4px" }}>
        同一个地址 <b>GET</b> 可读回全部数据，支持{" "}
        <code>?from=2026-01-01&amp;to=2026-12-31&amp;limit=2000</code>，最多 2000 天。
      </div>

      <div style={{ padding: "12px 16px 4px", display: "flex", flexDirection: "column", gap: 10 }}>
        {status && !status.hasToken && (
          <button className="btn primary block" disabled={busy} onClick={createToken}>
            {busy ? "生成中…" : "生成接口令牌"}
          </button>
        )}
        {status?.hasToken && !issued && (
          <button className="btn primary block" disabled={busy} onClick={createToken}>
            {busy ? "生成中…" : "重新生成令牌"}
          </button>
        )}
        {status?.hasToken && (
          <button
            className="btn block"
            style={{ color: "var(--red)" }}
            disabled={busy}
            onClick={revokeToken}
          >
            撤销令牌
          </button>
        )}
      </div>

      {err && (
        <div style={{ color: "var(--red)", fontSize: 13, padding: "6px 18px 10px", lineHeight: 1.6 }}>
          {err}
        </div>
      )}

      <div className="sheet-note">
        令牌只存 SHA-256 哈希，服务端也看不到明文；备份和导出不包含它。
        同时连接 Garmin / COROS 时，设备同步会按 Garmin &gt; COROS 的优先级覆盖同一天同字段。
      </div>
    </Sheet>
  );
}
