/**
 * Dựng mô hình hình học từ đề bài bằng AI miễn phí theo kiểu chép-dán: AI chỉ trả về MÔ HÌNH (tọa độ, cách dựng điểm,
 * các mặt, đoạn), còn nét thấy/khuất và mã TikZ do bộ máy hình học tính. AI không viết TikZ.
 */
export function geometryPrompt(problem: string): string {
  return String.raw`Đọc đề toán hình học dưới đây và mô tả hình vẽ bằng MỘT đối tượng JSON theo định dạng sau (không viết TikZ, không giải bài).

{
  "kind": "solid" (hình không gian) hoặc "plane" (hình phẳng),
  "points": { "<tên điểm>": <định nghĩa>, ... },
  "faces": [["S","A","B"], ...]          (chỉ hình không gian: mọi mặt của khối, tên đỉnh theo thứ tự vòng quanh),
  "polygons": [["A","B","C"], ...]       (chỉ hình phẳng: đa giác vẽ nét liền),
  "segments": [{"from":"S","to":"H","style":"aux"}, ...]   (đường cao, đường chéo, đoạn nối thêm),
  "rightAngles": [["S","H","A"], ...]     (góc vuông tại điểm giữa),
  "circles": [{"center":"O","radius":2}]  (nếu có)
}

Định nghĩa điểm (chọn một):
  [x, y] hoặc [x, y, z]                  tọa độ (hình không gian: trục z thẳng đứng, đáy nằm trong mặt z = 0)
  {"mid": ["A","B"]}                       trung điểm
  {"ratio": ["A","B", t]}                  điểm A + t(B − A), ví dụ t = 1/3 ghi 0.3333
  {"centroid": ["A","B","C"]}              trọng tâm
  {"foot": {"from":"S","plane":["A","B","C"]}}   chân đường vuông góc xuống mặt phẳng (hoặc "line": ["A","B"])
  {"intersect": {"line":["A","C"],"line2":["B","D"]}}  giao hai đường thẳng (hoặc "plane": [...] cho giao với mặt phẳng)
  {"translate": {"point":"A","by":["B","C"]}}    A + (C − B)
  {"circumcenter": ["A","B","C"]}, {"incenter": ["A","B","C"]}

Quy tắc:
1. Chọn tọa độ đơn giản, đúng tỉ lệ đề cho (đơn vị khoảng 1–5). Đáy hình chóp/lăng trụ nằm trong mặt z = 0, đỉnh có z > 0.
2. Điểm dựng từ điểm khác (trung điểm, chân đường cao, giao điểm) phải dùng định nghĩa dựng hình, không tự tính tọa độ.
3. Tên điểm đúng như đề (S, A, B, C, D, M, N, H, O...). Chỉ dùng chữ cái, số và dấu phẩy trên (A').
4. Chỉ trả về JSON trong một khối \`\`\`json ... \`\`\`, không giải thích.

Đề bài:
${problem.trim()}`;
}

/** Lấy JSON mô hình từ câu trả lời của AI (khối \`\`\`json, hoặc đoạn {...} ngoài cùng). */
export function extractGeometryJson(text: string): { ok: true; model: Record<string, unknown> } | { ok: false; message: string } {
  const fenced = /```(?:json)?\s*\n([\s\S]*?)```/.exec(text);
  let body = fenced?.[1];
  if (!body) {
    const a = text.indexOf("{");
    const b = text.lastIndexOf("}");
    if (a < 0 || b <= a) return { ok: false, message: "Không thấy JSON trong câu trả lời" };
    body = text.slice(a, b + 1);
  }
  try {
    const model = JSON.parse(body);
    if (!model || typeof model !== "object" || Array.isArray(model)) return { ok: false, message: "JSON phải là một đối tượng {...}" };
    if (model.kind !== "solid" && model.kind !== "plane") return { ok: false, message: 'Thiếu "kind": "solid" hoặc "plane"' };
    if (!model.points || typeof model.points !== "object") return { ok: false, message: 'Thiếu "points"' };
    return { ok: true, model };
  } catch (e) {
    return { ok: false, message: `JSON không hợp lệ: ${(e as Error).message}` };
  }
}
