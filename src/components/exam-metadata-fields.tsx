"use client";

export interface ExamMetaForm {
  title: string;
  subject: string;
  schoolLevel: "" | "THCS" | "THPT";
  grade: string;
  academicYear: string;
  semester: "" | "HK1" | "HK2" | "CN";
  examType: string;
  schoolName: string;
  durationMinutes: string;
  authorName: string;
  notes: string;
}

export const EMPTY_META: ExamMetaForm = {
  title: "", subject: "Toán", schoolLevel: "", grade: "", academicYear: "", semester: "", examType: "",
  schoolName: "", durationMinutes: "", authorName: "", notes: "",
};

export function metaToPayload(m: ExamMetaForm) {
  return {
    title: m.title,
    subject: m.subject || "Toán",
    schoolLevel: m.schoolLevel || null,
    grade: m.grade ? Number(m.grade) : null,
    academicYear: m.academicYear || null,
    semester: m.semester || null,
    examType: m.examType || null,
    schoolName: m.schoolName || null,
    durationMinutes: m.durationMinutes ? Number(m.durationMinutes) : null,
    authorName: m.authorName || null,
    notes: m.notes || null,
  };
}

const EXAM_TYPES = ["Kiểm tra thường xuyên", "Giữa kỳ", "Cuối kỳ", "Khảo sát chất lượng", "Học sinh giỏi", "Thi thử TN THPT", "Tuyển sinh lớp 10", "Khác"];

function currentYears() {
  const y = new Date().getFullYear();
  return [y - 3, y - 2, y - 1, y, y + 1].map((s) => `${s - 1}-${s}`).reverse();
}

export function ExamMetadataFields({ value, onChange, hideTitle }: { value: ExamMetaForm; onChange: (v: ExamMetaForm) => void; hideTitle?: boolean }) {
  const set = <K extends keyof ExamMetaForm>(k: K, v: ExamMetaForm[K]) => {
    const next = { ...value, [k]: v };
    if (k === "grade" && v) next.schoolLevel = Number(v) >= 10 ? "THPT" : "THCS";
    if (k === "schoolLevel" && next.grade && ((v === "THCS" && Number(next.grade) >= 10) || (v === "THPT" && Number(next.grade) < 10))) next.grade = "";
    onChange(next);
  };
  const grades = value.schoolLevel === "THCS" ? [6, 7, 8, 9] : value.schoolLevel === "THPT" ? [10, 11, 12] : [6, 7, 8, 9, 10, 11, 12];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {!hideTitle && (
        <div className="sm:col-span-2">
          <label className="label" htmlFor="m-title">Tên đề *</label>
          <input id="m-title" className="input" value={value.title} onChange={(e) => set("title", e.target.value)} placeholder="Ví dụ: Đề kiểm tra cuối kỳ I Toán 12" />
        </div>
      )}
      <div>
        <label className="label" htmlFor="m-subject">Môn học</label>
        <input id="m-subject" className="input" value={value.subject} onChange={(e) => set("subject", e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="m-level">Cấp học</label>
          <select id="m-level" className="input" value={value.schoolLevel} onChange={(e) => set("schoolLevel", e.target.value as ExamMetaForm["schoolLevel"])}>
            <option value="">—</option>
            <option value="THCS">THCS</option>
            <option value="THPT">THPT</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="m-grade">Lớp</label>
          <select id="m-grade" className="input" value={value.grade} onChange={(e) => set("grade", e.target.value)}>
            <option value="">—</option>
            {grades.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="m-year">Năm học</label>
          <select id="m-year" className="input" value={value.academicYear} onChange={(e) => set("academicYear", e.target.value)}>
            <option value="">—</option>
            {currentYears().map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="m-sem">Học kỳ</label>
          <select id="m-sem" className="input" value={value.semester} onChange={(e) => set("semester", e.target.value as ExamMetaForm["semester"])}>
            <option value="">—</option>
            <option value="HK1">Học kỳ I</option>
            <option value="HK2">Học kỳ II</option>
            <option value="CN">Cả năm</option>
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="m-type">Loại đề</label>
        <input id="m-type" className="input" list="exam-types" value={value.examType} onChange={(e) => set("examType", e.target.value)} />
        <datalist id="exam-types">{EXAM_TYPES.map((t) => <option key={t} value={t} />)}</datalist>
      </div>
      <div>
        <label className="label" htmlFor="m-school">Trường</label>
        <input id="m-school" className="input" value={value.schoolName} onChange={(e) => set("schoolName", e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="m-dur">Thời gian (phút)</label>
          <input id="m-dur" className="input" type="number" min={1} max={600} value={value.durationMinutes} onChange={(e) => set("durationMinutes", e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="m-author">Người ra đề</label>
          <input id="m-author" className="input" value={value.authorName} onChange={(e) => set("authorName", e.target.value)} />
        </div>
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="m-notes">Ghi chú</label>
        <textarea id="m-notes" className="input min-h-16" value={value.notes} onChange={(e) => set("notes", e.target.value)} />
      </div>
    </div>
  );
}
