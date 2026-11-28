/**
 * AI Provider Manager – lớp trừu tượng nhà cung cấp AI.
 * Mỗi tác vụ (OCR, giải toán, phân loại, sinh TikZ, review TikZ, sửa LaTeX, biên tập) được định tuyến
 * tới một cấu hình provider + model riêng (bảng ai_task_routes), có route dự phòng (fallback).
 * Thay nhà cung cấp chỉ cần thêm một ProviderAdapter, không phải sửa pipeline.
 *
 * Phase 1: kiểm tra kết nối (liệt kê model). Phase 2: generate (văn bản + ảnh) cho cả 4 loại provider.
 * Đã kiểm thử với máy chủ giả lập theo đúng định dạng API; CHƯA kiểm thử với API key thật.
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
  { id: "google", label: "Google Gemini (có gói miễn phí)", defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta", modelHint: "Tạo key miễn phí tại aistudio.google.com; bấm Kiểm tra để xem danh sách model, chọn bản Flash cho OCR" },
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
  /** Model dừng vì hết max_tokens: kết quả có thể thiếu câu cuối. */
  truncated: boolean;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

interface ProviderAdapter {
  listModels(c: ProviderCredentials, signal: AbortSignal): Promise<string[]>;
  generate(c: ProviderCredentials, r: GenerateRequest, signal: AbortSignal): Promise<Omit<GenerateResult, "latencyMs">>;
}

/** Lỗi HTTP từ nhà cung cấp. rateLimited: hết lượt (429); daily: hết hạn mức trong ngày (không chờ được). */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly rateLimited = false,
    readonly daily = false,
    readonly retryAfterMs: number | null = null,
  ) {
    super(message);
  }
}

function parseRetryAfter(res: Response, body: unknown): number | null {
  const h = res.headers.get("retry-after");
  if (h && /^\d+(\.\d+)?$/.test(h)) return Math.round(Number(h) * 1000);
  // Gemini: error.details[].retryDelay = "31s"
  const details = (body as { error?: { details?: { retryDelay?: string }[] } })?.error?.details ?? [];
  for (const d of details) {
    const m = /^(\d+(?:\.\d+)?)s$/.exec(d?.retryDelay ?? "");
    if (m) return Math.round(Number(m[1]) * 1000);
  }
  return null;
}

