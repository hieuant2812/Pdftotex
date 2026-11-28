import { json } from "./http";
import { ExamSetError } from "./repos/exam-sets";

/** Lỗi nghiệp vụ của Exam Builder trả về kèm chi tiết (ví dụ danh sách ô thiếu câu). */
export async function examSetCall(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ExamSetError) return json({ error: e.message, code: "exam_set", ...(e.details ? { details: e.details } : {}) }, { status: e.status });
    throw e;
  }
}
