let settings: Promise<{ google: boolean; phone: boolean }> | undefined;

/** Which ways to sign in are switched on at the server, besides email. */
export const loginSettings = () =>
  (settings ??= fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/settings`, {
    headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
  })
    .then((r) => r.json())
    // Without phone_autoconfirm the server would want to send a code by SMS, and it cannot.
    .then((s) => ({ google: s?.external?.google === true, phone: s?.external?.phone === true && s?.phone_autoconfirm === true }))
    .catch((e) => {
      console.error("login settings failed to load", e);
      settings = undefined;
      return { google: false, phone: false };
    }));
