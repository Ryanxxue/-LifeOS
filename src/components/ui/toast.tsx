"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

type ToastItem = { id: number; msg: string; undo?: () => void; ms: number };

const ToastCtx = createContext<{
  toast: (msg: string, opts?: { undo?: () => void; ms?: number }) => void;
} | null>(null);

let seq = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const ends = useRef<Map<number, number>>(new Map());
  const left = useRef<Map<number, number>>(new Map());

  const remove = useCallback((id: number) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.delete(id);
    ends.current.delete(id);
    left.current.delete(id);
  }, []);

  const arm = useCallback(
    (id: number, ms: number) => {
      const old = timers.current.get(id);
      if (old) clearTimeout(old);
      left.current.set(id, ms);
      ends.current.set(id, Date.now() + ms);
      timers.current.set(
        id,
        setTimeout(() => remove(id), ms),
      );
    },
    [remove],
  );

  const pause = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.delete(id);
    const end = ends.current.get(id);
    if (end) left.current.set(id, Math.max(0, end - Date.now()));
  }, []);

  const resume = useCallback(
    (id: number) => {
      if (timers.current.has(id)) return;
      const ms = left.current.get(id) ?? 0;
      if (ms > 0) arm(id, ms);
    },
    [arm],
  );

  const toast = useCallback(
    (msg: string, opts?: { undo?: () => void; ms?: number }) => {
      const id = seq++;
      // 带撤销的提示默认停留更久，方便移动端读完再点
      const ms = opts?.ms ?? (opts?.undo ? 5600 : 3200);
      const item: ToastItem = { id, msg, undo: opts?.undo, ms };
      setItems((prev) => [...prev.slice(-2), item]);
      arm(id, ms);
    },
    [arm],
  );

  useEffect(() => {
    const map = timers.current;
    return () => {
      map.forEach((t) => clearTimeout(t));
    };
  }, []);

  return (
    <ToastCtx.Provider value={{ toast }}>
      {children}
      <div className="toast-wrap" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            className="toast"
            onPointerEnter={() => pause(t.id)}
            onPointerLeave={(e) => {
              if (!e.currentTarget.contains(document.activeElement)) resume(t.id);
            }}
            onFocusCapture={() => pause(t.id)}
            onBlurCapture={(e) => {
              if (!e.currentTarget.matches(":hover")) resume(t.id);
            }}
          >
            <span className="grow">{t.msg}</span>
            {t.undo && (
              <button
                onClick={() => {
                  t.undo?.();
                  remove(t.id);
                }}
              >
                撤销
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error("useToast 必须在 ToastProvider 内使用");
  return ctx.toast;
}
