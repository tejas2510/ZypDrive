-- Which accounts look like the same person, from the matches Didit sends with each ID check.
-- Only the later account's result names the earlier one, so every match is listed both ways.
-- Sharing an internet connection is left out: a family, office or mobile network does that all the time.
-- shortcut: reads every saved result on each call, store the matches in their own table beyond a few thousand riders
CREATE FUNCTION public.admin_same_person()
RETURNS TABLE (user_id uuid, other_id uuid, other_email text, same_id boolean, face_percent int, same_device boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH found AS (
    SELECT k.user_id::text AS a, m ->> 'vendor_data' AS b, 'id' AS kind, NULL::numeric AS percent
      FROM public.kyc_verifications k, jsonb_path_query(k.decision, '$.id_verifications[*].matches[*]') m
    UNION ALL
    SELECT k.user_id::text, m ->> 'vendor_data', 'face', (m ->> 'similarity_percentage')::numeric
      FROM public.kyc_verifications k, jsonb_path_query(k.decision, '$.liveness_checks[*].matches[*]') m
    UNION ALL
    SELECT k.user_id::text, m ->> 'vendor_data', 'device', NULL
      FROM public.kyc_verifications k, jsonb_path_query(k.decision, '$.ip_analyses[*].matches[*] ? (@.match_type == "device_fingerprint")') m
  ), both_ways AS (
    SELECT a, b, kind, percent FROM found
    UNION ALL
    SELECT b, a, kind, percent FROM found
  )
  SELECT me.id, other.id, other.email::text, bool_or(w.kind = 'id'), round(max(w.percent))::int, bool_or(w.kind = 'device')
  FROM both_ways w
  JOIN auth.users me ON me.id::text = w.a
  JOIN auth.users other ON other.id::text = w.b
  WHERE w.a <> w.b
  GROUP BY me.id, other.id, other.email
$$;
REVOKE ALL ON FUNCTION public.admin_same_person() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_same_person() TO service_role;
