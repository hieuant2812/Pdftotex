import { checkQuestions, type ExportIssue } from "@/lib/latex/checks";
import { type DocQuestion, type ExamHeader, renderBuiltinExam, renderTrondethiExam } from "@/lib/latex/exam-doc";
import { withUser } from "../db";
import { loadDocQuestions } from "../repos/doc-questions";
import {
  LatexError, type TemplateRow, createDocument, getDocument, getTemplate, prepareCompile, recordExport, saveCompileResult, templateFileContents,
} from "../repos/latex";
import { compileDocument } from "./sandbox";
import { createZip, readZip } from "./zip";

type User = { id: string; role: "teacher" | "admin" };

export interface GenerateOptions {
  header: ExamHeader;
  /** bank: in toàn bộ câu kèm đáp án/lời giải; exam: đề (một mã, giữ thứ tự) để giáo viên chỉnh tiếp. */
  mode: "bank" | "exam";
  showAnswers?: boolean;
  showSolutions?: boolean;
  approvedOnly?: boolean;
}

/** Sinh mã nguồn tài liệu từ danh sách câu theo loại mẫu. */
export function sourceFor(template: Pick<TemplateRow, "kind" | "preamble">, qs: DocQuestion[], o: GenerateOptions): { source: string; skipped: string[] } {
  if (template.kind === "trondethi") {
    const r = renderTrondethiExam({
      header: o.header, questions: qs, versionCodes: o.mode === "exam" ? ["000"] : [],
      showAnswers: o.mode === "bank" ? true : o.showAnswers, showSolutions: o.mode === "bank" ? true : o.showSolutions, answerKeys: o.mode === "exam",
    });
    // Mẫu riêng có thể thêm preamble (ví dụ \usepackage gói khác) – chèn trước \begin{document}.
    const src = template.preamble.trim() ? r.tex.replace("\\begin{document}", `${template.preamble.trim()}\n\\begin{document}`) : r.tex;
    return { source: src, skipped: r.skipped };
  }
  if (template.kind === "custom") {
    throw new LatexError(400, "Mẫu này không có lệnh câu hỏi (\\cauTN, \\cauDS, \\cauTLN) nên chưa sinh đề tự động được. Dùng mẫu dựng sẵn, hoặc tạo tài liệu trống với mẫu này.");
  }
  const bank = o.mode === "bank";
  return {
    source: renderBuiltinExam({
      header: o.header, versions: [{ code: "", questions: qs }],
      showAnswers: bank || o.showAnswers, showSolutions: bank || o.showSolutions, answerKeys: !bank,
    }),
    skipped: [],
  };
}

/** Tài liệu trống theo mẫu (soạn tay). */
export function blankSource(template: Pick<TemplateRow, "kind" | "preamble"> | null): string {
  if (template?.kind === "builtin" || !template) {
    return renderBuiltinExam({ header: { title: "TÀI LIỆU" }, versions: [] }).replace("\\begin{document}\n", "\\begin{document}\n\\meSetMa{x}{}\nNội dung...\n\\label{me-end-x}\n");
  }
  const pre = template.preamble.trim() || "\\documentclass[12pt,a4paper]{article}\n\\usepackage{fontspec}\n\\usepackage{amsmath,amssymb}";
  return `${pre}\n\\begin{document}\n\nNội dung...\n\n\\end{document}\n`;
}

export async function generateDocumentFromExam(user: User, input: { examId?: string; questionIds?: string[]; templateId: string; title: string; options: GenerateOptions }) {
  return withUser(user, async (tx) => {
    const t = await getTemplate(tx, input.templateId);
    if (!t) throw new LatexError(404, "Không tìm thấy mẫu.");
    if (t.kind === "trondethi" && !t.files.some((f) => f.filename === "trondethi.sty")) {
      throw new LatexError(400, "Mẫu trondethi cần file trondethi.sty. Hãy tải gói lên trong Quản lý mẫu.");
    }
    if (!input.examId && !input.questionIds?.length) throw new LatexError(400, "Chưa chọn câu hỏi.");
    const qs = await loadDocQuestions(tx, { examId: input.examId, ids: input.questionIds, approvedOnly: input.options.approvedOnly });
    if (!qs.length) throw new LatexError(400, input.options.approvedOnly ? "Chưa có câu nào được duyệt." : "Chưa có câu hỏi.");
    const issues = checkQuestions(qs);
    const { source, skipped } = sourceFor(t, qs, input.options);
    const doc = await createDocument(tx, user, { title: input.title, templateId: t.id, examId: input.examId ?? null, source }, "generate");
    return { document: doc, issues, skipped, count: qs.length };
  });
}

export async function compileDocumentById(user: User, id: string) {
  const prep = await withUser(user, (tx) => prepareCompile(tx, id));
  const r = await compileDocument({ source: prep.source, files: prep.files, engine: prep.engine });
  const doc = await withUser(user, (tx) => saveCompileResult(tx, user, id, prep.version, r));
  return { document: doc, result: { ok: r.ok, errors: r.errors, warnings: r.warnings, pages: r.pages, ms: r.ms, passes: r.passes } };
}

