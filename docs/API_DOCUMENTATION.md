# REST API (Phase 1)

- Định dạng JSON; lỗi trả về `{ "error": "<thông báo tiếng Việt>", "code": "<mã>" }`, lỗi dữ liệu thêm `issues`.
- Xác thực: cookie `mx_session` (httpOnly, SameSite=Lax). Thiếu hoặc hết hạn → `401`.
- Request thay đổi dữ liệu phải có `Origin`/`Referer` cùng host (chống CSRF) → nếu sai `403`.
- Dữ liệu của người khác trả về `404` (không tiết lộ là có tồn tại).
- API tích hợp hệ thống ngoài bằng token (Phase 8) sẽ dùng cùng các endpoint với header `Authorization: Bearer`.

## Xác thực
| Method | Đường dẫn | Mô tả |
|---|---|---|
| POST | `/api/auth/register` | `{ email, password, fullName, school? }` → 201, đặt cookie. Người đầu tiên là admin. Giới hạn 5 lần/giờ/IP. |
| POST | `/api/auth/login` | `{ email, password }` → đặt cookie. Giới hạn 20 lần/15 phút/IP và 8 lần/15 phút/email. |
| POST | `/api/auth/logout` | Thu hồi phiên. |

## Đề thi
| Method | Đường dẫn | Mô tả |
|---|---|---|
| GET | `/api/exams?q=&grade=&status=&limit=&offset=` | Danh sách đề của tôi `{ items, total }`. |
| POST | `/api/exams` | multipart: `files` (1–20 file), `mode` = `single` \| `batch`, `metadata` (JSON). → 201 `{ exams: [{examId, jobId}], duplicates }`. |
| GET | `/api/exams/:id` | `{ exam, pages, files, regions, jobs, warnings }`. |
| PATCH | `/api/exams/:id` | Cập nhật metadata (cùng schema lúc tạo). |
| DELETE | `/api/exams/:id` | Xóa mềm đề, hủy job, xóa file trong storage. |
| POST | `/api/exams/:id/reprocess` | Xếp lại job tách trang (chỉ xử lý trang còn thiếu). 409 nếu đang xử lý. |
| POST | `/api/exams/:id/pages` | `{ selectAll: boolean }` chọn/bỏ chọn tất cả trang. |
| PATCH | `/api/exams/:id/pages/:pageId` | `{ rotation?: 0\|90\|180\|270, skewCorrection?: -15..15, isSelected?: boolean }`. |
| GET | `/api/exams/:id/pages/:pageId/image?variant=` | `thumb` (WebP), `original` (PNG), `oriented` (đã xoay, mặc định), `enhanced` (xoay + tăng tương phản). Cache phía server theo góc xoay. |
| GET | `/api/exams/:id/regions` | Danh sách vùng. |
| POST | `/api/exams/:id/regions` | `{ pageId, regionType: question\|figure\|ocr_area, figureKind?, label?, bbox: {x,y,w,h} }` (bbox [0,1] theo ảnh gốc). |
| DELETE | `/api/exams/:id/regions/:regionId` | Xóa mềm vùng. |

Metadata đề:
```json
{ "title": "Đề cuối kỳ I Toán 12", "subject": "Toán", "schoolLevel": "THPT", "grade": 12,
  "academicYear": "2025-2026", "semester": "HK1", "examType": "Cuối kỳ", "schoolName": "...",
  "durationMinutes": 90, "authorName": null, "notes": null }
```

## Tác vụ nền
| Method | Đường dẫn | Mô tả |
|---|---|---|
| GET | `/api/jobs?examId=` | Danh sách job. |
| GET | `/api/jobs/:id` | Chi tiết + 200 dòng log gần nhất. |
| POST | `/api/jobs/:id/retry` | Chạy lại job thất bại/đã hủy (giữ checkpoint). |
| POST | `/api/jobs/:id/cancel` | Hủy job đang chờ/đang chạy (worker dừng sau trang hiện tại). |

## Thống kê, nhật ký, sức khỏe
| GET | `/api/stats` | Số liệu Dashboard. |
|---|---|---|
| GET | `/api/audit?limit=&offset=` | Nhật ký hoạt động. |
| GET | `/api/health` | `{ ok, db }` – dùng cho load balancer. |

