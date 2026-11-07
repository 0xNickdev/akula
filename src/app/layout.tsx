import { SITE_URL } from "@/lib/site";
import type { Metadata } from "next";
import Link from "next/link";
import { JetBrains_Mono, Onest } from "next/font/google";
import { Fin } from "@/components/Fin";
import { ThemeToggle } from "@/components/ThemeToggle";
import "./globals.css";
import "./landing.css";

const sans = Onest({ subsets: ["latin", "cyrillic"], variable: "--font-sans", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin", "cyrillic"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  twitter: { card: "summary", site: "@AkulaApp" },
  title: { default: "Akula: verify AI agent skills", template: "%s · Akula" },
  description: "Is a skill safe, and does it actually help your agent? Security scanning and measured effect per model.",
};

// Runs before first paint, so a saved light theme never flashes dark.
const THEME_SCRIPT = `try{var t=localStorage.getItem("akula-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <header className="top">
          <div className="wrap top-row">
            <Link className="brand" href="/"><Fin size={30} /> Akula</Link>
            <nav className="nav" aria-label="Main">
              <Link href="/catalog">Catalog</Link>
              <Link className="nav-optional" href="/evidence">Evidence</Link>
              <Link className="nav-optional" href="/verify">Verify</Link>
              <Link className="nav-optional" href="/methodology">Methodology</Link>
              <ThemeToggle />
              <Link className="button button-primary button-sm" href="/submit">Check a skill</Link>
            </nav>
          </div>
        </header>
        <main id="main">{children}</main>
      </body>
    </html>
  );
}
