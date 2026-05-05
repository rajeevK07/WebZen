import type React from "react";
import "./globals.css";
import { Inter, JetBrains_Mono } from "next/font/google";
import type { Metadata } from "next";
import { Sidebar } from "@/components/sidebar";
import AppWalletProvider from "@/components/wallet-provider";
import { Toaster } from "react-hot-toast";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  weight: ["400", "500"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "WebZen — Permanent web hosting on Solana",
  description:
    "WebZen builds your site inside a Nillion nilCC TEE, pins it to Arweave through Irys, and settles the deployment fee on Solana. Verifiable, permanent, censorship-resistant.",
  metadataBase: new URL("https://webzen.app"),
  openGraph: {
    title: "WebZen",
    description:
      "Verifiable builds in nilCC TEE. Permanent storage via Irys. Settled on Solana.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrains.variable}`}>
      <body className="font-sans antialiased bg-wz-bg text-wz-fg">
        <AppWalletProvider>
          <div className="flex min-h-screen">
            <Sidebar />
            <main className="flex-1 md:pl-64">{children}</main>
          </div>
          <Toaster
            position="bottom-right"
            toastOptions={{
              style: {
                background: "var(--wz-surface-2)",
                color: "var(--wz-fg)",
                border: "1px solid var(--wz-border)",
                borderRadius: "10px",
                fontSize: "13px",
                padding: "10px 14px",
              },
              success: { iconTheme: { primary: "var(--wz-accent)", secondary: "var(--wz-bg)" } },
              error:   { iconTheme: { primary: "var(--wz-error)",  secondary: "var(--wz-bg)" } },
            }}
          />
        </AppWalletProvider>
      </body>
    </html>
  );
}
