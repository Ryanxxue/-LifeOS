const COVER_PAIRS: [string, string][] = [
  ["#1E3A8A", "#3B82F6"],
  ["#7C2D12", "#EA580C"],
  ["#134E4A", "#14B8A6"],
  ["#4C1D95", "#8B5CF6"],
  ["#831843", "#EC4899"],
  ["#1F2937", "#6B7280"],
  ["#78350F", "#D97706"],
  ["#0C4A6E", "#0284C7"],
  ["#3F1D38", "#A855F7"],
  ["#14532D", "#22C55E"],
];

export function coverOf(book: {
  title?: string | null;
  cover_a?: string | null;
  cover_b?: string | null;
}): [string, string] {
  if (book.cover_a && book.cover_b) return [book.cover_a, book.cover_b];
  const title = String(book.title || "");
  let h = 0;
  for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) % 99991;
  return COVER_PAIRS[h % COVER_PAIRS.length];
}

export function tint(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return `rgba(10,132,255,${alpha})`;
  const int = parseInt(m[1], 16);
  return `rgba(${(int >> 16) & 255},${(int >> 8) & 255},${int & 255},${alpha})`;
}

export function randomCover(): [string, string] {
  return COVER_PAIRS[Math.floor(Math.random() * COVER_PAIRS.length)];
}
