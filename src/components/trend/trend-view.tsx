"use client";

import { useMemo, useState } from "react";
import { useLifeData } from "@/lib/use-life";
import { usePending } from "@/lib/pending";
import {
  factorInsights,
  rateOfDay,
  avgHealth,
  seriesOf,
} from "@/lib/metrics";
import { addDays, lastDays, today } from "@/lib/date";
import { mean } from "@/lib/stats";
import { LineChart, Spark, type ChartSeries } from "@/components/charts";
import { Segmented } from "@/components/ui/controls";
import { Icon } from "@/components/ui/icon";

function delta(cur: number | null, prev: number | null): { text: string; cls: string } {
  if (cur === null || prev === null || !prev) return { text: "暂无对比", cls: "" };
  const pct = ((cur - prev) / Math.abs(prev)) * 100;
  if (Math.abs(pct) < 0.5) return { text: "与上一周期持平", cls: "" };
  return {
    text: `${pct > 0 ? "↑ " : "↓ "}${Math.abs(Math.round(pct))}% · 较上期`,
    cls: pct > 0 ? "up" : "down",
  };
}

function trendSummary(
  days: string[],
  get: (d: string) => number | null,
  fmt: (v: number) => string,
): string {
  const pts = days
    .map((d) => ({ d, v: get(d) }))
    .filter((p): p is { d: string; v: number } => p.v !== null && isFinite(p.v));
  if (!pts.length) return "这段时间还没有数据。";
  const avg = pts.reduce((n, p) => n + p.v, 0) / pts.length;
  let min = pts[0];
  let max = pts[0];
  for (const p of pts) {
    if (p.v < min.v) min = p;
    if (p.v > max.v) max = p;
  }
  const fd = (d: string) => d.slice(5).replace("-", "/");
  return `平均 ${fmt(avg)}，最高 ${fmt(max.v)}（${fd(max.d)}），最低 ${fmt(min.v)}（${fd(
    min.d,
  )}），共 ${pts.length} 天有数据。`;
}

