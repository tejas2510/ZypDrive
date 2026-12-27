import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

export const HANDOVER_BUCKET = "handover";

/** Photos the team took of a rider's scooter, oldest first. The links work for an hour. */
export async function handoverPhotos(db: SupabaseClient, riderId: string) {
  const files = db.storage.from(HANDOVER_BUCKET);
  const { data, error } = await files.list(riderId, { limit: 100, sortBy: { column: "created_at", order: "asc" } });
  if (error) throw error;
  return await Promise.all(
    data.map(async (f) => {
      const { data: link } = await files.createSignedUrl(`${riderId}/${f.name}`, 3600);
      return { name: f.name, added_at: f.created_at, url: link?.signedUrl ?? null };
    }),
  );
}
