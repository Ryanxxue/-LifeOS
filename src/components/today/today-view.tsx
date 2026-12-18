"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useLifeData } from "@/lib/use-life";
import { useActions } from "@/lib/actions";
import { usePending } from "@/lib/pending";
import {
  activeBooks,
  doneCount,
  habitsForDay,
  habitStreak,
  hasCoreHealth,
  isDone,
  latestHealthDay,
  streak,
  weekReview,
  sportIcon,
  sportName,
} from "@/lib/metrics";
import { duration, fmtCN, fmtCNWeek, fmtClock, lastDays, today } from "@/lib/date";
import { coverOf, tint } from "@/lib/cover";
import { Ring, Spark } from "@/components/charts";
import { Icon, type IconName } from "@/components/ui/icon";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import type { Habit } from "@/lib/types";
import { HabitSheet } from "./habit-sheet";

const CELLS: {
  key: "sleep_total" | "hrv" | "resting_hr" | "stress" | "training_load" | "steps";
  label: string;
  icon: IconName;
  color: string;
  bg: string;
  unit: string;
  fmt: (v: number) => string;
  sub?: (row: Record<string, number | string | null>) => string;
}[] = [
  {
    key: "sleep_total",
    label: "睡眠",
    icon: "bed",
    color: "#5E5CE6",
    bg: "rgba(94,92,230,.15)",
    unit: "h",
    fmt: (v) => v.toFixed(1),
    sub: (r) => (r.sleep_deep ? `深睡 ${Number(r.sleep_deep).toFixed(1)}h` : ""),
  },
  {
    key: "hrv",
    label: "HRV",
    icon: "heart",
    color: "#30D158",
    bg: "rgba(48,209,88,.14)",
    unit: "ms",
    fmt: (v) => String(Math.round(v)),
  },
  {
    key: "resting_hr",
    label: "静息心率",
    icon: "heart",
    color: "#FF375F",
    bg: "rgba(255,55,95,.13)",
    unit: "bpm",
    fmt: (v) => String(Math.round(v)),
  },
  {
    key: "stress",
    label: "压力",
    icon: "med",
    color: "#FF9F0A",
    bg: "rgba(255,159,10,.14)",
    unit: "",
    fmt: (v) => String(Math.round(v)),
  },
  {
    key: "training_load",
    label: "训练负荷",
    icon: "flame",
    color: "#0A84FF",
    bg: "rgba(10,132,255,.15)",
    unit: "",
    fmt: (v) => String(Math.round(v)),
  },
  {
    key: "steps",
    label: "步数",
    icon: "steps",
    color: "#40C8E0",
    bg: "rgba(64,200,224,.14)",
    unit: "",
    fmt: (v) => Math.round(v).toLocaleString("zh-CN"),
  },
];

const SPARK_KEYS = new Set<string>(["stress", "training_load", "steps"]);

