// Supabase Edge Function: your university timetable for the Organiser.
// The browser can't read the Celcat feed itself (Aston's server doesn't allow
// other websites to), so this fetches it server-side and returns the events
// as JSON. Only a signed-in Organiser user can call it. The feed link is a
// private address, so it lives in the TIMETABLE_ICS_URL secret, never in code.
import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Ev = { id: string; start: string; end: string; title: string; type: string; where: string; kind: string };

// iCalendar text: long lines are folded onto continuation lines that start
// with a space, and , ; \ and newlines are backslash-escaped.
function parse(ics: string): Ev[] {
  const text = ics.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
  const unesc = (s = "") => s.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");
  const toIso = (v = "") => { // 20261201T090000Z or 20261201T090000 (local) or 20261201
    const m = v.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z?))?$/);
    if (!m) return "";
    return m[4] ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${m[7] ? "Z" : ""}` : `${m[1]}-${m[2]}-${m[3]}T00:00:00`;
  };
  const out: Ev[] = [];
  for (const block of text.split("BEGIN:VEVENT").slice(1)) {
    const f: Record<string, string> = {};
    for (const line of block.split("\n")) {
      const m = line.match(/^([A-Z-]+)(?:;[^:]*)?:(.*)$/);
      if (m && !(m[1] in f)) f[m[1]] = m[2];
    }
    if (f.STATUS === "CANCELLED") continue;
    // Celcat summaries look like "Module; Module; Lecture/Laboratory".
    const parts = [...new Set(unesc(f.SUMMARY).split(";").map((s) => s.trim()).filter(Boolean))];
    const type = parts.length > 1 ? parts[parts.length - 1] : "";
    const title = parts[0] || "Class"; // the module name
    const kind = /test|exam/i.test(type) ? "test" : /lab/i.test(type) ? "lab" : "lecture";
    const where = [...new Set(unesc(f.LOCATION).split(";").map((s) => s.replace(/\(via [^)]*\)/i, "").trim()).filter(Boolean))].join(", ");
    const start = toIso(f.DTSTART), end = toIso(f.DTEND) || start;
    if (start) out.push({ id: f.UID || start + title, start, end, title, type, where, kind });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });

  // Signed-in users only.
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user) return json({ error: "sign in first" }, 401);

  const feed = Deno.env.get("TIMETABLE_ICS_URL");
  if (!feed) return json({ error: "TIMETABLE_ICS_URL secret not set" }, 500);
  const res = await fetch(feed.replace(/^webcals?:/i, "https:"));
  if (!res.ok) return json({ error: `timetable feed returned ${res.status}` }, 502);
  return json({ events: parse(await res.text()), fetched: new Date().toISOString() });
});
