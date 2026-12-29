import { t } from "@/i18n";
import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Flower, Scooter } from "@/components/Scooter";
import { Button } from "@/components/ui/button";
import { day, rupees } from "@/lib/payments";
import { cn } from "@/lib/utils";
import "./PaidCelebration.css";

const PAINT = [["#fff", "#E6186D"], ["#E6186D", "#FFD1E1"], ["#fff", "#1F9880"], ["#2BB596", "#fff"], ["#FF7FB0", "#fff"]];
// Spread evenly around the upper half, near and far, so it looks thrown but is the same every time.
const FLOWERS = Array.from({ length: 34 }, (_, i) => {
  const angle = Math.PI * (0.06 + (0.88 * ((i * 13) % 34)) / 33);
  const reach = 0.45 + ((i * 7) % 12) / 20;
  return {
    size: 16 + ((i * 5) % 7) * 4,
    paint: PAINT[i % PAINT.length],
    style: {
      "--x": `calc(${(Math.cos(angle) * reach).toFixed(2)} * min(46vw, 420px))`,
      "--y": `calc(${(-Math.sin(angle) * reach).toFixed(2)} * 38vh)`,
      "--turn": `${((i * 47) % 240) - 120}deg`,
      "--time": `${(2.6 + ((i * 3) % 8) / 5).toFixed(1)}s`,
    } as React.CSSProperties,
  };
});

const SECONDS = 5;

/** Shown once, when a rider comes back from paying. It closes by itself. */
export default function PaidCelebration({ amount, purpose, nextDue, onClose }: { amount: number; purpose: string; nextDue?: string | null; onClose: () => void }) {
  // One more than we show, because the words only appear once the scooter has stopped.
  const [left, setLeft] = useState(SECONDS + 1);

  useEffect(() => {
    // Waits while they are still in their UPI app, so they do not miss it.
    const timer = setInterval(() => !document.hidden && setLeft((n) => n - 1), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (left <= 0) onClose();
  }, [left, onClose]);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Content className="paid fixed inset-0 z-50 overflow-y-auto focus:outline-none">
          {/* Cuts off the flowers that fall past the edge, so they never add a scrollbar. */}
          <div className="flex min-h-full flex-col overflow-hidden">
            <div className="paid-sky relative flex min-h-[15rem] flex-1 items-end justify-center">
              <svg aria-hidden viewBox="0 0 1200 200" preserveAspectRatio="none" className="paid-hills absolute bottom-0 left-[-10%] h-[38%] w-[120%]">
                <path d="M0 200V120Q150 20 330 96Q470 150 620 70Q800 -20 960 90Q1080 160 1200 80V200Z" fill="hsl(338 92% 82%)" />
                <path d="M0 200V160Q200 90 420 150Q640 200 830 130Q1020 70 1200 150V200Z" fill="hsl(167 45% 62%)" />
              </svg>
              <div className="paid-ride relative z-10 -mb-5 w-[min(84vw,28rem,62vh)]">
                <Scooter />
                <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2">
                  {FLOWERS.map((f, i) => (
                    <Flower key={i} size={f.size} fill={f.paint[0]} heart={f.paint[1]} className={cn("paid-flower absolute", i % 3 === 0 && "paid-stays")} style={{ ...f.style, margin: -f.size / 2 }} />
                  ))}
                </div>
              </div>
            </div>
            <div aria-hidden className="paid-road relative h-12 shrink-0 overflow-hidden">
              <div className="paid-lane absolute left-[-150vw] top-8 h-1.5" />
            </div>
            <div className="paid-words mx-auto w-full max-w-md px-6 pb-6 pt-5 text-center">
              <Dialog.Title className="font-heading text-[clamp(2.25rem,11vw,3.75rem)] font-extrabold leading-tight tracking-tight">
                {t("{amount} paid!", { amount: rupees(amount) })}
              </Dialog.Title>
              <Dialog.Description className="mt-3 text-lg leading-normal">
                {purpose === "first"
                  ? "Your scooter is one step closer. We'll check your details and email you."
                  : nextDue ? t("Your rent is paid. Next rent: {date}. Happy riding!", { date: day(nextDue) }) : "Your rent is paid. Happy riding!"}
              </Dialog.Description>
              <Button size="lg" className="mt-5 w-full bg-white text-base font-semibold text-[hsl(167_77%_18%)] hover:bg-white/90" onClick={onClose}>
                See my account
              </Button>
              <p className="mt-3 text-sm text-white/80 tabular-nums">{t("Taking you to your account in {n}", { n: Math.max(1, Math.min(left, SECONDS)) })}</p>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
