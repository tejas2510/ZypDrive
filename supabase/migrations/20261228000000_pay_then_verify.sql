-- Riders pay as soon as the ID check passes and everything is handed in. The team checks after payment and
-- approves the handover, or rejects and refunds in full. Before this, the team had to open payment first.

ALTER TABLE public.rider_details ADD COLUMN IF NOT EXISTS phone text;

DROP FUNCTION IF EXISTS public.admin_riders();
DROP FUNCTION IF EXISTS public.my_work_email();
DROP VIEW IF EXISTS public.riders;

-- Discount codes the team makes in /admin and shares. Amounts never change after a code is made, so a rider's
-- discount cannot move under them. Turning a code off stops new riders, and those already using it keep it.
CREATE TABLE IF NOT EXISTS public.coupons (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9]{4,20}$'),
  rupees_off int CHECK (rupees_off BETWEEN 1 AND 5999), -- always below the cheapest plan
  percent_off int CHECK (percent_off BETWEEN 1 AND 100),
  every_month boolean NOT NULL, -- false: the first month only
  max_riders int NOT NULL DEFAULT 1 CHECK (max_riders BETWEEN 1 AND 100000),
  only_email text CHECK (only_email = lower(only_email)), -- empty: any rider
  only_plan text CHECK (only_plan IN ('corporate', 'gig')), -- empty: any plan
  last_day date, -- the last day a rider can add it, India time. Empty means no end date.
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(rupees_off, percent_off) = 1)
);
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coupons FROM anon, authenticated;
GRANT ALL ON public.coupons TO service_role;

