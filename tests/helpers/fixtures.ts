import { PDFDocument, StandardFonts, rgb, degrees } from "pdf-lib";
import sharp from "sharp";

/** PDF nhiều trang có chữ và hình đơn giản, tạo bằng pdf-lib (không dùng dữ liệu giả cho kết quả). */
export async function makePdf(pages = 3, opts: { rotateText?: number } = {}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let p = 0; p < pages; p++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`De kiem tra Toan 12 - Trang ${p + 1}`, { x: 60, y: 780, size: 18, font });
    for (let i = 0; i < 25; i++) {
      page.drawText(`Cau ${i + 1}. Cho ham so y = x^3 - 3x + ${i}. Tim cuc tri cua ham so tren R.`, {
        x: 60, y: 740 - i * 26, size: 11, font, rotate: degrees(opts.rotateText ?? 0),
      });
    }
    page.drawLine({ start: { x: 400, y: 120 }, end: { x: 520, y: 60 }, thickness: 1, color: rgb(0, 0, 0) });
  }
  return Buffer.from(await doc.save());
}

/** Ảnh "trang văn bản" tổng hợp: các dòng ngang đậm, có thể xoay/làm mờ để kiểm thử phân tích chất lượng. */
export async function makeTextImage(opts: { rotate?: number; blur?: number; lowContrast?: boolean } = {}): Promise<Buffer> {
  const w = 1400;
  const h = 1900;
  const ink = opts.lowContrast ? "#b8b8b8" : "#111111";
  const bg = opts.lowContrast ? "#d6d6d6" : "#ffffff";
  let lines = "";
  for (let i = 0; i < 40; i++) {
    const y = 140 + i * 40;
    // mô phỏng chữ bằng các đoạn ngắn
    for (let x = 120; x < 1250; x += 60 + ((i * 7 + x) % 30)) {
      lines += `<rect x="${x}" y="${y}" width="${30 + ((x + i) % 25)}" height="14" fill="${ink}"/>`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${bg}"/>${lines}</svg>`;
  let img = sharp(Buffer.from(svg)).flatten({ background: bg });
  if (opts.rotate) img = img.rotate(opts.rotate, { background: bg });
  let out = await img.png().toBuffer();
  if (opts.blur) out = await sharp(out).blur(opts.blur).png().toBuffer();
  return out;
}

export async function makeJpeg(): Promise<Buffer> {
  return sharp(await makeTextImage()).jpeg({ quality: 85 }).toBuffer();
}
