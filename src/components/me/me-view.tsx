"use client";

import { useEffect, useRef, useState } from "react";
import { useLifeData, useLifeCache } from "@/lib/use-life";
import { useActions } from "@/lib/actions";
import { usePending } from "@/lib/pending";
import { useUser } from "@/components/user-context";
import { useTheme } from "@/components/ui/theme";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { usePwa } from "@/components/pwa";
import { Segmented } from "@/components/ui/controls";
import { createClient } from "@/lib/supabase/client";
import { activitiesForDay } from "@/lib/metrics";
import { lastDays, fmtClock, today } from "@/lib/date";
import { snapshotAge } from "@/lib/snapshot";
import {
  buildBackup,
  downloadBackup,
  importBackup,
  type BackupFile,
} from "@/lib/backup";
import { Icon } from "@/components/ui/icon";
import type { CorosStatus, GarminStatus, WereadStatus } from "@/lib/types";
import { ImportSheet } from "@/components/library/import-sheet";
import { WereadSheet } from "@/components/library/weread-sheet";
import { TrashSheet } from "./trash-sheet";
import { DiagnosticsSheet } from "./diagnostics-sheet";
import { HealthApiSheet } from "./health-api-sheet";
import { GarminSheet } from "./garmin-sheet";

export function MeView() {
  const { data, isLoading, error, refetch } = useLifeData();
  const { invalidate } = useLifeCache();
  const actions = useActions();
  const pending = usePending();
  const user = useUser();
  const { theme, glass, toggleTheme, toggleGlass } = useTheme();
  const confirm = useConfirm();
  const toast = useToast();
  const pwa = usePwa();

  const [coros, setCoros] = useState<CorosStatus | null>(null);
  const [garmin, setGarmin] = useState<GarminStatus | null>(null);
  const [weread, setWeread] = useState<WereadStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncDays, setSyncDays] = useState(7);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [lastExport, setLastExport] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [wereadOpen, setWereadOpen] = useState(false);
  const [garminOpen, setGarminOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [healthApiOpen, setHealthApiOpen] = useState(false);
  const [iosHint, setIosHint] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function loadCoros() {
    try {
      const r = await fetch("/api/coros/status", { cache: "no-store" });
      setCoros(await r.json());
    } catch {
      setCoros({
        configured: false,
        connected: false,
        lastSyncAt: null,
        lastError: "状态读取失败",
        warnCount: 0,
      });
    }
  }

  async function loadGarmin() {
    try {
      const r = await fetch("/api/garmin/status", { cache: "no-store" });
      setGarmin(await r.json());
    } catch {
      setGarmin({
        configured: false,
        connected: false,
        hint: null,
        region: "com",
        lastSyncAt: null,
        lastError: "状态读取失败",
      });
    }
  }

  async function loadWeread() {
    try {
      const r = await fetch("/api/weread/status", { cache: "no-store" });
      setWeread(await r.json());
    } catch {
      setWeread({ hasKey: false, lastSyncAt: null, keyHint: null });
    }
  }

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("coros") === "connected") {
      toast("COROS 已连接");
      window.history.replaceState({}, "", "/me");
    }
    const err = q.get("coros_error");
    if (err) {
      toast("COROS 连接失败：" + err, { ms: 7000 });
      window.history.replaceState({}, "", "/me");
    }
    try {
      setLastExport(localStorage.getItem("lifeos.last_export"));
    } catch {}
    loadCoros();
    loadGarmin();
    loadWeread();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (isLoading) {
    return (
      <>
        <div className="head">
          <div className="date">正在加载…</div>
          <h2>我的</h2>
        </div>
        <div className="skeleton" style={{ height: 90, marginBottom: 10 }} />
        <div className="skeleton" style={{ height: 220 }} />
      </>
    );
  }

  if (!data || error) {
    return (
      <div className="card pad" style={{ marginTop: 20 }}>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>没有加载出来</div>
        <div style={{ color: "var(--text-2)", fontSize: 13.5 }}>
          {error instanceof Error ? error.message : "请检查网络。"}
        </div>
        <button className="btn primary" style={{ marginTop: 14 }} onClick={() => refetch()}>
          重新加载
        </button>
      </div>
    );
  }

  const initial = (user.email || "·").slice(0, 1).toUpperCase();
  const last7 = lastDays(7);
  const have = last7.filter((d) => Boolean(data.health[d])).length;
  const acts7 = last7.reduce((n, d) => n + activitiesForDay(data, d).length, 0);
  const deletedCount =
    data.habits.filter((h) => h.archived).length +
    data.books.filter((b) => b.deleted_at).length +
    data.notes.filter((n) => n.deleted_at).length +
    data.plans.filter((p) => p.deleted_at).length;
  const pendingN = Object.keys(pending).length;
  const syncNote = data.health[last7[last7.length - 1]] ? "今天已有数据" : "今天还没有数据";
  const installHint = pwa.canInstall
    ? "点一下即可全屏使用，和 App 一样"
    : pwa.platform === "ios"
      ? "Safari：分享 → 添加到主屏幕"
      : pwa.platform === "android"
        ? "浏览器菜单 → 添加到主屏幕"
        : "浏览器菜单 → 安装应用";

  async function syncAll() {
    setSyncing(true);
    try {
      const r = await fetch("/api/health/pull", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days: syncDays, today: today() }),
      });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || "同步失败");

      const g = j.sources?.garmin;
      const c = j.sources?.coros;
      const bits: string[] = [];
      if (g?.connected) bits.push(g.ok ? `Garmin ${g.days} 天` : "Garmin 失败");
      if (c?.connected) bits.push(c.ok ? `COROS ${c.days} 天` : "COROS 失败");

      toast(
        `已写入 ${j.days} 天身体数据` +
          (bits.length ? ` · ${bits.join(" / ")}` : "") +
          (j.partial ? " · 部分写入失败" : "") +
          (j.writeErrors?.length ? ` · ${j.writeErrors.length} 条写入失败` : ""),
      );

      const sourceErrors = [
        g?.connected && g.error ? `Garmin：${g.error}` : "",
        c?.connected && c.error ? `COROS：${c.error}` : "",
      ].filter(Boolean);
      if (sourceErrors.length) toast(sourceErrors.join("；"), { ms: 7000 });

      await invalidate();
      await Promise.all([loadCoros(), loadGarmin()]);
    } catch (e) {
      toast("同步失败：" + (e instanceof Error ? e.message : String(e)), { ms: 6500 });
      await Promise.all([loadCoros(), loadGarmin()]);
    } finally {
      setSyncing(false);
    }
  }

  async function disconnectCoros() {
    const ok = await confirm({
      title: "断开 COROS？",
      body: "已同步的数据会保留，只是不再自动续期授权。",
      danger: true,
      okText: "断开",
    });
    if (!ok) return;
    try {
      const r = await fetch("/api/coros/disconnect", { method: "POST" });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || "断开失败");
      toast("已断开 COROS");
      await loadCoros();
    } catch (e) {
      toast("断开失败：" + (e instanceof Error ? e.message : String(e)));
    }
  }

  async function addToHome() {
    if (pwa.canInstall) {
      const result = await pwa.install();
      if (result === "accepted") toast("已添加到主屏幕");
      else if (result === "dismissed") toast("已取消添加");
      else setIosHint(true);
      return;
    }
    if (pwa.platform === "ios") {
      setIosHint((v) => !v);
      return;
    }
    toast("请在浏览器菜单里选择「添加到主屏幕」", { ms: 6000 });
  }

  async function doExport() {
    setExporting(true);
    try {
      const backup = await buildBackup(createClient());
      downloadBackup(backup);
      const now = new Date().toISOString();
      localStorage.setItem("lifeos.last_export", now);
      setLastExport(now);
      toast("备份已下载");
    } catch (e) {
      toast("导出失败：" + (e instanceof Error ? e.message : String(e)));
    } finally {
      setExporting(false);
    }
  }

  async function onFile(f: File | undefined) {
    if (!f) return;
    setImporting(true);
    try {
      const text = await f.text();
      const backup = JSON.parse(text) as BackupFile;
      const ok = await confirm({
        title: "导入这份备份？",
        body: `导出于 ${
          backup.exported_at ? fmtClock(backup.exported_at) : "未知时间"
        }。只会补充缺失的数据，不覆盖现有内容。`,
        okText: "导入",
      });
      if (!ok) return;
      const s = await importBackup(createClient(), user.id, backup);
      toast(
        `导入完成：打卡项 ${s.habits}、打卡 ${s.checkins}、书 ${s.books}、划线 ${s.notes}、计划 ${s.plans}、身体数据 ${s.health} 天`,
        { ms: 6000 },
      );
      await invalidate();
    } catch (e) {
      toast("导入失败：" + (e instanceof Error ? e.message : String(e)), { ms: 6000 });
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const sinceExport = lastExport
    ? Math.floor((Date.now() - new Date(lastExport).getTime()) / 86400000)
    : null;
  const latestSync =
    [garmin?.lastSyncAt, coros?.lastSyncAt]
      .filter((x): x is string => Boolean(x))
      .sort()
      .at(-1) || null;
  const connectedSources = [
    garmin?.connected ? "Garmin" : "",
    coros?.connected ? "COROS" : "",
  ].filter(Boolean);

  return (
    <>
      <div className="head">
        <div className="date">
          {connectedSources.length ? `${connectedSources.join(" + ")} 已连接` : "数据源未连接"}
          {latestSync ? ` · 上次同步 ${fmtClock(latestSync)}` : ""}
        </div>
        <h2>我的</h2>
      </div>

      <div className="card">
        <div className="rowbtn" style={{ cursor: "default", paddingTop: 16, paddingBottom: 16 }}>
          <div
            style={{
              width: 46,
              height: 46,
              borderRadius: 999,
              background: "linear-gradient(150deg, var(--blue), #0b5fd0)",
              display: "grid",
              placeItems: "center",
              color: "#fff",
              fontSize: 19,
              fontWeight: 600,
              flex: "none",
            }}
          >
            {initial}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="rb-t" style={{ fontSize: 16 }}>{user.email || "已登录"}</div>
            <div className="rb-s">{user.id.slice(0, 8)}…{user.id.slice(-4)}</div>
          </div>
        </div>
        <button
          className="rowbtn"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(window.location.origin);
              toast("访问链接已复制");
            } catch {
              toast("复制失败，请手动复制地址栏");
            }
          }}
        >
          <div className="icbox" style={{ background: "var(--fill-2)", color: "var(--text)" }}>
            <Icon name="link" size={16} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="rb-t">复制访问链接</div>
            <div className="rb-s">在另一台设备打开，用同一个邮箱登录即可</div>
          </div>
          <Icon name="chev" size={15} className="chev" />
        </button>
      </div>

      <div className="gtitle">数据健康</div>
      <div className="card" style={{ padding: "14px 16px" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <span style={{ fontSize: 15, fontWeight: 500 }}>近 7 天身体数据 {have}/7 天</span>
          {have < 7 && (
            <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--orange)" }}>
              缺 {7 - have} 天
            </span>
          )}
        </div>
        <div className="bar" style={{ margin: "10px 0 12px" }}>
          <i style={{ width: `${Math.round((have / 7) * 100)}%` }} />
        </div>
        {[
          ["Garmin 连接", garmin?.connected ? "已连接" : garmin?.needsReconnect ? "需重新生成 Key" : "未连接"],
          ["COROS 连接", coros?.connected ? "已连接" : "未连接"],
          ["上次同步", latestSync ? fmtClock(latestSync) : "尚无记录"],
          ["近 7 天运动", `${acts7} 次`],
          ["最近删除可恢复", `${deletedCount} 项`],
          [
            "本机离线队列",
            pendingN > 0 ? `${pendingN} 条待同步` : data.offline ? "离线只读" : "正常",
          ],
          ["快照时间", snapshotAge(user.id) ? fmtClock(snapshotAge(user.id)) : "实时数据"],
          ...(garmin?.lastError ? [["Garmin 错误", garmin.lastError] as [string, string]] : []),
          ...(coros?.lastError ? [["COROS 错误", coros.lastError] as [string, string]] : []),
        ].map(([k, v]) => (
          <div
            key={k}
            style={{
              display: "flex",
              gap: 10,
              fontSize: 13,
              padding: "6px 0",
              color: "var(--text-2)",
            }}
          >
            <span style={{ width: 120, flex: "none" }}>{k}</span>
            <span style={{ flex: 1, textAlign: "right", color: "var(--text)", wordBreak: "break-all" }}>
              {v}
            </span>
          </div>
        ))}
        {data.warnings.length > 0 && (
          <div className="gfoot" style={{ color: "var(--orange)" }}>
            本次有 {data.warnings.length} 张表没读到最新数据：{data.warnings.join("、")}，显示的是本机缓存。
          </div>
        )}
      </div>

      <div className="gtitle">数据源</div>
      <div className="card">
        {(garmin?.connected || coros?.connected) && (
          <>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "12px 16px 2px",
              }}
            >
              <span style={{ fontSize: 13, color: "var(--text-2)" }}>同步范围</span>
              <Segmented
                mini
                value={syncDays}
                onChange={(v) => setSyncDays(v)}
                options={[
                  { value: 7, label: "7 天" },
                  { value: 30, label: "30 天" },
                  { value: 90, label: "90 天" },
                ]}
              />
              {syncDays > 14 && coros?.connected && (
                <span style={{ fontSize: 11.5, color: "var(--text-3)" }}>COROS 最多 14 天</span>
              )}
            </div>
            <button className="rowbtn" onClick={syncAll} disabled={syncing}>
              <div className="icbox" style={{ background: "var(--blue)" }}>
                <Icon name="refresh" size={16} className={syncing ? "spin" : undefined} />
              </div>
              <div style={{ flex: 1 }}>
                <div className="rb-t">同步全部数据源</div>
                <div className="rb-s">
                  {syncing
                    ? "正在同时读取 Garmin 与 COROS，约 10–30 秒…"
                    : `${syncDays} 天 · Garmin 优先，COROS 补齐 · ${syncNote}`}
                </div>
              </div>
              <span className="dot" />
            </button>
          </>
        )}

        <button className="rowbtn" onClick={() => setGarminOpen(true)}>
          <div className="icbox" style={{ background: "var(--blue)" }}>
            <span style={{ fontSize: 12, fontWeight: 700 }}>G</span>
          </div>
          <div style={{ flex: 1 }}>
            <div className="rb-t">Garmin Connect</div>
            <div className="rb-s">
              {garmin?.connected
                ? `已连接 · Key 尾号 ${garmin.hint || "****"}${
                    garmin.lastSyncAt ? ` · 上次同步 ${fmtClock(garmin.lastSyncAt)}` : ""
                  }`
                : garmin?.needsReconnect
                  ? "Key 已失效，点此重新生成"
                  : "未连接，填写 Personal API Key"}
            </div>
          </div>
          <div className={"dot" + (garmin?.connected ? "" : " off")} />
        </button>

        {coros?.connected ? (
          <button className="rowbtn" onClick={disconnectCoros}>
            <div className="icbox" style={{ background: "var(--orange)" }}>
              <Icon name="run" size={17} />
            </div>
            <div style={{ flex: 1 }}>
              <div className="rb-t">COROS</div>
              <div className="rb-s">
                已连接 · 与 Garmin 合并，同一天 Garmin 优先（点击断开）
              </div>
            </div>
            <div className="dot" />
          </button>
        ) : (
          <a className="rowbtn" href="/api/coros/connect">
            <div className="icbox" style={{ background: "var(--orange)" }}>
              <Icon name="run" size={17} />
            </div>
            <div style={{ flex: 1 }}>
              <div className="rb-t">COROS</div>
              <div className="rb-s">
                {coros?.configured === false
                  ? "服务端缺少 SUPABASE_SERVICE_ROLE_KEY"
                  : "未连接，点此授权只读身体数据"}
              </div>
            </div>
            <div className="dot off" />
          </a>
        )}

        <button className="rowbtn" onClick={() => setWereadOpen(true)}>
          <div className="icbox" style={{ background: "var(--teal)" }}>
            <Icon name="bookop" size={17} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="rb-t">微信读书 API</div>
            <div className="rb-s">
              {weread?.hasKey ? "已配置 Key" : "未配置 Key"}
              {weread?.lastSyncAt ? ` · 上次同步 ${fmtClock(weread.lastSyncAt)}` : ""}
            </div>
          </div>
          <div className={"dot" + (weread?.hasKey ? "" : " off")} />
        </button>

        <button className="rowbtn" onClick={() => setHealthApiOpen(true)}>
          <div className="icbox" style={{ background: "var(--green)" }}>
            <Icon name="heart" size={16} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="rb-t">健康数据 API</div>
            <div className="rb-s">用令牌从快捷指令或脚本写入睡眠、HRV、步数等</div>
          </div>
          <Icon name="chev" size={15} className="chev" />
        </button>

        <button className="rowbtn" onClick={() => setImportOpen(true)}>
          <div className="icbox" style={{ background: "var(--fill-2)", color: "var(--text)" }}>
            <Icon name="pen" size={16} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="rb-t">粘贴划线导入</div>
            <div className="rb-s">手动补充单本书的划线笔记</div>
          </div>
          <Icon name="chev" size={15} className="chev" />
        </button>

        <button className="rowbtn" onClick={() => setDiagOpen(true)}>
          <div className="icbox" style={{ background: "var(--fill-2)", color: "var(--text)" }}>
            <Icon name="med" size={16} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="rb-t">同步诊断</div>
            <div className="rb-s">
              {coros?.warnCount
                ? `上次同步有 ${coros.warnCount} 处字段未识别`
                : "查看 Garmin / COROS 的同步结果与原始返回"}
            </div>
          </div>
          <Icon name="chev" size={15} className="chev" />
        </button>
      </div>

      <div className="gtitle">外观</div>
      <div className="card">
        <div className="rowbtn" style={{ cursor: "default" }}>
          <div className="icbox" style={{ background: "var(--indigo)" }}>
            <Icon name="moon" size={17} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="rb-t">深色模式</div>
            <div className="rb-s">关闭则使用浅色</div>
          </div>
          <button
            className={"sw" + (theme === "dark" ? " on" : "")}
            role="switch"
            aria-checked={theme === "dark"}
            aria-label="深色模式"
            onClick={toggleTheme}
          />
        </div>
        <div className="rowbtn" style={{ cursor: "default" }}>
          <div className="icbox" style={{ background: "var(--teal)" }}>
            <Icon name="drop" size={17} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="rb-t">液态玻璃</div>
            <div className="rb-s">顶栏、底栏与卡片的半透明材质</div>
          </div>
          <button
            className={"sw" + (glass ? " on" : "")}
            role="switch"
            aria-checked={glass}
            aria-label="液态玻璃"
            onClick={toggleGlass}
          />
        </div>
      </div>

      {!pwa.installed && (
        <>
          <div className="gtitle">安装</div>
          <div className="card">
            <button className="rowbtn" onClick={addToHome}>
              <div className="icbox" style={{ background: "var(--blue)" }}>
                <Icon name="down" size={16} />
              </div>
              <div style={{ flex: 1 }}>
                <div className="rb-t">添加到主屏幕</div>
                <div className="rb-s">{installHint}</div>
              </div>
              <Icon name="chev" size={15} className="chev" />
            </button>
            {iosHint && (
              <div className="gfoot" style={{ lineHeight: 1.75, paddingTop: 4 }}>
                1. 用 Safari 打开 LifeOS
                <br />
                2. 点底部「分享」按钮
                <br />
                3. 选择「添加到主屏幕」，再点右上角「添加」
              </div>
            )}
          </div>
        </>
      )}

      <div className="gtitle">数据与备份</div>
      <div className="card">
        {(sinceExport === null || sinceExport >= 7) && (
          <div style={{ padding: "11px 16px", fontSize: 12.5, color: "var(--orange)" }}>
            {sinceExport === null
              ? "还没有导出过备份，建议先导出一份"
              : `距上次导出已 ${sinceExport} 天，建议重新导出`}
          </div>
        )}
        <button className="rowbtn" onClick={doExport} disabled={exporting}>
          <div className="icbox" style={{ background: "var(--green)" }}>
            <Icon name="download" size={16} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="rb-t">导出备份</div>
            <div className="rb-s">全量 JSON，不含授权令牌与 API Key</div>
          </div>
          <Icon name="chev" size={15} className="chev" />
        </button>
        <button className="rowbtn" onClick={() => fileRef.current?.click()} disabled={importing}>
          <div className="icbox" style={{ background: "var(--indigo)" }}>
            <Icon name="refresh" size={16} className={importing ? "spin" : undefined} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="rb-t">导入恢复</div>
            <div className="rb-s">合并缺失数据、恢复已删项，不覆盖现有内容</div>
          </div>
          <Icon name="chev" size={15} className="chev" />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => onFile(e.target.files?.[0])}
        />
        <button className="rowbtn" onClick={() => setTrashOpen(true)}>
          <div className="icbox" style={{ background: "var(--fill-2)", color: "var(--text)" }}>
            <Icon name="trash" size={16} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="rb-t">最近删除</div>
            <div className="rb-s">{deletedCount ? `${deletedCount} 项可恢复` : "误删可在这里恢复"}</div>
          </div>
          <Icon name="chev" size={15} className="chev" />
        </button>
      </div>

      <div style={{ marginTop: 24 }}>
        <button
          className="btn block"
          style={{ color: "var(--red)" }}
          onClick={async () => {
            const ok = await confirm({
              title: "退出登录？",
              body: "本机缓存会保留，但不会展示给其他账号。",
              okText: "退出",
              danger: true,
            });
            if (ok) await actions.signOut();
          }}
        >
          退出登录
        </button>
      </div>
      <div className="gfoot" style={{ textAlign: "center", marginTop: 12 }}>
        LifeOS v1.0 · Next.js + Supabase
      </div>

      <ImportSheet
        key={importOpen ? "me-import" : "me-import-closed"}
        open={importOpen}
        onClose={() => setImportOpen(false)}
      />
      <WereadSheet open={wereadOpen} onClose={() => setWereadOpen(false)} />
      <GarminSheet
        open={garminOpen}
        onClose={() => setGarminOpen(false)}
        onChanged={loadGarmin}
      />
      <TrashSheet open={trashOpen} onClose={() => setTrashOpen(false)} />
      <DiagnosticsSheet open={diagOpen} onClose={() => setDiagOpen(false)} />
      <HealthApiSheet open={healthApiOpen} onClose={() => setHealthApiOpen(false)} />
    </>
  );
}
