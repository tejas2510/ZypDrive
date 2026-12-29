import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { call } from "@/components/admin/api";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type RiderFile = { id: string; name: string; added_at: string; url: string | null };
const ACCEPT = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024;

const problem = (e: unknown) =>
  toast({ title: "That didn't work", description: (e as Error).message, variant: "destructive" });

/** Signed papers and anything else to keep for one rider. The rider can open them from their profile. */
export default function RiderFiles({ userId, version }: { userId: string; version?: number }) {
  const [files, setFiles] = useState<RiderFile[]>();
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<File[]>([]);
  const [inputKey, setInputKey] = useState(0);
  const [busy, setBusy] = useState<string>();
  const [removing, setRemoving] = useState<string>();

  const refresh = useCallback(async () => {
    try {
      setFiles((await call<{ files: RiderFile[] }>({ action: "view_files", user_id: userId })).files);
    } catch (e) {
      problem(e);
    }
  }, [userId]);

  useEffect(() => {
    void refresh();
  }, [refresh, version]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const left = [...picked];
    try {
      for (const file of picked) {
        if (!ACCEPT.includes(file.type)) throw new Error(`${file.name} is not a PDF, JPG, PNG or WebP file.`);
        if (file.size > MAX_BYTES) throw new Error(`${file.name} is over 10 MB.`);
      }
      for (const [i, file] of picked.entries()) {
        setBusy(`Uploading ${i + 1} of ${picked.length}…`);
        const { path, token } = await call<{ path: string; token: string }>({ action: "start_file", user_id: userId });
        const { error } = await supabase.storage.from("rider-documents").uploadToSignedUrl(path, token, file, { contentType: file.type });
        if (error) throw new Error(`${file.name} did not upload. Please check your connection and try again.`);
        await call({ action: "add_file", user_id: userId, path, value: picked.length > 1 ? `${name.trim()} (${i + 1})` : name.trim() });
        left.shift();
      }
      toast({ title: `${name.trim()} added` });
      setName("");
    } catch (err) {
      problem(err);
    }
    // Only what is still to do stays picked, so trying again never adds a file twice.
    setPicked(left);
    if (left.length === 0) setInputKey((k) => k + 1);
    await refresh();
    setBusy(undefined);
  }

  async function remove(file: RiderFile) {
    if (removing !== file.id) return setRemoving(file.id);
    setRemoving(undefined);
    setBusy("Deleting…");
    try {
      await call({ action: "remove_file", user_id: userId, value: file.id });
      toast({ title: `${file.name} deleted` });
    } catch (e) {
      problem(e);
    }
    await refresh();
    setBusy(undefined);
  }

  return (
    <div className="space-y-3">
      <div>
        <div className="font-medium">Signed papers and other files</div>
        <p className="text-muted-foreground">The rider can open these from their profile. Don't add notes meant only for the team.</p>
      </div>
      <form className="space-y-3" onSubmit={add}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="file-name">What is it?</Label>
            <Input id="file-name" list="file-names" required maxLength={90} placeholder="Delivery note" value={name} onChange={(e) => setName(e.target.value)} />
            <datalist id="file-names">
              <option value="Delivery note" />
              <option value="Rental agreement" />
              <option value="Signed terms" />
            </datalist>
          </div>
          <div className="space-y-2">
            <Label htmlFor="file-picker">PDF or photos, up to 10 MB each</Label>
            <Input
              key={inputKey}
              id="file-picker"
              type="file"
              multiple
              accept={ACCEPT.join(",")}
              disabled={!!busy}
              onChange={(e) => setPicked([...(e.target.files ?? [])])}
            />
          </div>
        </div>
        <Button type="submit" variant="outline" disabled={!!busy || !name.trim() || picked.length === 0}>Add</Button>
        {busy && <p role="status" className="text-muted-foreground">{busy}</p>}
      </form>
      {files && files.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="min-w-0">
                {f.url ? (
                  <a href={f.url} target="_blank" rel="noopener noreferrer" className="break-words font-medium text-primary hover:underline">{f.name}</a>
                ) : <span>{f.name} (could not be opened)</span>}
                <div className="text-xs text-muted-foreground">
                  {new Date(f.added_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                </div>
              </div>
              <Button variant="outline" size="sm" disabled={!!busy} onBlur={() => setRemoving(undefined)} onClick={() => void remove(f)}>
                {removing === f.id ? "Delete for good?" : "Remove"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
