import type { Metadata } from "next";
import { Suspense } from "react";
import { EqLoader } from "@/components/ui/States";
import { DiscoverView } from "./DiscoverView";

export const metadata: Metadata = { title: "Discover" };

export default function DiscoverPage() {
  return (
    <Suspense fallback={<EqLoader className="min-h-screen justify-center" />}>
      <DiscoverView />
    </Suspense>
  );
}
