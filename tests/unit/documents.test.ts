import { describe, expect, it } from "vitest";
import { analyzePage, enhanceContrast } from "@/server/documents/image-quality";
import { effectiveDpi, pdfInfo, renderPdfPage } from "@/server/documents/pdf";
import { checkUpload, sanitizeFilename, sniffMime } from "@/server/documents/validate";
import sharp from "sharp";
import { makeJpeg, makePdf, makeTextImage } from "../helpers/fixtures";

const MB = 1024 * 1024;

describe("Kiểm tra file tải lên", () => {
  it("nhận diện đúng PDF/JPEG/PNG/WEBP theo magic bytes", async () => {
    expect(sniffMime(await makePdf(1))).toBe("application/pdf");
    expect(sniffMime(await makeJpeg())).toBe("image/jpeg");
    const png = await makeTextImage();
    expect(sniffMime(png)).toBe("image/png");
    expect(sniffMime(await sharp(png).webp().toBuffer())).toBe("image/webp");
  });

  it("từ chối file thực thi đổi đuôi thành .pdf", () => {
    const exe = Buffer.concat([Buffer.from("MZ\x90\x00"), Buffer.alloc(100)]);
    expect(checkUpload("de-thi.pdf", exe, 50 * MB).ok).toBe(false);
  });

  it("từ chối khi đuôi không khớp nội dung", async () => {
    const r = checkUpload("anh.png", await makeJpeg(), 50 * MB);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/không khớp/);
  });

  it("từ chối PDF chứa JavaScript", () => {
    const evil = Buffer.from("%PDF-1.7\n1 0 obj << /Type /Catalog /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >> endobj\n%%EOF");
    const r = checkUpload("de.pdf", evil, 50 * MB);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/thực thi/);
  });

  it("từ chối file quá dung lượng, file rỗng, định dạng khác", async () => {
    expect(checkUpload("a.pdf", Buffer.alloc(0), MB).ok).toBe(false);
    expect(checkUpload("a.pdf", await makePdf(1), 10).ok).toBe(false);
    expect(checkUpload("a.docx", Buffer.from("PK\x03\x04aaaaaaaaaaaa"), MB).ok).toBe(false);
  });

  it("chấp nhận PDF hợp lệ", async () => {
    expect(checkUpload("De Toan 12.pdf", await makePdf(2), 50 * MB)).toEqual({ ok: true, mime: "application/pdf" });
  });

  it("làm sạch tên file (path traversal, ký tự điều khiển)", () => {
    expect(sanitizeFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFilename("C:\\Users\\a\\Đề <1>.pdf")).toBe("Đề _1_.pdf");
  });
});

describe("Tách trang PDF bằng Poppler", () => {
  it("đọc số trang và kích thước", async () => {
    const info = await pdfInfo(await makePdf(3));
    expect(info.pages).toBe(3);
    expect(info.pageSizes[0].width).toBeCloseTo(595, 0);
    expect(info.pageSizes[2].height).toBeCloseTo(842, 0);
  });

  it("render trang thành PNG đúng DPI", async () => {
    const png = await renderPdfPage(await makePdf(2), 2, 100);
    const meta = await sharp(png).metadata();
    expect(meta.format).toBe("png");
    expect(Math.abs((meta.width ?? 0) - (595 * 100) / 72)).toBeLessThanOrEqual(1);
  });

  it("giảm DPI cho trang khổ lớn để không vượt 4000px", () => {
    expect(effectiveDpi(170, { width: 595, height: 842 })).toBe(170);
    expect(effectiveDpi(170, { width: 2384, height: 3370 })).toBeLessThan(90);
  });

  it("báo lỗi với PDF hỏng", async () => {
    await expect(pdfInfo(Buffer.from("%PDF-1.4 hong"))).rejects.toThrow();
  });
});

describe("Phân tích chất lượng ảnh", () => {
  it("ảnh rõ: không mờ, đủ tương phản, không nghiêng", async () => {
    const q = await analyzePage(await makeTextImage());
    expect(q.isBlurry).toBe(false);
    expect(q.lowContrast).toBe(false);
    expect(Math.abs(q.skewAngle)).toBeLessThan(0.4);
    expect(q.isSkewed).toBe(false);
  });

  it("phát hiện ảnh mờ", async () => {
    const sharpQ = await analyzePage(await makeTextImage());
    const blurQ = await analyzePage(await makeTextImage({ blur: 6 }));
    expect(blurQ.blurScore).toBeLessThan(sharpQ.blurScore / 4);
    expect(blurQ.isBlurry).toBe(true);
  });

  it("phát hiện độ tương phản thấp và tăng tương phản cải thiện chỉ số", async () => {
    const low = await makeTextImage({ lowContrast: true });
    const q = await analyzePage(low);
    expect(q.lowContrast).toBe(true);
    const q2 = await analyzePage(await enhanceContrast(low));
    expect(q2.contrast).toBeGreaterThan(q.contrast * 2);
  });

  it.each([3, -2.5, 5])("ước lượng góc nghiêng %f° (sai số ≤ 0.5°)", async (deg) => {
    const q = await analyzePage(await makeTextImage({ rotate: deg }));
    expect(Math.abs(q.skewAngle - deg)).toBeLessThanOrEqual(0.5);
    expect(q.isSkewed).toBe(true);
  });
});
