export interface ParsedHighlight {
  chapter: string | null;
  text: string;
}

export interface ParsedImport {
  title: string;
  author: string;
  notes: ParsedHighlight[];
}

export interface ShelfRow {
  title: string;
  author: string | null;
  external_id: string | null;
  status: "reading" | "done";
  progress: number;
  source: "weread";
}

const NOISE = [
  /^来自\s*微信读书/,
  /^微信读书/,
  /^——\s*摘自/,
  /^--\s*摘自/,
  /^摘自《/,
  /^第\s*\d+\s*页/,
  /^\d+\s*\/\s*\d+$/,
  /^位置\s*\d+/,
  /^本章完$/,
  /^完$/,
  /^\.{3,}$/,
  /^-{3,}$/,
];

function clean(s: string): string {
  return String(s).replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").trim();
}

function isNoise(line: string): boolean {
  return NOISE.some((re) => re.test(line));
}

function looksLikeHeading(line: string): boolean {
  if (!line) return false;
  if (/^第[一二三四五六七八九十百千0-9]+\s*[章节篇回]/.test(line)) return true;
  if (/^#{1,3}\s+/.test(line)) return true;
  if (/^[【\[]/.test(line) && line.length < 24 && /[】\]]$/.test(line)) return true;
  if (line.length <= 14 && !/[。！？；，、,.!?;:]$/.test(line) && !/[。！？]/.test(line)) {
    return true;
  }
  return false;
}

function splitTitle(line: string): { title: string; author: string } {
  let m = line.match(/^《(.+?)》\s*(.*)$/);
  if (m) {
    return { title: m[1].trim(), author: (m[2] || "").replace(/^[-—·\s]+/, "").trim() };
  }
  m = line.match(/^(.+?)\s*[-—–|·]{1,2}\s*(.+)$/);
  if (m && m[1].length <= 40) return { title: m[1].trim(), author: m[2].trim() };
  return { title: line.trim(), author: "" };
}

/** 把微信读书复制出来的划线文本拆成 书名 / 作者 / 章节 / 划线。 */
export function parseHighlights(raw: string): ParsedImport {
  const source = String(raw || "");
  const out: ParsedImport = { title: "", author: "", notes: [] };

  // 书名优先从「——摘自《书名》」取，即使这一行稍后会被当噪声过滤掉。
  const quoted = /摘自《(.+?)》/.exec(source);
  if (quoted) out.title = quoted[1].trim();

  const lines = source
    .split(/\r?\n/)
    .map(clean)
    .filter((l) => l && !isNoise(l));

  if (!lines.length) return out;

  let start = 0;

  // 末尾的「——摘自《书名》」优先
  for (let k = lines.length - 1; k >= 0; k--) {
    const m = lines[k].match(/摘自《(.+?)》/);
    if (m) {
      out.title = out.title || m[1].trim();
      lines.splice(k, 1);
      break;
    }
  }

  if (lines.length > 1) {
    const first = lines[0];
    const isBookMark = /^《.+?》/.test(first);
    const isDashTitle =
      /^(.{1,40}?)\s*[-—–]{1,2}\s*\S/.test(first) && !/[。！？]$/.test(first);
    if (isBookMark || isDashTitle) {
      const t = splitTitle(first);
      if (!out.title) out.title = t.title;
      if (!out.author) out.author = t.author;
      start = 1;
    }
  }

  let chapter: string | null = null;
  for (; start < lines.length; start++) {
    const line = lines[start];
    if (looksLikeHeading(line) && line.length <= 40) {
      chapter = line.replace(/^#{1,3}\s+/, "").trim() || null;
      continue;
    }
    if (line.length > 240) {
      line
        .split(/(?<=[。！？])/)
        .map(clean)
        .filter(Boolean)
        .forEach((t) => out.notes.push({ chapter, text: t }));
    } else {
      out.notes.push({ chapter, text: line });
    }
  }

  if (!out.title && out.notes.length) out.title = "未命名书籍";
  return out;
}

/* ---------------- 微信读书 Agent Gateway（官方 API） ---------------- */

export const WEREAD_GATEWAY = "https://i.weread.qq.com/api/agent/gateway";

function findBookArrays(node: unknown, out: unknown[][], depth: number): void {
  if (!node || depth > 6) return;
  if (Array.isArray(node)) {
    const looksBooks =
      node.length > 0 &&
      node.every(
        (x) =>
          x &&
          typeof x === "object" &&
          ("title" in x || "bookName" in x || "name" in x || "bookInfo" in x),
      );
    if (looksBooks) out.push(node);
    else node.forEach((x) => findBookArrays(x, out, depth + 1));
    return;
  }
  if (typeof node === "object") {
    Object.keys(node as Record<string, unknown>).forEach((k) =>
      findBookArrays((node as Record<string, unknown>)[k], out, depth + 1),
    );
  }
}

/** 网关可能返回纯 JSON、包一层的 {data}、或夹着 JSON 的文本报告。 */
export function parseShelf(raw: string): ShelfRow[] {
  const s = String(raw || "").trim();
  if (!s) return [];
  let data: unknown = null;
  try {
    data = JSON.parse(s);
  } catch {
    const a = s.indexOf("{");
    const b = s.lastIndexOf("}");
    const c = s.indexOf("[");
    const d = s.lastIndexOf("]");
    const start = a >= 0 && (c < 0 || a < c) ? a : c;
    const end = a >= 0 && (c < 0 || a < c) ? b : d;
    if (start >= 0 && end > start) {
      try {
        data = JSON.parse(s.slice(start, end + 1));
      } catch {}
    }
  }

  const arrays: unknown[][] = [];
  findBookArrays(data, arrays, 0);
  const rows: ShelfRow[] = [];
  const seen = new Set<string>();

  for (const arr of arrays) {
    for (const rawBook of arr) {
      const b = rawBook as Record<string, unknown>;
      const info = (b.bookInfo || b.book || b) as Record<string, unknown>;
      const title = String(info.title || b.title || b.bookName || info.bookName || b.name || "").trim();
      if (!title) continue;
      const author = String(info.author || b.author || info.creator || "").trim() || null;
      const external_id = String(info.bookId || b.bookId || info.id || b.id || "").trim() || null;
      const progress =
        Number(b.progress || info.progress || b.readProgress || 0) || 0;
      const key = external_id || title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({
        title,
        author,
        external_id,
        status: progress >= 100 ? "done" : "reading",
        progress: Math.max(0, Math.min(100, Math.round(progress))),
        source: "weread",
      });
    }
  }
  return rows;
}

/** 只允许 https 网关，服务端调用。 */
export async function fetchWereadShelf(apiKey: string): Promise<ShelfRow[]> {
  const key = String(apiKey || "").trim();
  if (!key) throw new Error("还没有配置微信读书 API Key");
  const res = await fetch(WEREAD_GATEWAY, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + key,
    },
    body: JSON.stringify({ api_name: "/shelf/sync", skill_version: "1.0.5" }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`网关返回 HTTP ${res.status}：${text.slice(0, 120)}`);
  const list = parseShelf(text);
  if (!list.length) throw new Error("没有从响应里解析到书籍");
  return list;
}
