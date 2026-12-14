"use client";

import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { useActions } from "@/lib/actions";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm";
import { useLifeData } from "@/lib/use-life";
import { bookNotes } from "@/lib/metrics";
import { coverOf } from "@/lib/cover";
import type { Book } from "@/lib/types";
import { Icon } from "@/components/ui/icon";

export function BookSheet({
  open,
  onClose,
  book,
  onImport,
}: {
  open: boolean;
  onClose: () => void;
  book: Book | null;
  onImport: () => void;
}) {
  const actions = useActions();
  const toast = useToast();
  const confirm = useConfirm();
  const { data } = useLifeData();

  const [progress, setProgress] = useState(book?.progress ?? 0);
  const [adding, setAdding] = useState(false);
  const [chapter, setChapter] = useState("");
  const [note, setNote] = useState("");
  const [page, setPage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setProgress(book?.progress ?? 0);
  }, [book?.id, book?.progress]);

  if (!book || !data) return null;
  const notes = bookNotes(data, book.id);
  const [ca, cb] = coverOf(book);

  async function saveProgress(v: number, done?: boolean) {
    const p = Math.max(0, Math.min(100, Math.round(v)));
    setProgress(p);
    const nextStatus =
      done === true || p >= 100
        ? "done"
        : book!.status === "done" && p < 100
          ? "reading"
          : book!.status;
    try {
      await actions.updateBook(book!.id, {
        progress: p,
        status: nextStatus,
      });
    } catch (e) {
      toast("进度没保存上：" + (e instanceof Error ? e.message : String(e)));
    }
  }

  async function addNote() {
    const content = note.trim();
    if (!content) return;
    setBusy(true);
    try {
      const n = await actions.addNotes(book!.id, [
        {
          content,
          chapter: chapter.trim() || null,
          page: page ? Number(page) : null,
        },
      ]);
      if (n === 0) toast("这条划线和已有内容重复");
      else toast("已添加划线");
      setNote("");
      setChapter("");
      setPage("");
      setAdding(false);
    } catch (e) {
      toast("添加失败：" + (e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  }

  async function removeNote(id: number) {
    const ok = await confirm({
      title: "删除这条划线？",
      body: "删除后可以在「我的 → 最近删除」恢复。",
      danger: true,
      okText: "删除",
    });
    if (!ok) return;
    try {
      await actions.deleteNote(id);
      toast("已删除", { undo: () => actions.restoreNote(id) });
    } catch (e) {
      toast("删除失败：" + (e instanceof Error ? e.message : String(e)));
    }
  }

  async function removeBook() {
    const ok = await confirm({
      title: `删除《${book!.title}》？`,
      body: "书和划线会一起移入最近删除，可以恢复。",
      danger: true,
      okText: "删除",
    });
    if (!ok) return;
    try {
      await actions.softDeleteBook(book!.id);
      toast("已移入最近删除", { undo: () => actions.restoreBook(book!.id) });
      onClose();
    } catch (e) {
      toast("删除失败：" + (e instanceof Error ? e.message : String(e)));
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="书籍详情">
      <div style={{ display: "flex", gap: 16, padding: "2px 18px 16px" }}>
        <div
          className="cover lg"
          style={{
            width: 92,
            flex: "none",
            background: `linear-gradient(155deg, ${ca}, ${cb})`,
          }}
        >
          <div className="ct" style={{ fontSize: 12 }}>
            {book.title}
          </div>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: "var(--fs-section)", fontWeight: 600, lineHeight: 1.35 }}>{book.title}</div>
          <div style={{ color: "var(--text-2)", fontSize: "var(--fs-caption)", marginTop: 3 }}>
            {book.author || "未知作者"}
            {book.total_pages ? ` · ${book.total_pages} 页` : ""}
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
            <span className={"pill" + (book.status === "done" ? " green" : "")}>
              {book.status === "done" ? "已读完" : `阅读中 ${progress}%`}
            </span>
            {book.source === "weread" && <span className="pill gray">微信读书</span>}
          </div>
          <div style={{ marginTop: 12 }}>
            <input
              type="range"
              min={0}
              max={100}
              value={progress}
              onChange={(e) => setProgress(Number(e.target.value))}
              onPointerUp={(e) => saveProgress(Number((e.target as HTMLInputElement).value))}
              onKeyUp={(e) => saveProgress(Number((e.target as HTMLInputElement).value))}
              style={{ width: "100%", accentColor: "var(--blue)" }}
              aria-label="阅读进度"
            />
            <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
              <button className="btn sm" onClick={() => saveProgress(progress - 10)}>
                −10%
              </button>
              <button className="btn sm" onClick={() => saveProgress(progress + 10)}>
                +10%
              </button>
              <button
                className="btn sm"
                style={{ marginLeft: "auto" }}
                onClick={() => saveProgress(100, true)}
              >
                标记读完
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="sec-head" style={{ margin: "0 18px 8px" }}>
        <div className="sec-t">
          划线 · {notes.length}
        </div>
        <div style={{ display: "flex", gap: 12 }}>
          <button
            style={{ color: "var(--blue)", fontSize: 13 }}
            onClick={() => setAdding((v) => !v)}
          >
            {adding ? "收起" : "手动添加"}
          </button>
          <button style={{ color: "var(--blue)", fontSize: 13 }} onClick={onImport}>
            粘贴导入
          </button>
        </div>
      </div>

      {adding && (
        <div className="card" style={{ margin: "0 14px 10px" }}>
          <label className="field">
            <span className="label">章节</span>
            <input
              value={chapter}
              onChange={(e) => setChapter(e.target.value)}
              placeholder="可留空"
            />
          </label>
          <label className="field" style={{ alignItems: "flex-start" }}>
            <span className="label" style={{ paddingTop: 3 }}>
              内容
            </span>
            <textarea
              autoFocus
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="粘贴或输入这条划线"
            />
          </label>
          <label className="field">
            <span className="label">页码</span>
            <input
              value={page}
              inputMode="numeric"
              onChange={(e) => setPage(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="可留空"
            />
          </label>
          <div style={{ padding: 12 }}>
            <button
              className="btn primary block"
              disabled={busy || !note.trim()}
              onClick={addNote}
            >
              {busy ? "保存中…" : "保存划线"}
            </button>
          </div>
        </div>
      )}

      {notes.length === 0 ? (
        <div className="card" style={{ margin: "0 14px" }}>
          <div className="empty sm">还没有划线。读书时复制一段文字粘贴进来即可。</div>
        </div>
      ) : (
        <div style={{ padding: "0 14px" }}>
          {notes.map((n) => (
            <div
              className="card"
              key={n.id}
              style={{
                padding: "12px 14px",
                marginBottom: 8,
                background: "var(--card2)",
              }}
            >
              {(n.chapter || n.page) && (
                <div style={{ fontSize: 11.5, color: "var(--text-3)", marginBottom: 5 }}>
                  {n.chapter}
                  {n.chapter && n.page ? " · " : ""}
                  {n.page ? `第 ${n.page} 页` : ""}
                </div>
              )}
              <div style={{ fontSize: 14, lineHeight: 1.7, whiteSpace: "pre-wrap" }}>{n.content}</div>
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
                <button
                  style={{ color: "var(--text-3)", fontSize: 12, display: "flex", alignItems: "center", gap: 4 }}
                  onClick={() => removeNote(n.id)}
                >
                  <Icon name="trash" size={12} /> 删除
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ padding: "10px 16px 4px", display: "flex", gap: 10 }}>
        <button className="btn block danger" onClick={removeBook}>
          删除这本书
        </button>
      </div>
    </Sheet>
  );
}
