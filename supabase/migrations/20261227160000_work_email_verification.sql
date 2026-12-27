-- Corporate riders prove they work at a company by typing a code sent to their work email.
-- They carry on with every other step straight away. Payment stays off until the team's final check.

CREATE TABLE IF NOT EXISTS public.company_domains (
  domain text PRIMARY KEY CHECK (domain = lower(domain)),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'blocked')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.work_email_verifications (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  domain text NOT NULL REFERENCES public.company_domains(domain),
  verified_at timestamptz NOT NULL DEFAULT now()
);

-- The team's switch. No row means off.
CREATE TABLE IF NOT EXISTS public.rider_payments (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.work_email_codes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  code_hash text NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  used boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- No policies on purpose: only the server and the dashboard may read or write these tables.
ALTER TABLE public.company_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rider_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_email_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_email_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_domains, public.work_email_verifications, public.rider_payments, public.work_email_codes FROM anon, authenticated;
GRANT ALL ON public.company_domains, public.work_email_verifications, public.rider_payments, public.work_email_codes TO service_role;

-- Personal providers. Any other company starts as 'pending' until the team marks it 'approved' or 'blocked'.
INSERT INTO public.company_domains (domain, status)
SELECT unnest(ARRAY[
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'yahoo.in', 'ymail.com', 'rocketmail.com',
  'outlook.com', 'outlook.in', 'hotmail.com', 'live.com', 'live.in', 'msn.com', 'icloud.com', 'me.com', 'mac.com',
  'rediffmail.com', 'rediff.com', 'proton.me', 'protonmail.com', 'pm.me', 'aol.com', 'zohomail.com', 'zohomail.in',
  'gmx.com', 'mail.com', 'yandex.com', 'tutanota.com', 'fastmail.com', 'hey.com', 'duck.com',
  'mailinator.com', 'yopmail.com', 'guerrillamail.com', '10minutemail.com', 'temp-mail.org', 'tempmail.com'
]), 'blocked'
ON CONFLICT (domain) DO NOTHING;

-- One row per account, for the team. Work emails are re-verified every 6 months.
-- Anything that takes payment must read payment_enabled from here, on the server.
CREATE OR REPLACE VIEW public.riders WITH (security_invoker = true) AS
SELECT
  u.id AS user_id,
  u.email AS login_email,
  u.created_at AS signed_up_at,
  u.last_sign_in_at,
  coalesce(u.banned_until > now(), false) AS login_blocked,
  k.status AS kyc_status,
  k.reason AS kyc_reason,
  v.email AS work_email,
  CASE
    WHEN d.status = 'blocked' THEN 'blocked'
    WHEN now() >= v.verified_at + interval '6 months' THEN 'expired'
    ELSE d.status
  END AS work_email_status,
  v.verified_at + interval '6 months' AS reverify_by,
  coalesce(p.enabled, false) AS payment_switch,
  coalesce(p.enabled, false)
    AND coalesce(d.status <> 'blocked' AND now() < v.verified_at + interval '6 months', true) AS payment_enabled
FROM auth.users u
LEFT JOIN public.kyc_verifications k ON k.user_id = u.id
LEFT JOIN public.work_email_verifications v ON v.user_id = u.id
LEFT JOIN public.company_domains d ON d.domain = v.domain
LEFT JOIN public.rider_payments p ON p.user_id = u.id;
REVOKE ALL ON public.riders FROM anon, authenticated;

-- What a signed-in rider may see: their own row only.
CREATE OR REPLACE FUNCTION public.my_work_email()
RETURNS TABLE (work_email text, status text, payment_enabled boolean, reverify_by timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.work_email, r.work_email_status, r.payment_enabled, r.reverify_by
  FROM public.riders r
  WHERE r.user_id = (SELECT auth.uid()) AND r.work_email IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.my_work_email() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_work_email() TO authenticated;

-- Returns 'ok', 'blocked' or 'rate_limited'.
CREATE OR REPLACE FUNCTION public.create_work_email_code(p_user_id uuid, p_email text, p_code text)
RETURNS text LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.company_domains
             WHERE domain = split_part(p_email, '@', 2) AND status = 'blocked') THEN
    RETURN 'blocked';
  END IF;

  -- shortcut: one lock for all sends so parallel requests cannot beat the limits, split it if sends ever queue up
  PERFORM pg_advisory_xact_lock(hashtext('work_email_codes'));
  DELETE FROM public.work_email_codes WHERE created_at < now() - interval '1 day';
  IF EXISTS (SELECT 1 FROM public.work_email_codes
             WHERE user_id = p_user_id AND created_at > now() - interval '45 seconds')
    OR (SELECT count(*) FROM public.work_email_codes
        WHERE user_id = p_user_id AND created_at > now() - interval '1 hour') >= 5
    OR (SELECT count(*) FROM public.work_email_codes
        WHERE email = p_email AND created_at > now() - interval '1 hour') >= 5 THEN
    RETURN 'rate_limited';
  END IF;

  INSERT INTO public.work_email_codes (user_id, email, code_hash)
  VALUES (p_user_id, p_email, encode(sha256(convert_to(p_email || p_code, 'UTF8')), 'hex'));
  RETURN 'ok';
END;
$$;

-- Returns 'approved', 'pending', 'blocked', 'email_taken', 'wrong_code' or 'code_expired'.
CREATE OR REPLACE FUNCTION public.confirm_work_email_code(p_user_id uuid, p_code text)
RETURNS text LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  c public.work_email_codes;
  v_domain text;
  v_status text;
BEGIN
  SELECT * INTO c FROM public.work_email_codes
  WHERE user_id = p_user_id ORDER BY id DESC LIMIT 1 FOR UPDATE;

  IF c.id IS NULL OR c.used OR c.attempts >= 5 OR c.created_at < now() - interval '10 minutes' THEN
    RETURN 'code_expired';
  END IF;
  IF c.code_hash <> encode(sha256(convert_to(c.email || p_code, 'UTF8')), 'hex') THEN
    UPDATE public.work_email_codes SET attempts = attempts + 1 WHERE id = c.id;
    RETURN 'wrong_code';
  END IF;
  UPDATE public.work_email_codes SET used = true WHERE id = c.id;

  IF EXISTS (SELECT 1 FROM public.work_email_verifications WHERE email = c.email AND user_id <> p_user_id) THEN
    RETURN 'email_taken';
  END IF;

  v_domain := split_part(c.email, '@', 2);
  INSERT INTO public.company_domains (domain) VALUES (v_domain) ON CONFLICT (domain) DO NOTHING;
  SELECT status INTO v_status FROM public.company_domains WHERE domain = v_domain;
  IF v_status = 'blocked' THEN
    RETURN 'blocked';
  END IF;

  -- A new work email needs a new final check. Re-confirming the same one keeps payment on.
  UPDATE public.rider_payments SET enabled = false, updated_at = now()
  WHERE user_id = p_user_id AND NOT EXISTS (
    SELECT 1 FROM public.work_email_verifications WHERE user_id = p_user_id AND email = c.email);

  INSERT INTO public.work_email_verifications (user_id, email, domain)
  VALUES (p_user_id, c.email, v_domain)
  ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email, domain = EXCLUDED.domain, verified_at = now();
  RETURN v_status;
END;
$$;

REVOKE ALL ON FUNCTION public.create_work_email_code(uuid, text, text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_work_email_code(uuid, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_work_email_code(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_work_email_code(uuid, text) TO service_role;
