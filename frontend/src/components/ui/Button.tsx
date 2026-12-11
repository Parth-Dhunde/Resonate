"use client";

import Link from "next/link";
import { Magnetic } from "@/components/motion/Magnetic";
import { cn } from "@/lib/utils";

type Variant = "primary" | "ghost";

const styles: Record<Variant, string> = {
  primary:
    "bg-violet text-white shadow-[0_10px_40px_-10px_rgba(124,92,255,0.8)] hover:bg-violet-hover",
  ghost: "border border-line bg-ink-1/50 text-fg backdrop-blur hover:border-violet/60",
};

/** Magnetic pill CTA. Renders a Next link when `href` is given. */
export function Button({
  href,
  variant = "primary",
  className,
  children,
  ...rest
}: { href?: string; variant?: Variant } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const cls = cn(
    "group relative inline-flex h-12 items-center gap-2 overflow-hidden rounded-full px-6 text-sm font-semibold transition-colors md:h-14 md:px-8 md:text-base",
    styles[variant],
    className,
  );
  const inner = (
    <span className="relative inline-flex items-center gap-2 transition-transform duration-300 group-hover:-translate-y-px">
      {children}
    </span>
  );
  return (
    <Magnetic>
      {href ? (
        <Link href={href} className={cls}>
          {inner}
        </Link>
      ) : (
        <button className={cls} {...rest}>
          {inner}
        </button>
      )}
    </Magnetic>
  );
}
