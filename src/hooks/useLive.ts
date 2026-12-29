import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Runs `onChange` soon after something changes on the server: about the signed-in rider, or about anyone for the team.
 * shortcut: asks every 3 seconds while the page is on screen. Fine for some hundred open pages, use Supabase Realtime for more.
 */
export function useLive(on: boolean, onChange: () => void, team = false) {
  const latest = useRef(onChange);
  latest.current = onChange;

  useEffect(() => {
    if (!on) return;
    let seen: number | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;

    async function look() {
      clearTimeout(timer);
      if (!document.hidden) {
        const { data, error } = await supabase.rpc("change_count", { p_team: team });
        if (stopped) return;
        // Offline for a moment, or the server is being updated. The next look makes up for it.
        if (!error) {
          if (seen !== undefined && data !== seen) latest.current();
          seen = data;
        }
        clearTimeout(timer);
      }
      timer = setTimeout(() => void look(), 3000);
    }

    // Straight away when they come back to the page, for example from their UPI app.
    const back = () => !document.hidden && void look();
    void look();
    document.addEventListener("visibilitychange", back);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [on, team]);
}
