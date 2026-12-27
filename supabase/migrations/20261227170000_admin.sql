-- Who may use /admin. Add people here from the Supabase dashboard only: the website's own key cannot.
CREATE TABLE IF NOT EXISTS public.admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now()
);

-- Every admin action. The website can add lines but never edit or delete them.
CREATE TABLE IF NOT EXISTS public.admin_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_email text NOT NULL,
  action text NOT NULL,
  target text,
  value text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admins, public.admin_log FROM anon, authenticated, service_role;
GRANT SELECT ON public.admins TO service_role;
GRANT SELECT, INSERT ON public.admin_log TO service_role;

-- The server cannot read auth.users directly, so the admin list goes through here.
CREATE OR REPLACE FUNCTION public.admin_riders()
RETURNS SETOF public.riders
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT * FROM public.riders ORDER BY signed_up_at DESC;
$$;
REVOKE ALL ON FUNCTION public.admin_riders() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_riders() TO service_role;
