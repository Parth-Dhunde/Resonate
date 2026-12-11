"use client";

import * as Slider from "@radix-ui/react-slider";
import { cn } from "@/lib/utils";

/** Lyrics ↔ Sound weighting (Radix slider restyled; fully keyboard accessible). */
export function WeightSlider({ value, onChange, className }: { value: number; onChange: (v: number) => void; className?: string }) {
  const lyrics = Math.round(value * 100);
  return (
    <div className={cn("w-full", className)}>
      <div className="mb-3 flex items-baseline justify-between">
        <span className="font-mono text-xs uppercase tracking-widest">
          <span className="text-violet-hover">Lyrics</span> <span className="tabular-nums text-fg">{lyrics}</span>
        </span>
        <span className="font-mono text-xs uppercase tracking-widest">
          <span className="tabular-nums text-fg">{100 - lyrics}</span> <span className="text-data-cyan">Sound</span>
        </span>
      </div>
      <Slider.Root
        className="relative flex h-6 w-full touch-none select-none items-center"
        value={[lyrics]}
        min={0}
        max={100}
        step={5}
        onValueChange={([v]) => onChange(v / 100)}
        aria-label="Weight between lyrics and sound"
      >
        <Slider.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-data-cyan/40">
          <Slider.Range className="absolute h-full rounded-full bg-violet" />
        </Slider.Track>
        <Slider.Thumb
          aria-valuetext={`${lyrics}% lyrics, ${100 - lyrics}% sound`}
          className="block h-6 w-6 rounded-full border-2 border-violet bg-fg shadow-[0_0_20px_rgba(124,92,255,0.6)] transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-violet"
        />
      </Slider.Root>
    </div>
  );
}
