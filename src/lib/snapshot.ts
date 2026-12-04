"use client";

import type { LifeData } from "./types";

const KEY = "lifeos.snapshot.v1";

type Snapshot = Partial<LifeData> & { userId: string; savedAt: string };

/** 离线快照：只存业务数据，不含凭证；换账号会自动失效。 */
export function saveSnapshot(userId: string, data: LifeData): void {
  try {
    const snap: Snapshot = {
      userId,
      savedAt: new Date().toISOString(),
      habits: data.habits,
      checkins: data.checkins,
      health: data.health,
      activities: data.activities,
      books: data.books,
      notes: data.notes,
      plans: data.plans,
      logs: data.logs,
      kv: data.kv,
    };
    localStorage.setItem(KEY, JSON.stringify(snap));
  } catch {
    // 配额满了就算了，在线数据才是权威。
  }
}

export function loadSnapshot(userId: string): Snapshot | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const snap = JSON.parse(raw) as Snapshot;
    if (!snap || snap.userId !== userId) return null;
    return snap;
  } catch {
    return null;
  }
}

export function snapshotAge(userId: string): string | null {
  const snap = loadSnapshot(userId);
  return snap ? snap.savedAt : null;
}

export function clearSnapshot(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}
