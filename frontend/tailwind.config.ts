import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: "#0B0D10", 1: "#12151A", 2: "#181C22" },
        line: "rgba(245,247,250,0.08)",
        fg: { DEFAULT: "#F5F7FA", 2: "#9AA3AF", 3: "#5B6470" },
        violet: { DEFAULT: "#7C5CFF", hover: "#9B83FF", glow: "rgba(124,92,255,0.35)" },
        data: { cyan: "#22D3EE", pink: "#F472B6", yellow: "#FACC15", green: "#34D399" },
      },
      fontFamily: {
        display: ["var(--font-display)", "system-ui", "sans-serif"],
        sans: ["var(--font-body)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      fontSize: {
        hero: ["clamp(3.5rem, 11vw, 8.75rem)", { lineHeight: "0.92", letterSpacing: "-0.045em" }],
        h2: ["clamp(2.25rem, 5vw, 3rem)", { lineHeight: "1", letterSpacing: "-0.03em" }],
      },
      borderRadius: { xl: "16px", "2xl": "24px" },
      boxShadow: {
        glow: "0 0 0 1px rgba(124,92,255,0.4), 0 8px 40px -8px rgba(124,92,255,0.35)",
      },
      keyframes: {
        sweep: { "0%": { backgroundPosition: "0% 50%" }, "100%": { backgroundPosition: "200% 50%" } },
        marquee: { from: { transform: "translateX(0)" }, to: { transform: "translateX(-50%)" } },
        eq: { "0%,100%": { transform: "scaleY(0.35)" }, "50%": { transform: "scaleY(1)" } },
      },
      animation: {
        sweep: "sweep 6s linear infinite",
        marquee: "marquee 40s linear infinite",
        eq: "eq 1s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
