import type { Metadata } from "next";
import { Suspense } from "react";
import { EqLoader } from "@/components/ui/States";
import { LabView } from "./LabView";

export const metadata: Metadata = { title: "Lab: compare methods" };

export default function LabPage() {
  return (
    <Suspense fallback={<EqLoader className="min-h-screen justify-center" />}>
      <LabView />
    </Suspense>
  );
}
