import { useCallback, useEffect, useRef } from "react";

type Turnstile = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  execute: (id: string) => void;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SITE_KEY: string | undefined = import.meta.env.VITE_TURNSTILE_SITE_KEY;
const PROBLEM = "We couldn't check that you're not a robot. Please refresh the page and try again.";

let script: Promise<Turnstile> | undefined;
function loadTurnstile(): Promise<Turnstile> {
  script ??= new Promise<Turnstile>((resolve, reject) => {
    const el = document.createElement("script");
    el.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    el.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error(PROBLEM)));
    el.onerror = () => {
      script = undefined;
      reject(new Error(PROBLEM));
    };
    document.head.append(el);
  });
  return script;
}

/**
 * Checks for bots when a form is sent. Put `box` in the form: it stays empty unless Cloudflare wants a click.
 * `getToken` gives a new one-time token each time, or undefined while no site key is set.
 */
export function useCaptcha() {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string>();
  const waiting = useRef<{ resolve: (token: string) => void; reject: (e: Error) => void }>();

  useEffect(() => {
    if (SITE_KEY) loadTurnstile().catch(() => undefined);
    return () => {
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = undefined;
    };
  }, []);

  const getToken = useCallback(async (): Promise<string | undefined> => {
    if (!SITE_KEY) return undefined;
    const turnstile = await loadTurnstile();
    return await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(PROBLEM)), 60_000);
      const settle = <T,>(fn: (v: T) => void) => (v: T) => {
        clearTimeout(timer);
        fn(v);
      };
      waiting.current = { resolve: settle(resolve), reject: settle(reject) };
      if (widget.current) turnstile.reset(widget.current);
      else {
        widget.current = turnstile.render(box.current!, {
          sitekey: SITE_KEY,
          execution: "execute",
          appearance: "interaction-only",
          callback: (token: string) => waiting.current?.resolve(token),
          "error-callback": () => {
            waiting.current?.reject(new Error(PROBLEM));
            return true;
          },
        });
      }
      turnstile.execute(widget.current);
    });
  }, []);

  return { box: SITE_KEY ? <div ref={box} className="flex justify-center empty:hidden" /> : null, getToken };
}
