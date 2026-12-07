import type { Metadata } from "next";
import "./globals.css";
import { BRAND_NAME, BRAND_TAGLINE, DISCLAIMER } from "@/lib/brand";

export const metadata: Metadata = {
  title: `${BRAND_NAME} · ${BRAND_TAGLINE}`,
  description: DISCLAIMER,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" className="h-full">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
