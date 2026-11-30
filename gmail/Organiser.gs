// Organiser Gmail sync. Runs inside your own Google account (Google Apps
// Script), so no Gmail password or Google token ever leaves Google. Three
// times a day it finds recent recruitment emails and sends them to the
// Organiser's "mail" function, which works out what each one means (a new
// online test and its deadline, an interview, a rejection) and shows it on
// Today for you to add. Only what it found is stored, not the emails.
//
// Setup (once):
//   1. script.google.com > New project, paste this file in.
//   2. Project Settings > Script properties > add MAIL_SECRET (from the laptop).
//   3. Run "setup" once and allow access when Google asks.
// "backfill" sends the last 3 weeks once; "sync" is what the schedule runs.

const ENDPOINT = "https://ybquloeeqtrvqwqsqdpy.supabase.co/functions/v1/mail";
const HOURS = [7, 12, 18]; // roughly when it runs each day (Google picks the minute)

// Only likely recruitment emails are sent: not your sent mail, chats, social or promotions.
const QUERY = "-in:sent -in:chats -category:social -category:promotions " +
  "(application OR applying OR applied OR assessment OR interview OR hirevue OR candidate OR " +
  "\"next stage\" OR \"next step\" OR offer OR unfortunately OR regret OR shortlisted OR graduate)";

function setup() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  HOURS.forEach((h) => ScriptApp.newTrigger("sync").timeBased().atHour(h).everyDays(1).inTimezone("Europe/London").create());
  sync();
}

function sync() { send_("newer_than:2d " + QUERY); }
function backfill() { send_("newer_than:21d " + QUERY); }

function send_(query) {
  const secret = PropertiesService.getScriptProperties().getProperty("MAIL_SECRET");
  if (!secret) throw new Error("Add MAIL_SECRET in Project Settings > Script properties first.");
  const messages = [];
  GmailApp.search(query, 0, 100).forEach((thread) => thread.getMessages().forEach((m) => {
    const from = m.getFrom(); // "Name <address>" or just the address
    const addr = (from.match(/<([^>]+)>/) || [, from])[1].trim();
    messages.push({
      id: m.getId(), thread: thread.getId(), from: addr, name: from.replace(/<[^>]*>/, "").replace(/"/g, "").trim(),
      subject: m.getSubject(), date: m.getDate().toISOString(), body: m.getPlainBody().slice(0, 6000),
    });
  }));
  for (let i = 0; i < messages.length; i += 50) {
    const res = UrlFetchApp.fetch(ENDPOINT, {
      method: "post", contentType: "application/json", headers: { "x-mail-secret": secret },
      payload: JSON.stringify({ messages: messages.slice(i, i + 50) }), muteHttpExceptions: true,
    });
    console.log(res.getResponseCode() + " " + res.getContentText());
  }
  if (!messages.length) { // still tell the Organiser it checked, so Settings shows the time
    UrlFetchApp.fetch(ENDPOINT, { method: "post", contentType: "application/json", headers: { "x-mail-secret": secret }, payload: JSON.stringify({ messages: [] }), muteHttpExceptions: true });
  }
}
