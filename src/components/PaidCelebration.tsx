import { t } from "@/i18n";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Flower, Scooter } from "@/components/Scooter";
import { Button } from "@/components/ui/button";
import { day, rupees } from "@/lib/payments";
import { cn } from "@/lib/utils";
import "./PaidCelebration.css";

const PAINT = [["#fff", "#E6186D"], ["#E6186D", "#FFD1E1"], ["#2BB596", "#fff"], ["#FF7FB0", "#fff"]];
// Above and below the words, and beside them on wide screens. Spread evenly, but the same every time.
const FLOWERS = Array.from({ length: 30 }, (_, i) => {
  const x = 3 + ((i * 37) % 95);
  const beside = i % 5 === 4;
  return {
    beside,
    paint: PAINT[(i >> 1) % PAINT.length],
    size: 22 + ((i * 5) % 7) * 6,
    style: {
      left: `${beside ? (i % 2 ? 4 : 84) + ((i * 7) % 12) : x}%`,
      top: `${beside ? 30 + ((i * 11) % 40) : i % 2 ? 3 + ((i * 13) % 20) : 78 + ((i * 13) % 17)}%`,
      "--wait": `${(0.6 + x / 70).toFixed(2)}s`,
    } as React.CSSProperties,
  };
});

/** Zypdrive opens like a zip: the scooter rides across the closed green screen and pulls it apart. */
function Zip({ onOpen }: { onOpen: () => void }) {
  const [box] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const upper = useRef<SVGPathElement>(null);
  const lower = useRef<SVGPathElement>(null);
  const teeth = useRef<SVGPathElement>(null);
  const pull = useRef<SVGGElement>(null);
  const rider = useRef<HTMLDivElement>(null);
  const { w, h } = box;
  const size = Math.min(w * 0.42, 260);

  useLayoutEffect(() => {
    const middle = h / 2;
    const k = w < 640 ? 1 : 1.6;

    /** The teeth stay on the cloth, so on the open edges they keep their distance along the curve. */
    function teethPath(at: number, gap: (x: number) => number) {
      const pitch = 11 * k;
      let d = "";
      const tooth = (i: number, x: number, off: number, slope: number) => {
        const side = i % 2 ? -1 : 1;
        const l = Math.hypot(1, slope);
        const [ax, ay] = [(3 * k) / l, (3 * k * slope * side) / l];
        const [bx, by] = [(-4 * k * slope * side) / l, (4 * k) / l];
        const [cx, cy] = [x, middle + side * (off + k)];
        d += `M${cx - ax - bx} ${cy - ay - by}L${cx + ax - bx} ${cy + ay - by}L${cx + ax + bx} ${cy + ay + by}L${cx - ax + bx} ${cy - ay + by}Z`;
      };
      const first = Math.ceil(at / pitch);
      for (let i = Math.max(first, 0); i * pitch < w; i++) tooth(i, i * pitch, 0, 0);
      const step = 2 * k;
      for (let x = at, along = 0, i = first - 1; x > -pitch && gap(x) < middle + pitch; x -= step) {
        const slope = (gap(x) - gap(x - step)) / step;
        along += step * Math.hypot(1, slope);
        for (; at - i * pitch <= along; i--) if (x < w + pitch) tooth(i, x, gap(x), slope);
      }
      return d;
    }

    /** `at` is where the zip is now. Everything left of it is open. */
    function draw(at: number) {
      const gap = (x: number) => (x < at ? ((at - x) / (w * 0.52)) ** 1.5 * middle * 1.27 : 0);
      const xs = Array.from({ length: 81 }, (_, i) => (i * w) / 80);
      upper.current!.setAttribute("d", `M0 0H${w}${xs.reverse().map((x) => `L${x} ${middle - gap(x)}`).join("")}Z`);
      lower.current!.setAttribute("d", `M0 ${h}H${w}${xs.map((x) => `L${x} ${middle + gap(x)}`).join("")}Z`);
      teeth.current!.setAttribute("d", teethPath(at, gap));
      pull.current!.setAttribute("transform", `translate(${at} ${middle}) scale(${k})`);
      rider.current!.style.transform = `translateX(${at - size * 0.04}px)`;
    }

    draw(-size);
    let start: number | undefined;
    let frame = requestAnimationFrame(function step(now) {
      start ??= now;
      // A short wait first, so they see that it is a zip.
      const p = Math.min(1, Math.max(0, now - start - 250) / 2350);
      draw(-size + p ** 1.15 * (w * 1.5 + size));
      if (p < 1) frame = requestAnimationFrame(step);
      else onOpen();
    });
    return () => cancelAnimationFrame(frame);
  }, [w, h, size, onOpen]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
      <svg width={w} height={h} className="absolute left-0 top-0">
        <path ref={upper} fill="hsl(167 77% 22%)" />
        <path ref={lower} fill="hsl(167 77% 22%)" />
        <path ref={teeth} fill="#FFC9DD" />
        <g ref={pull}>
          <path d="M-14 -9L12 -5V5L-14 9Q-19 0 -14 -9Z" fill="#C9D3D5" />
          <rect x="-34" y="-4" width="24" height="8" rx="4" fill="#fff" />
          <circle cx="-29" r="2" fill="#7D8A8E" />
        </g>
      </svg>
      <div ref={rider} className="absolute left-0" style={{ width: size, bottom: h / 2 - 4 }}><Scooter /></div>
    </div>
  );
}

