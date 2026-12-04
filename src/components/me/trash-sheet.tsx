"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { useLifeData } from "@/lib/use-life";
import { useActions } from "@/lib/actions";
import { useToast } from "@/components/ui/toast";
import { fmtCN, fmtClock } from "@/lib/date";
import { Icon } from "@/components/ui/icon";

type Item = {
  kind: "habit" | "book" | "note" | "plan";
  id: number;
  label: string;
  type: string;
  at: string;
};

export function TrashSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data } = useLifeData();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState<number | null>(null);

  const items: Item[] = [];
  if (data) {
    for (const h of data.habits) {
      if (h.archived) {
        items.push({ kind: "habit", id: h.id, label: h.name, type: "打卡项", at: h.archived_at || h.created_at });
      }
    }
    for (const b of data.books) {
      if (b.deleted_at) items.push({ kind: "book", id: b.id, label: b.title, type: "书籍", at: b.deleted_at });
    }
    for (const n of data.notes) {
      if (n.deleted_at) {
        items.push({
          kind: "note",
          id: n.id,
          label: n.content.slice(0, 40) + (n.content.length > 40 ? "…" : ""),
          type: "划线",
          at: n.deleted_at,
        });
      }
    }
    for (const p of data.plans) {
      if (p.deleted_at) items.push({ kind: "plan", id: p.id, label: p.title, type: "学习计划", at: p.deleted_at });
    }
  }
  items.sort((a, b) => (a.at < b.at ? 1 : -1));

  async function restore(item: Item) {
    setBusy(item.id);
    try {
      if (item.kind === "habit") await actions.restoreHabit(item.id);
      if (item.kind === "book") await actions.restoreBook(item.id);
      if (item.kind === "note") await actions.restoreNote(item.id);
      if (item.kind === "plan") await actions.restorePlan(item.id);
      toast("已恢复");
    } catch (e) {
      toast("恢复失败：" + (e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="最近删除">
      {items.length === 0 ? (
        <div className="card" style={{ margin: "0 14px" }}>
          <div className="empty">没有被删除的内容。</div>
        </div>
      ) : (
        <div className="card" style={{ margin: "0 14px" }}>
          {items.map((it) => (
            <div className="rowbtn" key={`${it.kind}-${it.id}`}>
              <div className="icbox" style={{ background: "var(--fill-2)", color: "var(--text-2)" }}>
                <Icon
                  name={it.kind === "book" ? "book" : it.kind === "note" ? "pen" : it.kind === "plan" ? "chart" : "check"}
                  size={15}
                />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="rb-t" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {it.label}
                </div>
                <div className="rb-s">
                  {it.type} · {fmtClock(it.at)}
                </div>
              </div>
              <button
                className="pill"
                disabled={busy === it.id}
                onClick={() => restore(it)}
              >
                {busy === it.id ? "恢复中…" : "恢复"}
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="sheet-note">
        打卡项、书、划线、学习计划都只做软删除；恢复后历史统计会接上，不会出现断档。
      </div>
      <div className="gfoot" style={{ textAlign: "center" }}>
        {items.length > 0 && `共 ${items.length} 项 · 按删除时间倒序`}
        {items.length === 0 && data && `今天 ${fmtCN(new Date().toISOString().slice(0, 10))}`}
      </div>
    </Sheet>
  );
}
