"use client";

import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { useRef } from "react";
import { cn } from "@/lib/utils";

const EASE = [0.22, 1, 0.36, 1] as const;

/** Fades + lifts content in when scrolled into view. Reduced motion: fade only. */
export function Reveal({
  children,
  delay = 0,
  className,
  y = 32,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
  y?: number;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: reduce ? 0 : y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-10% 0px" }}
      transition={{ duration: 0.9, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

/** Word-by-word masked slide-up reveal. Pass `accent` words to render with the gradient sweep. */
export function SplitWords({
  text,
  className,
  accent = [],
  delay = 0,
  as: Tag = "h1",
  inView = false,
}: {
  text: string;
  className?: string;
  accent?: string[];
  delay?: number;
  as?: "h1" | "h2" | "h3" | "p";
  inView?: boolean;
}) {
  const reduce = useReducedMotion();
  const words = text.split(" ");
  const MotionTag = motion[Tag];
  return (
    <MotionTag
      className={className}
      aria-label={text}
      initial="hidden"
      {...(inView ? { whileInView: "show", viewport: { once: true, margin: "-10% 0px" } } : { animate: "show" })}
      transition={{ staggerChildren: 0.08, delayChildren: delay }}
    >
      {words.map((w, i) => (
        <span key={i} aria-hidden className="inline-block overflow-hidden pb-[0.08em] align-bottom">
          <motion.span
            className={cn("inline-block", accent.includes(w.replace(/[^\w]/g, "")) && "text-sweep")}
            variants={{
              hidden: reduce ? { opacity: 0 } : { y: "110%", rotate: 4 },
              show: reduce ? { opacity: 1 } : { y: "0%", rotate: 0 },
            }}
            transition={{ duration: 1, ease: EASE }}
          >
            {w}
          </motion.span>
          {i < words.length - 1 && " "}
        </span>
      ))}
    </MotionTag>
  );
}

/** Vertical parallax for decorative elements. Disabled for reduced motion. */
export function Parallax({ children, speed = 0.2, className }: { children?: React.ReactNode; speed?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], [`${speed * 100}%`, `${-speed * 100}%`]);
  return (
    <motion.div ref={ref} className={className} style={reduce ? undefined : { y }} aria-hidden>
      {children}
    </motion.div>
  );
}
