import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Mã hóa AES-256-GCM cho dữ liệu nhạy cảm (API key của nhà cung cấp AI).
 * Định dạng: v1:<iv b64>:<tag b64>:<ciphertext b64>
 */
function keyFrom(secret: string | undefined): Buffer {
  if (!secret || secret.length < 32) {
    throw new Error("APP_ENCRYPTION_KEY phải có ít nhất 32 ký tự (khuyến nghị: openssl rand -base64 48).");
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

export function encryptSecret(plain: string, secret: string | undefined): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), ct.toString("base64")].join(":");
}

export function decryptSecret(box: string, secret: string | undefined): string {
  const [v, ivB64, tagB64, ctB64] = box.split(":");
  if (v !== "v1" || !ivB64 || !tagB64 || ctB64 === undefined) throw new Error("Dữ liệu mã hóa không hợp lệ");
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(secret), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64")), decipher.final()]).toString("utf8");
}