export function TodayView() {
  const { data, isLoading, error, refetch } = useLifeData();
  const pending = usePending();
  const actions = useActions();
  const confirm = useConfirm();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [sheet, setSheet] = useState<{ open: boolean; habit: Habit | null }>({
    open: false,
    habit: null,
  });

  const day = today();
  const review = useMemo(() => (data ? weekReview(data, pending) : []), [data, pending]);

  if (isLoading) {
    return (
      <>
        <div className="skeleton" style={{ height: 116, marginBottom: 10, marginTop: 6, borderRadius: "var(--r-lg)" }} />
        <div className="skeleton" style={{ height: 120, marginBottom: 10 }} />
        <div className="skeleton" style={{ height: 160 }} />
      </>
    );
  }

  if (!data || error) {
    return (
      <div className="card pad" style={{ marginTop: 20 }}>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>数据没有加载出来</div>
        <div style={{ color: "var(--text-2)", fontSize: "var(--fs-sm)", lineHeight: 1.7 }}>
          {error instanceof Error ? error.message : "请检查网络或 Supabase 配置。"}
        </div>
        <button className="btn primary" style={{ marginTop: 14 }} onClick={() => refetch()}>
          重新加载
        </button>
      </div>
    );
  }

  const total = habitsForDay(data, day).length;
  const done = doneCount(data, pending, day);
  const reading = activeBooks(data)
    .filter((b) => b.status === "reading")
    .slice(0, 6);

  const ownHealth = data.health[day];
  const coreDay = hasCoreHealth(ownHealth) ? day : latestHealthDay(data, 7);
  const health = coreDay ? data.health[coreDay] : undefined;
  const lastRun = (data.kv["sources_last_run"] || data.kv["coros_last_run"]) as
    | { at?: string; ok?: boolean; partial?: boolean }
    | undefined;
  const syncText = !lastRun?.at
    ? "未同步"
    : lastRun.ok === false || lastRun.partial
      ? "同步异常"
      : fmtClock(lastRun.at);

  const latest = data.activities[0];
  const habitRows = habitsForDay(data, day);
  const streakDays = streak(data, pending);
  const hour = new Date().getHours();
  const greet =
    hour < 5 ? "夜深了" : hour < 11 ? "早上好" : hour < 14 ? "中午好" : hour < 18 ? "下午好" : "晚上好";
  const pct = total > 0 ? done / total : 0;
  const trendDays = lastDays(7);
  const sparkOf = (key: string) =>
    trendDays.map((d) => {
      const h = data.health[d] as Record<string, number | string | null | undefined> | undefined;
      const v = h?.[key];
      return v === null || v === undefined ? null : Number(v);
    });

  async function toggleHabit(habitId: number) {
    try {
      const r = await actions.toggleCheckin(habitId, day);
      if (r === "queued") toast("已记在本机，联网后自动同步");
    } catch (e) {
      toast("保存失败：" + (e instanceof Error ? e.message : String(e)));
    }
  }

  async function removeHabit(h: Habit) {
    const ok = await confirm({
      title: `删除「${h.name}」？`,
      body: "历史打卡记录会保留，完成率统计不受影响。之后可在「我的 → 最近删除」恢复。",
      okText: "删除",
      danger: true,
    });
    if (!ok) return;
    try {
      await actions.archiveHabit(h.id);
      toast("已移除打卡项", { undo: () => actions.restoreHabit(h.id) });
    } catch (e) {
      toast("删除失败：" + (e instanceof Error ? e.message : String(e)));
    }
  }

  return (
    <>
      {data.offline && (
        <div className="freshness">
          <Icon name="info" size={15} style={{ flex: "none", marginTop: 1 }} />
          <span>
            正在显示本机缓存。{data.warnings.length > 0 && "以下数据没读到最新版本："}
            {data.warnings.length > 0 && data.warnings.join("、")}
          </span>
        </div>
      )}

      <section className="hero card" aria-label="今日概览">
        <div className="hero-ring">
          <Ring
            value={pct}
            size={82}
            stroke={9}
            color={total > 0 && done >= total ? "var(--green)" : "var(--blue)"}
            label={
              total > 0
                ? `今日打卡完成 ${done}/${total}，完成度 ${Math.round(pct * 100)}%`
                : "今日还没有打卡项"
            }
          />
          <div className="hero-ring-c" aria-hidden="true">
            {total > 0 ? (
              <>
                <b>{done}</b>
                <span>/{total}</span>
              </>
            ) : (
              <b>—</b>
            )}
          </div>
        </div>
        <div className="hero-main">
          <div className="hero-greet">{greet}</div>
          <div className="hero-date">{fmtCNWeek(day)}</div>
          <div className="hero-sub">
            {total === 0
              ? "今天还没有打卡项，先新建一个吧。"
              : done >= total
                ? "今天全部完成，保持住。"
                : `还有 ${total - done} 项打卡待完成。`}
          </div>
          <div className="hero-chips">
            <span className="hero-chip">
              <Icon name="flame" size={12} style={{ color: "var(--orange)" }} />
              连续全勤 {streakDays} 天
            </span>
            {health?.sleep_total != null && (
              <span className="hero-chip">
                <Icon name="bed" size={12} style={{ color: "#5E5CE6" }} />
                睡眠 {Number(health.sleep_total).toFixed(1)}h
              </span>
            )}
            {health?.hrv != null && (
              <span className="hero-chip">
                <Icon name="heart" size={12} style={{ color: "var(--green)" }} />
                HRV {Math.round(Number(health.hrv))}
              </span>
            )}
            {health?.steps != null && (
              <span className="hero-chip">
                <Icon name="steps" size={12} style={{ color: "var(--teal)" }} />
                步数 {Math.round(Number(health.steps)).toLocaleString("zh-CN")}
              </span>
            )}
          </div>
        </div>
      </section>

      <div className="today-cols">
        <div className="today-main">
          <div className="gtitle">
            <span>今日状态</span>
            <span
              className="num"
              style={{ marginLeft: "auto" }}
              title={lastRun?.at ? fmtClock(lastRun.at) : "还没有同步记录"}
            >
              {syncText}
            </span>
          </div>

      <div className="health-grid">
        {CELLS.map((c) => {
          const raw = health?.[c.key];
          const val = raw === null || raw === undefined ? null : Number(raw);
          const spark = SPARK_KEYS.has(c.key) ? sparkOf(c.key) : null;
          return (
            <div
              key={c.key}
              className={"hcell" + (val === null ? " off" : "")}
              style={{
                background: c.bg,
                borderColor: `color-mix(in srgb, ${c.color} 26%, transparent)`,
              }}
            >
              <div className="hl">
                <Icon name={c.icon} size={12} style={{ color: c.color }} />
                {c.label}
              </div>
              <div className="hv">
                {val === null ? "—" : c.fmt(val)}
                {val !== null && c.unit && <small>{c.unit}</small>}
              </div>
              <div className="hs">
                {val === null
                  ? "暂无"
                  : c.sub && health
                    ? c.sub(health as unknown as Record<string, number | string | null>)
                    : spark
                      ? (
                          <span className="hcell-spark">
                            <Spark values={spark} color={c.color} width={44} height={14} />
                          </span>
                        )
                      : ""}
              </div>
            </div>
          );
        })}
      </div>

      <section className="habit-section">
        <div className="habit-head">
          <h3>今日打卡</h3>
          <div className="habit-head-actions">
            {total > 0 && (
              <button
                className="habit-edit"
                onClick={() => setEditing((v) => !v)}
                aria-label={editing ? "完成编辑" : "编辑打卡项"}
              >
                {editing ? "完成" : "编辑"}
              </button>
            )}
            <button
              className="habit-add"
              onClick={() => setSheet({ open: true, habit: null })}
              aria-label="新建打卡项"
              title="新建打卡项"
            >
              <Icon name="plus" size={17} />
            </button>
          </div>

          {total > 0 && (
            <div className="habit-progress" aria-hidden="true">
              <i style={{ width: `${Math.round((done / total) * 100)}%` }} />
            </div>
          )}
        </div>

        {total === 0 ? (
          <div className="card">
            <div className="empty">
              还没有打卡项。
              <br />
              点右上角「+」新建一个，之后可随时编辑。
            </div>
            <button
              className="habit-add-row"
              onClick={() => setSheet({ open: true, habit: null })}
            >
              <Icon name="plus" size={16} />
              新建打卡项
            </button>
          </div>
        ) : editing ? (
          <div className="card habit-list">
            {habitRows.map((h) => {
              const on = isDone(data, pending, h.id, day);
              const st = habitStreak(data, pending, h.id);
              return (
                <div
                  className={"habit-item" + (on ? " done" : "")}
                  key={h.id}
                  style={
                    on
                      ? {
                          background: tint(h.color, 0.07),
                        }
                      : undefined
                  }
                >
                  <button
                    className="habit-toggle"
                    aria-pressed={on}
                    aria-label={`${h.name}${on ? "，已完成" : ""}`}
                    onClick={() => toggleHabit(h.id)}
                  >
                    <span
                      className="habit-ic"
                      style={
                        on
                          ? { background: h.color, color: "#fff" }
                          : { background: tint(h.color, 0.14), color: h.color }
                      }
                    >
                      <Icon name={(h.icon as IconName) || "check"} size={18} />
                    </span>
                    <span className="habit-copy">
                      <span className="habit-name">{h.name}</span>
                      <span className="habit-meta">
                        {[h.target || "每天", st > 1 ? `连续 ${st} 天` : ""]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </button>

                  {editing && (
                    <div className="habit-actions">
                      <button
                        className="iconbtn"
                        onClick={() => setSheet({ open: true, habit: h })}
                        aria-label="编辑"
                      >
                        <Icon name="pen" size={14} />
                      </button>
                      <button
                        className="iconbtn danger"
                        onClick={() => removeHabit(h)}
                        aria-label="删除"
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </div>
                  )}

                  <button
                    className={"habit-check" + (on ? " on" : "")}
                    style={
                      on
                        ? { background: h.color, borderColor: h.color }
                        : { borderColor: tint(h.color, 0.35) }
                    }
                    aria-label={`${h.name}${on ? "，已完成" : ""}`}
                    onClick={() => toggleHabit(h.id)}
                  >
                    <Icon name="check" size={16} />
                  </button>
                </div>
              );
            })}
            <button
              className="habit-add-row"
              onClick={() => setSheet({ open: true, habit: null })}
            >
              <Icon name="plus" size={16} />
              新建打卡项
            </button>
          </div>
        ) : (
          <div className={"habit-grid" + (total <= 2 ? " wide" : "")}>
            {habitRows.map((h) => {
              const on = isDone(data, pending, h.id, day);
              const st = habitStreak(data, pending, h.id);
              return (
                <button
                  key={h.id}
                  className={"habit-tile" + (on ? " done" : "")}
                  aria-pressed={on}
                  aria-label={`${h.name}${on ? "，已完成" : ""}`}
                  style={
                    on
                      ? {
                          background: tint(h.color, 0.1),
                          borderColor: tint(h.color, 0.22),
                        }
                      : undefined
                  }
                  onClick={() => toggleHabit(h.id)}
                >
                  <span
                    className="habit-ic"
                    style={
                      on
                        ? { background: h.color, color: "#fff" }
                        : { background: tint(h.color, 0.14), color: h.color }
                    }
                  >
                    <Icon name={(h.icon as IconName) || "check"} size={16} />
                  </span>
                  <span className="habit-copy">
                    <span className="habit-name">{h.name}</span>
                    <span className="habit-meta">
                      {st > 1 ? `连续 ${st} 天` : h.target || "每天"}
                    </span>
                  </span>
                  <span
                    className={"habit-tile-check" + (on ? " on" : "")}
                    style={
                      on
                        ? { background: h.color, borderColor: h.color }
                        : { borderColor: tint(h.color, 0.38) }
                    }
                  >
                    <Icon name="check" size={13} />
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

        </div>

        <aside className="today-side">
      {!editing && (
        <div className="gtitle">
          <span>本周</span>
          <span className="num" style={{ marginLeft: "auto" }}>
            连续全勤 {streakDays} 天
          </span>
        </div>
      )}

      {!editing && (
        <details className="review" open={new Date().getDay() === 1}>
          <summary>
            本周回顾 · 对比上周
            <span className="rs">点此展开/收起</span>
          </summary>
          <div className="review-body">
            {review.map((r) => {
              let delta = "—";
              let cls = "";
              if (r.cur !== null && r.prev !== null && r.prev !== 0) {
                const pct = ((r.cur - r.prev) / Math.abs(r.prev)) * 100;
                cls = pct > 0.5 ? "up" : pct < -0.5 ? "down" : "";
                delta =
                  (pct > 0 ? "↑ " : pct < 0 ? "↓ " : "") + Math.abs(Math.round(pct)) + "%";
              }
              return (
                <div className="rv-row" key={r.k}>
                  <span className="rk">{r.k}</span>
                  <span className="rv">{r.fmt(r.cur)}</span>
                  <span className="rp">上周 {r.fmt(r.prev)}</span>
                  <span className={"rd " + cls}>{delta}</span>
                </div>
              );
            })}
          </div>
        </details>
      )}

      {reading.length > 0 && (
        <>
          <div className="sec-head">
            <div className="sec-t">在读</div>
            <Link href="/library" style={{ color: "var(--blue)", fontSize: 14 }}>
              全部
            </Link>
          </div>
          <div className="card">
            <div className="rail">
              {reading.map((b) => {
                const [a, c] = coverOf(b);
                const pr = Math.max(0, Math.min(100, Number(b.progress) || 0));
                return (
                  <Link className="book" href="/library" key={b.id}>
                    <div className="cover" style={{ background: `linear-gradient(155deg, ${a}, ${c})` }}>
                      <div className="ct">{b.title}</div>
                    </div>
                    <div className="bk-t">{b.title}</div>
                    {pr > 0 && (
                      <div className="bk-prog">
                        <i style={{ width: `${pr}%` }} />
                      </div>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        </>
      )}

      {latest && (
        <>
          <div className="gtitle">最近运动</div>
          <div className="card">
            <div className="rowbtn" style={{ cursor: "default" }}>
              <div className="icbox" style={{ background: "var(--green)" }}>
                <Icon name={sportIcon(latest)} size={17} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="rb-t">{sportName(latest)}</div>
                <div className="rb-s">
                  {fmtCN(String(latest.day).slice(0, 10))}
                  {latest.duration_sec ? ` · ${duration(latest.duration_sec)}` : ""}
                  {latest.distance_m
                    ? ` · ${(Number(latest.distance_m) / 1000).toFixed(2)} km`
                    : ""}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

        </aside>
      </div>

      <HabitSheet
        key={sheet.open ? `open-${sheet.habit?.id ?? "new"}` : "closed"}
        open={sheet.open}
        onClose={() => setSheet({ open: false, habit: null })}
        habit={sheet.habit}
      />
    </>
  );
}
