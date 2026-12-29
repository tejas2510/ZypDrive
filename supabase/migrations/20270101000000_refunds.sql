-- A refund closes a purchase. It never becomes a new bill, and a rider who got everything back can subscribe again.
ALTER TABLE public.rider_payments ADD COLUMN reopened_at timestamptz;
COMMENT ON COLUMN public.rider_payments.reopened_at IS 'When the rider subscribed again after a full refund. Older payments are history';

CREATE FUNCTION public.paying_since(p_user_id uuid)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT q.reopened_at FROM public.rider_payments q WHERE q.user_id = p_user_id), '-infinity');
$$;
REVOKE ALL ON FUNCTION public.paying_since(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.paying_since(uuid) TO service_role;

-- The same as before, with refunded_total, and with refunds no longer undoing first_paid.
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
    s.fee - coalesce(o.fee_off, 0) AS fee, -- the onboarding fee, with its GST already inside
    p.coupon_code
  FROM auth.users u
  LEFT JOIN public.kyc_verifications k ON k.user_id = u.id
  LEFT JOIN public.rider_payments p ON p.user_id = u.id
  LEFT JOIN public.rider_details r ON r.user_id = u.id
  LEFT JOIN LATERAL public.plan_prices(r.plan) s ON true
  LEFT JOIN public.coupons c ON c.code = p.coupon_code
  LEFT JOIN LATERAL (
    SELECT
      CASE WHEN c.applies_to IN ('rent', 'both') THEN coalesce(c.rupees_off, round(s.monthly_price * c.percent_off / 100.0)::int) END AS amount,
      -- Never more than the fee itself.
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
  -- On the rent after any discount. The fee already includes its GST.
  SELECT
    round(s.first_month * public.gst_rate() / 100.0)::int AS first_gst,
    round(s.later_months * public.gst_rate() / 100.0)::int AS later_gst
) g
CROSS JOIN LATERAL (
  -- Off everything together, GST included. Always less than the bill, because of the limits on coupons.
  SELECT coalesce((
    SELECT coalesce(c.rupees_off, round((s.first_month + g.first_gst + s.fee) * c.percent_off / 100.0)::int)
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

-- The same as before, but a refund no longer makes a month that has started unpaid.
CREATE OR REPLACE VIEW public.rents WITH (security_invoker = true) AS
SELECT
  r.user_id, r.login_email, r.phone, r.plan, r.payment_claimed, r.payment_blocked,
  p.started_on, p.ended_on, m.monthly,
  CASE WHEN o.months > 0 THEN n.next_due END AS next_due,
  CASE WHEN o.months > 0 THEN t.today - n.next_due END AS days_late, -- below 0 before the due date
  greatest(round(o.months * m.monthly), 0)::int AS rent_due,
  (SELECT max(e.sent_at) FROM public.rent_reminders e WHERE e.user_id = r.user_id) AS reminded_at
FROM public.riders r
JOIN public.rider_payments p ON p.user_id = r.user_id
CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today) t
CROSS JOIN LATERAL (
  SELECT count(*) AS months_due
  FROM generate_series(1, 600) k
  WHERE (p.started_on + make_interval(months => k))::date <= t.today
    AND (p.ended_on IS NULL OR (p.started_on + make_interval(months => k))::date < p.ended_on)
) d
CROSS JOIN LATERAL (
  SELECT
    coalesce(sum(y.amount::numeric / y.rent_then) FILTER (WHERE NOT y.is_refund), 0) AS received,
    coalesce(sum(y.amount::numeric / y.rent_then) FILTER (WHERE y.is_refund), 0) AS refunded
  FROM public.payments y
  WHERE y.user_id = r.user_id AND y.purpose = 'rent' AND y.removed_at IS NULL AND y.rent_then > 0
) y
CROSS JOIN LATERAL (
  SELECT
    r.later_months + r.later_gst AS monthly,
    -- Months of rent paid. A part payment counts as part of a month. A refund takes back months that have not started, for
    -- example when someone paid twice, but never makes a month they already paid for unpaid again.
    round(greatest(y.received - y.refunded, least(y.received, d.months_due)), 4) AS paid
) m
CROSS JOIN LATERAL (
  SELECT
    -- Counted from the delivery date each time, so the 31st becomes the 28th in February and the 31st again in March.
    (p.started_on + make_interval(months => 1 + floor(m.paid)::int))::date AS next_due
) n
CROSS JOIN LATERAL (
  SELECT greatest(d.months_due, CASE WHEN p.ended_on IS NULL THEN floor(m.paid) + 1 ELSE 0 END) - m.paid AS months
) o
WHERE p.started_on IS NOT NULL;

-- The same as before, with refunded_total.
DROP FUNCTION public.my_progress();
CREATE FUNCTION public.my_progress()
RETURNS TABLE (kyc_status text, plan text, documents_status text,
               can_pay boolean, payment_blocked boolean, decision text, decision_reason text,
               monthly_price int, first_month int, later_months int, fee int, coupon_code text,
               first_paid boolean, paid_total int, payment_claimed boolean, started_on date, claim_problem text,
               first_gst int, later_gst int, first_due int, gst_rate int,
               ended_on date, next_due date, days_late int, rent_due int, fee_off int, bill_off int, refunded_total int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.kyc_status, r.plan, r.documents_status,
         r.can_pay, r.payment_blocked, r.decision, r.decision_reason,
         r.monthly_price, r.first_month, r.later_months, r.fee, r.coupon_code,
         r.first_paid, r.paid_total, r.payment_claimed, r.started_on,
         -- Why the last payment ID was turned down, until the rider sends another one.
         (SELECT CASE WHEN q.status = 'rejected' THEN q.reason END
          FROM public.payment_claims q WHERE q.user_id = r.user_id ORDER BY q.created_at DESC LIMIT 1),
         r.first_gst, r.later_gst, r.first_due, public.gst_rate(),
         t.ended_on, t.next_due, t.days_late, t.rent_due, r.fee_off, r.bill_off, r.refunded_total
  FROM public.riders r
  LEFT JOIN public.rents t ON t.user_id = r.user_id
  WHERE r.user_id = (SELECT auth.uid());
$$;
REVOKE ALL ON FUNCTION public.my_progress() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_progress() TO authenticated;

-- Lets a rider who got everything back pay again. Their old payments, refunds and invoices stay listed.
CREATE FUNCTION public.reopen_payment(p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.riders r WHERE r.user_id = p_user_id AND r.first_paid AND r.paid_total <= 0 AND r.started_on IS NULL) THEN
    RETURN false;
  END IF;
  UPDATE public.rider_payments SET reopened_at = now(), decision = NULL, decision_reason = NULL, updated_at = now() WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    INSERT INTO public.rider_payments (user_id, reopened_at) VALUES (p_user_id, now());
  END IF;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.reopen_payment(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reopen_payment(uuid) TO service_role;

-- The rider's own button. Not for someone the team turned down: only the team can take them back.
CREATE FUNCTION public.subscribe_again()
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM public.riders r WHERE r.user_id = (SELECT auth.uid()) AND r.decision = 'rejected') THEN false
    ELSE public.reopen_payment((SELECT auth.uid())) END;
$$;
REVOKE ALL ON FUNCTION public.subscribe_again() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.subscribe_again() TO authenticated;

-- One first invoice per rider is now one per subscription. issue_invoice makes them one at a time, so it can check that itself.
DROP INDEX public.invoices_first;
CREATE OR REPLACE FUNCTION public.issue_invoice(p_payment_id uuid)
RETURNS TABLE (result text, invoice_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  p public.payments;
  s public.payment_settings;
  r public.riders;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_year int := extract(year FROM v_today - interval '3 months');
  v_prefix text := format('ZYP/%s-%s/', to_char(v_year % 100, 'FM00'), to_char((v_year + 1) % 100, 'FM00'));
  v_rate int;
  v_rent int;    -- the rent before GST that this payment should be for
  v_paid int;    -- rent and GST received
  v_fee int := 0; -- onboarding fee received, GST included
  v_half numeric;     -- CGST on the rent, and the same again for SGST
  v_fee_half numeric; -- and on the fee
  v_name text;
  v_next text;
  v_since timestamptz; -- when the rider subscribed again after a full refund
BEGIN
  -- One at a time, so two invoices never take the same number.
  PERFORM pg_advisory_xact_lock(hashtext('invoices'));
  SELECT * INTO p FROM public.payments WHERE id = p_payment_id AND removed_at IS NULL;
  IF p.id IS NULL OR p.is_refund OR p.purpose = 'other' THEN
    RETURN QUERY SELECT 'none', NULL::uuid;
    RETURN;
  END IF;
  v_since := public.paying_since(p.user_id);
  -- A first payment made in parts gets one invoice for all of it. One made after a full refund gets its own.
  SELECT i.id INTO invoice_id FROM public.invoices i JOIN public.payments q ON q.id = i.payment_id
  WHERE i.cancelled_at IS NULL AND (i.payment_id = p.id OR (p.purpose = 'first' AND i.purpose = 'first' AND i.user_id = p.user_id
    AND (q.created_at >= v_since) = (p.created_at >= v_since)));
  IF invoice_id IS NOT NULL THEN
    result := 'ok';
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT * INTO r FROM public.riders WHERE user_id = p.user_id;
  IF p.purpose = 'first' THEN
    IF NOT r.first_paid THEN
      RETURN QUERY SELECT 'part', NULL::uuid;
      RETURN;
    END IF;
    v_rent := r.first_month;
    SELECT sum(q.amount) INTO v_paid FROM public.payments q
    WHERE q.user_id = p.user_id AND q.purpose = 'first' AND NOT q.is_refund AND q.removed_at IS NULL
      AND (q.created_at >= v_since) = (p.created_at >= v_since);
    -- If the team accepted less than the full amount, the fee counts as paid first.
    v_fee := least(r.fee, v_paid);
    v_paid := v_paid - v_fee;
  ELSE
    v_rent := r.later_months;
    v_paid := p.amount;
  END IF;
  IF v_paid IS NULL OR v_paid + v_fee <= 0 THEN
    RETURN QUERY SELECT 'none', NULL::uuid;
    RETURN;
  END IF;

  v_rate := coalesce(p.gst_then, public.gst_rate());
  SELECT * INTO s FROM public.payment_settings;
  IF s.business_name IS NULL OR s.business_address IS NULL OR (v_rate > 0 AND s.gstin IS NULL) THEN
    RETURN QUERY SELECT 'no_details', NULL::uuid;
    RETURN;
  END IF;

  -- The usual amount splits exactly as the rider saw it. Any other amount is taken as including GST.
  v_half := CASE
    WHEN v_paid = v_rent + round(v_rent * v_rate / 100.0) THEN round(v_rent * v_rate / 100.0) / 2
    ELSE round(v_paid * v_rate / (2.0 * (100 + v_rate)), 2)
  END;
  v_fee_half := round(v_fee * v_rate / (2.0 * (100 + v_rate)), 2);

  SELECT coalesce(nullif(trim(k.decision #>> '{id_verifications,0,full_name}'), ''),
                  nullif(trim(concat_ws(' ', k.decision #>> '{id_verifications,0,first_name}', k.decision #>> '{id_verifications,0,last_name}')), ''))
    INTO v_name FROM public.kyc_verifications k WHERE k.user_id = p.user_id;

  SELECT (1 + coalesce(max(split_part(x.number, '/', 3)::int), 0))::text INTO v_next FROM public.invoices x WHERE x.number LIKE v_prefix || '%';
  INSERT INTO public.invoices AS i (number, payment_id, user_id, purpose, issued_on, taxable, gst_rate, half_gst, fee_taxable, seller, buyer)
  VALUES (
    v_prefix || lpad(v_next, greatest(4, length(v_next)), '0'),
    p.id, p.user_id, p.purpose, v_today, v_paid - 2 * v_half + v_fee - 2 * v_fee_half, v_rate, v_half + v_fee_half, v_fee - 2 * v_fee_half,
    jsonb_build_object('name', s.business_name, 'address', s.business_address, 'gstin', s.gstin, 'sac', s.sac),
    jsonb_build_object('name', coalesce(v_name, r.login_email), 'email', r.login_email, 'phone', r.phone)
  ) RETURNING i.id INTO invoice_id;
  result := 'ok';
  RETURN NEXT;
END;
$$;

-- The same as before, but only for the invoice of the same subscription.
CREATE OR REPLACE FUNCTION public.cancel_invoice()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_since timestamptz := public.paying_since(NEW.user_id);
BEGIN
  UPDATE public.invoices i SET cancelled_at = now()
  WHERE i.cancelled_at IS NULL
    AND (i.payment_id = NEW.id OR (NEW.purpose = 'first' AND NOT NEW.is_refund AND i.purpose = 'first' AND i.user_id = NEW.user_id
      AND EXISTS (SELECT 1 FROM public.payments q WHERE q.id = i.payment_id AND (q.created_at >= v_since) = (NEW.created_at >= v_since))));
  RETURN NULL;
END;
$$;
