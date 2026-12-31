import { lang } from "@/i18n";
import { ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { COUNTRIES, looksLikePhone } from "@/lib/phone";

/** Country code and mobile number. The list is the phone's own picker, which is easier than ours with 200 countries. */
export default function PhoneInput({ id, country, onCountry, value, onChange, autoFocus, orEmail }: {
  id: string;
  country: string;
  onCountry: (country: string) => void;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  /** They may type an email instead. The country code goes away once they do. */
  orEmail?: boolean;
}) {
  const names = new Intl.DisplayNames([lang(), "en"], { type: "region" });
  const [india, ...others] = COUNTRIES.map((c) => ({ ...c, name: names.of(c.id) ?? c.id }));
  others.sort((a, b) => a.name.localeCompare(b.name, lang()));

  return (
    <div className="flex gap-2">
      {(!orEmail || looksLikePhone(value)) && <div className="relative shrink-0 rounded-md focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
        <div aria-hidden className="flex h-10 items-center gap-1 rounded-md border border-input bg-background px-3 text-base md:text-sm">
          +{COUNTRIES.find((c) => c.id === country)!.code}
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
        </div>
        <select
          aria-label="Country code"
          autoComplete="off"
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          value={country}
          onChange={(e) => onCountry(e.target.value)}
        >
          {[india, ...others].map((c) => <option key={c.id} value={c.id}>{`${c.name} (+${c.code})`}</option>)}
        </select>
      </div>}
      <Input
        id={id}
        {...(orEmail
          ? { type: "text", inputMode: "email", autoComplete: "username", autoCapitalize: "none", spellCheck: false, maxLength: 254 }
          : { type: "tel", inputMode: "tel", autoComplete: "tel-national", maxLength: 20 })}
        autoFocus={autoFocus}
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
