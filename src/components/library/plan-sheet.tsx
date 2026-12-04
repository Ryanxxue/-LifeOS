"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { useActions } from "@/lib/actions";
import { useToast } from "@/components/ui/toast";
import type { StudyPlan } from "@/lib/types";

export function PlanSheet({
  open,
  onClose,
  plan,
}: {
  open: boolean;
  onClose: () => void;
  plan?: StudyPlan | null;
}) {
  const actions = useActions();
  const toast = useToast();
  const [title, setTitle] = useState(plan?.title || "");
  const [target, setTarget] = useState(String(plan?.target_per_week || 3));
  const [weeks, setWeeks] = useState(plan?.total_weeks ? String(plan.total_weeks) : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit() {
    const t = title.trim();
    if (!t) {
      setErr("请填写计划名称");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      await actions.addStudyPlan({
        title: t,
        target_per_week: Math.max(1, Math.min(21, Number(target) || 3)),
        total_weeks: weeks ? Math.max(1, Number(weeks)) : null,
      });
      toast("已新建计划");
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
      title="新建学习计划"
      footer={
        <div className="sheet-actions">
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" disabled={busy} onClick={submit}>
            {busy ? "保存中…" : "创建"}
          </button>
        </div>
      }
    >
      <div className="card" style={{ margin: "0 14px 12px" }}>
        <label className="field">
          <span className="label">名称</span>
          <input
            autoFocus
            value={title}
            maxLength={40}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="比如：每周读 3 次专业书"
          />
        </label>
        <label className="field">
          <span className="label">每周目标</span>
          <input
            value={target}
            inputMode="numeric"
            onChange={(e) => setTarget(e.target.value.replace(/[^\d]/g, ""))}
          />
          <span className="suffix">次</span>
        </label>
        <label className="field">
          <span className="label">总周数</span>
          <input
            value={weeks}
            inputMode="numeric"
            onChange={(e) => setWeeks(e.target.value.replace(/[^\d]/g, ""))}
            placeholder="可留空"
          />
          <span className="suffix">周</span>
        </label>
      </div>
      {err && (
        <div style={{ color: "var(--red)", fontSize: 13, padding: "0 18px 8px" }}>{err}</div>
      )}
      <div className="sheet-note">每天只能为同一个计划记一次，重复点击不会重复计数。</div>
    </Sheet>
  );
}
