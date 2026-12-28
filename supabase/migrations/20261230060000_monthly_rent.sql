-- Monthly rent. The team marks the scooter as delivered, and rent is due on that day of every month until it is returned.
-- The first payment covers the first month.
ALTER TABLE public.rider_payments ADD COLUMN IF NOT EXISTS ended_on date;
COMMENT ON COLUMN public.rider_payments.started_on IS 'The day the scooter was delivered';
ALTER TABLE public.payment_claims ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'first' CHECK (purpose IN ('first', 'rent'));

-- What a month cost when a payment was recorded, so a later price or GST change never makes a paid month look unpaid.
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS rent_then int;
CREATE OR REPLACE FUNCTION public.remember_due()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  SELECT r.first_due, r.plan, r.later_months + r.later_gst INTO NEW.due_then, NEW.plan_then, NEW.rent_then
  FROM public.riders r WHERE r.user_id = NEW.user_id;
  NEW.gst_then := public.gst_rate();
  RETURN NEW;
END;
$$;

-- One reminder for each step of each month's rent.
CREATE TABLE public.rent_reminders (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  due_on date NOT NULL,
  step int NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, due_on, step)
);
ALTER TABLE public.rent_reminders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rent_reminders FROM anon, authenticated;
GRANT ALL ON public.rent_reminders TO service_role;

-- Riders who have a scooter, or still owe rent after returning it. rent_due is everything unpaid so far, or the coming month.
CREATE VIEW public.rents WITH (security_invoker = true) AS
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
  SELECT
    r.later_months + r.later_gst AS monthly,
    -- Months of rent paid. A part payment counts as part of a month.
    greatest(coalesce((
      SELECT round(sum((CASE WHEN y.is_refund THEN -y.amount ELSE y.amount END)::numeric / y.rent_then), 4)
      FROM public.payments y
      WHERE y.user_id = r.user_id AND y.purpose = 'rent' AND y.removed_at IS NULL AND y.rent_then > 0
    ), 0), 0) AS paid
) m
CROSS JOIN LATERAL (
  SELECT
    -- Counted from the delivery date each time, so the 31st becomes the 28th in February and the 31st again in March.
    (p.started_on + make_interval(months => 1 + floor(m.paid)::int))::date AS next_due,
    (SELECT count(*) FROM generate_series(1, 600) k
     WHERE (p.started_on + make_interval(months => k))::date <= t.today
       AND (p.ended_on IS NULL OR (p.started_on + make_interval(months => k))::date < p.ended_on)) AS months_due
) n
CROSS JOIN LATERAL (
  SELECT greatest(n.months_due, CASE WHEN p.ended_on IS NULL THEN floor(m.paid) + 1 ELSE 0 END) - m.paid AS months
) o
WHERE p.decision = 'approved' AND p.started_on IS NOT NULL;
REVOKE ALL ON public.rents FROM anon, authenticated;

CREATE FUNCTION public.admin_rents()
RETURNS SETOF public.rents LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT * FROM public.rents ORDER BY days_late DESC NULLS LAST, login_email;
$$;
REVOKE ALL ON FUNCTION public.admin_rents() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_rents() TO service_role;

-- When to remind, set by the team in /admin. Days after the due date, so -3 is 3 days before.
-- After the last one it repeats every rent_repeat days, or stops if that is 0.
ALTER TABLE public.payment_settings
  ADD COLUMN IF NOT EXISTS rent_reminders_on boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS rent_steps int[] NOT NULL DEFAULT '{-3,0,2,5,9,14}' CHECK (cardinality(rent_steps) BETWEEN 1 AND 20),
  ADD COLUMN IF NOT EXISTS rent_repeat int NOT NULL DEFAULT 7 CHECK (rent_repeat BETWEEN 0 AND 60);

-- The latest reminder that should have gone out by now, or null when it is too early.
CREATE FUNCTION public.rent_step(p_days_late int, p_steps int[], p_repeat int)
RETURNS int LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN p_repeat > 0 AND p_days_late > m.last THEN m.last + p_repeat * ((p_days_late - m.last) / p_repeat)
    ELSE m.latest
  END
  FROM (SELECT max(s) AS last, max(s) FILTER (WHERE s <= p_days_late) AS latest FROM unnest(p_steps) s) m;
$$;

-- Riders to email now. Nobody is reminded while we are still checking a payment they sent, or while payment is on hold.
-- shortcut: 40 a run, because the free email plan allows 100 a day. Raise it with a bigger plan.
CREATE FUNCTION public.rent_reminders_due()
RETURNS TABLE (user_id uuid, login_email text, rent_due int, next_due date, days_late int, step int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.user_id, r.login_email::text, r.rent_due, r.next_due, r.days_late, n.step
  FROM public.rents r
  LEFT JOIN public.payment_settings s ON true
  CROSS JOIN LATERAL (
    SELECT public.rent_step(r.days_late, coalesce(s.rent_steps, '{-3,0,2,5,9,14}'), coalesce(s.rent_repeat, 7)) AS step
  ) n
  WHERE coalesce(s.rent_reminders_on, true)
    AND r.rent_due > 0 AND NOT r.payment_claimed AND NOT r.payment_blocked
    AND n.step IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.rent_reminders e
      WHERE e.user_id = r.user_id AND e.due_on = r.next_due AND e.step >= n.step)
  ORDER BY r.days_late DESC
  LIMIT 40;
