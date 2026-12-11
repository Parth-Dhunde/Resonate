import type { Metadata } from "next";
import { Suspense } from "react";
import { EqLoader } from "@/components/ui/States";
import { CompareView } from "./CompareView";

export const metadata: Metadata = { title: "Compare: two ways to read lyrics" };

export default function ComparePage() {
  return (
    <Suspense fallback={<EqLoader className="min-h-screen justify-center" />}>
      <CompareView />
    </Suspense>
  );
}
