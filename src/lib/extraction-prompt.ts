/**
 * Lời nhắc đọc một trang đề thi thành mã trondethi. Dùng CHUNG cho:
 *  - gọi AI tự động (Gemini hoặc nhà cung cấp khác) trong job question.extract;
 *  - chế độ chép-dán: giáo viên chép lời nhắc này + ảnh trang vào chat AI miễn phí rồi dán kết quả về.
 * Nhờ dùng chung một định dạng đầu ra, cả hai đường đều qua cùng bộ đọc và bộ kiểm tra (src/lib/trondethi.ts).
 */
export const EXTRACTION_PROMPT_VERSION = "extract-v2";

export const EXTRACTION_SYSTEM = `Bạn là trợ lý số hóa đề thi Toán tiếng Việt. Bạn chép lại CHÍNH XÁC nội dung có trên ảnh, không tự sáng tác, không sửa số liệu.`;

export function extractionPrompt(ctx: { pageNumber?: number; totalPages?: number; grade?: number | null } = {}) {
  const where = ctx.pageNumber ? `Đây là trang ${ctx.pageNumber}${ctx.totalPages ? `/${ctx.totalPages}` : ""} của một đề thi Toán${ctx.grade ? ` lớp ${ctx.grade}` : ""}.` : "Đây là một trang đề thi Toán.";
  return `${where}
Hãy chép mọi câu hỏi trên trang sang mã LaTeX theo gói trondethi, đúng quy tắc sau.

1. Trắc nghiệm 4 phương án (Phần I):
\\cauTN[cau=<số câu trên đề>,muc=<NB|TH|VD>]{<đề bài>}{<PA A>}{<PA B>}{<PA C>}{<PA D>}
   - Giữ ĐÚNG thứ tự A, B, C, D như trên đề.
   - Chỉ thêm khóa dung=<A|B|C|D> khi trang có BẢNG ĐÁP ÁN IN SẴN. Nét khoanh, gạch, tích viết tay KHÔNG phải đáp án (có thể là bài làm sai của học sinh): bỏ qua, không ghi dung=.
2. Đúng/sai (Phần II):
\\cauDS[cau=<số câu>,muc=<NB|TH|VD>]{<đề bài chung>}{
  \\y{<ý a>}{?}
  \\y{<ý b>}{?}
  \\y{<ý c>}{?}
  \\y{<ý d>}{?}
}
   - Cờ: d = Đúng, s = Sai, ? = chưa biết. Chỉ ghi d/s khi có bảng đáp án in sẵn; còn lại ghi ?.
3. Trả lời ngắn (Phần III):
\\cauTLN[cau=<số câu>,muc=<NB|TH|VD>]{<đề bài>}{<đáp án in sẵn hoặc ?>}
4. Câu có hình vẽ, đồ thị, bảng biến thiên: thêm hinh=co vào khóa và ghi trong đề bài một dòng \\textit{[Hình: mô tả ngắn]} ở đúng vị trí. Không vẽ TikZ.
5. Công thức viết bằng LaTeX trong $...$: phân số \\dfrac, vectơ \\overrightarrow{AB}, tập hợp \\mathbb{R}, khoảng (a;b) và đoạn [a;b] dùng dấu chấm phẩy như sách giáo khoa Việt Nam.
6. muc= là ước lượng mức độ nhận thức theo khung 3 mức NB (nhận biết), TH (thông hiểu), VD (vận dụng). Không dùng VDC.
7. Bỏ qua tiêu đề, họ tên, số báo danh, mọi chữ viết tay, số trang, mã đề. KHÔNG chép nét viết tay vào đề bài.
   Số câu (cau=) ghi đúng như in trên đề, kể cả khi đề đánh số lặp lại.
8. Câu bị cắt sang trang sau: chép phần có trên trang này và thêm % TIEP-TRANG-SAU ở dòng ngay sau câu đó.
9. Không viết \\documentclass, \\begin{document}, không giải thích. Chỉ trả về các lệnh \\cauTN, \\cauDS, \\cauTLN, mỗi câu cách nhau một dòng trống.
10. Trang không có câu hỏi nào: chỉ trả về đúng một dòng % KHONG-CO-CAU-HOI`;
}

/** Bóc mã LaTeX khỏi khối \`\`\`latex ... \`\`\` mà model hay thêm vào. */
export function cleanModelOutput(text: string): string {
  const fenced = [...text.matchAll(/```(?:latex|tex)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  return (fenced.length ? fenced.join("\n\n") : text).trim();
}

export const NO_QUESTION_MARK = "% KHONG-CO-CAU-HOI";
