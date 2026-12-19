import type { Metadata } from "next";
import { JetBrains_Mono, Public_Sans } from "next/font/google";
import { TopNav } from "@frontend/components/top-nav";
import { getServerSession } from "@frontend/lib/api-server";
import "@frontend/styles/globals.css";

const publicSans = Public_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-public-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ReturnDesk — Smart Returns & Refund Triage",
  description:
    "Separate customer return submission portal with invoice verification and retailer triage workbench powered by Python FastAPI.",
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
      className={`${publicSans.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-canvas text-ink antialiased">
        <TopNav user={user} />
        <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </body>
    </html>
  );
}
