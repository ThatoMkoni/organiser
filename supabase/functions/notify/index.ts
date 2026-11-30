// Supabase Edge Function: daily deadline reminders as phone notifications.
// Called once a day by a pg_cron job (with the CRON_SECRET header) for every
// user, or from the app's "Send Test" button (with the user's sign-in) for
// just that user. Sends one notification listing what's overdue or due in
// the next 3 days: application dates, tasks and university tests.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { fetchTimetable } from "../_shared/ics.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const SOON = 3; // days ahead that count as urgent, same as the app

// Dates in UK time, as YYYY-MM-DD.
const ukDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
// Plain-word dates: "Today", "Tomorrow", "Wed 2 Dec", "Overdue since Mon 30 Nov".
const dayName = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const when = (n: number, iso: string) => (n < 0 ? `Overdue since ${dayName(iso)}` : n === 0 ? "Today" : n === 1 ? "Tomorrow" : dayName(iso));
const due = (n: number, iso: string) => (n < 0 ? `Overdue since ${dayName(iso)}` : n === 0 ? "Due today" : n === 1 ? "Due tomorrow" : `Due ${dayName(iso)}`);

// One thing that needs doing: n = days from today (negative = overdue).
type Item = { n: number; date: string; head: string };

// deno-lint-ignore no-explicit-any
async function itemsFor(admin: SupabaseClient<any>, userId: string, tests: Item[]): Promise<Item[]> {
  const today = ukDate(new Date());
  const items: Item[] = [...tests];
  const { data: apps } = await admin.from("apps").select("data").eq("user_id", userId);
  for (const { data: a } of apps || []) {
    if ((a.outcome || "active") !== "active" || !/^\d{4}-\d\d-\d\d$/.test(a.next || "")) continue;
    const n = daysBetween(today, a.next);
    if (n <= SOON) items.push({ n, date: a.next, head: `${a.company} · ${a.nextNote || "next step"}` });
  }
  // Invitations found in Gmail that you haven't added yet: exactly the kind of
  // deadline that gets missed, so they count too.
  const { data: mail } = await admin.from("mail").select("id, data").eq("user_id", userId);
  const nextOf = new Map((apps || []).map((r: { data: { company?: string; next?: string } }) => [String(r.data.company || "").toLowerCase(), r.data.next]));
  for (const { id, data: e } of mail || []) {
    if (id === "_status" || e.status !== "new" || !["started", "test", "video", "phone", "ac", "final"].includes(e.kind) || !/^\d{4}-\d\d-\d\d$/.test(e.due || "")) continue;
    if (nextOf.get(String(e.company || "").toLowerCase()) === e.due) continue; // already on the application
    const n = daysBetween(today, e.due);
    if (n >= 0 && n <= SOON) items.push({ n, date: e.due, head: `${e.company} · ${e.label}${e.time ? " by " + e.time : ""} (from Gmail)` });
  }
  const { data: tasks } = await admin.from("tasks").select("data").eq("user_id", userId);
  for (const { data: t } of tasks || []) {
    if (t.col === "done" || !/^\d{4}-\d\d-\d\d$/.test(t.due || "")) continue;
    const n = daysBetween(today, t.due);
    if (n <= SOON) items.push({ n, date: t.due, head: t.title });
  }
  return items.sort((a, b) => a.n - b.n);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = Deno.env.get("SUPABASE_URL")!;
  // deno-lint-ignore no-explicit-any
  const admin = createClient<any>(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  // Who is this for? The daily job (secret header) means everyone; a signed-in
  // user means a test for just them.
  let userIds: string[] = [], test = false;
  const cronSecret = Deno.env.get("CRON_SECRET");
  if (cronSecret && req.headers.get("x-cron-secret") === cronSecret) {
    const { data } = await admin.from("push_subs").select("user_id");
    userIds = [...new Set((data || []).map((r) => r.user_id as string))];
  } else {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data, error } = await createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!).auth.getUser(token);
    if (error || !data.user) return json({ error: "not allowed" }, 401);
    userIds = [data.user.id];
    test = true;
  }

  // Apple rejects placeholder contacts, so use the app's own address.
  webpush.setVapidDetails("https://thatomkoni.github.io/organiser/", Deno.env.get("VAPID_PUBLIC_KEY")!, Deno.env.get("VAPID_PRIVATE_KEY")!);

  // University tests from the timetable feed (one feed for this Organiser).
  const today = ukDate(new Date());
  const tests: Item[] = [];
  for (const e of (await fetchTimetable()) || []) {
    if (e.kind !== "test") continue;
    const date = ukDate(new Date(e.start));
    const n = daysBetween(today, date);
    if (n >= 0 && n <= SOON) {
      const time = new Date(e.start).toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });
      tests.push({ n, date, head: `${e.title} test · ${time}${e.where ? ", " + e.where : ""}` });
    }
  }

  let sent = 0, removed = 0;
  const errors: string[] = [];
  for (const userId of userIds) {
    const items = await itemsFor(admin, userId, tests);
    if (!items.length && !test) continue; // nothing urgent: stay quiet
    // Like Reminders: the most urgent thing is the title, when it's due is the
    // first line, then anything else coming up, soonest first.
    const [top, ...rest] = items;
    const shown = rest.slice(0, 3);
    const payload = JSON.stringify({
      title: top ? top.head : "Daily Reminders Are On",
      body: top
        ? [due(top.n, top.date), ...shown.map((i) => `${when(i.n, i.date)} · ${i.head}`),
          ...(rest.length > shown.length ? [`${rest.length - shown.length} more in Organiser`] : [])].join("\n")
        : `You'll get one each morning when something is due within ${SOON} days.`,
      url: "./",
    });
    const { data: subs } = await admin.from("push_subs").select("endpoint, sub").eq("user_id", userId);
    for (const s of subs || []) {
      try {
        await webpush.sendNotification(s.sub, payload, { TTL: 12 * 3600 });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        errors.push(`${code ?? "?"} ${String((e as { body?: string }).body ?? (e as Error).message).slice(0, 200)}`);
        if (code === 404 || code === 410) { // the phone dropped this subscription
          await admin.from("push_subs").delete().eq("user_id", userId).eq("endpoint", s.endpoint);
          removed++;
        }
      }
    }
  }
  return json({ users: userIds.length, sent, removed, errors });
});