const SECONDS = 5;

/** Shown once, when a rider comes back from paying. It closes by itself. */
export default function PaidCelebration({ amount, purpose, nextDue, onClose }: { amount: number; purpose: string; nextDue?: string | null; onClose: () => void }) {
  const [open, setOpen] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [left, setLeft] = useState(SECONDS);
  // The same function every time, so the zip never starts over.
  const [opened] = useState(() => () => setOpen(true));

  useEffect(() => {
    if (!open) return;
    // Waits while they are still in their UPI app, so they do not miss it.
    const timer = setInterval(() => !document.hidden && setLeft((n) => n - 1), 1000);
    return () => clearInterval(timer);
  }, [open]);

  useEffect(() => {
    if (left <= 0) onClose();
  }, [left, onClose]);

  return (
    <Dialog.Root open onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Content className="paid fixed inset-0 z-50 overflow-y-auto focus:outline-none">
          <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
            {FLOWERS.map((f, i) => (
              <div key={i} className={cn("absolute", f.beside && "hidden lg:block")} style={f.style}>
                <Flower size={f.size} fill={f.paint[0]} heart={f.paint[1]} className="paid-flower" />
              </div>
            ))}
          </div>
          <div className="relative mx-auto flex min-h-full w-full max-w-2xl flex-col items-center justify-center px-6 py-10 text-center">
            <Dialog.Title className="font-heading text-[clamp(2.25rem,11vw,5.5rem)] font-extrabold leading-tight tracking-tight">
              {t("{amount} paid!", { amount: rupees(amount) })}
            </Dialog.Title>
            <Dialog.Description className="mt-3 max-w-md text-lg leading-normal">
              {purpose === "first"
                ? "Your scooter is one step closer. We'll check your details and email you."
                : nextDue ? t("Your rent is paid. Next rent: {date}. Happy riding!", { date: day(nextDue) }) : "Your rent is paid. Happy riding!"}
            </Dialog.Description>
            <Button size="lg" className="mt-6 w-full max-w-md bg-[#D4145F] text-base font-semibold text-white hover:bg-[#B80F51]" onClick={onClose}>
              See my account
            </Button>
            <p className="mt-3 text-sm tabular-nums">{t("Taking you to your account in {n}", { n: Math.max(1, left) })}</p>
          </div>
          {!open && <Zip onOpen={opened} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
