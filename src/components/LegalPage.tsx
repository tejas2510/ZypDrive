import { lang } from "@/i18n";
import type { ReactNode } from "react";
import { ScrollText } from "lucide-react";
import Navbar from "@/components/landing/Navbar";
import Footer from "@/components/landing/Footer";
import { Card } from "@/components/ui/card";

type Props = {
  title: ReactNode;
  intro: string;
  sections: { title: string; body: ReactNode }[];
  children?: ReactNode;
};

/** Shared layout for the terms, privacy and refund pages. */
export default function LegalPage({ title, intro, sections, children }: Props) {
  return (
    <main>
      <Navbar />

      <section className="bg-gradient-to-br from-primary/10 via-secondary/30 to-background border-b">
        <div className="container mx-auto px-4 py-12 md:py-16 text-center">
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-secondary text-xs md:text-sm">
            <ScrollText className="w-3.5 h-3.5 text-primary" /> Legal
          </span>
          <h1 className="mt-4 font-heading text-3xl md:text-5xl">{title}</h1>
          <p className="mt-3 text-sm md:text-base text-muted-foreground max-w-2xl mx-auto">{intro}</p>
          <p className="mt-2 text-xs text-muted-foreground">Last updated: December 2026</p>
          {lang() !== "en" && (
            <p className="mx-auto mt-4 max-w-2xl rounded-md bg-warning/10 p-3 text-sm">This page is in English, because that is the version that counts legally. Need help with it? Call us on +91 91087 21342.</p>
          )}
        </div>
      </section>

      <section className="py-10 md:py-14">
        <div className="container mx-auto px-4 max-w-3xl">
          <Card className="p-6 md:p-10 space-y-8 text-sm md:text-base text-muted-foreground leading-relaxed">
            {sections.map((s) => (
              <div key={s.title}>
                <h2 className="font-heading text-lg md:text-xl text-foreground mb-3">{s.title}</h2>
                <div className="space-y-2">{s.body}</div>
              </div>
            ))}
            {children && <div className="pt-6 border-t text-xs text-muted-foreground">{children}</div>}
          </Card>
        </div>
      </section>

      <Footer />
    </main>
  );
}
