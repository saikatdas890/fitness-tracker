/* Runs before the first paint.
   Another website can show this app inside its own page, with something on top so that a tap meant for one thing presses another. There it stays empty. */
if (self !== top) { stop(); document.documentElement.replaceChildren(); }
/* The chosen theme, so that the wrong colours never flash */
try { var look = JSON.parse(localStorage.getItem('ft-look')) || []; if (look[0]) document.documentElement.dataset.look = look[0]; if (look[1]) document.documentElement.dataset.accent = look[1]; } catch (e) {}
