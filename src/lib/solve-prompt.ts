/**
 * Lời nhắc giải + phân loại (Phase 3). Dùng CHUNG cho:
 *  - job questions.solve (Gemini miễn phí hoặc nhà cung cấp khác);
 *  - chế độ chép-dán: giáo viên chép lời nhắc vào chat AI miễn phí rồi dán kết quả về.
 * Cả hai đường đi qua cùng bộ đọc parseSolveOutput và cùng bộ kiểm tra SymPy (tools/mathcheck/check.py).
 *
 * Đầu ra của model: mỗi câu một lệnh
 *   \giai[id=<id>,dapan=<đáp án>,muc=<NB|TH|VD>,dang=<C..-B..-D..|moi:tên>,kiemtra={<đặc tả>}]{<lời giải>}
 * Không in lại đề bài (tiết kiệm lượt miễn phí, tránh model sửa đề).
 */
import { type Issue, type QKind, parseKeys, readGroup, readOptional, skipWs, stripComments } from "./trondethi";

export const SOLVE_PROMPT_VERSION = "solve-v1";
/** Số câu mỗi lần gọi model: đủ nhỏ để không bị cắt, đủ lớn để tiết kiệm lượt. */
export const SOLVE_BATCH_SIZE = 8;

export const SOLVE_SYSTEM = "Bạn là giáo viên Toán THPT Việt Nam, giải chính xác, trình bày ngắn gọn theo sách giáo khoa. Không bịa số liệu, không sửa đề.";

export interface SolvePromptQuestion {
  id: string;
  kind: QKind;
  /** Mã trondethi (kiểu đọc đề) của câu. */
  latex: string;
}

export interface CatalogLine {
  dkey: string;
  name: string;
}

const SPEC_HELP = String.raw`Đặc tả kiemtra (để máy kiểm tra lại bằng SymPy; viết kiểu máy tính, KHÔNG dùng LaTeX):
  - Phép toán: + - * / ^, ngoặc tròn; hàm sqrt(x), sqrt(x,3) (căn bậc 3), ln(x), log(x) (cơ số 10), log(a,x) (logarit cơ số a của x), exp, sin, cos, tan, cot, abs; hằng pi, e, oo.
  - Biến là MỘT chữ cái thường (x, m, a...). Viết rõ phép nhân: 2*x, không viết 2x.
  - Tập/khoảng: (2;+oo), [1;3), (-oo;1)U[3;5], {1,2,3}, R, rong. Phép tập: & (giao), | (hợp), \ (hiệu), C(..) (phần bù trong R).
  Các loại:
  loai=nghiem; pt=<vế trái>=<vế phải>; bien=x; dapan=<các nghiệm, cách nhau dấu phẩy | rong>
  loai=bpt; bpt=<vế trái><|>|<=|>=<vế phải>; bien=x; dapan=<tập nghiệm>
  loai=giatri; bt=<biểu thức>; dapan=<giá trị>   (biểu thức có biến thì kiểm tra tại nhiều điểm)
  loai=dongnhat; vt=<vế trái>; vp=<vế phải>; duong=a,x (biến dương, nếu cần); dapan=dung|sai
  loai=tap; bt=<biểu thức tập>; dapan=<tập>
  loai=demnguyen; bt=<biểu thức tập>; dapan=<số số nguyên>
  Không mô tả được bằng các loại trên (hình học, xác suất bằng lập luận, đồ thị...): bỏ khóa kiemtra.`;

