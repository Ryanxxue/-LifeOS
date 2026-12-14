/** 合并多个 AbortSignal；任一触发就取消。 */
export function anySignal(
  signals: (AbortSignal | undefined | null)[],
): AbortSignal | undefined {
  const list = signals.filter(Boolean) as AbortSignal[];
  if (!list.length) return undefined;
  if (list.length === 1) return list[0];

  const any = (AbortSignal as unknown as { any?: (s: AbortSignal[]) => AbortSignal }).any;
  if (typeof any === "function") return any(list);

  const controller = new AbortController();
  const abort = () => controller.abort();
  for (const signal of list) {
    if (signal.aborted) {
      controller.abort();
      break;
    }
    signal.addEventListener("abort", abort, { once: true });
  }
  return controller.signal;
}
