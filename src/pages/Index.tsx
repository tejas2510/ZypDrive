import TrialBanner from "@/components/landing/TrialBanner";
import Navbar from "@/components/landing/Navbar";
import Hero from "@/components/landing/Hero";
import Benefits from "@/components/landing/Benefits";
import JourneyComparison from "@/components/landing/JourneyComparison";
import Pricing from "@/components/landing/Pricing";
import HowItWorks from "@/components/landing/HowItWorks";
import Showcase from "@/components/landing/Showcase";
import Testimonials from "@/components/landing/Testimonials";
import FAQ from "@/components/landing/FAQ";
import Contact from "@/components/landing/Contact";
import Footer from "@/components/landing/Footer";
import { usePrices } from "@/hooks/usePrices";

const Index = () => {
  const prices = usePrices();
  const serviceLd = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: 'Zypdrive Electric Scooter Subscription',
    provider: {
      '@type': 'Organization',
      name: 'Zypdrive',
    },
    areaServed: ['Udupi', 'Manipal', 'Bengaluru'],
    audience: { '@type': 'PeopleAudience', audienceType: 'Working-class women' },
    offers: {
      '@type': 'Offer',
      price: String(prices.monthly),
      priceCurrency: 'INR',
      description: `Monthly subscription at ₹${prices.price} with unlimited km, no downpayment, free routine service in year 1`,
    },
  };

  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'Is there any downpayment?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: `No. You pay ₹${prices.price} per month in advance, plus a one-time ₹${prices.fee} onboarding fee that is not refundable.`,
        },
      },
      {
        '@type': 'Question',
        name: 'Is there a kilometre limit?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'No. You get unlimited km, with no extra-km charges.',
        },
      },
      {
        '@type': 'Question',
        name: 'How do I charge the scooter?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Plug into a regular 220V home socket. It’s simple and safe when following the manual.',
        },
      },
      {
        '@type': 'Question',
        name: 'Is service included?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Routine service is free for the first 12 months, with a 50% discount on actual service charges from the 2nd year.',
        },
      },
    ],
  };

  return (
    <main>
      <TrialBanner />
      <Navbar />
      <Hero />
      <Benefits />
      <JourneyComparison />
      <Pricing />
      <HowItWorks />
      <Showcase />
      <Testimonials />
      <FAQ />
      <Contact />
      <Footer />

      {/* Structured data for SEO */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(serviceLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd) }} />
    </main>
  );
};

export default Index;
