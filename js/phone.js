/* The iPhone app around this page, which can do what a browser can't: record with the screen off, count steps, read Apple Health, listen to a heart rate strap.
   phone is null in a browser. phone.ask(what, data) resolves to the answer; phone.on(what, fn) hears what the app has to say. The other side is ios/App/Bridge.swift. */
const box = globalThis.webkit?.messageHandlers?.fit, ears = new Map();
export const phone = box ? {
  ask: (k, data = {}) => box.postMessage({ k, data }),
  on(k, fn) { if (!ears.has(k)) ears.set(k, new Set()); ears.get(k).add(fn); return () => ears.get(k).delete(fn); }
} : null;
if (phone) globalThis.fitEvent = (k, data) => { for (const fn of ears.get(k) || []) try { fn(data); } catch (e) { console.error(e); } };
