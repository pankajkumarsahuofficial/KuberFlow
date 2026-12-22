import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import ServiceWorker from "@/components/service-worker";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Kuberflow", template: "%s · Kuberflow" },
  description: "Salary, expenses, portfolio and trading tax, all in one place.",
  applicationName: "Kuberflow",
  appleWebApp: { capable: true, title: "Kuberflow", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#047857", viewportFit: "cover" };

/** Sets day or night theme before the first paint, from the saved choice or the phone/computer setting. */
const THEME_SCRIPT = `(function(){try{var m=window.matchMedia("(prefers-color-scheme: dark)");var f=function(){var t=localStorage.getItem("kf_theme")||"system";document.documentElement.dataset.theme=t==="system"?(m.matches?"dark":"light"):t;};f();m.addEventListener("change",f);window.addEventListener("kf-theme",f);}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
