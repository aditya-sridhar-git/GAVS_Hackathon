import type { Metadata, Viewport } from "next";
import { Archivo, JetBrains_Mono, Noto_Sans_Devanagari, Space_Grotesk } from "next/font/google";
import "./globals.css";

// Neo-brutalist type: Archivo (black) for display, Space Grotesk for text,
// JetBrains Mono for labels. Noto Sans Devanagari picks up Hindi glyphs.
const display = Archivo({ variable: "--font-display-face", subsets: ["latin"], weight: ["700", "800", "900"] });
const body = Space_Grotesk({ variable: "--font-body", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-mono-face", subsets: ["latin"], weight: ["400", "500", "700"] });
const deva = Noto_Sans_Devanagari({ variable: "--font-deva", subsets: ["devanagari"], weight: ["400", "500", "600", "700"] });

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
  themeColor: "#f3f0e7",
  colorScheme: "light",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${display.variable} ${body.variable} ${mono.variable} ${deva.variable} antialiased`}>{children}</body>
    </html>
  );
}