const slug = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "tai-lieu";

export interface ExportRequest {
  format: "tex" | "zip" | "json" | "pdf";
  /** Xuất bản cuối: chặn khi còn lỗi biên dịch hoặc lỗi nghiêm trọng của câu hỏi. */
  final: boolean;
}

/**
 * Xuất bản tài liệu. Luôn biên dịch lại bản hiện tại để PDF/zip khớp mã nguồn.
 * Gói .zip được đọc lại và kiểm tra CRC từng file trước khi trả về.
 */
export async function exportDocument(user: User, id: string, req: ExportRequest) {
  const { doc, files, qs } = await withUser(user, async (tx) => {
    const doc = await getDocument(tx, id);
    if (!doc) throw new LatexError(404, "Không tìm thấy tài liệu.");
    const files = await templateFileContents(tx, doc.template_id);
    const qs = doc.exam_id ? await loadDocQuestions(tx, { examId: doc.exam_id }) : [];
    return { doc, files, qs };
  });
  const issues: ExportIssue[] = doc.exam_id ? checkQuestions(qs) : [];
  const needsCompile = req.format === "pdf" || req.format === "zip" || req.final;
  const compiled = needsCompile ? await compileDocument({ source: doc.source, files, engine: doc.engine }) : null;
  if (compiled) await withUser(user, (tx) => saveCompileResult(tx, user, id, doc.current_version, compiled));
  const blockers = [
    ...(compiled && !compiled.ok ? [`Biên dịch lỗi: ${compiled.errors.map((e) => `${e.message}${e.line ? ` (dòng ${e.line})` : ""}`).join("; ")}`] : []),
    ...(req.final ? issues.filter((i) => i.severity === "error").map((i) => `${i.questionId}: ${i.message}`) : []),
  ];
  const base = slug(doc.title);
  const checks = { issues, compile: compiled ? { ok: compiled.ok, pages: compiled.pages, errors: compiled.errors, warnings: compiled.warnings.length } : null, blockers };
  const options = { ...req, version: doc.current_version };
  if (blockers.length && (req.final || req.format === "pdf" || req.format === "zip")) {
    const row = await withUser(user, (tx) => recordExport(tx, user, { documentId: id, examId: doc.exam_id, templateId: doc.template_id, format: req.format, filename: `${base}.${req.format}`, data: null, options, checks, status: "blocked", verified: false, log: compiled?.log }));
    return { export: row, blocked: true, blockers, issues };
  }
  let data: Buffer;
  let filename: string;
  let verified = true;
  if (req.format === "tex") {
    data = Buffer.from(doc.source, "utf8");
    filename = `${base}.tex`;
  } else if (req.format === "pdf") {
    data = compiled!.pdf!;
    filename = `${base}.pdf`;
  } else if (req.format === "json") {
    data = Buffer.from(JSON.stringify({ title: doc.title, template: doc.template_name, engine: doc.engine, version: doc.current_version, exam: doc.exam_title, questions: qs.map(({ notes: _n, ...q }) => q), source: doc.source }, null, 2), "utf8");
    filename = `${base}.json`;
  } else {
    const entries = [
      { name: `${base}/main.tex`, data: Buffer.from(doc.source, "utf8") },
      ...files.map((f) => ({ name: `${base}/${f.name}`, data: f.data })),
      { name: `${base}/main.pdf`, data: compiled!.pdf! },
      ...(qs.length ? [{ name: `${base}/cau-hoi.json`, data: Buffer.from(JSON.stringify(qs.map(({ notes: _n, ...q }) => q), null, 2), "utf8") }] : []),
      {
        name: `${base}/README.txt`,
        data: Buffer.from(
          [
            `${doc.title}`,
            `Xuất từ MathExam AI, phiên bản ${doc.current_version}, ${new Date().toISOString().slice(0, 10)}.`,
            "",
            `Biên dịch: ${doc.engine} main.tex (chạy 2 lần để có số trang và đáp án đúng).`,
            "Cần TeX Live 2021 trở lên với các gói: fontspec, amsmath, tikz, pgfplots, tabularx, fancyhdr.",
            files.length ? `File đi kèm mẫu: ${files.map((f) => f.name).join(", ")}.` : "",
            "main.pdf là bản đã biên dịch thử trên máy chủ.",
          ].filter(Boolean).join("\n"),
          "utf8",
        ),
      },
    ];
    data = createZip(entries);
    filename = `${base}.zip`;
    // Mở lại gói vừa tạo để xác nhận toàn vẹn.
    const back = readZip(data);
    verified = back.length === entries.length && back.every((e, i) => e.name === entries[i].name && e.data.equals(entries[i].data));
    if (!verified) throw new LatexError(500, "Gói .zip tạo ra không đọc lại được, chưa xuất.");
  }
  const row = await withUser(user, (tx) => recordExport(tx, user, { documentId: id, examId: doc.exam_id, templateId: doc.template_id, format: req.format, filename, data, options, checks, status: "succeeded", verified, log: compiled?.log }));
  return { export: row, blocked: false, blockers: [], issues };
}
