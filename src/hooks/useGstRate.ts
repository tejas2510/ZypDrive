import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/** 18 when GST is on, 0 when the team has turned it off. Undefined until it is known. */
export function useGstRate(): number | undefined {
  const [rate, setRate] = useState<number>();
  useEffect(() => {
    supabase.rpc("gst_rate").then(({ data, error }) => {
      if (error) console.error("GST rate failed to load", error);
      else setRate(data);
    });
  }, []);
  return rate;
}
