/**
 * Kiểm tra file tải lên dựa trên chữ ký nhị phân (magic bytes), không tin vào
 * phần mở rộng hay Content-Type do trình duyệt gửi.
 */
export type AllowedMime = "application/pdf" | "image/jpeg" | "image/png" | "image/webp";

export const EXT_BY_MIME: Record<AllowedMime, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const EXT_ALLOWED = new Set(["pdf", "jpg", "jpeg", "png", "webp"]);

export function sniffMime(buf: Buffer): AllowedMime | null {
  if (buf.length < 12) return null;
  // PDF: "%PDF-" có thể nằm trong 1024 byte đầu theo đặc tả
  const head = buf.subarray(0, 1024).toString("latin1");
  if (head.startsWith("%PDF-") || (head.indexOf("%PDF-") >= 0 && head.indexOf("%PDF-") < 1024)) return "application/pdf";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export interface FileCheckResult {
  ok: boolean;
  mime?: AllowedMime;
  error?: string;
}

export function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  // eslint-disable-next-line no-control-regex
  const cleaned = base.normalize("NFC").replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "_").trim();
  return (cleaned || "file").slice(0, 180);
}

export function checkUpload(filename: string, buf: Buffer, maxBytes: number): FileCheckResult {
  if (buf.length === 0) return { ok: false, error: `"${filename}" rỗng.` };
  if (buf.length > maxBytes) {
    return { ok: false, error: `"${filename}" vượt quá giới hạn ${Math.round(maxBytes / 1024 / 1024)} MB.` };
  }
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  if (!EXT_ALLOWED.has(ext)) return { ok: false, error: `"${filename}": chỉ hỗ trợ PDF, JPG, JPEG, PNG, WEBP.` };
  const mime = sniffMime(buf);
  if (!mime) return { ok: false, error: `"${filename}": nội dung file không phải PDF hoặc ảnh hợp lệ.` };
  const extMime: AllowedMime = ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  if (extMime !== mime) return { ok: false, error: `"${filename}": phần mở rộng không khớp với nội dung file.` };
  if (mime === "application/pdf") {
    const text = buf.toString("latin1");
    // Chặn PDF có JavaScript/hành động tự chạy/nhúng file. Server không thực thi các phần này,
    // nhưng chặn sớm để tránh lan truyền file độc hại qua hệ thống.
    const dangerous = [/\/JavaScript\b/, /\/JS\s*[(<]/, /\/Launch\b/, /\/EmbeddedFile\b/, /\/RichMedia\b/, /\/XFA\b/];
    for (const re of dangerous) {
      if (re.test(text)) return { ok: false, error: `"${filename}": PDF chứa thành phần thực thi hoặc nhúng (${re.source.replace(/\\/g, "")}), không được chấp nhận.` };
    }
    if (text.includes("/Encrypt")) return { ok: false, error: `"${filename}": PDF đang được mã hóa/đặt mật khẩu. Vui lòng gỡ mật khẩu trước khi tải lên.` };
  }
  return { ok: true, mime };
}
