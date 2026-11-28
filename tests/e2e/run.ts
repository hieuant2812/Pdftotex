/**
 * Kiểm thử end-to-end trên trình duyệt thật (Chromium/Playwright) với web server + worker đang chạy.
 *   E2E_BASE_URL=http://localhost:3100 npm run test:e2e
 * Ảnh chụp màn hình lưu vào E2E_SHOTS_DIR (mặc định ./test-results/e2e).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type Page } from "playwright";
import { makePdf, makeTextImage } from "../helpers/fixtures";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const SHOTS = process.env.E2E_SHOTS_DIR ?? path.join(process.cwd(), "test-results", "e2e");
const stamp = Date.now();

let passed = 0;
const failures: string[] = [];
async function step(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(`${name}: ${(e as Error).message}`);
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split("\n")[0]}`);
  }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });

async function drag(page: Page, sel: string, from: [number, number], to: [number, number]) {
  const box = (await page.locator(sel).boundingBox())!;
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * ((from[0] + to[0]) / 2), box.y + box.height * ((from[1] + to[1]) / 2), { steps: 5 });
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 5 });
  await page.mouse.up();
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mx-e2e-"));
  const pdfPath = path.join(tmp, "De kiem tra cuoi ky I Toan 12.pdf");
  fs.writeFileSync(pdfPath, await makePdf(3));
  const skewPath = path.join(tmp, "anh-chup-nghieng.png");
  fs.writeFileSync(skewPath, await makeTextImage({ rotate: 3 }));
  const fakePath = path.join(tmp, "virus.pdf");
  fs.writeFileSync(fakePath, Buffer.concat([Buffer.from("MZ"), Buffer.alloc(200)]));

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: "vi-VN" });
  const page = await ctx.newPage();
  const email = `gv${stamp}@truong.edu.vn`;
  let examUrl = "";

  console.log(`E2E trên ${BASE}`);

  await step("Chưa đăng nhập bị chuyển về trang đăng nhập", async () => {
    await page.goto(`${BASE}/dashboard`);
    await page.waitForURL(/\/login/);
    await shot(page, "01-login");
  });

  await step("Đăng ký tài khoản giáo viên và vào Dashboard", async () => {
    await page.goto(`${BASE}/register`);
    await page.fill("#fullName", "Thầy Kiểm Thử");
    await page.fill("#school", "THPT Thử Nghiệm");
    await page.fill("#email", email);
    await page.fill("#password", "ngan");
    await page.click("button[type=submit]");
    await page.getByText(/tối thiểu 10 ký tự/i).first().waitFor();
    await page.fill("#password", "MatKhau2026");
    await page.click("button[type=submit]");
    await page.waitForURL(/\/dashboard/);
    await page.getByText("Xin chào, Thầy Kiểm Thử").waitFor();
  });

  await step("Từ chối file độc hại đổi đuôi .pdf", async () => {
    await page.goto(`${BASE}/exams`);
    await page.setInputFiles("[data-testid=file-input]", fakePath);
    await page.getByRole("button", { name: /Tải lên và tách trang/ }).click();
    await page.getByText(/không phải PDF hoặc ảnh hợp lệ/).waitFor();
    await page.getByRole("button", { name: "Bỏ file" }).click();
  });

  await step("Kéo thả/chọn PDF 3 trang, nhập thông tin đề, tải lên và tách trang", async () => {
    await page.setInputFiles("[data-testid=file-input]", pdfPath);
    await page.selectOption("#m-grade", "12");
    await page.selectOption("#m-sem", "HK1");
    await page.fill("#m-type", "Cuối kỳ");
    await page.fill("#m-dur", "90");
    await shot(page, "02-upload");
    await page.getByRole("button", { name: /Tải lên và tách trang/ }).click();
    await page.waitForURL(/\/exams\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    examUrl = page.url();
    const title = await page.locator("h1").first().innerText();
    assert(title === "De kiem tra cuoi ky I Toan 12", `tên đề tự điền sai: "${title}"`);
    await page.getByText("Đã tách trang").first().waitFor({ timeout: 60_000 });
    await page.getByText("1/3").waitFor();
    const thumbs = await page.locator("aside img[alt^='Trang ']").count();
    assert(thumbs === 3, `cần 3 thumbnail, thấy ${thumbs}`);
    await page.locator("img[alt='Trang 1']").last().evaluate((img: HTMLImageElement) => img.complete || new Promise((r) => (img.onload = r)));
    await shot(page, "03-viewer");
  });

  await step("Zoom, chuyển trang, xoay trang (lưu vào DB)", async () => {
    await page.getByRole("button", { name: "Phóng to" }).click();
    await page.getByText("125%").waitFor();
    await page.getByRole("button", { name: "Trang sau" }).click();
    await page.getByText("2/3").waitFor();
    const resp = page.waitForResponse((r) => r.url().includes("/pages/") && r.request().method() === "PATCH");
    await page.getByRole("button", { name: "Xoay phải" }).click();
    assert((await resp).ok(), "PATCH xoay trang lỗi");
    await page.getByRole("button", { name: "Xoay trái" }).click();
    await page.getByRole("button", { name: "Thu nhỏ" }).click();
    await page.getByRole("button", { name: "Trang trước" }).click();
    await page.getByText("1/3").waitFor();
  });

  await step("Bỏ chọn trang 3 khỏi danh sách xử lý", async () => {
    await page.getByLabel("Chọn trang 3").uncheck();
    await page.getByText("Chọn 2/3 trang").waitFor();
  });

  await step("Đánh dấu vùng câu hỏi và vùng hình vẽ (hình không gian)", async () => {
    await page.getByRole("button", { name: "Vùng câu hỏi" }).click();
    await drag(page, "[data-testid=region-overlay]", [0.08, 0.06], [0.9, 0.18]);
    await page.getByTestId("region-list").getByText("Câu 1").waitFor();
    await page.getByRole("button", { name: "Vùng hình vẽ" }).click();
    await page.selectOption("select[aria-label='Loại hình']", "solid_geometry");
    await drag(page, "[data-testid=region-overlay]", [0.55, 0.25], [0.9, 0.4]);
    await page.getByTestId("region-list").getByText("Hình 1").waitFor();
    await page.getByTestId("region-list").getByText(/Hình học không gian/).waitFor();
    await shot(page, "04-regions");
  });

  await step("Tải lại trang: vùng, góc xoay, lựa chọn trang được giữ nguyên", async () => {
    await page.reload();
    await page.getByTestId("region-list").getByText("Câu 1").waitFor();
    await page.getByText("Chọn 2/3 trang").waitFor();
    await page.getByTestId("region-list").getByText("Hình 1").click();
  });

  await step("Bảng chất lượng trang và chế độ tăng tương phản", async () => {
    await page.getByRole("button", { name: "Chất lượng" }).click();
    await page.getByText("Độ nét (Laplacian)").waitFor();
    const resp = page.waitForResponse((r) => r.url().includes("variant=enhanced"));
    await page.getByTitle("Tăng tương phản").click();
    assert((await resp).ok(), "ảnh tăng tương phản lỗi");
    await page.getByTitle("Tăng tương phản").click();
  });

  await step("Sửa thông tin đề", async () => {
    await page.getByRole("button", { name: "Thông tin đề" }).click();
    await page.fill("#m-school", "THPT Thử Nghiệm");
    await page.selectOption("#m-year", { index: 2 });
    await page.getByRole("button", { name: "Lưu thông tin" }).click();
    await page.getByText("Đã lưu thông tin đề.").waitFor();
  });

  await step("Ảnh chụp nghiêng được phát hiện và cảnh báo", async () => {
    await page.goto(`${BASE}/exams`);
    await page.setInputFiles("[data-testid=file-input]", skewPath);
    await page.getByRole("button", { name: /Tải lên và tách trang/ }).click();
    await page.waitForURL(/\/exams\/[0-9a-f-]{36}$/);
    await page.getByText("Đã tách trang").first().waitFor({ timeout: 60_000 });
    await page.getByRole("button", { name: "Chất lượng" }).click();
    await page.getByText(/có thể bị nghiêng khoảng/).waitFor();
    await shot(page, "05-quality");
    await page.getByRole("button", { name: /Lưu chỉnh nghiêng/ }).click();
    await page.getByText(/Chỉnh nghiêng đã lưu/).locator("..").getByText(/-3|-2\.9|-3\.1/).waitFor();
  });

  await step("Dashboard hiển thị số liệu thật", async () => {
    await page.goto(`${BASE}/dashboard`);
    const exams = await page.locator("p:text('Đề đã tải') + p").innerText();
    const pages = await page.locator("p:text('Trang đã xử lý') + p").innerText();
    assert(exams === "2" && pages === "4", `Dashboard: ${exams} đề, ${pages} trang`);
    await page.getByText("Đánh dấu vùng").first().waitFor();
    await shot(page, "06-dashboard");
  });

  await step("History liệt kê tác vụ hoàn thành và nhật ký", async () => {
    await page.goto(`${BASE}/history`);
    assert((await page.getByText("Hoàn thành").count()) >= 2, "thiếu tác vụ hoàn thành");
    await page.getByText("Tải đề lên").first().waitFor();
  });

  await step("Settings: lưu nhà cung cấp AI (key không hiển thị lại), kiểm tra kết nối báo kết quả thật", async () => {
    await page.goto(`${BASE}/settings`);
    await page.getByText(/lớp 10: 264 dạng/).waitFor();
    await page.fill("#p-name", "Claude thử");
    await page.fill("#p-key", "sk-ant-khong-hop-le-WXYZ");
    await page.getByRole("button", { name: "Thêm nhà cung cấp" }).click();
    await page.getByText("key …WXYZ").waitFor();
    assert(!(await page.content()).includes("sk-ant-khong-hop-le"), "API key bị lộ ra trang");
    await page.getByRole("button", { name: "Kiểm tra", exact: true }).click();
    await page.getByText(/Kết nối thất bại/).first().waitFor({ timeout: 20_000 });
    await page.getByPlaceholder(/Model/).first().fill("claude-sonnet-5-5");
    await page.getByRole("button", { name: "Đặt model chính" }).first().click();
    await page.getByText(/Chính:/).first().waitFor();
    await shot(page, "07-settings");
  });

  // Kết quả "chat AI" để dán. Mặc định là đoạn mẫu; đặt E2E_PASTE_FILE để dùng bản chép từ đề thật.
  const pasteText = process.env.E2E_PASTE_FILE
    ? fs.readFileSync(process.env.E2E_PASTE_FILE, "utf8")
    : String.raw`\cauTN[cau=1,muc=NB]{Giá trị của $\log_2 8$ là}{$2$.}{$3$.}{$4$.}{$8$.}

\cauDS[cau=1,muc=TH]{Cho hàm số $y=2^x$.}{
  \y{Hàm số đồng biến trên $\mathbb{R}$}{d}
  \y{Đồ thị đi qua $(0;0)$}{s}
  \y{$y(1)=2$}{d}
  \y{Tập giá trị là $(0;+\infty)$}{d}
}

\cauTLN[cau=1,muc=VD]{Tính $\log_3 81$.}{4}`;
  const pasteCount = (pasteText.match(/\\cau(TN|DS|TLN)\b/g) ?? []).length;

  await step("Tách câu hỏi bằng chế độ chép-dán: lời nhắc, xem trước, lưu, hiển thị công thức", async () => {
    await page.goto(examUrl);
    await page.getByTestId("open-questions").click();
    await page.waitForURL(/\/questions$/);
    await page.getByTestId("page-card-1").getByRole("button", { name: "Chép-dán" }).click();
    await page.getByTestId("manual-panel").waitFor();
    await page.locator("summary", { hasText: "Xem lời nhắc" }).click();
    const prompt = await page.getByTestId("prompt-text").inputValue();
    assert(prompt.includes("\\cauTN") && prompt.includes("trang 1/3"), "lời nhắc thiếu mẫu lệnh hoặc số trang");
    await page.getByTestId("paste-box").fill("\\cauTN{thiếu}{phương án}");
    await page.getByTestId("paste-preview").getByText(/1 trắc nghiệm/).waitFor();
    await page.getByTestId("paste-preview").getByText(/chỉ đọc được 2 nhóm/).waitFor();
    await page.getByTestId("paste-box").fill("```latex\n" + pasteText + "\n```");
    await page.getByTestId("paste-preview").getByText(new RegExp(`Đọc được ${pasteCount} câu`)).waitFor();
    await shot(page, "09-paste");
    await page.getByTestId("save-paste").click();
    await page.getByTestId("manual-msg").getByText(new RegExp(`Đã lưu ${pasteCount} câu`)).waitFor({ timeout: 15_000 });
    const cards = await page.getByTestId("question-card").count();
    assert(cards === pasteCount, `cần ${pasteCount} câu, thấy ${cards}`);
    assert((await page.locator("[data-testid=question-list] .katex").count()) > pasteCount, "công thức không được hiển thị bằng KaTeX");
    await page.getByTestId("page-card-1").getByText("Đã đọc").waitFor();
    await page.getByRole("button", { name: "Đóng" }).click();
    await shot(page, "10-questions");
  });

  await step("Sửa câu: thêm đáp án, chốt mức; lưu phiên bản mới", async () => {
    const card = page.getByTestId("question-card").first();
    await card.getByText("Chưa có đáp án", { exact: true }).waitFor();
    await card.getByRole("button", { name: "Sửa" }).click();
    const latex = await card.getByTestId("edit-latex").inputValue();
    await card.getByTestId("edit-latex").fill(latex.replace(/^\\cauTN\[/, "\\cauTN[dung=A,"));
    await card.getByTestId("edit-level").selectOption("NB");
    await card.getByTestId("edit-save").click();
    await card.getByText("Mức NB").waitFor();
    await card.getByText("đã sửa (v2)").waitFor();
    assert((await card.getByText("Chưa có đáp án", { exact: true }).count()) === 0, "vẫn báo chưa có đáp án sau khi sửa");
  });

  await step("Chọn dạng trong danh mục + mức → cấp mã theo quy ước; đổi mức chỉ đổi phần mức", async () => {
    const card = page.getByTestId("question-card").first();
    await card.getByTestId("open-code").click();
    await card.getByTestId("type-filter").fill("cực trị");
    const value = await card.locator("[data-testid=type-select] option").nth(1).getAttribute("value");
    assert(value, "danh mục dạng lớp 12 không có dạng chứa 'cực trị'");
    await card.getByTestId("type-select").selectOption(value!);
    await card.getByTestId("code-level").selectOption("NB");
    await card.getByTestId("assign-code").click();
    const code = await card.getByTestId("question-code").innerText();
    assert(/^T12-C\d+-B\d+-D\d{3}-NB-001$/.test(code), `mã sai mẫu: ${code}`);
    await card.getByTestId("open-code").click();
    await card.getByTestId("code-level").selectOption("TH");
    await card.getByTestId("assign-code").click();
    await card.getByTestId("question-code").getByText(code.replace("-NB-", "-TH-")).waitFor();
    await card.getByText("(mã cũ: 1)").waitFor();
    await shot(page, "12-question-code");
  });

  await step("Xuất file trondethi: câu đủ đáp án xuất được, câu thiếu đáp án để chú thích", async () => {
    const res = await page.request.get(`${examUrl.replace("/exams/", "/api/exams/")}/export`);
    assert(res.status() === 200, `xuất file lỗi ${res.status()}`);
    const tex = await res.text();
    assert(/^\\cauTN\[id=T12-C\d+-B\d+-D\d{3}-TH-001,muc=TH/m.test(tex), "thiếu câu TN đã có đáp án với mã theo quy ước và mức");
    assert(!/^\\cau[A-Z]+\[[^\n]*(cau=|dung=|hinh=)/m.test(tex), "file xuất còn khóa nội bộ, gói trondethi sẽ báo lỗi");
    assert(res.headers()["content-disposition"]?.includes(".tex"), "không tải về dạng file .tex");
  });

  await step("Giải bằng chép-dán: SymPy xác nhận đáp án đúng, bác đáp án sai; nhận đề xuất dạng/mức một lần bấm", async () => {
    await page.reload();
    await page.getByTestId("solve-manual-open").click();
    await page.getByTestId("solve-panel").waitFor();
    await page.locator("[data-testid=solve-panel] summary", { hasText: "Xem lời nhắc" }).first().click();
    const prompt = await page.getByTestId("solve-prompt-text").first().inputValue();
    assert(prompt.includes("\\giai[id=") && /^C\d+-B\d+-D\d+ \| /m.test(prompt), "lời nhắc giải thiếu mẫu lệnh hoặc danh mục dạng");
    assert(!/dung=/.test(prompt.split("Các câu cần giải:")[1] ?? ""), "lời nhắc lộ đáp án đã có");
    const blocks = [...prompt.matchAll(/% id=(\S+)\n([\s\S]*?)(?=\n\n% id=|$)/g)].map((m) => ({ id: m[1], code: m[2] }));
    const idOf = (needle: string) => blocks.find((b) => b.code.includes(needle))?.id;
    const q3 = idOf("10^{1-5x}");
    const q4 = idOf("5^{x+2}<5^{2x}");
    assert(q3 && q4, "không tìm thấy câu trong lời nhắc");
    const dkey = /^(C\d+-B\d+-D\d+) \| /m.exec(prompt)![1];
    const answer = [
      `\\giai[id=${q3},dapan=C,muc=NB,dang=${dkey},kiemtra={loai=nghiem; pt=10^(1-5*x)=1000000; bien=x; dapan=-1}]{$10^{1-5x}=10^6\\Leftrightarrow x=-1$. Chọn C.}`,
      `\\giai[id=${q4},dapan=C,muc=TH,kiemtra={loai=bpt; bpt=5^(x+2)<5^(2*x); bien=x; dapan=(1;+oo)}]{Sai cố ý để kiểm tra.}`,
    ].join("\n\n");
    await page.getByTestId("solve-paste").fill(answer);
    await page.getByTestId("solve-preview").getByText(/Đọc được 2 câu, 2 câu có đặc tả/).waitFor();
    await page.getByTestId("solve-save").click();
    await page.getByTestId("solve-report").getByText(/nhận 1 đáp án mới\. SymPy: 1 khớp, 1 không khớp/).waitFor({ timeout: 30_000 });
    const c3 = page.getByTestId("question-card").filter({ hasText: "1000000" });
    await c3.getByTestId("check-badge").getByText("✓ SymPy khớp").waitFor();
    await c3.getByTestId("answer-source").getByText("Đáp án AI").waitFor();
    const c4 = page.getByTestId("question-card").filter({ hasText: "Giải bất phương trình" }).first();
    await c4.getByTestId("check-badge").getByText("✗ SymPy không khớp").waitFor();
    await c4.getByText("Chưa có đáp án", { exact: true }).waitFor();
    await c4.getByText(/Không nhận đáp án AI C vì SymPy không khớp/).waitFor();
    await shot(page, "13-solve");
    await c3.getByTestId("accept-suggestion").click();
    const code = await c3.getByTestId("question-code").innerText();
    assert(/^T12-C\d+-B\d+-D\d{3}-NB-\d{3}$/.test(code), `mã sau khi nhận đề xuất sai mẫu: ${code}`);
    await page.getByRole("button", { name: "Đóng" }).first().click();
  });

  await step("Đọc bằng AI với key sai: báo lỗi thật từ nhà cung cấp, không tạo câu giả", async () => {
    await page.reload();
    await page.getByTestId("extract-ai").click();
    await page.getByTestId("page-card-2").getByText("Lỗi").waitFor({ timeout: 90_000 });
    await page.getByTestId("page-card-1").getByText(/AI không đọc được trang/).waitFor({ timeout: 90_000 });
    // Trang 1 đã có kết quả chép-dán nên vẫn "Đã đọc"; chỉ ghi thêm lý do AI lỗi.
    await page.getByTestId("page-card-1").getByText("Đã đọc").waitFor();
    const msg = await page.getByTestId("page-card-2").innerText();
    assert(/HTTP 401|authentication|invalid/i.test(msg), `thông báo lỗi không phải lỗi thật từ nhà cung cấp: ${msg}`);
    const cards = await page.getByTestId("question-card").count();
    assert(cards === pasteCount, `số câu thay đổi sau khi AI lỗi: ${cards}`);
    await shot(page, "11-ai-error");
  });

  await step("TikZ Studio: dựng hình chóp, máy tính nét khuất, biên dịch thật, lưu, duyệt", async () => {
    await page.goto(`${BASE}/tikz-studio`);
    await page.getByTestId("tikz-mode-geometry").click();
    await page.getByTestId("tikz-preset").selectOption("pyramid");
    await page.getByTestId("tikz-build").click();
    await page.getByTestId("tikz-build-checks").getByText("Khuất: DC, AD, DS, SO", { exact: false }).waitFor();
    const code = await page.getByTestId("tikz-code").inputValue();
    assert(/\\draw\[dashed[^\]]*\] \(D\)--\(S\);/.test(code), "cạnh DS không được vẽ nét đứt");
    await page.getByTestId("tikz-compile").click();
    await page.getByTestId("tikz-preview").waitFor({ timeout: 60_000 });
    await page.getByTestId("tikz-check-status").getByText("Biên dịch được, chờ duyệt").waitFor();
    const nat = await page.getByTestId("tikz-preview").evaluate((img: HTMLImageElement) => img.naturalWidth);
    assert(nat > 100, `ảnh xem trước không hợp lệ (rộng ${nat}px)`);
    await page.getByTestId("tikz-title").fill("Chóp tứ giác đều e2e");
    await page.getByTestId("tikz-save").click();
    await page.getByTestId("tikz-saved-status").getByText("Biên dịch được, chờ duyệt").waitFor({ timeout: 60_000 });
    await page.getByTestId("tikz-approve").click();
    await page.getByTestId("tikz-saved-status").getByText("Giáo viên đã duyệt").waitFor({ timeout: 30_000 });
    await shot(page, "16-tikz-pyramid");
  });

  await step("TikZ Studio: sửa tay sai nét khuất bị phát hiện, mất duyệt, không duyệt lại được", async () => {
    const code = await page.getByTestId("tikz-code").inputValue();
    await page.getByTestId("tikz-code").fill(code.replace(/\\draw\[dashed,line width=\.5pt\] \(D\)--\(S\);/, "\\draw[line width=.7pt] (D)--(S);"));
    await page.getByTestId("tikz-compile").click();
    await page.getByTestId("tikz-checks").getByText(/DS phải là nét đứt/).waitFor({ timeout: 60_000 });
    await page.getByTestId("tikz-save").click();
    await page.getByTestId("tikz-saved-status").getByText("Cần giáo viên xem lại").waitFor({ timeout: 60_000 });
    assert(await page.getByTestId("tikz-approve").isDisabled(), "vẫn duyệt được hình sai nét khuất");
    await page.locator("[data-testid=tikz-versions] summary").click();
    await page.getByTestId("tikz-versions").getByText("v2").waitFor();
  });

  await step("TikZ Studio: đồ thị và bảng biến thiên do SymPy tính, biên dịch thật", async () => {
    await page.getByTestId("tikz-new").click();
    await page.getByTestId("tikz-mode-graph").click();
    await page.getByTestId("tikz-expr").fill("(2*x+1)/(x-1)");
    await page.getByTestId("tikz-build").click();
    await page.getByTestId("tikz-build-checks").getByText(/tiệm cận đứng x = 1; tiệm cận ngang y = 2/).waitFor({ timeout: 30_000 });
    await page.getByTestId("tikz-compile").click();
    await page.getByTestId("tikz-check-status").getByText("Biên dịch được, chờ duyệt").waitFor({ timeout: 60_000 });
    await shot(page, "17-tikz-graph");
    await page.getByTestId("tikz-mode-variation").click();
    await page.getByTestId("tikz-expr").fill("x^3-3*x+2");
    await page.getByTestId("tikz-build").click();
    await page.getByTestId("tikz-build-checks").getByText(/Dấu đạo hàm khớp chiều mũi tên/).waitFor({ timeout: 30_000 });
    await page.getByTestId("tikz-compile").click();
    await page.getByTestId("tikz-check-status").getByText("Biên dịch được, chờ duyệt").waitFor({ timeout: 60_000 });
    await shot(page, "18-tikz-variation");
    await page.getByTestId("tikz-mode-code").click();
    await page.getByTestId("tikz-code").fill("\\begin{tikzpicture}\\node{\\input{/etc/passwd}};\\end{tikzpicture}");
    await page.getByTestId("tikz-compile").click();
    await page.getByTestId("tikz-checks").getByText(/Không cho phép/).waitFor({ timeout: 30_000 });
  });

  await step("Ngân hàng: tìm theo mã, mở màn hình duyệt, duyệt câu đủ đáp án", async () => {
    await page.goto(`${BASE}/question-bank`);
    await page.getByTestId("bank-search").fill("T12-C");
    await page.getByTestId("bank-item").first().waitFor({ timeout: 15_000 });
    const item = page.getByTestId("bank-item").filter({ hasText: /-TH-001/ }).first();
    await item.getByRole("checkbox").check();
    await page.getByTestId("bank-review-selected").click();
    await page.waitForURL(/\/question-bank\/review/);
    await page.getByTestId("review-latex").waitFor();
    await page.getByTestId("review-approve").click();
    await page.getByTestId("review-status").getByText("Đã duyệt").waitFor({ timeout: 15_000 });
    await shot(page, "19-review");
    await page.goto(`${BASE}/question-bank`);
    await page.getByTestId("bank-search").fill("khong co cau nay xyz");
    await page.getByTestId("bank-total").getByText(/^0/).waitFor({ timeout: 15_000 });
  });

  await step("LaTeX Studio: sinh tài liệu từ đề, biên dịch thật, lỗi chỉ đúng dòng, xuất .zip đã kiểm tra", async () => {
    const examId = examUrl.split("/").pop()!;
    await page.goto(`${BASE}/latex-editor`);
    await page.getByTestId("latex-new-exam").selectOption(examId);
    await page.getByTestId("latex-create").click();
    await page.getByTestId("latex-source").waitFor({ timeout: 30_000 });
    await page.getByTestId("latex-compile").click();
    await page.getByTestId("latex-compile-status").getByText(/Biên dịch được · \d+ trang/).waitFor({ timeout: 120_000 });
    await page.getByTestId("latex-preview").waitFor();
    await shot(page, "20-latex");
    const src = await page.getByTestId("latex-source").inputValue();
    const lines = src.split("\n");
    const at = lines.findIndex((l) => l.startsWith("\\begin{document}")) + 2;
    await page.getByTestId("latex-source").fill([...lines.slice(0, at), "\\lenhkhongco", ...lines.slice(at)].join("\n"));
    await page.getByTestId("latex-compile").click();
    await page.getByTestId("latex-errors").getByText(`dòng ${at + 1}`).waitFor({ timeout: 120_000 });
    await page.getByTestId("latex-source").fill(src);
    await page.getByTestId("latex-compile").click();
    await page.getByTestId("latex-compile-status").getByText(/Biên dịch được/).waitFor({ timeout: 120_000 });
    // Bản cuối bị chặn khi đề còn câu chưa có đáp án; bản nháp xuất được.
    await page.getByTestId("latex-export-zip").click();
    await page.getByTestId("latex-export-result").getByText(/Chưa xuất được/).waitFor({ timeout: 120_000 });
    await page.getByTestId("latex-export-result").getByText(/Chưa có đáp án đúng/).first().waitFor();
    await page.getByTestId("latex-final").uncheck();
    await page.getByTestId("latex-export-zip").click();
    await page.getByTestId("latex-export-result").getByText(/đã mở lại gói và kiểm tra từng file/).waitFor({ timeout: 120_000 });
    const href = await page.getByTestId("latex-download").getAttribute("href");
    const dl = await page.request.get(`${BASE}${href}`);
    assert(dl.status() === 200 && (await dl.body()).subarray(0, 2).toString() === "PK", "file zip tải về không hợp lệ");
  });

  await step("Exam Builder: ma trận, thiếu câu báo đỏ, sinh 2 mã đề có đáp án, mở trong LaTeX Studio", async () => {
    await page.goto(`${BASE}/exam-builder`);
    await page.getByTestId("eb-new").click();
    await page.getByTestId("eb-name").fill("Đề e2e");
    await page.getByTestId("eb-approved").uncheck();
    await page.getByTestId("eb-shortage").waitFor({ timeout: 15_000 }); // mặc định 12/4/6 câu: ngân hàng e2e không đủ
    await page.getByTestId("eb-manual-cells").check();
    for (const k of ["TN", "DS", "TLN"]) for (const l of ["NB", "TH", "VD"]) await page.getByTestId(`eb-cell-${k}-${l}`).fill("0");
    await page.getByTestId("eb-cell-TN-TH").fill("1");
    await page.getByTestId("eb-versions").fill("2");
    await page.getByTestId("eb-plan").getByText("Tổng 1 câu").waitFor();
    await page.getByTestId("eb-generate").click();
    await page.getByTestId("eb-result").waitFor({ timeout: 30_000 });
    await page.getByTestId("eb-key").getByText("101").waitFor();
    await page.getByTestId("eb-key").getByText("102").waitFor();
    await shot(page, "21-exam-builder");
    const csv = await page.request.get(`${BASE}${await page.getByTestId("eb-csv").getAttribute("href")}`);
    assert(csv.status() === 200 && (await csv.text()).includes("Mã đề,I.1"), "không tải được đáp án CSV");
    await page.getByTestId("eb-open-doc").click();
    await page.waitForURL(/\/latex-editor\?doc=/);
    await page.getByTestId("latex-compile").click();
    await page.getByTestId("latex-compile-status").getByText(/Biên dịch được/).waitFor({ timeout: 120_000 });
  });

  await step("Math Toolkit: giải phương trình bằng SymPy, thống kê theo SGK", async () => {
    await page.goto(`${BASE}/math-toolkit`);
    await page.getByTestId("tk-expr").fill("x^2-5*x+6=0");
    await page.getByTestId("tk-run").click();
    await page.getByTestId("tk-result").getByText("Giá trị gần đúng: 2, 3").waitFor({ timeout: 30_000 });
    await page.getByTestId("tk-expr").fill("x^2+1=0+import");
    await page.getByTestId("tk-run").click();
    await page.getByTestId("tk-error").waitFor({ timeout: 30_000 });
    await page.getByTestId("tk-tab-stats").click();
    await page.getByTestId("tk-stats-data").fill("1 2 3 4 5 6 7 8");
    await page.getByTestId("tk-stats-result").getByText("2,5 ; 6,5").waitFor();
    await shot(page, "22-toolkit");
  });

  await step("AI Math Assistant: chép-dán, SymPy xác nhận đáp án đúng và bác đáp án sai", async () => {
    await page.goto(`${BASE}/ai-assistant`);
    await page.getByTestId("as-stem").fill("Nghiệm của phương trình $10^{1-5x}=10^6$ là");
    for (const [i, o] of ["$x=1$", "$x=-2$", "$x=-1$", "$x=2$"].entries()) await page.getByTestId(`as-opt-${i}`).fill(o);
    await page.getByTestId("as-solve").click();
    // Tài khoản e2e chỉ có key sai: báo lỗi thật từ nhà cung cấp, không tạo lời giải giả.
    await page.getByTestId("as-error").getByText(/Không gọi được model nào/).waitFor({ timeout: 60_000 });
    assert((await page.getByTestId("as-result").count()) === 0, "có kết quả dù gọi AI lỗi");
    await page.getByTestId("as-output").fill("\\giai[id=Q1,dapan=C,muc=TH,kiemtra={loai=nghiem; pt=10^(1-5*x)=1000000; bien=x; dapan=-1}]{Ta có $1-5x=6$ nên $x=-1$. Chọn C.}");
    await page.getByTestId("as-check").click();
    await page.getByTestId("as-verdict").getByText("SymPy xác nhận đáp án").waitFor({ timeout: 30_000 });
    await page.getByTestId("as-answer").getByText("C").waitFor();
    await shot(page, "23-assistant");
    await page.getByTestId("as-output").fill("\\giai[id=Q1,dapan=A,muc=TH,kiemtra={loai=nghiem; pt=10^(1-5*x)=1000000; bien=x; dapan=1}]{Chọn A.}");
    await page.getByTestId("as-check").click();
    await page.getByTestId("as-verdict").getByText("SymPy tính ra KHÁC đáp án AI").waitFor({ timeout: 30_000 });
  });

  await step("TikZ Studio: hình nón với đường sinh tiếp xúc elip đáy, biên dịch thật", async () => {
    await page.goto(`${BASE}/tikz-studio`);
    await page.getByTestId("tikz-mode-revolution").click();
    await page.getByTestId("tikz-rev-solid").selectOption("cone");
    await page.getByTestId("tikz-build").click();
    await page.getByTestId("tikz-build-checks").getByText(/tiếp xúc elip đáy/).waitFor({ timeout: 30_000 });
    await page.getByTestId("tikz-compile").click();
    await page.getByTestId("tikz-check-status").getByText("Biên dịch được, chờ duyệt").waitFor({ timeout: 60_000 });
    await shot(page, "24-tikz-cone");
  });

  await step("Tài khoản: đổi mật khẩu, tải dữ liệu; giáo viên thường không vào được trang quản trị", async () => {
    await page.goto(`${BASE}/settings`);
    await page.getByTestId("acc-cur").fill("MatKhau2026");
    await page.getByTestId("acc-new").fill("MatKhauMoi2027");
    await page.getByTestId("acc-new2").fill("MatKhauMoi2027");
    await page.getByTestId("acc-change").click();
    await page.getByTestId("acc-msg").getByText("Đã đổi mật khẩu.").waitFor({ timeout: 15_000 });
    const zip = await page.request.get(`${BASE}/api/account/export`);
    assert(zip.status() === 200 && (await zip.body()).subarray(0, 2).toString() === "PK", "tải dữ liệu không ra file zip");
    const admin = await page.request.get(`${BASE}/api/admin/users`);
    assert(admin.status() === 403, `API quản trị mong đợi 403, nhận ${admin.status()}`);
    await page.goto(`${BASE}/admin`);
    await page.waitForURL(/\/dashboard/);
  });

  await step("Giáo viên khác không mở được đề, không tải được ảnh trang", async () => {
    const ctx2 = await browser.newContext();
    const p2 = await ctx2.newPage();
    await p2.goto(`${BASE}/register`);
    await p2.fill("#fullName", "Cô Khác");
    await p2.fill("#email", `khac${stamp}@truong.edu.vn`);
    await p2.fill("#password", "MatKhau2026");
    await p2.click("button[type=submit]");
    await p2.waitForURL(/\/dashboard/);
    const res = await p2.goto(examUrl);
    assert(res?.status() === 404, `mong đợi 404, nhận ${res?.status()}`);
    const api = await p2.request.get(`${examUrl.replace("/exams/", "/api/exams/")}`);
    assert(api.status() === 404, `API mong đợi 404, nhận ${api.status()}`);
    await ctx2.close();
  });

  await step("Responsive iPad/điện thoại: menu thu gọn", async () => {
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, storageState: await ctx.storageState() });
    const mp = await m.newPage();
    await mp.goto(examUrl);
    await mp.getByRole("button", { name: "Mở menu" }).click();
    await mp.getByRole("link", { name: /Question Bank/ }).first().waitFor();
    await mp.screenshot({ path: path.join(SHOTS, "08-mobile.png") });
    await m.close();
  });

  await step("Đăng xuất", async () => {
    await page.goto(`${BASE}/dashboard`);
    await page.getByRole("button", { name: "Đăng xuất" }).first().click();
    await page.waitForURL(/\/login/);
    const res = await page.request.get(`${BASE}/api/stats`);
    assert(res.status() === 401, `sau đăng xuất mong đợi 401, nhận ${res.status()}`);
  });

  await browser.close();
  console.log(`\n${passed} bước đạt, ${failures.length} bước lỗi. Ảnh chụp: ${SHOTS}`);
  if (failures.length) {
    console.log(failures.join("\n"));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
