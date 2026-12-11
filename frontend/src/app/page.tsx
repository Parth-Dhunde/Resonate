import { ClosingCta, Features, MoodMarquee } from "@/components/home/Features";
import { Hero } from "@/components/home/Hero";
import { HowItWorks } from "@/components/home/HowItWorks";

export default function HomePage() {
  return (
    <>
      <Hero />
      <MoodMarquee />
      <Features />
      <HowItWorks />
      <ClosingCta />
    </>
  );
}
