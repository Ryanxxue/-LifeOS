"use client";

import { useMemo, useState } from "react";
import { useLifeData } from "@/lib/use-life";
import { useActions } from "@/lib/actions";
import {
  activeBooks,
  activePlans,
  bookNotes,
  logsThisWeek,
} from "@/lib/metrics";
import { coverOf } from "@/lib/cover";
import { today } from "@/lib/date";
import { Icon } from "@/components/ui/icon";
import { Segmented } from "@/components/ui/controls";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { BookSheet } from "./book-sheet";
import { AddBookSheet } from "./add-book-sheet";
import { ImportSheet } from "./import-sheet";
import { PlanSheet } from "./plan-sheet";
import { WereadSheet } from "./weread-sheet";

export function LibraryView() {
  const { data, isLoading, error, refetch } = useLifeData();
  const actions = useActions();
  const confirm = useConfirm();
  const toast = useToast();

  const [section, setSection] = useState<"books" | "plans">("books");
  const [filter, setFilter] = useState<"all" | "reading" | "done">("all");
  const [bookId, setBookId] = useState<number | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importPresetId, setImportPresetId] = useState<number | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [wereadOpen, setWereadOpen] = useState(false);

  function openImport(presetId?: number) {
    setImportPresetId(presetId ?? null);
    if (presetId) setBookId(null);
    setImportOpen(true);
  }

  const books = useMemo(() => (data ? activeBooks(data) : []), [data]);
  const plans = useMemo(() => (data ? activePlans(data) : []), [data]);
  const list = books.filter((b) => (filter === "all" ? true : b.status === filter));
  const book = bookId !== null ? books.find((b) => b.id === bookId) || null : null;
  const day = today();

  if (isLoading) {
    return (
      <>
        <div className="skeleton" style={{ height: 40, width: 160, marginBottom: 16, marginTop: 6 }} />
        <div className="skeleton" style={{ height: 240 }} />
      </>
    );
  }

  if (!data || error) {
    return (
      <div className="card pad" style={{ marginTop: 20 }}>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>没有加载出来</div>
        <div style={{ color: "var(--text-2)", fontSize: "var(--fs-sm)" }}>
          {error instanceof Error ? error.message : "请检查网络。"}
        </div>
        <button className="btn primary" style={{ marginTop: 14 }} onClick={() => refetch()}>
          重新加载
        </button>
      </div>
    );
  }

  async function deletePlan(id: number, title: string) {
    const ok = await confirm({
      title: `删除「${title}」？`,
      body: "历史学习记录会保留，可在「我的 → 最近删除」恢复计划。",
      danger: true,
      okText: "删除",
    });
    if (!ok) return;
    try {
      await actions.softDeletePlan(id);
      toast("已删除计划", { undo: () => actions.restorePlan(id) });
    } catch (e) {
      toast("删除失败：" + (e instanceof Error ? e.message : String(e)));
    }
  }

  return (
    <>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          margin: "8px 0 14px",
        }}
      >
        <Segmented
          value={section}
          onChange={(v) => setSection(v)}
          options={[
            { value: "books", label: "书架" },
            { value: "plans", label: "计划" },
          ]}
        />
        <button
          className="iconbtn"
          onClick={() => setWereadOpen(true)}
          aria-label="从微信读书同步"
          title="从微信读书同步"
        >
          <Icon name="refresh" size={16} />
        </button>
      </div>

      {section === "books" ? (
        <>
          <div className="shelf-tools">
            <Segmented
              mini
              value={filter}
              onChange={(v) => setFilter(v)}
              options={[
                { value: "all", label: "全部" },
                { value: "reading", label: "在读" },
                { value: "done", label: "读完" },
              ]}
            />
            <button
              className="iconbtn"
              style={{ width: 30, height: 30 }}
              onClick={() => setAddOpen(true)}
              aria-label="添加书籍"
            >
              <Icon name="plus" size={16} />
            </button>
          </div>

          {list.length === 0 ? (
            <div className="card">
              <div className="empty">
                书架还是空的。
                <br />
                可以从微信读书粘贴导入，也可以手动添加。
              </div>
              <button className="addrow" onClick={() => openImport()}>
                <Icon name="bookop" size={17} />
                粘贴划线导入
              </button>
              <button className="addrow" onClick={() => setAddOpen(true)}>
                <Icon name="plus" size={17} />
                手动添加书籍
              </button>
            </div>
          ) : (
            <div className="shelf">
              {list.map((b) => {
                const [ca, cb] = coverOf(b);
                const pr = Math.max(0, Math.min(100, Number(b.progress) || 0));
                const n = bookNotes(data, b.id).length;
                const done = b.status === "done";
                return (
                  <button className="book" key={b.id} onClick={() => setBookId(b.id)}>
                    <div
                      className="cover"
                      style={{ background: `linear-gradient(155deg, ${ca}, ${cb})` }}
                    >
                      <div className="ct">{b.title}</div>
                      {done && <span className="cover-done">已读完</span>}
                      {!done && pr > 0 && (
                        <span className="cover-prog" aria-hidden="true">
                          <i style={{ width: `${pr}%` }} />
                        </span>
                      )}
                    </div>
                    <div className="bk-t">{b.title}</div>
                    <div className="bk-a">
                      {done ? "已读完" : b.author || "阅读中"}
                      {n > 0 ? ` · ${n} 条划线` : ""}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="sec-head" style={{ marginTop: 0 }}>
            <div className="read-title">
              <span className="sec-ic" aria-hidden="true">
                <Icon name="bookop" size={13} />
              </span>
              学习计划
            </div>
            <button className="read-all" onClick={() => setPlanOpen(true)}>
              新建
              <Icon name="plus" size={12} />
            </button>
          </div>

          {plans.length === 0 ? (
            <div className="card">
              <div className="empty">
                还没有学习计划。
                <br />
                建一个，比如「每周读 3 次专业书」。
              </div>
              <button className="addrow" onClick={() => setPlanOpen(true)}>
                <Icon name="plus" size={17} />
                新建计划
              </button>
            </div>
          ) : (
            <>
              {plans.map((p) => {
                const n = logsThisWeek(data, p.id);
                const target = p.target_per_week || 3;
                const pct = Math.min(100, Math.round((n / target) * 100));
                const logged = data.logs.some(
                  (l) => l.plan_id === p.id && String(l.day).slice(0, 10) === day,
                );
                const barColor =
                  pct >= 100 ? "var(--green)" : pct >= 50 ? "var(--blue)" : "var(--orange)";
                return (
                  <div className="plan" key={p.id}>
                    <div className="plan-top">
                      <div>
                        <div className="plan-t">{p.title}</div>
                        <div className="plan-s">
                          每周 {target} 次
                          {p.total_weeks ? ` · 共 ${p.total_weeks} 周` : ""}
                        </div>
                      </div>
                      <div className="plan-pct">{pct}%</div>
                    </div>
                    <div className="bar">
                      <i style={{ width: `${pct}%`, background: barColor }} />
                    </div>
                    <div className="plan-foot">
                      <div>
                        本周 {n} / {target} 次
                      </div>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <button
                          className="pill"
                          disabled={logged}
                          style={logged ? { opacity: 0.55 } : undefined}
                          onClick={async () => {
                            try {
                              await actions.toggleStudyLog(p.id, day);
                            } catch (e) {
                              toast("记录失败：" + (e instanceof Error ? e.message : String(e)));
                            }
                          }}
                        >
                          {logged ? (
                            <>
                              <Icon name="check" size={12} />
                              今天已记
                            </>
                          ) : (
                            "记一次"
                          )}
                        </button>
                        <button
                          className="pill gray"
                          onClick={() => deletePlan(p.id, p.title)}
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
              <div className="card" style={{ marginTop: 4 }}>
                <button className="addrow" style={{ borderTop: 0 }} onClick={() => setPlanOpen(true)}>
                  <Icon name="plus" size={17} />
                  新建计划
                </button>
              </div>
            </>
          )}
        </>
      )}

      <BookSheet
        key={`book-${book?.id ?? "none"}`}
        open={Boolean(book)}
        onClose={() => setBookId(null)}
        book={book}
        onImport={() => {
          if (book) openImport(book.id);
        }}
      />

      <AddBookSheet
        key={addOpen ? "add-open" : "add-closed"}
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={(id) => setBookId(id)}
      />

      <ImportSheet
        key={importOpen ? `import-${importPresetId ?? "new"}` : "import-closed"}
        open={importOpen}
        onClose={() => setImportOpen(false)}
        presetBook={
          importPresetId !== null
            ? books.find((b) => b.id === importPresetId) || null
            : null
        }
      />

      <PlanSheet
        key={planOpen ? "plan-open" : "plan-closed"}
        open={planOpen}
        onClose={() => setPlanOpen(false)}
      />

      <WereadSheet open={wereadOpen} onClose={() => setWereadOpen(false)} />
    </>
  );
}
