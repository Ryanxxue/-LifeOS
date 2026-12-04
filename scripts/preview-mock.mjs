#!/usr/bin/env node
/**
 * 本地演示服务器：用内存假数据模拟 Supabase 的 Auth + REST 子集，
 * 让整个界面在没有 Supabase 项目时也能跑起来。
 *
 *   node scripts/preview-mock.mjs
 *
 * 它会：
 *   1. 在 54321 端口启动一个假的 Supabase（任意 6 位验证码都能登录）
 *   2. 用演示环境变量启动 next dev（端口 3000）
 *
 * 只用于界面预览，不参与生产构建，也不会写任何真实数据。
 */
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 54321;
const USER = {
  id: "11111111-2222-4333-8444-555555555555",
  aud: "authenticated",
  role: "authenticated",
  email: "demo@lifeos.local",
  email_confirmed_at: new Date().toISOString(),
  created_at: "2026-01-01T00:00:00Z",
  updated_at: new Date().toISOString(),
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {},
  identities: [],
};

const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d;
};
const iso = (d) => d.toISOString();
const rnd = (min, max) => Math.round(min + Math.random() * (max - min));

let seq = 1000;
const nextId = () => ++seq;

const tables = {
  habits: [
    { name: "早起", icon: "sun", color: "#FF9F0A", target: "每天", sort_order: 1 },
    { name: "跑步", icon: "run", color: "#30D158", target: "每周 3 次", sort_order: 2 },
    { name: "读书", icon: "book", color: "#0A84FF", target: "每天 30 分钟", sort_order: 3 },
    { name: "冥想", icon: "drop", color: "#5E5CE6", target: "每天", sort_order: 4 },
  ].map((h) => ({
    ...h,
    id: nextId(),
    owner_id: USER.id,
    archived: false,
    created_at: iso(addDays(-90)),
    archived_at: null,
  })),
  checkins: [],
  health_daily: [],
  activities: [],
  books: [
    { title: "深度工作", author: "卡尔·纽波特", status: "reading", progress: 62, total_pages: 296, cover_a: "#1E3A8A", cover_b: "#3B82F6", source: "manual", external_id: null },
    { title: "被讨厌的勇气", author: "岸见一郎", status: "reading", progress: 34, total_pages: 240, cover_a: "#7C2D12", cover_b: "#EA580C", source: "manual", external_id: null },
    { title: "人类简史", author: "尤瓦尔·赫拉利", status: "done", progress: 100, total_pages: 440, cover_a: "#134E4A", cover_b: "#14B8A6", source: "weread", external_id: "hrsj" },
    { title: "置身事内", author: "兰小欢", status: "reading", progress: 12, total_pages: 336, cover_a: "#4C1D95", cover_b: "#8B5CF6", source: "manual", external_id: null },
    { title: "纳瓦尔宝典", author: "埃里克·乔根森", status: "done", progress: 100, total_pages: 256, cover_a: "#831843", cover_b: "#EC4899", source: "manual", external_id: null },
    { title: "也许你该找个人聊聊", author: "洛莉·戈特利布", status: "reading", progress: 78, total_pages: 448, cover_a: "#0C4A6E", cover_b: "#0284C7", source: "manual", external_id: null },
  ].map((b) => ({
    ...b,
    id: nextId(),
    owner_id: USER.id,
    created_at: iso(addDays(-40)),
    deleted_at: null,
  })),
  notes: [],
  study_plans: [
    { title: "每周读 3 次专业书", target_per_week: 3, total_weeks: 12, sort_order: 1 },
    { title: "周末写一篇复盘", target_per_week: 1, total_weeks: 8, sort_order: 2 },
  ].map((p) => ({
    ...p,
    id: nextId(),
    owner_id: USER.id,
    archived: false,
    created_at: iso(addDays(-30)),
    deleted_at: null,
  })),
  study_logs: [],
  integration_secrets: [],
  app_kv: [
    {
      k: "coros_last_run",
      v: {
        at: iso(addDays(-1)),
        ok: true,
        tools: ["queryDailyHealthData", "querySleepOverview", "querySleepHrv", "querySportRecords"],
        log: ["queryDailyHealthData: 解析出 7 条", "querySleepOverview: 解析出 7 条", "写入 7 天身体数据 / 3 条运动"],
        warnings: [],
        parsed: { healthDays: 7, activities: 3, days: [] },
        samples: [
          {
            tool: "queryDailyHealthData",
            kind: "text",
            args: { startDate: "20261201", endDate: "20261203" },
            preview: "---20261202---\nSteps: 8,123\nStress: Avg 32\nSleep: Total: 7h 12m | Deep: 1h 20m",
          },
        ],
      },
    },
  ],
};

