-- Online payment through Cashfree. Our server makes an order for exactly what the rider owes, and records the payment only
-- after Cashfree says it is paid. Paying by QR or bank transfer is only for while Cashfree is off.
CREATE TABLE public.cashfree_orders (
  order_id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount int NOT NULL CHECK (amount > 0), -- rupees
  purpose text NOT NULL CHECK (purpose IN ('first', 'rent')),
  is_test boolean NOT NULL, -- made with Cashfree's test keys, so no real money
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);
CREATE INDEX cashfree_orders_open ON public.cashfree_orders (user_id, created_at) WHERE paid_at IS NULL;
ALTER TABLE public.cashfree_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cashfree_orders FROM anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.cashfree_orders TO service_role;

-- online: card, net banking or wallet, through Cashfree. UPI through Cashfree is still upi.
ALTER TABLE public.payments DROP CONSTRAINT payments_method_check,
  ADD CONSTRAINT payments_method_check CHECK (method IN ('upi', 'bank', 'cash', 'online'));

-- What a rider can pay now: the first payment, or their rent. No row when there is nothing, when payment is on hold, or
-- while the team is checking a payment ID they sent.
CREATE FUNCTION public.rider_due(p_user_id uuid)
RETURNS TABLE (purpose text, amount int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT 'first', r.first_due - r.paid_total
  FROM public.riders r
  WHERE r.user_id = p_user_id AND r.can_pay AND NOT r.payment_claimed AND r.first_due > r.paid_total
  UNION ALL
  SELECT 'rent', t.rent_due
  FROM public.rents t JOIN public.riders r ON r.user_id = t.user_id
  WHERE t.user_id = p_user_id AND NOT r.can_pay AND NOT t.payment_claimed AND NOT t.payment_blocked AND t.rent_due > 0;
$$;
REVOKE ALL ON FUNCTION public.rider_due(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rider_due(uuid) TO service_role;

-- The same as before, with the amount from rider_due.
CREATE OR REPLACE FUNCTION public.claim_payment(p_user_id uuid, p_method text, p_reference text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_reference text := upper(regexp_replace(coalesce(p_reference, ''), '[^A-Za-z0-9]', '', 'g'));
  v_due int;
  v_purpose text;
BEGIN
  IF v_reference !~ '^[A-Z0-9]{8,40}$' OR v_reference !~ '[0-9]' OR p_method NOT IN ('upi', 'bank') OR p_method IS NULL THEN
    RETURN 'invalid';
  END IF;
  SELECT d.purpose, d.amount INTO v_purpose, v_due FROM public.rider_due(p_user_id) d;
  IF v_due IS NULL THEN
    RETURN 'not_ready';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payments WHERE upper(reference) = v_reference AND removed_at IS NULL) THEN
    RETURN 'used';
  END IF;
  INSERT INTO public.payment_claims (user_id, amount, method, reference, purpose) VALUES (p_user_id, v_due, p_method, v_reference, v_purpose);
  RETURN 'ok';
EXCEPTION WHEN unique_violation THEN
  RETURN 'used';
END;
$$;

-- Records a paid order once, however many times Cashfree tells us. Returns the new payment, or null if it was already in.
CREATE FUNCTION public.record_cashfree_payment(p_order_id text, p_method text, p_reference text, p_paid_on date)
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
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.record_cashfree_payment(text, text, text, date) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_cashfree_payment(text, text, text, date) TO service_role;
