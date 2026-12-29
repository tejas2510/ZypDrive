-- The rider's journey on their profile: the day each step was done.
ALTER TABLE public.rider_payments ADD COLUMN decided_at timestamptz, ADD COLUMN verified_at timestamptz;

CREATE FUNCTION public.remember_rider_dates()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.decision IS DISTINCT FROM OLD.decision THEN
    NEW.decided_at := CASE WHEN NEW.decision IS NOT NULL THEN now() END;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.verified_in_person IS DISTINCT FROM OLD.verified_in_person THEN
    NEW.verified_at := CASE WHEN NEW.verified_in_person THEN now() END;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER remember_rider_dates BEFORE INSERT OR UPDATE ON public.rider_payments
  FOR EACH ROW EXECUTE FUNCTION public.remember_rider_dates();

-- Nobody has been approved or rejected yet. The last change is close enough for riders checked in person before today.
ALTER TABLE public.rider_payments DISABLE TRIGGER remember_rider_dates;
UPDATE public.rider_payments SET verified_at = CASE WHEN verified_in_person THEN updated_at END, decided_at = CASE WHEN decision IS NOT NULL THEN updated_at END;
ALTER TABLE public.rider_payments ENABLE TRIGGER remember_rider_dates;

-- Delivery and return are already in my_progress. Payments from before a full refund and a new start are left out.
CREATE FUNCTION public.my_journey()
RETURNS TABLE (signed_up_on date, verified_on date, documents_on date, paid_on date, paid_amount int, refunded_on date, decided_on date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT
    (r.signed_up_at AT TIME ZONE 'Asia/Kolkata')::date,
    (CASE WHEN r.kyc_status = 'Approved' THEN coalesce(p.verified_at, k.last_event_at, k.updated_at) END AT TIME ZONE 'Asia/Kolkata')::date,
    (CASE WHEN r.documents_status IN ('pending', 'approved') THEN coalesce(p.verified_at, (SELECT max(d.uploaded_at) FROM public.rider_documents d WHERE d.user_id = r.user_id)) END AT TIME ZONE 'Asia/Kolkata')::date,
    y.paid_on, y.paid_amount, y.refunded_on,
    (p.decided_at AT TIME ZONE 'Asia/Kolkata')::date
  FROM public.riders r
  LEFT JOIN public.rider_payments p ON p.user_id = r.user_id
  LEFT JOIN public.kyc_verifications k ON k.user_id = r.user_id
  CROSS JOIN LATERAL (
    SELECT max(q.paid_on) FILTER (WHERE NOT q.is_refund AND q.purpose = 'first') AS paid_on,
           (sum(q.amount) FILTER (WHERE NOT q.is_refund AND q.purpose = 'first'))::int AS paid_amount,
           max(q.paid_on) FILTER (WHERE q.is_refund) AS refunded_on
    FROM public.payments q
    WHERE q.user_id = r.user_id AND q.removed_at IS NULL AND q.created_at >= public.paying_since(r.user_id)
  ) y
  WHERE r.user_id = (SELECT auth.uid());
$$;
REVOKE ALL ON FUNCTION public.my_journey() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_journey() TO authenticated;
