"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Book, Database, Habit, Json, Note, StudyPlan } from "./types";
import { fetchAllRows } from "./data";
import { MERGE_FIELDS } from "./sources/merge";

type Client = SupabaseClient<Database>;

export const BACKUP_TABLES = [
  "habits",
  "checkins",
  "health_daily",
  "activities",
  "books",
  "notes",
  "study_plans",
  "study_logs",
] as const;

const BACKUP_LIMITS: Record<string, number> = {
  habits: 500,
  checkins: 8000,
  health_daily: 2000,
  activities: 3000,
  books: 2000,
  notes: 6000,
  study_plans: 500,
  study_logs: 6000,
};

export interface BackupFile {
  app: "lifeos";
  version: 1;
  exported_at: string;
  data: Record<string, Record<string, unknown>[]>;
}

/** 全量导出：不含 integration_secrets / app_kv，也不含 owner_id。 */
export async function buildBackup(supabase: Client): Promise<BackupFile> {
  const data: Record<string, Record<string, unknown>[]> = {};
  for (const table of BACKUP_TABLES) {
    const rows = await fetchAllRows<Record<string, unknown>>(
      supabase,
      table,
      BACKUP_LIMITS[table] ?? 2000,
    );
    data[table] = rows.map((row) => {
      const copy: Record<string, unknown> = { ...row };
      delete copy.owner_id;
      return copy;
    });
  }
  return {
    app: "lifeos",
    version: 1,
    exported_at: new Date().toISOString(),
    data,
  };
}

