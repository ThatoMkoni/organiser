#!/usr/bin/env python3
"""One-off conversion of the Claude artifact page (organiser.html) into the
standalone app's index.html: real <head> with home-screen app tags, browser
storage via store.js, and the Claude-only bits removed.
usage: python3 tools/build.py <path to organiser.html>
"""
import re
import sys
from pathlib import Path

src = Path(sys.argv[1]).read_text()
root = Path(__file__).resolve().parent.parent


def cut(text, old, new="", count=1):
    if old not in text:
        sys.exit(f"build: expected text not found: {old[:70]!r}")
    return text.replace(old, new, count)


# Claude-only: viewport hint, install button, desktop block, dock badge.
src = cut(src, '<meta name="claude:viewport-fit-sides" content="cover">\n')
src = cut(src, '      <button class="btn plain" id="install" hidden>Install as App</button>\n')
src = cut(src, '    const total = counts.applications + counts.tasks;\n'
               '    desktopApi?.app.dock.setBadge(total ? String(total) : "").catch(() => {});\n')
src = cut(src, '  let desktopApi = null; // set when running as the installed desktop app\n')
src, n = re.subn(r"\n  // ---------- desktop app:.*?\n  \}\)\(\);\n", "\n", src, flags=re.S)
if n != 1:
    sys.exit("build: desktop block not found")

# Storage: browser storage through store.js instead of claude.ai's db.
src = cut(src, 'db = window.claude && window.claude.use ? await window.claude.use("db") : null;',
          "db = window.OrgStore || null;")
src = cut(src, 'banner("Saving isn\'t available here. Open the Organiser on claude.ai while signed in.");',
          'banner("Saving isn\'t available in this browser. Turn off private browsing, then reload.");')
src = cut(src, 'banner("Saving isn\'t available here. Open the Organiser on claude.ai while signed in to see and save your items.");',
          'banner("Saving isn\'t available in this browser. Turn off private browsing, then reload.");')
src = cut(src, "<title>Thato's Organiser</title>", "<title>Organiser</title>")
if "claude" in src.lower():
    sys.exit("build: Claude reference left: " + src[src.lower().index("claude") - 60:][:140])

# Split into <head> (title, fonts, styles) and <body> (markup, script).
end_style = src.index("</style>") + len("</style>")
head_part, body_part = src[:end_style], src[end_style:].lstrip("\n")

head = f"""<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#f2f2f7" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Organiser">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icons/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
{head_part}
<style>
/* Standalone app: keep content clear of the notch and home bar. */
body {{ padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left) }}
[hidden] {{ display: none !important }}
</style>
<script src="store.js"></script>
</head>
<body>
"""
(root / "index.html").write_text(head + body_part.rstrip() + "\n</body>\n</html>\n")
print("wrote index.html", len(head) + len(body_part), "bytes")
