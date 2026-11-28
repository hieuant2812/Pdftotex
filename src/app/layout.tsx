import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "MathExam AI Professional", template: "%s · MathExam AI" },
  description: "Nền tảng xử lý, biên tập và quản trị ngân hàng đề thi Toán THCS–THPT",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
