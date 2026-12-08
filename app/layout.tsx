import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import AuthProvider from "@/components/AuthProvider";
// 한글: Pretendard Variable (dynamic subset — 쓰는 글자 묶음만 받는다). CDN 대신 같은 파일을 직접 호스팅해 CSP 를 넓히지 않는다
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";

// 영문·숫자: Plus Jakarta Sans (globals.css 의 --font-sans 맨 앞)
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-jakarta", display: "swap" });

export const metadata: Metadata = {
  title: "CareOS 돌봄지도",
  description: "우리 아이 나이·필요한 시간·위치에 맞는 돌봄 시설을 지도에서 찾고, 신청하고, 자리가 나면 알림을 받으세요.",
  icons: { icon: "/icons/icon.svg", apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "CareOS", statusBarStyle: "default" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#fafaf9" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={jakarta.variable}>
      <body className="font-sans">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
