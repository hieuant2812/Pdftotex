import sharp from "sharp";

/**
 * Phân tích chất lượng ảnh trang trước khi OCR:
 *  - Độ mờ: phương sai toán tử Laplace trên ảnh xám đã chuẩn hóa kích thước.
 *  - Độ tương phản: độ lệch chuẩn độ sáng và khoảng phân vị 5–95%.
 *  - Độ nghiêng: phương pháp projection profile – thử các góc, chọn góc làm
 *    histogram theo hàng của điểm mực có phương sai lớn nhất (dòng chữ thẳng hàng).
 * Các ngưỡng là heuristic; kết quả chỉ để cảnh báo, giáo viên quyết định.
 */
export interface PageQuality {
  blurScore: number;
  isBlurry: boolean;
  contrast: number;
  lowContrast: boolean;
  brightness: number;
  skewAngle: number; // độ nghiêng phát hiện được, dương = chữ nghiêng theo chiều kim đồng hồ; góc chỉnh = -skewAngle
  skewConfidence: number; // 0..1
  isSkewed: boolean;
  analyzedWidth: number;
}

export const QUALITY_THRESHOLDS = { blur: 60, contrast: 35, skewDeg: 0.6 };

const ANALYSIS_WIDTH = 1000;

async function grayscale(input: Buffer, width: number) {
  const { data, info } = await sharp(input, { limitInputPixels: 100_000_000 })
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize({ width, withoutEnlargement: false })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

export function laplacianVariance(data: Uint8Array | Buffer, w: number, h: number): number {
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = data[i - w] + data[i + w] + data[i - 1] + data[i + 1] - 4 * data[i];
      sum += v;
      sumSq += v * v;
      n++;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

/** Ước lượng góc nghiêng trong khoảng ±maxDeg. */
export function estimateSkew(data: Uint8Array | Buffer, w: number, h: number, maxDeg = 8, stepDeg = 0.2) {
  // Lấy các điểm mực (tối) – lấy mẫu để giới hạn chi phí.
  const xs: number[] = [];
  const ys: number[] = [];
  let dark = 0;
  for (let i = 0; i < data.length; i++) if (data[i] < 128) dark++;
  const stride = Math.max(1, Math.floor(dark / 60_000));
  let c = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[y * w + x] < 128 && c++ % stride === 0) {
        xs.push(x - w / 2);
        ys.push(y - h / 2);
      }
    }
  }
  if (xs.length < 200) return { angle: 0, confidence: 0 };
  const diag = Math.ceil(Math.hypot(w, h));
  const bins = new Float64Array(diag + 2);
  const scoreAt = (deg: number) => {
    const t = (deg * Math.PI) / 180;
    const s = Math.sin(t);
    const co = Math.cos(t);
    bins.fill(0);
    for (let k = 0; k < xs.length; k++) {
      const yr = ys[k] * co - xs[k] * s + diag / 2;
      bins[yr | 0]++;
    }
    let sq = 0;
    for (let k = 0; k < bins.length; k++) sq += bins[k] * bins[k];
    return sq;
  };
  let best = 0;
  let bestScore = -1;
  const scores: number[] = [];
  for (let d = -maxDeg; d <= maxDeg + 1e-9; d += stepDeg) {
    const sc = scoreAt(d);
    scores.push(sc);
    if (sc > bestScore) {
      bestScore = sc;
      best = d;
    }
  }
  // Tinh chỉnh quanh góc tốt nhất
  for (let d = best - stepDeg; d <= best + stepDeg + 1e-9; d += stepDeg / 5) {
    const sc = scoreAt(d);
    if (sc > bestScore) {
      bestScore = sc;
      best = d;
    }
  }
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  const confidence = Math.max(0, Math.min(1, (bestScore - mean) / (bestScore || 1) * 3));
  return { angle: Math.round(best * 100) / 100, confidence: Math.round(confidence * 100) / 100 };
}

export async function analyzePage(input: Buffer): Promise<PageQuality> {
  const g = await grayscale(input, ANALYSIS_WIDTH);
  const blurScore = laplacianVariance(g.data, g.width, g.height);

  const hist = new Array<number>(256).fill(0);
  let sum = 0;
  for (let i = 0; i < g.data.length; i++) {
    hist[g.data[i]]++;
    sum += g.data[i];
  }
  const n = g.data.length;
  const brightness = sum / n;
  let varSum = 0;
  for (let v = 0; v < 256; v++) varSum += hist[v] * (v - brightness) ** 2;
  const std = Math.sqrt(varSum / n);
  const pct = (p: number) => {
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= p * n) return v;
    }
    return 255;
  };
  const range = pct(0.95) - pct(0.05);
  // Trang đề chủ yếu là nền trắng, phân vị 5% đại diện cho mực.
  const contrast = Math.max(std, range * 0.5);
  const skew = estimateSkew(g.data, g.width, g.height);

  return {
    blurScore: Math.round(blurScore * 10) / 10,
    isBlurry: blurScore < QUALITY_THRESHOLDS.blur,
    contrast: Math.round(contrast * 10) / 10,
    lowContrast: contrast < QUALITY_THRESHOLDS.contrast,
    brightness: Math.round(brightness),
    skewAngle: skew.angle,
    skewConfidence: skew.confidence,
    isSkewed: Math.abs(skew.angle) >= QUALITY_THRESHOLDS.skewDeg && skew.confidence >= 0.2,
    analyzedWidth: g.width,
  };
}

/** Ảnh tăng cường độ tương phản (CLAHE + chuẩn hóa), dùng để xem và OCR ảnh chụp mờ nhạt. */
export async function enhanceContrast(input: Buffer): Promise<Buffer> {
  return sharp(input).grayscale().normalise({ lower: 2, upper: 98 }).clahe({ width: 64, height: 64, maxSlope: 3 }).webp({ quality: 88 }).toBuffer();
}

/** Áp dụng xoay 90° và chỉnh nghiêng góc nhỏ (nền trắng), trả về WebP. */
export async function applyOrientation(input: Buffer, rotation: number, skew: number): Promise<Buffer> {
  let img = sharp(input).flatten({ background: "#ffffff" });
  const total = rotation + skew;
  if (total !== 0) img = img.rotate(total, { background: "#ffffff" });
  return img.webp({ quality: 88 }).toBuffer();
}
