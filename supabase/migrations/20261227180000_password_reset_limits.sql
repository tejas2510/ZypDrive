-- Stops anyone from flooding a rider's inbox with reset emails.
CREATE TABLE IF NOT EXISTS public.password_reset_sends (
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.password_reset_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.password_reset_sends FROM anon, authenticated;
GRANT ALL ON public.password_reset_sends TO service_role;

-- True at most once every 45 seconds and 5 times an hour for each address.
CREATE OR REPLACE FUNCTION public.allow_password_reset(p_email text)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('password_reset_sends'));
  DELETE FROM public.password_reset_sends WHERE created_at < now() - interval '1 day';
  IF EXISTS (SELECT 1 FROM public.password_reset_sends
             WHERE email = p_email AND created_at > now() - interval '45 seconds')
    OR (SELECT count(*) FROM public.password_reset_sends
        WHERE email = p_email AND created_at > now() - interval '1 hour') >= 5 THEN
    RETURN false;
  END IF;
  INSERT INTO public.password_reset_sends (email) VALUES (p_email);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.allow_password_reset(text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.allow_password_reset(text) TO service_role;