export function TrendView() {
  const { data, isLoading, error, refetch } = useLifeData();
  const pending = usePending();
  const [range, setRange] = useState(30);
  const [chart, setChart] = useState<"rate" | "sleep">("rate");

  const days = useMemo(() => lastDays(range), [range]);
  const prevDays = useMemo(() => {
    const end = addDays(today(), -range);
    return lastDays(range, end);
  }, [range]);

  if (isLoading) {
    return (
      <>
        <div className="head">
          <div className="date">正在加载…</div>
          <h2>趋势</h2>
        </div>
        <div className="skeleton" style={{ height: 96, marginBottom: 10 }} />
        <div className="skeleton" style={{ height: 200 }} />
      </>
    );
  }

  if (!data || error) {
    return (
      <div className="card pad" style={{ marginTop: 20 }}>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>趋势没有加载出来</div>
        <div style={{ color: "var(--text-2)", fontSize: 13.5 }}>
          {error instanceof Error ? error.message : "请检查网络。"}
        </div>
        <button className="btn primary" style={{ marginTop: 14 }} onClick={() => refetch()}>
          重新加载
        </button>
      </div>
    );
  }

  const rateGet = (d: string) => rateOfDay(data, pending, d);
  const sleepGet = (d: string) => {
    const h = data.health[d];
    return h && h.sleep_total !== null ? Number(h.sleep_total) : null;
  };
  const hrvGet = (d: string) => {
    const h = data.health[d];
    return h && h.hrv !== null ? Number(h.hrv) : null;
  };
  const rhrGet = (d: string) => {
    const h = data.health[d];
    return h && h.resting_hr !== null ? Number(h.resting_hr) : null;
  };

  const rates = days.map(rateGet).filter((v): v is number => v !== null);
  const avgRate = rates.length ? mean(rates) : null;
  const avgSleep = avgHealth(data, days, "sleep_total");
  const avgHrv = avgHealth(data, days, "hrv");
  const avgRhr = avgHealth(data, days, "resting_hr");

  const prevRates = prevDays.map(rateGet).filter((v): v is number => v !== null);
  const prevRate = prevRates.length ? mean(prevRates) : null;
  const prevSleep = avgHealth(data, prevDays, "sleep_total");
  const prevHrv = avgHealth(data, prevDays, "hrv");
  const prevRhr = avgHealth(data, prevDays, "resting_hr");

  const healthDays = Object.keys(data.health).length;
  const insights = factorInsights(data, pending, days);

  const rateSeries: ChartSeries = {
    label: "完成率",
    color: "var(--blue)",
    get: (d) => {
      const r = rateGet(d);
      return r === null ? null : r * 100;
    },
    min: 0,
    max: 100,
    fmt: (v) => `${Math.round(v)}%`,
  };
  const sleepSeries: ChartSeries = {
    label: "睡眠",
    color: "var(--orange)",
    get: sleepGet,
    min: 0,
    max: 10,
    fmt: (v) => `${v.toFixed(1)}h`,
  };
  const hrvSeries: ChartSeries = {
    label: "HRV",
    color: "var(--green)",
    get: hrvGet,
    fmt: (v) => String(Math.round(v)),
  };
  const rhrSeries: ChartSeries = {
    label: "静息心率",
    color: "var(--pink)",
    get: rhrGet,
    fmt: (v) => String(Math.round(v)),
  };

  const cards = [
    {
      k: "打卡完成率",
      v: avgRate === null ? "—" : `${Math.round(avgRate * 100)}`,
      unit: "%",
      d: delta(avgRate, prevRate),
      sub: `${rates.length} 天有效`,
      s: seriesOf(days, rateGet),
      c: "var(--blue)",
    },
    {
      k: "平均睡眠",
      v: avgSleep === null ? "—" : avgSleep.toFixed(1),
      unit: "h",
      d: delta(avgSleep, prevSleep),
      sub: `${days.filter((d) => sleepGet(d) !== null).length} 天有数据`,
      s: seriesOf(days, sleepGet),
      c: "var(--orange)",
    },
    {
      k: "平均 HRV",
      v: avgHrv === null ? "—" : String(Math.round(avgHrv)),
      unit: "ms",
      d: delta(avgHrv, prevHrv),
      sub: `${days.filter((d) => hrvGet(d) !== null).length} 天有数据`,
      s: seriesOf(days, hrvGet),
      c: "var(--green)",
    },
    {
      k: "平均静息心率",
      v: avgRhr === null ? "—" : String(Math.round(avgRhr)),
      unit: "bpm",
      d: delta(avgRhr, prevRhr),
      sub: `${days.filter((d) => rhrGet(d) !== null).length} 天有数据`,
      s: seriesOf(days, rhrGet),
      c: "var(--pink)",
    },
  ];

  return (
    <>
      <div className="head">
        <div className="date">
          近 {range} 天 · {healthDays} 天有身体数据
        </div>
        <h2>趋势</h2>
      </div>

      <Segmented
        value={range}
        onChange={(v) => setRange(v)}
        options={[
          { value: 30, label: "30 天" },
          { value: 60, label: "60 天" },
          { value: 90, label: "90 天" },
        ]}
      />

      <div className="metric" style={{ marginTop: 12 }}>
        {cards.map((c) => (
          <div className="mcell" key={c.k}>
            <div className="k">{c.k}</div>
            <div className="v">
              {c.v}
              <span>{c.unit}</span>
            </div>
            <div className={"cmp " + c.d.cls}>{c.d.text}</div>
            <div className="spark">
              <Spark values={c.s} color={c.c} />
            </div>
            <div className="d">{c.sub}</div>
          </div>
        ))}
      </div>

      <div className="trend-charts">
        <div className="chartcard">
          <div className="chart-head">
            <div className="t">每日走势</div>
            <Segmented
              mini
              value={chart}
              onChange={(v) => setChart(v)}
              options={[
                { value: "rate", label: "完成率" },
                { value: "sleep", label: "睡眠" },
              ]}
            />
          </div>
          <LineChart days={days} series={[chart === "rate" ? rateSeries : sleepSeries]} />
          <div className="chart-sum">
            {chart === "rate"
              ? trendSummary(
                  days,
                  (d) => {
                    const r = rateGet(d);
                    return r === null ? null : r * 100;
                  },
                  (v) => `${Math.round(v)}%`,
                )
              : trendSummary(days, sleepGet, (v) => `${v.toFixed(1)} 小时`)}
          </div>
        </div>

        <div className="chartcard">
          <div className="chart-head">
            <div className="t">HRV 与静息心率</div>
            <div className="lg">
              <span>
                <i style={{ background: "var(--green)" }} />
                HRV
              </span>
              <span>
                <i
                  style={{
                    background:
                      "repeating-linear-gradient(90deg, var(--pink) 0 3px, transparent 3px 6px)",
                  }}
                />
                心率
              </span>
            </div>
          </div>
          <LineChart days={days} series={[hrvSeries, rhrSeries]} />
          <div className="chart-sum">
            HRV：{trendSummary(days, hrvGet, (v) => `${Math.round(v)} ms`)}
            <br />
            静息心率：{trendSummary(days, rhrGet, (v) => `${Math.round(v)} bpm`)}
          </div>
        </div>
      </div>

      <div className="gtitle">
        <span>相关性 · 今天的身体状态 × 明天的完成率</span>
      </div>
      <div className="card corr-card">
        {insights.map((x) => {
          const r = x.r ?? 0;
          const w = Math.min(50, Math.abs(r) * 50);
          return (
            <div className="corr-row" key={String(x.field)}>
              <div className="cn">{x.label}</div>
              <div className="corr-bar" aria-hidden="true">
                <div
                  style={{
                    position: "absolute",
                    left: "50%",
                    top: 0,
                    bottom: 0,
                    width: 1,
                    background: "var(--sep)",
                  }}
                />
                <i
                  style={{
                    left: r >= 0 ? "50%" : `${50 - w}%`,
                    width: `${w}%`,
                    background: r >= 0 ? "var(--green)" : "var(--red)",
                  }}
                />
              </div>
              <div className="cv">
                {x.r === null ? "数据不足" : `r=${r.toFixed(2)} · p=${x.p! < 0.01 ? "<0.01" : x.p!.toFixed(2)}`}
              </div>
            </div>
          );
        })}
      </div>
      <div className="gfoot">
        样本数少于 3 天不计算；p &lt; 0.05 才算统计上显著。相关不等于因果，只当作观察线索。
      </div>

      {healthDays === 0 && (
        <div className="card pad" style={{ marginTop: 16, color: "var(--text-2)", fontSize: 13.5 }}>
          <Icon name="info" size={16} style={{ display: "inline", verticalAlign: "-3px", marginRight: 6 }} />
          还没有身体数据。到「我的 → 数据连接」连接 COROS，或在日历里手动补录后即可看到趋势。
        </div>
      )}
    </>
  );
}
