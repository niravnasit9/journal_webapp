import LandingNavbar from "@/components/landing/LandingNavbar";
import HeroSection from "@/components/landing/HeroSection";
import AnalyticsShowcaseSection from "@/components/landing/AnalyticsShowcaseSection";
import MarketsAndSyncSection from "@/components/landing/MarketsAndSyncSection";
import FeatureGrid from "@/components/landing/FeatureGrid";
import HowItWorksSection from "@/components/landing/HowItWorksSection";
import FaqSection from "@/components/landing/FaqSection";
import LandingFooter from "@/components/landing/LandingFooter";
import { Metadata } from "next";

export const metadata: Metadata = {
  title: "ProfitPulse — The Ultimate Trading Edge",
  description: "Automated trade journaling, deep analytics, MFE/MAE insights, and AI-powered playbooks.",
};

export const dynamic = "force-dynamic";

export default function Home() {
  return (
    <main className="min-h-screen bg-base text-primary selection:bg-blue-500/30 overflow-x-hidden relative transition-colors duration-300">
      <div className="relative z-10">
        <LandingNavbar />
        <HeroSection />
        <AnalyticsShowcaseSection />
        <MarketsAndSyncSection />
        <FeatureGrid />
        <HowItWorksSection />
        <FaqSection />
        <LandingFooter />
      </div>
    </main>
  );
}
