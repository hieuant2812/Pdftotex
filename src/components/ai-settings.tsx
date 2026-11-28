"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client-api";

interface Provider {
  id: string; name: string; provider: string; base_url: string | null; api_key_last4: string;
  last_test_at: string | null; last_test_ok: boolean | null; last_test_message: string | null;
}
interface RouteRow {
  id: string; task: string; priority: number; provider_config_id: string; provider_name: string; model: string;
  temperature: number; max_tokens: number; timeout_seconds: number; max_retries: number; input_cost_per_mtok: number; output_cost_per_mtok: number;
}
interface Meta {
  providers: { id: string; label: string; defaultBaseUrl: string; modelHint: string }[];
  tasks: { id: string; label: string; hint: string }[];
}

export function AiSettings({ meta, encryptionReady }: { meta: Meta; encryptionReady: boolean }) {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [routes, setRoutes] = useState<RouteRow[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [form, setForm] = useState({ name: "", provider: "anthropic", apiKey: "", baseUrl: "" });
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [p, r] = await Promise.all([api<{ providers: Provider[] }>("/api/settings/ai-providers"), api<{ routes: RouteRow[] }>("/api/settings/ai-routes")]);
    setProviders(p.providers);
    setRoutes(r.routes);
  }, []);
  useEffect(() => { load().catch((e) => setMsg({ ok: false, text: e.message })); }, [load]);

  const act = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key);
    setMsg(null);
    try {
      const text = await fn();
      if (text) setMsg({ ok: true, text });
      await load();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const hint = meta.providers.find((p) => p.id === form.provider);

  return (
    <div className="space-y-5">
      {!encryptionReady && (
        <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Máy chủ chưa cấu hình <code>APP_ENCRYPTION_KEY</code>, nên chưa thể lưu API key. Quản trị viên cần đặt biến này (tối thiểu 32 ký tự) rồi khởi động lại.
        </p>
      )}
      {msg && <p role="status" className={`rounded-lg px-4 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}

      <section className="card p-5">
        <h2 className="text-sm font-semibold text-slate-800">Nhà cung cấp AI</h2>
        <p className="mt-1 text-xs text-slate-500">
          API key được mã hóa AES-256-GCM phía máy chủ, không bao giờ gửi lại trình duyệt (chỉ hiển thị 4 ký tự cuối). Nút “Kiểm tra” gọi thật tới nhà cung cấp để liệt kê model.
        </p>
        {providers.length > 0 && (
          <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
            {providers.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-800">{p.name}</p>
                  <p className="text-xs text-slate-500">
                    {meta.providers.find((x) => x.id === p.provider)?.label} · key …{p.api_key_last4}{p.base_url ? ` · ${p.base_url}` : ""}
                  </p>
                  {p.last_test_at && (
                    <p className={`mt-0.5 text-xs ${p.last_test_ok ? "text-emerald-700" : "text-red-600"}`}>{p.last_test_message}</p>
                  )}
                </div>
                <button className="btn-secondary px-2.5 py-1 text-xs" disabled={busy !== null} onClick={() => act(`t${p.id}`, async () => {
                  const r = await api<{ ok: boolean; message: string }>(`/api/settings/ai-providers/${p.id}/test`, { method: "POST" });
                  if (!r.ok) throw new Error(r.message);
                  return r.message;
                })}>{busy === `t${p.id}` ? "Đang kiểm tra..." : "Kiểm tra"}</button>
                <button className="btn-danger px-2.5 py-1 text-xs" disabled={busy !== null} onClick={() => act(`d${p.id}`, async () => { await api(`/api/settings/ai-providers/${p.id}`, { method: "DELETE" }); return "Đã xóa."; })}>Xóa</button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="mt-4 grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            act("add", async () => {
              await api("/api/settings/ai-providers", { method: "POST", json: { ...form, baseUrl: form.baseUrl || null } });
              setForm({ name: "", provider: form.provider, apiKey: "", baseUrl: "" });
              return "Đã lưu nhà cung cấp. Hãy bấm Kiểm tra để xác minh API key.";
            });
          }}
        >
          <div>
            <label className="label" htmlFor="p-name">Tên gợi nhớ</label>
            <input id="p-name" className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ví dụ: Claude của tổ Toán" />
          </div>
          <div>
            <label className="label" htmlFor="p-provider">Nhà cung cấp</label>
            <select id="p-provider" className="input" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })}>
              {meta.providers.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="p-key">API key</label>
            <input id="p-key" className="input" type="password" autoComplete="off" required value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="p-url">Base URL {form.provider === "openai_compatible" ? "*" : "(không bắt buộc)"}</label>
            <input id="p-url" className="input" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} placeholder={hint?.defaultBaseUrl || "https://..."} />
          </div>
          <div className="sm:col-span-2">
            <button className="btn-primary" disabled={busy !== null || !encryptionReady} type="submit">Thêm nhà cung cấp</button>
          </div>
        </form>
      </section>

      <section className="card p-5">
        <h2 className="text-sm font-semibold text-slate-800">Model cho từng tác vụ</h2>
        <p className="mt-1 text-xs text-slate-500">
          Mỗi tác vụ chọn model riêng; có thể thêm model dự phòng (fallback) khi nhà cung cấp chính lỗi. Pipeline AI sử dụng cấu hình này từ Phase 2.
        </p>
        {providers.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">Thêm ít nhất một nhà cung cấp trước.</p>
        ) : (
          <div className="mt-4 space-y-4">
            {meta.tasks.map((t) => (
              <TaskRoutes key={t.id} task={t} providers={providers} routes={routes.filter((r) => r.task === t.id)} hints={meta.providers} onSave={(body) => act(`r${t.id}`, async () => { await api("/api/settings/ai-routes", { method: "PUT", json: body }); return `Đã lưu cấu hình “${t.label}”.`; })} onDelete={(id) => act(`x${id}`, async () => { await api(`/api/settings/ai-routes/${id}`, { method: "DELETE" }); })} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function TaskRoutes({ task, providers, routes, hints, onSave, onDelete }: {
  task: { id: string; label: string; hint: string }; providers: Provider[]; routes: RouteRow[]; hints: Meta["providers"];
  onSave: (body: Record<string, unknown>) => void; onDelete: (id: string) => void;
}) {
  const nextPriority = routes.length ? Math.max(...routes.map((r) => r.priority)) + 1 : 0;
  const [f, setF] = useState({ providerConfigId: providers[0]?.id ?? "", model: "", temperature: "0", maxTokens: "4096", timeoutSeconds: "120", maxRetries: "2", inputCost: "0", outputCost: "0" });
  const provKind = providers.find((p) => p.id === f.providerConfigId)?.provider;
  return (
    <div className="rounded-lg border border-slate-200 p-4">
      <p className="text-sm font-medium text-slate-800">{task.label}</p>
      <p className="text-xs text-slate-500">{task.hint}</p>
      {routes.length > 0 && (
        <ul className="mt-2 space-y-1">
          {routes.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 rounded bg-slate-50 px-3 py-1.5 text-xs text-slate-700">
              <span>
                <b>{r.priority === 0 ? "Chính" : `Dự phòng ${r.priority}`}:</b> {r.provider_name} · {r.model} · nhiệt độ {r.temperature} · {r.max_tokens} token · {r.timeout_seconds}s · thử lại {r.max_retries}
                {(r.input_cost_per_mtok > 0 || r.output_cost_per_mtok > 0) && ` · $${r.input_cost_per_mtok}/$${r.output_cost_per_mtok} mỗi 1M token`}
              </span>
              <button className="text-red-600 hover:underline" onClick={() => onDelete(r.id)}>Xóa</button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
        <select className="input col-span-2 py-1.5 text-xs" value={f.providerConfigId} onChange={(e) => setF({ ...f, providerConfigId: e.target.value })} aria-label="Nhà cung cấp">
          {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <input className="input col-span-2 py-1.5 text-xs" placeholder={`Model (${hints.find((h) => h.id === provKind)?.modelHint ?? ""})`} value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} aria-label="Model" />
        <input className="input py-1.5 text-xs" type="number" step="0.1" min="0" max="2" title="Nhiệt độ" value={f.temperature} onChange={(e) => setF({ ...f, temperature: e.target.value })} aria-label="Nhiệt độ" />
        <input className="input py-1.5 text-xs" type="number" min="1" title="Token tối đa" value={f.maxTokens} onChange={(e) => setF({ ...f, maxTokens: e.target.value })} aria-label="Token tối đa" />
        <input className="input py-1.5 text-xs" type="number" min="5" title="Timeout (giây)" value={f.timeoutSeconds} onChange={(e) => setF({ ...f, timeoutSeconds: e.target.value })} aria-label="Timeout" />
        <input className="input py-1.5 text-xs" type="number" min="0" max="10" title="Số lần thử lại" value={f.maxRetries} onChange={(e) => setF({ ...f, maxRetries: e.target.value })} aria-label="Thử lại" />
        <input className="input py-1.5 text-xs" type="number" step="0.01" min="0" title="Giá input USD / 1M token" value={f.inputCost} onChange={(e) => setF({ ...f, inputCost: e.target.value })} aria-label="Giá input" />
        <input className="input py-1.5 text-xs" type="number" step="0.01" min="0" title="Giá output USD / 1M token" value={f.outputCost} onChange={(e) => setF({ ...f, outputCost: e.target.value })} aria-label="Giá output" />
        <button
          className="btn-secondary col-span-2 py-1.5 text-xs"
          disabled={!f.model.trim() || nextPriority > 5}
          onClick={() => onSave({
            task: task.id, priority: nextPriority, providerConfigId: f.providerConfigId, model: f.model.trim(),
            temperature: Number(f.temperature), maxTokens: Number(f.maxTokens), timeoutSeconds: Number(f.timeoutSeconds), maxRetries: Number(f.maxRetries),
            inputCostPerMTok: Number(f.inputCost), outputCostPerMTok: Number(f.outputCost),
          })}
        >
          {nextPriority === 0 ? "Đặt model chính" : `Thêm dự phòng ${nextPriority}`}
        </button>
      </div>
    </div>
  );
}
