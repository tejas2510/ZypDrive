import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";

type Handover = { photos: { name: string; added_at: string; url: string | null }[]; note: string | null };

/** The photos our team took when the scooter was handed over. Shows nothing until there are some. */
export default function HandoverCard() {
  const [handover, setHandover] = useState<Handover>();

  useEffect(() => {
    supabase.functions.invoke<Handover>("documents", { body: { action: "view_handover" } }).then(({ data, error }) => {
      if (error) console.error("handover photos failed to load", error);
      else if (data) setHandover(data);
    });
  }, []);

  if (!handover || (handover.photos.length === 0 && !handover.note)) return null;

  return (
    <Card className="mt-6 p-5 md:p-6 space-y-4">
      <div>
        <h2 className="font-heading text-xl">Your scooter at handover</h2>
        <p className="text-sm text-muted-foreground">
          These show its condition when you got it. If something looks wrong, tell us straight away.
        </p>
      </div>
      {handover.note && <p className="text-sm whitespace-pre-wrap break-words">{handover.note}</p>}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {handover.photos.map((p, i) => p.url && (
          <li key={p.name}>
            <a href={p.url} target="_blank" rel="noopener noreferrer">
              <img
                src={p.url}
                alt={`Your scooter at handover, photo ${i + 1}`}
                loading="lazy"
                className="aspect-square w-full rounded-md border bg-muted object-cover"
              />
            </a>
            <p className="mt-1 text-xs text-muted-foreground">
              {new Date(p.added_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
