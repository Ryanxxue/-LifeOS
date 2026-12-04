import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: "LifeOS · 生活记录",
  description: "打卡、阅读、学习、身体数据与趋势分析。",
  applicationName: "LifeOS",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg" },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "LifeOS",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#000000",
};

const themeScript = `(function(){try{
var t=localStorage.getItem('lifeos.theme'); if(t==='light'||t==='dark') document.documentElement.setAttribute('data-theme',t);
var g=localStorage.getItem('lifeos.glass'); document.documentElement.setAttribute('data-glass',g==='off'?'off':'on');
}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" data-theme="dark" data-glass="on" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
