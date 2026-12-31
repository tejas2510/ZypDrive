-- Self-check for the payment, document, rent, invoice and admin rules. Leaves nothing behind. Run it in the SQL editor: no error means it passed.
BEGIN;
DO $$
DECLARE
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  m uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users (id, email) VALUES (a, 'a@test.invalid'), (b, 'b@test.invalid');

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

  -- checked in person: no ID check or files needed, but still a phone number
  UPDATE public.rider_payments SET decision = NULL WHERE user_id = a;
  UPDATE public.kyc_verifications SET status = 'Declined', reason = 'x' WHERE user_id = a;
  UPDATE public.rider_documents SET status = 'rejected' WHERE user_id = a;
  ASSERT NOT (SELECT can_pay OR verified_in_person FROM public.riders WHERE user_id = a), 'failed both checks';
  UPDATE public.rider_payments SET verified_in_person = true WHERE user_id = a;
  ASSERT (SELECT can_pay AND verified_in_person AND kyc_status = 'Approved' AND kyc_reason IS NULL AND documents_status = 'approved'
          FROM public.riders WHERE user_id = a), 'verified in person';
  UPDATE public.rider_details SET phone = NULL WHERE user_id = a;
  ASSERT NOT (SELECT can_pay FROM public.riders WHERE user_id = a), 'in person, but no phone number';
  UPDATE public.rider_details SET phone = '0000000' WHERE user_id = a;
  UPDATE public.rider_payments SET verified_in_person = false, decision = 'approved' WHERE user_id = a;
  ASSERT (SELECT kyc_status = 'Declined' AND documents_status = 'rejected' FROM public.riders WHERE user_id = a), 'undone';
  UPDATE public.kyc_verifications SET status = 'Approved', reason = NULL WHERE user_id = a;
  UPDATE public.rider_documents SET status = 'approved' WHERE user_id = a;

  -- a licence counts only when the ID check accepted it, or the team says so
  ASSERT NOT (SELECT has_licence FROM public.riders WHERE user_id = a), 'no licence seen';
  UPDATE public.kyc_verifications SET decision = '{"id_verifications": [{"document_type": "Identity Card", "status": "Approved"}]}' WHERE user_id = a;
  ASSERT NOT (SELECT has_licence FROM public.riders WHERE user_id = a), 'Aadhaar is not a licence';
  UPDATE public.kyc_verifications SET decision = '{"id_verifications": [{"document_type": "Identity Card", "status": "Approved"}, {"document_type": "Driver''s License", "status": "Declined"}]}' WHERE user_id = a;
  ASSERT NOT (SELECT has_licence FROM public.riders WHERE user_id = a), 'licence turned down';
  UPDATE public.kyc_verifications SET decision = '{"id_verifications": [{"document_type": "Identity Card", "status": "Approved"}, {"document_type": "Driver''s License", "status": "Approved"}]}' WHERE user_id = a;
  ASSERT (SELECT has_licence FROM public.riders WHERE user_id = a), 'licence accepted';
  UPDATE public.kyc_verifications SET status = 'In Review' WHERE user_id = a;
  ASSERT NOT (SELECT has_licence FROM public.riders WHERE user_id = a), 'check not finished';
  UPDATE public.kyc_verifications SET status = 'Approved' WHERE user_id = a;
  UPDATE public.rider_payments SET has_licence = false WHERE user_id = a;
  ASSERT NOT (SELECT has_licence FROM public.riders WHERE user_id = a), 'the team said no';
  UPDATE public.rider_payments SET has_licence = true WHERE user_id = a;
  UPDATE public.kyc_verifications SET decision = NULL WHERE user_id = a;
  ASSERT (SELECT has_licence FROM public.riders WHERE user_id = a), 'the team said yes';

  -- coupons: one per rider, limited uses, and only while they are on
  ASSERT (SELECT (monthly_price, first_month, later_months, fee) = (5800, 5800, 5800, 1000) FROM public.riders WHERE user_id = a), 'the price';
  INSERT INTO public.coupons (code, rupees_off, every_month, last_day) VALUES
    ('ONCE500', 500, false, NULL), ('ALWAYS700', 700, true, NULL),
    ('LASTDAY', 100, true, (now() AT TIME ZONE 'Asia/Kolkata')::date), ('OLD100', 100, true, (now() AT TIME ZONE 'Asia/Kolkata')::date - 1);
  INSERT INTO public.coupons (code, rupees_off, every_month, active) VALUES ('OFF100', 100, true, false);
  INSERT INTO public.coupons (code, percent_off, every_month, only_email) VALUES
    ('FORASHA', 15, true, 'a@test.invalid'), ('FORBINA', 15, true, 'b@test.invalid');
  ASSERT public.use_coupon('ONCE500') = 'invalid', 'must be signed in';
  PERFORM set_config('request.jwt.sub', a::text, true), set_config('request.jwt.claims', json_build_object('sub', a)::text, true);
  ASSERT public.use_coupon('NOPE') = 'invalid' AND public.use_coupon('') = 'invalid', 'unknown code';
  ASSERT public.use_coupon('OLD100') = 'invalid' AND public.use_coupon('OFF100') = 'invalid', 'ended or turned off';
  ASSERT public.use_coupon('lastday') = 'ok', 'still works on its last day';
  ASSERT public.use_coupon('FORBINA') = 'invalid', 'made for someone else';
  ASSERT public.use_coupon('FORASHA') = 'ok', 'made for this rider';
  ASSERT (SELECT (first_month, later_months) = (4930, 4930) FROM public.riders WHERE user_id = a), 'percent off';
  ASSERT public.use_coupon(' once-500 ') = 'ok', 'typed loosely';
  ASSERT (SELECT (first_month, later_months, fee) = (5300, 5800, 1000) FROM public.riders WHERE user_id = a), 'first month only';
  ASSERT public.use_coupon('ONCE500') = 'ok', 'typing it twice is harmless';
  PERFORM set_config('request.jwt.sub', b::text, true), set_config('request.jwt.claims', json_build_object('sub', b)::text, true);
  ASSERT public.use_coupon('ONCE500') = 'used_up', 'one rider only';
  ASSERT (SELECT coupon_code FROM public.my_progress()) IS NULL, 'a refused code changes nothing';
  PERFORM set_config('request.jwt.sub', a::text, true), set_config('request.jwt.claims', json_build_object('sub', a)::text, true);
  ASSERT public.use_coupon('ALWAYS700') = 'ok', 'a new code replaces the old one';
  ASSERT (SELECT (first_month, later_months) = (5100, 5100) FROM public.my_progress()), 'every month';
  UPDATE public.coupons SET active = false WHERE code = 'ALWAYS700';
  ASSERT (SELECT first_month FROM public.riders WHERE user_id = a) = 5100, 'riders keep a code that is turned off later';
  PERFORM set_config('request.jwt.sub', '', true), set_config('request.jwt.claims', '', true);

  -- a rider with only a mobile number: listed by it, and never gets a code made for someone else
  INSERT INTO auth.users (id, phone) VALUES (m, '910000000001');
  ASSERT (SELECT login_email FROM public.riders WHERE user_id = m) = '+910000000001', 'listed by mobile number';
  INSERT INTO public.coupons (code, percent_off, every_month, only_email) VALUES ('FORMOBILE', 15, true, '+910000000001');
  PERFORM set_config('request.jwt.sub', m::text, true), set_config('request.jwt.claims', json_build_object('sub', m)::text, true);
  ASSERT public.use_coupon('FORASHA') = 'invalid', 'no email, and made for someone else';
  ASSERT public.use_coupon('LASTDAY') = 'ok', 'made for anyone';
  ASSERT public.use_coupon('FORMOBILE') = 'ok', 'made for this mobile number';
  UPDATE auth.users SET email = 'm@test.invalid' WHERE id = m;
  ASSERT (SELECT login_email FROM public.riders WHERE user_id = m) = 'm@test.invalid', 'listed by email once it is verified';
  ASSERT public.use_coupon('FORMOBILE') = 'ok', 'still theirs after adding an email';
  PERFORM set_config('request.jwt.sub', a::text, true), set_config('request.jwt.claims', json_build_object('sub', a)::text, true);
  ASSERT public.use_coupon('FORMOBILE') = 'invalid', 'not for a rider without that number';
  ASSERT public.phone_taken('910000000001', a) AND NOT public.phone_taken('910000000001', m) AND NOT public.phone_taken('910000000002', a), 'number of another account';
  PERFORM set_config('request.jwt.sub', '', true), set_config('request.jwt.claims', '', true);

  UPDATE public.rider_payments SET decision = 'rejected' WHERE user_id = a;

  -- documents: what is needed depends on the address
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'missing', 'nothing yet';
  INSERT INTO public.rider_details (user_id, plan, phone, emergency_name, emergency_phone, address_differs)
  VALUES (b, 'corporate', '0000000', 'Test', '0000000', true);
  INSERT INTO public.rider_documents (user_id, type, path) VALUES (b, 'company_id', 'x'), (b, 'gig_profile', 'z');
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'missing', 'address proof still needed';
  INSERT INTO public.rider_documents (user_id, type, path) VALUES (b, 'address_proof', 'y');
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'pending', 'all in';
  UPDATE public.rider_documents SET status = 'approved' WHERE user_id = b AND type <> 'gig_profile';
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'approved', 'files from the old plan are ignored';
  UPDATE public.rider_documents SET status = 'rejected' WHERE user_id = b AND type = 'address_proof';
  ASSERT (SELECT documents_status FROM public.riders WHERE user_id = b) = 'rejected', 'one rejected';
  UPDATE public.rider_documents SET status = 'pending' WHERE user_id = b;
  INSERT INTO public.kyc_verifications (user_id, status) VALUES (b, 'Approved');
  -- payments: 5,800 + 1,000 is due
  DELETE FROM public.payment_settings;
  INSERT INTO public.payment_settings (gst_on) VALUES (false);
  ASSERT (SELECT can_pay AND NOT first_paid AND paid_total = 0 FROM public.riders WHERE user_id = b), 'nothing paid yet';
  INSERT INTO public.payments (user_id, amount, purpose, method, reference, paid_on, recorded_by) VALUES (b, 6300, 'first', 'upi', 'ref1', current_date, 't');
  ASSERT (SELECT can_pay AND NOT first_paid AND paid_total = 6300 FROM public.riders WHERE user_id = b), 'part payment';
  INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 500, 'first', 'cash', current_date, 't');
  ASSERT (SELECT NOT can_pay AND first_paid AND paid_total = 6800 FROM public.riders WHERE user_id = b), 'paid in two parts';
  UPDATE public.payments SET removed_at = now() WHERE user_id = b AND method = 'cash';
  ASSERT (SELECT can_pay AND NOT first_paid FROM public.riders WHERE user_id = b), 'a removed line does not count';
  INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, settles, recorded_by) VALUES (b, 1, 'first', 'cash', current_date, true, 't');
  ASSERT (SELECT first_paid FROM public.riders WHERE user_id = b), 'team accepted less';
  INSERT INTO public.payments (user_id, amount, is_refund, purpose, method, paid_on, recorded_by) VALUES (b, 6301, true, 'first', 'bank', current_date, 't');
  ASSERT (SELECT first_paid AND NOT can_pay AND paid_total = 0 AND refunded_total = 6301 FROM public.riders WHERE user_id = b), 'refunded in full: closed, and nothing to pay';
  PERFORM set_config('request.jwt.sub', b::text, true), set_config('request.jwt.claims', json_build_object('sub', b)::text, true);
  INSERT INTO public.rider_payments (user_id, decision) VALUES (b, 'rejected') ON CONFLICT (user_id) DO UPDATE SET decision = 'rejected';
  ASSERT NOT public.subscribe_again(), 'not after a rejection';
  UPDATE public.rider_payments SET decision = 'approved' WHERE user_id = b;
  UPDATE public.payments SET created_at = now() - interval '1 hour' WHERE user_id = b;
  INSERT INTO public.coupons (code, rupees_off, every_month, max_riders) VALUES ('PAIDWITH', 10, false, 1), ('NOTPAID', 10, false, 1);
  UPDATE public.payments SET coupon_then = 'PAIDWITH' WHERE user_id = b AND NOT is_refund;
  UPDATE public.rider_payments SET coupon_code = 'PAIDWITH' WHERE user_id = b;
  ASSERT NOT public.remove_my_coupon(), 'a code they paid with stays';
  ASSERT public.subscribe_again() AND NOT public.subscribe_again(), 'once';
  ASSERT (SELECT coupon_code IS NULL FROM public.riders WHERE user_id = b), 'the old code does not come along';
  ASSERT public.use_coupon('PAIDWITH') = 'used_by_you', 'not a second time, also after a refund';
  ASSERT public.use_coupon('NOTPAID') = 'ok' AND NOT public.delete_coupon('NOTPAID'), 'someone has it';
  ASSERT public.remove_my_coupon() AND NOT public.remove_my_coupon(), 'taken off again';
  ASSERT public.delete_coupon('NOTPAID') AND NOT public.delete_coupon('PAIDWITH'), 'only a code nobody used can go';
  PERFORM set_config('request.jwt.sub', a::text, true), set_config('request.jwt.claims', json_build_object('sub', a)::text, true);
  ASSERT public.use_coupon('PAIDWITH') = 'used_up', 'its one use is gone for others too';
  PERFORM set_config('request.jwt.sub', b::text, true), set_config('request.jwt.claims', json_build_object('sub', b)::text, true);
  ASSERT (SELECT can_pay AND NOT first_paid AND paid_total = 0 AND refunded_total = 0 AND decision IS NULL FROM public.riders WHERE user_id = b), 'starts again from nothing';
  ASSERT (SELECT count(*) > 0 FROM public.my_payments()), 'the old payments stay listed';
  -- the journey: days of what was done, without anything from before starting again
  ASSERT (SELECT signed_up_on IS NOT NULL AND paid_on IS NULL AND refunded_on IS NULL AND decided_on IS NULL FROM public.my_journey()), 'a new journey';
  UPDATE public.rider_payments SET decision = 'approved' WHERE user_id = b;
  ASSERT (SELECT decided_on = (now() AT TIME ZONE 'Asia/Kolkata')::date FROM public.my_journey()), 'the day of the decision';
  UPDATE public.rider_payments SET decided_at = '2026-01-01', handover_note = 'x' WHERE user_id = b;
  ASSERT (SELECT decided_on < '2026-02-01' FROM public.my_journey()), 'other changes keep that day';
  UPDATE public.rider_payments SET decision = NULL, handover_note = NULL WHERE user_id = b;
  ASSERT (SELECT decided_on IS NULL FROM public.my_journey()), 'taken back';
  PERFORM set_config('request.jwt.sub', '', true), set_config('request.jwt.claims', '', true);
  BEGIN
    INSERT INTO public.payments (user_id, amount, purpose, method, reference, paid_on, recorded_by) VALUES (a, 5, 'rent', 'upi', 'REF1', current_date, 't');
    RAISE EXCEPTION 'the same transfer was counted twice';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  ASSERT (SELECT paid_total FROM public.riders WHERE user_id = a) = 0, 'one rider''s money never shows on another';

  -- pay by QR: b owes 6,800 and has been refunded in full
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
  ASSERT public.confirm_claim((SELECT id FROM public.payment_claims WHERE status = 'pending'), a, 6800, 't') = 'gone', 'wrong rider';
  ASSERT public.confirm_claim((SELECT id FROM public.payment_claims WHERE status = 'pending'), b, 6800, 't') = 'ok', 'confirmed';
  ASSERT (SELECT first_paid AND NOT payment_claimed AND paid_total = 6800 FROM public.riders WHERE user_id = b), 'counts as paid';
  ASSERT (SELECT count(*) FROM public.payment_details()) = 0, 'hidden once paid';
  ASSERT public.confirm_claim((SELECT id FROM public.payment_claims WHERE status = 'confirmed'), b, 6800, 't') = 'gone', 'cannot confirm twice';
  PERFORM set_config('request.jwt.sub', '', true), set_config('request.jwt.claims', '', true);

  -- GST is inside the prices, so turning it on or off changes no bill
  UPDATE public.payment_settings SET gst_on = true;
  ASSERT (SELECT first_paid AND first_due = 6800 FROM public.riders WHERE user_id = b), 'turning GST on does not undo a payment';
  UPDATE public.payments SET removed_at = now() WHERE user_id = b;
  ASSERT (SELECT (first_gst, later_gst, first_due, first_paid) = (0, 0, 6800, false) FROM public.riders WHERE user_id = b), 'nothing is added';
  INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 6799, 'first', 'cash', current_date, 't');
  ASSERT (SELECT NOT first_paid FROM public.riders WHERE user_id = b), 'one rupee short';
  INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 1, 'first', 'cash', current_date, 't');
  ASSERT (SELECT first_paid FROM public.riders WHERE user_id = b), 'paid';
  INSERT INTO public.coupons (code, rupees_off, every_month) VALUES ('GST500', 500, false);

  -- the team changes the prices
  UPDATE public.payment_settings SET monthly_price = 7000, onboarding_fee = 1500;
  ASSERT (SELECT (monthly_price, fee, gst_rate) = (7000, 1500, 5) FROM public.prices()), 'the website shows them';
  ASSERT (SELECT first_paid AND (first_due, later_months) = (6800, 7000) FROM public.riders WHERE user_id = b), 'who has paid stays paid, and pays the new rent later';
  DECLARE n uuid := gen_random_uuid();
  BEGIN
    INSERT INTO auth.users (id, email) VALUES (n, 'n@test.invalid');
    INSERT INTO public.rider_details (user_id, plan, phone, emergency_name, emergency_phone) VALUES (n, 'corporate', '0000000', 'Test', '0000000');
    INSERT INTO public.rider_payments (user_id, coupon_code) VALUES (n, 'GST500');
    ASSERT (SELECT (first_month, later_months, fee, first_due) = (6500, 7000, 1500, 8000) FROM public.riders WHERE user_id = n), 'new riders pay the new price';
    INSERT INTO public.coupons (code, rupees_off, every_month, applies_to) VALUES ('BIGRENT', 5999, false, 'rent'), ('BIGBILL', 5999, false, 'bill');
    UPDATE public.payment_settings SET monthly_price = 4000, onboarding_fee = 1000;
    UPDATE public.rider_payments SET coupon_code = 'BIGRENT' WHERE user_id = n;
    ASSERT (SELECT (first_month, first_due) = (0, 1000) FROM public.riders WHERE user_id = n), 'an old code never takes off more than the rent';
    UPDATE public.rider_payments SET coupon_code = 'BIGBILL' WHERE user_id = n;
    ASSERT (SELECT (bill_off, first_due) = (4999, 1) FROM public.riders WHERE user_id = n), 'or the whole bill';
  END;
  INSERT INTO public.rider_payments (user_id, coupon_code) VALUES (b, 'GST500') ON CONFLICT (user_id) DO UPDATE SET coupon_code = 'GST500';
  DELETE FROM public.payment_settings;
  ASSERT public.gst_rate() = 5, 'on by default';

  -- codes on the fee, and on both
  UPDATE public.payment_settings SET gst_on = true; INSERT INTO public.payment_settings (only_row) VALUES (true) ON CONFLICT DO NOTHING;
  DECLARE v_kept uuid[];
  BEGIN
    SELECT array_agg(id) INTO v_kept FROM public.payments WHERE user_id = b AND removed_at IS NULL;
    UPDATE public.payments SET removed_at = now() WHERE id = ANY (v_kept);
    INSERT INTO public.coupons (code, rupees_off, percent_off, every_month, applies_to) VALUES
      ('FEE400', 400, NULL, false, 'fee'), ('FEEALL', 5000, NULL, false, 'fee'), ('BOTH500', 500, NULL, true, 'both'), ('BOTH10', NULL, 10, false, 'both');
    UPDATE public.rider_payments SET coupon_code = 'FEE400' WHERE user_id = b;
    ASSERT (SELECT (first_month, first_gst, fee, fee_off, later_months, first_due) = (5800, 0, 600, 400, 5800, 6400) FROM public.riders WHERE user_id = b), 'fee only: the rent stays the same';
    UPDATE public.rider_payments SET coupon_code = 'FEEALL' WHERE user_id = b;
    ASSERT (SELECT (fee, fee_off, first_due) = (0, 1000, 5800) FROM public.riders WHERE user_id = b), 'never more than the fee';
    UPDATE public.rider_payments SET coupon_code = 'BOTH500' WHERE user_id = b;
    ASSERT (SELECT (first_month, first_gst, fee, later_months, later_gst, first_due) = (5300, 0, 500, 5300, 0, 5800) FROM public.riders WHERE user_id = b), 'off each of them';
    UPDATE public.rider_payments SET coupon_code = 'BOTH10' WHERE user_id = b;
    ASSERT (SELECT (first_month, first_gst, fee, later_months) = (5220, 0, 900, 5800) FROM public.riders WHERE user_id = b), 'a percentage of each';
    UPDATE public.rider_payments SET coupon_code = 'GST500' WHERE user_id = b;
    ASSERT (SELECT (first_month, fee, fee_off) = (5300, 1000, 0) FROM public.riders WHERE user_id = b), 'older codes still only take off the rent';
    -- off the final bill: exactly that much less, and the invoice adds up to what was paid
    INSERT INTO public.coupons (code, rupees_off, percent_off, every_month, applies_to) VALUES ('BILL500', 500, NULL, false, 'bill'), ('BILL99', NULL, 99, false, 'bill');
    UPDATE public.rider_payments SET coupon_code = 'BILL500' WHERE user_id = b;
    ASSERT (SELECT (first_month, first_gst, fee, fee_off, bill_off, later_months, first_due) = (5800, 0, 1000, 0, 500, 5800, 6300) FROM public.riders WHERE user_id = b), 'off the final bill';
    UPDATE public.rider_payments SET coupon_code = 'BILL99' WHERE user_id = b;
    ASSERT (SELECT (bill_off, first_due) = (6732, 68) FROM public.riders WHERE user_id = b), 'a percentage of the final bill';
    DECLARE v_id uuid; v_case record;
    BEGIN
      DELETE FROM public.payment_settings;
      INSERT INTO public.payment_settings (only_row, business_name, business_address, gstin) VALUES (true, 'T', 'Udupi', '29ABCDE1234F1Z5');
      FOR v_case IN SELECT * FROM (VALUES ('BILL500', 6300, 300, 926), ('BILL99', 68, 3.24, 10)) q(code, pays, gst, fee) LOOP
        UPDATE public.rider_payments SET coupon_code = v_case.code WHERE user_id = b;
        INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, v_case.pays, 'first', 'cash', current_date, 't') RETURNING id INTO v_id;
        ASSERT (SELECT first_paid AND NOT can_pay FROM public.riders WHERE user_id = b), 'the lower bill is fully paid';
        PERFORM public.issue_invoice(v_id);
        ASSERT (SELECT taxable + 2 * half_gst = v_case.pays AND abs(2 * half_gst - v_case.gst) <= 0.02 AND abs(fee_taxable * 1.05 - v_case.fee) <= 0.02 FROM public.invoices WHERE payment_id = v_id), 'invoice for the lower bill';
        DELETE FROM public.invoices WHERE payment_id = v_id;
        DELETE FROM public.payments WHERE id = v_id;
      END LOOP;
      DELETE FROM public.payment_settings; INSERT INTO public.payment_settings (only_row) VALUES (true);
    END;
    BEGIN INSERT INTO public.coupons (code, percent_off, every_month, applies_to) VALUES ('FREEBILL', 100, false, 'bill'); ASSERT false, 'nothing to pay'; EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN INSERT INTO public.coupons (code, rupees_off, every_month, applies_to) VALUES ('EVERYBILL', 100, true, 'bill'); ASSERT false, 'first bill only'; EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN INSERT INTO public.coupons (code, percent_off, every_month, applies_to) VALUES ('FREE', 100, false, 'both'); ASSERT false, 'nothing to pay'; EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE public.payments SET removed_at = NULL WHERE id = ANY (v_kept);
  END;

  -- invoices: b has paid 6,800 in two parts, with a 500 code added afterwards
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
    ASSERT (inv.taxable, inv.half_gst, inv.fee_taxable, inv.gst_rate) = (6476.18, 161.91, 952.38, 5) AND inv.taxable + 2 * inv.half_gst = 6800, 'one invoice for both parts, rent and fee, and it adds up';
    ASSERT inv.number ~ '^ZYP/[0-9]{2}-[0-9]{2}/0001$', 'first number';
    SELECT id INTO p2 FROM public.payments WHERE user_id = b AND amount = 6799 AND removed_at IS NULL;
    ASSERT (SELECT invoice_id = inv.id FROM public.issue_invoice(p2)) AND (SELECT invoice_id = inv.id FROM public.issue_invoice(p1)), 'never twice';

    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 5800, 'rent', 'cash', current_date, 't') RETURNING id INTO p3;
    UPDATE public.payment_settings SET gst_on = false;
    PERFORM public.issue_invoice(p3);
    ASSERT (SELECT (taxable, half_gst, fee_taxable) = (5523.80, 138.10, 0) AND number LIKE '%/0002' FROM public.invoices WHERE payment_id = p3), 'rent keeps the GST of the day it was paid';
    UPDATE public.payment_settings SET gst_on = true;
    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 1000, 'rent', 'cash', current_date, 't') RETURNING id INTO p4;
    PERFORM public.issue_invoice(p4);
    ASSERT (SELECT taxable + 2 * half_gst = 1000 AND half_gst = 23.81 FROM public.invoices WHERE payment_id = p4), 'any other amount includes GST and adds up';
    UPDATE public.payments SET removed_at = now() WHERE id = p4;
    ASSERT (SELECT cancelled_at IS NOT NULL FROM public.invoices WHERE payment_id = p4), 'removing a payment cancels its invoice';
    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 5800, 'rent', 'cash', current_date, 't') RETURNING id INTO p4;
    PERFORM public.issue_invoice(p4);
    ASSERT (SELECT number LIKE '%/0004' FROM public.invoices WHERE payment_id = p4), 'a cancelled number is not used again';
    INSERT INTO public.payments (user_id, amount, is_refund, purpose, method, paid_on, recorded_by) VALUES (b, 10, true, 'rent', 'cash', current_date, 't') RETURNING id INTO p3;
    ASSERT (SELECT result = 'none' FROM public.issue_invoice(p3)), 'refunds have no invoice';
    PERFORM set_config('request.jwt.sub', b::text, true), set_config('request.jwt.claims', json_build_object('sub', b)::text, true);
    ASSERT (SELECT count(*) = 3 AND max(total) = 6800 FROM public.my_invoices()), 'b sees their own, without the cancelled one';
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
    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 6800, 'first', 'cash', v_today, 't');
    ASSERT NOT EXISTS (SELECT 1 FROM public.rents WHERE user_id = b), 'no rent before delivery';

    UPDATE public.rider_payments SET started_on = v_today WHERE user_id = b;
    SELECT * INTO t FROM public.rents WHERE user_id = b;
    ASSERT (t.next_due, t.rent_due) = ((v_today + interval '1 month')::date, 5800), 'the first month is already paid';
    ASSERT NOT EXISTS (SELECT 1 FROM public.rent_reminders_due() WHERE user_id = b), 'too early to remind';

    -- two due dates have passed
    v_start := (v_today - interval '2 months')::date - 6;
    UPDATE public.rider_payments SET started_on = v_start WHERE user_id = b;
    SELECT * INTO t FROM public.rents WHERE user_id = b;
    ASSERT (t.next_due, t.rent_due, t.days_late) = ((v_start + interval '1 month')::date, 11600, v_today - (v_start + interval '1 month')::date), 'owes two months, late since the first';
    ASSERT (SELECT step = public.rent_step(t.days_late, '{-3,0,2,5,9,14}', 7) AND rent_due = 11600 FROM public.rent_reminders_due() WHERE user_id = b), 'reminded';
    INSERT INTO public.rent_reminders (user_id, due_on, step) SELECT user_id, next_due, step FROM public.rent_reminders_due() WHERE user_id = b;
    ASSERT NOT EXISTS (SELECT 1 FROM public.rent_reminders_due() WHERE user_id = b), 'the same step only once';

    DELETE FROM public.rent_reminders;
    PERFORM public.note_rent_reminder(b), public.note_rent_reminder(b);
    ASSERT (SELECT count(*) = 1 FROM public.rent_reminders WHERE user_id = b) AND NOT EXISTS (SELECT 1 FROM public.rent_reminders_due() WHERE user_id = b), 'one sent by hand replaces the automatic one';
    UPDATE public.rent_reminders SET step = -1000;
    ASSERT EXISTS (SELECT 1 FROM public.rent_reminders_due() WHERE user_id = b), 'an early one by hand does not stop the automatic ones';

    -- paying through the site
    ASSERT public.claim_payment(b, 'upi', '612345678901') = 'ok', 'can pay rent';
    ASSERT (SELECT purpose = 'rent' AND amount = 11600 FROM public.payment_claims WHERE user_id = b AND status = 'pending'), 'the claim is for all rent owed';
    DELETE FROM public.rent_reminders;
    ASSERT NOT EXISTS (SELECT 1 FROM public.rent_reminders_due() WHERE user_id = b), 'not reminded while we check a payment';
    SELECT id INTO x FROM public.payment_claims WHERE user_id = b AND status = 'pending';
    ASSERT public.confirm_claim(x, b, 5800, 't') = 'ok', 'team confirms one month';
    SELECT * INTO t FROM public.rents WHERE user_id = b;
    ASSERT (t.next_due, t.rent_due) = ((v_start + interval '2 months')::date, 5800) AND t.days_late > 0, 'one month left, late since the second';
    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 3500, 'rent', 'cash', v_today, 't');
    ASSERT (SELECT rent_due = 2300 AND next_due = t.next_due FROM public.rents WHERE user_id = b), 'part payment';
    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 2300, 'rent', 'cash', v_today, 't');
    SELECT * INTO t FROM public.rents WHERE user_id = b;
    ASSERT (t.next_due, t.rent_due) = ((v_start + interval '3 months')::date, 5800) AND t.days_late < 0, 'up to date';
    INSERT INTO public.payment_settings (only_row, monthly_price) VALUES (true, 6000) ON CONFLICT (only_row) DO UPDATE SET monthly_price = 6000;
    ASSERT (SELECT (next_due, rent_due) = (t.next_due, 6000) FROM public.rents WHERE user_id = b), 'a price change keeps paid months paid';
    UPDATE public.payment_settings SET monthly_price = 5800;

    -- refunds: never a new bill for a month that has started, but a month paid by mistake is given back
    INSERT INTO public.payments (user_id, amount, is_refund, purpose, method, paid_on, recorded_by) VALUES (b, 5800, true, 'rent', 'cash', v_today, 't') RETURNING id INTO x;
    ASSERT (SELECT (next_due, days_late < 0) = (t.next_due, true) FROM public.rents WHERE user_id = b), 'a refunded month stays paid';
    UPDATE public.payments SET removed_at = now() WHERE id = x;
    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 5801, 'rent', 'cash', v_today, 't');
    ASSERT (SELECT next_due > t.next_due FROM public.rents WHERE user_id = b), 'paid a month ahead';
    INSERT INTO public.payments (user_id, amount, is_refund, purpose, method, paid_on, recorded_by) VALUES (b, 5801, true, 'rent', 'cash', v_today, 't');
    ASSERT (SELECT next_due = t.next_due FROM public.rents WHERE user_id = b), 'and that month given back';
    UPDATE public.payments SET removed_at = now() WHERE user_id = b AND amount = 5801;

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
    UPDATE public.payments SET removed_at = now() WHERE user_id = b AND amount = 2300;
    ASSERT (SELECT rent_due = 2300 AND days_late > 0 FROM public.rents WHERE user_id = b), 'still owes what was unpaid when it came back';
    UPDATE public.rider_payments SET ended_on = (v_start + interval '2 months')::date WHERE user_id = b;
    ASSERT (SELECT rent_due = 0 FROM public.rents WHERE user_id = b), 'nothing for due dates after the return';

    -- losing the approval must not stop the rent
    UPDATE public.rider_payments SET ended_on = NULL, decision = NULL WHERE user_id = b;
    ASSERT EXISTS (SELECT 1 FROM public.rents WHERE user_id = b AND rent_due > 0), 'rent carries on';

    -- the 31st: each month counts from the delivery date
    UPDATE public.payments SET removed_at = now() WHERE user_id = b AND purpose = 'rent' AND removed_at IS NULL;
    UPDATE public.rider_payments SET started_on = '2026-01-31', ended_on = NULL WHERE user_id = b;
    ASSERT (SELECT next_due = '2026-02-28' FROM public.rents WHERE user_id = b), 'end of February';
    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (b, 5800, 'rent', 'cash', v_today, 't');
    ASSERT (SELECT next_due = '2026-03-31' FROM public.rents WHERE user_id = b), 'back to the 31st';
    PERFORM set_config('request.jwt.sub', b::text, true), set_config('request.jwt.claims', json_build_object('sub', b)::text, true);
    ASSERT (SELECT next_due = '2026-03-31' AND rent_due > 0 AND days_late > 0 FROM public.my_progress()), 'the rider sees it';
    PERFORM set_config('request.jwt.sub', '', true), set_config('request.jwt.claims', '', true);
    DELETE FROM public.payment_settings;
  END;

  -- online payment: the amount comes from what is owed, and each order counts once however often Cashfree tells us
  DECLARE
    c uuid := gen_random_uuid();
    v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
    v_pay uuid;
  BEGIN
    INSERT INTO auth.users (id, email) VALUES (c, 'c@test.invalid');
    ASSERT NOT EXISTS (SELECT 1 FROM public.rider_due(c)), 'nothing to pay before the steps are done';
    INSERT INTO public.rider_details (user_id, plan, phone, emergency_name, emergency_phone) VALUES (c, 'corporate', '0000000', 'Test', '0000000');
    INSERT INTO public.rider_payments (user_id, verified_in_person) VALUES (c, true);
    ASSERT (SELECT purpose = 'first' AND amount = 6800 FROM public.rider_due(c)), 'first payment';
    -- opened the payment page and left
    INSERT INTO public.cashfree_orders (order_id, user_id, amount, purpose, is_test, created_at) VALUES ('zyp_h1', c, 6800, 'first', false, now() - interval '2 hours'), ('zyp_h2', c, 6800, 'first', false, now() - interval '5 minutes');
    ASSERT NOT EXISTS (SELECT 1 FROM public.take_payment_help('{}')), 'still trying';
    UPDATE public.cashfree_orders SET created_at = now() - interval '1 hour' WHERE order_id = 'zyp_h2';
    ASSERT NOT EXISTS (SELECT 1 FROM public.take_payment_help('{zyp_h1}')), 'a bank is still working on it';
    ASSERT (SELECT count(*) = 1 AND max(order_id) = 'zyp_h2' AND max(amount) = 6800 FROM public.take_payment_help('{}')), 'offered help once, for the last try';
    ASSERT NOT EXISTS (SELECT 1 FROM public.take_payment_help('{}')), 'not again this week';
    UPDATE public.cashfree_orders SET help_sent_at = NULL;
    UPDATE public.rider_payments SET blocked = true WHERE user_id = c;
    ASSERT NOT EXISTS (SELECT 1 FROM public.take_payment_help('{}')), 'nothing to pay now';
    DELETE FROM public.cashfree_orders WHERE user_id = c;
    UPDATE public.rider_payments SET blocked = true WHERE user_id = c;
    ASSERT NOT EXISTS (SELECT 1 FROM public.rider_due(c)), 'on hold';
    UPDATE public.rider_payments SET blocked = false WHERE user_id = c;
    INSERT INTO public.cashfree_orders (order_id, user_id, amount, purpose, is_test) VALUES ('zyp_1', c, 6800, 'first', false), ('zyp_2', c, 5800, 'rent', true);
    v_pay := public.record_cashfree_payment('zyp_1', 'upi', 'CF1', v_today);
    ASSERT (SELECT amount = 6800 AND purpose = 'first' AND recorded_by = 'Cashfree' FROM public.payments WHERE id = v_pay), 'recorded';
    ASSERT public.record_cashfree_payment('zyp_1', 'upi', 'CF1', v_today) IS NULL
      AND public.record_cashfree_payment('zyp_none', 'upi', 'CF9', v_today) IS NULL
      AND (SELECT count(*) = 1 FROM public.payments WHERE user_id = c), 'told twice, or about an order that is not ours';
    ASSERT (SELECT first_paid AND paid_total = 6800 FROM public.riders WHERE user_id = c) AND NOT EXISTS (SELECT 1 FROM public.rider_due(c)), 'first payment done';
    UPDATE public.rider_payments SET decision = 'approved', started_on = v_today WHERE user_id = c;
    ASSERT (SELECT purpose = 'rent' AND amount = 5800 FROM public.rider_due(c)), 'then rent';
    ASSERT public.record_cashfree_payment('zyp_2', 'online', 'CF1', v_today) IS NULL, 'a payment already typed in by hand is not counted again';
    ASSERT (SELECT paid_at IS NOT NULL FROM public.cashfree_orders WHERE order_id = 'zyp_2'), 'and its order is closed';

    -- refunds made in the Cashfree dashboard
    ASSERT public.record_cashfree_refund('zyp_1', 'CF_OTHER', 'R0', 6800, 'ARN0', v_today) IS NULL, 'a second payment that Cashfree sent back itself was never counted';
    v_pay := public.record_cashfree_refund('zyp_1', 'CF1', 'R1', 300, 'ARN1', v_today);
    ASSERT (SELECT is_refund AND amount = 300 AND purpose = 'first' AND method = 'upi' AND recorded_by = 'Cashfree' FROM public.payments WHERE id = v_pay), 'refund recorded';
    ASSERT public.record_cashfree_refund('zyp_1', 'CF1', 'R1', 300, 'ARN1B', v_today) IS NULL
      AND (SELECT paid_total = 6500 FROM public.riders WHERE user_id = c), 'told twice';
    UPDATE public.payments SET removed_at = now() WHERE id = v_pay;
    ASSERT public.record_cashfree_refund('zyp_1', 'CF1', 'R1', 300, 'ARN1', v_today) IS NULL, 'a line the team removed stays removed';
  END;

  -- a price that goes up while a rider is on the payment page
  DECLARE c uuid := gen_random_uuid(); d uuid := gen_random_uuid(); v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  BEGIN
    INSERT INTO auth.users (id, email) VALUES (c, 'c2@test.invalid'), (d, 'd2@test.invalid');
    INSERT INTO public.rider_details (user_id, plan, phone, emergency_name, emergency_phone) VALUES (c, 'corporate', '0000000', 'Test', '0000000'), (d, 'corporate', '0000000', 'Test', '0000000');
    INSERT INTO public.coupons (code, rupees_off, every_month) VALUES ('TAKENOFF', 300, false);
    INSERT INTO public.rider_payments (user_id, verified_in_person, coupon_code) VALUES (c, true, NULL), (d, true, 'TAKENOFF');
    INSERT INTO public.cashfree_orders (order_id, user_id, amount, purpose, is_test) VALUES ('zyp_p1', c, 6800, 'first', false), ('zyp_p2', c, 5800, 'rent', false), ('zyp_p3', d, 6500, 'first', false);
    INSERT INTO public.payment_settings (only_row, monthly_price) VALUES (true, 6000) ON CONFLICT (only_row) DO UPDATE SET monthly_price = 6000;
    PERFORM public.record_cashfree_payment('zyp_p1', 'upi', 'CFP1', v_today);
    ASSERT (SELECT first_paid AND first_due = 6800 FROM public.riders WHERE user_id = c), 'the old price is enough for the first payment';
    UPDATE public.rider_payments SET decision = 'approved', started_on = v_today WHERE user_id = c;
    PERFORM public.record_cashfree_payment('zyp_p2', 'upi', 'CFP2', v_today);
    ASSERT (SELECT next_due = (v_today + interval '2 months')::date AND rent_due = 6000 FROM public.rents WHERE user_id = c), 'and for a month of rent';
    UPDATE public.rider_payments SET coupon_code = NULL WHERE user_id = d;
    PERFORM public.record_cashfree_payment('zyp_p3', 'upi', 'CFP3', v_today);
    ASSERT (SELECT NOT first_paid AND first_due - paid_total = 500 FROM public.riders WHERE user_id = d), 'but not without the code they took off';
    DELETE FROM public.payment_settings;
  END;

  -- live pages: every change adds one to the number of the rider it is about, and to the team's
  DECLARE v_a bigint; v_b bigint; v_team bigint;
  BEGIN
    INSERT INTO public.admins (user_id) VALUES (b) ON CONFLICT DO NOTHING;
    PERFORM set_config('request.jwt.sub', b::text, true), set_config('request.jwt.claims', json_build_object('sub', b)::text, true);
    v_team := public.change_count(true); v_b := public.change_count(false);
    PERFORM set_config('request.jwt.sub', a::text, true), set_config('request.jwt.claims', json_build_object('sub', a)::text, true);
    ASSERT public.change_count(true) = 0, 'a rider gets nothing about others';
    v_a := public.change_count(false);
    INSERT INTO public.payments (user_id, amount, purpose, method, paid_on, recorded_by) VALUES (a, 7, 'other', 'cash', current_date, 'live');
    ASSERT public.change_count(false) = v_a + 1, 'their own change';
    UPDATE public.payments SET removed_at = now() WHERE recorded_by = 'live';
    INSERT INTO storage.objects (id, bucket_id, name) VALUES (gen_random_uuid(), 'handover', a || '/x.jpg'), (gen_random_uuid(), 'rider-documents', a || '/y.jpg');
    ASSERT public.change_count(false) = v_a + 3, 'a removed line, and a handover photo';
    PERFORM set_config('request.jwt.sub', b::text, true), set_config('request.jwt.claims', json_build_object('sub', b)::text, true);
    ASSERT public.change_count(false) = v_b AND public.change_count(true) = v_team + 3, 'another rider hears nothing, the team everything';
    DELETE FROM public.admins WHERE user_id = b;
    PERFORM set_config('request.jwt.sub', '', true), set_config('request.jwt.claims', '', true);
  END;

  -- a password set after joining with Google
  PERFORM set_config('request.jwt.sub', a::text, true), set_config('request.jwt.claims', json_build_object('sub', a)::text, true);
  UPDATE auth.users SET encrypted_password = NULL WHERE id = a;
  ASSERT NOT public.has_password(), 'joined with Google';
  UPDATE auth.users SET encrypted_password = 'x' WHERE id = a;
  ASSERT public.has_password(), 'set one later';
  PERFORM set_config('request.jwt.sub', '', true), set_config('request.jwt.claims', '', true);
  ASSERT NOT public.has_password(), 'signed out';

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
    AND NOT has_function_privilege('anon', 'public.my_progress()', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.use_coupon(text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.has_password()', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.subscribe_again()', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.my_journey()', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.change_count(boolean)', 'EXECUTE')
    AND NOT has_table_privilege('authenticated', 'public.changes', 'SELECT')
    AND NOT has_function_privilege('anon', 'public.remove_my_coupon()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.delete_coupon(text)', 'EXECUTE')
    AND NOT has_table_privilege('authenticated', 'public.coupon_riders', 'SELECT')
    AND NOT has_function_privilege('authenticated', 'public.reopen_payment(uuid)', 'EXECUTE')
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
    AND NOT has_table_privilege('authenticated', 'public.cashfree_orders', 'SELECT')
    AND NOT has_table_privilege('service_role', 'public.cashfree_orders', 'UPDATE')
    AND NOT has_function_privilege('authenticated', 'public.rider_due(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.record_cashfree_payment(text, text, text, date)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.record_cashfree_refund(text, text, text, int, text, date)', 'EXECUTE')
    AND NOT has_table_privilege('authenticated', 'public.cashfree_refunds', 'SELECT')
    AND NOT has_function_privilege('authenticated', 'public.take_payment_help(text[])', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.phone_taken(text, uuid)', 'EXECUTE')
    AND has_function_privilege('anon', 'public.prices()', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.my_progress()', 'EXECUTE'), 'grants';
END $$;
ROLLBACK;
