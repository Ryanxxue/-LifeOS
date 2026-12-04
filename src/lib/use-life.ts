"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { fetchLifeData } from "@/lib/data";
import type { LifeData } from "@/lib/types";
import { useUser } from "@/components/user-context";

export function lifeKey(userId: string) {
  return ["life", userId] as const;
}

export function useLifeData() {
  const user = useUser();
  return useQuery({
    queryKey: lifeKey(user.id),
    queryFn: () => fetchLifeData(createClient(), user.id),
    staleTime: 30_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

/** 用于乐观更新：只改缓存，不写库。 */
export function useLifeCache() {
  const user = useUser();
  const qc = useQueryClient();

  function patch(fn: (d: LifeData) => LifeData) {
    qc.setQueryData<LifeData>(lifeKey(user.id), (old) => (old ? fn(old) : old));
  }

  function invalidate() {
    return qc.invalidateQueries({ queryKey: lifeKey(user.id) });
  }

  return { user, qc, patch, invalidate };
}