const habitIds = tables.habits.map((h) => h.id);
for (let i = -35; i <= 0; i++) {
  const day = dayKey(addDays(i));
  const rate = i === 0 ? 0.5 : Math.random();
  for (const hid of habitIds) {
    if (Math.random() < rate) {
      tables.checkins.push({
        id: nextId(),
        owner_id: USER.id,
        habit_id: hid,
        day,
        note: null,
        created_at: iso(addDays(i)),
      });
    }
  }
  if (i <= -1) {
    tables.health_daily.push({
      id: nextId(),
      owner_id: USER.id,
      day,
      sleep_total: Math.round((6.4 + Math.random() * 1.8) * 10) / 10,
      sleep_deep: Math.round((0.9 + Math.random() * 0.7) * 10) / 10,
      sleep_rem: Math.round((1.1 + Math.random() * 0.7) * 10) / 10,
      sleep_light: 3.8,
      hrv: rnd(44, 72),
      resting_hr: rnd(47, 58),
      stress: rnd(18, 52),
      training_load: rnd(140, 420),
      steps: rnd(4200, 15600),
      source: "coros",
      updated_at: iso(addDays(i)),
    });
  }
}

const sports = [
  ["晨跑", "run", 3.2, 22],
  ["轻松跑", "run", 5.4, 34],
  ["力量训练", "strength", 0, 45],
  ["周末徒步", "hike", 9.8, 96],
  ["夜跑", "run", 4.1, 27],
];
sports.forEach(([name, type, km, min], idx) => {
  const day = dayKey(addDays(-2 - idx * 3));
  tables.activities.push({
    id: nextId(),
    owner_id: USER.id,
    external_id: `demo-act-${idx}`,
    day,
    type,
    name,
    duration_sec: min * 60,
    distance_m: km ? Math.round(km * 1000) : null,
    avg_hr: rnd(128, 160),
    calories: rnd(220, 620),
    created_at: iso(addDays(-2 - idx * 3)),
  });
});

const noteTexts = [
  ["第一章 深度工作是有价值的", "高质量工作产出 = 时间 × 专注度。"],
  ["第一章 深度工作是有价值的", "注意力残留会显著降低下一项任务的表现。"],
  ["第二章 深度工作是少见的", "我们天生倾向于做更容易的事。"],
];
for (let i = 0; i < noteTexts.length; i++) {
  tables.notes.push({
    id: nextId(),
    owner_id: USER.id,
    book_id: tables.books[0].id,
    chapter: noteTexts[i][0],
    content: noteTexts[i][1],
    page: 20 + i * 12,
    external_id: null,
    created_at: iso(addDays(-5 - i)),
    deleted_at: null,
  });
}
tables.notes.push({
  id: nextId(),
  owner_id: USER.id,
  book_id: tables.books[1].id,
  chapter: "第一夜",
  content: "决定我们自身的不是过去的经历，而是我们自己赋予经历的意义。",
  page: 12,
  external_id: null,
  created_at: iso(addDays(-8)),
  deleted_at: null,
});

for (let i = -20; i <= 0; i += 2) {
  tables.study_logs.push({
    id: nextId(),
    owner_id: USER.id,
    plan_id: tables.study_plans[0].id,
    day: dayKey(addDays(i)),
    note: null,
    created_at: iso(addDays(i)),
  });
}

/* ---------------- HTTP ---------------- */

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "authorization, apikey, content-type, accept, prefer, x-client-info, range, x-supabase-api-version, accept-profile, content-profile",
  );
  res.setHeader("Access-Control-Expose-Headers", "content-range");
}

function send(res, status, body, extra = {}) {
  cors(res);
  res.writeHead(status, { "Content-Type": "application/json", ...extra });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function applyFilters(rows, url) {
  let out = rows.slice();
  for (const [k, v] of url.searchParams.entries()) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns", "apikey"].includes(k)) continue;
    let op = "eq";
    let val = v;
    const dot = v.indexOf(".");
    if (dot > 0 && ["eq", "neq", "is", "in", "gt", "gte", "lt", "lte"].includes(v.slice(0, dot))) {
      op = v.slice(0, dot);
      val = v.slice(dot + 1);
    }
    out = out.filter((r) => {
      const rv = r[k];
      if (op === "eq") return String(rv) === String(val);
      if (op === "neq") return String(rv) !== String(val);
      if (op === "is") return val === "null" ? rv === null : String(rv) === val;
      if (op === "gt") return Number(rv) > Number(val);
      if (op === "gte") return Number(rv) >= Number(val);
      if (op === "lt") return Number(rv) < Number(val);
      if (op === "lte") return Number(rv) <= Number(val);
      if (op === "in") return val.replace(/[()]/g, "").split(",").map((x) => x.replace(/^"|"$/g, "")).includes(String(rv));
      return true;
    });
  }
  const limit = Number(url.searchParams.get("limit"));
  const offset = Number(url.searchParams.get("offset")) || 0;
  if (limit) out = out.slice(offset, offset + limit);
  return out;
}

