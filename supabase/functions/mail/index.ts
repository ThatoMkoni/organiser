// Supabase Edge Function: receives recent recruitment emails from the Google
// Apps Script that runs in your Gmail (gmail/Organiser.gs), works out what each
// one means for your applications, and stores the result for you to apply or
// dismiss in the app. Email bodies are read here and then discarded.
//
// Called with the MAIL_SECRET header; results belong to MAIL_USER_ID.
// POST { messages: Mail[], dry?: true }  ->  { received, found, added, events? }
import { createClient } from "jsr:@supabase/supabase-js@2";
import { classify, type App, type Mail } from "../_shared/mail.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// Compare secrets without leaking how much of the guess was right.
function same(a: string, b: string) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const secret = Deno.env.get("MAIL_SECRET"), userId = Deno.env.get("MAIL_USER_ID");
  if (!secret || !userId) return json({ error: "not set up" }, 500);
  if (!same(req.headers.get("x-mail-secret") || "", secret)) return json({ error: "not allowed" }, 401);

  let input: { messages?: unknown; dry?: unknown };
  try { input = await req.json(); } catch { return json({ error: "bad JSON" }, 400); }
  if (!Array.isArray(input.messages) || input.messages.length > 200) return json({ error: "messages: array of up to 200" }, 400);
  const messages: Mail[] = input.messages.map((m) => ({
    id: text(m?.id, 64), thread: text(m?.thread, 64), from: text(m?.from, 200), name: text(m?.name, 200),
    subject: text(m?.subject, 500), date: text(m?.date, 40), body: text(m?.body, 8000),
  })).filter((m) => /^[\w-]{6,64}$/.test(m.id) && !isNaN(Date.parse(m.date)));

  // deno-lint-ignore no-explicit-any
  const admin = createClient<any>(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: rows, error } = await admin.from("apps").select("id, data").eq("user_id", userId);
  if (error) return json({ error: error.message }, 500);
  const apps: App[] = (rows || []).map((r) => ({ id: r.id, ...r.data }));

  const found = messages.flatMap((m) => {
    const e = classify(m, apps);
    return e ? [{ id: m.id, e }] : [];
  });
  if (input.dry === true) return json({ received: messages.length, found: found.length, events: found });

  // New ones only: an email you already applied or dismissed is never re-added.
  let added = 0;
  if (found.length) {
    const { data, error } = await admin.from("mail")
      .upsert(found.map(({ id, e }) => ({ user_id: userId, id, data: { ...e, status: "new" } })), { onConflict: "user_id,id", ignoreDuplicates: true })
      .select("id");
    if (error) return json({ error: error.message }, 500);
    added = data?.length ?? 0;
  }
  await admin.from("mail").upsert({ user_id: userId, id: "_status", data: { checked: new Date().toISOString(), scanned: messages.length } }, { onConflict: "user_id,id" });
  return json({ received: messages.length, found: found.length, added });
});