async function postJson(url: string, headers: Record<string, string>, payload: unknown, signal: AbortSignal) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(payload), signal });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    /* không phải JSON */
  }
  if (!res.ok) {
    const b = body as { error?: { message?: string; status?: string } | string; message?: string } | null;
    const detail = (typeof b?.error === "object" ? b.error?.message : b?.error) ?? b?.message ?? text.slice(0, 300);
    const rateLimited = res.status === 429 || (typeof b?.error === "object" && b.error?.status === "RESOURCE_EXHAUSTED");
    const daily = rateLimited && /per ?day|PerDay|daily/i.test(text);
    throw new ProviderError(`HTTP ${res.status}: ${detail}`, res.status, rateLimited, daily, parseRetryAfter(res, body));
  }
  return body as Record<string, unknown>;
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
    async generate(c, r, signal) {
      const content: unknown[] = (r.images ?? []).map((im) => ({ type: "image", source: { type: "base64", media_type: im.mime, data: im.base64 } }));
      content.push({ type: "text", text: r.prompt });
      const j = (await postJson(`${base(c, "https://api.anthropic.com")}/v1/messages`, { "x-api-key": c.apiKey, "anthropic-version": "2023-06-01" }, {
        model: r.model, max_tokens: r.maxTokens, temperature: r.temperature, ...(r.system ? { system: r.system } : {}),
        messages: [{ role: "user", content }],
      }, signal)) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number }; stop_reason?: string };
      return {
        text: (j.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join(""),
        inputTokens: j.usage?.input_tokens ?? 0, outputTokens: j.usage?.output_tokens ?? 0,
        truncated: j.stop_reason === "max_tokens",
      };
    },
  },
  openai: {
    async listModels(c, signal) {
      const j = await getJson(`${base(c, "https://api.openai.com/v1")}/models`, { Authorization: `Bearer ${c.apiKey}` }, signal);
      return (j.data ?? []).map((m: { id: string }) => m.id);
    },
    generate: (c, r, signal) => openAiChat(base(c, "https://api.openai.com/v1"), c.apiKey, r, signal),
  },
  openai_compatible: {
    async listModels(c, signal) {
      if (!c.baseUrl) throw new Error("Cần nhập Base URL cho máy chủ tương thích OpenAI");
      const j = await getJson(`${base(c, "")}/models`, { Authorization: `Bearer ${c.apiKey}` }, signal);
      return (j.data ?? []).map((m: { id: string }) => m.id);
    },
    generate(c, r, signal) {
      if (!c.baseUrl) throw new Error("Cần nhập Base URL cho máy chủ tương thích OpenAI");
      return openAiChat(base(c, ""), c.apiKey, r, signal);
    },
  },
  google: {
    async listModels(c, signal) {
      const j = await getJson(`${base(c, "https://generativelanguage.googleapis.com/v1beta")}/models?pageSize=200`, {
        "x-goog-api-key": c.apiKey,
      }, signal);
      return (j.models ?? []).map((m: { name: string }) => m.name.replace(/^models\//, ""));
    },
    async generate(c, r, signal) {
      const parts: unknown[] = [{ text: r.prompt }, ...(r.images ?? []).map((im) => ({ inline_data: { mime_type: im.mime, data: im.base64 } }))];
      const model = encodeURIComponent(r.model.replace(/^models\//, ""));
      const j = (await postJson(`${base(c, "https://generativelanguage.googleapis.com/v1beta")}/models/${model}:generateContent`, { "x-goog-api-key": c.apiKey }, {
        ...(r.system ? { systemInstruction: { parts: [{ text: r.system }] } } : {}),
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: r.temperature, maxOutputTokens: r.maxTokens },
      }, signal)) as {
        candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        promptFeedback?: { blockReason?: string };
      };
      if (j.promptFeedback?.blockReason) throw new ProviderError(`Gemini từ chối nội dung: ${j.promptFeedback.blockReason}`, 400);
      const cand = j.candidates?.[0];
      return {
        text: (cand?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join(""),
        inputTokens: j.usageMetadata?.promptTokenCount ?? 0, outputTokens: j.usageMetadata?.candidatesTokenCount ?? 0,
        truncated: cand?.finishReason === "MAX_TOKENS",
      };
    },
  },
};

async function openAiChat(baseUrl: string, apiKey: string, r: GenerateRequest, signal: AbortSignal) {
  const content: unknown[] = [{ type: "text", text: r.prompt }, ...(r.images ?? []).map((im) => ({ type: "image_url", image_url: { url: `data:${im.mime};base64,${im.base64}` } }))];
  const messages: unknown[] = [];
  if (r.system) messages.push({ role: "system", content: r.system });
  messages.push({ role: "user", content });
  const j = (await postJson(`${baseUrl}/chat/completions`, { Authorization: `Bearer ${apiKey}` }, {
    model: r.model, messages, max_tokens: r.maxTokens, temperature: r.temperature,
  }, signal)) as { choices?: { message?: { content?: string }; finish_reason?: string }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  return {
    text: j.choices?.[0]?.message?.content ?? "",
    inputTokens: j.usage?.prompt_tokens ?? 0, outputTokens: j.usage?.completion_tokens ?? 0,
    truncated: j.choices?.[0]?.finish_reason === "length",
  };
}

/** Gọi model sinh nội dung, có timeout. Ném ProviderError khi nhà cung cấp trả lỗi. */
export async function generate(c: ProviderCredentials, r: GenerateRequest): Promise<GenerateResult> {
  const started = Date.now();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), r.timeoutMs);
  try {
    const out = await adapters[c.provider].generate(c, r, ctrl.signal);
    return { ...out, latencyMs: Date.now() - started };
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new ProviderError(`Hết thời gian chờ (${Math.round(r.timeoutMs / 1000)} giây)`, 0);
    throw e;
  } finally {
    clearTimeout(t);
  }
}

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
