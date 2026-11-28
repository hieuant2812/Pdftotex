/**
 * Trợ lý giải toán: giáo viên nhập một câu (TN/DS/TLN), lấy lời giải từ AI (gọi trực tiếp nếu đã cấu hình
 * model miễn phí như Gemini, hoặc chép-dán prompt sang công cụ AI bất kỳ), rồi kiểm tra lại đáp án bằng SymPy.
 * Kết quả chỉ để giáo viên tham khảo: không tự lưu vào ngân hàng, không tự duyệt.
 */
import { z } from "zod";
import { SOLVE_SYSTEM, readAnswer, solvePrompt } from "@/lib/solve-prompt";
import { type QKind, serializeQuestion } from "@/lib/trondethi";
import { ProviderError, estimateCostUsd, generate } from "../ai/providers";
import { config } from "../config";
import { withSystem, withUser } from "../db";
import { solveRoutes } from "../jobs/solve";
import { loadCatalog, prepareSolve, verdictFor } from "../repos/solve";
import { decryptSecret } from "../security/secret-box";

type User = { id: string; role: "teacher" | "admin" };
const ID = "Q1";

export const assistantInputSchema = z.object({
  kind: z.enum(["TN", "DS", "TLN"]),
  stem: z.string().trim().min(3).max(4000),
  options: z.array(z.string().trim().max(800)).max(4).default([]),
  items: z.array(z.string().trim().max(800)).max(4).default([]),
  grade: z.number().int().min(6).max(12).nullable().optional(),
});
export type AssistantInput = z.infer<typeof assistantInputSchema>;

export class AssistantError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function questionLatex(q: AssistantInput): string {
  if (q.kind === "TN" && (q.options.length !== 4 || q.options.some((o) => !o))) throw new AssistantError(400, "Câu trắc nghiệm cần đủ 4 phương án A, B, C, D.");
  if (q.kind === "DS" && (q.items.length !== 4 || q.items.some((o) => !o))) throw new AssistantError(400, "Câu đúng/sai cần đủ 4 ý a, b, c, d.");
  const s = serializeQuestion({
    kind: q.kind, id: ID, stem: q.stem, options: q.kind === "TN" ? q.options : undefined,
    items: q.kind === "DS" ? q.items.map((text) => ({ text, value: null })) : undefined, answer: null,
  }, "extract");
  if (!s) throw new AssistantError(400, "Chưa tạo được mã câu hỏi.");
  return s;
}

export async function assistantPrompt(user: User, q: AssistantInput) {
  const latex = questionLatex(q);
  const catalog = await withUser(user, (tx) => loadCatalog(tx, user.id, q.grade ?? null));
  return solvePrompt({ grade: q.grade ?? null, questions: [{ id: ID, kind: q.kind as QKind, latex }], catalog });
}

export interface AssistantResult {
  answer: string | null;
  answerLabel: string;
  level: string | null;
  dkey: string | null;
  newType: string | null;
  solution: string;
  verdict: { status: "passed" | "failed" | "inconclusive"; messages: string[]; checks: { item: string; spec: string; status: string; computed: string; expected: string; message: string }[] };
  issues: string[];
  /** Câu theo cú pháp trondethi kèm đáp án và lời giải, để giáo viên chép vào file. */
  latex: string | null;
  source: "ai" | "paste";
  model?: string;
}

