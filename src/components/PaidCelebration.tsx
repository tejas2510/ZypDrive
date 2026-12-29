import { t } from "@/i18n";
import * as Dialog from "@radix-ui/react-dialog";
import { Button } from "@/components/ui/button";
import { day, rupees } from "@/lib/payments";
import { cn } from "@/lib/utils";
import "./PaidCelebration.css";

/** The five-petal flower from the paint on our scooters. */
function Flower({ size, fill, heart, ...svg }: { size: number; fill: string; heart: string } & React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="-12 -12 24 24" width={size} height={size} {...svg}>
      {[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cy="-6.2" rx="4.4" ry="5.6" fill={fill} transform={`rotate(${a})`} />)}
      <circle r="2.6" fill={heart} />
    </svg>
  );
}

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

function Wheel({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 235)`}>
      <g className="paid-wheel">
        <circle r="42" fill="#1B2326" />
        <circle r="27" fill="#2E393D" stroke="#C9D3D5" strokeWidth="3" />
        {[0, 60, 120, 180, 240, 300].map((a) => <path key={a} d="M0 -6V-25" stroke="#C9D3D5" strokeWidth="5" strokeLinecap="round" transform={`rotate(${a})`} />)}
        <circle r="8" fill="#C9D3D5" />
      </g>
    </g>
  );
}

/** Our scooter from the side: white, with the pink band and its flowers. */
function Scooter() {
  const small = (x: number, y: number, s = 0.62) => (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${s})`}>
      {[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cy="-6.2" rx="4.4" ry="5.6" fill="#fff" transform={`rotate(${a})`} />)}
      <circle r="2.4" fill="#E6186D" />
    </g>
  );
  return (
    <svg viewBox="0 0 400 282" className="block w-full overflow-visible" aria-hidden>
      <ellipse cx="206" cy="278" rx="172" ry="6" fill="#052B23" opacity=".55" />
      <Wheel x={92} />
      <Wheel x={318} />
      <g className="paid-body">
        {/* fork and mirror */}
        <path d="M284 128L318 235" stroke="#7D8A8E" strokeWidth="9" strokeLinecap="round" />
        <path d="M262 74L246 36" stroke="#1B2326" strokeWidth="5" strokeLinecap="round" />
        <ellipse cx="243" cy="27" rx="19" ry="13" fill="#1B2326" transform="rotate(-14 243 27)" />
        {/* under the seat, motor cover, floor */}
        <path d="M96 164L206 160L214 214L128 226Z" fill="#1B2326" />
        <path d="M84 222Q112 206 156 212L186 226Q150 246 92 244Q74 234 84 222Z" fill="#2E393D" />
        <path d="M176 202H282L276 226H196Q180 222 176 202Z" fill="#fff" />
        <path d="M184 203H270" stroke="#1B2326" strokeWidth="7" strokeLinecap="round" />
        {/* tail */}
        <path d="M38 140Q80 146 206 154Q196 190 172 206Q120 176 62 170Q42 160 38 140Z" fill="#fff" />
        <path d="M42 146Q96 150 180 157Q184 178 172 200Q124 168 60 162Q46 156 42 146Z" fill="#E6186D" />
        {small(78, 156, 0.5)}{small(102, 160)}{small(130, 167, 0.72)}{small(154, 176, 0.55)}{small(156, 162, 0.42)}
        <path d="M30 142Q40 138 46 146L54 164Q38 162 30 142Z" fill="#FF5B4D" />
        {/* seat and rail */}
        <path d="M58 134Q54 114 92 112Q138 108 156 122Q184 122 212 140Q218 152 204 157Q120 152 66 146Q58 144 58 134Z" fill="#1B2326" />
        <path d="M74 120L38 114Q26 116 32 128L48 144" stroke="#C9D3D5" strokeWidth="6" fill="none" strokeLinecap="round" />
        {/* front shield */}
        <path d="M252 96L290 88Q330 132 336 186L308 206L276 222L268 206Q280 156 252 96Z" fill="#fff" />
        <path d="M268 104L290 100Q318 136 325 180L304 194Q298 142 268 104Z" fill="#E6186D" />
        {small(287, 113, 0.5)}{small(299, 134, 0.66)}{small(308, 157, 0.74)}{small(314, 179, 0.5)}
        <path d="M318 134Q336 138 341 160Q332 164 326 160Z" fill="#FFF3C4" />
        {/* front fender */}
        <path d="M276 212Q288 180 330 184Q366 190 372 226Q348 204 318 206Q296 206 286 226Z" fill="#fff" />
        {/* head, light and handle */}
        <path d="M240 86Q256 58 288 66Q306 74 312 92Q282 106 246 100Z" fill="#fff" />
        <path d="M288 72Q304 78 310 90Q300 96 288 94Z" fill="#FFF3C4" />
        <path d="M256 84L224 78" stroke="#1B2326" strokeWidth="11" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/** Shown once, when a rider comes back from paying. */
export default function PaidCelebration({ amount, purpose, nextDue, onClose }: { amount: number; purpose: string; nextDue?: string | null; onClose: () => void }) {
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
            <div className="paid-words mx-auto w-full max-w-md px-6 pb-10 pt-8 text-center">
              <Dialog.Title className="font-heading text-[clamp(2.25rem,11vw,3.75rem)] font-extrabold leading-tight tracking-tight">
                {t("{amount} paid!", { amount: rupees(amount) })}
              </Dialog.Title>
              <Dialog.Description className="mt-4 text-lg leading-relaxed">
                {purpose === "first"
                  ? "Your scooter is one step closer. We'll check your details and email you."
                  : nextDue ? t("Your rent is paid. Next rent: {date}. Happy riding!", { date: day(nextDue) }) : "Your rent is paid. Happy riding!"}
              </Dialog.Description>
              <Button size="lg" className="mt-7 w-full bg-white text-base font-semibold text-[hsl(167_77%_18%)] hover:bg-white/90" onClick={onClose}>
                See my account
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
