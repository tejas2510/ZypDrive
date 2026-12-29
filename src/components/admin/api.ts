import { supabase } from "@/integrations/supabase/client";

export async function call<T>(body: { action: string } & Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>("admin", { body });
  if (error) {
    const response = (error as { context?: unknown }).context;
    const detail = response instanceof Response ? await response.json().catch(() => null) : null;
    throw new Error(detail?.error ?? "Could not reach the server.");
  }
  return data as T;
}

/** Why a saved payment went out without its invoice, if it should have had one. */
export const noInvoice = (result?: string) =>
  ({
    no_details: "No invoice was sent. Add your business details under Prices and payment, then press Invoice on the payment.",
    failed: "The invoice could not be made. Press Invoice on the payment to try again.",
  })[result ?? ""];
