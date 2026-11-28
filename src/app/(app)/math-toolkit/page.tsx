import { ComingSoon } from "@/components/coming-soon";
export const metadata = { title: "Math Toolkit" };
export default function Page() {
  return (
    <ComingSoon
      href="/math-toolkit"
      planned={[
        "Equation Solver, Function Plotter, Derivative / Integral Calculator",
        "Geometry Diagram Builder, TikZ Editor, Formula Library",
        "Variation Table Generator, Sign Table Generator",
        "Công cụ Xác suất – Thống kê",
        "Mọi kết quả xuất được LaTeX/TikZ để đưa vào đề",
      ]}
    />
  );
}
