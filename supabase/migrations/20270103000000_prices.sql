-- The team sets the monthly price and the onboarding fee in /admin. Both include GST, so turning GST on or off no longer changes
-- what a rider pays, only what the invoice shows. New prices: 5,800 a month and a 1,000 fee.
ALTER TABLE public.payment_settings
  ADD COLUMN monthly_price int NOT NULL DEFAULT 5800 CHECK (monthly_price BETWEEN 1000 AND 50000),
  -- Never 0: with a code for free rent there would be no first payment to confirm.
  ADD COLUMN onboarding_fee int NOT NULL DEFAULT 1000 CHECK (onboarding_fee BETWEEN 1 AND 50000);

-- The numbers here are only for when nothing has been saved in payment_settings yet.
CREATE OR REPLACE FUNCTION public.plan_prices(p_plan text)
RETURNS TABLE (monthly_price int, fee int) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT s.monthly_price FROM public.payment_settings s), 5800),
         coalesce((SELECT s.onboarding_fee FROM public.payment_settings s), 1000)
  WHERE p_plan = 'corporate';
$$;

-- For the website, also for people who have not signed in.
CREATE FUNCTION public.prices()
RETURNS TABLE (monthly_price int, fee int, gst_rate int) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.monthly_price, p.fee, public.gst_rate() FROM public.plan_prices('corporate') p;
$$;
REVOKE ALL ON FUNCTION public.prices() FROM public;
GRANT EXECUTE ON FUNCTION public.prices() TO anon, authenticated, service_role;

-- The limit was just below the old price. The admin function now checks a new code against the current prices.
ALTER TABLE public.coupons DROP CONSTRAINT coupons_rupees_off_check, ADD CONSTRAINT coupons_rupees_off_check CHECK (rupees_off >= 1);

-- The same as before, with GST inside the rent, and with codes that stay within prices that went down.
CREATE OR REPLACE VIEW public.riders WITH (security_invoker = true) AS
SELECT
  s.*,
  coalesce(
    s.kyc_status = 'Approved'
      AND s.documents_status IN ('pending', 'approved')
      AND NOT s.payment_blocked
      AND s.decision IS DISTINCT FROM 'rejected'
      AND NOT m.first_paid,
    false) AS can_pay,
  m.first_paid,
  m.paid_total,
  EXISTS (SELECT 1 FROM public.payment_claims q WHERE q.user_id = s.user_id AND q.status = 'pending') AS payment_claimed,
  (SELECT q.started_on FROM public.rider_payments q WHERE q.user_id = s.user_id) AS started_on,
  g.first_gst,
  g.later_gst,
  m.first_due,
  (SELECT pp.fee FROM public.plan_prices(s.plan) pp) - s.fee AS fee_off, -- already taken off fee
  coalesce((SELECT q.verified_in_person FROM public.rider_payments q WHERE q.user_id = s.user_id), false) AS verified_in_person,
  -- Our team's own answer comes first. Without one, only a licence that passed the online ID check counts.
  coalesce(
    (SELECT q.has_licence FROM public.rider_payments q WHERE q.user_id = s.user_id),
    (SELECT k.status = 'Approved' AND k.decision->'id_verifications' @> '[{"document_type": "Driver''s License", "status": "Approved"}]'
     FROM public.kyc_verifications k WHERE k.user_id = s.user_id),
    false) AS has_licence,
  b.bill_off,
  m.refunded_total
