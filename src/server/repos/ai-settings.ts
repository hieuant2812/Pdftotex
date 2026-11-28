import { z } from "zod";
import { config } from "../config";
import type { Tx } from "../db";
import { AI_TASKS, maskKey, testConnection, validateBaseUrl, type ProviderId } from "../ai/providers";
import { decryptSecret, encryptSecret } from "../security/secret-box";
import { writeAudit } from "./audit";

export const providerCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  provider: z.enum(["anthropic", "openai", "google", "openai_compatible"]),
  apiKey: z.string().trim().min(8, "API key quá ngắn").max(500),
  baseUrl: z.string().trim().max(300).optional().nullable().transform((v) => v || null),
});

export const routeSaveSchema = z.object({
  task: z.enum(AI_TASKS.map((t) => t.id) as [string, ...string[]]),
  priority: z.number().int().min(0).max(5).default(0),
  providerConfigId: z.string().uuid(),
  model: z.string().trim().min(1).max(120),
  temperature: z.number().min(0).max(2).default(0),
  maxTokens: z.number().int().min(1).max(200_000).default(4096),
  timeoutSeconds: z.number().int().min(5).max(1800).default(120),
  maxRetries: z.number().int().min(0).max(10).default(2),
  inputCostPerMTok: z.number().min(0).max(10_000).default(0),
  outputCostPerMTok: z.number().min(0).max(10_000).default(0),
});

export interface ProviderConfigView {
  id: string;
  name: string;
  provider: ProviderId;
  base_url: string | null;
  api_key_last4: string;
  is_enabled: boolean;
  last_test_at: Date | null;
  last_test_ok: boolean | null;
  last_test_message: string | null;
}

/** Không bao giờ trả API key (kể cả bản mã hóa) về client. */
export async function listProviderConfigs(tx: Tx): Promise<ProviderConfigView[]> {
  const { rows } = await tx.query<ProviderConfigView>(
    `SELECT id, name, provider, base_url, api_key_last4, is_enabled, last_test_at, last_test_ok, last_test_message
       FROM ai_provider_configs WHERE deleted_at IS NULL ORDER BY created_at`,
  );
  return rows;
}

export async function createProviderConfig(tx: Tx, user: { id: string }, input: z.infer<typeof providerCreateSchema>) {
  const urlErr = validateBaseUrl(input.baseUrl);
  if (urlErr) throw new Error(urlErr);
  const key = config().APP_ENCRYPTION_KEY;
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO ai_provider_configs (owner_id, name, provider, base_url, api_key_encrypted, api_key_last4)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [user.id, input.name, input.provider, input.baseUrl, encryptSecret(input.apiKey, key), maskKey(input.apiKey)],
  );
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "ai_provider.create", entityType: "ai_provider_config", entityId: rows[0].id, details: { provider: input.provider, name: input.name } });
  return rows[0].id;
}

export async function deleteProviderConfig(tx: Tx, user: { id: string }, id: string) {
  const { rowCount } = await tx.query("UPDATE ai_provider_configs SET deleted_at = now(), is_enabled = false WHERE id = $1 AND deleted_at IS NULL", [id]);
  if (rowCount) {
    await tx.query("DELETE FROM ai_task_routes WHERE provider_config_id = $1", [id]);
    await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "ai_provider.delete", entityType: "ai_provider_config", entityId: id });
  }
  return (rowCount ?? 0) > 0;
}

export async function testProviderConfig(tx: Tx, user: { id: string }, id: string) {
  const { rows } = await tx.query<{ provider: ProviderId; base_url: string | null; api_key_encrypted: string }>(
    "SELECT provider, base_url, api_key_encrypted FROM ai_provider_configs WHERE id = $1 AND deleted_at IS NULL",
    [id],
  );
  if (!rows[0]) return null;
  const apiKey = decryptSecret(rows[0].api_key_encrypted, config().APP_ENCRYPTION_KEY);
  const result = await testConnection({ provider: rows[0].provider, apiKey, baseUrl: rows[0].base_url });
  await tx.query("UPDATE ai_provider_configs SET last_test_at = now(), last_test_ok = $2, last_test_message = $3 WHERE id = $1", [
    id,
    result.ok,
    result.message.slice(0, 500),
  ]);
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "ai_provider.test", entityType: "ai_provider_config", entityId: id, details: { ok: result.ok } });
  return result;
}

export async function listRoutes(tx: Tx) {
  const { rows } = await tx.query(
    `SELECT r.id, r.task, r.priority, r.provider_config_id, c.name AS provider_name, c.provider, r.model, r.temperature, r.max_tokens,
            r.timeout_seconds, r.max_retries, r.input_cost_per_mtok::float AS input_cost_per_mtok, r.output_cost_per_mtok::float AS output_cost_per_mtok
       FROM ai_task_routes r JOIN ai_provider_configs c ON c.id = r.provider_config_id
      WHERE c.deleted_at IS NULL ORDER BY r.task, r.priority`,
  );
  return rows;
}

export async function saveRoute(tx: Tx, user: { id: string }, input: z.infer<typeof routeSaveSchema>) {
  const cfg = await tx.query("SELECT 1 FROM ai_provider_configs WHERE id = $1 AND deleted_at IS NULL", [input.providerConfigId]);
  if (!cfg.rowCount) throw new Error("Không tìm thấy cấu hình nhà cung cấp");
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO ai_task_routes (owner_id, task, priority, provider_config_id, model, temperature, max_tokens, timeout_seconds,
                                 max_retries, input_cost_per_mtok, output_cost_per_mtok)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (owner_id, task, priority) DO UPDATE SET provider_config_id = EXCLUDED.provider_config_id, model = EXCLUDED.model,
       temperature = EXCLUDED.temperature, max_tokens = EXCLUDED.max_tokens, timeout_seconds = EXCLUDED.timeout_seconds,
       max_retries = EXCLUDED.max_retries, input_cost_per_mtok = EXCLUDED.input_cost_per_mtok, output_cost_per_mtok = EXCLUDED.output_cost_per_mtok
     RETURNING id`,
    [user.id, input.task, input.priority, input.providerConfigId, input.model, input.temperature, input.maxTokens,
      input.timeoutSeconds, input.maxRetries, input.inputCostPerMTok, input.outputCostPerMTok],
  );
  // Nối chuỗi fallback: route priority p trỏ tới route priority p+1 nếu có.
  await tx.query(
    `UPDATE ai_task_routes r SET fallback_route_id = (
        SELECT n.id FROM ai_task_routes n WHERE n.owner_id = r.owner_id AND n.task = r.task AND n.priority > r.priority
         ORDER BY n.priority LIMIT 1)
      WHERE r.owner_id = $1 AND r.task = $2`,
    [user.id, input.task],
  );
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "ai_route.save", entityType: "ai_task_route", entityId: rows[0].id, details: { task: input.task, model: input.model, priority: input.priority } });
  return rows[0].id;
}

export async function deleteRoute(tx: Tx, id: string) {
  const { rowCount } = await tx.query("DELETE FROM ai_task_routes WHERE id = $1", [id]);
  return (rowCount ?? 0) > 0;
}
