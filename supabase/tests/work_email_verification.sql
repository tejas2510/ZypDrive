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
  DELETE FROM public.payment_settings;
  INSERT INTO public.payment_settings (gst_on) VALUES (false);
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

  -- pay by QR: b is a gig rider who owes 10,500 and has been refunded in full
  ASSERT (SELECT count(*) FROM public.payment_details()) = 0, 'signed out';
  PERFORM set_config('request.jwt.sub', b::text, true), set_config('request.jwt.claims', json_build_object('sub', b)::text, true);
  ASSERT (SELECT count(*) FROM public.payment_details()) = 0, 'nothing to show until the team fills it in';
  UPDATE public.payment_settings SET upi_id = 'test@bank';
  ASSERT (SELECT upi_id FROM public.payment_details()) = 'test@bank', 'shown to a rider who can pay';
  ASSERT public.claim_payment(b, 'upi', '1234') = 'invalid' AND public.claim_payment(b, 'upi', 'abcdefghij') = 'invalid'
    AND public.claim_payment(b, 'cash', '612345678901') = 'invalid', 'not a payment ID';
  INSERT INTO public.payments (user_id, amount, purpose, method, reference, paid_on, recorded_by) VALUES (a, 5, 'other', 'upi', '999999999999', current_date, 't');
  ASSERT public.claim_payment(b, 'upi', '999999999999') = 'used', 'already recorded for another rider';
  ASSERT public.claim_payment(a, 'upi', '612345678901') = 'not_ready', 'cannot pay yet';
  ASSERT public.claim_payment(b, 'upi', '6123 4567 8901') = 'ok', 'sent';
  ASSERT (SELECT payment_claimed AND NOT first_paid AND paid_total = 0 FROM public.riders WHERE user_id = b), 'a claim is not money';
  ASSERT public.claim_payment(b, 'upi', '612345678902') = 'not_ready', 'one at a time';
  UPDATE public.payment_claims SET status = 'rejected', reason = 'Not in our bank' WHERE user_id = b;
  ASSERT (SELECT claim_problem = 'Not in our bank' AND NOT payment_claimed FROM public.my_progress()), 'told why';
  UPDATE public.payment_claims SET created_at = now() - interval '1 minute';
  ASSERT public.claim_payment(b, 'bank', '612345678901') = 'ok', 'can send the same ID again after a refusal';
  ASSERT (SELECT claim_problem IS NULL AND payment_claimed FROM public.my_progress()), 'problem cleared';
  ASSERT public.confirm_claim((SELECT id FROM public.payment_claims WHERE status = 'pending'), a, 10500, 't') = 'gone', 'wrong rider';
  ASSERT public.confirm_claim((SELECT id FROM public.payment_claims WHERE status = 'pending'), b, 10500, 't') = 'ok', 'confirmed';
  ASSERT (SELECT first_paid AND NOT payment_claimed AND paid_total = 10500 FROM public.riders WHERE user_id = b), 'counts as paid';
  ASSERT (SELECT count(*) FROM public.payment_details()) = 0, 'hidden once paid';
  ASSERT public.confirm_claim((SELECT id FROM public.payment_claims WHERE status = 'confirmed'), b, 10500, 't') = 'gone', 'cannot confirm twice';
  PERFORM set_config('request.jwt.sub', '', true), set_config('request.jwt.claims', '', true);

  -- GST: b paid 10,500 while it was off, and stays paid when it goes on
  UPDATE public.payment_settings SET gst_on = true;
  ASSERT (SELECT first_paid AND first_due = 10500 FROM public.riders WHERE user_id = b), 'turning GST on does not undo a payment';
  UPDATE public.rider_details SET plan = 'corporate' WHERE user_id = b;
  ASSERT (SELECT first_due = 6000 + 300 + 2000 AND first_paid FROM public.riders WHERE user_id = b), 'the other plan is worked out afresh';
  UPDATE public.rider_details SET plan = 'gig' WHERE user_id = b;
  UPDATE public.payments SET removed_at = now() WHERE user_id = b;
  ASSERT (SELECT (first_gst, later_gst, first_due, first_paid) = (375, 375, 10875, false) FROM public.riders WHERE user_id = b), 'GST on rent, not on the deposit';
  INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 10874, 'first', 'cash', current_date, 't');
  ASSERT (SELECT NOT first_paid FROM public.riders WHERE user_id = b), 'one rupee short';
  INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 1, 'first', 'cash', current_date, 't');
  ASSERT (SELECT first_paid FROM public.riders WHERE user_id = b), 'paid with GST';
  UPDATE public.payment_settings SET gst_on = false;
  ASSERT (SELECT first_paid AND first_gst = 0 FROM public.riders WHERE user_id = b), 'still paid when it goes off';
  INSERT INTO public.coupons (code, rupees_off, every_month) VALUES ('GST500', 500, false);
  INSERT INTO public.rider_payments (user_id, coupon_code) VALUES (b, 'GST500') ON CONFLICT (user_id) DO UPDATE SET coupon_code = 'GST500';
  UPDATE public.payment_settings SET gst_on = true;
  ASSERT (SELECT (first_gst, later_gst) = (350, 375) FROM public.riders WHERE user_id = b), 'GST after the discount';
  DELETE FROM public.payment_settings;
  ASSERT public.gst_rate() = 5, 'on by default';

  -- invoices: b has paid 10,875 in two parts, with a 500 code added afterwards
  UPDATE public.payment_settings SET gst_on = true;
  INSERT INTO public.payment_settings (only_row) VALUES (true) ON CONFLICT DO NOTHING;
  UPDATE public.rider_payments SET coupon_code = NULL WHERE user_id = b;
  DECLARE p1 uuid; p2 uuid; p3 uuid; p4 uuid; inv public.invoices;
  BEGIN
    DELETE FROM public.invoices; -- rolled back with everything else
    SELECT id INTO p1 FROM public.payments WHERE user_id = b AND amount = 1 AND removed_at IS NULL;
    ASSERT (SELECT result = 'no_details' AND invoice_id IS NULL FROM public.issue_invoice(p1)), 'nothing without business details';
    UPDATE public.payment_settings SET business_name = 'T', business_address = 'Udupi';
    ASSERT (SELECT result = 'no_details' FROM public.issue_invoice(p1)), 'GST needs a GST number';
    UPDATE public.payment_settings SET gstin = '29ABCDE1234F1Z5';
    ASSERT (SELECT result = 'ok' FROM public.issue_invoice(p1)), 'issued';
    SELECT * INTO inv FROM public.invoices WHERE user_id = b;
    ASSERT (inv.taxable, inv.half_gst, inv.deposit, inv.gst_rate) = (7500, 187.5, 3000, 5), 'one invoice for both parts, without the deposit';
    ASSERT inv.number ~ '^ZYP/[0-9]{2}-[0-9]{2}/0001$', 'first number';
    SELECT id INTO p2 FROM public.payments WHERE user_id = b AND amount = 10874 AND removed_at IS NULL;
    ASSERT (SELECT invoice_id = inv.id FROM public.issue_invoice(p2)) AND (SELECT invoice_id = inv.id FROM public.issue_invoice(p1)), 'never twice';

    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 7875, 'rent', 'cash', current_date, 't') RETURNING id INTO p3;
    UPDATE public.payment_settings SET gst_on = false;
    PERFORM public.issue_invoice(p3);
    ASSERT (SELECT (taxable, half_gst, deposit) = (7500, 187.5, 0) AND number LIKE '%/0002' FROM public.invoices WHERE payment_id = p3), 'rent keeps the GST of the day it was paid';
    UPDATE public.payment_settings SET gst_on = true;
    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 1000, 'rent', 'cash', current_date, 't') RETURNING id INTO p4;
    PERFORM public.issue_invoice(p4);
    ASSERT (SELECT taxable + 2 * half_gst = 1000 AND half_gst = 23.81 FROM public.invoices WHERE payment_id = p4), 'any other amount includes GST and adds up';
    UPDATE public.payments SET removed_at = now() WHERE id = p4;
    ASSERT (SELECT cancelled_at IS NOT NULL FROM public.invoices WHERE payment_id = p4), 'removing a payment cancels its invoice';
    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 7875, 'rent', 'cash', current_date, 't') RETURNING id INTO p4;
    PERFORM public.issue_invoice(p4);
    ASSERT (SELECT number LIKE '%/0004' FROM public.invoices WHERE payment_id = p4), 'a cancelled number is not used again';
    INSERT INTO public.payments (user_id, amount, is_refund, purpose, method, paid_on, recorded_by) VALUES (b, 10, true, 'rent', 'cash', current_date, 't') RETURNING id INTO p3;
    ASSERT (SELECT result = 'none' FROM public.issue_invoice(p3)), 'refunds have no invoice';
    PERFORM set_config('request.jwt.sub', b::text, true), set_config('request.jwt.claims', json_build_object('sub', b)::text, true);
    ASSERT (SELECT count(*) = 3 AND max(total) = 7875 FROM public.my_invoices()), 'b sees their own, without the cancelled one';
    PERFORM set_config('request.jwt.sub', a::text, true), set_config('request.jwt.claims', json_build_object('sub', a)::text, true);
    ASSERT (SELECT count(*) = 0 FROM public.my_invoices()), 'a sees none of them';
    PERFORM set_config('request.jwt.sub', '', true), set_config('request.jwt.claims', '', true);
    DELETE FROM public.payment_settings;
  END;

  -- monthly rent: reminder days, the default and a custom set
  ASSERT (SELECT array_agg(public.rent_step(d, '{-3,0,2,5,9,14}', 7) ORDER BY d) FROM unnest('{-4,-3,-1,0,1,2,4,5,8,9,13,14,20,21,27,28}'::int[]) d)
    = '{NULL,-3,-3,0,0,2,2,5,5,9,9,14,14,21,21,28}'::int[], 'reminder steps';
  ASSERT public.rent_step(40, '{0,3}', 0) = 3 AND public.rent_step(-1, '{0,3}', 7) IS NULL AND public.rent_step(13, '{0,3}', 5) = 13, 'custom steps';
  DECLARE v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_start date; t public.rents; x uuid;
  BEGIN
    DELETE FROM public.rent_reminders; DELETE FROM public.invoices; DELETE FROM public.payments WHERE user_id = b; DELETE FROM public.payment_claims WHERE user_id = b;
    UPDATE public.rider_payments SET coupon_code = NULL, blocked = false, decision = 'approved', started_on = NULL, ended_on = NULL WHERE user_id = b;
    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 10875, 'first', 'cash', v_today, 't');
    ASSERT NOT EXISTS (SELECT 1 FROM public.rents WHERE user_id = b), 'no rent before delivery';

    UPDATE public.rider_payments SET started_on = v_today WHERE user_id = b;
    SELECT * INTO t FROM public.rents WHERE user_id = b;
    ASSERT (t.next_due, t.rent_due) = ((v_today + interval '1 month')::date, 7875), 'the first month is already paid';
    ASSERT NOT EXISTS (SELECT 1 FROM public.rent_reminders_due() WHERE user_id = b), 'too early to remind';

    -- two due dates have passed
    v_start := (v_today - interval '2 months')::date - 6;
    UPDATE public.rider_payments SET started_on = v_start WHERE user_id = b;
    SELECT * INTO t FROM public.rents WHERE user_id = b;
    ASSERT (t.next_due, t.rent_due, t.days_late) = ((v_start + interval '1 month')::date, 15750, v_today - (v_start + interval '1 month')::date), 'owes two months, late since the first';
    ASSERT (SELECT step = public.rent_step(t.days_late, '{-3,0,2,5,9,14}', 7) AND rent_due = 15750 FROM public.rent_reminders_due() WHERE user_id = b), 'reminded';
    INSERT INTO public.rent_reminders (user_id, due_on, step) SELECT user_id, next_due, step FROM public.rent_reminders_due() WHERE user_id = b;
    ASSERT NOT EXISTS (SELECT 1 FROM public.rent_reminders_due() WHERE user_id = b), 'the same step only once';

    DELETE FROM public.rent_reminders;
    PERFORM public.note_rent_reminder(b), public.note_rent_reminder(b);
    ASSERT (SELECT count(*) = 1 FROM public.rent_reminders WHERE user_id = b) AND NOT EXISTS (SELECT 1 FROM public.rent_reminders_due() WHERE user_id = b), 'one sent by hand replaces the automatic one';
    UPDATE public.rent_reminders SET step = -1000;
    ASSERT EXISTS (SELECT 1 FROM public.rent_reminders_due() WHERE user_id = b), 'an early one by hand does not stop the automatic ones';

    -- paying through the site
    ASSERT public.claim_payment(b, 'upi', '612345678901') = 'ok', 'can pay rent';
    ASSERT (SELECT purpose = 'rent' AND amount = 15750 FROM public.payment_claims WHERE user_id = b AND status = 'pending'), 'the claim is for all rent owed';
    DELETE FROM public.rent_reminders;
    ASSERT NOT EXISTS (SELECT 1 FROM public.rent_reminders_due() WHERE user_id = b), 'not reminded while we check a payment';
    SELECT id INTO x FROM public.payment_claims WHERE user_id = b AND status = 'pending';
    ASSERT public.confirm_claim(x, b, 7875, 't') = 'ok', 'team confirms one month';
    SELECT * INTO t FROM public.rents WHERE user_id = b;
    ASSERT (t.next_due, t.rent_due) = ((v_start + interval '2 months')::date, 7875) AND t.days_late > 0, 'one month left, late since the second';
    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 4000, 'rent', 'cash', v_today, 't');
    ASSERT (SELECT rent_due = 3875 AND next_due = t.next_due FROM public.rents WHERE user_id = b), 'part payment';
    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 3875, 'rent', 'cash', v_today, 't');
    SELECT * INTO t FROM public.rents WHERE user_id = b;
    ASSERT (t.next_due, t.rent_due) = ((v_start + interval '3 months')::date, 7875) AND t.days_late < 0, 'up to date';
    UPDATE public.payment_settings SET gst_on = false; INSERT INTO public.payment_settings (only_row, gst_on) VALUES (true, false) ON CONFLICT (only_row) DO UPDATE SET gst_on = false;
    ASSERT (SELECT (next_due, rent_due) = (t.next_due, 7500) FROM public.rents WHERE user_id = b), 'a price change keeps paid months paid';
    UPDATE public.payment_settings SET gst_on = true;

    -- switched off, on hold, returned
    UPDATE public.rider_payments SET started_on = v_start - 60 WHERE user_id = b;
    ASSERT EXISTS (SELECT 1 FROM public.rent_reminders_due() WHERE user_id = b), 'late again';
    UPDATE public.payment_settings SET rent_reminders_on = false;
    ASSERT NOT EXISTS (SELECT 1 FROM public.rent_reminders_due()), 'switched off';
    UPDATE public.payment_settings SET rent_reminders_on = true;
    UPDATE public.rider_payments SET blocked = true WHERE user_id = b;
    ASSERT NOT EXISTS (SELECT 1 FROM public.rent_reminders_due() WHERE user_id = b) AND public.claim_payment(b, 'upi', '612345678902') = 'not_ready', 'on hold';
    UPDATE public.rider_payments SET blocked = false, started_on = v_start, ended_on = (v_start + interval '3 months')::date WHERE user_id = b;
    ASSERT (SELECT next_due IS NULL AND rent_due = 0 AND days_late IS NULL FROM public.rents WHERE user_id = b), 'returned on a due date: no new month';
    UPDATE public.payments SET removed_at = now() WHERE user_id = b AND amount = 3875;
    ASSERT (SELECT rent_due = 3875 AND days_late > 0 FROM public.rents WHERE user_id = b), 'still owes what was unpaid when it came back';
    UPDATE public.rider_payments SET ended_on = (v_start + interval '2 months')::date WHERE user_id = b;
    ASSERT (SELECT rent_due = 0 FROM public.rents WHERE user_id = b), 'nothing for due dates after the return';

    -- the 31st: each month counts from the delivery date
    UPDATE public.payments SET removed_at = now() WHERE user_id = b AND purpose = 'rent' AND removed_at IS NULL;
    UPDATE public.rider_payments SET started_on = '2026-01-31', ended_on = NULL WHERE user_id = b;
    ASSERT (SELECT next_due = '2026-02-28' FROM public.rents WHERE user_id = b), 'end of February';
    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 7875, 'rent', 'cash', v_today, 't');
    ASSERT (SELECT next_due = '2026-03-31' FROM public.rents WHERE user_id = b), 'back to the 31st';
    PERFORM set_config('request.jwt.sub', b::text, true), set_config('request.jwt.claims', json_build_object('sub', b)::text, true);
    ASSERT (SELECT next_due = '2026-03-31' AND rent_due > 0 AND days_late > 0 FROM public.my_progress()), 'the rider sees it';
    PERFORM set_config('request.jwt.sub', '', true), set_config('request.jwt.claims', '', true);
    DELETE FROM public.payment_settings;
  END;

  -- deleting an account: a has nothing left but one payment line, b has payments
  ASSERT NOT public.can_delete_account(b), 'money was involved';
  ASSERT NOT public.can_delete_account(a), 'one payment is enough to keep the record';
  DELETE FROM public.payments WHERE user_id = a;
  UPDATE public.rider_payments SET decision = 'approved' WHERE user_id = a;
  ASSERT NOT public.can_delete_account(a), 'approved riders have a scooter';
  UPDATE public.rider_payments SET decision = 'rejected' WHERE user_id = a;
  ASSERT public.can_delete_account(a), 'nothing to keep';
  INSERT INTO public.admins (user_id) VALUES (a);
  ASSERT NOT public.can_delete_account(a), 'never an admin';
  DELETE FROM public.admins WHERE user_id = a;

  -- the same person on two accounts: b's ID check names a, and both must show it
  INSERT INTO public.kyc_verifications (user_id, session_id, status, decision) VALUES (b, 'same-person', 'Approved', jsonb_build_object(
    'id_verifications', jsonb_build_array(jsonb_build_object('matches', jsonb_build_array(jsonb_build_object('vendor_data', a), jsonb_build_object('vendor_data', b), jsonb_build_object('vendor_data', 'gone')))),
    'liveness_checks', jsonb_build_array(jsonb_build_object('matches', jsonb_build_array(jsonb_build_object('vendor_data', a, 'similarity_percentage', 79.6)))),
    'ip_analyses', jsonb_build_array(jsonb_build_object('matches', jsonb_build_array(jsonb_build_object('vendor_data', a, 'match_type', 'ip_address'))))))
    ON CONFLICT (user_id) DO UPDATE SET decision = EXCLUDED.decision;
  ASSERT (SELECT count(*) = 1 AND bool_and(m.other_id = a AND m.same_id AND m.face_percent = 80 AND NOT m.same_device) FROM public.admin_same_person() m WHERE m.user_id = b), 'b shows a, never itself or a deleted account';
  ASSERT (SELECT count(*) = 1 AND bool_and(m.other_id = b AND m.same_id) FROM public.admin_same_person() m WHERE m.user_id = a), 'a shows b';

  -- contact form: 3 an hour from one sender
  FOR i IN 1..3 LOOP
    ASSERT public.add_contact_message('T', 'flood@test.invalid', NULL, 'hi'), 'message ' || i;
  END LOOP;
  ASSERT NOT public.add_contact_message('T', 'flood@test.invalid', NULL, 'hi'), 'fourth from the same email';
  ASSERT public.add_contact_message('T', '', '0000000000', 'hi'), 'someone else still can, without an email';
  ASSERT public.add_contact_message('T', '', '0000000001', 'hi'), 'two people without an email are not the same sender';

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
    AND NOT has_table_privilege('anon', 'public.contact_messages', 'INSERT')
    AND NOT has_function_privilege('anon', 'public.add_contact_message(text, text, text, text)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.can_delete_account(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.admin_same_person()', 'EXECUTE')
    AND NOT has_table_privilege('authenticated', 'public.invoices', 'SELECT')
    AND NOT has_table_privilege('service_role', 'public.invoices', 'UPDATE')
    AND NOT has_function_privilege('authenticated', 'public.issue_invoice(uuid)', 'EXECUTE')
    AND NOT has_table_privilege('authenticated', 'public.rents', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.rent_reminders', 'SELECT')
    AND NOT has_function_privilege('authenticated', 'public.admin_rents()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.rent_reminders_due()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.note_rent_reminder(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.my_invoices()', 'EXECUTE')
    AND NOT has_table_privilege('service_role', 'public.payments', 'DELETE')
    AND NOT has_column_privilege('service_role', 'public.payments', 'amount', 'UPDATE')
    AND NOT has_function_privilege('anon', 'public.my_payments()', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.payment_details()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.claim_payment(uuid, text, text)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.confirm_claim(uuid, uuid, int, text)', 'EXECUTE')
    AND NOT has_table_privilege('authenticated', 'public.payment_settings', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.payment_claims', 'INSERT')
    AND has_function_privilege('authenticated', 'public.my_progress()', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.my_work_email()', 'EXECUTE'), 'grants';
END $$;
ROLLBACK;
