import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "Thiếu DATABASE_URL"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  APP_ENCRYPTION_KEY: z.string().optional(),
  STORAGE_DRIVER: z.enum(["local", "supabase"]).default("local"),
  STORAGE_LOCAL_DIR: z.string().default("./storage-data"),
  SUPABASE_URL: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_STORAGE_BUCKET: z.string().default("mathexam"),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(50),
  MAX_FILES_PER_UPLOAD: z.coerce.number().int().positive().default(20),
  MAX_PDF_PAGES: z.coerce.number().int().positive().default(60),
  /** Python có cài sympy, dùng cho bộ kiểm tra toán (tools/mathcheck/check.py). */
  MATHCHECK_PYTHON: z.string().default("./.venv-mathcheck/bin/python"),
  PAGE_RENDER_DPI: z.coerce.number().int().min(72).max(400).default(170),
  ALLOW_REGISTRATION: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  SESSION_DAYS: z.coerce.number().int().positive().default(30),
  WORKER_POLL_MS: z.coerce.number().int().positive().default(1500),
});

export type AppConfig = z.infer<typeof schema>;

let cached: AppConfig | null = null;

export function config(): AppConfig {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error("Cấu hình môi trường không hợp lệ: " + parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
    }
    cached = parsed.data;
  }
  return cached;
}

/** Chỉ dùng trong test. */
export function resetConfigCache() {
  cached = null;
}
