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
