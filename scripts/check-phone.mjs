// Checks how typed mobile numbers are read. Run it with `npm run check:phone`: no error means it passed.
import assert from "node:assert/strict";
import { COUNTRIES, fullNumber, looksLikePhone, prettyPhone } from "../src/lib/phone.ts";

for (const typed of ["9876543210", "98765 43210", "09876543210", "+91 98765-43210", "919876543210"]) assert.equal(fullNumber("IN", typed), "+919876543210", typed);
// Starts with 91 without being the country code.
assert.equal(fullNumber("IN", "9198765432"), "+919198765432");
for (const typed of ["", "98765", "1234567890", "98765432101", "+1 202 555 0123"]) assert.equal(fullNumber("IN", typed), null, typed);

assert.equal(fullNumber("AE", "050 123 4567"), "+971501234567");
assert.equal(fullNumber("US", "+1 202 555 0123"), "+12025550123");
assert.equal(fullNumber("NP", "12345"), null);
assert.equal(fullNumber("GB", "1234567890123456"), null);

for (const typed of ["", "98765", "+91 98765-43210", "(050) 123.4567"]) assert.ok(looksLikePhone(typed), typed);
for (const typed of ["a", "98r", "98765@", "asha@example.com"]) assert.ok(!looksLikePhone(typed), typed);

assert.equal(prettyPhone("919876543210"), "+91 98765 43210");
assert.equal(prettyPhone("+971501234567"), "+971501234567");
assert.equal(prettyPhone("asha@example.com"), "asha@example.com");

assert.equal(COUNTRIES[0].id, "IN");
assert.equal(new Set(COUNTRIES.map((c) => c.id)).size, COUNTRIES.length, "a country is listed twice");
assert.ok(COUNTRIES.every((c) => /^[A-Z]{2}$/.test(c.id) && /^[1-9]\d{0,3}$/.test(c.code)));
console.log("Mobile numbers are read correctly.");