function matchesOnConflict(row, incoming, onConflict) {
  if (!onConflict) return false;
  return onConflict.split(",").every((col) => String(row[col]) === String(incoming[col]));
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, undefined);
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const p = url.pathname;

  if (p.startsWith("/auth/v1/")) {
    if (p === "/auth/v1/otp" || p === "/auth/v1/recover") {
      await readBody(req);
      return send(res, 200, {});
    }
    if (p === "/auth/v1/verify") {
      await readBody(req);
      return send(res, 200, {
        access_token: "demo-access-token",
        token_type: "bearer",
        expires_in: 31536000,
        expires_at: Math.floor(Date.now() / 1000) + 31536000,
        refresh_token: "demo-refresh-token",
        user: USER,
      });
    }
    if (p === "/auth/v1/token") {
      await readBody(req);
      return send(res, 200, {
        access_token: "demo-access-token",
        token_type: "bearer",
        expires_in: 31536000,
        expires_at: Math.floor(Date.now() / 1000) + 31536000,
        refresh_token: "demo-refresh-token",
        user: USER,
      });
    }
    if (p === "/auth/v1/user") {
      const auth = req.headers.authorization || "";
      if (!auth.includes("demo-access-token")) return send(res, 401, { message: "no session" });
      return send(res, 200, USER);
    }
    if (p === "/auth/v1/logout") return send(res, 204, undefined);
    return send(res, 200, {});
  }

  if (p.startsWith("/rest/v1/")) {
    const table = p.slice("/rest/v1/".length);
    if (!tables[table]) return send(res, 404, { message: `table ${table} not found` });
    const rows = tables[table];
    const single = (req.headers.accept || "").includes("vnd.pgrst.object");

    if (req.method === "GET") {
      const out = applyFilters(rows, url);
      return send(
        res,
        200,
        single ? (out[0] || null) : out,
        { "Content-Range": `0-${Math.max(0, out.length - 1)}/${out.length}` },
      );
    }

    if (req.method === "POST") {
      const body = await readBody(req);
      const items = Array.isArray(body) ? body : [body];
      const prefer = String(req.headers.prefer || "");
      const onConflict = url.searchParams.get("on_conflict") || "";
      const merged = [];
      for (const item of items) {
        const idx = onConflict
          ? rows.findIndex((r) => matchesOnConflict(r, item, onConflict))
          : -1;
        if (idx >= 0) {
          if (prefer.includes("resolution=ignore-duplicates")) {
            merged.push(rows[idx]);
            continue;
          }
          const updated = { ...rows[idx], ...item };
          rows[idx] = updated;
          merged.push(updated);
        } else {
          const base = {
            id: nextId(),
            owner_id: USER.id,
            created_at: new Date().toISOString(),
          };
          const row = { ...base, ...item };
          if (!row.owner_id) row.owner_id = USER.id;
          rows.push(row);
          merged.push(row);
        }
      }
      return send(res, 201, single ? merged[0] || null : merged);
    }

    if (req.method === "PATCH") {
      const body = await readBody(req);
      const out = applyFilters(rows, url);
      const updated = out.map((r) => {
        const idx = rows.indexOf(r);
        rows[idx] = { ...r, ...body };
        return rows[idx];
      });
      return send(res, 200, single ? updated[0] || null : updated);
    }

    if (req.method === "DELETE") {
      const doomed = new Set(applyFilters(rows, url));
      tables[table] = rows.filter((r) => !doomed.has(r));
      return send(res, 204, undefined);
    }
  }

  send(res, 404, { message: "not found" });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[mock-supabase] http://127.0.0.1:${PORT}  (任意 6 位验证码可登录)`);
  console.log("[mock-supabase] 演示账号 demo@lifeos.local");

  const child = spawn(
    process.execPath,
    [path.join(ROOT, "node_modules", "next", "dist", "bin", "next"), "dev"],
    {
      cwd: ROOT,
      stdio: "inherit",
      env: {
        ...process.env,
        NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${PORT}`,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "demo-anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "demo-service-role-key",
        NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      },
    },
  );

  const shutdown = () => {
    child.kill();
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  child.on("exit", () => server.close(() => process.exit(0)));
});
