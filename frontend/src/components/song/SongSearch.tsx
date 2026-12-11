"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { api, type Song } from "@/lib/api";
import { useDebounced } from "@/lib/hooks";
import { cn, hasGenre } from "@/lib/utils";
import { CoverArt } from "./CoverArt";

/**
 * Accessible combobox with live autocomplete (title / artist).
 * Selecting fires a ripple that expands out of the input, then calls onSelect.
 */
export function SongSearch({
  onSelect,
  placeholder = "Search a song or artist…",
  size = "lg",
  className,
  autoFocus,
}: {
  onSelect: (song: Song) => void;
  placeholder?: string;
  size?: "lg" | "md";
  className?: string;
  autoFocus?: boolean;
}) {
  const reduce = useReducedMotion();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Song[]>([]);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ripples, setRipples] = useState<number[]>([]);
  const dq = useDebounced(q, 140);

  useEffect(() => {
    if (!open) return;
    const ctl = new AbortController();
    setLoading(true);
    api
      .search(dq, ctl.signal)
      .then((r) => {
        setItems(r);
        setActive(r.length ? 0 : -1);
        setError(null);
      })
      .catch((e: Error) => e.name !== "AbortError" && setError(e.message))
      .finally(() => !ctl.signal.aborted && setLoading(false));
    return () => ctl.abort();
  }, [dq, open]);

  const choose = (s: Song) => {
    setQ(`${s.title} — ${s.artist}`);
    setOpen(false);
    if (!reduce) setRipples((r) => [...r, Date.now()]);
    onSelect(s);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const s = items[active] ?? items[0];
      if (s) choose(s);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const lg = size === "lg";
  const showList = open && (items.length > 0 || loading || !!error || dq.length > 0);

  return (
    <div className={cn("relative w-full", className)}>
      {/* submit ripple */}
      <div aria-hidden className="pointer-events-none absolute inset-0 z-0">
        <AnimatePresence>
          {ripples.map((id) => (
            <motion.span
              key={id}
              className="absolute inset-0 rounded-full border border-violet"
              initial={{ scale: 1, opacity: 0.8 }}
              animate={{ scale: 1.6, opacity: 0 }}
              transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
              onAnimationComplete={() => setRipples((r) => r.filter((x) => x !== id))}
            />
          ))}
        </AnimatePresence>
      </div>

      <div
        className={cn(
          "glass relative z-10 flex items-center gap-3 rounded-full transition-[border-color,box-shadow] focus-within:border-violet/60 focus-within:shadow-glow",
          lg ? "h-16 pl-6 pr-2 md:h-[72px]" : "h-12 pl-5 pr-1.5",
        )}
      >
        <Search size={lg ? 20 : 16} className="shrink-0 text-fg-2" aria-hidden />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-label="Search a song or artist"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={active >= 0 && showList ? `${listId}-${active}` : undefined}
          autoComplete="off"
          autoFocus={autoFocus}
          spellCheck={false}
          value={q}
          placeholder={placeholder}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKey}
          className={cn(
            "min-w-0 flex-1 bg-transparent text-fg placeholder:text-fg-3 focus:outline-none focus-visible:outline-none",
            lg ? "text-base md:text-lg" : "text-sm",
          )}
        />
        <button
          type="button"
          aria-label="Find similar songs"
          onClick={() => {
            const s = items[active] ?? items[0];
            if (s) choose(s);
            else {
              setOpen(true);
              inputRef.current?.focus();
            }
          }}
          className={cn(
            "grid shrink-0 place-items-center rounded-full bg-violet text-white transition-colors hover:bg-violet-hover",
            lg ? "h-12 w-12 md:h-14 md:w-14" : "h-9 w-9",
          )}
        >
          <ArrowRight size={lg ? 20 : 16} />
        </button>
      </div>

      <AnimatePresence>
        {showList && (
          <motion.ul
            key="results"
            id={listId}
            role="listbox"
            aria-label="Song suggestions"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="glass absolute inset-x-0 top-full z-30 mt-2 max-h-[360px] overflow-auto rounded-2xl p-2 text-left"
            data-lenis-prevent
          >
            {error ? (
              <li className="px-4 py-3 text-sm text-data-pink">{error}</li>
            ) : !loading && items.length === 0 ? (
              <li className="px-4 py-3 text-sm text-fg-2">No resonance found. Try another song.</li>
            ) : (
              items.map((s, i) => (
                <li
                  key={s.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(s)}
                  onMouseEnter={() => setActive(i)}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 transition-colors",
                    i === active ? "bg-fg/[0.06]" : "",
                  )}
                >
                  <CoverArt song={s} className="h-10 w-10 shrink-0" rounded="rounded-lg" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-fg">{s.title}</span>
                    <span className="block truncate text-xs text-fg-2">{s.artist}</span>
                  </span>
                  {hasGenre(s.genre) ? (
                    <span className="chip shrink-0 !px-2 !py-0.5 text-[10px]">{s.genre}</span>
                  ) : (
                    !s.has_audio && <span className="chip shrink-0 !px-2 !py-0.5 text-[10px] text-fg-3">lyrics only</span>
                  )}
                </li>
              ))
            )}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
