import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

/** Signed papers and other files the team keeps for a rider, oldest first. The links work for an hour. */
export async function riderFiles(db: SupabaseClient, riderId: string) {
  const { data, error } = await db.from("rider_files").select("id, name, path, added_at").eq("user_id", riderId).order("added_at");
  if (error) throw error;
  return await Promise.all(
    data.map(async ({ path, ...file }) => {
      const { data: link } = await db.storage.from("rider-documents").createSignedUrl(path, 3600);
      return { ...file, url: link?.signedUrl ?? null };
    }),
  );
}
