import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const PREFIX = "enc:v1:";

function key(): Buffer {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("缺少 SUPABASE_SERVICE_ROLE_KEY，无法加解密集成凭据");
  return createHash("sha256").update(`lifeos-integration:${secret}`).digest();
}

/** AES-256-GCM，密钥由 service_role key 派生；数据库里不出现明文。 */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return (
    PREFIX +
    [iv, tag, data].map((b) => b.toString("base64url")).join(":")
  );
}

export function decryptSecret(payload: string): string {
  if (!payload.startsWith(PREFIX)) throw new Error("未知的凭据加密格式");
  const [iv, tag, data] = payload.slice(PREFIX.length).split(":");
  if (!iv || !tag || !data) throw new Error("凭据密文不完整");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key(),
    Buffer.from(iv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
