/* Runs before the first paint so the chosen theme never flashes the wrong colours. */
try { var look = JSON.parse(localStorage.getItem('ft-look')) || []; if (look[0]) document.documentElement.dataset.look = look[0]; if (look[1]) document.documentElement.dataset.accent = look[1]; } catch (e) {}
