import { RouteScope } from "@/components/layout/RouteScope";

/** Remounts on every route change (unlike layout.tsx), which lets RouteScope clean up GSAP per page. */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <>
      <RouteScope />
      {children}
    </>
  );
}
