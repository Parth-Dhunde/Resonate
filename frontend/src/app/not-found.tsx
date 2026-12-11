import Link from "next/link";
import { EmptyState } from "@/components/ui/States";

export default function NotFound() {
  return (
    <div className="container-x flex min-h-[80vh] items-center justify-center pt-24">
      <EmptyState title="404: no resonance found." hint="This page doesn't exist. Try another song.">
        <Link href="/" className="chip mt-2 hover:text-fg">
          Back home
        </Link>
      </EmptyState>
    </div>
  );
}
