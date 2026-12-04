"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { useActions } from "@/lib/actions";
import { useToast } from "@/components/ui/toast";
import { randomCover } from "@/lib/cover";

export function AddBookSheet({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded?: (id: number) => void;
}) {
  const actions = useActions();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [pages, setPages] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [cover] = useState<[string, string]>(() => randomCover());

  async function submit() {
    const t = title.trim();
    if (!t) {
      setErr("请填写书名");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const book = await actions.addBook({
        title: t,
        author: author.trim() || null,
        total_pages: pages ? Number(pages) : null,
        cover_a: cover[0],
        cover_b: cover[1],
        source: "manual",
      });
      toast("已加入书架");
      onAdded?.(book.id);
      onClose();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErr(/duplicate|23505|unique/i.test(msg) ? "书架上已有同名的书" : msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="添加书籍"
      footer={
        <div className="sheet-actions">
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" disabled={busy} onClick={submit}>
            {busy ? "添加中…" : "添加"}
          </button>
        </div>
      }
    >
      <div style={{ display: "flex", gap: 16, padding: "4px 18px 14px", alignItems: "center" }}>
        <div
          className="cover"
          style={{
            width: 62,
            flex: "none",
            aspectRatio: "3 / 4.2",
            background: `linear-gradient(155deg, ${cover[0]}, ${cover[1]})`,
          }}
        >
          <div className="ct">{title || "新书"}</div>
        </div>
        <div style={{ fontSize: 12.5, color: "var(--text-3)", lineHeight: 1.6 }}>
          封面颜色按书名自动生成。
          <br />
          之后可以随时在详情里改进度、加划线。
        </div>
      </div>

      <div className="card" style={{ margin: "0 14px 12px" }}>
        <label className="field">
          <span className="label">书名</span>
          <input
            autoFocus
            value={title}
            maxLength={80}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="输入书名"
          />
        </label>
        <label className="field">
          <span className="label">作者</span>
          <input
            value={author}
            maxLength={40}
            onChange={(e) => setAuthor(e.target.value)}
            placeholder="可留空"
          />
        </label>
        <label className="field">
          <span className="label">总页数</span>
          <input
            value={pages}
            inputMode="numeric"
            onChange={(e) => setPages(e.target.value.replace(/[^\d]/g, ""))}
            placeholder="可留空"
          />
        </label>
      </div>

      {err && (
        <div style={{ color: "var(--red)", fontSize: 13, padding: "0 18px 10px" }}>{err}</div>
      )}
    </Sheet>
  );
}
