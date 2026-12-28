/**
 * Kannada and Hindi. The English text in the code is the key, and hi.json and kn.json hold the translations.
 *
 * Fixed text needs nothing: jsx-runtime.ts looks up every piece of text as it is drawn. Text with a value in the middle
 * goes through t("Step {n}", { n }). Anything without a translation stays in English, and so does /admin.
 * After changing any text, run `npm run check:languages` to see what is missing.
 */
export const LANGUAGES = { en: "English", kn: "ಕನ್ನಡ", hi: "हिंदी" } as const;
export type Lang = keyof typeof LANGUAGES;

const isLang = (v: unknown): v is Lang => typeof v === "string" && v in LANGUAGES;

function pick(): Lang {
  const saved = localStorage.getItem("language");
  if (isLang(saved)) return saved;
  const phone = navigator.language.slice(0, 2);
  return isLang(phone) ? phone : "en";
}

// Kept on the window because the dev server loads this file twice, and both copies must agree.
type Store = { chosen: Lang; words: Record<string, string> };
const store = ((window as { zypdriveLanguage?: Store }).zypdriveLanguage ??= { chosen: "en", words: {} });

/** Runs once, before the page is drawn. */
export async function loadLanguage() {
  try {
    store.chosen = pick();
    if (store.chosen === "kn") store.words = (await import("./kn.json")).default;
    if (store.chosen === "hi") store.words = (await import("./hi.json")).default;
  } catch (e) {
    // Storage switched off, or the file did not load. The site still works in English.
    console.error("language failed to load", e);
    store.chosen = "en";
  }
  document.documentElement.lang = store.chosen;
  document.title = t(document.title);
}

/** The team's pages stay in English. */
export const lang = (): Lang => (window.location.pathname.startsWith("/admin") ? "en" : store.chosen);

export function setLanguage(next: Lang) {
  localStorage.setItem("language", next);
  window.location.reload();
}

/** Looks up one piece of text, keeping any spaces around it. */
export function t(text: string, values?: Record<string, string | number>): string {
  let out = text;
  if (lang() !== "en") {
    const core = text.trim();
    out = store.words[text] ?? (store.words[core] ? text.replace(core, () => store.words[core]) : text);
  }
  return values ? out.replace(/\{(\w+)\}/g, (whole, name) => String(values[name] ?? whole)) : out;
}

/** For dates. */
export const locale = () => `${lang()}-IN`;
