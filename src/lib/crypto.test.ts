import { afterEach, describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "./crypto";

const old = process.env.SUPABASE_SERVICE_ROLE_KEY;

afterEach(() => {
  process.env.SUPABASE_SERVICE_ROLE_KEY = old;
});

describe("integration secret encryption", () => {
  it("加密后可解密，且密文里没有明文", () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
    const plain = "garmin-personal-api-key-123";
    const enc = encryptSecret(plain);
    expect(enc.startsWith("enc:v1:")).toBe(true);
    expect(enc).not.toContain(plain);
    expect(decryptSecret(enc)).toBe(plain);
  });

  it("密文被篡改时解密失败", () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
    const enc = encryptSecret("secret");
    const tampered = enc.slice(0, -2) + (enc.endsWith("A") ? "B" : "A");
    expect(() => decryptSecret(tampered)).toThrow();
  });

  it("缺少 service role key 时拒绝加解密", () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(() => encryptSecret("x")).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
  });
});
