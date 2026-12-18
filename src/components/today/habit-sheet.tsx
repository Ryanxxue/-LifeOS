"use client";

import { useState } from "react";
import type { Habit } from "@/lib/types";
import { Sheet } from "@/components/ui/sheet";
import { HabitIcon, type HabitIconName } from "@/components/ui/icon";
import { useActions } from "@/lib/actions";
import { useToast } from "@/components/ui/toast";

const ICONS: HabitIconName[] = [
  "check",
  "run",
  "book",
  "bed",
  "drop",
  "heart",
  "med",
  "flame",
  "pen",
  "sparkles",
  "strength",
  "yoga",
  "walk",
  "sun",
  "skincare",
  "protein",
  "supplement",
  "quit",
  "sunrise",
  "tooth",
  "wallet",
  "smile",
  "bike",
  "swim",
  "music",
  "code",
  "coffee",
  "pill",
];

const COLORS = [
  "#0A84FF",
  "#30D158",
  "#FF9F0A",
  "#FF375F",
  "#5E5CE6",
  "#BF5AF2",
  "#40C8E0",
  "#FF453A",
];

const ICON_LABELS: Record<string, string> = {
  check: "完成",
  run: "跑步",
  book: "阅读",
  bed: "睡眠",
  drop: "喝水",
  heart: "心率",
  med: "冥想",
  flame: "坚持",
  pen: "记录",
  sparkles: "灵感",
  strength: "力量",
  yoga: "瑜伽",
  walk: "散步",
  sun: "晒太阳",
  skincare: "护肤",
  protein: "蛋白质",
  supplement: "保健",
  quit: "戒",
  sunrise: "早起",
  tooth: "刷牙",
  wallet: "记账",
  smile: "心情",
  bike: "骑行",
  swim: "游泳",
  music: "音乐",
  code: "编程",
  coffee: "咖啡",
  pill: "维生素",
};

const COLOR_LABELS: Record<string, string> = {
  "#0A84FF": "蓝色",
  "#30D158": "绿色",
  "#FF9F0A": "橙色",
  "#FF375F": "玫红",
  "#5E5CE6": "靛蓝",
  "#BF5AF2": "紫色",
  "#40C8E0": "青色",
  "#FF453A": "红色",
};

export function HabitSheet({
  open,
  onClose,
  habit,
}: {
  open: boolean;
  onClose: () => void;
  habit: Habit | null;
}) {
  const actions = useActions();
  const toast = useToast();
  const [name, setName] = useState(habit?.name || "");
  const [icon, setIcon] = useState<HabitIconName>((habit?.icon as HabitIconName) || "check");
  const [color, setColor] = useState(habit?.color || COLORS[0]);
  const [target, setTarget] = useState(habit?.target || "每天");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit() {
    const n = name.trim();
    if (!n) {
      setErr("请填写打卡项名称");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      if (habit) {
        await actions.updateHabit(habit.id, { name: n, icon, color, target: target.trim() || "每天" });
        toast("已保存");
      } else {
        await actions.addHabit({ name: n, icon, color, target: target.trim() || "每天" });
        toast("已添加打卡项");
      }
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
      title={habit ? "编辑打卡项" : "新建打卡项"}
      footer={
        <div className="sheet-actions">
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" disabled={busy} onClick={submit}>
            {busy ? "保存中…" : "保存"}
          </button>
        </div>
      }
    >
      <div className="card" style={{ margin: "0 14px 12px" }}>
        <label className="field">
          <span className="label">名称</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="比如：早起、跑步、读书"
            maxLength={20}
          />
        </label>
        <label className="field">
          <span className="label">目标</span>
          <input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="每天"
            maxLength={16}
          />
        </label>
      </div>

      <div className="gtitle" style={{ margin: "4px 20px 8px" }}>
        图标
        <span
          style={{
            marginLeft: "auto",
            color: "var(--text-3)",
            fontWeight: 400,
            fontSize: "var(--fs-caption)",
          }}
        >
          {ICON_LABELS[icon] || ""}
        </span>
      </div>
      <div
        style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "0 18px 14px" }}
        role="group"
        aria-label="选择图标"
      >
        {ICONS.map((ic) => (
          <button
            key={ic}
            type="button"
            aria-label={ICON_LABELS[ic] || ic}
            title={ICON_LABELS[ic] || ic}
            aria-pressed={icon === ic}
            onClick={() => setIcon(ic)}
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              display: "grid",
              placeItems: "center",
              background: icon === ic ? color : "var(--fill)",
              color: icon === ic ? "#fff" : "var(--text-2)",
            }}
          >
            <HabitIcon name={ic} size={20} />
          </button>
        ))}
      </div>

      <div className="gtitle" style={{ margin: "4px 20px 8px" }}>
        颜色
      </div>
      <div
        style={{ display: "flex", gap: 10, padding: "0 18px 16px" }}
        role="group"
        aria-label="选择颜色"
      >
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className="color-dot"
            aria-label={COLOR_LABELS[c] || c}
            aria-pressed={color === c}
            onClick={() => setColor(c)}
            style={{
              width: 32,
              height: 32,
              borderRadius: 999,
              background: c,
              boxShadow: color === c ? "0 0 0 2px var(--card), 0 0 0 4px " + c : "none",
            }}
          />
        ))}
      </div>

      {err && (
        <div style={{ color: "var(--red)", fontSize: 13, padding: "0 18px 10px" }}>{err}</div>
      )}
    </Sheet>
  );
}
