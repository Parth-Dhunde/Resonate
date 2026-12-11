"use client";

import dynamic from "next/dynamic";
import { SplitWords } from "@/components/motion/Reveal";
import { EqLoader } from "@/components/ui/States";

// d3 + canvas map is heavy: load it client-side only.
const UniverseMap = dynamic(() => import("./UniverseMap"), {
  ssr: false,
  loading: () => <EqLoader label="Mapping the universe…" className="min-h-[60vh] justify-center" />,
});

export default function UniversePage() {
  return (
    <div className="container-x pb-32 pt-28 md:pt-36">
      <header className="mb-10 grid gap-6 md:grid-cols-12 md:items-end">
        <div className="md:col-span-8">
          <p className="eyebrow mb-4">Song universe</p>
          <SplitWords text="Songs, mapped by meaning." accent={["meaning."]} className="font-display text-[clamp(2.75rem,7vw,6rem)] font-extrabold leading-[0.95] tracking-[-0.045em]" />
        </div>
        <p className="text-fg-2 md:col-span-4">
          The most-played songs, placed by what their lyrics are about and coloured by cluster. Each label is its cluster&apos;s defining words. Scroll to zoom, drag to pan, click a dot to open it.
        </p>
      </header>
      <UniverseMap />
    </div>
  );
}
