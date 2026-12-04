import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DepositGuard",
  description: "Deposits for phone orders — no deposit, no cooking.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1d1a16" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" suppressHydrationWarning>
    <body suppressHydrationWarning>{children}</body>
   </html>
  );
}
