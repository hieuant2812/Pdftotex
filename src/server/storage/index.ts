import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../config";

/**
 * Lớp trừu tượng object storage. File gốc và ảnh trang KHÔNG lưu trong database,
 * database chỉ giữ storage_key và metadata.
 */
export interface ObjectStorage {
  readonly driver: string;
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<void>;
}

const KEY_RE = /^[a-zA-Z0-9][a-zA-Z0-9/_.-]{0,400}$/;

export function assertSafeKey(key: string) {
  if (!KEY_RE.test(key) || key.includes("..") || key.includes("//")) {
    throw new Error(`Storage key không hợp lệ: ${key}`);
  }
}

export class LocalDiskStorage implements ObjectStorage {
  readonly driver = "local";
  private root: string;
  constructor(root: string) {
    this.root = path.resolve(root);
  }
  private resolve(key: string) {
    assertSafeKey(key);
    const p = path.resolve(this.root, key);
    if (!p.startsWith(this.root + path.sep)) throw new Error("Storage key vượt khỏi thư mục lưu trữ");
    return p;
  }
  async put(key: string, data: Buffer) {
    const p = this.resolve(key);
    await fs.mkdir(path.dirname(p), { recursive: true });
    const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, data, { mode: 0o640 });
    await fs.rename(tmp, p); // ghi nguyên tử
  }
  async get(key: string) {
    return fs.readFile(this.resolve(key));
  }
  async exists(key: string) {
    try {
      await fs.access(this.resolve(key));
      return true;
    } catch {
      return false;
    }
  }
  async delete(key: string) {
    await fs.rm(this.resolve(key), { force: true });
  }
  async deletePrefix(prefix: string) {
    const p = this.resolve(prefix.replace(/\/$/, ""));
    await fs.rm(p, { recursive: true, force: true });
  }
}

/**
 * Supabase Storage qua REST API (bucket private, dùng service role key phía server).
 * Chưa kiểm thử với Supabase thật trong Phase 1 vì chưa có thông tin dự án Supabase.
 */
export class SupabaseStorage implements ObjectStorage {
  readonly driver = "supabase";
  constructor(
    private baseUrl: string,
    private serviceKey: string,
    private bucket: string,
  ) {}
  private url(key: string) {
    assertSafeKey(key);
    return `${this.baseUrl.replace(/\/$/, "")}/storage/v1/object/${encodeURIComponent(this.bucket)}/${key}`;
  }
  private headers(extra: Record<string, string> = {}) {
    return { Authorization: `Bearer ${this.serviceKey}`, apikey: this.serviceKey, ...extra };
  }
  async put(key: string, data: Buffer, contentType: string) {
    const res = await fetch(this.url(key), {
      method: "POST",
      headers: this.headers({ "Content-Type": contentType, "x-upsert": "true" }),
      body: new Uint8Array(data),
    });
    if (!res.ok) throw new Error(`Supabase Storage put lỗi ${res.status}: ${await res.text()}`);
  }
  async get(key: string) {
    const res = await fetch(this.url(key), { headers: this.headers() });
    if (!res.ok) throw new Error(`Supabase Storage get lỗi ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  async exists(key: string) {
    const res = await fetch(this.url(key), { method: "HEAD", headers: this.headers() });
    return res.ok;
  }
  async delete(key: string) {
    await this.deleteMany([key]);
  }
  private async deleteMany(prefixes: string[]) {
    const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/storage/v1/object/${encodeURIComponent(this.bucket)}`, {
      method: "DELETE",
      headers: this.headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ prefixes }),
    });
    if (!res.ok && res.status !== 404) throw new Error(`Supabase Storage delete lỗi ${res.status}`);
  }
  async deletePrefix(prefix: string) {
    const base = this.baseUrl.replace(/\/$/, "");
    const res = await fetch(`${base}/storage/v1/object/list/${encodeURIComponent(this.bucket)}`, {
      method: "POST",
      headers: this.headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ prefix: prefix.replace(/\/$/, ""), limit: 1000 }),
    });
    if (!res.ok) throw new Error(`Supabase Storage list lỗi ${res.status}`);
    const items = (await res.json()) as { name: string; id: string | null }[];
    const keys: string[] = [];
    for (const it of items) {
      const k = `${prefix.replace(/\/$/, "")}/${it.name}`;
      if (it.id === null) await this.deletePrefix(k); // thư mục con
      else keys.push(k);
    }
    if (keys.length) await this.deleteMany(keys);
  }
}

let instance: ObjectStorage | null = null;

export function storage(): ObjectStorage {
  if (!instance) {
    const c = config();
    if (c.STORAGE_DRIVER === "supabase") {
      if (!c.SUPABASE_URL || !c.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Thiếu SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY");
      instance = new SupabaseStorage(c.SUPABASE_URL, c.SUPABASE_SERVICE_ROLE_KEY, c.SUPABASE_STORAGE_BUCKET);
    } else {
      instance = new LocalDiskStorage(c.STORAGE_LOCAL_DIR);
    }
  }
  return instance;
}

export function setStorageForTests(s: ObjectStorage | null) {
  instance = s;
}

export const storageKeys = {
  examPrefix: (ownerId: string, examId: string) => `users/${ownerId}/exams/${examId}`,
  sourceFile: (ownerId: string, examId: string, fileId: string, ext: string) =>
    `users/${ownerId}/exams/${examId}/source/${fileId}.${ext}`,
  pageImage: (ownerId: string, examId: string, fileId: string, idx: number) =>
    `users/${ownerId}/exams/${examId}/pages/${fileId}-${idx}.png`,
  pageThumb: (ownerId: string, examId: string, fileId: string, idx: number) =>
    `users/${ownerId}/exams/${examId}/pages/${fileId}-${idx}.thumb.webp`,
  pageVariant: (ownerId: string, examId: string, pageId: string, variant: string) =>
    `users/${ownerId}/exams/${examId}/variants/${pageId}-${variant}.webp`,
};
