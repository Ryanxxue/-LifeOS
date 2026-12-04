import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types";

/**
 * service_role 客户端，只能出现在服务端（Route Handler / Server Action）。
 * 它绕过 RLS：写入时必须自己带上 owner_id，且 owner_id 只能来自已验证的会话。
 */
export function createAdminClient(): SupabaseClient<Database> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error("缺少 SUPABASE_SERVICE_ROLE_KEY，集成功能无法使用");
  }
  return createSupabaseClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    key,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
