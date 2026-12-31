-- Riders can sign in with a mobile number and a password, and may never add an email.

-- The same as before, but login_email is their mobile number, starting with +, while they have no verified email.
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
    coalesce(u.email, '+' || u.phone)::varchar(255) AS login_email,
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

-- The same as before, but a code made for one rider no longer works for someone without an email. It can also be made for a
-- mobile number, and keeps working after that rider adds an email.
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
    OR (c.only_email IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = me AND c.only_email IN (lower(u.email), '+' || u.phone))) THEN
    RETURN 'invalid';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payments WHERE user_id = me AND coupon_then = c.code AND removed_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM public.rider_payments WHERE user_id = me AND coupon_code = c.code) THEN
    RETURN 'used_by_you';
  END IF;
  IF (SELECT count(*) FROM public.coupon_riders WHERE code = c.code AND user_id <> me) >= c.max_riders THEN
    RETURN 'used_up';
  END IF;
  INSERT INTO public.rider_payments (user_id, coupon_code) VALUES (me, c.code)
  ON CONFLICT (user_id) DO UPDATE SET coupon_code = EXCLUDED.coupon_code, updated_at = now();
  RETURN 'ok';
END;
$$;

-- The same as before, with the mobile number of an account without an email.
CREATE OR REPLACE FUNCTION public.admin_same_person()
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
  SELECT me.id, other.id, coalesce(other.email, '+' || other.phone)::text, bool_or(w.kind = 'id'), round(max(w.percent))::int, bool_or(w.kind = 'device')
  FROM both_ways w
  JOIN auth.users me ON me.id::text = w.a
  JOIN auth.users other ON other.id::text = w.b
  WHERE w.a <> w.b
  GROUP BY me.id, other.id, other.email, other.phone
$$;

-- Pages also refresh when a mobile number changes.
DROP TRIGGER count_change ON auth.users;
CREATE TRIGGER count_change AFTER INSERT OR DELETE OR UPDATE OF banned_until, email, phone ON auth.users FOR EACH ROW EXECUTE FUNCTION public.count_change('id');

-- So the team hears that a number belongs to another account, and not only that the change failed.
CREATE FUNCTION public.phone_taken(p_phone text, p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM auth.users u WHERE u.phone = p_phone AND u.id <> p_user_id);
$$;
REVOKE ALL ON FUNCTION public.phone_taken(text, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.phone_taken(text, uuid) TO service_role;
