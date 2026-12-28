-- GST on rent is 5%, not 18%. 5 or 0: the team can still switch it off in /admin.
CREATE OR REPLACE FUNCTION public.gst_rate()
RETURNS int LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN coalesce((SELECT s.gst_on FROM public.payment_settings s), true) THEN 5 ELSE 0 END;
$$;