## Cấu hình AI
| Method | Đường dẫn | Mô tả |
|---|---|---|
| GET | `/api/settings/ai-providers` | Danh sách (không bao giờ có API key). |
| POST | `/api/settings/ai-providers` | `{ name, provider: anthropic\|openai\|google\|openai_compatible, apiKey, baseUrl? }`. |
| DELETE | `/api/settings/ai-providers/:id` | Xóa (kèm các route dùng nó). |
| POST | `/api/settings/ai-providers/:id/test` | Gọi thật tới nhà cung cấp để liệt kê model. |
| GET / PUT | `/api/settings/ai-routes` | Đọc / lưu model cho tác vụ: `{ task, priority (0 = chính), providerConfigId, model, temperature, maxTokens, timeoutSeconds, maxRetries, inputCostPerMTok, outputCostPerMTok }`. |
| DELETE | `/api/settings/ai-routes/:id` | Xóa route. |

## Đọc đề thành câu hỏi (Phase 2)
| Method | Đường dẫn | Mô tả |
|---|---|---|
| POST | `/api/exams/:id/extract` | Body `{ pageIds?: uuid[] }` (mặc định mọi trang đang chọn). Xếp job `questions.extract`. 409 `no_ai_route` nếu chưa cấu hình model cho tác vụ OCR, 409 `busy` nếu đề đang có job. Giới hạn 20 lần/10 phút. |
| GET | `/api/exams/:id/questions` | Câu hỏi của đề, trạng thái đọc từng trang (kèm lần đọc gần nhất), job đọc gần nhất, `aiConfigured`. |
| POST | `/api/exams/:id/pages/:pageId/extraction` | Chế độ chép-dán. Body `{ rawOutput }` (nguyên văn trả lời của chat AI). 201 khi đọc được câu, 422 khi không có lệnh `\cau...` nào. |
| PATCH | `/api/questions/:qid` | Body `{ latex, difficulty: "NB"|"TH"|"VD"|null }`. `latex` là đúng một lệnh `\cauTN/\cauDS/\cauTLN` (khóa `dung`, `cau`, `hinh` được phép). 400 kèm `issues` nếu còn lỗi cấu trúc. Tạo phiên bản mới. |
| DELETE | `/api/questions/:qid` | Xóa mềm câu hỏi. |
| GET | `/api/exams/:id/export` | Tải file `.tex` cho gói trondethi. Header `X-Exported-Count`, `X-Total-Count`. |

## TikZ Studio (Phase 4)
Mọi route cần đăng nhập; dữ liệu cách ly theo giáo viên (RLS). Biên dịch giới hạn 60 lần / 10 phút, dựng hình 120 lần / 10 phút.

| Route | Mô tả |
|---|---|
| `POST /api/tikz/build` `{spec}` | Dựng mã TikZ từ dữ liệu (mô hình hình học, biểu thức, bảng, số liệu). Chưa biên dịch, chưa lưu. Trả `{ok, tikz, checks, geometry?, table?}`. |
| `POST /api/tikz/check` `{tikz, spec?}` | Biên dịch thật bằng XeLaTeX + kiểm tra; trả `{status, checks, log, widthCm, heightCm, png}` (png là data URL). |
| `GET /api/tikz?questionId=&examId=` | Danh sách hình. |
| `POST /api/tikz` `{title, spec?, tikz, questionId?}` | Lưu hình mới (biên dịch + kiểm tra trước khi lưu), phiên bản 1. |
| `GET/PATCH/DELETE /api/tikz/:id` | Xem, sửa (tạo phiên bản mới, mất duyệt; `origin: "restore"` khi khôi phục), xóa mềm. |
| `POST /api/tikz/:id/approve` | Giáo viên duyệt; 409 khi lỗi biên dịch hoặc còn bước kiểm tra lỗi. |
| `GET /api/tikz/:id/versions` | Lịch sử phiên bản. |
| `GET /api/tikz/:id/image` | Ảnh PNG bản biên dịch gần nhất. |