export function solvePrompt(ctx: { grade: number | null; questions: SolvePromptQuestion[]; catalog: CatalogLine[] }) {
  const catalog = ctx.catalog.map((c) => `${c.dkey} | ${c.name}`).join("\n");
  return `Dưới đây là ${ctx.questions.length} câu hỏi${ctx.grade ? ` Toán lớp ${ctx.grade}` : " Toán"} viết bằng gói LaTeX trondethi
(\\cauTN: trắc nghiệm 4 phương án A, B, C, D theo đúng thứ tự; \\cauDS: 4 ý đúng/sai a, b, c, d; \\cauTLN: trả lời ngắn).
Hãy GIẢI từng câu, xác định MỨC ĐỘ và DẠNG TOÁN, rồi trả về cho MỖI câu đúng một lệnh:

\\giai[id=<id của câu>,dapan=<đáp án>,muc=<NB|TH|VD>,dang=<mã dạng>,kiemtra={<đặc tả>}]{<lời giải>}

Quy tắc:
1. id= chép đúng id của câu.
2. dapan=: câu TN ghi một chữ A, B, C hoặc D; câu DS ghi 4 chữ d/s theo thứ tự ý a, b, c, d (ví dụ dsds, d = Đúng, s = Sai);
   câu TLN ghi số (dùng dấu chấm thập phân, ví dụ 2.5, hoặc phân số -3/4). Không chắc chắn hoặc đề thiếu dữ kiện, thiếu hình: ghi dapan=?
3. muc=: NB (nhận biết: nhớ, nhận ra trực tiếp), TH (thông hiểu: một hai bước biến đổi quen thuộc), VD (vận dụng: nhiều bước, tổng hợp, bài toán thực tế). Không dùng VDC.
4. dang=: chọn MỘT mã trong danh mục dạng toán bên dưới (cột đầu, ví dụ C1-B2-D124). Không có dạng phù hợp thì ghi dang={moi:<tên dạng ngắn gọn>}.
5. kiemtra=: đặc tả để máy tính kiểm tra lại đáp án.
   - Câu TN: đặc tả cho kết quả của phương án đã chọn (dapan trong đặc tả là nội dung phương án đó).
   - Câu TLN: dapan trong đặc tả đúng bằng đáp án đã ghi.
   - Câu DS: dùng kiemtra_a=, kiemtra_b=, kiemtra_c=, kiemtra_d= cho từng ý; mỗi đặc tả mô tả ĐÚNG mệnh đề như ý đó viết
     (kể cả khi mệnh đề sai), máy sẽ tự kết luận đúng/sai.
6. Lời giải trong {...}: ngắn gọn, LaTeX trong $...$, các bước chính, kết luận đáp án. Lời giải không chứa dấu ] đứng ngoài $...$.
7. Không viết gì khác ngoài các lệnh \\giai, mỗi lệnh cách nhau một dòng trống.

${SPEC_HELP}

Ví dụ:
\\giai[id=Q1,dapan=C,muc=TH,dang=C6-B21-D239,kiemtra={loai=nghiem; pt=10^(1-5*x)=1000000; bien=x; dapan=-1}]{Ta có $10^{1-5x}=10^6\\Leftrightarrow 1-5x=6\\Leftrightarrow x=-1$. Chọn C.}

Danh mục dạng toán (mã | tên dạng):
${catalog || "(chưa có danh mục cho lớp này: ghi dang={moi:<tên dạng>})"}

Các câu cần giải:

${ctx.questions.map((q) => `% id=${q.id}\n${q.latex}`).join("\n\n")}`;
}

export interface SolveItem {
  id: string;
  /** Đáp án AI: TN "A".."D"; DS 4 giá trị; TLN chuỗi; null = AI không giải được. */
  tn: number | null;
  ds: (boolean | null)[] | null;
  tln: string | null;
  rawAnswer: string;
  level: "NB" | "TH" | "VD" | null;
  /** Mã dạng trong danh mục (C1-B2-D124) hoặc null. */
  dkey: string | null;
  /** Tên dạng mới AI đề xuất (khi không có trong danh mục). */
  newType: string | null;
  /** Đặc tả kiểm tra: khóa "" cho TN/TLN, "a".."d" cho DS. */
  checks: Record<string, string>;
  solution: string;
  issues: Issue[];
  line: number;
}

const DKEY_RE = /^C\d+-B\d+-D\d+$/;

