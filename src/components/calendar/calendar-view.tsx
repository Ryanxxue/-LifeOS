"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLifeData } from "@/lib/use-life";
import { useActions } from "@/lib/actions";
import { usePending } from "@/lib/pending";
import {
  activitiesForDay,
  doneCount,
  habitsForDay,
  isDone,
  rateOfDay,
  sportIcon,
  sportName,
} from "@/lib/metrics";
import { addDays, addMonths, dayKey, duration, fmtCN, parseDay, today, WK } from "@/lib/date";
import { tint } from "@/lib/cover";
import { Icon, type IconName } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { sourceLabel } from "@/lib/sources/merge";

function levelOf(rate: number | null): number {
  if (rate === null) return 0;
  if (rate >= 1) return 4;
  if (rate >= 0.67) return 3;
  if (rate >= 0.34) return 2;
  if (rate > 0) return 1;
  return 0;
}

export function CalendarView() {
  const { data, isLoading, error, refetch } = useLifeData();
  const pending = usePending();
  const actions = useActions();
  const toast = useToast();

  const now = new Date();
  const [view, setView] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const [selDay, setSelDay] = useState(today());
  const [focusDay, setFocusDay] = useState(today());
  const cellRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const wantFocus = useRef(false);

  function moveFocus(e: React.KeyboardEvent<HTMLButtonElement>, day: string) {
    let target: string | null = null;
    const dow = parseDay(day).getDay();
    switch (e.key) {
      case "ArrowLeft":
        target = addDays(day, -1);
        break;
      case "ArrowRight":
        target = addDays(day, 1);
        break;
      case "ArrowUp":
        target = addDays(day, -7);
        break;
      case "ArrowDown":
        target = addDays(day, 7);
        break;
      case "Home":
        target = addDays(day, -dow);
        break;
      case "End":
        target = addDays(day, 6 - dow);
        break;
      case "PageUp":
        target = dayKey(addMonths(parseDay(day), -1));
        break;
      case "PageDown":
        target = dayKey(addMonths(parseDay(day), 1));
        break;
      default:
        return;
    }
    e.preventDefault();
    if (target === focusDay) {
      cellRefs.current.get(target)?.focus();
      return;
    }
    const td = parseDay(target);
    if (td.getMonth() !== view.getMonth() || td.getFullYear() !== view.getFullYear()) {
      setView(new Date(td.getFullYear(), td.getMonth(), 1));
    }
    wantFocus.current = true;
    setSelDay(target);
    setFocusDay(target);
  }

  const cells = useMemo(() => {
    const y = view.getFullYear();
    const m = view.getMonth();
    const first = new Date(y, m, 1);
    const startPad = first.getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const total = Math.ceil((startPad + daysInMonth) / 7) * 7;
    return Array.from({ length: total }, (_, i) => {
      const d = new Date(y, m, i - startPad + 1);
      return { day: dayKey(d), num: d.getDate(), out: d.getMonth() !== m };
    });
  }, [view]);

  useEffect(() => {
    if (!wantFocus.current) return;
    wantFocus.current = false;
    cellRefs.current.get(focusDay)?.focus();
  }, [focusDay, view, cells]);

  if (isLoading) {
    return (
      <>
        <div className="head">
          <div className="date">正在加载…</div>
          <h2>日历</h2>
        </div>
        <div className="skeleton" style={{ height: 330 }} />
      </>
    );
  }

  if (!data || error) {
    return (
      <div className="card pad" style={{ marginTop: 20 }}>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>日历没有加载出来</div>
        <div style={{ color: "var(--text-2)", fontSize: 13.5 }}>
          {error instanceof Error ? error.message : "请检查网络。"}
        </div>
        <button className="btn primary" style={{ marginTop: 14 }} onClick={() => refetch()}>
          重新加载
        </button>
      </div>
    );
  }

  const y = view.getFullYear();
  const m = view.getMonth();
  const monthDays: string[] = [];
  const dim = new Date(y, m + 1, 0).getDate();
  for (let d = 1; d <= dim; d++) monthDays.push(dayKey(new Date(y, m, d)));

  const fullDays = monthDays.filter((d) => rateOfDay(data, pending, d) === 1).length;
  const anyDays = monthDays.filter((d) => {
    const r = rateOfDay(data, pending, d);
    return r !== null && r > 0;
  }).length;
  const monthActs = monthDays.reduce((n, d) => n + activitiesForDay(data, d).length, 0);

  const dayHabits = habitsForDay(data, selDay);
  const done = doneCount(data, pending, selDay);
  const acts = activitiesForDay(data, selDay);
  const health = data.health[selDay];
  const sd = parseDay(selDay);
  const tabDay = cells.some((c) => c.day === focusDay)
    ? focusDay
    : cells.find((c) => !c.out)?.day || cells[0]?.day || focusDay;

  return (
    <>
      <div className="head">
        <div className="date">
          本月完成 {fullDays} 天 · 有记录 {anyDays} 天
          {monthActs ? ` · 运动 ${monthActs} 次` : ""}
        </div>
        <h2>日历</h2>
      </div>

      <div className="calendar-cols">
        <div className="calendar-main">
      <div className="cal">
        <div className="cal-top">
          <div className="cal-title">
            {y} 年 {m + 1} 月
          </div>
          <div className="cal-nav">
            <button
              className="wide"
              onClick={() => {
                setView(new Date(now.getFullYear(), now.getMonth(), 1));
                setSelDay(today());
                setFocusDay(today());
              }}
            >
              今天
            </button>
            <button aria-label="上个月" onClick={() => setView(addMonths(view, -1))}>
              <Icon name="left" size={16} />
            </button>
            <button aria-label="下个月" onClick={() => setView(addMonths(view, 1))}>
              <Icon name="chev" size={16} />
            </button>
          </div>
        </div>

        <div className="wk">
          {WK.map((w) => (
            <div key={w}>{w}</div>
          ))}
        </div>

        <div className="cal-grid">
          {cells.map((c) => {
            const lv = levelOf(rateOfDay(data, pending, c.day));
            const actsOfDay = activitiesForDay(data, c.day);
            const cls = [
              "cal-cell",
              c.out && "out",
              lv > 0 && `l${lv}`,
              c.day === today() && "today",
              c.day === selDay && "sel",
            ]
              .filter(Boolean)
              .join(" ");
            return (
              <button
                key={c.day}
                ref={(el) => {
                  if (el) cellRefs.current.set(c.day, el);
                  else cellRefs.current.delete(c.day);
                }}
                className={cls}
                tabIndex={c.day === tabDay ? 0 : -1}
                onClick={() => {
                  setSelDay(c.day);
                  setFocusDay(c.day);
                }}
                onKeyDown={(e) => moveFocus(e, c.day)}
                aria-current={c.day === today() ? "date" : undefined}
                aria-label={`${fmtCN(c.day)}${lv ? `，完成率等级 ${lv}` : ""}${
                  actsOfDay.length ? `，${actsOfDay.length} 条运动` : ""
                }`}
              >
                <span>{c.num}</span>
                {actsOfDay.length > 0 && !c.out && (
                  <span className="act-badge">
                    <Icon name={sportIcon(actsOfDay[0])} size={9} />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="legend">
          <span className="lg-act">
            <Icon name="run" size={10} /> 有运动
          </span>
          <span>少</span>
          <i style={{ background: "var(--heat-1)" }} />
          <i style={{ background: "var(--heat-2)" }} />
          <i style={{ background: "var(--heat-3)" }} />
          <i style={{ background: "var(--blue)" }} />
          <span>多</span>
        </div>
      </div>
        </div>

        <div className="calendar-side">
      <div className="gtitle">
        <span>
          {sd.getMonth() + 1}月{sd.getDate()}日 周{WK[sd.getDay()]}
        </span>
        <span className="num" style={{ marginLeft: "auto" }}>
          {dayHabits.length ? `完成 ${done}/${dayHabits.length}` : "这一天没有打卡项"}
        </span>
      </div>

      {dayHabits.length > 0 && (
        <div className="card">
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "10px 4px",
              padding: "14px 10px",
              justifyContent: "flex-start",
            }}
          >
            {dayHabits.map((h) => {
              const on = isDone(data, pending, h.id, selDay);
              return (
                <button
                  key={h.id}
                  className={"hhabit" + (on ? " on" : "")}
                  aria-pressed={on}
                  onClick={async () => {
                    const r = await actions.toggleCheckin(h.id, selDay);
                    if (r === "queued") toast("已记在本机，联网后自动同步");
                  }}
                >
                  <span
                    className="hb"
                    style={
                      on
                        ? { background: h.color, boxShadow: `0 0 0 3px ${tint(h.color, 0.16)}` }
                        : undefined
                    }
                  >
                    <Icon name={(h.icon as IconName) || "check"} size={18} />
                  </span>
                  <span className="hn">{h.name}</span>
                </button>
              );
            })}
          </div>

          {health && (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "6px 14px",
                padding: "10px 16px",
                borderTop: "1px solid var(--sep)",
                fontSize: 12,
                color: "var(--text-2)",
              }}
            >
              {health.sleep_total !== null && <span>睡眠 {Number(health.sleep_total).toFixed(1)}h</span>}
              {health.hrv !== null && <span>HRV {health.hrv}ms</span>}
              {health.resting_hr !== null && <span>静息 {health.resting_hr}bpm</span>}
              {health.stress !== null && <span>压力 {health.stress}</span>}
              {health.steps !== null && <span>步数 {Number(health.steps).toLocaleString("zh-CN")}</span>}
              {health.source && (
                <span style={{ marginLeft: "auto", color: "var(--text-3)" }}>
                  来源 {sourceLabel(health.source)}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      <div className="gtitle" style={{ justifyContent: "space-between" }}>
        <span>运动记录 · {acts.length} 条</span>
        <Link href="/me" style={{ color: "var(--blue)", fontSize: 13 }}>
          同步
        </Link>
      </div>

      {acts.length ? (
        <div className="card">
          {acts.map((a) => (
            <div className="rowbtn" key={a.id} style={{ cursor: "default" }}>
              <div className="icbox" style={{ background: "var(--green)" }}>
                <Icon name={sportIcon(a)} size={17} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="rb-t">{sportName(a)}</div>
                <div className="rb-s">
                  {a.duration_sec ? duration(a.duration_sec) : ""}
                  {a.distance_m ? ` · ${(Number(a.distance_m) / 1000).toFixed(2)} km` : ""}
                  {a.avg_hr ? ` · 均心 ${a.avg_hr}` : ""}
                  {a.calories ? ` · ${a.calories} kcal` : ""}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card">
          <div className="empty sm">
            这一天没有运动记录
            <br />
            <span style={{ fontSize: 12 }}>连接 Garmin 或 COROS 后，运动会落到对应日期</span>
          </div>
        </div>
      )}

      {selDay !== today() && (
        <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}>
          <button className="btn sm" onClick={() => setSelDay(today())}>
            回到今天
          </button>
        </div>
      )}
        </div>
      </div>
    </>
  );
}
