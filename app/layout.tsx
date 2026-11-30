import type { Metadata, Viewport } from "next";
import { Baloo_2, Mukta } from "next/font/google";
import "./globals.css";

// Both faces carry Devanagari, so Hindi shops read as well as English ones.
const display = Baloo_2({ variable: "--font-display-face", subsets: ["latin", "devanagari"], weight: ["500", "600", "700"] });
const body = Mukta({ variable: "--font-body", subsets: ["latin", "devanagari"], weight: ["400", "500", "600", "700"] });

export const metadata: Metadata = {
  title: "Dukaan Saathi",
  description: "An AI stock assistant for kiranas: fewer expiries, fewer empty shelves, every order within budget and approved by the owner.",
  applicationName: "Dukaan Saathi",
  appleWebApp: { capable: true, title: "Dukaan Saathi", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#eaf3ee",
  colorScheme: "light",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${display.variable} ${body.variable} antialiased`}>{children}</body>
    </html>
  );
}
