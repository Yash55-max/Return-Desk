import type { Metadata, Viewport } from "next";
import { DM_Serif_Display, Inter, JetBrains_Mono } from "next/font/google";
import { TopNav } from "@frontend/components/top-nav";
import { PwaManager } from "@frontend/components/pwa-manager";
import { getServerSession } from "@frontend/lib/api-server";
import "@frontend/styles/globals.css";

const dmSerif = DM_Serif_Display({
  subsets: ["latin"],
  weight: ["400"],
  variable: "--font-dm-serif",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ReturnDesk — Invoice-Verified Returns & Refund Triage",
  description:
    "Automated returns verification, Gemini Vision damage inspection, fraud scoring, and policy-backed decisions for customers and retailers.",
  applicationName: "ReturnDesk",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "ReturnDesk",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#dcffdb" },
    { media: "(prefers-color-scheme: dark)", color: "#111411" },
  ],
};

export const dynamic = "force-dynamic";

const THEME_INIT_SCRIPT = `(function(){try{var k='returndesk-theme';var s=localStorage.getItem(k);var d=s?s==='dark':window.matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.classList.toggle('dark',d);}catch(e){}})();`;

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getServerSession();

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${dmSerif.variable} ${inter.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-canvas text-ink antialiased">
        <TopNav user={user} />
        {children}
        <PwaManager />
      </body>
    </html>
  );
}
