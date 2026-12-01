// Organiser Gmail sync. Runs inside your own Google account (Google Apps
// Script), so no Gmail password or Google token ever leaves Google. Five
// times a day it finds recent recruitment emails and sends them to the
// Organiser's "mail" function, which works out what each one means (a new
// online test and its deadline, an interview, a rejection) and shows it on
// Today for you to add. Only what it found is stored, not the emails.
//
// READ-ONLY: it uses the Gmail API with the gmail.readonly permission (see
// appsscript.json), so it cannot send, change, label or delete any email.
//
// Setup (once):
//   1. Project Settings: tick "Show appsscript.json", then paste appsscript.json.
//   2. Services (+): add "Gmail API".
//   3. Project Settings > Script properties: add MAIL_SECRET (from the laptop).
//   4. Run "setup" once and allow access when Google asks.
// "backfill" sends the last 3 weeks once; "sync" is what the schedule runs.

const ENDPOINT = "https://ybquloeeqtrvqwqsqdpy.supabase.co/functions/v1/mail";
// Each run starts some time in that hour (Google picks the minute). 10 and 21 follow
// the busiest times for these emails (9-10 in the morning, 20-21 in the evening).
const HOURS = [7, 10, 12, 18, 21];

// Only likely recruitment emails are sent: not your sent mail, chats, social or promotions.
const QUERY = "-in:sent -in:chats -category:social -category:promotions " +
  "(application OR applying OR applied OR assessment OR interview OR hirevue OR candidate OR " +
  "\"next stage\" OR \"next step\" OR offer OR unfortunately OR regret OR shortlisted OR graduate)";

function setup() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  HOURS.forEach((h) => ScriptApp.newTrigger("sync").timeBased().atHour(h).everyDays(1).inTimezone("Europe/London").create());
  sync();
}

function sync() { send_("newer_than:2d " + QUERY, false); }
// Long, so it can stop after ~5 minutes (Google's limit is 6). Run it again and
// it carries on from where it stopped.
function backfill() { send_("newer_than:21d " + QUERY, true); }

// Decode a Gmail API body part (base64url) to text.
// Apps Script's Gmail service usually returns the bytes already decoded (an
// array); the raw API returns base64url text. Handle both, and never let one
// odd email stop the run.
function decode_(data) {
  if (!data) return "";
  try {
    if (Array.isArray(data)) return Utilities.newBlob(data).getDataAsString("UTF-8");
    const s = String(data).replace(/-/g, "+").replace(/_/g, "/");
    return Utilities.newBlob(Utilities.base64Decode(s + "===".slice((s.length + 3) % 4))).getDataAsString("UTF-8");
  } catch (e) {
    return "";
  }
}
// The plain-text body, or the HTML one with tags removed if there's no plain text.
function bodyOf_(part) {
  let plain = "", html = "";
  (function walk(p) {
    if (!p) return;
    if (p.mimeType === "text/plain" && !plain) plain = decode_(p.body && p.body.data);
    else if (p.mimeType === "text/html" && !html) html = decode_(p.body && p.body.data);
    (p.parts || []).forEach(walk);
  })(part);
  return plain || html.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
}

function send_(query, resume) {
  const started = Date.now(), props = PropertiesService.getScriptProperties();
  const seen = new Set(resume ? JSON.parse(props.getProperty("BACKFILL_SEEN") || "[]") : []);
  const secret = PropertiesService.getScriptProperties().getProperty("MAIL_SECRET") ||
    (typeof MAIL_SECRET_ === "string" ? MAIL_SECRET_ : "");
  if (!secret) throw new Error("Add MAIL_SECRET in Project Settings > Script properties first.");
  const post = (batch) => {
    const res = UrlFetchApp.fetch(ENDPOINT, {
      method: "post", contentType: "application/json", headers: { "x-mail-secret": secret },
      payload: JSON.stringify({ messages: batch }), muteHttpExceptions: true,
    });
    console.log(res.getResponseCode() + " " + res.getContentText());
  };
  const all = (Gmail.Users.Messages.list("me", { q: query, maxResults: 150 }).messages || []).map((m) => m.id);
  let ids = all.filter((id) => !seen.has(id));
  if (resume && all.length && !ids.length) { seen.clear(); ids = all; } // finished last time: start a fresh pass
  if (!ids.length) return post([]); // still tell the Organiser it checked, so Settings shows the time
  // Gmail allows only so many reads a minute: go steadily, back off when told
  // to, and send every 20 so a long run that stops part-way still saves its work.
  let batch = [], stopped = false;
  const flush = () => { if (batch.length) post(batch); batch.forEach((x) => seen.add(x.id)); batch = []; if (resume) props.setProperty("BACKFILL_SEEN", JSON.stringify([...seen].slice(-400))); };
  ids.some((id) => {
    if (Date.now() - started > 5 * 60 * 1000) { stopped = true; return true; }
    const m = getWithRetry_(id);
    Utilities.sleep(250);
    if (!m) return false;
    const header = (n) => ((m.payload.headers || []).find((x) => x.name.toLowerCase() === n) || {}).value || "";
    const from = header("from"); // "Name <address>" or just the address
    batch.push({
      id: m.id, thread: m.threadId, from: (from.match(/<([^>]+)>/) || [, from])[1].trim(),
      name: from.replace(/<[^>]*>/, "").replace(/"/g, "").trim(), subject: header("subject"),
      date: new Date(Number(m.internalDate)).toISOString(), body: bodyOf_(m.payload).slice(0, 6000),
    });
    if (batch.length === 20) flush();
    return false;
  });
  flush();
  console.log(stopped ? "Stopped to stay within Google's time limit: run backfill again to continue." : "All done.");
}

function getWithRetry_(id) {
  for (let wait = 2000; ; wait *= 2) {
    try { return Gmail.Users.Messages.get("me", id, { format: "full" }); }
    catch (e) {
      if (!/quota|rate|limit/i.test(String(e)) || wait > 32000) { console.log("Skipped " + id + ": " + e); return null; }
      Utilities.sleep(wait);
    }
  }
}
