import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { call } from "@/components/admin/api";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Photo = { name: string; added_at: string; url: string | null };
const ACCEPT = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024;

const problem = (e: unknown) =>
  toast({ title: "That didn't work", description: (e as Error).message, variant: "destructive" });

/** Scooter photos and a note for one rider. The rider sees both on their profile. */
export default function Handover({ userId, version, note, onSaved }: { userId: string; version?: number; note: string | null; onSaved: () => Promise<void> }) {
  const [photos, setPhotos] = useState<Photo[]>();
  const [text, setText] = useState(note ?? "");
  const [busy, setBusy] = useState<string>();
  const [removing, setRemoving] = useState<string>();

  const refresh = useCallback(async () => {
    try {
      setPhotos((await call<{ photos: Photo[] }>({ action: "view_handover", user_id: userId })).photos);
    } catch (e) {
      problem(e);
    }
  }, [userId]);

  useEffect(() => {
    void refresh();
  }, [refresh, version]);

  async function upload(files: File[]) {
    let added = 0;
    try {
      for (const file of files) {
        if (!ACCEPT.includes(file.type)) throw new Error(`${file.name} is not a JPG, PNG or WebP photo.`);
        if (file.size > MAX_BYTES) throw new Error(`${file.name} is over 10 MB.`);
        setBusy(`Uploading ${added + 1} of ${files.length}…`);
        const { path, token } = await call<{ path: string; token: string }>({ action: "add_handover_photo", user_id: userId });
        const { error } = await supabase.storage.from("handover").uploadToSignedUrl(path, token, file, { contentType: file.type });
        if (error) throw new Error(`${file.name} did not upload. Please check your connection and try again.`);
        added++;
      }
    } catch (e) {
      problem(e);
    }
    if (added > 0) toast({ title: `${added} ${added === 1 ? "photo" : "photos"} added` });
    await refresh();
    setBusy(undefined);
  }

  async function act(body: { action: string; value: string }, done: string) {
    setBusy("Saving…");
    try {
      await call({ ...body, user_id: userId });
      toast({ title: done });
    } catch (e) {
      problem(e);
    }
    setBusy(undefined);
  }

  return (
    <div className="space-y-3">
      <div>
        <div className="font-medium">Scooter handover</div>
        <p className="text-muted-foreground">The rider sees these photos and the note on their profile.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="handover-photos">Add photos (JPG, PNG or WebP, up to 10 MB each)</Label>
        <Input
          id="handover-photos"
          type="file"
          multiple
          accept={ACCEPT.join(",")}
          disabled={!!busy}
          onChange={(e) => {
            const input = e.target;
            void upload([...(input.files ?? [])]).then(() => { input.value = ""; });
          }}
        />
        {busy && <p role="status" className="text-muted-foreground">{busy}</p>}
      </div>
      {photos && photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((p, i) => (
            <li key={p.name} className="space-y-1">
              {p.url && (
                <a href={p.url} target="_blank" rel="noopener noreferrer">
                  <img src={p.url} alt={`Scooter photo ${i + 1}`} loading="lazy" className="aspect-square w-full rounded-md border bg-muted object-cover" />
                </a>
              )}
              <Button
                variant="outline"
                size="sm"
                disabled={!!busy}
                onBlur={() => setRemoving(undefined)}
                onClick={() => {
                  if (removing !== p.name) return setRemoving(p.name);
                  setRemoving(undefined);
                  void act({ action: "remove_handover_photo", value: p.name }, "Photo deleted").then(refresh);
                }}
              >
                {removing === p.name ? "Delete for good?" : "Remove"}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void act({ action: "set_handover_note", value: text }, "Note saved").then(onSaved);
        }}
      >
        <Label htmlFor="handover-note">Note</Label>
        <Textarea
          id="handover-note"
          maxLength={2000}
          placeholder="Scooter number, odometer, battery %, what you handed over, any scratches"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" variant="outline" disabled={!!busy || text.trim() === (note ?? "")}>Save note</Button>
      </form>
    </div>
  );
}
