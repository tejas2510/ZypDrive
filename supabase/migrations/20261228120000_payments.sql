-- Money received from and returned to riders. For now the team records it in /admin after a UPI, bank or cash payment.
-- Lines are never deleted: a mistake is marked as removed, so the history stays complete.
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT, -- a rider with payments cannot be deleted
  amount int NOT NULL CHECK (amount BETWEEN 1 AND 1000000), -- rupees
  is_refund boolean NOT NULL DEFAULT false,
  purpose text NOT NULL CHECK (purpose IN ('first', 'rent', 'other')),
  method text NOT NULL CHECK (method IN ('upi', 'bank', 'cash')),
  reference text CHECK (char_length(reference) BETWEEN 1 AND 60), -- the UPI or bank reference number
  paid_on date NOT NULL,
  settles boolean NOT NULL DEFAULT false CHECK (NOT (settles AND is_refund)),
  recorded_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz
);
CREATE INDEX IF NOT EXISTS payments_user_id ON public.payments (user_id);
-- The same transfer cannot be counted twice, for one rider or two.
CREATE UNIQUE INDEX IF NOT EXISTS payments_reference ON public.payments (upper(reference)) WHERE removed_at IS NULL;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payments FROM anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE (removed_at) ON public.payments TO service_role;

-- The same view as before, with first_paid and paid_total added, and can_pay off once the first payment is in.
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
  m.paid_total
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
               first_paid boolean, paid_total int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.kyc_status, r.plan, r.documents_status, r.work_email_status,
         r.can_pay, r.payment_blocked, r.decision, r.decision_reason, 
         r.monthly_price, r.first_month, r.later_months, r.deposit, r.coupon_code,
         r.first_paid, r.paid_total
  FROM public.riders r
  WHERE r.user_id = (SELECT auth.uid());
$$;
REVOKE ALL ON FUNCTION public.my_progress() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_progress() TO authenticated;

CREATE OR REPLACE FUNCTION public.my_payments()
RETURNS TABLE (id uuid, amount int, is_refund boolean, purpose text, method text, reference text, paid_on date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT y.id, y.amount, y.is_refund, y.purpose, y.method, y.reference, y.paid_on
  FROM public.payments y
  WHERE y.user_id = (SELECT auth.uid()) AND y.removed_at IS NULL
  ORDER BY y.paid_on, y.created_at;
$$;
REVOKE ALL ON FUNCTION public.my_payments() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_payments() TO authenticated;
