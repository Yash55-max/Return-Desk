import { FeatureTabs } from "@frontend/components/landing/FeatureTabs";
import { Hero } from "@frontend/components/landing/Hero";
import {
  AnalyticsSection,
  FeatureRows,
  FinalCta,
  Footer,
  StandardsSection,
  SupportSection,
} from "@frontend/components/landing/LandingSections";

export default function HomePage() {
  return (
    <main>
      <Hero />
      <FeatureTabs />
      <StandardsSection />
      <AnalyticsSection />
      <FeatureRows />
      <SupportSection />
      <FinalCta />
      <Footer />
    </main>
  );
}
