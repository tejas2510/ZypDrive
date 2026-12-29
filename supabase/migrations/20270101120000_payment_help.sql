-- Riders who opened the payment page for their first payment but did not finish. Rent has its own reminders.
ALTER TABLE public.cashfree_orders ADD COLUMN help_sent_at timestamptz;

-- Who to offer help now, marked as done in the same step, so nobody is emailed twice for one try. Half an hour gives them time
-- to try again by themselves. One offer a week for each rider. p_waiting are orders a bank is still working on.
CREATE FUNCTION public.take_payment_help(p_waiting text[])
RETURNS TABLE (order_id text, login_email text, phone text, amount int, tried_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  WITH newest AS (
    SELECT DISTINCT ON (o.user_id) o.order_id, r.login_email::text, r.phone, r.first_due - r.paid_total AS amount, o.created_at AS tried_at
    FROM public.cashfree_orders o JOIN public.riders r ON r.user_id = o.user_id
    WHERE o.paid_at IS NULL AND NOT o.is_test AND o.purpose = 'first'
      AND o.created_at > now() - interval '3 days'
      AND r.can_pay AND NOT r.payment_claimed AND NOT r.login_blocked
      AND NOT EXISTS (
        SELECT 1 FROM public.cashfree_orders x
        WHERE x.user_id = o.user_id
          AND (x.order_id = ANY (p_waiting) OR x.help_sent_at > now() - interval '7 days' OR (x.paid_at IS NULL AND x.created_at > now() - interval '30 minutes')))
    ORDER BY o.user_id, o.created_at DESC
  ), taken AS (
    UPDATE public.cashfree_orders o SET help_sent_at = now() FROM newest n WHERE o.order_id = n.order_id RETURNING o.order_id
  )
  SELECT n.* FROM newest n JOIN taken t ON t.order_id = n.order_id;
$$;
REVOKE ALL ON FUNCTION public.take_payment_help(text[]) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.take_payment_help(text[]) TO service_role;
