"use client";

import { useId, useState } from "react";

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
  fill = false,
}: {
  values: (number | null)[];
  color: string;
  width?: number;
  height?: number;
  fill?: boolean;
}) {
  const uid = useId().replace(/[:]/g, "");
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
  const solid = parts.filter((seg) => seg.length >= 2);
  const baseY = height - pad;
  const areaD = solid
    .map(
      (seg) =>
        `M${sx(seg[0].x).toFixed(1)},${baseY} ` +
        seg.map((p) => `L${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ") +
        ` L${sx(seg[seg.length - 1].x).toFixed(1)},${baseY} Z`,
    )
    .join(" ");

  return (
    <svg
      width="100%"
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {fill && areaD && (
        <>
          <defs>
            <linearGradient id={`sp-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.3" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={areaD} fill={`url(#sp-${uid})`} />
        </>
      )}
      <path d={d} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      {last && <circle cx={sx(last.x)} cy={sy(last.y)} r="2.4" fill={color} />}
    </svg>
  );
}

export function Ring({
  value,
  size = 76,
  stroke = 8,
  color = "var(--blue)",
  colors,
  track = "var(--fill)",
  label,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  colors?: [string, string];
  track?: string;
  label?: string;
}) {
  const uid = useId().replace(/[:]/g, "");
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  const paint = colors ? `url(#ring-${uid})` : color;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label ?? `${Math.round(v * 100)}%`}
    >
      {colors && (
        <defs>
          <linearGradient id={`ring-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={colors[0]} />
            <stop offset="100%" stopColor={colors[1]} />
          </linearGradient>
        </defs>
      )}
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
      <circle
        className="ring-fill"
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={paint}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - v)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

export function ActivityRings({
  rings,
  size = 132,
  stroke = 10,
  gap = 5,
  label,
}: {
  rings: { value: number; color: string; label: string }[];
  size?: number;
  stroke?: number;
  gap?: number;
  label?: string;
}) {
  const cx = size / 2;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={
        label ?? rings.map((r) => `${r.label} ${Math.round(Math.max(0, Math.min(1, r.value)) * 100)}%`).join("，")
      }
    >
      {rings.map((r, i) => {
        const radius = (size - stroke) / 2 - i * (stroke + gap);
        const c = 2 * Math.PI * radius;
        const v = Math.max(0, Math.min(1, r.value));
        return (
          <g key={r.label}>
            <circle
              cx={cx}
              cy={cx}
              r={radius}
              fill="none"
              stroke={r.color}
              strokeOpacity={0.16}
              strokeWidth={stroke}
            />
            <circle
              className="ring-fill"
              cx={cx}
              cy={cx}
              r={radius}
              fill="none"
              stroke={r.color}
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={c * (1 - v)}
              transform={`rotate(-90 ${cx} ${cx})`}
            />
          </g>
        );
      })}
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
  const [hover, setHover] = useState<number | null>(null);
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

  const hoverDay = hover !== null ? days[hover] : null;
  const hoverRows =
    hoverDay === null
      ? []
      : series
          .map((s) => ({ s, v: s.get(hoverDay) }))
          .filter((r): r is { s: ChartSeries; v: number } => r.v !== null && isFinite(r.v));

  const pointFromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!days.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    setHover(Math.round(ratio * (days.length - 1)));
  };

  const moveHover = (delta: number) => {
    if (!days.length) return;
    setHover((prev) => {
      const base = prev ?? days.length - 1;
      return Math.max(0, Math.min(days.length - 1, base + delta));
    });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!days.length) return;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      moveHover(1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      moveHover(-1);
    } else if (e.key === "Home") {
      e.preventDefault();
      setHover(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setHover(days.length - 1);
    } else if (e.key === "Escape") {
      setHover(null);
    }
  };

  const spokenIndex = hover ?? (days.length ? days.length - 1 : null);
  const spokenDay = spokenIndex !== null ? days[spokenIndex] : null;
  const spoken = spokenDay
    ? `${spokenDay.slice(5).replace("-", "/")} ` +
      series
        .map((s) => {
          const v = s.get(spokenDay);
          return v === null || !isFinite(v)
            ? `${s.label} 无数据`
            : `${s.label} ${(s.fmt || ((n: number) => String(Math.round(n))))(v)}`;
        })
        .join("，")
    : "暂无数据";

  const tableDays = days.slice(-10);

  return (
    <>
      <div
        style={{ position: "relative", touchAction: "pan-y" }}
        tabIndex={0}
        role="group"
        aria-label={`${series.map((s) => s.label).join("、")} 趋势图，可用左右方向键查看数值`}
        onFocus={() => setHover((prev) => prev ?? (days.length ? days.length - 1 : null))}
        onKeyDown={onKeyDown}
        onPointerDown={pointFromEvent}
        onPointerMove={pointFromEvent}
        onPointerLeave={() => setHover(null)}
        onPointerCancel={() => setHover(null)}
      >
        <span className="sr-only" aria-live="polite">
          {spoken}
        </span>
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
            <text x={W - right + 4} y={g.y + 3} fontSize="10.5" fill="var(--text-3)">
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
                strokeDasharray={series.length > 1 ? ["", "5 4", "2 3"][si % 3] : undefined}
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

        {hover !== null && days.length > 1 && (
          <g aria-hidden="true">
            <line
              x1={sx(hover)}
              x2={sx(hover)}
              y1={top}
              y2={H - bottom}
              stroke="var(--text-3)"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
            {series.map((s, si) => {
              const v = s.get(days[hover]);
              if (v === null || !isFinite(v)) return null;
              return (
                <circle
                  key={si}
                  cx={sx(hover)}
                  cy={sy(v)}
                  r="3"
                  fill={s.color}
                  stroke="var(--card)"
                  strokeWidth="1.5"
                />
              );
            })}
          </g>
        )}

        {xLabels.map((x, i) => (
          <text
            key={i}
            x={sx(x.i)}
            y={H - 4}
            fontSize="10.5"
            fill="var(--text-3)"
            textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"}
          >
            {x.text}
          </text>
        ))}
      </svg>

      {hover !== null && hoverDay !== null && hoverRows.length > 0 && (
        <div
          className="chart-tip"
          aria-hidden="true"
          style={{ left: `${Math.min(84, Math.max(16, (sx(hover) / W) * 100))}%` }}
        >
          <div className="d">{hoverDay.slice(5).replace("-", "/")}</div>
          {hoverRows.map(({ s, v }) => (
            <div className="v" key={s.label}>
              <i style={{ background: s.color }} />
              {s.label} {(s.fmt || ((n: number) => String(Math.round(n))))(v)}
            </div>
          ))}
        </div>
      )}
      </div>

      <details className="chart-data">
        <summary>数据</summary>
        <div className="chart-table-wrap">
          <table className="chart-table">
            <thead>
              <tr>
                <th>日期</th>
                {series.map((s) => (
                  <th key={s.label}>{s.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableDays.map((day) => (
                <tr key={day}>
                  <td>{day.slice(5).replace("-", "/")}</td>
                  {series.map((s) => {
                    const v = s.get(day);
                    return (
                      <td key={s.label}>
                        {v === null || !isFinite(v)
                          ? "—"
                          : (s.fmt || ((n: number) => String(Math.round(n))))(v)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
