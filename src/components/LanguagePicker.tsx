import { Languages } from "lucide-react";
import { LANGUAGES, lang, setLanguage, type Lang } from "@/i18n";
import { cn } from "@/lib/utils";

export default function LanguagePicker({ className }: { className?: string }) {
  return (
    <label className={cn("flex h-9 items-center gap-1 rounded-md border bg-background px-2 text-sm focus-within:ring-2 focus-within:ring-ring", className)}>
      <Languages aria-hidden className="h-4 w-4 text-primary" />
      <select
        aria-label="Language / ಭಾಷೆ / भाषा"
        className="cursor-pointer bg-background py-1 outline-none"
        value={lang()}
        onChange={(e) => setLanguage(e.target.value as Lang)}
      >
        {Object.entries(LANGUAGES).map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
      </select>
    </label>
  );
}
