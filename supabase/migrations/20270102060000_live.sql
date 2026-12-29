-- Open pages refresh by themselves. Every change to a rider's data adds one to their number, and pages ask for that number
-- every few seconds. Only when it is different do they load again.
CREATE TABLE public.changes (
  key text PRIMARY KEY, -- a rider's id, 'riders' for something every rider sees, or 'team' for something only the team sees
  n bigint NOT NULL DEFAULT 1
);
ALTER TABLE public.changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.changes FROM anon, authenticated, service_role;
GRANT SELECT ON public.changes TO service_role;

-- The argument is the column with the rider's id, or '=' and a fixed key.
CREATE FUNCTION public.count_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_row jsonb := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  v_key text := CASE WHEN TG_ARGV[0] LIKE '=%' THEN substr(TG_ARGV[0], 2) ELSE split_part(v_row ->> TG_ARGV[0], '/', 1) END;
BEGIN
  INSERT INTO public.changes AS c (key) VALUES (v_key) ON CONFLICT (key) DO UPDATE SET n = c.n + 1;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- A page that has to be reloaded is better than a payment or a sign-up that fails.
  RAISE WARNING 'count_change: %', SQLERRM;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.count_change() FROM public, anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['kyc_verifications', 'rider_details', 'rider_documents', 'rider_files', 'rider_payments', 'payments',
                           'payment_claims', 'invoices', 'rent_reminders'] LOOP
    EXECUTE format('CREATE TRIGGER count_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.count_change(''user_id'')', t);
  END LOOP;
END;
$$;
CREATE TRIGGER count_change AFTER INSERT OR UPDATE OR DELETE ON public.payment_settings FOR EACH ROW EXECUTE FUNCTION public.count_change('=riders');
CREATE TRIGGER count_change AFTER INSERT OR UPDATE OR DELETE ON public.coupons FOR EACH ROW EXECUTE FUNCTION public.count_change('=team');
CREATE TRIGGER count_change AFTER INSERT OR DELETE ON public.contact_messages FOR EACH ROW EXECUTE FUNCTION public.count_change('=team');
-- New and deleted accounts, and blocked logins. Not every sign-in.
CREATE TRIGGER count_change AFTER INSERT OR DELETE OR UPDATE OF banned_until, email ON auth.users FOR EACH ROW EXECUTE FUNCTION public.count_change('id');
-- Photos of the scooter at handover have no table of their own. Their names start with the rider's id.
CREATE TRIGGER count_change_added AFTER INSERT ON storage.objects FOR EACH ROW WHEN (NEW.bucket_id = 'handover') EXECUTE FUNCTION public.count_change('name');
CREATE TRIGGER count_change_removed AFTER DELETE ON storage.objects FOR EACH ROW WHEN (OLD.bucket_id = 'handover') EXECUTE FUNCTION public.count_change('name');

-- For a rider, about themselves. For the team, about everyone. A number says nothing about what changed.
CREATE FUNCTION public.change_count(p_team boolean)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(sum(c.n), 0)::bigint FROM public.changes c
  WHERE CASE WHEN p_team THEN EXISTS (SELECT 1 FROM public.admins a WHERE a.user_id = (SELECT auth.uid()))
        ELSE c.key IN ((SELECT auth.uid())::text, 'riders') END;
$$;
REVOKE ALL ON FUNCTION public.change_count(boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.change_count(boolean) TO authenticated;
