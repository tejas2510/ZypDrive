// Run with: deno test supabase/functions/_shared/mask-aadhaar.test.ts
import { maskAadhaar } from "./mask-aadhaar.ts";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
};

Deno.test("hides Aadhaar numbers wherever they are", () => {
  same(maskAadhaar({ id_verifications: [{ document_number: "123412341234" }] }), { id_verifications: [{ document_number: "XXXX XXXX 1234" }] });
  same(maskAadhaar("1234 5678 9012"), "XXXX XXXX 9012");
  same(maskAadhaar("No. 1234-5678-9012, Udupi"), "No. XXXX XXXX 9012, Udupi");
  same(maskAadhaar({ personal_number: 123456789012 }), { personal_number: "XXXX XXXX 9012" });
});

Deno.test("leaves everything else alone", () => {
  for (const v of ["KA20 20190001234", "KA2020190001234", "1234567890123456", "576101", "2026-12-28T10:00:00Z", "https://x.test/123412341234", 43762, null, true]) {
    same(maskAadhaar(v), v);
  }
  same(maskAadhaar({ phone: "919845000001" }), { phone: "919845000001" });
});
