import type { Metadata } from "next";
import { Inter } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { Nav } from "@/components/Nav";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: "LinkedIn Co-pilot",
  description:
    "A human-in-the-loop LinkedIn growth co-pilot. It researches, scores and drafts engagement; you review and act weekly.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen font-sans">
        <div className="flex min-h-screen flex-col">
          <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
            <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
              <Link href="/" className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 font-bold text-white">
                  in
                </span>
                <span className="text-lg font-semibold tracking-tight text-slate-900">
                  Co-pilot
                </span>
              </Link>
              <Nav />
            </div>
          </header>
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
          <footer className="border-t border-slate-200 bg-white">
            <div className="mx-auto max-w-6xl px-4 py-4 text-xs text-slate-500">
              Human-in-the-loop by design — this tool drafts and organizes, you review and post.
              It never logs into LinkedIn or acts on your behalf, keeping your account compliant
              with LinkedIn&apos;s User Agreement.
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
