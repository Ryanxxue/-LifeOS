"use client";

import { useId } from "react";

function segs(values: (number | null)[]): { x: number; y: number }[][] {
  const out: { x: number; y: number }[][] = [];
  let cur: { x: number; y: number }[] = [];
  values.forEach((v, i) => {
    if (v === null || !isFinite(v)) {
      if (cur.length) out.push(cur);
      cur = [];
    } else {
      cur.push({ x: i, y: v });
    }
  });
  if (cur.length) out.push(cur);
  return out;
}

export function Spark({
  values,
  color,
  width = 128,
  height = 30,
}: {
  values: (number | null)[];
  color: string;
  width?: number;
  height?: number;
}) {
  const nums = values.filter((v): v is number => v !== null && isFinite(v));
  if (nums.length < 2) {
    return (
      <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <line
          x1="0"
          y1={height - 3}
          x2={width}
          y2={height - 3}
          stroke="var(--fill-2)"
          strokeWidth="1.5"
          strokeDasharray="3 3"
        />
      </svg>
    );
  }
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  const span = hi - lo || 1;
  const pad = 3;
  const sx = (i: number) => (i / Math.max(1, values.length - 1)) * (width - 4) + 2;
  const sy = (v: number) => height - pad - ((v - lo) / span) * (height - pad * 2);

  const parts = segs(values);
  const d = parts
    .map((seg) =>
      seg.length === 1
        ? `M${sx(seg[0].x)},${sy(seg[0].y)} h0.01`
        : seg
            .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`)
            .join(" "),
    )
    .join(" ");
  const last = parts[parts.length - 1]?.at(-1);

  return (
    <svg
      width="100%"
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={d} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      {last && <circle cx={sx(last.x)} cy={sy(last.y)} r="2.4" fill={color} />}
    </svg>
  );
}

export interface ChartSeries {
  label: string;
  color: string;
  get: (day: string) => number | null;
  min?: number;
  max?: number;
  fmt?: (v: number) => string;
}

export function LineChart({
  days,
  series,
  height = 168,
}: {
  days: string[];
  series: ChartSeries[];
  height?: number;
}) {
  const uid = useId().replace(/[:]/g, "");
  const W = 340;
  const H = 150;
  const left = 2;
  const right = 30;
  const top = 10;
  const bottom = 18;

  const all = series.flatMap((s) =>
    days.map((d) => s.get(d)).filter((v): v is number => v !== null && isFinite(v)),
  );

  let lo = all.length ? Math.min(...all) : 0;
  let hi = all.length ? Math.max(...all) : 1;
  const fixedMin = series.every((s) => s.min !== undefined)
    ? Math.min(...series.map((s) => s.min!))
    : undefined;
  const fixedMax = series.every((s) => s.max !== undefined)
    ? Math.max(...series.map((s) => s.max!))
    : undefined;
  if (fixedMin !== undefined && fixedMax !== undefined) {
    lo = fixedMin;
    hi = fixedMax;
  } else {
    for (const s of series) {
      if (s.min !== undefined) lo = Math.min(lo, s.min);
      if (s.max !== undefined) hi = Math.max(hi, s.max);
    }
    if (hi === lo) hi = lo + 1;
    const pad = (hi - lo) * 0.08;
    lo = lo - pad;
    hi = hi + pad;
  }
  const span = hi - lo || 1;

  const sx = (i: number) =>
    left + (days.length <= 1 ? 0 : (i / (days.length - 1)) * (W - left - right));
  const sy = (v: number) => top + (1 - (v - lo) / span) * (H - top - bottom);

  const labelFmt = series[0]?.fmt || ((v: number) => String(Math.round(v)));
  const grid = [0, 0.5, 1].map((f) => ({
    y: top + f * (H - top - bottom),
    v: hi - f * span,
  }));

  const xLabels = days.length
    ? [
        { i: 0, text: days[0].slice(5).replace("-", "/") },
        { i: Math.floor((days.length - 1) / 2), text: days[Math.floor((days.length - 1) / 2)].slice(5).replace("-", "/") },
        { i: days.length - 1, text: days[days.length - 1].slice(5).replace("-", "/") },
      ]
    : [];

  return (
    <svg
      width="100%"
      style={{ width: "100%", height: "auto", display: "block" }}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={series.map((s) => s.label).join("、") + " 趋势图"}
    >
      <defs>
        {series.map((s, si) => (
          <linearGradient key={si} id={`g-${uid}-${si}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={s.color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={s.color} stopOpacity="0" />
          </linearGradient>
        ))}
      </defs>

      {grid.map((g, i) => (
        <g key={i}>
          <line x1={left} x2={W - right} y1={g.y} y2={g.y} stroke="var(--sep)" strokeWidth="1" strokeDasharray={i === 2 ? "" : "3 4"} />
          <text x={W - right + 4} y={g.y + 3} fontSize="7.5" fill="var(--text-3)">
            {labelFmt(g.v)}
          </text>
        </g>
      ))}

      {series.map((s, si) => {
        const vals = days.map((d) => s.get(d));
        const parts = segs(vals);
        const line = parts
          .map((seg) =>
            seg
              .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`)
              .join(" "),
          )
          .join(" ");

        const solid = parts.filter((seg) => seg.length >= 2);
        const areaD = solid
          .map((seg) => {
            const baseY = H - bottom;
            return (
              `M${sx(seg[0].x).toFixed(1)},${baseY} ` +
              seg.map((p) => `L${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ") +
              ` L${sx(seg[seg.length - 1].x).toFixed(1)},${baseY} Z`
            );
          })
          .join(" ");

        return (
          <g key={si}>
            {series.length === 1 && areaD && <path d={areaD} fill={`url(#g-${uid}-${si})`} />}
            <path
              d={line}
              fill="none"
              stroke={s.color}
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {parts
              .flat()
              .filter((_, idx, arr) => arr.length <= 16 || idx === arr.length - 1)
              .map((p, pi) => (
                <circle key={pi} cx={sx(p.x)} cy={sy(p.y)} r="1.9" fill={s.color} />
              ))}
          </g>
        );
      })}

      {xLabels.map((x, i) => (
        <text
          key={i}
          x={sx(x.i)}
          y={H - 4}
          fontSize="7.5"
          fill="var(--text-3)"
          textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"}
        >
          {x.text}
        </text>
      ))}
    </svg>
  );
}
