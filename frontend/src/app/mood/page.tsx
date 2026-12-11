import type { Metadata } from "next";
import { MoodView } from "./MoodView";

export const metadata: Metadata = { title: "Mood search" };

export default function MoodPage() {
  return <MoodView />;
}
