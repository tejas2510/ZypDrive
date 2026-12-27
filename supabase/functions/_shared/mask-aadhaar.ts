// A 12-digit number, with or without spaces or dashes, that is not part of a longer one.
const AADHAAR = /(?<![0-9])[0-9]{4}[ -]?[0-9]{4}[ -]?([0-9]{4})(?![0-9])/g;

/** Hides all but the last 4 digits of any Aadhaar number in an ID check result. We must never keep the full number. */
export function maskAadhaar(value: unknown, key = ""): unknown {
  if (Array.isArray(value)) return value.map((v) => maskAadhaar(v, key));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskAadhaar(v, k)]));
  }
  if (typeof value === "number") return /^[0-9]{12}$/.test(String(value)) ? maskAadhaar(String(value), key) : value;
  // Links hold long random numbers, and an Indian phone number with its country code has 12 digits too.
  if (typeof value !== "string" || /^https?:/.test(value) || /phone/i.test(key)) return value;
  return value.replace(AADHAAR, "XXXX XXXX $1");
}
