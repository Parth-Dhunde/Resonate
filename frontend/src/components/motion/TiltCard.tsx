"use client";

import { motion, useMotionTemplate, useMotionValue, useSpring, useTransform } from "framer-motion";
import { forwardRef, useRef } from "react";
import { useFinePointer, usePrefersReducedMotion } from "@/lib/hooks";
import { cn } from "@/lib/utils";

type Props = React.ComponentProps<typeof motion.div> & { max?: number };

/** 3D tilt on hover with a light reflection that follows the pointer. */
export const TiltCard = forwardRef<HTMLDivElement, Props>(function TiltCard(
  { children, className, max = 6, style, ...rest },
  forwarded,
) {
  const local = useRef<HTMLDivElement | null>(null);
  const fine = useFinePointer();
  const reduce = usePrefersReducedMotion();
  const active = fine && !reduce;
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const rx = useSpring(useTransform(py, [0, 1], [max, -max]), { stiffness: 200, damping: 20 });
  const ry = useSpring(useTransform(px, [0, 1], [-max, max]), { stiffness: 200, damping: 20 });
  const lx = useTransform(px, (v) => `${v * 100}%`);
  const ly = useTransform(py, (v) => `${v * 100}%`);
  const glare = useMotionTemplate`radial-gradient(420px circle at ${lx} ${ly}, rgba(155,131,255,0.16), transparent 45%)`;
  const glareOpacity = useSpring(0, { stiffness: 200, damping: 30 });

  return (
    <motion.div
      ref={(el) => {
        local.current = el;
        if (typeof forwarded === "function") forwarded(el);
        else if (forwarded) forwarded.current = el;
      }}
      className={cn("relative [transform-style:preserve-3d]", className)}
      style={{ ...(active ? { rotateX: rx, rotateY: ry, transformPerspective: 900 } : {}), ...style }}
      onPointerMove={(e) => {
        if (!active || !local.current) return;
        const r = local.current.getBoundingClientRect();
        px.set((e.clientX - r.left) / r.width);
        py.set((e.clientY - r.top) / r.height);
        glareOpacity.set(1);
      }}
      onPointerLeave={() => {
        px.set(0.5);
        py.set(0.5);
        glareOpacity.set(0);
      }}
      {...rest}
    >
      {children as React.ReactNode}
      {active && (
        <motion.div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-10 rounded-[inherit]"
          style={{ background: glare, opacity: glareOpacity }}
        />
      )}
    </motion.div>
  );
});
