/**
 * 数据层回归：对真实 Supabase 跑一遍所有业务表的增删改查 + 回显。
 *
 * - 用 service_role 临时建两个测试账号（跑完删除，级联清空所有测试行）
 * - 两个账号用 anon key + 密码登录，走和浏览器完全相同的 RLS 路径
 * - 每个表验证：插入 → 回显 → 更新 → 回显 → 软删除/归档 → 回显 → 恢复
 * - 额外验证：唯一约束、updated_at 触发器、跨用户隔离、匿名拒绝、>1000 行分页
 *
 * 用法：node scripts/regress-data.mjs
 */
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
const URL = env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
for (const [k, v] of Object.entries({ NEXT_PUBLIC_SUPABASE_URL: URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE })) {
  if (!v) throw new Error(`缺少 ${k}（.env.local）`);
}

const results = [];
let current = "";
async function step(name, fn) {
  current = name;
  const t0 = Date.now();
  try {
    const extra = await fn();
    results.push({ name, ok: true, ms: Date.now() - t0, extra });
    console.log(`  ok   ${name}${extra ? "  (" + extra + ")" : ""}`);
  } catch (e) {
    results.push({ name, ok: false, ms: Date.now() - t0, err: e?.message ?? String(e) });
    console.log(`  FAIL ${name}  -> ${e?.message ?? e}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
function expectError(res, code, what) {
  assert(res.error, `${what}：本应报错但成功了`);
  if (code) assert(String(res.error.code) === code || String(res.error.message).includes(code), `${what}：期望 ${code}，实际 ${res.error.code} ${res.error.message}`);
}

const admin = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = "Regress!" + Math.random().toString(36).slice(2, 14);
const users = [];

async function makeUser(tag) {
  const email = `lifeos-regress-${tag}-${suffix}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const client = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: e2 } = await client.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  const { data: who } = await client.auth.getUser();
  assert(who?.user?.id === data.user.id, "登录后的 uid 与创建的不一致");
  users.push(data.user.id);
  return { id: data.user.id, email, client };
}

const DAY = (n) => {
  const d = new Date(Date.UTC(2026, 0, 1));
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

console.log(`\nSupabase: ${URL}`);
console.log(`临时账号后缀: ${suffix}\n`);

let A, B;
try {
  /* ---------------------------------------------------------------- */
  console.log("== 账号 ==");
  await step("创建并登录用户 A", async () => { A = await makeUser("a"); return A.id.slice(0, 8); });
  await step("创建并登录用户 B（隔离测试用）", async () => { B = await makeUser("b"); return B.id.slice(0, 8); });
  if (!A) throw new Error("用户 A 创建失败，后续无法继续");

  const db = A.client;

  /* ---------------------------------------------------------------- */
  console.log("\n== habits 打卡项 ==");
  let habitId;
  await step("新增 habit → 回显字段一致", async () => {
    const { data, error } = await db.from("habits").insert({
      owner_id: A.id, name: "回归-晨跑", icon: "run", color: "#FF3B30", target: "每天", sort_order: 1,
    }).select().single();
    if (error) throw error;
    habitId = data.id;
    assert(data.name === "回归-晨跑" && data.icon === "run" && data.color === "#FF3B30", "回显字段不一致");
    assert(data.archived === false && data.archived_at === null, "默认 archived 不对");
    // 重新查一次，确认真的落库
    const { data: again, error: e2 } = await db.from("habits").select("*").eq("id", habitId).single();
    if (e2) throw e2;
    assert(again.name === "回归-晨跑", "重新查询回显失败");
    return `id=${habitId}`;
  });
  await step("更新 habit → 回显新值", async () => {
    const { error } = await db.from("habits").update({ name: "回归-晨跑2", target: "每周3次" }).eq("id", habitId);
    if (error) throw error;
    const { data } = await db.from("habits").select("name,target").eq("id", habitId).single();
    assert(data.name === "回归-晨跑2" && data.target === "每周3次", "更新未回显");
  });
  await step("归档 habit（软删除）→ 回显 archived=true", async () => {
    const { error } = await db.from("habits").update({ archived: true, archived_at: new Date().toISOString() }).eq("id", habitId);
    if (error) throw error;
    const { data } = await db.from("habits").select("archived,archived_at").eq("id", habitId).single();
    assert(data.archived === true && data.archived_at, "归档状态未落库");
  });
  await step("恢复 habit → 回显 archived=false", async () => {
    const { error } = await db.from("habits").update({ archived: false, archived_at: null }).eq("id", habitId);
    if (error) throw error;
    const { data } = await db.from("habits").select("archived,archived_at").eq("id", habitId).single();
    assert(data.archived === false && data.archived_at === null, "恢复未回显");
  });

  /* ---------------------------------------------------------------- */
  console.log("\n== checkins 打卡记录 ==");
  let checkinId;
  await step("打卡 upsert → 回显", async () => {
    const { data, error } = await db.from("checkins")
      .upsert({ habit_id: habitId, day: DAY(0), owner_id: A.id }, { onConflict: "owner_id,habit_id,day" })
      .select().single();
    if (error) throw error;
    checkinId = data.id;
    assert(data.habit_id === habitId && String(data.day).slice(0, 10) === DAY(0), "打卡回显不对");
    return `id=${checkinId}`;
  });
  await step("重复打卡不产生新行（唯一约束幂等）", async () => {
    const { data, error } = await db.from("checkins")
      .upsert({ habit_id: habitId, day: DAY(0), owner_id: A.id }, { onConflict: "owner_id,habit_id,day" })
      .select().single();
    if (error) throw error;
    assert(data.id === checkinId, "重复 upsert 生成了新行");
  });
  await step("取消打卡（删除）→ 回显为空", async () => {
    const { error } = await db.from("checkins").delete().eq("habit_id", habitId).eq("day", DAY(0));
    if (error) throw error;
    const { data } = await db.from("checkins").select("id").eq("habit_id", habitId).eq("day", DAY(0));
    assert((data ?? []).length === 0, "删除后仍能查到");
  });

  /* ---------------------------------------------------------------- */
  console.log("\n== health_daily 身体数据 ==");
  await step("upsert 身体数据 → 回显数值", async () => {
    const { error } = await db.from("health_daily").upsert({
      owner_id: A.id, day: DAY(1), sleep_total: 7.4, sleep_deep: 1.8, hrv: 52, resting_hr: 48, stress: 21, steps: 12034, source: "coros",
    }, { onConflict: "owner_id,day" });
    if (error) throw error;
    const { data } = await db.from("health_daily").select("*").eq("day", DAY(1)).single();
    assert(Number(data.sleep_total) === 7.4 && data.hrv === 52 && data.steps === 12034, "数值回显不对");
    assert(data.source === "coros", "source 回显不对");
  });
  await step("更新身体数据 → 同一天不新增行且 updated_at 前进", async () => {
    const { data: before } = await db.from("health_daily").select("id,updated_at").eq("day", DAY(1)).single();
    await new Promise((r) => setTimeout(r, 1100));
    const { error } = await db.from("health_daily").upsert({
      owner_id: A.id, day: DAY(1), steps: 15000,
    }, { onConflict: "owner_id,day" });
    if (error) throw error;
    const { data: after } = await db.from("health_daily").select("id,steps,updated_at").eq("day", DAY(1)).single();
    assert(after.id === before.id, "upsert 生成了新行");
    assert(after.steps === 15000, "更新未回显");
    assert(new Date(after.updated_at) > new Date(before.updated_at), "updated_at 触发器未生效");
  });

  /* ---------------------------------------------------------------- */
  console.log("\n== activities 运动记录 ==");
  await step("upsert 运动记录 → 回显", async () => {
    const { error } = await db.from("activities").upsert({
      owner_id: A.id, external_id: "regress-run-1", day: DAY(2), type: "run", name: "回归跑", duration_sec: 1800, distance_m: 5200, avg_hr: 148, calories: 320,
    }, { onConflict: "owner_id,external_id" });
    if (error) throw error;
    const { data } = await db.from("activities").select("*").eq("external_id", "regress-run-1").single();
    assert(data.name === "回归跑" && Number(data.distance_m) === 5200, "运动记录回显不对");
  });
  await step("同一 external_id 再 upsert → 更新不重复", async () => {
    const { error } = await db.from("activities").upsert({
      owner_id: A.id, external_id: "regress-run-1", day: DAY(2), name: "回归跑-改", distance_m: 6000,
    }, { onConflict: "owner_id,external_id" });
    if (error) throw error;
    const { data } = await db.from("activities").select("id,name,distance_m").eq("external_id", "regress-run-1");
    assert(data.length === 1 && data[0].name === "回归跑-改" && Number(data[0].distance_m) === 6000, "重复 upsert 未更新唯一行");
  });

  /* ---------------------------------------------------------------- */
  console.log("\n== books 书架 ==");
  let bookId;
  await step("新增书 → 回显", async () => {
    const { data, error } = await db.from("books").insert({
      owner_id: A.id, title: "回归之书", author: "测试作者", total_pages: 320, progress: 0, status: "reading",
    }).select().single();
    if (error) throw error;
    bookId = data.id;
    assert(data.title === "回归之书" && data.author === "测试作者" && data.progress === 0, "书回显不对");
    return `id=${bookId}`;
  });
  await step("更新阅读进度/状态 → 回显", async () => {
    const { error } = await db.from("books").update({ progress: 42, status: "reading" }).eq("id", bookId);
    if (error) throw error;
    const { data } = await db.from("books").select("progress,status").eq("id", bookId).single();
    assert(data.progress === 42, "进度未回显");
  });
  await step("软删除书 → 默认查询查不到、带 deleted_at 能查到", async () => {
    const { error } = await db.from("books").update({ deleted_at: new Date().toISOString() }).eq("id", bookId);
    if (error) throw error;
    const { data: visible } = await db.from("books").select("id").eq("id", bookId).is("deleted_at", null);
    assert(visible.length === 0, "软删除后仍在默认列表里");
    const { data: all } = await db.from("books").select("id").eq("id", bookId);
    assert(all.length === 1, "软删除把行物理删掉了");
  });
  await step("恢复书 → 回到默认列表", async () => {
    const { error } = await db.from("books").update({ deleted_at: null }).eq("id", bookId);
    if (error) throw error;
    const { data } = await db.from("books").select("id").eq("id", bookId).is("deleted_at", null);
    assert(data.length === 1, "恢复后仍不可见");
  });
  await step("书名唯一约束（同 owner 活动行不能重名）", async () => {
    const { error } = await db.from("books").insert({ owner_id: A.id, title: "  回归之书  " });
    expectError({ error }, "23505", "重复书名");
  });

  /* ---------------------------------------------------------------- */
  console.log("\n== notes 划线 ==");
  let noteId;
  await step("批量新增划线 → 回显", async () => {
    const { data, error } = await db.from("notes").insert([
      { owner_id: A.id, book_id: bookId, chapter: "第一章", content: "回归划线一", page: 10 },
      { owner_id: A.id, book_id: bookId, chapter: "第二章", content: "回归划线二", page: 25 },
    ]).select();
    if (error) throw error;
    assert(data.length === 2, "批量插入行数不对");
    noteId = data[0].id;
    const { data: again } = await db.from("notes").select("*").eq("book_id", bookId).is("deleted_at", null);
    assert(again.length === 2 && again.some((n) => n.content === "回归划线二"), "划线回显失败");
  });
  await step("同书同内容重复划线被唯一索引拦住", async () => {
    const { error } = await db.from("notes").insert({ owner_id: A.id, book_id: bookId, content: "回归划线一" });
    expectError({ error }, "23505", "重复划线");
  });
  await step("软删除划线 → 回显消失，恢复后回来", async () => {
    await db.from("notes").update({ deleted_at: new Date().toISOString() }).eq("id", noteId);
    let { data } = await db.from("notes").select("id").eq("book_id", bookId).is("deleted_at", null);
    assert(data.length === 1, "软删除后条数不对");
    await db.from("notes").update({ deleted_at: null }).eq("id", noteId);
    ({ data } = await db.from("notes").select("id").eq("book_id", bookId).is("deleted_at", null));
    assert(data.length === 2, "恢复后条数不对");
  });

  /* ---------------------------------------------------------------- */
  console.log("\n== study_plans / study_logs 学习 ==");
  let planId;
  await step("新增学习计划 → 回显", async () => {
    const { data, error } = await db.from("study_plans").insert({ owner_id: A.id, title: "回归计划", target_per_week: 5, total_weeks: 12, sort_order: 1 }).select().single();
    if (error) throw error;
    planId = data.id;
    assert(data.title === "回归计划" && data.target_per_week === 5, "计划回显不对");
    return `id=${planId}`;
  });
  await step("更新学习计划 → 回显", async () => {
    const { error } = await db.from("study_plans").update({ title: "回归计划2", archived: true }).eq("id", planId);
    if (error) throw error;
    const { data } = await db.from("study_plans").select("title,archived").eq("id", planId).single();
    assert(data.title === "回归计划2" && data.archived === true, "计划更新未回显");
  });
  await step("学习打卡 → 回显；重复打卡报唯一冲突", async () => {
    const { error } = await db.from("study_logs").insert({ owner_id: A.id, plan_id: planId, day: DAY(3) });
    if (error) throw error;
    const { data } = await db.from("study_logs").select("*").eq("plan_id", planId);
    assert(data.length === 1 && String(data[0].day).slice(0, 10) === DAY(3), "学习记录回显不对");
    const dup = await db.from("study_logs").insert({ owner_id: A.id, plan_id: planId, day: DAY(3) });
    expectError(dup, "23505", "重复学习打卡");
  });
  await step("取消学习打卡 → 回显为空", async () => {
    const { error } = await db.from("study_logs").delete().eq("plan_id", planId).eq("day", DAY(3));
    if (error) throw error;
    const { data } = await db.from("study_logs").select("id").eq("plan_id", planId);
    assert(data.length === 0, "删除后仍能查到");
  });
  await step("软删除学习计划 → 默认不可见，恢复后回来", async () => {
    await db.from("study_plans").update({ deleted_at: new Date().toISOString() }).eq("id", planId);
    let { data } = await db.from("study_plans").select("id").eq("id", planId).is("deleted_at", null);
    assert(data.length === 0, "软删除后仍可见");
    await db.from("study_plans").update({ deleted_at: null }).eq("id", planId);
    ({ data } = await db.from("study_plans").select("id").eq("id", planId).is("deleted_at", null));
    assert(data.length === 1, "恢复失败");
  });

  /* ---------------------------------------------------------------- */
  console.log("\n== app_kv 同步状态 ==");
  await step("写入 KV → 回显 JSON", async () => {
    const { error } = await db.from("app_kv").upsert({ owner_id: A.id, k: "regress", v: { a: 1, b: ["x", "y"], ok: true } }, { onConflict: "owner_id,k" });
    if (error) throw error;
    const { data } = await db.from("app_kv").select("v").eq("k", "regress").single();
    assert(data.v.a === 1 && data.v.b[1] === "y" && data.v.ok === true, "JSON 回显不对");
  });
  await step("更新 KV → 同 key 覆盖且 updated_at 前进", async () => {
    const { data: before } = await db.from("app_kv").select("id,updated_at").eq("k", "regress").single();
    await new Promise((r) => setTimeout(r, 1100));
    const { error } = await db.from("app_kv").upsert({ owner_id: A.id, k: "regress", v: { a: 2 } }, { onConflict: "owner_id,k" });
    if (error) throw error;
    const { data: after } = await db.from("app_kv").select("id,v,updated_at").eq("k", "regress").single();
    assert(after.id === before.id && after.v.a === 2, "KV 覆盖失败");
    assert(new Date(after.updated_at) > new Date(before.updated_at), "KV updated_at 未前进");
  });

  /* ---------------------------------------------------------------- */
  console.log("\n== RLS 隔离 ==");
  await step("B 读不到 A 的数据", async () => {
    for (const t of ["habits", "checkins", "health_daily", "activities", "books", "notes", "study_plans", "study_logs", "app_kv"]) {
      const { data, error } = await B.client.from(t).select("id").limit(5);
      if (error) throw new Error(`${t}: ${error.message}`);
      assert(data.length === 0, `${t} 泄露了 A 的行（${data.length}）`);
    }
  });
  await step("B 不能替 A 插入（with check 拒绝）", async () => {
    const { error } = await B.client.from("habits").insert({ owner_id: A.id, name: "越权" });
    assert(error && /row-level security|permission/i.test(error.message), "越权插入没有被拒绝");
  });
  await step("B 改不动 A 的行", async () => {
    const { data, error } = await B.client.from("habits").update({ name: "被B改" }).eq("id", habitId).select();
    if (error && !/row-level security|permission/i.test(error.message)) throw error;
    assert((data ?? []).length === 0, "B 改到了 A 的行");
    const { data: still } = await db.from("habits").select("name").eq("id", habitId).single();
    assert(still.name === "回归-晨跑2", "A 的行被改了");
  });
  await step("匿名（无登录）读写被拒绝", async () => {
    const anon = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const r = await anon.from("habits").select("id").limit(1);
    assert(r.error && r.error.code === "42501", `匿名读取未被拒绝：${JSON.stringify(r.error ?? r.data)}`);
  });
  await step("integration_secrets 客户端读不到 / 写不进 / 改不动", async () => {
    // 先用 service_role 写一条，确保“读不到”不是因为表为空
    const w = await admin.from("integration_secrets").upsert(
      { owner_id: A.id, provider: "regress", data: { token: "secret" } },
      { onConflict: "owner_id,provider" },
    );
    if (w.error) throw w.error;
    const r = await db.from("integration_secrets").select("provider,data");
    assert(!r.error, "客户端查询直接报错: " + r.error?.message);
    assert((r.data ?? []).length === 0, `客户端读到了 ${r.data.length} 行凭据`);
    const ins = await db.from("integration_secrets").insert({ owner_id: A.id, provider: "regress2", data: {} });
    assert(ins.error && /row-level security|permission/i.test(ins.error.message), "客户端能写入凭据表");
    const upd = await db.from("integration_secrets").update({ data: { token: "hacked" } }).eq("provider", "regress").select();
    assert((upd.data ?? []).length === 0, "客户端改到了凭据");
    const check = await admin.from("integration_secrets").select("data").eq("owner_id", A.id).eq("provider", "regress").single();
    if (check.error) throw check.error;
    assert(check.data.data.token === "secret", "凭据被篡改");
  });

  /* ---------------------------------------------------------------- */
  console.log("\n== 分页（>1000 行）==");
  await step("插入 1005 条打卡 → fetchAllRows 分页取全", async () => {
    const habit = await db.from("habits").insert({ owner_id: A.id, name: "回归-分页", sort_order: 99 }).select().single();
    if (habit.error) throw habit.error;
    const rows = Array.from({ length: 1005 }, (_, i) => ({ owner_id: A.id, habit_id: habit.data.id, day: DAY(100 + i) }));
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await db.from("checkins").insert(rows.slice(i, i + 500));
      if (error) throw error;
    }
    // 复刻 src/lib/data.ts 的 fetchAllRows
    const page = 1000, max = 8000, all = [];
    let from = 0;
    while (from < max) {
      const to = Math.min(from + page - 1, max - 1);
      const { data, error } = await db.from("checkins").select("*").order("id", { ascending: true }).range(from, to);
      if (error) throw error;
      all.push(...data);
      if (data.length < to - from + 1) break;
      from += page;
    }
    assert(all.length === 1005, `分页只取到 ${all.length} 行，期望 1005`);
    return `${all.length} 行`;
  });
} finally {
  console.log("\n== 清理 ==");
  for (const id of users) {
    const { error } = await admin.auth.admin.deleteUser(id);
    console.log(`  删除临时账号 ${id.slice(0, 8)}… ${error ? "失败: " + error.message : "ok（级联清空数据）"}`);
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n===== 结果：${results.length - failed.length}/${results.length} 通过 =====`);
if (failed.length) {
  for (const f of failed) console.log(`FAIL  ${f.name}\n      ${f.err}`);
  process.exitCode = 1;
}
