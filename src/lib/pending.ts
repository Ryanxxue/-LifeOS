"use client";

import { useSyncExternalStore } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./types";

type PendingMap = Record<string, boolean>;

type Stored = { userId: string; map: PendingMap };

const KEY = "lifeos.pending.v1";
const EMPTY: PendingMap = {};

let currentUserId = "";
let map: PendingMap = {};
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ userId: currentUserId, map }));
  } catch {}
}

/** 切换账号时重新加载；别人的离线打卡绝不能带进新账号。 */
export function bindPendingUser(userId: string) {
  currentUserId = userId;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      map = {};
    } else {
      const st = JSON.parse(raw) as Stored;
      map = st.userId === userId ? st.map || {} : {};
    }
  } catch {
    map = {};
  }
  emit();
}

export function pendingKey(habitId: number, day: string): string {
  return `${day}|${habitId}`;
}

export function getPending(): PendingMap {
  return map;
}

export function setPending(habitId: number, day: string, target: boolean) {
  map = { ...map, [pendingKey(habitId, day)]: target };
  persist();
  emit();
}

export function clearPending(habitId: number, day: string) {
  const key = pendingKey(habitId, day);
  if (!(key in map)) return;
  const next = { ...map };
  delete next[key];
  map = next;
  persist();
  emit();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function usePending(): PendingMap {
  return useSyncExternalStore(subscribe, getPending, () => EMPTY);
}

export async function flushPending(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<{ ok: number; failed: number }> {
  if (currentUserId !== userId) bindPendingUser(userId);
  const entries = Object.entries(map);
  let ok = 0;
  let failed = 0;

  for (const [key, target] of entries) {
    const [day, rawId] = key.split("|");
    const habitId = Number(rawId);
    if (!day || !habitId) {
      clearPending(habitId, day);
      continue;
    }
    try {
      if (target) {
        const { error } = await supabase
          .from("checkins")
          .upsert(
            { habit_id: habitId, day, owner_id: userId },
            { onConflict: "owner_id,habit_id,day", ignoreDuplicates: true },
          );
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("checkins")
          .delete()
          .eq("habit_id", habitId)
          .eq("day", day);
        if (error) throw error;
      }
      clearPending(habitId, day);
      ok++;
    } catch {
      failed++;
    }
  }
  return { ok, failed };
}

export function pendingCount(): number {
  return Object.keys(map).length;
}
