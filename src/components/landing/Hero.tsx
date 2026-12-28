import { Button } from "@/components/ui/button";

import { getWeeklyHeroPersona } from "@/lib/heroRotation";
import { CheckCircle, BatteryCharging, Home, Wrench } from "lucide-react";
import { useRef } from "react";
import GstNote from "@/components/GstNote";
import { t } from "@/i18n";

const Hero = () => {
  const ref = useRef<HTMLDivElement>(null);
  const persona = getWeeklyHeroPersona();
  // The words around the price change places in each language.
  const [before, after] = t("₹6,000 per month").split("₹6,000");


  const handlePointer = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    el.style.setProperty("--pointer-x", `${x}px`);
    el.style.setProperty("--pointer-y", `${y}px`);
  };

  return (
    <header id="home" className="relative">
      <div
        ref={ref}
        onPointerMove={handlePointer}
        className="hero-spotlight"
      >
        <div className="container mx-auto px-4 py-10 md:py-16">


          <div className="grid md:grid-cols-2 gap-8 md:gap-12 items-center">
            <div className="text-left">
              {/* Trial highlight */}
              <div className="inline-flex items-center gap-3 px-4 py-2 rounded-full bg-gradient-primary text-white mb-4">
                <span className="text-lg">🎉</span>
                <span className="font-semibold text-sm md:text-base">7-DAY TRIAL. LOVE IT, OR GET YOUR RENT BACK!</span>
                <span className="text-lg">🎉</span>
              </div>
              
              <p className="inline-flex items-center gap-2 text-xs md:text-sm px-3 py-1 rounded-full bg-secondary">
                Urban Mobility Redefined • Women-first
              </p>
              <h1 className="mt-4 font-heading text-4xl md:text-5xl leading-tight">
                Electric scooters for working women at
                <span className="block text-gradient">{before}₹6,000<GstNote />{after}</span>
              </h1>
              <p className="mt-4 text-muted-foreground max-w-prose">
                Commute with confidence and predictable costs. No downpayment — just your monthly rent and a one-time ₹2,000 onboarding fee, which is not refundable. Unlimited km, charge at home, and free routine service for your first year.
              </p>
              <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <Button asChild variant="hero" size="lg">
                  <a href="#pricing">See pricing</a>
                </Button>
                <Button asChild variant="secondary" size="lg">
                  <a href="#contact">Talk to us</a>
                </Button>
              </div>

              <ul className="mt-6 grid grid-cols-2 gap-3 text-sm">
                <li className="flex items-center gap-2"><CheckCircle className="text-primary" /> No downpayment</li>
                <li className="flex items-center gap-2"><BatteryCharging className="text-primary" /> Charge at home</li>
                <li className="flex items-center gap-2"><Home className="text-primary" /> Unlimited km</li>
                <li className="flex items-center gap-2"><Wrench className="text-primary" /> Free service, year 1</li>
              </ul>

              <div className="mt-6 text-xs text-muted-foreground">Trusted by 120+ riders across Udupi, Manipal and Bengaluru</div>
            </div>

            <div className="relative">
              <img
                src={persona.src}
                alt={persona.alt}
                className="w-full h-auto rounded-xl shadow-elevated"
                loading="eager"
                width={1600}
                height={900}
              />
              <span className="absolute bottom-3 left-3 rounded-full bg-background/85 backdrop-blur px-3 py-1 text-xs text-foreground shadow">
                {persona.caption}
              </span>
            </div>

          </div>
        </div>
      </div>
    </header>
  );
};

export default Hero;
