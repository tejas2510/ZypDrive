-- What each rider tells us, and the documents they upload. Aadhaar and licence are NOT collected here:
-- they go through the ID check, so no Aadhaar copies are stored by us.
CREATE TABLE IF NOT EXISTS public.rider_details (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  plan text NOT NULL CHECK (plan IN ('corporate', 'gig')),
  emergency_name text NOT NULL,
  emergency_phone text NOT NULL,
  address_differs boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rider_documents (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('company_id', 'gig_profile', 'address_proof')),
  path text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reason text,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, type)
);

-- Riders can read their own rows. Every change goes through the documents function.
ALTER TABLE public.rider_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rider_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rider_details, public.rider_documents FROM anon, authenticated;
GRANT SELECT ON public.rider_details TO authenticated;
GRANT SELECT (user_id, type, status, reason, uploaded_at) ON public.rider_documents TO authenticated;
GRANT ALL ON public.rider_details, public.rider_documents TO service_role;
DROP POLICY IF EXISTS "Riders read their own details" ON public.rider_details;
CREATE POLICY "Riders read their own details" ON public.rider_details
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "Riders read their own documents" ON public.rider_documents;
CREATE POLICY "Riders read their own documents" ON public.rider_documents
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- Private bucket with no access rules, so files can only be reached through short-lived links made by the server.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('rider-documents', 'rider-documents', false, 10485760,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO UPDATE SET
  public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.required_documents(p_plan text, p_address_differs boolean)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE p_plan WHEN 'corporate' THEN ARRAY['company_id'] WHEN 'gig' THEN ARRAY['gig_profile'] ELSE ARRAY[]::text[] END
    || CASE WHEN p_address_differs THEN ARRAY['address_proof'] ELSE ARRAY[]::text[] END;
$$;

-- The same view as before, with plan, emergency contact and document status added at the end.
CREATE OR REPLACE VIEW public.riders WITH (security_invoker = true) AS
SELECT
  u.id AS user_id,
  u.email AS login_email,
  u.created_at AS signed_up_at,
  u.last_sign_in_at,
  coalesce(u.banned_until > now(), false) AS login_blocked,
  k.status AS kyc_status,
  k.reason AS kyc_reason,
  v.email AS work_email,
  CASE
    WHEN d.status = 'blocked' THEN 'blocked'
    WHEN now() >= v.verified_at + interval '6 months' THEN 'expired'
    ELSE d.status
  END AS work_email_status,
  v.verified_at + interval '6 months' AS reverify_by,
  coalesce(p.enabled, false) AS payment_switch,
  coalesce(p.enabled, false)
    AND coalesce(d.status <> 'blocked' AND now() < v.verified_at + interval '6 months', true) AS payment_enabled,
  r.plan,
  r.emergency_name,
  r.emergency_phone,
  CASE
    WHEN r.user_id IS NULL THEN 'missing'
    WHEN x.uploaded < cardinality(public.required_documents(r.plan, r.address_differs)) THEN 'missing'
    WHEN x.rejected > 0 THEN 'rejected'
    WHEN x.pending > 0 THEN 'pending'
    ELSE 'approved'
  END AS documents_status
FROM auth.users u
LEFT JOIN public.kyc_verifications k ON k.user_id = u.id
LEFT JOIN public.work_email_verifications v ON v.user_id = u.id
LEFT JOIN public.company_domains d ON d.domain = v.domain
LEFT JOIN public.rider_payments p ON p.user_id = u.id
LEFT JOIN public.rider_details r ON r.user_id = u.id
LEFT JOIN LATERAL (
  SELECT
    count(*) AS uploaded,
    count(*) FILTER (WHERE rd.status = 'rejected') AS rejected,
    count(*) FILTER (WHERE rd.status = 'pending') AS pending
  FROM public.rider_documents rd
  WHERE rd.user_id = u.id AND rd.type = ANY (public.required_documents(r.plan, r.address_differs))
) x ON true;
REVOKE ALL ON public.riders FROM anon, authenticated;
