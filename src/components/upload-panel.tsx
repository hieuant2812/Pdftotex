"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { EMPTY_META, ExamMetadataFields, metaToPayload, type ExamMetaForm } from "./exam-metadata-fields";
import { Icon } from "./icons";
import { formatBytes } from "./ui";

const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";
const OK_EXT = /\.(pdf|jpe?g|png|webp)$/i;

interface Picked {
  id: string;
  file: File;
  preview: string | null;
}

export function UploadPanel({ maxMb, maxFiles }: { maxMb: number; maxFiles: number }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Picked[]>([]);
  const [drag, setDrag] = useState(false);
  const [mode, setMode] = useState<"single" | "batch">("single");
  const [meta, setMeta] = useState<ExamMetaForm>(EMPTY_META);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => () => files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview)), [files]);

  function add(list: FileList | File[]) {
    setError(null);
    const errs: string[] = [];
    const next: Picked[] = [];
    for (const f of Array.from(list)) {
      if (!OK_EXT.test(f.name)) errs.push(`${f.name}: định dạng không hỗ trợ`);
      else if (f.size > maxMb * 1024 * 1024) errs.push(`${f.name}: vượt ${maxMb} MB`);
      else next.push({ id: `${f.name}-${f.size}-${f.lastModified}-${Math.random()}`, file: f, preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : null });
    }
    setFiles((cur) => {
      const merged = [...cur, ...next].slice(0, maxFiles);
      if (cur.length + next.length > maxFiles) errs.push(`Tối đa ${maxFiles} file mỗi lần`);
      if (!meta.title && merged.length) setMeta((m) => ({ ...m, title: merged[0].file.name.replace(/\.[^.]+$/, "") }));
      return merged;
    });
    if (errs.length) setError(errs.join(". "));
  }

  const baseName = (f: File) => f.name.replace(/\.[^.]+$/, "");

  function removeFile(p: Picked) {
    const rest = files.filter((x) => x.id !== p.id);
    setFiles(rest);
    // Tên đề được tự điền từ file đã bỏ thì điền lại theo file còn lại.
    if (meta.title === baseName(p.file)) setMeta((m) => ({ ...m, title: rest[0] ? baseName(rest[0].file) : "" }));
  }

  function move(i: number, d: -1 | 1) {
    setFiles((cur) => {
      const a = [...cur];
      const j = i + d;
      if (j < 0 || j >= a.length) return cur;
      [a[i], a[j]] = [a[j], a[i]];
      return a;
    });
  }

  async function submit() {
    setError(null);
    setNotice(null);
    if (!files.length) return setError("Chưa chọn file.");
    if (mode === "single" && !meta.title.trim()) return setError("Vui lòng nhập tên đề.");
    const fd = new FormData();
    files.forEach((f) => fd.append("files", f.file, f.file.name));
    fd.append("mode", mode);
    fd.append("metadata", JSON.stringify({ ...metaToPayload(meta), title: meta.title || "Đề chưa đặt tên" }));
    setProgress(0);
    // XHR để có tiến độ tải lên.
    const res = await new Promise<{ status: number; body: { exams?: { examId: string }[]; duplicates?: { title: string }[]; error?: string; issues?: { message: string }[] } }>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/exams");
      xhr.upload.onprogress = (e) => e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
      xhr.onload = () => {
        let body = {};
        try { body = JSON.parse(xhr.responseText); } catch { /* bỏ qua */ }
        resolve({ status: xhr.status, body });
      };
      xhr.onerror = () => resolve({ status: 0, body: { error: "Mất kết nối khi tải lên. Vui lòng thử lại." } });
      xhr.send(fd);
    });
    setProgress(null);
    if (res.status !== 201) {
      setError(res.body.issues?.map((i) => i.message).join(" ") || res.body.error || `Lỗi ${res.status}`);
      return;
    }
    const exams = res.body.exams ?? [];
    if (res.body.duplicates?.length) setNotice(`Lưu ý: file trùng với đề đã tải trước đó: ${res.body.duplicates.map((d) => d.title).join(", ")}.`);
    setFiles([]);
    setMeta(EMPTY_META);
    if (exams.length === 1) router.push(`/exams/${exams[0].examId}`);
    else router.refresh();
  }

  const busy = progress !== null;
  return (
    <section className="card p-5">
      <h2 className="text-sm font-semibold text-slate-800">Tải đề lên</h2>
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}
        onClick={() => inputRef.current?.click()}
        className={`mt-3 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors ${
          drag ? "border-brand-400 bg-brand-50" : "border-slate-300 hover:border-brand-300 hover:bg-slate-50"
        }`}
      >
        <Icon name="upload" className="h-8 w-8 text-brand-500" />
        <p className="mt-2 text-sm font-medium text-slate-700">Kéo thả file vào đây hoặc bấm để chọn</p>
        <p className="mt-1 text-xs text-slate-500">PDF nhiều trang, JPG, PNG, WEBP · tối đa {maxMb} MB/file, {maxFiles} file/lần</p>
        <input ref={inputRef} type="file" multiple accept={ACCEPT} className="hidden" data-testid="file-input" onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ""; }} />
      </div>

      {files.length > 0 && (
        <>
          <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
            {files.map((f, i) => (
              <li key={f.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                {f.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={f.preview} alt="" className="h-10 w-8 rounded border border-slate-200 object-cover" />
                ) : (
                  <span className="flex h-10 w-8 items-center justify-center rounded border border-slate-200 bg-red-50 text-[10px] font-semibold text-red-600">PDF</span>
                )}
                <span className="min-w-0 flex-1 truncate text-slate-700">{f.file.name}</span>
                <span className="text-xs text-slate-400">{formatBytes(f.file.size)}</span>
                {mode === "single" && files.length > 1 && (
                  <span className="flex">
                    <button className="btn-ghost px-1.5 py-1 text-xs" onClick={() => move(i, -1)} aria-label="Lên">↑</button>
                    <button className="btn-ghost px-1.5 py-1 text-xs" onClick={() => move(i, 1)} aria-label="Xuống">↓</button>
                  </span>
                )}
                <button className="btn-ghost px-1.5 py-1" onClick={() => removeFile(f)} aria-label="Bỏ file">
                  <Icon name="trash" className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>

          {files.length > 1 && (
            <fieldset className="mt-4 flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" checked={mode === "single"} onChange={() => setMode("single")} />
                Gộp thành một đề (ví dụ nhiều ảnh chụp các trang, theo thứ tự trên)
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" checked={mode === "batch"} onChange={() => setMode("batch")} />
                Mỗi file là một đề riêng (xử lý hàng loạt)
              </label>
            </fieldset>
          )}

          <div className="mt-4">
            <ExamMetadataFields value={meta} onChange={setMeta} hideTitle={mode === "batch"} />
            {mode === "batch" && <p className="mt-2 text-xs text-slate-500">Tên mỗi đề lấy theo tên file; các thông tin khác áp dụng chung. Có thể sửa từng đề sau.</p>}
            <p className="mt-2 text-xs text-slate-500">AI đề xuất metadata từ nội dung đề sẽ có ở Phase 2 (cần OCR); giáo viên luôn xác nhận trước khi lưu.</p>
          </div>
        </>
      )}

      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {notice && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{notice}</p>}

      {files.length > 0 && (
        <div className="mt-4 flex items-center gap-3">
          <button className="btn-primary" onClick={submit} disabled={busy}>
            {busy ? `Đang tải lên ${progress}%` : mode === "batch" ? `Tải lên ${files.length} đề` : "Tải lên và tách trang"}
          </button>
          {busy && <div className="h-1.5 flex-1 overflow-hidden rounded bg-slate-100"><div className="h-full bg-brand-500 transition-all" style={{ width: `${progress}%` }} /></div>}
        </div>
      )}
    </section>
  );
}
