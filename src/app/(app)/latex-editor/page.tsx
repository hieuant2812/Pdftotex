import { ComingSoon } from "@/components/coming-soon";
export const metadata = { title: "LaTeX Editor" };
export default function Page() {
  return (
    <ComingSoon
      href="/latex-editor"
      planned={[
        "Template Manager: tải template .tex, nhận diện preamble, package, macro, môi trường",
        "Hỗ trợ mẫu trondethi (\\cauTN, \\cauDS, \\cauTLN) và ex/choice/loigiai; không hard-code một mẫu duy nhất",
        "Biên dịch XeLaTeX/pdfLaTeX/LuaLaTeX trong sandbox: không shell-escape, không mạng, giới hạn CPU/RAM/thời gian",
        "Syntax highlighting, hiển thị lỗi, tìm/thay thế, AI sửa LaTeX, lưu phiên bản",
        "Xuất .tex, .zip, .json, PDF biên dịch thử",
      ]}
    />
  );
}
