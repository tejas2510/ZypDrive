-- The contact form now goes through the contact function, which checks for bots. The website's own key can no longer
-- write messages straight into the table.
REVOKE INSERT ON public.contact_messages FROM anon, authenticated;

-- Saves a message and returns true, unless this sender wrote 3 in the last hour or everyone together wrote 40.
CREATE OR REPLACE FUNCTION public.add_contact_message(p_name text, p_email text, p_phone text, p_message text)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('contact_messages'));
  IF (SELECT count(*) FROM public.contact_messages WHERE created_at > now() - interval '1 hour') >= 40
    OR (SELECT count(*) FROM public.contact_messages
        WHERE created_at > now() - interval '1 hour'
          AND ((p_email <> '' AND lower(email) = p_email) OR phone = p_phone)) >= 3 THEN
    RETURN false;
  END IF;
  INSERT INTO public.contact_messages (name, email, phone, message) VALUES (p_name, p_email, p_phone, p_message);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.add_contact_message(text, text, text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_contact_message(text, text, text, text) TO service_role;

-- Whether a rider may delete their own account. Not once money or a scooter is involved: those records must stay.
CREATE OR REPLACE FUNCTION public.can_delete_account(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.admins WHERE user_id = p_user_id)
    AND NOT EXISTS (SELECT 1 FROM public.payments WHERE user_id = p_user_id)
    AND NOT EXISTS (SELECT 1 FROM public.payment_claims WHERE user_id = p_user_id AND status <> 'rejected')
    AND NOT EXISTS (SELECT 1 FROM public.rider_payments WHERE user_id = p_user_id AND decision = 'approved');
$$;
REVOKE ALL ON FUNCTION public.can_delete_account(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_delete_account(uuid) TO service_role;