FROM (
  SELECT
    u.id AS user_id,
    u.email AS login_email,
    u.created_at AS signed_up_at,
    u.last_sign_in_at,
    coalesce(u.banned_until > now(), false) AS login_blocked,
    -- The team saw the person and their papers, so the online check and the uploads are not needed.
    CASE WHEN p.verified_in_person THEN 'Approved' ELSE k.status END AS kyc_status,
    CASE WHEN NOT coalesce(p.verified_in_person, false) THEN k.reason END AS kyc_reason,
    r.plan,
    r.phone,
    r.emergency_name,
    r.emergency_phone,
    CASE
      WHEN r.phone IS NULL THEN 'missing'
      WHEN p.verified_in_person THEN 'approved'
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
    s.monthly_price - CASE WHEN c.every_month THEN coalesce(o.amount, 0) ELSE 0 END AS later_months,
    s.fee - coalesce(o.fee_off, 0) AS fee,
    p.coupon_code
  FROM auth.users u
  LEFT JOIN public.kyc_verifications k ON k.user_id = u.id
  LEFT JOIN public.rider_payments p ON p.user_id = u.id
  LEFT JOIN public.rider_details r ON r.user_id = u.id
  LEFT JOIN LATERAL public.plan_prices(r.plan) s ON true
  LEFT JOIN public.coupons c ON c.code = p.coupon_code
  LEFT JOIN LATERAL (
    SELECT
      CASE WHEN c.applies_to IN ('rent', 'both') THEN least(coalesce(c.rupees_off, round(s.monthly_price * c.percent_off / 100.0)::int), s.monthly_price) END AS amount,
      -- Never more than the rent or the fee itself, because a price can go down after a code was made.
      CASE WHEN c.applies_to IN ('fee', 'both') THEN least(coalesce(c.rupees_off, round(s.fee * c.percent_off / 100.0)::int), s.fee) END AS fee_off
  ) o ON true
  LEFT JOIN LATERAL (
    SELECT
      count(*) AS uploaded,
      count(*) FILTER (WHERE rd.status = 'rejected') AS rejected,
      count(*) FILTER (WHERE rd.status = 'pending') AS pending
    FROM public.rider_documents rd
    WHERE rd.user_id = u.id AND rd.type = ANY (public.required_documents(r.plan, r.address_differs))
  ) x ON true
) s
-- paid_total is what we still hold, after refunds. first_paid looks at what came in, so a refund never turns into a new bill.
-- `settles` is the team accepting a smaller first payment as enough.
CROSS JOIN LATERAL (
  -- Nothing on top: GST is inside the prices.
  SELECT 0 AS first_gst, 0 AS later_gst
) g
CROSS JOIN LATERAL (
  -- Off everything together, GST included. Always leaves 1 rupee, because a bill of nothing could never be confirmed.
  SELECT coalesce((
    SELECT least(coalesce(c.rupees_off, round((s.first_month + g.first_gst + s.fee) * c.percent_off / 100.0)::int), s.first_month + g.first_gst + s.fee - 1)
    FROM public.coupons c WHERE c.code = s.coupon_code AND c.applies_to = 'bill'
  ), 0) AS bill_off
) b
CROSS JOIN LATERAL (
  SELECT
    t.received - t.refunded AS paid_total,
    t.refunded AS refunded_total,
    coalesce(t.due_then, s.first_month + g.first_gst + s.fee - b.bill_off) AS first_due,
    t.received > 0 AND (t.settled OR coalesce(t.received >= coalesce(t.due_then, s.first_month + g.first_gst + s.fee - b.bill_off), false)) AS first_paid
  FROM (
    SELECT
      coalesce(sum(y.amount) FILTER (WHERE NOT y.is_refund), 0)::int AS received,
      coalesce(sum(y.amount) FILTER (WHERE y.is_refund), 0)::int AS refunded,
      coalesce(bool_or(y.settles), false) AS settled,
      -- What was due when they paid, so turning GST on or off later never changes who has paid.
      min(y.due_then) FILTER (WHERE y.plan_then = s.plan) AS due_then
    FROM public.payments y
    WHERE y.user_id = s.user_id AND y.removed_at IS NULL
      AND y.created_at >= public.paying_since(s.user_id)
  ) t
) m;

-- A rider who opened the payment page before a price went up pays the old price, and that is enough.
ALTER TABLE public.cashfree_orders ADD COLUMN due_then int, ADD COLUMN rent_then int, ADD COLUMN coupon_then text;
CREATE FUNCTION public.remember_order_price()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  SELECT r.first_due, r.later_months + r.later_gst, r.coupon_code INTO NEW.due_then, NEW.rent_then, NEW.coupon_then
  FROM public.riders r WHERE r.user_id = NEW.user_id;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.remember_order_price() FROM public, anon, authenticated;
CREATE TRIGGER remember_order_price BEFORE INSERT ON public.cashfree_orders FOR EACH ROW EXECUTE FUNCTION public.remember_order_price();

-- The same as before, with the price of the day the order was made.
CREATE OR REPLACE FUNCTION public.record_cashfree_payment(p_order_id text, p_method text, p_reference text, p_paid_on date)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o public.cashfree_orders;
  v_id uuid;
BEGIN
  UPDATE public.cashfree_orders SET paid_at = now() WHERE order_id = p_order_id AND paid_at IS NULL RETURNING * INTO o;
  IF o.order_id IS NULL THEN
    RETURN NULL;
  END IF;
  -- The team may have typed in the same payment by hand already.
  INSERT INTO public.payments (user_id, amount, purpose, method, reference, paid_on, recorded_by)
  VALUES (o.user_id, o.amount, o.purpose, p_method, p_reference, p_paid_on, CASE WHEN o.is_test THEN 'Cashfree test' ELSE 'Cashfree' END)
  ON CONFLICT DO NOTHING RETURNING id INTO v_id;
  -- Not when they took their promo code off after opening the page: then they owe the full price.
  UPDATE public.payments y SET due_then = least(y.due_then, o.due_then), rent_then = least(y.rent_then, o.rent_then)
  WHERE y.id = v_id AND y.coupon_then IS NOT DISTINCT FROM o.coupon_then;
  RETURN v_id;
END;
$$;
