import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/** The same as in the database while nothing has been saved in /admin. Also shown until the real prices have loaded. */
export const DEFAULT_PRICES = { monthly: 5800, fee: 1000 };

const forText = (monthly: number, fee: number, gst: number) => ({
  monthly,
  gst, // 5, or 0 when the team has turned it off
  price: monthly.toLocaleString("en-IN"),
  fee: fee.toLocaleString("en-IN"),
  half: Math.ceil(monthly / 2).toLocaleString("en-IN"),
});

let latest = forText(DEFAULT_PRICES.monthly, DEFAULT_PRICES.fee, 0);
let asked: Promise<void> | undefined;

async function load() {
  const { data, error } = await supabase.rpc("prices").single();
  if (error) console.error("prices failed to load", error);
  else latest = forText(data.monthly_price, data.fee, data.gst_rate);
}

/** The prices the team set in /admin, ready to go into text: t("₹{price} a month", usePrices()). Asked once per visit. */
export function usePrices() {
  const [prices, setPrices] = useState(latest);
  useEffect(() => {
    void (asked ??= load()).then(() => setPrices(latest));
  }, []);
  return prices;
}
