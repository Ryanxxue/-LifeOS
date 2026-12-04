import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/types";

export interface WereadSecret {
  key: string;
  hint: string;
  last_sync?: string | null;
}

type Admin = SupabaseClient<Database>;

export async function readWereadSecret(admin: Admin, ownerId: string): Promise<WereadSecret | null> {
  const { data } = await admin
    .from("integration_secrets")
    .select("data")
    .eq("owner_id", ownerId)
    .eq("provider", "weread")
    .maybeSingle();
  if (!data?.data) return null;
  const secret = data.data as unknown as WereadSecret;
  return secret?.key ? secret : null;
}

export async function writeWereadSecret(
  admin: Admin,
  ownerId: string,
  secret: WereadSecret,
): Promise<void> {
  const { error } = await admin.from("integration_secrets").upsert(
    {
      owner_id: ownerId,
      provider: "weread",
      data: secret as unknown as Json,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "owner_id,provider" },
  );
  if (error) throw error;
}
