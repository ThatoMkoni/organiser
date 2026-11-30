// Supabase Edge Function: your university timetable for the Organiser.
// The browser can't read the Celcat feed itself (Aston's server doesn't allow
// other websites to), so this fetches it server-side and returns the events
// as JSON. Only a signed-in Organiser user can call it. The feed link is a
// private address, so it lives in the TIMETABLE_ICS_URL secret, never in code.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { fetchTimetable } from "../_shared/ics.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });

  // Signed-in users only.
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user) return json({ error: "sign in first" }, 401);

  const events = await fetchTimetable();
  if (!events) return json({ error: "timetable feed unavailable (is TIMETABLE_ICS_URL set?)" }, 502);
  return json({ events, fetched: new Date().toISOString() });
});
