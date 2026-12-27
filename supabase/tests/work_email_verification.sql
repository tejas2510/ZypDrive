-- Self-check for the work-email, payment, document and admin rules. Leaves nothing behind. Run it in the SQL editor: no error means it passed.
BEGIN;
DO $$
DECLARE
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users (id, email) VALUES (a, 'a@test.invalid'), (b, 'b@test.invalid');

  ASSERT public.create_work_email_code(a, 'me@gmail.com', '111111') = 'blocked', 'personal email';
  ASSERT public.confirm_work_email_code(a, '111111') = 'code_expired', 'no code sent yet';

  -- first rider from a company waits for the team, then approval covers colleagues
  ASSERT public.create_work_email_code(a, 'asha@acme.invalid', '111111') = 'ok', 'send';
  ASSERT public.create_work_email_code(a, 'asha@acme.invalid', '222222') = 'rate_limited', 'cooldown';
  ASSERT public.confirm_work_email_code(a, '999999') = 'wrong_code', 'wrong code';
  ASSERT public.confirm_work_email_code(b, '111111') = 'code_expired', 'code belongs to another user';
  ASSERT public.confirm_work_email_code(a, '111111') = 'pending', 'new company';
  ASSERT public.confirm_work_email_code(a, '111111') = 'code_expired', 'code works once';
  ASSERT (SELECT work_email_status FROM public.riders WHERE user_id = a) = 'pending', 'waits for team';
  UPDATE public.company_domains SET status = 'approved' WHERE domain = 'acme.invalid';
  ASSERT NOT (SELECT payment_enabled FROM public.riders WHERE user_id = a), 'payment is off until the final check';
  INSERT INTO public.rider_payments (user_id, enabled) VALUES (a, true);
  ASSERT (SELECT payment_enabled FROM public.riders WHERE user_id = a), 'team opened payment';
  ASSERT (SELECT work_email_status FROM public.riders WHERE user_id = a) = 'approved', 'approved';

  -- one work email cannot unlock two accounts
  ASSERT public.create_work_email_code(b, 'asha@acme.invalid', '333333') = 'ok', 'send to b';
  ASSERT public.confirm_work_email_code(b, '333333') = 'email_taken', 'email taken';
  UPDATE public.work_email_codes SET created_at = now() - interval '2 minutes';
  ASSERT public.create_work_email_code(b, 'bina@acme.invalid', '444444') = 'ok', 'colleague';
  ASSERT public.confirm_work_email_code(b, '444444') = 'approved', 'colleague passes at once';

  -- re-verify after 6 months
  UPDATE public.work_email_verifications SET verified_at = now() - interval '6 months' + interval '1 day' WHERE user_id = a;
  ASSERT (SELECT work_email_status FROM public.riders WHERE user_id = a) = 'approved', 'still valid';
  UPDATE public.work_email_verifications SET verified_at = now() - interval '6 months' WHERE user_id = a;
  ASSERT (SELECT work_email_status FROM public.riders WHERE user_id = a) = 'expired', 'expired';
  ASSERT NOT (SELECT payment_enabled FROM public.riders WHERE user_id = a), 'payment closes on expiry';
  UPDATE public.work_email_codes SET created_at = now() - interval '2 minutes';
  ASSERT public.create_work_email_code(a, 'asha@acme.invalid', '555555') = 'ok', 'resend';
  ASSERT public.confirm_work_email_code(a, '555555') = 'approved', 're-verified';
  ASSERT (SELECT work_email_status FROM public.riders WHERE user_id = a) = 'approved', 'valid again';
  ASSERT (SELECT payment_enabled FROM public.riders WHERE user_id = a), 'same email keeps payment on';
  UPDATE public.company_domains SET status = 'blocked' WHERE domain = 'acme.invalid';
  ASSERT NOT (SELECT payment_enabled FROM public.riders WHERE user_id = a), 'payment closes when the company is blocked';
  UPDATE public.company_domains SET status = 'approved' WHERE domain = 'acme.invalid';
  UPDATE public.work_email_codes SET created_at = now() - interval '2 minutes';
  ASSERT public.create_work_email_code(a, 'asha.new@acme.invalid', '888888') = 'ok', 'new address';
  ASSERT public.confirm_work_email_code(a, '888888') = 'approved', 'new address confirmed';
  ASSERT NOT (SELECT payment_enabled FROM public.riders WHERE user_id = a), 'new work email needs a new final check';

  -- documents: what is needed depends on the plan and address
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'missing', 'no plan yet';
  INSERT INTO public.rider_details (user_id, plan, emergency_name, emergency_phone, address_differs)
  VALUES (b, 'gig', 'Test', '0000000', true);
  INSERT INTO public.rider_documents (user_id, type, path) VALUES (b, 'gig_profile', 'x'), (b, 'company_id', 'z');
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'missing', 'address proof still needed';
  INSERT INTO public.rider_documents (user_id, type, path) VALUES (b, 'address_proof', 'y');
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'pending', 'all in';
  UPDATE public.rider_documents SET status = 'approved' WHERE user_id = b AND type <> 'company_id';
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'approved', 'unneeded company ID is ignored';
  UPDATE public.rider_documents SET status = 'rejected' WHERE user_id = b AND type = 'address_proof';
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'rejected', 'one rejected';

  -- limits: 5 guesses per code, 10 minutes per code, 5 codes an hour
  UPDATE public.work_email_codes SET created_at = now() - interval '2 hours';
  ASSERT public.create_work_email_code(a, 'asha@acme.invalid', '666666') = 'ok', 'send';
  FOR i IN 1..5 LOOP
    ASSERT public.confirm_work_email_code(a, '000000') = 'wrong_code', 'guess';
  END LOOP;
  ASSERT public.confirm_work_email_code(a, '666666') = 'code_expired', 'locked after 5 guesses';
  UPDATE public.work_email_codes SET attempts = 0, created_at = now() - interval '11 minutes';
  ASSERT public.confirm_work_email_code(a, '666666') = 'code_expired', 'too old';
  DELETE FROM public.work_email_codes;
  FOR i IN 1..5 LOOP
    ASSERT public.create_work_email_code(a, 'x' || i || '@acme.invalid', '777777') = 'ok', 'send';
    UPDATE public.work_email_codes SET created_at = created_at - interval '1 minute';
  END LOOP;
  ASSERT public.create_work_email_code(a, 'x6@acme.invalid', '777777') = 'rate_limited', 'hourly limit';

  -- clients have no direct access
  ASSERT NOT has_table_privilege('authenticated', 'public.work_email_codes', 'SELECT')
    AND NOT has_table_privilege('anon', 'public.riders', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.riders', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.company_domains', 'UPDATE')
    AND NOT has_table_privilege('authenticated', 'public.rider_payments', 'UPDATE')
    AND NOT has_table_privilege('authenticated', 'public.rider_documents', 'UPDATE')
    AND NOT has_table_privilege('authenticated', 'public.rider_details', 'UPDATE')
    AND NOT has_column_privilege('authenticated', 'public.rider_documents', 'path', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.admins', 'INSERT')
    AND NOT has_table_privilege('service_role', 'public.admins', 'INSERT')
    AND NOT has_table_privilege('service_role', 'public.admin_log', 'UPDATE')
    AND NOT has_table_privilege('service_role', 'public.admin_log', 'DELETE')
    AND NOT has_function_privilege('authenticated', 'public.admin_riders()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.confirm_work_email_code(uuid, text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.create_work_email_code(uuid, text, text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.my_work_email()', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.my_work_email()', 'EXECUTE'), 'grants';
END $$;
ROLLBACK;
