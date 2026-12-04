export function mean(xs: number[]): number | null {
  if (!xs.length) return null;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function pearson(xs: number[], ys: number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  const mx = mean(xs.slice(0, n))!;
  const my = mean(ys.slice(0, n))!;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  if (dx === 0 || dy === 0) return null;
  return num / Math.sqrt(dx * dy);
}

/** Abramowitz & Stegun 7.1.26 */
export function normCDF(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

/** 双尾 p 值（正态近似） */
export function pValue(r: number, n: number): number {
  if (n < 4) return 1;
  const t = Math.abs(r) * Math.sqrt((n - 2) / Math.max(1e-9, 1 - r * r));
  return Math.max(0, Math.min(1, 2 * (1 - normCDF(t))));
}

export function strengthOf(r: number): string {
  const a = Math.abs(r);
  if (a < 0.1) return "几乎没有";
  if (a < 0.3) return "弱";
  if (a < 0.5) return "中等";
  if (a < 0.7) return "较强";
  return "强";
}

export function fmtPct(n: number | null, digits = 0): string {
  if (n === null || !isFinite(n)) return "—";
  return `${(n * 100).toFixed(digits)}%`;
}

export function pLabel(p: number): string {
  if (p < 0.01) return "p < 0.01";
  if (p < 0.05) return "p < 0.05";
  return `p = ${p.toFixed(2)}`;
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

/** 线性回归的最小二乘斜率，用于趋势线的方向。 */
export function slope(xs: number[], ys: number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return null;
  const mx = mean(xs.slice(0, n))!;
  const my = mean(ys.slice(0, n))!;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    num += a * (ys[i] - my);
    den += a * a;
  }
  if (!den) return null;
  return num / den;
}
