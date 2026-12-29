import { locale, t } from "@/i18n";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";

type Handover = {
  photos: { name: string; added_at: string; url: string | null }[];
  files: { id: string; name: string; added_at: string; url: string | null }[];
  note: string | null;
};

/** Photos of the scooter at handover, and signed papers. Shows nothing until our team has added some. A new `version` loads them again. */
export default function HandoverCard({ version }: { version: string }) {
  const [handover, setHandover] = useState<Handover>();

  useEffect(() => {
    supabase.functions.invoke<Handover>("documents", { body: { action: "view_handover" } }).then(({ data, error }) => {
      if (error) console.error("handover photos failed to load", error);
      else if (data) setHandover(data);
    });
  }, [version]);

  if (!handover) return null;
  // `files` is missing for a minute after a release, until the server function is updated too.
  const { photos, files = [], note } = handover;

  return (
    <>
      {(photos.length > 0 || note) && (
        <Card className="mt-6 p-5 md:p-6 space-y-4">
          <div>
            <h2 className="font-heading text-xl">Your scooter at handover</h2>
            <p className="text-sm text-muted-foreground">
              These show its condition when you got it. If something looks wrong, tell us straight away.
            </p>
          </div>
          {note && <p className="text-sm whitespace-pre-wrap break-words">{note}</p>}
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {photos.map((p, i) => p.url && (
              <li key={p.name}>
                <a href={p.url} target="_blank" rel="noopener noreferrer">
                  <img
                    src={p.url}
                    alt={t("Your scooter at handover, photo {n}", { n: i + 1 })}
                    loading="lazy"
                    className="aspect-square w-full rounded-md border bg-muted object-cover"
                  />
                </a>
                <p className="mt-1 text-xs text-muted-foreground">
                  {new Date(p.added_at).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" })}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {files.length > 0 && (
        <Card className="mt-6 p-5 md:p-6 space-y-4">
          <h2 className="font-heading text-xl">Your papers</h2>
          <ul className="space-y-3">
            {files.map((f) => f.url && (
              <li key={f.id}>
                <a href={f.url} target="_blank" rel="noopener noreferrer" className="break-words font-medium text-primary hover:underline">
                  {f.name}
                </a>
                <div className="text-xs text-muted-foreground">
                  Added {new Date(f.added_at).toLocaleDateString(locale(), { dateStyle: "medium" })}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
