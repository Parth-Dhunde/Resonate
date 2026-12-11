import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Manrope, Syne } from "next/font/google";
import { Cursor } from "@/components/layout/Cursor";
import { Footer } from "@/components/layout/Footer";
import { Grain } from "@/components/layout/Grain";
import { Nav } from "@/components/layout/Nav";
import { MiniPlayer } from "@/components/player/MiniPlayer";
import { SmoothScroll } from "@/components/layout/SmoothScroll";
import "./globals.css";

const display = Syne({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-display" });
const body = Manrope({ subsets: ["latin"], variable: "--font-body" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: { default: "resonate: find songs that feel the same", template: "%s · resonate" },
  description: "An NLP-powered song similarity and discovery engine. Lyrics + sound, measured.",
};

export const viewport: Viewport = { themeColor: "#0B0D10" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable}`}>
      <body>
        <SmoothScroll />
        <Nav />
        <main id="main" className="relative min-h-screen">
          {children}
        </main>
        <Footer />
        <MiniPlayer />
        <Grain />
        <Cursor />
      </body>
    </html>
  );
}
