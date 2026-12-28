-- PDF invoices for rent. The numbers run without gaps in each financial year, so a cancelled one keeps its number.
ALTER TABLE public.payment_settings
  ADD COLUMN IF NOT EXISTS business_name text,
  ADD COLUMN IF NOT EXISTS business_address text,
  ADD COLUMN IF NOT EXISTS gstin text,
  ADD COLUMN IF NOT EXISTS sac text NOT NULL DEFAULT '9973';

-- The GST rate when a payment was recorded, so a later change never alters an old invoice.
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS gst_then int;
CREATE OR REPLACE FUNCTION public.remember_due()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  SELECT r.first_due, r.plan INTO NEW.due_then, NEW.plan_then FROM public.riders r WHERE r.user_id = NEW.user_id;
  NEW.gst_then := public.gst_rate();
  RETURN NEW;
END;
$$;

-- Everything printed on an invoice is kept here as it was on the day, so the same PDF can be made again at any time.
CREATE TABLE public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL UNIQUE CHECK (char_length(number) <= 16),
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  purpose text NOT NULL CHECK (purpose IN ('first', 'rent')),
  issued_on date NOT NULL,
  taxable numeric(10, 2) NOT NULL CHECK (taxable > 0),
  gst_rate int NOT NULL,
  half_gst numeric(10, 2) NOT NULL, -- CGST, and the same again for SGST
  deposit int NOT NULL,             -- received with it, but not part of the invoice
  seller jsonb NOT NULL,
  buyer jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);
CREATE UNIQUE INDEX invoices_payment ON public.invoices (payment_id) WHERE cancelled_at IS NULL;
CREATE UNIQUE INDEX invoices_first ON public.invoices (user_id) WHERE cancelled_at IS NULL AND purpose = 'first';
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoices FROM anon, authenticated, service_role;
GRANT SELECT ON public.invoices TO service_role;

-- Makes the invoice for a payment, or finds the one it already has.
-- result: ok, none (refunds and other payments have no invoice), part (first payment not complete), no_details.
CREATE FUNCTION public.issue_invoice(p_payment_id uuid)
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
  v_deposit int := 0;
  v_half numeric;
  v_name text;
  v_next text;
BEGIN
  -- One at a time, so two invoices never take the same number.
  PERFORM pg_advisory_xact_lock(hashtext('invoices'));
  SELECT * INTO p FROM public.payments WHERE id = p_payment_id AND removed_at IS NULL;
  IF p.id IS NULL OR p.is_refund OR p.purpose = 'other' THEN
    RETURN QUERY SELECT 'none', NULL::uuid;
    RETURN;
  END IF;
  -- A first payment made in parts gets one invoice for all of it.
  SELECT i.id INTO invoice_id FROM public.invoices i
  WHERE i.cancelled_at IS NULL AND (i.payment_id = p.id OR (p.purpose = 'first' AND i.purpose = 'first' AND i.user_id = p.user_id));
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
    v_deposit := r.deposit;
    SELECT sum(q.amount) - v_deposit INTO v_paid FROM public.payments q
    WHERE q.user_id = p.user_id AND q.purpose = 'first' AND NOT q.is_refund AND q.removed_at IS NULL;
  ELSE
    v_rent := r.later_months;
    v_paid := p.amount;
  END IF;
  IF v_paid IS NULL OR v_paid <= 0 THEN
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

  SELECT coalesce(nullif(trim(k.decision #>> '{id_verifications,0,full_name}'), ''),
                  nullif(trim(concat_ws(' ', k.decision #>> '{id_verifications,0,first_name}', k.decision #>> '{id_verifications,0,last_name}')), ''))
    INTO v_name FROM public.kyc_verifications k WHERE k.user_id = p.user_id;

  SELECT (1 + coalesce(max(split_part(x.number, '/', 3)::int), 0))::text INTO v_next FROM public.invoices x WHERE x.number LIKE v_prefix || '%';
  INSERT INTO public.invoices AS i (number, payment_id, user_id, purpose, issued_on, taxable, gst_rate, half_gst, deposit, seller, buyer)
  VALUES (
    v_prefix || lpad(v_next, greatest(4, length(v_next)), '0'),
    p.id, p.user_id, p.purpose, v_today, v_paid - 2 * v_half, v_rate, v_half, v_deposit,
    jsonb_build_object('name', s.business_name, 'address', s.business_address, 'gstin', s.gstin, 'sac', s.sac),
    jsonb_build_object('name', coalesce(v_name, r.login_email), 'email', r.login_email, 'phone', r.phone, 'plan', r.plan)
  ) RETURNING i.id INTO invoice_id;
  result := 'ok';
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.issue_invoice(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_invoice(uuid) TO service_role;

-- Removing a payment line cancels the invoice that counted it.
CREATE FUNCTION public.cancel_invoice()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.invoices SET cancelled_at = now()
  WHERE cancelled_at IS NULL
    AND (payment_id = NEW.id OR (NEW.purpose = 'first' AND NOT NEW.is_refund AND purpose = 'first' AND user_id = NEW.user_id));
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_invoice() FROM public, anon, authenticated;
CREATE TRIGGER cancel_invoice AFTER UPDATE OF removed_at ON public.payments
  FOR EACH ROW WHEN (OLD.removed_at IS NULL AND NEW.removed_at IS NOT NULL) EXECUTE FUNCTION public.cancel_invoice();

-- A rider's own invoices.
CREATE FUNCTION public.my_invoices()
RETURNS TABLE (id uuid, number text, issued_on date, total numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.id, i.number, i.issued_on, i.taxable + 2 * i.half_gst
  FROM public.invoices i
  WHERE i.user_id = (SELECT auth.uid()) AND i.cancelled_at IS NULL
  ORDER BY i.created_at DESC;
$$;
REVOKE ALL ON FUNCTION public.my_invoices() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_invoices() TO authenticated;
