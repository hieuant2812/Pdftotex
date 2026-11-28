# Bảo mật

## Đã triển khai (Phase 1)
| Hạng mục | Cách làm |
|---|---|
| Mật khẩu | scrypt (N=2^17, r=8, p=1), salt ngẫu nhiên; tối thiểu 10 ký tự gồm chữ và số. Thời gian phản hồi như nhau khi email không tồn tại. |
| Phiên | Token 256 bit, chỉ lưu SHA-256 trong DB; cookie httpOnly, SameSite=Lax, Secure khi chạy HTTPS; hết hạn và thu hồi khi đăng xuất. |
| CSRF | SameSite=Lax + kiểm tra `Origin`/`Referer` cùng host cho mọi request thay đổi dữ liệu. |
| Phân quyền | Row Level Security PostgreSQL theo `owner_id`; app kết nối bằng role không có BYPASSRLS; admin không tự đọc đề của giáo viên khác. Test tích hợp xác nhận giáo viên B không đọc/sửa/xóa/chèn được dữ liệu của A. |
| Rate limiting | Đăng ký 5/giờ/IP, đăng nhập 20/15 phút/IP và 8/15 phút/email, upload 30/10 phút/người, kiểm tra AI 10/phút. Hiện lưu trong bộ nhớ tiến trình: khi chạy nhiều instance cần chuyển sang Redis/Postgres. |
| Upload | Kiểm tra magic bytes, khớp phần mở rộng, giới hạn dung lượng/số file/số trang; chặn PDF có `/JavaScript`, `/JS`, `/Launch`, `/EmbeddedFile`, `/RichMedia`, `/XFA`, PDF mã hóa; làm sạch tên file; storage key chỉ do server sinh, chống path traversal. |
| Xử lý PDF | `pdfinfo`/`pdftoppm` gọi bằng `execFile` (không shell), timeout, `SIGKILL`, thư mục tạm riêng xóa ngay; giới hạn kích thước ảnh 4000px và `limitInputPixels` của sharp. |
| File | Không có URL công khai; ảnh trang chỉ phục vụ qua API sau khi kiểm tra quyền; `Cache-Control: private`. |
| API key AI | AES-256-GCM với `APP_ENCRYPTION_KEY` phía server; không bao giờ trả về client (chỉ 4 ký tự cuối); kiểm tra Base URL (HTTPS, chặn mạng nội bộ khi production). |
| Header | CSP chặt (chỉ `self`, `object-src 'none'`), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`; HSTS khi `ENABLE_HSTS=1`; tắt `X-Powered-By`. |
| Biên dịch LaTeX/TikZ | Hộp cát mức tiến trình: thư mục tạm, `ulimit` CPU/bộ nhớ/file, không shell-escape, `openin/openout_any=p`, lọc lệnh nguy hiểm trước khi chạy, tối đa 2 lần song song. Chưa tách mạng bằng container. |
| SymPy | Bộ đọc biểu thức riêng (không `eval`/`sympify`), giới hạn thời gian mỗi câu, giới hạn bộ nhớ 1 GB cho tiến trình Python. |
| Tài khoản | Đổi mật khẩu thu hồi các phiên khác; admin khóa tài khoản thu hồi mọi phiên; không thể tự khóa, luôn còn ít nhất một admin. |
| Lỗi | Không trả stack trace; lỗi nội bộ chỉ ghi log server. |
| Audit | `audit_logs` ghi đăng nhập (kể cả thất bại), upload, sửa, xóa, cấu hình AI; role ứng dụng không có quyền UPDATE/DELETE bảng này. |

## Cấu hình bắt buộc khi triển khai
1. Role ứng dụng `NOSUPERUSER NOBYPASSRLS` (`scripts/create-db-role.sql`). Với Supabase: không dùng role `postgres`/service role cho ứng dụng; tạo role riêng.
2. `APP_ENCRYPTION_KEY` ≥ 32 ký tự, sao lưu riêng (mất là không giải mã được API key đã lưu).
3. Chạy sau HTTPS; đặt `APP_URL=https://...` để cookie có cờ Secure.
4. `ALLOW_REGISTRATION=false` sau khi tạo xong tài khoản.

## Kế hoạch (các phase sau)
- LaTeX/TikZ sandbox: xem LATEX_EXPORT.md (không mạng, không shell-escape, giới hạn tài nguyên, lọc lệnh nguy hiểm).
- Quét virus file tải lên (ClamAV) và render PDF trong container cách ly.
- Container biên dịch không mạng (`--network none`) cho LaTeX/TikZ khi triển khai thật.
- Rate limit dùng chung (Redis), 2FA cho admin, token API cho tích hợp.
- Đã làm: quản lý phiên đang mở (Settings), sao lưu/khôi phục (`scripts/backup.sh`, `scripts/restore.sh`).
