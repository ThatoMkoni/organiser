# Organiser

Applications, tasks and timetable. Static web app on GitHub Pages; data in Supabase.
On iPhone: open the site in Safari, Share, Add to Home Screen.

- `index.html` the app (first generated from the Claude version by `tools/build.py`; edit it directly now)
- `store.js` sign-in (email + password) and storage (Supabase tables apps / tasks / slots)
- `config.js` public Supabase URL and publishable key (never a secret key)
- `supabase/schema.sql` tables, grants and the "own rows" privacy rule
- `manifest.webmanifest`, `icons/` home-screen app name and icons