-- What the team has decided about a rider. No row means nothing decided yet.
ALTER TABLE public.rider_payments
  DROP COLUMN IF EXISTS enabled,
  ADD COLUMN IF NOT EXISTS blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS decision text CHECK (decision IN ('approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS decision_reason text,
  ADD COLUMN IF NOT EXISTS handover_note text,
  ADD COLUMN IF NOT EXISTS coupon_code text REFERENCES public.coupons(code);
CREATE INDEX IF NOT EXISTS rider_payments_coupon_code ON public.rider_payments (coupon_code);

-- The prices on the website. Change them here and in src/components/landing/Pricing.tsx together.
CREATE OR REPLACE FUNCTION public.plan_prices(p_plan text)
RETURNS TABLE (monthly_price int, deposit int) LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT s.monthly_price, s.deposit
  FROM (VALUES ('corporate', 6000, 2000), ('gig', 7500, 3000)) AS s (plan, monthly_price, deposit)
  WHERE s.plan = p_plan;
$$;

-- One row per account, for the team.
-- Anything that takes payment must read can_pay, first_month, later_months and deposit from here, on the server.
CREATE VIEW public.riders WITH (security_invoker = true) AS
SELECT
  s.*,
  coalesce(
    s.kyc_status = 'Approved'
      AND s.documents_status IN ('pending', 'approved')
      AND (s.plan = 'gig' OR s.work_email_status IN ('pending', 'approved'))
      AND NOT s.payment_blocked
      AND s.decision IS DISTINCT FROM 'rejected',
    false) AS can_pay
FROM (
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
    r.plan,
    r.phone,
    r.emergency_name,
    r.emergency_phone,
    CASE
      WHEN r.phone IS NULL THEN 'missing'
      WHEN x.uploaded < cardinality(public.required_documents(r.plan, r.address_differs)) THEN 'missing'
      WHEN x.rejected > 0 THEN 'rejected'
      WHEN x.pending > 0 THEN 'pending'
      ELSE 'approved'
    END AS documents_status,
    coalesce(p.blocked, false) AS payment_blocked,
    p.decision,
    p.decision_reason,
    p.handover_note,
    s.monthly_price,
    s.monthly_price - coalesce(o.amount, 0) AS first_month,
    s.monthly_price - CASE WHEN c.every_month THEN o.amount ELSE 0 END AS later_months,
    s.deposit,
    p.coupon_code
  FROM auth.users u
  LEFT JOIN public.kyc_verifications k ON k.user_id = u.id
  LEFT JOIN public.work_email_verifications v ON v.user_id = u.id
  LEFT JOIN public.company_domains d ON d.domain = v.domain
  LEFT JOIN public.rider_payments p ON p.user_id = u.id
  LEFT JOIN public.rider_details r ON r.user_id = u.id
  LEFT JOIN LATERAL public.plan_prices(r.plan) s ON true
  -- A code for the other plan gives nothing, for example after the rider changes plan.
  LEFT JOIN public.coupons c ON c.code = p.coupon_code AND (c.only_plan IS NULL OR c.only_plan = r.plan)
  LEFT JOIN LATERAL (SELECT coalesce(c.rupees_off, round(s.monthly_price * c.percent_off / 100.0)::int) AS amount) o ON true
  LEFT JOIN LATERAL (
    SELECT
      count(*) AS uploaded,
      count(*) FILTER (WHERE rd.status = 'rejected') AS rejected,
      count(*) FILTER (WHERE rd.status = 'pending') AS pending
    FROM public.rider_documents rd
    WHERE rd.user_id = u.id AND rd.type = ANY (public.required_documents(r.plan, r.address_differs))
  ) x ON true
) s;
REVOKE ALL ON public.riders FROM anon, authenticated;

CREATE FUNCTION public.admin_riders()
RETURNS SETOF public.riders
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT * FROM public.riders ORDER BY signed_up_at DESC;
$$;
REVOKE ALL ON FUNCTION public.admin_riders() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_riders() TO service_role;

-- What a signed-in rider may see: their own row only.
CREATE FUNCTION public.my_work_email()
RETURNS TABLE (work_email text, status text, reverify_by timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.work_email, r.work_email_status, r.reverify_by
  FROM public.riders r
  WHERE r.user_id = (SELECT auth.uid()) AND r.work_email IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.my_work_email() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_work_email() TO authenticated;

CREATE OR REPLACE FUNCTION public.my_progress()
RETURNS TABLE (kyc_status text, plan text, documents_status text, work_email_status text,
               can_pay boolean, payment_blocked boolean, decision text, decision_reason text,
               monthly_price int, first_month int, later_months int, deposit int, coupon_code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.kyc_status, r.plan, r.documents_status, r.work_email_status,
         r.can_pay, r.payment_blocked, r.decision, r.decision_reason, 
         r.monthly_price, r.first_month, r.later_months, r.deposit, r.coupon_code
  FROM public.riders r
  WHERE r.user_id = (SELECT auth.uid());
$$;
REVOKE ALL ON FUNCTION public.my_progress() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_progress() TO authenticated;

-- A signed-in rider adds a code to their own account. Returns 'ok', 'invalid', 'used_up' or 'wrong_plan'.
-- A new code replaces the old one.
CREATE OR REPLACE FUNCTION public.use_coupon(p_code text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  me uuid := (SELECT auth.uid());
  c public.coupons;
BEGIN
  IF me IS NULL THEN
    RETURN 'invalid';
  END IF;
  -- The lock makes riders wait their turn, so two cannot take the last use together.
  SELECT * INTO c FROM public.coupons WHERE code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g')) FOR UPDATE;
  IF c.code IS NULL OR NOT c.active OR (now() AT TIME ZONE 'Asia/Kolkata')::date > c.last_day
    OR c.only_email <> (SELECT lower(email) FROM auth.users WHERE id = me) THEN
    RETURN 'invalid';
  END IF;
  IF c.only_plan IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.rider_details WHERE user_id = me AND plan = c.only_plan) THEN
    RETURN 'wrong_plan';
  END IF;
  IF (SELECT count(*) FROM public.rider_payments WHERE coupon_code = c.code AND user_id <> me) >= c.max_riders THEN
    RETURN 'used_up';
  END IF;
  INSERT INTO public.rider_payments (user_id, coupon_code) VALUES (me, c.code)
  ON CONFLICT (user_id) DO UPDATE SET coupon_code = EXCLUDED.coupon_code, updated_at = now();
  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION public.use_coupon(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.use_coupon(text) TO authenticated;

-- The same as before, except that a new work email now clears the team's approval instead of closing payment.
CREATE OR REPLACE FUNCTION public.confirm_work_email_code(p_user_id uuid, p_code text)
RETURNS text LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  c public.work_email_codes;
  v_domain text;
  v_status text;
BEGIN
  SELECT * INTO c FROM public.work_email_codes
  WHERE user_id = p_user_id ORDER BY id DESC LIMIT 1 FOR UPDATE;

  IF c.id IS NULL OR c.used OR c.attempts >= 5 OR c.created_at < now() - interval '10 minutes' THEN
    RETURN 'code_expired';
  END IF;
  IF c.code_hash <> encode(sha256(convert_to(c.email || p_code, 'UTF8')), 'hex') THEN
    UPDATE public.work_email_codes SET attempts = attempts + 1 WHERE id = c.id;
    RETURN 'wrong_code';
  END IF;
  UPDATE public.work_email_codes SET used = true WHERE id = c.id;

  IF EXISTS (SELECT 1 FROM public.work_email_verifications WHERE email = c.email AND user_id <> p_user_id) THEN
    RETURN 'email_taken';
  END IF;

  v_domain := split_part(c.email, '@', 2);
  INSERT INTO public.company_domains (domain) VALUES (v_domain) ON CONFLICT (domain) DO NOTHING;
  SELECT status INTO v_status FROM public.company_domains WHERE domain = v_domain;
  IF v_status = 'blocked' THEN
    RETURN 'blocked';
  END IF;

  -- A rejection stays: only the team can lift it. Re-confirming the same email keeps the approval.
  UPDATE public.rider_payments SET decision = NULL, updated_at = now()
  WHERE user_id = p_user_id AND decision = 'approved' AND NOT EXISTS (
    SELECT 1 FROM public.work_email_verifications WHERE user_id = p_user_id AND email = c.email);

  INSERT INTO public.work_email_verifications (user_id, email, domain)
  VALUES (p_user_id, c.email, v_domain)
  ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email, domain = EXCLUDED.domain, verified_at = now();
  RETURN v_status;
END;
$$;

-- Photos of the scooter, added by the team at handover and shown to that rider.
-- Private, with no access rules, so files can only be reached through short-lived links made by the server.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('handover', 'handover', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET
  public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
