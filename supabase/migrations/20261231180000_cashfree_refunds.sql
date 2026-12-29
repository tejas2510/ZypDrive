-- Refunds made in the Cashfree dashboard, recorded by themselves once Cashfree says the money was sent.
CREATE TABLE public.cashfree_refunds (
  cf_refund_id text PRIMARY KEY,
  payment_id uuid NOT NULL REFERENCES public.payments(id), -- the line it made
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cashfree_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cashfree_refunds FROM anon, authenticated, service_role;

-- Records a refund once, however many times we hear of it. Returns the new line, or null if there is nothing to add.
CREATE FUNCTION public.record_cashfree_refund(p_order_id text, p_payment_reference text, p_refund_id text, p_amount int, p_reference text, p_refunded_on date)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_paid public.payments;
  v_id uuid;
BEGIN
  -- One at a time, so two messages about the same refund cannot both add it.
  PERFORM pg_advisory_xact_lock(hashtext(p_refund_id));
  IF EXISTS (SELECT 1 FROM public.cashfree_refunds WHERE cf_refund_id = p_refund_id) THEN
    RETURN NULL;
  END IF;
  -- Cashfree sends a second payment of the same order back by itself. We never counted that one, so its refund is not ours.
  SELECT p.* INTO v_paid
  FROM public.payments p JOIN public.cashfree_orders o ON o.user_id = p.user_id
  WHERE o.order_id = p_order_id AND p.reference = p_payment_reference AND NOT p.is_refund AND p.removed_at IS NULL;
  IF v_paid.id IS NULL THEN
    RETURN NULL;
  END IF;
  -- The team may have typed in the same refund by hand already.
  INSERT INTO public.payments (user_id, amount, is_refund, purpose, method, reference, paid_on, recorded_by)
  VALUES (v_paid.user_id, p_amount, true, v_paid.purpose, v_paid.method, p_reference, p_refunded_on, v_paid.recorded_by)
  ON CONFLICT DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    INSERT INTO public.cashfree_refunds (cf_refund_id, payment_id) VALUES (p_refund_id, v_id);
  END IF;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.record_cashfree_refund(text, text, text, int, text, date) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_cashfree_refund(text, text, text, int, text, date) TO service_role;
