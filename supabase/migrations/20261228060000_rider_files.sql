-- Signed papers and any other file the team keeps for a rider, such as the delivery note. The rider can open them.
-- The files are in the private rider-documents bucket, so they open only through short-lived links from the server.
CREATE TABLE IF NOT EXISTS public.rider_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  path text NOT NULL UNIQUE,
  added_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rider_files_user_id ON public.rider_files (user_id);
ALTER TABLE public.rider_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rider_files FROM anon, authenticated;
GRANT ALL ON public.rider_files TO service_role;