/** Đọc kết quả giải của model / chép-dán. Không đoán: khóa thiếu hoặc sai đều để null kèm cảnh báo. */
export function parseSolveOutput(text: string): { items: SolveItem[]; issues: Issue[] } {
  const fenced = [...text.matchAll(/```(?:latex|tex)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  const src = stripComments((fenced.length ? fenced.join("\n\n") : text).replace(/\r\n?/g, "\n"));
  const items: SolveItem[] = [];
  const issues: Issue[] = [];
  const re = /\\giai(?![A-Za-z])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const line = src.slice(0, m.index).split("\n").length;
    let i = skipWs(src, m.index + m[0].length);
    const opt = readOptional(src, i);
    if (!opt) {
      issues.push({ severity: "error", message: `Dòng ${line}: \\giai thiếu phần [id=...,dapan=...]` });
      continue;
    }
    i = skipWs(src, opt.end);
    const grp = readGroup(src, i);
    if (grp) re.lastIndex = grp.end;
    const { keys, issues: keyIssues } = parseKeys(opt.body);
    const it: SolveItem = {
      id: (keys.id ?? "").trim(), tn: null, ds: null, tln: null, rawAnswer: (keys.dapan ?? "").trim(), level: null, dkey: null, newType: null,
      checks: {}, solution: grp?.body.trim() ?? "", issues: [...keyIssues], line,
    };
    if (!grp) it.issues.push({ severity: "warning", message: "Thiếu lời giải {...}" });
    if (!it.id) {
      issues.push({ severity: "error", message: `Dòng ${line}: \\giai thiếu id=` });
      continue;
    }
    const muc = (keys.muc ?? "").trim().toUpperCase();
    if (muc === "VDC") it.level = "VD";
    else if (muc === "NB" || muc === "TH" || muc === "VD") it.level = muc;
    else if (muc) it.issues.push({ severity: "warning", message: `muc=${muc} không hợp lệ` });
    const dang = (keys.dang ?? "").trim();
    if (/^moi\s*:/i.test(dang)) it.newType = dang.replace(/^moi\s*:/i, "").trim().slice(0, 300) || null;
    else if (DKEY_RE.test(dang.toUpperCase())) it.dkey = dang.toUpperCase();
    else if (dang) it.issues.push({ severity: "warning", message: `dang=${dang} không đúng dạng C..-B..-D..` });
    for (const [k, v] of Object.entries(keys)) {
      const mk = /^kiemtra(?:_([a-d]))?$/.exec(k);
      if (mk && v.trim()) it.checks[mk[1] ?? ""] = v.trim();
    }
    items.push(it);
  }
  if (!items.length && !issues.length) issues.push({ severity: "error", message: "Không thấy lệnh \\giai[...]{...} nào trong kết quả" });
  return { items, issues };
}

/** Diễn giải dapan= theo loại câu. */
export function readAnswer(it: SolveItem, kind: QKind): SolveItem {
  const a = it.rawAnswer.replace(/^\{|\}$/g, "").trim();
  const out = { ...it, issues: [...it.issues] };
  if (!a || a === "?") return out;
  if (kind === "TN") {
    const k = "ABCD".indexOf(a.toUpperCase());
    if (a.length === 1 && k >= 0) out.tn = k;
    else out.issues.push({ severity: "warning", message: `Đáp án trắc nghiệm "${a}" không phải A, B, C, D` });
  } else if (kind === "DS") {
    const flags = a.replace(/[\s,;]/g, "").toLowerCase().replace(/đ/g, "d");
    if (/^[ds?]{4}$/.test(flags)) out.ds = [...flags].map((c) => (c === "?" ? null : c === "d"));
    else out.issues.push({ severity: "warning", message: `Đáp án đúng/sai "${a}" cần đúng 4 chữ d/s` });
  } else {
    out.tln = a.slice(0, 200);
  }
  return out;
}
