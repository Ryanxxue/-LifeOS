"use client";

import { createClient } from "@/lib/supabase/client";
import { clearPending, pendingKey, setPending } from "./pending";
import { lifeKey, useLifeCache } from "./use-life";
import type {
  Activity,
  Book,
  Checkin,
  HealthDay,
  Json,
  LifeData,
  Note,
  StudyPlan,
} from "./types";

function errText(e: unknown): string {
  if (e && typeof e === "object" && "message" in e) {
    return String((e as { message: unknown }).message);
  }
  return String(e);
}

export function isDupError(e: unknown): boolean {
  const t = errText(e);
  return /duplicate|23505|unique/i.test(t);
}

export function useActions() {
  const { user, qc, patch, invalidate } = useLifeCache();
  const supabase = createClient();

  async function toggleCheckin(habitId: number, day: string) {
    const data = qc.getQueryData<LifeData>(lifeKey(user.id));
    const has = data?.checkins.some((c) => c.habit_id === habitId && c.day === day) ?? false;
    const target = !has;
    const tempId = -Date.now();

    patch((d) => ({
      ...d,
      checkins: target
        ? [
            ...d.checkins,
            {
              id: tempId,
              owner_id: user.id,
              habit_id: habitId,
              day,
              note: null,
              created_at: new Date().toISOString(),
            },
          ]
        : d.checkins.filter((c) => !(c.habit_id === habitId && c.day === day)),
    }));

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setPending(habitId, day, target);
      return "queued" as const;
    }

    try {
      if (target) {
        const { data: row, error } = await supabase
          .from("checkins")
          .upsert(
            { habit_id: habitId, day, owner_id: user.id },
            { onConflict: "owner_id,habit_id,day" },
          )
          .select()
          .single();
        if (error) throw error;
        patch((d) => ({
          ...d,
          checkins: d.checkins.map((c) => (c.id === tempId ? (row as Checkin) : c)),
        }));
      } else {
        const { error } = await supabase
          .from("checkins")
          .delete()
          .eq("habit_id", habitId)
          .eq("day", day);
        if (error) throw error;
      }
      clearPending(habitId, day);
      return "ok" as const;
    } catch (e) {
      if (isDupError(e)) {
        invalidate();
        return "ok" as const;
      }
      // 网络失败：保留乐观状态，记进本机队列，联网后重放。
      setPending(habitId, day, target);
      return "queued" as const;
    }
  }

  async function addHabit(payload: {
    name: string;
    icon?: string;
    color?: string;
    target?: string;
  }) {
    const data = qc.getQueryData<LifeData>(lifeKey(user.id));
    const order =
      (data?.habits.reduce((m, h) => Math.max(m, h.sort_order), 0) ?? 0) + 1;
    const { error } = await supabase
      .from("habits")
      .insert({ ...payload, owner_id: user.id, sort_order: order })
      .select()
      .single();
    if (error) throw error;
    await invalidate();
  }

  async function updateHabit(id: number, payload: Partial<HabitPayload>) {
    const { error } = await supabase.from("habits").update(payload).eq("id", id);
    if (error) throw error;
    await invalidate();
  }

  async function archiveHabit(id: number) {
    const { error } = await supabase
      .from("habits")
      .update({ archived: true, archived_at: new Date().toISOString() })
      .eq("id", id);
    if (error) throw error;
    await invalidate();
  }

  async function restoreHabit(id: number) {
    const { error } = await supabase
      .from("habits")
      .update({ archived: false, archived_at: null })
      .eq("id", id);
    if (error) throw error;
    await invalidate();
  }

  async function addBook(payload: {
    title: string;
    author?: string | null;
    total_pages?: number | null;
    progress?: number;
    status?: "reading" | "done";
    source?: string;
    external_id?: string | null;
    cover_a?: string | null;
    cover_b?: string | null;
  }): Promise<Book> {
    const { data, error } = await supabase
      .from("books")
      .insert({
        ...payload,
        owner_id: user.id,
        progress: payload.progress ?? 0,
        status: payload.status ?? "reading",
      })
      .select()
      .single();
    if (error) throw error;
    await invalidate();
    return data as Book;
  }

  async function updateBook(id: number, payload: Partial<Book>) {
    const { error } = await supabase.from("books").update(payload).eq("id", id);
    if (error) throw error;
    await invalidate();
  }

  async function softDeleteBook(id: number) {
    const { error } = await supabase
      .from("books")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);
    if (error) throw error;
    await invalidate();
  }

  async function restoreBook(id: number) {
    const { error } = await supabase.from("books").update({ deleted_at: null }).eq("id", id);
    if (error) throw error;
    await invalidate();
  }

  async function addNotes(
    bookId: number,
    items: { chapter?: string | null; content: string; page?: number | null }[],
  ) {
    const data = qc.getQueryData<LifeData>(lifeKey(user.id));
    const existing = new Set(
      (data?.notes ?? [])
        .filter((n) => n.book_id === bookId && !n.deleted_at)
        .map((n) => n.content.trim()),
    );
    const seen = new Set<string>();
    const rows = items
      .map((n) => ({ ...n, content: n.content.trim() }))
      .filter((n) => {
        if (!n.content || existing.has(n.content) || seen.has(n.content)) return false;
        seen.add(n.content);
        return true;
      })
      .map((n) => ({
        owner_id: user.id,
        book_id: bookId,
        chapter: n.chapter || null,
        content: n.content,
        page: n.page ?? null,
      }));
    if (!rows.length) return 0;
    const { error } = await supabase.from("notes").insert(rows);
    if (error) throw error;
    await invalidate();
    return rows.length;
  }

  async function deleteNote(id: number) {
    const { error } = await supabase
      .from("notes")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);
    if (error) throw error;
    await invalidate();
  }

  async function restoreNote(id: number) {
    const { error } = await supabase.from("notes").update({ deleted_at: null }).eq("id", id);
    if (error) throw error;
    await invalidate();
  }

  async function addStudyPlan(payload: {
    title: string;
    target_per_week?: number;
    total_weeks?: number | null;
  }) {
    const data = qc.getQueryData<LifeData>(lifeKey(user.id));
    const order =
      (data?.plans.reduce((m, p) => Math.max(m, p.sort_order), 0) ?? 0) + 1;
    const { error } = await supabase
      .from("study_plans")
      .insert({ ...payload, owner_id: user.id, sort_order: order });
    if (error) throw error;
    await invalidate();
  }

  async function softDeletePlan(id: number) {
    const { error } = await supabase
      .from("study_plans")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);
    if (error) throw error;
    await invalidate();
  }

  async function restorePlan(id: number) {
    const { error } = await supabase.from("study_plans").update({ deleted_at: null }).eq("id", id);
    if (error) throw error;
    await invalidate();
  }

  async function toggleStudyLog(planId: number, day: string) {
    const data = qc.getQueryData<LifeData>(lifeKey(user.id));
    const has = data?.logs.some((l) => l.plan_id === planId && l.day === day) ?? false;
    if (has) {
      const { error } = await supabase
        .from("study_logs")
        .delete()
        .eq("plan_id", planId)
        .eq("day", day);
      if (error) throw error;
    } else {
      const { error } = await supabase
        .from("study_logs")
        .insert({ plan_id: planId, day, owner_id: user.id });
      if (error && !isDupError(error)) throw error;
    }
    await invalidate();
  }

  async function upsertHealth(day: string, patchRow: Partial<HealthDay>) {
    const { error } = await supabase
      .from("health_daily")
      .upsert({ owner_id: user.id, day, ...patchRow }, { onConflict: "owner_id,day" });
    if (error) throw error;
    await invalidate();
  }

  async function upsertActivities(rows: (Partial<Activity> & { external_id: string; day: string })[]) {
    if (!rows.length) return 0;
    const { error } = await supabase
      .from("activities")
      .upsert(
        rows.map((r) => ({ owner_id: user.id, ...r })),
        { onConflict: "owner_id,external_id" },
      );
    if (error) throw error;
    await invalidate();
    return rows.length;
  }

  async function setKv(k: string, v: Json) {
    const { error } = await supabase
      .from("app_kv")
      .upsert({ owner_id: user.id, k, v, updated_at: new Date().toISOString() }, { onConflict: "owner_id,k" });
    if (error) throw error;
    await invalidate();
  }

  async function getKv<T = Json>(k: string): Promise<T | null> {
    const { data, error } = await supabase
      .from("app_kv")
      .select("v")
      .eq("k", k)
      .maybeSingle();
    if (error) throw error;
    return (data?.v as T) ?? null;
  }

  async function flushPendingNow() {
    const { flushPending } = await import("./pending");
    return flushPending(supabase, user.id);
  }

  async function signOut() {
    await supabase.auth.signOut();
    if (typeof caches !== "undefined") {
      try {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((key) => key.startsWith("lifeos-runtime-"))
            .map((key) => caches.delete(key)),
        );
      } catch {}
    }
    window.location.href = "/login";
  }

  return {
    toggleCheckin,
    addHabit,
    updateHabit,
    archiveHabit,
    restoreHabit,
    addBook,
    updateBook,
    softDeleteBook,
    restoreBook,
    addNotes,
    deleteNote,
    restoreNote,
    addStudyPlan,
    softDeletePlan,
    restorePlan,
    toggleStudyLog,
    upsertHealth,
    upsertActivities,
    setKv,
    getKv,
    flushPendingNow,
    signOut,
  };
}

export interface HabitPayload {
  name: string;
  icon: string;
  color: string;
  target: string;
}

export type Actions = ReturnType<typeof useActions>;

export { errText };
export type { Note, StudyPlan };
