"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { useActions } from "@/lib/actions";
import { useToast } from "@/components/ui/toast";
import { useLifeData } from "@/lib/use-life";
import { activeBooks } from "@/lib/metrics";
import { parseHighlights, type ParsedImport } from "@/lib/weread";
import type { Book } from "@/lib/types";
import { randomCover } from "@/lib/cover";

export function ImportSheet({
  open,
  onClose,
  presetBook,
}: {
  open: boolean;
  onClose: () => void;
  presetBook?: Book | null;
}) {
  const actions = useActions();
  const toast = useToast();
  const { data } = useLifeData();

  const [raw, setRaw] = useState("");
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [title, setTitle] = useState(presetBook?.title || "");
  const [author, setAuthor] = useState(presetBook?.author || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  function doParse() {
    const p = parseHighlights(raw);
    if (!p.notes.length) {
      setErr("没有解析到划线。把微信读书里复制的文字整段粘贴进来再试。");
      return;
    }
    setErr("");
    setParsed(p);
    if (!presetBook) {
      setTitle(p.title || "未命名书籍");
      setAuthor(p.author || "");
    }
  }

  async function submit() {
    if (!parsed) return;
    const t = title.trim();
    if (!t) {
      setErr("请填写书名");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const existing = presetBook
        ? presetBook
        : activeBooks(data!).find(
            (b) => b.title.trim().toLowerCase() === t.toLowerCase(),
          );
      let bookId: number;
      if (existing) {
        bookId = existing.id;
      } else {
        const [a, b] = randomCover();
        const book = await actions.addBook({
          title: t,
          author: author.trim() || null,
          source: "weread",
          cover_a: a,
          cover_b: b,
        });
        bookId = book.id;
      }
      const n = await actions.addNotes(
        bookId,
        parsed.notes.map((x) => ({ chapter: x.chapter, content: x.text })),
      );
      toast(
        n === parsed.notes.length
          ? `已导入 ${n} 条划线`
          : `已导入 ${n} 条（${parsed.notes.length - n} 条重复已跳过）`,
      );
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={presetBook ? `导入划线 · ${presetBook.title}` : "粘贴划线导入"}
      footer={
        <div className="sheet-actions">
          {!parsed ? (
            <>
              <button className="btn" onClick={onClose}>
                取消
              </button>
              <button className="btn primary" onClick={doParse} disabled={!raw.trim()}>
                解析
              </button>
            </>
          ) : (
            <>
              <button className="btn" onClick={() => setParsed(null)}>
                返回
              </button>
              <button className="btn primary" onClick={submit} disabled={busy}>
                {busy ? "导入中…" : `导入 ${parsed.notes.length} 条`}
              </button>
            </>
          )}
        </div>
      }
    >
      {!parsed ? (
        <>
          <div style={{ padding: "0 14px" }}>
            <textarea
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              placeholder={
                "把微信读书里复制的划线整段粘贴到这里。\n\n支持格式：\n《书名》 作者\n第一章\n划线内容……\n——摘自《书名》"
              }
              style={{
                width: "100%",
                minHeight: 240,
                background: "var(--card)",
                border: "1px solid var(--sep)",
                borderRadius: 14,
                padding: 14,
                fontSize: 14,
                lineHeight: 1.7,
                outline: "none",
                resize: "vertical",
              }}
            />
          </div>
          <div className="sheet-note">
            会自动识别书名、作者与章节；同一本书里重复的划线只保留一条。
          </div>
          {err && (
            <div style={{ color: "var(--red)", fontSize: 13, padding: "0 18px 8px" }}>{err}</div>
          )}
        </>
      ) : (
        <>
          <div className="card" style={{ margin: "0 14px 12px" }}>
            <label className="field">
              <span className="label">书名</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="field">
              <span className="label">作者</span>
              <input
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="可留空"
              />
            </label>
          </div>
          <div className="gtitle" style={{ margin: "0 20px 8px" }}>
            识别到 {parsed.notes.length} 条划线
          </div>
          <div style={{ padding: "0 14px" }}>
            {parsed.notes.slice(0, 4).map((n, i) => (
              <div
                className="card"
                key={i}
                style={{ padding: "10px 12px", marginBottom: 6, fontSize: 13, lineHeight: 1.6 }}
              >
                {n.chapter && (
                  <div style={{ fontSize: 11, color: "var(--text-3)", marginBottom: 3 }}>
                    {n.chapter}
                  </div>
                )}
                {n.text}
              </div>
            ))}
            {parsed.notes.length > 4 && (
              <div className="gfoot">还有 {parsed.notes.length - 4} 条…</div>
            )}
          </div>
          {err && (
            <div style={{ color: "var(--red)", fontSize: 13, padding: "8px 18px" }}>{err}</div>
          )}
        </>
      )}
    </Sheet>
  );
}