/** Đọc kết quả (từ model hoặc giáo viên dán) và kiểm tra bằng SymPy. */
export async function checkAssistantOutput(q: AssistantInput, raw: string, source: "ai" | "paste", model?: string): Promise<AssistantResult> {
  questionLatex(q);
  const prepared = await prepareSolve(raw);
  const parsed = prepared.items.find((i) => i.id === ID) ?? prepared.items[0];
  if (!parsed) throw new AssistantError(422, prepared.issues.map((i) => i.message).join("; ") || "Không đọc được kết quả. Cần một lệnh \\giai[id=Q1,...]{...}.");
  const it = readAnswer(parsed, q.kind);
  const verdict = verdictFor(it, q.kind, prepared.checks);
  const answerLabel = q.kind === "TN" ? (it.tn === null ? "?" : "ABCD"[it.tn])
    : q.kind === "DS" ? (it.ds ? it.ds.map((v, i) => `${"abcd"[i]}) ${v === null ? "?" : v ? "Đúng" : "Sai"}`).join(", ") : "?")
    : it.tln ?? "?";
  const complete = q.kind === "TN" ? it.tn !== null : q.kind === "DS" ? !!it.ds && it.ds.every((v) => v !== null) : !!it.tln;
  const latex = complete
    ? serializeQuestion({
        kind: q.kind, level: it.level, stem: q.stem, options: q.kind === "TN" ? q.options : undefined, correctIndex: it.tn,
        items: q.kind === "DS" ? q.items.map((text, i) => ({ text, value: it.ds?.[i] ?? null })) : undefined, answer: it.tln, solution: it.solution,
      }, "bank")
    : null;
  return {
    answer: complete ? answerLabel : null, answerLabel, level: it.level, dkey: it.dkey, newType: it.newType, solution: it.solution,
    verdict: { status: verdict.status, messages: verdict.messages, checks: verdict.checks.map((c) => ({ item: c.item, spec: c.spec, status: c.status, computed: c.computed, expected: c.expected, message: c.message })) },
    issues: [...prepared.issues, ...it.issues].map((i) => i.message), latex, source, model,
  };
}

/** Gọi model đã cấu hình (ưu tiên tác vụ Giải toán, rồi OCR). Hết lượt ở mọi model thì báo để giáo viên chép-dán. */
export async function solveWithAi(user: User, q: AssistantInput): Promise<AssistantResult> {
  const prompt = await assistantPrompt(user, q);
  const routes = await withUser(user, (tx) => solveRoutes(tx, user.id));
  if (!routes.length) throw new AssistantError(409, "Chưa cấu hình model AI trong Cài đặt. Thầy/Cô dùng nút “Chép prompt” để giải bằng công cụ AI miễn phí rồi dán kết quả vào đây.");
  const errors: string[] = [];
  for (const r of routes) {
    const started = Date.now();
    try {
      const out = await generate(
        { provider: r.provider, apiKey: decryptSecret(r.api_key_encrypted, config().APP_ENCRYPTION_KEY), baseUrl: r.base_url },
        { model: r.model, system: SOLVE_SYSTEM, prompt, maxTokens: Math.max(r.max_tokens, 4096), temperature: Math.min(r.temperature, 0.3), timeoutMs: r.timeout_seconds * 1000 },
      );
      await usage(user.id, r, out.inputTokens, out.outputTokens, out.latencyMs, true, null);
      return await checkAssistantOutput(q, out.text, "ai", r.model);
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      await usage(user.id, r, 0, 0, Date.now() - started, false, e.message);
      errors.push(`${r.model}: ${e.rateLimited ? "hết lượt" : e.message.slice(0, 120)}`);
    }
  }
  throw new AssistantError(503, `Không gọi được model nào (${errors.join("; ")}). Thầy/Cô có thể chép prompt sang công cụ AI khác.`);
}

async function usage(ownerId: string, r: Awaited<ReturnType<typeof solveRoutes>>[number], inTok: number, outTok: number, latency: number, ok: boolean, error: string | null) {
  await withSystem((tx) =>
    tx.query(
      `INSERT INTO ai_usage_records (owner_id, provider_config_id, task, provider, model, input_tokens, output_tokens, cost_usd, latency_ms, success, error)
       VALUES ($1,$2,'math_reasoning',$3,$4,$5,$6,$7,$8,$9,$10)`,
      [ownerId, r.provider_config_id, r.provider, r.model, inTok, outTok, estimateCostUsd(inTok, outTok, r.input_cost_per_mtok, r.output_cost_per_mtok), latency, ok, error?.slice(0, 500) ?? null],
    ),
  );
}