## LaTeX Studio
| Endpoint | Mô tả |
|---|---|
| `GET/POST /api/latex/templates` | Danh sách mẫu; tạo mẫu (multipart, kèm file `.sty/.cls/.tex/...` ≤ 2 MB). |
| `GET/PATCH/DELETE /api/latex/templates/:id`, `POST/DELETE /api/latex/templates/:id/files` | Sửa mẫu, thêm/bỏ file (`?name=`). |
| `GET/POST /api/latex/documents` | Danh sách; tạo tài liệu `kind: blank | exam` từ `examId`, `questionIds` hoặc `collectionId`. |
| `GET/PATCH/DELETE /api/latex/documents/:id` | Xem, lưu (`origin: edit|autosave|restore`), xóa. |
| `POST /api/latex/documents/:id/compile`, `GET .../pdf`, `GET .../page?n=`, `GET .../versions` | Biên dịch thật, PDF, ảnh từng trang, phiên bản. |
| `GET/POST /api/latex/documents/:id/export` `{format: tex|zip|json|pdf, final}` | Lịch sử xuất; xuất (bản cuối bị chặn khi còn lỗi). `GET /api/exports/:id` tải file. |

## Ngân hàng câu hỏi
| Endpoint | Mô tả |
|---|---|
| `GET /api/questions?q=&grade=&kind=&level=&type=&review=&collection=&exam=&tag=&figure=&answer=&duplicates=` | Tìm kiếm (mã hoặc nội dung không dấu/gần đúng). |
| `GET /api/questions/duplicates`, `POST /api/questions/:id/duplicate {of}` | Cặp gần trùng; đánh dấu bản trùng. |
| `GET /api/questions/:id/similar`, `PUT /api/questions/:id/tags`, `PUT/DELETE /api/questions/:id/draft` | Câu tương tự, thẻ, bản nháp. |
| `POST /api/questions/:id/review {status, note}`, `GET /api/questions/review-queue` | Duyệt / yêu cầu sửa / từ chối. |
| `GET/POST /api/collections`, `PATCH/DELETE /api/collections/:id`, `POST/DELETE /api/collections/:id/items` | Bộ sưu tập. |

## Exam Builder
| Endpoint | Mô tả |
|---|---|
| `POST /api/exam-sets/plan {config}` | Xem trước ma trận: số câu cần/có, ô thiếu, tỉ lệ điểm. Không ghi. |
| `GET/POST /api/exam-sets`, `GET/PATCH/DELETE /api/exam-sets/:id` | Danh sách, tạo, xem chi tiết (câu, mã đề, đáp án), sửa cấu hình, xóa. |
| `POST /api/exam-sets/:id/generate {keepSelection?, allowShortage?}` | Chọn câu và sinh mã đề; 409 kèm `details.shortages` khi thiếu câu. |
| `POST /api/exam-sets/:id/swap {from, to?}` | Đổi một câu lấy câu cùng loại, cùng mức. |
| `GET /api/exam-sets/:id/answers` | Đáp án các mã đề (CSV UTF-8). |

## Toán
| Endpoint | Mô tả |
|---|---|
| `POST /api/math/toolkit {op, expr, var?, order?, a?, b?, at?, side?, mode?}` | SymPy: `solve`, `diff`, `integrate`, `limit`, `simplify`, `evaluate`. 422 kèm lý do khi không tính được. |
| `POST /api/math/assistant/prompt|check|solve` | Prompt chép-dán; đọc và kiểm tra kết quả dán; giải bằng model đã cấu hình. |

## Tài khoản và quản trị
| Endpoint | Mô tả |
|---|---|
| `PUT /api/account/password`, `PATCH /api/account/profile` | Đổi mật khẩu (thu hồi phiên khác), sửa hồ sơ. |
| `GET/DELETE /api/account/sessions` | Phiên đang mở; đăng xuất một phiên (`?id=`). |
| `GET /api/account/export` | Tải dữ liệu của mình (.zip). |
| `GET /api/admin/users`, `PATCH /api/admin/users/:id {isActive?, role?}`, `GET /api/admin/metrics`, `POST /api/admin/cleanup` | Chỉ admin (403 với giáo viên). |
