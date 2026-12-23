/* Toasts, kept apart from the UI so that storage code can report a problem without importing components. */
let listen = null, queued = null;
export const onToast = fn => { listen = fn; if (queued) { fn(queued); queued = null; } };
/* toast('Meal deleted', 'Undo', () => ...) */
export const toast = (msg, label, fn) => { const t = { msg, label, fn, id: Math.random() }; listen ? listen(t) : (queued = t); };
