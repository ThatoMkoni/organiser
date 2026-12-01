// Reads one recruitment email and works out what it means for an application:
// an invitation to the next stage (with its deadline), a rejection, an expiry,
// a confirmation that a step was submitted, or a new application. Plain rules,
// tuned on real graduate-scheme emails (Workday, Amberjack, HireVue, iCIMS…).
// Returns null for anything else (newsletters, tips, job alerts).

export type Mail = { id: string; thread?: string; from: string; name?: string; subject: string; date: string; body: string };
export type App = { id: string; company: string; stage?: string; outcome?: string; updated?: string };
export type Kind = "started" | "applied" | "review" | "test" | "video" | "phone" | "ac" | "final" | "offer" | "rejected" | "expired" | "done";
export type MailEvent = {
  kind: Kind; label: string; company: string; appId: string | null;
  due: string; time: string; subject: string; from: string; date: string; link: string;
};

const LABEL: Record<Kind, string> = {
  started: "Finish application", applied: "Application received", review: "Passed first review", test: "Online assessment", video: "Video interview", phone: "Phone interview",
  ac: "Assessment centre", final: "Final interview", offer: "Offer", rejected: "Rejected", expired: "Expired", done: "Step submitted",
};

// Newsletters and careers sites that talk about applications but aren't one.
const NOISE = /piling up|we've got you|newsletter|webinar|\btips\b|\bprep\b|development report|feedback report|job alert|new jobs|internships \+|free interview|events? (this|next) week|\breport\b|you would be a great fit|is hiring|follow us|feedback on your application/i;
// Applicant-tracking systems: the company is in the sender name or address, not the domain.
const ATS = /myworkday|ambertrack|groupgti|icims|smartrecruiters|hirevue|pinpoint|networx|cappassessments|shl\.com|successfactors|greenhouse|lever\.co|oleeo|tal\.net|eightfold|avature|taleo|beamery|workablemail|teamtailor/i;

