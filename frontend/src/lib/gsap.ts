"use client";

/**
 * Single place that registers GSAP plugins. Import gsap / ScrollTrigger / useGSAP from here.
 *
 * Always animate through useGSAP({ scope }): it runs in a layout effect and reverts every tween,
 * ScrollTrigger and pin it created *before* React removes the component's DOM. Plain useEffect
 * cleanups run after removal, which is too late for pins (GSAP re-parents pinned nodes).
 */
import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger, useGSAP);

export { gsap, ScrollTrigger, useGSAP };
