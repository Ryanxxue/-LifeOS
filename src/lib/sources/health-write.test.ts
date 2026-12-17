import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, HealthDay } from "@/lib/types";
import {
  chunkHealthRows,
  normalizeWriteSource,
  prepareHealthWriteRows,
  sourceRank,
  writeHealthRows,
} from "./health-write";

describe("normalizeWriteSource", () => {
  it("小写、限长、过滤非法字符、空值回退 api", () => {
    expect(normalizeWriteSource(" Garmin ")).toBe("garmin");
    expect(normalizeWriteSource("garmin+coros")).toBe("garmin+coros");
    expect(normalizeWriteSource("my source!")).toBe("mysource");
    expect(normalizeWriteSource("")).toBe("api");
    expect(normalizeWriteSource(null)).toBe("api");
    expect(normalizeWriteSource("x".repeat(50))).toHaveLength(32);
  });

  it("优先级顺序：manual > garmin > coros > 外部 api", () => {
    expect(sourceRank("manual")).toBeGreaterThan(sourceRank("garmin"));
    expect(sourceRank("garmin")).toBeGreaterThan(sourceRank("coros"));
    expect(sourceRank("coros")).toBeGreaterThan(sourceRank("apple-health"));
    expect(sourceRank(null)).toBe(sourceRank("api"));
  });
});

describe("prepareHealthWriteRows", () => {
  it("过滤非法日期、未知字段和非数字值", () => {
    const out = prepareHealthWriteRows([
      { day: "2026-12-14", source: "garmin", values: { hrv: 50, steps: 1000 } },
      { day: "bad-day", source: "garmin", values: { hrv: 50 } },
      { day: "2026-12-15", source: "garmin", values: {} },
      {
        day: "2026-12-16",
        source: "api",
        values: { hrv: Number.NaN, steps: null, bogus: 1 } as never,
      },
    ]);
    expect(out).toEqual([
      { day: "2026-12-14", source: "garmin", values: { hrv: 50, steps: 1000 } },
    ]);
  });

  it("同一天多行保持顺序，交给 SQL 按字段逐行合并", () => {
    const out = prepareHealthWriteRows([
      { day: "2026-12-14", source: "garmin", values: { hrv: 50 } },
      { day: "2026-12-14", source: "coros", values: { steps: 2000 } },
    ]);
    expect(out).toHaveLength(2);
    expect(out.map((r) => r.source)).toEqual(["garmin", "coros"]);
  });
});

describe("chunkHealthRows", () => {
  it("按 200 行分块", () => {
    const rows = Array.from({ length: 401 }, (_, i) => i);
    expect(chunkHealthRows(rows).map((c) => c.length)).toEqual([200, 200, 1]);
    expect(chunkHealthRows([1, 2, 3, 4, 5], 2).map((c) => c.length)).toEqual([2, 2, 1]);
  });
});

describe("writeHealthRows", () => {
  function fakeAdmin(
    handler: (
      fn: string,
      args: { p_owner_id: string; p_rows: unknown[] },
      call: number,
    ) => { data: unknown; error: { message: string } | null },
  ) {
    const calls: { fn: string; args: { p_owner_id: string; p_rows: unknown[] } }[] = [];
    const admin = {
      rpc: async (fn: string, args: { p_owner_id: string; p_rows: unknown[] }) => {
        calls.push({ fn, args });
        return handler(fn, args, calls.length);
      },
    } as unknown as SupabaseClient<Database>;
    return { admin, calls };
  }

  it("空输入不调用 RPC", async () => {
    const { admin, calls } = fakeAdmin(() => ({ data: [], error: null }));
    const r = await writeHealthRows(admin, "u1", []);
    expect(r).toEqual({ written: 0, errors: [], saved: [] });
    expect(calls).toHaveLength(0);
  });

  it("调用 merge_health_rows 并按块聚合结果", async () => {
    const { admin, calls } = fakeAdmin((fn, args) => {
      expect(fn).toBe("merge_health_rows");
      expect(args.p_owner_id).toBe("u1");
      return {
        data: args.p_rows.map((r) => ({ day: (r as { day: string }).day })) as HealthDay[],
        error: null,
      };
    });
    const rows = Array.from({ length: 3 }, (_, i) => ({
      day: `2026-12-1${i}`,
      source: "manual",
      values: { steps: i + 1 },
    }));
    const r = await writeHealthRows(admin, "u1", rows);
    expect(calls).toHaveLength(1);
    expect(r.written).toBe(3);
    expect(r.errors).toEqual([]);
    expect(r.saved.map((x) => x.day)).toEqual(["2026-12-10", "2026-12-11", "2026-12-12"]);
  });

  it("单块失败记录错误但不丢其他块", async () => {
    let n = 0;
    const { admin } = fakeAdmin((_fn, args, call) => {
      n += args.p_rows.length;
      if (call === 2) return { data: null, error: { message: "boom" } };
      return {
        data: args.p_rows.map((r) => ({ day: (r as { day: string }).day })),
        error: null,
      };
    });
    // 401 行 → 3 块（200/200/1），第二块失败，其余两块仍写入
    const rows = Array.from({ length: 401 }, (_, i) => ({
      day: "2026-12-14",
      source: "api",
      values: { steps: i },
    }));
    const r = await writeHealthRows(admin, "u1", rows);
    expect(n).toBe(401);
    expect(r.written).toBe(201);
    expect(r.errors).toEqual(["boom"]);
    expect(r.saved).toHaveLength(201);
  });
});
