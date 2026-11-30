// Parse a university iCalendar (Celcat) feed into simple events.
// Shared by the timetable and notify functions.
export type Ev = { id: string; start: string; end: string; title: string; type: string; where: string; kind: string; details: string };

// iCalendar text: long lines are folded onto continuation lines that start
// with a space, and , ; \ and newlines are backslash-escaped.
export function parse(ics: string): Ev[] {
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
    // The event's notes as Celcat writes them (module, type, lecturer, ids), shown in the app's event sheet.
    const details = unesc(f.DESCRIPTION).split("\n").map((s) => s.trim()).filter(Boolean).join("\n").slice(0, 600);
    if (start) out.push({ id: f.UID || start + title, start, end, title, type, where, kind, details });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

export async function fetchTimetable(): Promise<Ev[] | null> {
  const feed = Deno.env.get("TIMETABLE_ICS_URL");
  if (!feed) return null;
  const res = await fetch(feed.replace(/^webcals?:/i, "https:"));
  return res.ok ? parse(await res.text()) : null;
}
