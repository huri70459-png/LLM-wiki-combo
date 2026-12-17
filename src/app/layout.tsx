import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ensureTrustBoot } from "@/lib/trust-boot";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Obsidian Sandbox — Local Knowledge + LLM Wiki",
  description:
    "A high-fidelity Obsidian clone with an integrated Karpathy-style LLM Wiki. Markdown notes, wiki links, graph view, command palette, and AI-compiled knowledge.",
  keywords: ["Obsidian", "LLM Wiki", "second brain", "knowledge management", "Markdown", "Next.js"],
  authors: [{ name: "Z.ai" }],
  icons: { icon: "https://z-cdn.chatglm.cn/z-ai/static/logo.svg" },
  openGraph: {
    title: "Obsidian Sandbox",
    description: "Obsidian clone + LLM Wiki",
    siteName: "Obsidian Sandbox",
    type: "website",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Phase 0 trust substrate: once-per-process boot (dead-drop replay,
  // stale-lease reclaim, job worker start) on the first server render.
  await ensureTrustBoot();
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        {children}
      </body>
    </html>
  );
}
