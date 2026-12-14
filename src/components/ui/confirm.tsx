"use client";

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { Sheet } from "./sheet";

interface ConfirmOptions {
  title: string;
  body?: string;
  okText?: string;
  cancelText?: string;
  danger?: boolean;
}

type Resolver = (ok: boolean) => void;

const Ctx = createContext<((opts: ConfirmOptions) => Promise<boolean>) | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{
    opts: ConfirmOptions;
    resolve: Resolver;
  } | null>(null);

  const confirm = useCallback(
    (opts: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setState({ opts, resolve });
      }),
    [],
  );

  function close(ok: boolean) {
    state?.resolve(ok);
    setState(null);
  }

  return (
    <Ctx.Provider value={confirm}>
      {children}
      <Sheet
        open={Boolean(state)}
        onClose={() => close(false)}
        title={state?.opts.title || ""}
      >
        {state?.opts.body && (
          <p className="sheet-note" style={{ fontSize: 14, padding: "2px 18px 10px" }}>
            {state.opts.body}
          </p>
        )}
        <div className="sheet-actions">
          <button className="btn" autoFocus onClick={() => close(false)}>
            {state?.opts.cancelText || "取消"}
          </button>
          <button
            className={"btn primary" + (state?.opts.danger ? " danger" : "")}
            style={
              state?.opts.danger
                ? { background: "var(--red)", color: "#fff" }
                : undefined
            }
            onClick={() => close(true)}
          >
            {state?.opts.okText || "确定"}
          </button>
        </div>
      </Sheet>
    </Ctx.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useConfirm 必须在 ConfirmProvider 内使用");
  return ctx;
}
