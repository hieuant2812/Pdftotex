/**
 * AI Provider Manager – lớp trừu tượng nhà cung cấp AI.
 * Mỗi tác vụ (OCR, giải toán, phân loại, sinh TikZ, review TikZ, sửa LaTeX, biên tập) được định tuyến
 * tới một cấu hình provider + model riêng (bảng ai_task_routes), có route dự phòng (fallback).
 * Thay nhà cung cấp chỉ cần thêm một ProviderAdapter, không phải sửa pipeline.
 *
 * Phase 1: chỉ triển khai kiểm tra kết nối (liệt kê model). Gọi sinh nội dung (generate) có
 * giao diện chung ở đây nhưng được dùng từ Phase 2; chưa kiểm thử với API key thật.
 */
export type ProviderId = "anthropic" | "openai" | "google" | "openai_compatible";
export type AiTask = "ocr" | "math_reasoning" | "classification" | "tikz_generation" | "tikz_review" | "latex_repair" | "editing";

export const AI_TASKS: { id: AiTask; label: string; hint: string }[] = [
  { id: "ocr", label: "OCR & nhận diện công thức", hint: "Cần model có khả năng đọc ảnh (vision)." },
  { id: "math_reasoning", label: "Giải toán", hint: "Ưu tiên model suy luận mạnh; kết quả luôn được kiểm tra bằng công cụ (SymPy) ở Phase 3." },
  { id: "classification", label: "Phân loại mức độ NB/TH/VD/VDC", hint: "Có thể dùng model nhỏ hơn để giảm chi phí." },
  { id: "tikz_generation", label: "Sinh hình TikZ/PGFPlots", hint: "Model mạnh về mã nguồn và hình học." },
  { id: "tikz_review", label: "Kiểm tra hình TikZ", hint: "Nên khác model sinh hình để có góc nhìn độc lập hơn." },
  { id: "latex_repair", label: "Sửa lỗi LaTeX", hint: "Đọc log biên dịch và đề xuất sửa." },
  { id: "editing", label: "Biên tập nội dung", hint: "Chuẩn hóa trình bày, không đổi số liệu." },
];

export const PROVIDERS: { id: ProviderId; label: string; defaultBaseUrl: string; modelHint: string }[] = [
  { id: "anthropic", label: "Anthropic (Claude)", defaultBaseUrl: "https://api.anthropic.com", modelHint: "claude-opus-5-5, claude-sonnet-5-5, claude-haiku-5-5" },
  { id: "openai", label: "OpenAI", defaultBaseUrl: "https://api.openai.com/v1", modelHint: "Tên model theo tài khoản OpenAI" },
  { id: "google", label: "Google Gemini", defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta", modelHint: "Tên model Gemini" },
  { id: "openai_compatible", label: "Tương thích OpenAI (tự host, OpenRouter...)", defaultBaseUrl: "", modelHint: "Theo máy chủ" },
];

export interface ProviderCredentials {
  provider: ProviderId;
  apiKey: string;
  baseUrl?: string | null;
}

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
  models?: string[];
  latencyMs: number;
}

export interface GenerateRequest {
  model: string;
  system?: string;
  prompt: string;
  images?: { mime: string; base64: string }[];
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
}

export interface GenerateResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

interface ProviderAdapter {
  listModels(c: ProviderCredentials, signal: AbortSignal): Promise<string[]>;
}

const base = (c: ProviderCredentials, fallback: string) => (c.baseUrl || fallback).replace(/\/$/, "");

async function getJson(url: string, headers: Record<string, string>, signal: AbortSignal) {
  const res = await fetch(url, { headers, signal });
  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 300);
    try {
      const j = JSON.parse(text);
      detail = j?.error?.message ?? j?.message ?? detail;
    } catch {
      /* giữ nguyên */
    }
    throw new Error(`HTTP ${res.status}: ${detail}`);
  }
  return JSON.parse(text);
}

const adapters: Record<ProviderId, ProviderAdapter> = {
  anthropic: {
    async listModels(c, signal) {
      const j = await getJson(`${base(c, "https://api.anthropic.com")}/v1/models?limit=100`, {
        "x-api-key": c.apiKey,
        "anthropic-version": "2023-06-01",
      }, signal);
      return (j.data ?? []).map((m: { id: string }) => m.id);
    },
  },
  openai: {
    async listModels(c, signal) {
      const j = await getJson(`${base(c, "https://api.openai.com/v1")}/models`, { Authorization: `Bearer ${c.apiKey}` }, signal);
      return (j.data ?? []).map((m: { id: string }) => m.id);
    },
  },
  openai_compatible: {
    async listModels(c, signal) {
      if (!c.baseUrl) throw new Error("Cần nhập Base URL cho máy chủ tương thích OpenAI");
      const j = await getJson(`${base(c, "")}/models`, { Authorization: `Bearer ${c.apiKey}` }, signal);
      return (j.data ?? []).map((m: { id: string }) => m.id);
    },
  },
  google: {
    async listModels(c, signal) {
      const j = await getJson(`${base(c, "https://generativelanguage.googleapis.com/v1beta")}/models?pageSize=200`, {
        "x-goog-api-key": c.apiKey,
      }, signal);
      return (j.models ?? []).map((m: { name: string }) => m.name.replace(/^models\//, ""));
    },
  },
};

export function validateBaseUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "Base URL không hợp lệ";
  }
  if (u.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && u.protocol === "http:")) return "Base URL phải dùng HTTPS";
  // Chống SSRF cơ bản tới mạng nội bộ khi chạy production.
  if (process.env.NODE_ENV === "production" && /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1)/.test(u.hostname)) {
    return "Không cho phép địa chỉ mạng nội bộ";
  }
  return null;
}

export async function testConnection(c: ProviderCredentials, timeoutMs = 15_000): Promise<ConnectionTestResult> {
  const started = Date.now();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const models = await adapters[c.provider].listModels(c, ctrl.signal);
    return { ok: true, message: `Kết nối thành công, ${models.length} model khả dụng.`, models: models.slice(0, 200), latencyMs: Date.now() - started };
  } catch (e) {
    const msg = (e as Error).name === "AbortError" ? "Hết thời gian chờ" : (e as Error).message;
    return { ok: false, message: `Kết nối thất bại: ${msg}`, latencyMs: Date.now() - started };
  } finally {
    clearTimeout(t);
  }
}

export function estimateCostUsd(inputTokens: number, outputTokens: number, inPerM: number, outPerM: number) {
  return (inputTokens * inPerM + outputTokens * outPerM) / 1_000_000;
}

export const maskKey = (key: string) => key.slice(-4);