export function downloadBackup(backup: BackupFile) {
  const blob = new Blob([JSON.stringify(backup, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `lifeos-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function rowsOf(backup: BackupFile, table: string): Record<string, unknown>[] {
  const rows = backup?.data?.[table];
  return Array.isArray(rows) ? rows : [];
}

function str(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s || null;
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}

const key = (s: unknown) => String(s ?? "").trim().toLowerCase();

/** 数据表按 200 行一批写入，避免 PostgREST 请求过大。 */
async function chunkInsert(
  supabase: Client,
  table: keyof Database["public"]["Tables"],
  rows: Record<string, unknown>[],
): Promise<number> {
  let n = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const slice = rows.slice(i, i + 200) as never;
    const { error } = await supabase.from(table).insert(slice);
    if (error) throw new Error(`写入 ${table} 失败：${error.message}`);
    n += rows.slice(i, i + 200).length;
  }
  return n;
}

export interface ImportSummary {
  habits: number;
  checkins: number;
  books: number;
  notes: number;
  plans: number;
  logs: number;
  health: number;
  activities: number;
}

/**
 * 合并导入：只补缺失、不覆盖现有内容。
 * 关系表按业务键（名称 / 书名 / 计划名 / 日期 / external_id）重新映射 id。
 */
export async function importBackup(
  supabase: Client,
  userId: string,
  backupInput: BackupFile | Record<string, unknown>,
): Promise<ImportSummary> {
  // 兼容旧版（WorkBuddy 单文件版）导出的 { app:'life-dashboard', tables }。
  const legacy = backupInput as {
    app?: string;
    exported_at?: string;
    tables?: Record<string, Record<string, unknown>[]>;
    data?: Record<string, Record<string, unknown>[]>;
  };
  const backup: BackupFile =
    legacy?.app === "life-dashboard" && legacy.tables
      ? {
          app: "lifeos",
          version: 1,
          exported_at: legacy.exported_at || new Date().toISOString(),
          data: legacy.tables,
        }
      : (backupInput as BackupFile);

  if (!backup || backup.app !== "lifeos" || !backup.data) {
    throw new Error("这不是 LifeOS 的备份文件");
  }

  // ---- habits ----
  const existingHabits = await fetchAllRows<Habit>(supabase, "habits", 500);
  const habitMap = new Map<string, number>();
  for (const h of existingHabits) habitMap.set(key(h.name), h.id);

  const newHabits: Record<string, unknown>[] = [];
  for (const h of rowsOf(backup, "habits")) {
    const name = str(h.name);
    if (!name || habitMap.has(key(name))) continue;
    newHabits.push({
      owner_id: userId,
      name,
      icon: str(h.icon) || "check",
      color: str(h.color) || "#0A84FF",
      target: str(h.target) || "每天",
      sort_order: numOrNull(h.sort_order) ?? 0,
      archived: Boolean(h.archived),
      created_at: str(h.created_at) || new Date().toISOString(),
      archived_at: str(h.archived_at),
    });
  }
  for (const h of newHabits) {
    const { data, error } = await supabase.from("habits").insert(h as never).select("id").single();
    if (error) throw new Error("导入打卡项失败：" + error.message);
    habitMap.set(key(h.name), (data as { id: number }).id);
  }

  // 旧 id → 新 id 的映射（用于 checkins）
  const oldHabitMap = new Map<number, string>();
  for (const h of rowsOf(backup, "habits")) {
    const id = numOrNull(h.id);
    const name = str(h.name);
    if (id !== null && name) oldHabitMap.set(id, key(name));
  }

  // ---- checkins ----
  const checkinRows: Record<string, unknown>[] = [];
  for (const c of rowsOf(backup, "checkins")) {
    const day = str(c.day)?.slice(0, 10);
    if (!day) continue;
    let habitKey = str(c.habit_name) ? key(c.habit_name) : "";
    if (!habitKey) {
      const oldId = numOrNull(c.habit_id);
      if (oldId !== null) habitKey = oldHabitMap.get(oldId) || "";
    }
    const habitId = habitMap.get(habitKey);
    if (!habitId) continue;
    checkinRows.push({ owner_id: userId, habit_id: habitId, day, note: str(c.note) });
  }
  const insertedCheckins = checkinRows.length
    ? (
        await Promise.all(
          Array.from({ length: Math.ceil(checkinRows.length / 500) }, (_, i) =>
            supabase.from("checkins").upsert(checkinRows.slice(i * 500, i * 500 + 500) as never, {
              onConflict: "owner_id,habit_id,day",
              ignoreDuplicates: true,
            }),
          ),
        ).then((res) => {
          const bad = res.find((r) => r.error);
          if (bad?.error) throw new Error("导入打卡记录失败：" + bad.error.message);
          return checkinRows.length;
        })
      )
    : 0;

  // ---- books ----
  const existingBooks = await fetchAllRows<Book>(supabase, "books", 2000);
  const bookByExt = new Map<string, number>();
  const bookByTitle = new Map<string, number>();
  for (const b of existingBooks) {
    if (b.external_id) bookByExt.set(key(b.external_id), b.id);
    bookByTitle.set(key(b.title), b.id);
  }
  const bookRows: Record<string, unknown>[] = [];
  const oldBookMap = new Map<number, string>();
  for (const b of rowsOf(backup, "books")) {
    const title = str(b.title);
    if (!title) continue;
    const ext = str(b.external_id);
    const k = ext && bookByExt.has(key(ext)) ? key(ext) : key(title);
    oldBookMap.set(numOrNull(b.id) ?? -1, k);
    if (bookByExt.has(k) || bookByTitle.has(k) || bookByTitle.has(key(title))) continue;
    bookRows.push({
      owner_id: userId,
      title,
      author: str(b.author),
      status: b.status === "done" ? "done" : "reading",
      progress: Math.max(0, Math.min(100, numOrNull(b.progress) ?? 0)),
      total_pages: numOrNull(b.total_pages),
      cover_a: str(b.cover_a),
      cover_b: str(b.cover_b),
      source: str(b.source) || "manual",
      external_id: ext,
      created_at: str(b.created_at) || new Date().toISOString(),
      deleted_at: null,
    });
  }
  for (const b of bookRows) {
    const { data, error } = await supabase.from("books").insert(b as never).select("id,title,external_id").single();
    if (error) throw new Error("导入书籍失败：" + error.message);
    const row = data as { id: number; title: string; external_id: string | null };
    bookByTitle.set(key(row.title), row.id);
    if (row.external_id) bookByExt.set(key(row.external_id), row.id);
  }

  // ---- notes ----
  const existingNotes = await fetchAllRows<Note>(supabase, "notes", 6000);
  const noteSet = new Set(existingNotes.map((n) => `${n.book_id}|${n.content.trim()}`));
  const noteRows: Record<string, unknown>[] = [];
  for (const n of rowsOf(backup, "notes")) {
    const content = str(n.content);
    if (!content) continue;
    const oldBook = numOrNull(n.book_id) ?? -1;
    const bk = oldBookMap.get(oldBook);
    const bookId = bk ? bookByTitle.get(bk) : undefined;
    if (!bookId) continue;
    const dedupe = `${bookId}|${content}`;
    if (noteSet.has(dedupe)) continue;
    noteSet.add(dedupe);
    noteRows.push({
      owner_id: userId,
      book_id: bookId,
      chapter: str(n.chapter),
      content,
      page: numOrNull(n.page),
      created_at: str(n.created_at) || new Date().toISOString(),
      deleted_at: null,
    });
  }
  const insertedNotes = noteRows.length
    ? await chunkInsert(supabase, "notes", noteRows)
    : 0;

  // ---- study plans ----
  const existingPlans = await fetchAllRows<StudyPlan>(supabase, "study_plans", 500);
  const planMap = new Map<string, number>();
  for (const p of existingPlans) planMap.set(key(p.title), p.id);
  const oldPlanMap = new Map<number, string>();
  let newPlans = 0;
  for (const p of rowsOf(backup, "study_plans")) {
    const id = numOrNull(p.id);
    const title = str(p.title);
    if (id !== null && title) oldPlanMap.set(id, key(title));
    if (!title || planMap.has(key(title))) continue;
    const { data, error } = await supabase
      .from("study_plans")
      .insert({
        owner_id: userId,
        title,
        target_per_week: numOrNull(p.target_per_week) ?? 3,
        total_weeks: numOrNull(p.total_weeks),
        sort_order: numOrNull(p.sort_order) ?? 0,
        archived: Boolean(p.archived),
        created_at: str(p.created_at) || new Date().toISOString(),
        deleted_at: null,
      } as never)
      .select("id")
      .single();
    if (error) throw new Error("导入学习计划失败：" + error.message);
    planMap.set(key(title), (data as { id: number }).id);
    newPlans++;
  }

  // ---- study logs ----
  const logRows: Record<string, unknown>[] = [];
  for (const l of rowsOf(backup, "study_logs")) {
    const day = str(l.day)?.slice(0, 10);
    const oldPlan = numOrNull(l.plan_id) ?? -1;
    const pk = oldPlanMap.get(oldPlan);
    const planId = pk ? planMap.get(pk) : undefined;
    if (!day || !planId) continue;
    logRows.push({ owner_id: userId, plan_id: planId, day, note: str(l.note) });
  }
  const insertedLogs = logRows.length
    ? await (async () => {
        const { error } = await supabase
          .from("study_logs")
          .upsert(logRows as never, { onConflict: "owner_id,plan_id,day", ignoreDuplicates: true });
        if (error) throw new Error("导入学习记录失败：" + error.message);
        return logRows.length;
      })()
    : 0;

  // ---- health ----
  const healthRows = rowsOf(backup, "health_daily")
    .map((h) => {
      const day = str(h.day)?.slice(0, 10);
      if (!day) return null;
      const source = str(h.source) || "import";
      const base = {
        owner_id: userId,
        day,
        sleep_total: numOrNull(h.sleep_total),
        sleep_deep: numOrNull(h.sleep_deep),
        sleep_rem: numOrNull(h.sleep_rem),
        sleep_light: numOrNull(h.sleep_light),
        hrv: numOrNull(h.hrv),
        resting_hr: numOrNull(h.resting_hr),
        stress: numOrNull(h.stress),
        training_load: numOrNull(h.training_load),
        steps: numOrNull(h.steps),
        source,
      };
      const fieldSources: Record<string, string> = {};
      for (const field of MERGE_FIELDS) {
        if (base[field] !== null) fieldSources[field] = source;
      }
      return { ...base, field_sources: fieldSources };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));
  if (healthRows.length) {
    const { error } = await supabase
      .from("health_daily")
      .upsert(healthRows as never, { onConflict: "owner_id,day" });
    if (error) throw new Error("导入身体数据失败：" + error.message);
  }

  // ---- activities ----
  const actRows = rowsOf(backup, "activities")
    .map((a) => {
      const day = str(a.day)?.slice(0, 10);
      const ext = str(a.external_id);
      if (!day || !ext) return null;
      return {
        owner_id: userId,
        external_id: ext,
        day,
        type: str(a.type),
        name: str(a.name),
        duration_sec: numOrNull(a.duration_sec),
        distance_m: numOrNull(a.distance_m),
        avg_hr: numOrNull(a.avg_hr),
        calories: numOrNull(a.calories),
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));
  if (actRows.length) {
    const { error } = await supabase
      .from("activities")
      .upsert(actRows as never, { onConflict: "owner_id,external_id" });
    if (error) throw new Error("导入运动记录失败：" + error.message);
  }

  return {
    habits: newHabits.length,
    checkins: insertedCheckins,
    books: bookRows.length,
    notes: insertedNotes,
    plans: newPlans,
    logs: insertedLogs,
    health: healthRows.length,
    activities: actRows.length,
  };
}

export type { Json };
