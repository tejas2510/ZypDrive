-- With a promo code on the final bill, the first invoice showed the whole amount as the onboarding fee. Its total and GST were
-- right. The same as before, but such a bill is now split over the rent and the fee. Invoices already sent stay as they are.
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
    v_fee := CASE
      -- A discount on the final bill comes off the rent and the fee alike.
      WHEN r.bill_off > 0 AND v_paid = r.first_due THEN round(v_paid * r.fee::numeric / (r.first_month + r.first_gst + r.fee))
      -- If the team accepted less than the full amount, the fee counts as paid first.
      ELSE least(r.fee, v_paid)
    END;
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
