/** Asks Cloudflare Turnstile whether a person sent this form. Always true until TURNSTILE_SECRET is set on the server. */
export async function isHuman(token: unknown): Promise<boolean> {
  const secret = Deno.env.get("TURNSTILE_SECRET");
  if (!secret) return true;
  if (typeof token !== "string" || !token) return false;
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret, response: token }),
    signal: AbortSignal.timeout(10_000),
  });
  return (await res.json()).success === true;
}
