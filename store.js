// Supabase backend for the Organiser.
// Same interface the page already uses: store.collection(name) with
// onSnapshot(next, onError), doc(id).set(data), doc(id).delete(), add(data).
// Rows live in tables apps / tasks / slots as {user_id, id, data}; the
// database's "own rows" rule limits every query to the signed-in user.
// Also owns sign-in: email + password, shown as a full-screen sheet.
(() => {
  const { supabaseUrl, supabaseKey } = window.ORG_CONFIG;
  const sb = window.supabase.createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });

  // ---------- sign-in ----------
  let resolveUser;
  const userReady = new Promise((r) => (resolveUser = r));

  // Offline with an expired sign-in, Supabase can't refresh it. Open with the
  // last signed-in user's saved copy instead of the sign-in sheet; sign in
  // properly once the connection returns.
  let offlineUser = false;
  sb.auth.getSession().then(({ data }) => {
    if (data.session) { localStorage.setItem("org:lastUser", data.session.user.id); resolveUser(data.session.user); }
    else if (!navigator.onLine && localStorage.getItem("org:lastUser")) { offlineUser = true; resolveUser({ id: localStorage.getItem("org:lastUser") }); }
    else showSignIn();
  });
  sb.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") location.reload();
    else if (session) { localStorage.setItem("org:lastUser", session.user.id); resolveUser(session.user); }
  });

  function el(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "text") e.textContent = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
    }
    e.append(...kids.filter(Boolean));
    return e;
  }

  function showSignIn() {
    const style = el("style", { text: `
      .signin { position: fixed; inset: 0; z-index: 100; background: var(--bg); display: grid; place-items: center;
        padding: max(24px, env(safe-area-inset-top)) 20px max(24px, env(safe-area-inset-bottom)) }
      .signin form { width: min(380px, 100%); display: flex; flex-direction: column; gap: 14px }
      .signin img { width: 72px; height: 72px; border-radius: 17px; box-shadow: var(--shadow) }
      .signin h1 { margin: 6px 0 0; font: 700 30px/1.1 var(--font-display); letter-spacing: -.02em }
      .signin p { margin: 0; color: var(--label-2); font-size: 15px; line-height: 1.4 }
      .signin input { font: inherit; font-size: 17px; padding: 13px 14px; border-radius: 12px; border: 0;
        background: var(--surface); color: var(--label); box-shadow: var(--shadow); width: 100% }
      .signin button.go { font: inherit; font-weight: 600; font-size: 17px; padding: 13px; border: 0; border-radius: 12px;
        background: var(--accent); color: var(--on-accent); cursor: pointer }
      .signin button.go:disabled { opacity: .5 }
      .signin button.link { font: inherit; font-size: 15px; border: 0; background: none; color: var(--accent-text); cursor: pointer; padding: 4px }
      .signin .err { color: var(--red); font-size: 14px; min-height: 1.2em } ` });
    const wrap = el("div", { class: "signin", role: "dialog", "aria-modal": "true", "aria-labelledby": "signin-h" });
    function showForm(mode) { // mode: "in" (sign in) or "up" (create account, first time only)
      const up = mode === "up";
      const email = el("input", { type: "email", name: "email", autocomplete: "username", inputmode: "email", required: "", placeholder: "Email", "aria-label": "Email" });
      const pass = el("input", { type: "password", name: "password", autocomplete: up ? "new-password" : "current-password", required: "", minlength: "8", placeholder: up ? "New password (8+ characters)" : "Password", "aria-label": "Password" });
      const err = el("div", { class: "err", role: "alert" });
      const btn = el("button", { class: "go", type: "submit", text: up ? "Create Account" : "Sign In" });
      const form = el("form", { onsubmit: async (e) => {
        e.preventDefault();
        btn.disabled = true; err.textContent = "";
        const creds = { email: email.value.trim(), password: pass.value };
        const { data, error } = up ? await sb.auth.signUp(creds) : await sb.auth.signInWithPassword(creds);
        btn.disabled = false;
        if (error) { err.textContent = friendly(error); return; }
        if (!data.session) { err.textContent = "Account made, but it needs email confirmation. In Supabase turn off Confirm email, then sign in."; showForm("in"); return; }
        wrap.remove(); style.remove();
        localStorage.setItem("org:lastUser", data.user.id);
        resolveUser(data.user);
      } },
        el("img", { src: "icons/apple-touch-icon.png", alt: "" }),
        el("h1", { id: "signin-h", text: up ? "Create Your Account" : "Organiser" }),
        el("p", { text: up ? "One time only. Your phone or password manager can save the password." : "Sign in to see your applications, tasks and week." }),
        email, pass, err, btn,
        el("button", { class: "link", type: "button", text: up ? "I already have an account" : "First time? Create an account", onclick: () => showForm(up ? "in" : "up") }));
      wrap.replaceChildren(form);
      email.focus();
    }

    function friendly(error) {
      const m = String(error && error.message || "");
      if (/invalid login credentials/i.test(m)) return "Email or password is wrong.";
      if (/already registered|already exists/i.test(m)) return "That email already has an account. Sign in instead.";
      if (/signups not allowed|signup is disabled|not allowed/i.test(m)) return "New accounts are turned off for this Organiser.";
      if (/rate limit|too many|security purposes/i.test(m)) return "Too many tries. Wait a few minutes, then try again.";
      if (/password/i.test(m)) return m;
      if (/fetch|network/i.test(m)) return "Can't reach the server. Check your connection.";
      return m || "Something went wrong. Try again.";
    }

    document.head.append(style);
    const mount = () => { document.body.append(wrap); showForm("in"); };
    if (document.body) mount(); else addEventListener("DOMContentLoaded", mount);
  }

  // ---------- data ----------
  const cache = {};      // name -> Map(id -> data)
  const listeners = {};  // name -> [next]
  const channels = {};

  const snapshot = (name, fromCache) => ({
    docs: [...(cache[name] || new Map())].map(([id, d]) => ({ id, data: () => d })),
    metadata: { fromCache },
  });
  const emit = (name, fromCache = false) => (listeners[name] || []).forEach((fn) => fn(snapshot(name, fromCache)));

  // Offline copy on this device, per user, so the app opens with no signal.
  let userId = null;
  userReady.then((u) => (userId = u.id));
  const localKey = (name) => `org:${userId}:${name}`;
  function saveLocal(name) {
    try { localStorage.setItem(localKey(name), JSON.stringify([...cache[name]])); } catch {}
  }
  function readLocal(name) {
    try { const v = localStorage.getItem(localKey(name)); return v ? new Map(JSON.parse(v)) : null; } catch { return null; }
  }

  async function load(name) {
    const { data, error } = await sb.from(name).select("id, data");
    if (error) throw error;
    cache[name] = new Map(data.map((r) => [r.id, r.data]));
    saveLocal(name);
    emit(name);
  }

  // Coalesce bursts of live-update events into one reload.
  const pending = {};
  function reloadSoon(name) {
    clearTimeout(pending[name]);
    pending[name] = setTimeout(() => (offlineUser ? Promise.resolve() : load(name)).catch(() => {}), 150);
  }

  function watch(name) {
    if (channels[name]) return;
    channels[name] = sb.channel("org-" + name)
      .on("postgres_changes", { event: "*", schema: "public", table: name }, () => reloadSoon(name))
      .subscribe();
  }

  // Back from the background (phones pause pages) or back online: catch up.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") Object.keys(listeners).forEach(reloadSoon);
  });
  addEventListener("online", () => {
    if (offlineUser) location.reload(); // now the sign-in can be refreshed
    else Object.keys(listeners).forEach(reloadSoon);
  });

  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  function writeError(error) {
    const e = new Error(error && error.message || "write failed");
    e.code = "write_failed";
    return e;
  }

  // University timetable, fetched by the "timetable" Supabase function (the
  // browser can't read the feed directly). Saved on the device for offline.
  async function timetable() {
    await userReady;
    const key = localKey("timetable");
    if (!offlineUser) {
      try {
        const { data, error } = await sb.functions.invoke("timetable");
        if (!error && data && Array.isArray(data.events)) {
          try { localStorage.setItem(key, JSON.stringify(data.events)); } catch {}
          return data.events;
        }
      } catch {}
    }
    try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; }
  }

  // Phone notifications (Web Push). iPhone only allows them in the
  // home-screen app, not in a Safari tab.
  const b64ToBytes = (b64) => {
    const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  };
  const push = {
    supported: () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
    async state() {
      if (!push.supported()) return "unsupported";
      if (Notification.permission === "denied") return "denied";
      const reg = await navigator.serviceWorker.getRegistration();
      return reg && (await reg.pushManager.getSubscription()) ? "on" : "off";
    },
    async enable() { // call straight from a tap
      const user = await userReady;
      if ((await Notification.requestPermission()) !== "granted") return "denied";
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(window.ORG_CONFIG.vapidPublicKey) }));
      const j = sub.toJSON();
      const { error } = await sb.from("push_subs").upsert({ user_id: user.id, endpoint: j.endpoint, sub: j }, { onConflict: "user_id,endpoint" });
      if (error) throw writeError(error);
      return "on";
    },
    async disable() { // forget this device on the server, then unsubscribe
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg && (await reg.pushManager.getSubscription());
      if (!sub) return "off";
      const user = await userReady;
      const { error } = await sb.from("push_subs").delete().eq("user_id", user.id).eq("endpoint", sub.endpoint);
      if (error) throw writeError(error);
      await sub.unsubscribe();
      return "off";
    },
    async test() {
      const { data, error } = await sb.functions.invoke("notify");
      if (error) throw error;
      return data;
    },
  };

  window.OrgStore = {
    ready: userReady,
    push,
    timetable,
    signOut: () => {
      Object.keys(localStorage).filter((k) => k.startsWith("org:")).forEach((k) => localStorage.removeItem(k));
      return sb.auth.signOut();
    },
    collection(name) {
      return {
        onSnapshot(next, onError) {
          (listeners[name] ||= []).push(next);
          userReady.then(() => {
            const saved = !cache[name] && readLocal(name);
            if (saved) { cache[name] = saved; emit(name, true); } // show the saved copy straight away
            if (offlineUser) return;
            watch(name);
            return load(name).catch((e) => { if (!saved) throw e; }); // offline: keep the saved copy
          }).catch((e) => onError && onError(e));
          return () => { listeners[name] = listeners[name].filter((f) => f !== next); };
        },
        doc(id) {
          return {
            async set(data) {
              const user = await userReady;
              (cache[name] ||= new Map()).set(id, data); saveLocal(name); emit(name); // show it straight away
              const { error } = await sb.from(name).upsert({ user_id: user.id, id, data }, { onConflict: "user_id,id" });
              if (error) { reloadSoon(name); throw writeError(error); }
            },
            async delete() {
              await userReady;
              cache[name]?.delete(id); if (cache[name]) saveLocal(name); emit(name);
              const { error } = await sb.from(name).delete().eq("id", id);
              if (error) { reloadSoon(name); throw writeError(error); }
            },
          };
        },
        async add(data) { return this.doc(newId()).set(data); },
      };
    },
  };
})();
