import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";

// Inter for Latin; Noto Sans Devanagari picks up Hindi glyphs through the font stack.
const body = Inter({ variable: "--font-body", subsets: ["latin"] });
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
  themeColor: "#f5f5f2",
  colorScheme: "light",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${body.variable} ${deva.variable} antialiased`}>{children}</body>
    </html>
  );
}
