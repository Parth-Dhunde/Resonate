"use client";

import { ScrollTrigger, useGSAP } from "@/lib/gsap";

/**
 * Safety net for client-side navigation. Rendered from app/template.tsx, so it remounts on every
 * route change. Its cleanup runs in the layout phase while the old page is being deleted, before
 * React removes that page's DOM, and kills (and reverts) every ScrollTrigger and pin still alive.
 * Components should already revert their own animations via useGSAP; this catches any that don't.
 */
export function RouteScope() {
  useGSAP(() => () => {
    for (const st of ScrollTrigger.getAll()) st.kill(true);
  });
  return null;
}
