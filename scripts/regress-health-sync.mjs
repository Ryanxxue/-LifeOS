/**
 * 核心健康写入 + 同步链路回归：对真实 Supabase / 线上 API 跑一遍。
 *
 * - 临时建两个账号（跑完删除，级联清空数据），用邮箱 + 密码登录
 * - 字段级合并 RPC：manual > garmin > coros > api，按字段覆盖/补空
 * - 并发 merge_health_rows：同一天多来源并发写入不丢字段
 * - 外部健康 API：Bearer 令牌、来源白名单（不能冒充 manual/garmin/coros）、GET 回读
 * - sync_state：service_role 写，用户只读自己的行，客户端不能写；同步锁唯一约束
 * - RLS 隔离
 *
 * 用法：node scripts/regress-health-sync.mjs [baseUrl]
 * 默认 baseUrl 取 NEXT_PUBLIC_APP_URL 或 https://lifeos-sandy-eight.vercel.app
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const root = path.resolve(import.meta.dirname, "..");

function loadEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

const env = { ...loadEnv(path.join(root, ".env.local")), ...process.env };
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
for (const [k, v] of Object.entries({
  NEXT_PUBLIC_SUPABASE_URL: URL_,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE,
})) {
  if (!v) throw new Error(`缺少 ${k}（.env.local）`);
}
const BASE =
  process.argv[2] ||
  env.REGRESS_BASE_URL ||
  env.NEXT_PUBLIC_APP_URL ||
  "https://lifeos-sandy-eight.vercel.app";

const results = [];
async function step(name, fn) {
  const t0 = Date.now();
  try {
    const extra = await fn();
    results.push({ name, ok: true });
    console.log(`  ok   ${name}${extra ? "  (" + extra + ")" : ""}`);
  } catch (e) {
    results.push({ name, ok: false, err: e?.message ?? String(e) });
    console.log(`  FAIL ${name}  -> ${e?.message ?? e}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const admin = createClient(URL_, SERVICE, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const anon = () =>
  createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });

const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = "Regress!" + Math.random().toString(36).slice(2, 14);
const users = [];

async function makeUser(tag) {
  const email = `lifeos-regress-${tag}-${suffix}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  const client = anon();
  const { error: e2 } = await client.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  const { data: who } = await client.auth.getUser();
  assert(who?.user?.id === data.user.id, "登录后的 uid 与创建的不一致");
  users.push({ id: data.user.id, email });
  return { id: data.user.id, email, client };
}

const merge = async (ownerId, rows) => {
  const { data, error } = await admin.rpc("merge_health_rows", {
    p_owner_id: ownerId,
    p_rows: rows,
  });
  if (error) throw error;
  return data ?? [];
};

const healthOf = async (ownerId, day) => {
  const { data, error } = await admin
    .from("health_daily")
    .select("*")
    .eq("owner_id", ownerId)
    .eq("day", day)
    .single();
  if (error) throw error;
  return data;
};

const DAY = (n) => {
  const d = new Date(Date.UTC(2026, 5, 1));
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

console.log(`\nSupabase: ${URL_}`);
console.log(`Base URL: ${BASE}`);
console.log(`临时账号后缀: ${suffix}\n`);

let A, B;
try {
  console.log("== 账号（邮箱 + 密码登录）==");
  await step("创建并用邮箱密码登录用户 A", async () => {
    A = await makeUser("a");
    return A.id.slice(0, 8);
  });
  await step("创建并用邮箱密码登录用户 B", async () => {
    B = await makeUser("b");
    return B.id.slice(0, 8);
  });
  await step("修改密码后可用新密码重新登录", async () => {
    const nextPw = "Reset!" + Math.random().toString(36).slice(2, 14);
    const { error } = await B.client.auth.updateUser({ password: nextPw });
    if (error) throw error;
    const relog = anon();
    const { error: e2 } = await relog.auth.signInWithPassword({
      email: B.email,
      password: nextPw,
    });
    if (e2) throw e2;
  });
  if (!A) throw new Error("用户 A 创建失败，后续无法继续");

  console.log("\n== 字段级来源优先级（merge_health_rows）==");
  const d1 = DAY(1);
  await step("garmin 写入 → source/field_sources 落库", async () => {
    await merge(A.id, [
      { day: d1, source: "garmin", values: { hrv: 55, steps: 1000, resting_hr: 50 } },
    ]);
    const h = await healthOf(A.id, d1);
    assert(h.hrv === 55 && h.steps === 1000 && h.resting_hr === 50, "garmin 值不对");
    assert(h.source === "garmin", `行 source=${h.source}`);
    assert(h.field_sources?.hrv === "garmin" && h.field_sources?.steps === "garmin", "字段来源不对");
  });
  await step("coros 低优先级：只补空字段，不覆盖 garmin", async () => {
    await merge(A.id, [
      { day: d1, source: "coros", values: { hrv: 70, steps: 2000, training_load: 60 } },
    ]);
    const h = await healthOf(A.id, d1);
    assert(h.hrv === 55 && h.steps === 1000, "coros 覆盖了 garmin 字段");
    assert(h.training_load === 60, "coros 没有补上空字段");
    assert(h.field_sources?.training_load === "coros", "training_load 来源不对");
    assert(h.source === "garmin+coros", `行 source=${h.source}`);
  });
  await step("api 低优先级：只能补空字段", async () => {
    await merge(A.id, [
      { day: d1, source: "api", values: { hrv: 40, steps: 3000, stress: 25 } },
    ]);
    const h = await healthOf(A.id, d1);
    assert(h.hrv === 55 && h.steps === 1000, "api 覆盖了高优先级字段");
    assert(h.stress === 25 && h.field_sources?.stress === "api", "api 没补上 stress");
  });
  await step("manual 最高优先级：按字段覆盖，其余保留", async () => {
    await merge(A.id, [{ day: d1, source: "manual", values: { hrv: 65, steps: 3500 } }]);
    const h = await healthOf(A.id, d1);
    assert(h.hrv === 65 && h.steps === 3500, "manual 未覆盖");
    assert(h.field_sources?.hrv === "manual" && h.field_sources?.steps === "manual", "来源未更新");
    assert(h.field_sources?.training_load === "coros" && h.field_sources?.stress === "api", "其他字段丢失");
    assert(h.source === "manual+garmin+coros+api", `行 source=${h.source}`);
  });
  await step("同日多行按输入顺序逐行合并", async () => {
    const d = DAY(2);
    await merge(A.id, [
      { day: d, source: "garmin", values: { hrv: 60 } },
      { day: d, source: "coros", values: { hrv: 70, steps: 9000 } },
      { day: d, source: "manual", values: { hrv: 66 } },
      { day: d, source: "garmin", values: { hrv: 80 } },
    ]);
    const h = await healthOf(A.id, d);
    assert(h.hrv === 66 && h.field_sources?.hrv === "manual", `hrv=${h.hrv} src=${h.field_sources?.hrv}`);
    assert(h.steps === 9000, "steps 丢失");
  });
  await step("并发写入同一天：行锁保证字段不互相覆盖", async () => {
    const d = DAY(3);
    const jobs = [];
    for (let i = 0; i < 6; i++) {
      jobs.push(merge(A.id, [{ day: d, source: "garmin", values: { hrv: 55, resting_hr: 50 } }]));
      jobs.push(merge(A.id, [{ day: d, source: "coros", values: { steps: 9000, training_load: 60 } }]));
      jobs.push(merge(A.id, [{ day: d, source: "api", values: { stress: 30, sleep_total: 7.5 } }]));
    }
    await Promise.all(jobs);
    const h = await healthOf(A.id, d);
    assert(h.hrv === 55 && h.resting_hr === 50, "garmin 字段丢失");
    assert(h.steps === 9000 && h.training_load === 60, "coros 字段丢失");
    assert(h.stress === 30 && Number(h.sleep_total) === 7.5, "api 字段丢失");
    assert(h.field_sources?.hrv === "garmin" && h.field_sources?.steps === "coros" && h.field_sources?.stress === "api", "字段来源不对");
  });

  console.log("\n== 外部健康 API 同步链路 ==");
  const tokenId = crypto.randomBytes(6).toString("hex");
  const token = `lhk_${tokenId}_${crypto.randomBytes(24).toString("base64url")}`;
  const tokenHash = crypto.createHash("sha256").update(token, "utf8").digest("hex");
  const d4 = DAY(4);
  await step("准备临时 health_api 令牌", async () => {
    const { error } = await admin.from("integration_secrets").upsert(
      {
        owner_id: A.id,
        provider: "health_api",
        data: {
          id: tokenId,
          hash: tokenHash,
          hint: token.slice(-4),
          created_at: new Date().toISOString(),
          last_used_at: null,
          version: 1,
        },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "owner_id,provider" },
    );
    if (error) throw error;
  });
  await step("POST /api/health/sync 自报 manual 被降级为 api", async () => {
    const res = await fetch(`${BASE}/api/health/sync`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "manual",
        days: [{ day: d4, hrv: 45, steps: 8000 }],
      }),
    });
    const j = await res.json();
    assert(res.status === 200 && j.ok, `HTTP ${res.status}: ${JSON.stringify(j)}`);
    assert(j.written === 1, `written=${j.written}`);
    const h = await healthOf(A.id, d4);
    assert(h.hrv === 45 && h.steps === 8000, "值未写入");
    assert(h.source === "api", `source 应降级为 api，实际 ${h.source}`);
    assert(h.field_sources?.hrv === "api", "字段来源不是 api");
  });
  await step("外部 API 低优先级不覆盖 manual 字段", async () => {
    await merge(A.id, [{ day: d4, source: "manual", values: { hrv: 50 } }]);
    const res = await fetch(`${BASE}/api/health/sync`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "garmin",
        days: [{ day: d4, hrv: 40, steps: 9000, sleep_total: 7.5 }],
      }),
    });
    const j = await res.json();
    assert(res.status === 200 && j.ok, `HTTP ${res.status}: ${JSON.stringify(j)}`);
    const h = await healthOf(A.id, d4);
    assert(h.hrv === 50 && h.field_sources?.hrv === "manual", "外部 API 覆盖了 manual");
    assert(h.steps === 9000 && h.field_sources?.steps === "api", "同优先级 api 未更新");
    assert(Number(h.sleep_total) === 7.5 && h.field_sources?.sleep_total === "api", "空字段未补");
    assert(h.source === "manual+api", `source=${h.source}`);
  });
  await step("POST /api/health/sync 自定义低优先级来源保留", async () => {
    const d = DAY(5);
    const res = await fetch(`${BASE}/api/health/sync`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "apple-health",
        days: [{ day: d, hrv: 48 }],
      }),
    });
    const j = await res.json();
    assert(res.status === 200 && j.ok, `HTTP ${res.status}: ${JSON.stringify(j)}`);
    const h = await healthOf(A.id, d);
    assert(h.source === "apple-health" && h.field_sources?.hrv === "apple-health", `source=${h.source}`);
  });
  await step("GET /api/health/sync 能读回写入数据", async () => {
    const res = await fetch(
      `${BASE}/api/health/sync?from=${d1}&to=${d4}&limit=100`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const j = await res.json();
    assert(res.status === 200 && j.ok, `HTTP ${res.status}: ${JSON.stringify(j)}`);
    const list = j.data || j.rows || [];
    assert(list.length === 4, `回读天数=${list.length}，期望 4`);
    const row = list.find((r) => String(r.day).slice(0, 10) === d1);
    assert(row, `回读缺少 ${d1}`);
    assert(row.hrv === 65 && row.steps === 3500, "回读值不对");
  });
  await step("无效令牌返回 401", async () => {
    const res = await fetch(`${BASE}/api/health/sync`, {
      method: "POST",
      headers: { Authorization: "Bearer lhk_000000000000_invalidinvalidinvalidinvalid", "Content-Type": "application/json" },
      body: JSON.stringify({ days: [{ day: d4, hrv: 45 }] }),
    });
    assert(res.status === 401, `期望 401，实际 ${res.status}`);
  });
  await step("登录态手动写入接口未登录返回 401", async () => {
    const res = await fetch(`${BASE}/api/health/manual`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ day: d4, patch: { hrv: 66 } }),
    });
    assert(res.status === 401, `期望 401，实际 ${res.status}`);
  });

  console.log("\n== sync_state（同步锁与诊断）==");
  await step("service_role 写 sync_lock；客户端只能读，不能写", async () => {
    const { error } = await admin.from("sync_state").upsert(
      {
        owner_id: A.id,
        k: "sync_lock",
        v: { id: "regress-lock", at: new Date().toISOString() },
      },
      { onConflict: "owner_id,k" },
    );
    if (error) throw error;
    const dup = await admin.from("sync_state").insert({
      owner_id: A.id,
      k: "sync_lock",
      v: { id: "dup" },
    });
    assert(dup.error && dup.error.code === "23505", "sync_lock 唯一约束未生效");
    const read = await A.client.from("sync_state").select("k,v").eq("k", "sync_lock");
    assert(!read.error && read.data?.length === 1, "客户端读不到自己的同步状态");
    const ins = await A.client.from("sync_state").insert({
      owner_id: A.id,
      k: "hack",
      v: { x: 1 },
    });
    assert(ins.error, "客户端居然能写 sync_state");
    const upd = await A.client
      .from("sync_state")
      .update({ v: { hacked: true } })
      .eq("owner_id", A.id)
      .eq("k", "sync_lock")
      .select();
    assert((upd.data ?? []).length === 0, "客户端改到了 sync_lock");
    const del = await A.client
      .from("sync_state")
      .delete()
      .eq("owner_id", A.id)
      .eq("k", "sync_lock")
      .select();
    assert((del.data ?? []).length === 0, "客户端删掉了 sync_lock");
    const still = await admin
      .from("sync_state")
      .select("k,v")
      .eq("owner_id", A.id)
      .eq("k", "sync_lock")
      .single();
    assert(still.data?.v?.id === "regress-lock", "sync_lock 被篡改或删除");
  });
  await step("诊断数据 service_role 写入并经客户端 RLS 隔离", async () => {
    const { error } = await admin.from("sync_state").upsert(
      {
        owner_id: A.id,
        k: "sources_last_run",
        v: {
          at: new Date().toISOString(),
          ok: true,
          partial: false,
          days: 2,
          writeErrors: [],
          sources: { garmin: { ok: true, log: ["ok"] }, coros: { ok: false, error: "timeout" } },
        },
      },
      { onConflict: "owner_id,k" },
    );
    if (error) throw error;
    const own = await A.client.from("sync_state").select("k,v").eq("k", "sources_last_run");
    assert(!own.error && own.data?.length === 1, "A 读不到自己的诊断");
    assert(own.data[0].v?.partial === false, "诊断内容不对");
    const other = await B.client.from("sync_state").select("k,v");
    assert(!other.error && (other.data ?? []).length === 0, "B 读到了 A 的同步状态");
  });
  await step("健康数据字段来源通过 RLS 回显给本人", async () => {
    const { data, error } = await A.client
      .from("health_daily")
      .select("day,hrv,field_sources,source")
      .eq("day", d1)
      .single();
    if (error) throw error;
    assert(data.field_sources?.hrv === "manual", "field_sources 回显不对");
    const other = await B.client.from("health_daily").select("id").limit(1);
    assert((other.data ?? []).length === 0, "B 读到了 A 的健康数据");
  });
} finally {
  console.log("\n== 清理 ==");
  for (const u of users) {
    const { error } = await admin.auth.admin.deleteUser(u.id);
    console.log(`  删除临时账号 ${u.id.slice(0, 8)}… ${error ? "失败: " + error.message : "ok（级联清空数据）"}`);
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n===== 结果：${results.length - failed.length}/${results.length} 通过 =====`);
if (failed.length) {
  for (const f of failed) console.log(`FAIL  ${f.name}\n      ${f.err}`);
  process.exitCode = 1;
}
