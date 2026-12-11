"use client";

import { RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

/** Equalizer-bar skeleton loader. */
export function EqLoader({ label = "Listening for resonance…", className }: { label?: string; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cn("flex flex-col items-center gap-4 py-10", className)}>
      <div className="flex h-10 items-end gap-1.5" aria-hidden>
        {[0.2, 0.5, 0, 0.35, 0.15, 0.45, 0.1].map((d, i) => (
          <span
            key={i}
            className={cn("block h-full w-1.5 origin-bottom animate-eq rounded-full", i === 3 ? "bg-violet" : "bg-fg/70")}
            style={{ animationDelay: `${d}s` }}
          />
        ))}
      </div>
      <span className="font-mono text-xs uppercase tracking-[0.2em] text-fg-2">{label}</span>
    </div>
  );
}

/** Card-shaped skeleton with pulsing EQ bars instead of grey blocks. */
export function CardSkeleton({ i = 0 }: { i?: number }) {
  return (
    <div className="shimmer surface flex gap-4 rounded-2xl p-4" aria-hidden style={{ animationDelay: `${i * 60}ms` }}>
      <div className="flex h-20 w-20 shrink-0 items-end justify-center gap-1 rounded-xl bg-ink-2 p-3">
        {[0, 0.3, 0.15, 0.45].map((d, k) => (
          <span key={k} className="block h-full w-1.5 origin-bottom animate-eq rounded-full bg-fg/15" style={{ animationDelay: `${d + i * 0.05}s` }} />
        ))}
      </div>
      <div className="flex flex-1 flex-col justify-center gap-2">
        <div className="h-4 w-2/3 rounded-full bg-fg/[0.06]" />
        <div className="h-3 w-1/3 rounded-full bg-fg/[0.05]" />
        <div className="mt-2 h-1.5 w-full rounded-full bg-fg/[0.04]" />
      </div>
    </div>
  );
}

export function EmptyState({ title = "No resonance found.", hint = "Try another song.", children }: { title?: string; hint?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line px-6 py-16 text-center">
      <svg viewBox="0 0 64 64" className="h-12 w-12 opacity-50" aria-hidden>
        {[18, 24, 30, 36, 42].map((x) => (
          <rect key={x} x={x} y={30} width={4} height={4} rx={2} fill={x === 30 ? "#7C5CFF" : "#5B6470"} />
        ))}
      </svg>
      <p className="font-display text-2xl font-bold tracking-tight">{title}</p>
      <p className="text-fg-2">{hint}</p>
      {children}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-4 rounded-2xl border border-data-pink/25 bg-data-pink/[0.04] px-6 py-14 text-center">
      <p className="font-display text-2xl font-bold tracking-tight">Signal lost.</p>
      <p className="max-w-md text-fg-2">{message}</p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="inline-flex items-center gap-2 rounded-full border border-line px-5 py-2 text-sm transition-colors hover:border-violet hover:text-violet-hover"
        >
          <RotateCcw size={14} /> Try again
        </button>
      )}
    </div>
  );
}
