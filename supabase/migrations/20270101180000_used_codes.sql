-- A promo code counts as used once a rider has paid with it, also after a refund. Before, it counted only while the rider still
-- had it, and they kept it when they subscribed again.
ALTER TABLE public.payments ADD COLUMN coupon_then text; -- the code the rider had when they paid

CREATE OR REPLACE FUNCTION public.remember_due()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  SELECT r.first_due, r.plan, r.later_months + r.later_gst, CASE WHEN NOT NEW.is_refund THEN r.coupon_code END
    INTO NEW.due_then, NEW.plan_then, NEW.rent_then, NEW.coupon_then
  FROM public.riders r WHERE r.user_id = NEW.user_id;
  NEW.gst_then := public.gst_rate();
  RETURN NEW;
END;
$$;

-- Everyone who paid so far still has the code they paid with.
UPDATE public.payments y SET coupon_then = p.coupon_code FROM public.rider_payments p WHERE p.user_id = y.user_id AND NOT y.is_refund;
UPDATE public.rider_payments SET coupon_code = NULL WHERE reopened_at IS NOT NULL;

-- Who has each code now, or paid with it.
CREATE VIEW public.coupon_riders WITH (security_invoker = true) AS
  SELECT p.coupon_code AS code, p.user_id FROM public.rider_payments p WHERE p.coupon_code IS NOT NULL
  UNION
  SELECT y.coupon_then, y.user_id FROM public.payments y WHERE y.coupon_then IS NOT NULL AND y.removed_at IS NULL;
REVOKE ALL ON public.coupon_riders FROM anon, authenticated;
GRANT SELECT ON public.coupon_riders TO service_role;

-- The same as before, but a code someone paid with stays used, for them too.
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

-- The rider takes their code off again. Not once they have paid with it.
CREATE FUNCTION public.remove_my_coupon()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.rider_payments p SET coupon_code = NULL, updated_at = now()
  WHERE p.user_id = (SELECT auth.uid()) AND p.coupon_code IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.riders r WHERE r.user_id = p.user_id AND NOT r.first_paid AND r.paid_total <= 0 AND NOT r.payment_claimed);
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.remove_my_coupon() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.remove_my_coupon() TO authenticated;

-- The same as before, and the old code does not come along.
CREATE OR REPLACE FUNCTION public.reopen_payment(p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.riders r WHERE r.user_id = p_user_id AND r.first_paid AND r.paid_total <= 0 AND r.started_on IS NULL) THEN
    RETURN false;
  END IF;
  UPDATE public.rider_payments SET reopened_at = now(), decision = NULL, decision_reason = NULL, coupon_code = NULL, updated_at = now() WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    INSERT INTO public.rider_payments (user_id, reopened_at) VALUES (p_user_id, now());
  END IF;
  RETURN true;
END;
$$;

-- Only a code nobody has or had. A used one can be turned off, because payments and invoices point to it.
CREATE FUNCTION public.delete_coupon(p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- The same lock as use_coupon, so nobody can take it at this moment.
  PERFORM 1 FROM public.coupons WHERE code = p_code FOR UPDATE;
  DELETE FROM public.coupons c WHERE c.code = p_code AND NOT EXISTS (SELECT 1 FROM public.coupon_riders x WHERE x.code = p_code);
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.delete_coupon(text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_coupon(text) TO service_role;
