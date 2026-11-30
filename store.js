// Local storage backend for the Organiser.
// Same interface the page already uses: store.collection(name) with
// onSnapshot(next, onError), doc(id).set(data), doc(id).delete(), add(data).
// Stage 3 swaps this file for a Supabase-backed one with the same interface.
(() => {
  const KEY = (name) => "organiser:" + name;
  const listeners = {};

  function read(name) {
    try { return JSON.parse(localStorage.getItem(KEY(name)) || "{}"); }
    catch { return {}; }
  }
  function write(name, docs) {
    try { localStorage.setItem(KEY(name), JSON.stringify(docs)); }
    catch (e) { const err = new Error("Couldn't save"); err.code = e && e.name === "QuotaExceededError" ? "quota_exceeded" : "write_failed"; throw err; }
  }
  function snapshot(name) {
    const docs = read(name);
    return { docs: Object.entries(docs).map(([id, d]) => ({ id, data: () => d })), metadata: { fromCache: false } };
  }
  function emit(name) { (listeners[name] || []).forEach((fn) => fn(snapshot(name))); }
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  // Another tab or window changed the data: refresh this one too.
  addEventListener("storage", (e) => {
    if (e.key && e.key.startsWith("organiser:")) emit(e.key.slice("organiser:".length));
  });

  window.OrgStore = {
    collection(name) {
      return {
        onSnapshot(next, onError) {
          (listeners[name] ||= []).push(next);
          queueMicrotask(() => { try { next(snapshot(name)); } catch (e) { onError && onError(e); } });
          return () => { listeners[name] = listeners[name].filter((f) => f !== next); };
        },
        doc(id) {
          return {
            async set(data) { const docs = read(name); docs[id] = data; write(name, docs); emit(name); },
            async delete() { const docs = read(name); delete docs[id]; write(name, docs); emit(name); },
          };
        },
        async add(data) { const docs = read(name); docs[newId()] = data; write(name, docs); emit(name); },
      };
    },
  };
})();
