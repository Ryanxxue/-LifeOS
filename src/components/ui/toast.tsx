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

  const remove = useCallback((id: number) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.delete(id);
  }, []);

  const toast = useCallback(
    (msg: string, opts?: { undo?: () => void; ms?: number }) => {
      const id = seq++;
      const item: ToastItem = { id, msg, undo: opts?.undo, ms: opts?.ms ?? 3200 };
      setItems((prev) => [...prev.slice(-2), item]);
      timers.current.set(
        id,
        setTimeout(() => remove(id), item.ms),
      );
    },
    [remove],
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
          <div key={t.id} className="toast">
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
