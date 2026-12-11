import Link from "next/link";
import { LogoMark } from "@/components/brand/Logo";
import { NAV_LINKS } from "@/lib/nav";

export function Footer() {
  return (
    <footer className="relative mt-32 overflow-hidden border-t border-line">
      <div className="container-x grid gap-12 py-16 md:grid-cols-12">
        <div className="md:col-span-6">
          <p className="font-display text-[clamp(3rem,9vw,7rem)] font-bold leading-[0.9] tracking-[-0.05em]">
            find songs that <span className="text-sweep">feel</span> the same.
          </p>
        </div>
        <nav aria-label="Footer" className="md:col-span-3 md:col-start-8">
          <p className="eyebrow mb-4">Explore</p>
          <ul className="space-y-2">
            {NAV_LINKS.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="text-fg-2 transition-colors hover:text-fg">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="md:col-span-2">
          <p className="eyebrow mb-4">Engine</p>
          <p className="font-mono text-xs leading-relaxed text-fg-2">
            TF-IDF · cosine
            <br />
            MiniLM embeddings
            <br />
            KMeans · t-SNE
          </p>
        </div>
      </div>
      <div className="container-x flex items-center justify-between border-t border-line py-6 text-xs text-fg-3">
        <span className="inline-flex items-center gap-2">
          <LogoMark className="h-5 w-5" animate={false} /> resonate © {new Date().getFullYear()}
        </span>
        <span className="font-mono">No lyrics are displayed. Keywords, scores &amp; metadata only.</span>
      </div>
    </footer>
  );
}