$$;
REVOKE ALL ON FUNCTION public.rent_reminders_due() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rent_reminders_due() TO service_role;

-- Records a reminder the team sent by hand. It takes the place of the current automatic one, so the rider is not emailed
-- twice for the same step, and the later ones still go out. Before the first step it is kept as -1000.
CREATE FUNCTION public.note_rent_reminder(p_user_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.rent_reminders AS e (user_id, due_on, step)
  SELECT r.user_id, r.next_due,
         coalesce(public.rent_step(r.days_late, coalesce(s.rent_steps, '{-3,0,2,5,9,14}'), coalesce(s.rent_repeat, 7)), -1000)
  FROM public.rents r LEFT JOIN public.payment_settings s ON true
  WHERE r.user_id = p_user_id AND r.next_due IS NOT NULL
  ON CONFLICT (user_id, due_on, step) DO UPDATE SET sent_at = now();
$$;
REVOKE ALL ON FUNCTION public.note_rent_reminder(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.note_rent_reminder(uuid) TO service_role;

-- The same as before, and now also for monthly rent.
CREATE OR REPLACE FUNCTION public.claim_payment(p_user_id uuid, p_method text, p_reference text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_reference text := upper(regexp_replace(coalesce(p_reference, ''), '[^A-Za-z0-9]', '', 'g'));
  v_due int;
  v_purpose text := 'first';
BEGIN
  IF v_reference !~ '^[A-Z0-9]{8,40}$' OR v_reference !~ '[0-9]' OR p_method NOT IN ('upi', 'bank') OR p_method IS NULL THEN
    RETURN 'invalid';
  END IF;
  SELECT r.first_due - r.paid_total INTO v_due
  FROM public.riders r WHERE r.user_id = p_user_id AND r.can_pay AND NOT r.payment_claimed;
  IF v_due IS NULL THEN
    v_purpose := 'rent';
    SELECT r.rent_due INTO v_due
    FROM public.rents r WHERE r.user_id = p_user_id AND NOT r.payment_claimed AND NOT r.payment_blocked;
  END IF;
  IF v_due IS NULL OR v_due <= 0 THEN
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
  VALUES (c.user_id, p_amount, c.purpose, c.method, c.reference, (c.created_at AT TIME ZONE 'Asia/Kolkata')::date, p_admin);
  RETURN 'ok';
EXCEPTION WHEN unique_violation THEN
  RETURN 'used';
END;
$$;

-- The same as before, with the rider's rent added.
DROP FUNCTION public.my_progress();
CREATE FUNCTION public.my_progress()
RETURNS TABLE (kyc_status text, plan text, documents_status text, work_email_status text,
               can_pay boolean, payment_blocked boolean, decision text, decision_reason text,
               monthly_price int, first_month int, later_months int, deposit int, coupon_code text,
               first_paid boolean, paid_total int, payment_claimed boolean, started_on date, claim_problem text,
               first_gst int, later_gst int, first_due int, gst_rate int,
               ended_on date, next_due date, days_late int, rent_due int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.kyc_status, r.plan, r.documents_status, r.work_email_status,
         r.can_pay, r.payment_blocked, r.decision, r.decision_reason,
         r.monthly_price, r.first_month, r.later_months, r.deposit, r.coupon_code,
         r.first_paid, r.paid_total, r.payment_claimed, r.started_on,
         -- Why the last payment ID was turned down, until the rider sends another one.
         (SELECT CASE WHEN q.status = 'rejected' THEN q.reason END
          FROM public.payment_claims q WHERE q.user_id = r.user_id ORDER BY q.created_at DESC LIMIT 1),
         r.first_gst, r.later_gst, r.first_due, public.gst_rate(),
         t.ended_on, t.next_due, t.days_late, t.rent_due
  FROM public.riders r
  LEFT JOIN public.rents t ON t.user_id = r.user_id
  WHERE r.user_id = (SELECT auth.uid());
$$;
REVOKE ALL ON FUNCTION public.my_progress() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_progress() TO authenticated;

-- Shown only to a rider who can pay now, for the first time or for the month.
CREATE OR REPLACE FUNCTION public.payment_details()
RETURNS TABLE (payee_name text, upi_id text, bank_name text, account_name text, account_number text, ifsc text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.payee_name, s.upi_id, s.bank_name, s.account_name, s.account_number, s.ifsc
  FROM public.payment_settings s
  WHERE (s.upi_id IS NOT NULL OR s.account_number IS NOT NULL)
    AND (EXISTS (SELECT 1 FROM public.riders r WHERE r.user_id = (SELECT auth.uid()) AND r.can_pay)
      OR EXISTS (SELECT 1 FROM public.rents t WHERE t.user_id = (SELECT auth.uid()) AND t.rent_due > 0 AND NOT t.payment_blocked));
$$;
