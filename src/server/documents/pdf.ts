import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * Tách trang PDF thành ảnh bằng Poppler (pdfinfo/pdftoppm).
 * Chạy bằng execFile (không qua shell), có timeout và giới hạn bộ nhớ đầu ra;
 * file được ghi vào thư mục tạm riêng và xóa ngay sau khi dùng.
 */
function run(cmd: string, args: string[], timeoutMs: number): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, killSignal: "SIGKILL" }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${cmd} lỗi: ${err.message}${stderr ? ` – ${String(stderr).slice(0, 500)}` : ""}`));
      else resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

async function withTempPdf<T>(pdf: Buffer, fn: (file: string, dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mx-pdf-"));
  const file = path.join(dir, "input.pdf");
  try {
    await fs.writeFile(file, pdf);
    return await fn(file, dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

export interface PdfInfo {
  pages: number;
  /** Kích thước từng trang theo point (1/72 inch). */
  pageSizes: { width: number; height: number }[];
  title?: string;
  producer?: string;
}

export async function pdfInfo(pdf: Buffer): Promise<PdfInfo> {
  return withTempPdf(pdf, async (file) => {
    const { stdout } = await run("pdfinfo", [file], 30_000);
    const map = new Map<string, string>();
    for (const line of stdout.split("\n")) {
      const i = line.indexOf(":");
      if (i > 0) map.set(line.slice(0, i).trim(), line.slice(i + 1).trim());
    }
    const pages = Number(map.get("Pages"));
    if (!Number.isInteger(pages) || pages < 1) throw new Error("Không đọc được số trang PDF");
    const { stdout: sizes } = await run("pdfinfo", ["-f", "1", "-l", String(pages), file], 60_000);
    const pageSizes: { width: number; height: number }[] = [];
    for (const m of sizes.matchAll(/^Page\s+(\d+)\s+size:\s+([\d.]+)\s+x\s+([\d.]+)\s+pts/gm)) {
      pageSizes[Number(m[1]) - 1] = { width: Number(m[2]), height: Number(m[3]) };
    }
    return { pages, pageSizes, title: map.get("Title") || undefined, producer: map.get("Producer") || undefined };
  });
}

const MAX_SIDE_PX = 4000;

/** DPI thực tế để cạnh dài nhất không vượt MAX_SIDE_PX (chống trang khổ lớn làm tràn bộ nhớ). */
export function effectiveDpi(dpi: number, size?: { width: number; height: number }): number {
  if (!size) return dpi;
  const maxPts = Math.max(size.width, size.height);
  return Math.max(36, Math.min(dpi, Math.floor((MAX_SIDE_PX * 72) / maxPts)));
}

/** Render một trang (đánh số từ 1) thành PNG. */
export async function renderPdfPage(pdf: Buffer, pageNumber: number, dpi: number): Promise<Buffer> {
  return withTempPdf(pdf, async (file, dir) => {
    const outBase = path.join(dir, "page");
    await run(
      "pdftoppm",
      ["-png", "-r", String(dpi), "-f", String(pageNumber), "-l", String(pageNumber), "-singlefile", file, outBase],
      120_000,
    );
    return fs.readFile(`${outBase}.png`);
  });
}
