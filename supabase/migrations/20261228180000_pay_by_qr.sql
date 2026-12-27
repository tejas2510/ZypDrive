-- Riders pay by UPI QR or bank transfer and send the payment ID. The team checks the bank, then confirms it.

-- Where riders send money. One row, filled in from /admin. Never put real details in this file: the code is public.
CREATE TABLE IF NOT EXISTS public.payment_settings (
  only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  payee_name text,
  upi_id text,
  bank_name text,
  account_name text,
  account_number text,
  ifsc text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payment_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount int NOT NULL CHECK (amount > 0), -- what was due when the rider paid
  method text NOT NULL CHECK (method IN ('upi', 'bank')),
  reference text NOT NULL CHECK (reference ~ '^[A-Z0-9]{8,40}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS payment_claims_one_pending ON public.payment_claims (user_id) WHERE status = 'pending';
CREATE UNIQUE INDEX IF NOT EXISTS payment_claims_reference ON public.payment_claims (reference) WHERE status <> 'rejected';

ALTER TABLE public.payment_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_settings, public.payment_claims FROM anon, authenticated;
GRANT ALL ON public.payment_settings, public.payment_claims TO service_role;

-- The first day of the subscription. Set when the team approves, and the team can move it to the handover day.
ALTER TABLE public.rider_payments ADD COLUMN IF NOT EXISTS started_on date;

-- The same view as before, with payment_claimed and started_on added.
CREATE OR REPLACE VIEW public.riders WITH (security_invoker = true) AS
SELECT
  s.*,
  coalesce(
    s.kyc_status = 'Approved'
      AND s.documents_status IN ('pending', 'approved')
      AND (s.plan = 'gig' OR s.work_email_status IN ('pending', 'approved'))
      AND NOT s.payment_blocked
      AND s.decision IS DISTINCT FROM 'rejected'
      AND NOT m.first_paid,
    false) AS can_pay,
  m.first_paid,
  m.paid_total,
  EXISTS (SELECT 1 FROM public.payment_claims q WHERE q.user_id = s.user_id AND q.status = 'pending') AS payment_claimed,
  (SELECT q.started_on FROM public.rider_payments q WHERE q.user_id = s.user_id) AS started_on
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
) s
-- Refunds count against what was paid. `settles` is the team accepting a smaller first payment as enough.
CROSS JOIN LATERAL (
  SELECT
    t.total AS paid_total,
    t.total > 0 AND (t.settled OR coalesce(t.total >= s.first_month + s.deposit, false)) AS first_paid
  FROM (
    SELECT
      coalesce(sum(CASE WHEN y.is_refund THEN -y.amount ELSE y.amount END), 0)::int AS total,
      coalesce(bool_or(y.settles), false) AS settled
    FROM public.payments y
    WHERE y.user_id = s.user_id AND y.removed_at IS NULL
  ) t
) m;
REVOKE ALL ON public.riders FROM anon, authenticated;

DROP FUNCTION IF EXISTS public.my_progress();
CREATE FUNCTION public.my_progress()
RETURNS TABLE (kyc_status text, plan text, documents_status text, work_email_status text,
               can_pay boolean, payment_blocked boolean, decision text, decision_reason text,
               monthly_price int, first_month int, later_months int, deposit int, coupon_code text,
               first_paid boolean, paid_total int, payment_claimed boolean, started_on date, claim_problem text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.kyc_status, r.plan, r.documents_status, r.work_email_status,
         r.can_pay, r.payment_blocked, r.decision, r.decision_reason, 
         r.monthly_price, r.first_month, r.later_months, r.deposit, r.coupon_code,
         r.first_paid, r.paid_total, r.payment_claimed, r.started_on,
         -- Why the last payment ID was turned down, until the rider sends another one.
         (SELECT CASE WHEN q.status = 'rejected' THEN q.reason END
          FROM public.payment_claims q WHERE q.user_id = r.user_id ORDER BY q.created_at DESC LIMIT 1)
  FROM public.riders r
  WHERE r.user_id = (SELECT auth.uid());
$$;
REVOKE ALL ON FUNCTION public.my_progress() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_progress() TO authenticated;

-- Shown only to a rider who can pay now.
CREATE OR REPLACE FUNCTION public.payment_details()
RETURNS TABLE (payee_name text, upi_id text, bank_name text, account_name text, account_number text, ifsc text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.payee_name, s.upi_id, s.bank_name, s.account_name, s.account_number, s.ifsc
  FROM public.payment_settings s
  WHERE (s.upi_id IS NOT NULL OR s.account_number IS NOT NULL)
    AND EXISTS (SELECT 1 FROM public.riders r WHERE r.user_id = (SELECT auth.uid()) AND r.can_pay);
$$;
REVOKE ALL ON FUNCTION public.payment_details() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.payment_details() TO authenticated;

-- Returns 'ok', 'invalid', 'used' (someone already sent this ID) or 'not_ready'.
CREATE OR REPLACE FUNCTION public.claim_payment(p_user_id uuid, p_method text, p_reference text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_reference text := upper(regexp_replace(coalesce(p_reference, ''), '[^A-Za-z0-9]', '', 'g'));
  v_due int;
BEGIN
  IF v_reference !~ '^[A-Z0-9]{8,40}$' OR v_reference !~ '[0-9]' OR p_method NOT IN ('upi', 'bank') OR p_method IS NULL THEN
    RETURN 'invalid';
  END IF;
  SELECT r.first_month + r.deposit - r.paid_total INTO v_due
  FROM public.riders r WHERE r.user_id = p_user_id AND r.can_pay AND NOT r.payment_claimed;
  IF v_due IS NULL OR v_due <= 0 THEN
    RETURN 'not_ready';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payments WHERE upper(reference) = v_reference AND removed_at IS NULL) THEN
    RETURN 'used';
  END IF;
  INSERT INTO public.payment_claims (user_id, amount, method, reference) VALUES (p_user_id, v_due, p_method, v_reference);
  RETURN 'ok';
EXCEPTION WHEN unique_violation THEN
  RETURN 'used';
END;
$$;
REVOKE ALL ON FUNCTION public.claim_payment(uuid, text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_payment(uuid, text, text) TO service_role;

-- The team found the money in the bank. Marks the claim and records the payment together.
-- Returns 'ok', 'gone' or 'used'.
CREATE OR REPLACE FUNCTION public.confirm_claim(p_id uuid, p_user_id uuid, p_amount int, p_admin text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  c public.payment_claims;
BEGIN
  UPDATE public.payment_claims SET status = 'confirmed'
  WHERE id = p_id AND user_id = p_user_id AND status = 'pending' RETURNING * INTO c;
  IF c.id IS NULL THEN
    RETURN 'gone';
  END IF;
  INSERT INTO public.payments (user_id, amount, purpose, method, reference, paid_on, recorded_by)
  VALUES (c.user_id, p_amount, 'first', c.method, c.reference, (c.created_at AT TIME ZONE 'Asia/Kolkata')::date, p_admin);
  RETURN 'ok';
EXCEPTION WHEN unique_violation THEN
  RETURN 'used';
END;
$$;
REVOKE ALL ON FUNCTION public.confirm_claim(uuid, uuid, int, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_claim(uuid, uuid, int, text) TO service_role;
