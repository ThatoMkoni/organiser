# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(A home-screen web app, PWA: installed on iPhone via Safari "Add to Home Screen" and used in Zen, which is based on Firefox, on a Linux laptop.)

## Users

One person: a final-year (4th-year) Electrical & Electronic Engineering student in the UK. They are running graduate job applications, a final year project (FYP) and taught modules at the same time.

They use it in three situations, all confirmed:

- **Quick checks on iPhone:** a few seconds between lectures to see what's due and what's next today.
- **Planning on the laptop:** longer sessions to update applications, move tasks and plan the week.
- **From the morning notification:** they tap it and act on what it says.

## Product Purpose

One place to see what needs doing and when, so no deadline gets missed: online assessments, application steps, coursework, tests and classes. Success means nothing is missed because it was buried in email or spread across apps. Expired assessments in October and November happened because invitations were missed in Gmail.

## Positioning

A personal organiser for one student. It joins the graduate application pipeline, the task board and the live university timetable into a single "what's next" view, and sends a daily reminder.

## Operating Context

- **Applications:** graduate schemes tracked by stage, from Submitted through Online Tests, Video Interview and Assessment Centre to Offer, with an outcome (In Progress, Offer, Rejected, Withdrawn, Expired). Each has a portal link and an email link.
- **Tasks:** a kanban board (Backlog, To Do, Doing, Done) with categories: Applications, University, FYP, Personal, Other. Application next steps and upcoming university tests appear on it automatically.
- **Week:** the live Aston University Celcat timetable, synced through a Supabase function, plus the user's own weekly blocks.
- **Notifications:** a morning push notification at 07:30 UTC. It is sent only when something is overdue or due within 3 days.

## Capabilities and Constraints

- Static site on GitHub Pages: plain HTML, CSS and JavaScript in a single `index.html`, plus `store.js` and `sw.js`. There is no build step.
- Supabase handles sign-in, the database (`apps`, `tasks`, `slots`, `push_subs`) and the Edge Functions (`timetable`, `notify`).
- Offline support comes from the service worker plus a copy of the data saved on the device.
- Must work equally well on a phone (touch, including press-and-hold drag) and a laptop (mouse and keyboard).
- Opening the app lands on a **Today** view: what's overdue, what's due soon and today's classes. Applications, Tasks and Week are one tap away.

## Brand Commitments

The user asked for the app to feel like Apple's own apps: native iOS conventions and Apple-quality craft. Reminders, Calendar and Settings are the reference points.

## Evidence on Hand

- Real data: about 23 graduate applications, the user's tasks and the Aston timetable feed.
- There are no testimonials or marketing content, and none should be invented.

## Product Principles

1. **What's next comes first.** Urgency (overdue, today, the next 3 days) decides what you see before anything else.
2. **Seconds to answer on the phone.** The main question, "what do I need to do?", must be answerable at a glance.
3. **Everything that has a date lives on one timeline.** Applications, tasks, tests and classes are not kept in separate silos.
4. **Calm by default, loud only when it matters.** Emphasis is kept for things that are actually urgent.