const REJECT = /regret to (inform|let you know|advise)|not (be )?(progress|proceed|mov)ing (forward|further|your application)|decided not to (progress|proceed|move)|will not be (progress|proceed|mov)ing|(have|has) not been successful|were not successful|unsuccessful on this occasion|not able to (progress|offer|take your application)|unable to (progress|offer|move forward)|other candidates whose|decided to pursue other|position (is|has) no longer|no longer (available|recruiting|accepting)|(role|position|vacancy) has (now )?been filled|(role|position|vacancy) has (now )?closed/i;
const EXPIRED = /(we've|we have) (now )?closed your application|application (has been|was) (closed|withdrawn) as|invitation has expired|deadline (has )?passed and/i;
const OFFER = /pleased to offer you|offer of employment|delighted to (make|offer) you (an|the) offer|conditional offer/i;
const DONE = /thank you for (submitting|completing)|thanks for (submitting|completing)|submission (received|confirmed)|you('ve| have) (successfully )?(completed|submitted) (your|the)/i;
// An application you started but haven't submitted (often with a closing date).
const STARTED = /you (have )?started an application|application draft|draft application|incomplete application|complete and submit your application|(not yet|haven't( yet)?) (completed|submitted) your application/i;
const APPLIED = /thank you for (your )?appl(ying|ication)|thanks for applying|application (received|submitted)|received your application|(delighted|pleased) you('ve| have) applied|starting an application|thank you for your interest in|taken into (careful )?consideration/i;
const STAGES: [Kind, RegExp][] = [
  ["ac", /assessment cent(re|er)|assessment day|in-person assessment/i],
  ["final", /final (stage )?interview|final round/i],
  ["video", /hirevue|video interview|invited to interview|interview with|recorded interview|one-way interview/i],
  ["phone", /telephone interview|phone (interview|call)|call with a recruiter/i],
  ["test", /online assessment|online test|candidate assessment|immersive assessment|job insight|complete (your|the) assessment|digital assessments?|psychometric|situational judg|game-based|numerical reasoning|verbal reasoning|invite to .*assessment|assessment invitation/i],
];
const INVITE = /invit|next step|next stage|complete|shortlisted|progress/i;
// Through the first sift, now with the hiring team: progress, but nothing to do yet.
// Such emails often describe later steps ("we may invite you to an assessment"), so
// this wins over those unless the email asks you to complete something now.
const REVIEW = /passed (our|the) [\w’' ]{0,30}?(initial|first) (review|screen\w*|sift)|(passed|forwarded|shared|sent) (on)?to (the|our) hiring (team|manager)|being reviewed by (the|our) hiring (team|manager)/i;
const ACT_NOW = /please complete|complete (your|the|this) |within \d+ (calendar |working |business )?days/i;

const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20 };
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const ukParts = (d: Date) => Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
  .formatToParts(d).map((p) => [p.type, p.value]));
const isoUK = (d: Date) => { const p = ukParts(d); return `${p.year}-${p.month}-${p.day}`; };
const addDays = (iso: string, n: number, business = false) => {
  const d = new Date(iso + "T12:00:00Z");
  if (!business) d.setUTCDate(d.getUTCDate() + n);
  else for (let left = n; left > 0;) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() % 6) left--; }
  return d.toISOString().slice(0, 10);
};

// When it's due: an explicit date ("by 4 December", "deadline: 04/12/2026") wins;
// otherwise "you have 5 calendar days" counts from when the email arrived.
export function deadline(text: string, sent: Date, relative = true): { due: string; time: string } {
  const sentIso = isoUK(sent);
  const t = text.replace(/\s+/g, " ");
  const explicit: string[] = [];
  const near = /(by|before|until|deadline|clos(es?|ing)|expires?|no later than|due)[^.]{0,40}?/i;
  for (const m of t.matchAll(/(\d{1,2})(?:st|nd|rd|th)? (?:of )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,? ?(\d{4})?/gi)) {
    if (!near.test(t.slice(Math.max(0, m.index! - 50), m.index))) continue;
    const mo = MONTHS.indexOf(m[2].toLowerCase()) + 1, day = +m[1];
    let yr = m[3] ? +m[3] : +sentIso.slice(0, 4);
    if (!m[3] && `${yr}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}` < sentIso) yr++;
    explicit.push(`${yr}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  }
  for (const m of t.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) {
    if (!near.test(t.slice(Math.max(0, m.index! - 50), m.index))) continue;
    explicit.push(`${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`);
  }
  const future = explicit.filter((d) => d >= sentIso && d <= addDays(sentIso, 120)).sort();
  if (future.length) return { due: future[0], time: "" };

  // "5 calendar days", "up to 10 days", "within 7 days": take the longest real limit.
  if (!relative) return { due: "", time: "" };
  let best = 0, business = false;
  for (const s of t.split(/(?<=[.!?|])\s/)) {
    if (!/complete|deadline|expire|submit|have|within|up to|from (the time|today|receiving)/i.test(s)) continue;
    for (const m of s.matchAll(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|fifteen|twenty) (calendar |working |business )?days?\b/gi)) {
      const n = NUM[m[1].toLowerCase()] ?? +m[1];
      if (n > 0 && n <= 21 && n > best) { best = n; business = /working|business/i.test(m[2] || ""); }
    }
  }
  if (!best) return { due: "", time: "" };
  const exact = /exactly|specific time|from the time/i.test(t);
  const p = ukParts(sent);
  return { due: addDays(sentIso, best, business), time: exact ? `${p.hour}:${p.minute}` : "" };
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const STOP = /\b(group|plc|ltd|limited|llp|uk|the|banking|holdings|international|technologies|technology|company|co|inc)\b/g;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Which application is this about? Short names (EY, Arm, FCA) must match a
// whole word in the subject or sender; longer ones may match the body too.
export function matchApp(m: Mail, apps: App[]): App | null {
  const head = norm(`${m.subject} ${m.name || ""} ${m.from.replace(/[@.+_-]/g, " ")}`);
  const body = norm(m.body.slice(0, 1500));
  const hits = apps.filter((a) => {
    const name = norm(a.company || "").replace(STOP, " ").replace(/[^a-z0-9& ]/g, " ").trim();
    if (!name) return false;
    const re = new RegExp(`\\b${esc(name).replace(/\s+/g, "\\s*")}\\b`);
    const first = name.split(/\s+/)[0];
    const reFirst = first.length >= 4 ? new RegExp(`\\b${esc(first)}\\b`) : null;
    return re.test(head) || (name.length >= 4 && re.test(body)) || (reFirst && (reFirst.test(head) || reFirst.test(body)));
  });
  // Several (e.g. two Amazon roles): prefer one still in progress, then the most recent.
  const rank = (a: App) => ((a.outcome || "active") === "active" ? "1" : "0") + (a.updated || "");
  return hits.sort((a, b) => rank(b).localeCompare(rank(a)))[0] || null;
}

// Best guess at the company name for an application we don't know yet.
function guessCompany(m: Mail): string {
  const s = m.subject.match(/(?:applying to|application (?:with|to|at)|applied (?:to|for)|interview with|position at|role at|at)\s+([A-Z][\w&'’.-]*(?:\s+[A-Z&][\w&'’.-]*){0,3})/);
  if (s) return s[1].replace(/[.!]$/, "").trim();
  const name = (m.name || "").replace(/\b(recruit\w*|careers?|talent( acquisition)?( team)?|early careers|student recruitment|hr|workdayhr|no-?reply|notifications?|team)\b/gi, "").trim();
  if (name.length >= 2) return name;
  const [local, domain = ""] = m.from.toLowerCase().split("@");
  const root = ATS.test(domain) ? local.split(/[+.]/)[0] : domain.split(".").slice(-3, -2)[0] || domain.split(".")[0];
  return root.replace(/(early)?careers|recruitment|noreply|no-reply|donotreply|jobs/g, "").replace(/^\w/, (c) => c.toUpperCase()) || "";
}

export function classify(m: Mail, apps: App[]): MailEvent | null {
  const subject = m.subject || "", text = `${subject}\n${m.body || ""}`;
  if (NOISE.test(subject)) return null;
  let kind: Kind | null = null;
  if (REJECT.test(text)) kind = "rejected";
  else if (EXPIRED.test(text)) kind = "expired";
  else if (OFFER.test(text)) kind = "offer";
  else if (DONE.test(subject)) kind = "done";
  else if (STARTED.test(text)) kind = "started";
  else kind = STAGES.find(([, re]) => re.test(subject))?.[0] ?? null;
  if (!kind) { // a generic subject ("Your application", "Next steps"): look at the start of the email
    const start = (m.body || "").slice(0, 1200);
    if (REVIEW.test(text) && !ACT_NOW.test(start)) kind = "review";
    if (!kind && INVITE.test(start)) kind = STAGES.find(([, re]) => re.test(start))?.[0] ?? null;
    if (!kind && APPLIED.test(text)) kind = "applied";
  }
  if (!kind) return null;
  const app = matchApp(m, apps);
  const sent = new Date(m.date);
  const { due, time } = kind === "started" ? deadline(m.body || "", sent, false)
    : ["test", "video", "phone", "ac", "final"].includes(kind) ? deadline(m.body || "", sent, !/reminder|don't forget|still time/i.test(subject)) : { due: "", time: "" };
  return {
    kind, label: LABEL[kind], company: app ? app.company : guessCompany(m), appId: app ? app.id : null,
    due, time, subject: subject.slice(0, 200), from: m.from, date: sent.toISOString(),
    link: `https://mail.google.com/mail/#all/${m.thread || m.id}`,
  };
}
