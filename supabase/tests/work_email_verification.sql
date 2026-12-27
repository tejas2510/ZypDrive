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
  UPDATE public.company_domains SET status = 'pending' WHERE domain = 'acme.invalid';

  -- payment opens by itself once the ID check passes and everything is handed in
  ASSERT NOT (SELECT can_pay FROM public.riders WHERE user_id = a), 'nothing done yet';
  INSERT INTO public.rider_details (user_id, plan, phone, emergency_name, emergency_phone)
  VALUES (a, 'corporate', '0000000', 'Test', '0000000');
  INSERT INTO public.rider_documents (user_id, type, path) VALUES (a, 'company_id', 'a');
  ASSERT NOT (SELECT can_pay FROM public.riders WHERE user_id = a), 'no ID check';
  INSERT INTO public.kyc_verifications (user_id, status) VALUES (a, 'In Review');
  ASSERT NOT (SELECT can_pay FROM public.riders WHERE user_id = a), 'ID check not passed';
  UPDATE public.kyc_verifications SET status = 'Approved' WHERE user_id = a;
  ASSERT (SELECT can_pay FROM public.riders WHERE user_id = a), 'pays before the team has checked anything';
  UPDATE public.rider_documents SET status = 'rejected' WHERE user_id = a;
  ASSERT NOT (SELECT can_pay FROM public.riders WHERE user_id = a), 'rejected document';
  UPDATE public.rider_documents SET status = 'approved' WHERE user_id = a;
  UPDATE public.rider_details SET phone = NULL WHERE user_id = a;
  ASSERT NOT (SELECT can_pay FROM public.riders WHERE user_id = a), 'no phone number';
  UPDATE public.rider_details SET phone = '0000000' WHERE user_id = a;
  INSERT INTO public.rider_payments (user_id, blocked) VALUES (a, true);
  ASSERT NOT (SELECT can_pay FROM public.riders WHERE user_id = a), 'team blocked payment';
  UPDATE public.rider_payments SET blocked = false, decision = 'rejected' WHERE user_id = a;
  ASSERT NOT (SELECT can_pay FROM public.riders WHERE user_id = a), 'team rejected the rider';
  UPDATE public.rider_payments SET decision = 'approved' WHERE user_id = a;
  ASSERT (SELECT can_pay FROM public.riders WHERE user_id = a), 'team approved the rider';

  -- coupons: one per rider, limited uses, and only while they are on
  ASSERT (SELECT (monthly_price, first_month, later_months, deposit) = (6000, 6000, 6000, 2000) FROM public.riders WHERE user_id = a), 'corporate price';
  INSERT INTO public.coupons (code, rupees_off, every_month, last_day) VALUES
    ('ONCE500', 500, false, NULL), ('ALWAYS700', 700, true, NULL),
    ('LASTDAY', 100, true, (now() AT TIME ZONE 'Asia/Kolkata')::date), ('OLD100', 100, true, (now() AT TIME ZONE 'Asia/Kolkata')::date - 1);
  INSERT INTO public.coupons (code, rupees_off, every_month, active) VALUES ('OFF100', 100, true, false);
  INSERT INTO public.coupons (code, percent_off, every_month, only_email, only_plan) VALUES
    ('FORASHA', 15, true, 'a@test.invalid', NULL), ('FORBINA', 15, true, 'b@test.invalid', NULL),
    ('GIGONLY', 10, true, NULL, 'gig'), ('CORP10', 10, true, NULL, 'corporate');
  ASSERT public.use_coupon('ONCE500') = 'invalid', 'must be signed in';
  PERFORM set_config('request.jwt.sub', a::text, true), set_config('request.jwt.claims', json_build_object('sub', a)::text, true);
  ASSERT public.use_coupon('NOPE') = 'invalid' AND public.use_coupon('') = 'invalid', 'unknown code';
  ASSERT public.use_coupon('OLD100') = 'invalid' AND public.use_coupon('OFF100') = 'invalid', 'ended or turned off';
  ASSERT public.use_coupon('lastday') = 'ok', 'still works on its last day';
  ASSERT public.use_coupon('FORBINA') = 'invalid', 'made for someone else';
  ASSERT public.use_coupon('GIGONLY') = 'wrong_plan', 'made for the other plan';
  ASSERT public.use_coupon('FORASHA') = 'ok', 'made for this rider';
  ASSERT (SELECT (first_month, later_months) = (5100, 5100) FROM public.riders WHERE user_id = a), 'percent off';
  ASSERT public.use_coupon('CORP10') = 'ok', 'made for this plan';
  UPDATE public.rider_details SET plan = 'gig' WHERE user_id = a;
  ASSERT (SELECT first_month FROM public.riders WHERE user_id = a) = 7500, 'a plan code gives nothing on the other plan';
  UPDATE public.rider_details SET plan = 'corporate' WHERE user_id = a;
  ASSERT public.use_coupon(' once-500 ') = 'ok', 'typed loosely';
  ASSERT (SELECT (first_month, later_months, deposit) = (5500, 6000, 2000) FROM public.riders WHERE user_id = a), 'first month only';
  ASSERT public.use_coupon('ONCE500') = 'ok', 'typing it twice is harmless';
  PERFORM set_config('request.jwt.sub', b::text, true), set_config('request.jwt.claims', json_build_object('sub', b)::text, true);
  ASSERT public.use_coupon('ONCE500') = 'used_up', 'one rider only';
  ASSERT (SELECT coupon_code FROM public.my_progress()) IS NULL, 'a refused code changes nothing';
  PERFORM set_config('request.jwt.sub', a::text, true), set_config('request.jwt.claims', json_build_object('sub', a)::text, true);
  ASSERT public.use_coupon('ALWAYS700') = 'ok', 'a new code replaces the old one';
  ASSERT (SELECT (first_month, later_months) = (5300, 5300) FROM public.my_progress()), 'every month';
  UPDATE public.coupons SET active = false WHERE code = 'ALWAYS700';
  ASSERT (SELECT first_month FROM public.riders WHERE user_id = a) = 5300, 'riders keep a code that is turned off later';
  PERFORM set_config('request.jwt.sub', '', true), set_config('request.jwt.claims', '', true);

  UPDATE public.company_domains SET status = 'approved' WHERE domain = 'acme.invalid';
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
  ASSERT NOT (SELECT can_pay FROM public.riders WHERE user_id = a), 'payment closes on expiry';
  UPDATE public.work_email_codes SET created_at = now() - interval '2 minutes';
  ASSERT public.create_work_email_code(a, 'asha@acme.invalid', '555555') = 'ok', 'resend';
  ASSERT public.confirm_work_email_code(a, '555555') = 'approved', 're-verified';
  ASSERT (SELECT work_email_status FROM public.riders WHERE user_id = a) = 'approved', 'valid again';
  ASSERT (SELECT decision FROM public.riders WHERE user_id = a) = 'approved', 'same email keeps the approval';
  UPDATE public.company_domains SET status = 'blocked' WHERE domain = 'acme.invalid';
  ASSERT NOT (SELECT can_pay FROM public.riders WHERE user_id = a), 'payment closes when the company is blocked';
  UPDATE public.company_domains SET status = 'approved' WHERE domain = 'acme.invalid';
  UPDATE public.work_email_codes SET created_at = now() - interval '2 minutes';
  ASSERT public.create_work_email_code(a, 'asha.new@acme.invalid', '888888') = 'ok', 'new address';
  ASSERT public.confirm_work_email_code(a, '888888') = 'approved', 'new address confirmed';
  ASSERT (SELECT decision FROM public.riders WHERE user_id = a) IS NULL, 'new work email needs a new approval';
  UPDATE public.rider_payments SET decision = 'rejected' WHERE user_id = a;
  UPDATE public.work_email_codes SET created_at = now() - interval '2 minutes';
  ASSERT public.create_work_email_code(a, 'asha.two@acme.invalid', '121212') = 'ok', 'third address';
  ASSERT public.confirm_work_email_code(a, '121212') = 'approved', 'third address confirmed';
  ASSERT (SELECT decision FROM public.riders WHERE user_id = a) = 'rejected', 'a new work email cannot undo a rejection';

  -- documents: what is needed depends on the plan and address
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'missing', 'no plan yet';
  INSERT INTO public.rider_details (user_id, plan, phone, emergency_name, emergency_phone, address_differs)
  VALUES (b, 'gig', '0000000', 'Test', '0000000', true);
  INSERT INTO public.rider_documents (user_id, type, path) VALUES (b, 'gig_profile', 'x'), (b, 'company_id', 'z');
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'missing', 'address proof still needed';
  INSERT INTO public.rider_documents (user_id, type, path) VALUES (b, 'address_proof', 'y');
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'pending', 'all in';
  UPDATE public.rider_documents SET status = 'approved' WHERE user_id = b AND type <> 'company_id';
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'approved', 'unneeded company ID is ignored';
  UPDATE public.rider_documents SET status = 'rejected' WHERE user_id = b AND type = 'address_proof';
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'rejected', 'one rejected';
  UPDATE public.rider_documents SET status = 'pending' WHERE user_id = b;
  INSERT INTO public.kyc_verifications (user_id, status) VALUES (b, 'Approved');
  ASSERT (SELECT can_pay FROM public.riders WHERE user_id = b), 'gig rider needs no work email';
  ASSERT (SELECT (first_month, deposit) = (7500, 3000) FROM public.riders WHERE user_id = b), 'gig price';
  UPDATE public.rider_details SET plan = 'corporate' WHERE user_id = b;
  UPDATE public.work_email_verifications SET verified_at = now() - interval '7 months' WHERE user_id = b;
  ASSERT NOT (SELECT can_pay FROM public.riders WHERE user_id = b), 'corporate rider needs a valid work email';

  -- payments: b is a gig rider again, so 7,500 + 3,000 is due
  UPDATE public.rider_details SET plan = 'gig' WHERE user_id = b;
  ASSERT (SELECT can_pay AND NOT first_paid AND paid_total = 0 FROM public.riders WHERE user_id = b), 'nothing paid yet';
  INSERT INTO public.payments (user_id, amount, purpose, method, reference, paid_on, recorded_by) VALUES (b, 10000, 'first', 'upi', 'ref1', current_date, 't');
  ASSERT (SELECT can_pay AND NOT first_paid AND paid_total = 10000 FROM public.riders WHERE user_id = b), 'part payment';
  INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 500, 'first', 'cash', current_date, 't');
  ASSERT (SELECT NOT can_pay AND first_paid AND paid_total = 10500 FROM public.riders WHERE user_id = b), 'paid in two parts';
  UPDATE public.payments SET removed_at = now() WHERE user_id = b AND method = 'cash';
  ASSERT (SELECT can_pay AND NOT first_paid FROM public.riders WHERE user_id = b), 'a removed line does not count';
  INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, settles, recorded_by) VALUES (b, 1, 'first', 'cash', current_date, true, 't');
  ASSERT (SELECT first_paid FROM public.riders WHERE user_id = b), 'team accepted less';
  INSERT INTO public.payments (user_id, amount, is_refund, purpose, method, paid_on, recorded_by) VALUES (b, 10001, true, 'first', 'bank', current_date, 't');
  ASSERT (SELECT NOT first_paid AND paid_total = 0 FROM public.riders WHERE user_id = b), 'refunded in full';
  BEGIN
    INSERT INTO public.payments (user_id, amount, purpose, method, reference, paid_on, recorded_by) VALUES (a, 5, 'rent', 'upi', 'REF1', current_date, 't');
    RAISE EXCEPTION 'the same transfer was counted twice';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  ASSERT (SELECT paid_total FROM public.riders WHERE user_id = a) = 0, 'one rider''s money never shows on another';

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
    AND NOT has_function_privilege('anon', 'public.my_progress()', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.use_coupon(text)', 'EXECUTE')
    AND NOT has_table_privilege('authenticated', 'public.coupons', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.rider_files', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.payments', 'SELECT')
    AND NOT has_table_privilege('service_role', 'public.payments', 'DELETE')
    AND NOT has_column_privilege('service_role', 'public.payments', 'amount', 'UPDATE')
    AND NOT has_function_privilege('anon', 'public.my_payments()', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.my_progress()', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.my_work_email()', 'EXECUTE'), 'grants';
END $$;
ROLLBACK;
