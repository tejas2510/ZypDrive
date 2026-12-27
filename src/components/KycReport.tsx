import { useState } from "react";
import { KycStatusPill } from "@/components/KycStatusPill";

export type KycResult = {
  status: string;
  reason: string | null;
  /** False when Didit could not be reached and the saved copy is shown, whose photo links have usually expired. */
  fresh: boolean;
  decision: Fields | null;
};
type Fields = Record<string, unknown>;

// The layout is built from the data itself, so fields Didit adds later show up without a code change.
const TITLES: Record<string, string> = {
  id_verifications: "ID document",
  face_matches: "Selfie matches ID photo",
  liveness_checks: "Real person check",
  ip_analyses: "Device and location",
  nfc_verifications: "Chip check",
  aml_screenings: "Watchlist check",
  poa_verifications: "Address proof",
  phone_verifications: "Phone check",
  email_verifications: "Email check",
  database_validations: "Government database check",
};
const FIRST = ["id_verifications", "face_matches", "liveness_checks"];
const UPPER = new Set(["id", "ip", "mrz", "dob", "url", "nfc", "aml", "isp", "vpn", "qr", "os", "kyc"]);

function label(key: string) {
  const words = key.split("_").filter(Boolean).map((w) => (UPPER.has(w.toLowerCase()) ? w.toUpperCase() : w));
  const text = words.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const isFields = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const isLink = (v: unknown): v is string => typeof v === "string" && v.startsWith("https://");
const isVideo = (key: string, v: unknown) => isLink(v) && (/video/.test(key) || /\.(mp4|webm|mov)(\?|$)/i.test(v));
const isPhoto = (key: string, v: unknown) =>
  isLink(v) && !isVideo(key, v) && (/image|photo|portrait|selfie|signature/.test(key) || /\.(jpe?g|png|webp)(\?|$)/i.test(v));

function isEmpty(v: unknown): boolean {
  if (v === null || v === undefined || v === "") return true;
  if (Array.isArray(v)) return v.every(isEmpty);
  return isFields(v) && Object.values(v).every(isEmpty);
}

function text(key: string, v: unknown): string {
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return /score$/.test(key) ? `${Math.round(v * 10) / 10} / 100` : String(v);
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return new Date(`${s}T00:00:00`).toLocaleDateString("en-IN", { dateStyle: "medium" });
  }
  if (/^\d{4}-\d{2}-\d{2}T\d/.test(s)) {
    return new Date(s).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  }
  return s;
}

function Photo({ url, name }: { url: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <figure className="space-y-1">
      {failed ? (
        <div className="flex h-36 items-center justify-center rounded-md border p-2 text-center text-xs text-muted-foreground">
          This photo could not be loaded
        </div>
      ) : (
        <a href={url} target="_blank" rel="noopener noreferrer" title={`Open ${name} full size`}>
          <img
            src={url}
            alt={name}
            referrerPolicy="no-referrer"
            className="h-36 w-full rounded-md border bg-muted object-contain"
            onError={() => setFailed(true)}
          />
        </a>
      )}
      <figcaption className="text-xs text-muted-foreground">{name}</figcaption>
    </figure>
  );
}

function Warnings({ items }: { items: unknown[] }) {
  return (
    <>
      {items.filter(isFields).map((w, i) => (
        <p key={i} className={`rounded-md p-2 text-xs ${w.log_type === "information" ? "bg-muted" : "bg-destructive/10"}`}>
          <span className="font-semibold">{String(w.short_description ?? w.risk ?? "Note")}</span>
          {!isEmpty(w.long_description) && <>: {String(w.long_description)}</>}
        </p>
      ))}
    </>
  );
}

/** Photos first, then plain facts, then anything nested behind a fold. Empty values are left out. */
function Details({ data }: { data: Fields }) {
  const entries = Object.entries(data).filter(([, v]) => !isEmpty(v));
  const photos = entries.filter(([k, v]) => isPhoto(k, v));
  const nested = entries.filter(([, v]) => isFields(v) || (Array.isArray(v) && v.some(isFields)));
  const facts = entries.filter((e) => !photos.includes(e) && !nested.includes(e));

  return (
    <div className="space-y-3">
      {photos.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map(([k, v]) => <Photo key={`${k}${v}`} url={v as string} name={label(k)} />)}
        </div>
      )}
      {facts.length > 0 && (
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-muted-foreground">{label(k)}</dt>
              <dd className="whitespace-pre-wrap break-words font-medium">
                {isLink(v) ? (
                  <a href={v} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                    {isVideo(k, v) ? "Watch video" : "Open link"}
                  </a>
                ) : Array.isArray(v) ? (
                  v.filter((x) => !isEmpty(x)).map((x) => text(k, x)).join(", ")
                ) : (
                  text(k, v)
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {nested.map(([k, v]) => (
        <details key={k} className="rounded-md border px-3 py-2">
          <summary className="cursor-pointer text-xs font-medium">{label(k)}</summary>
          <div className="mt-3 space-y-4">
            {(Array.isArray(v) ? v : [v]).filter((x) => !isEmpty(x)).map((x, i) =>
              isFields(x) ? <Details key={i} data={x} /> : <p key={i}>{text(k, x)}</p>,
            )}
          </div>
        </details>
      ))}
    </div>
  );
}

function Section({ title, data }: { title: string; data: Fields }) {
  const { status, warnings, ...rest } = data;
  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold">{title}</h3>
        {typeof status === "string" && <KycStatusPill status={status} />}
      </div>
      {Array.isArray(warnings) && <Warnings items={warnings} />}
      <Details data={rest} />
    </section>
  );
}

export default function KycReport({ result }: { result: KycResult }) {
  const decision = result.decision ?? {};
  // Lists of checks each get their own section. Everything else is about the session as a whole.
  const isCheck = (v: unknown): v is Fields[] => Array.isArray(v) && v.some(isFields);
  const rank = (k: string) => (FIRST.includes(k) ? FIRST.indexOf(k) : FIRST.length);
  const checks = Object.entries(decision)
    .filter(([, v]) => isCheck(v) && !isEmpty(v))
    .sort(([a], [b]) => rank(a) - rank(b));
  const session = Object.fromEntries(Object.entries(decision).filter(([, v]) => !isCheck(v)));

  return (
    <div className="space-y-4">
      {!result.fresh && (
        <p className="rounded-md bg-warning/10 p-3 text-xs">
          Didit could not be reached, so this is the saved copy. Photos may not load.
        </p>
      )}
      {checks.length === 0 && (
        <p className="text-muted-foreground">No checks to show yet. The rider has not finished the ID check.</p>
      )}
      {checks.flatMap(([key, items]) =>
        (items as unknown[]).filter(isFields).map((item, i) => (
          <Section key={`${key}${i}`} title={TITLES[key] ?? label(key)} data={item} />
        )),
      )}
      {!isEmpty(session) && <Section title="Session" data={session} />}
    </div>
  );
}
