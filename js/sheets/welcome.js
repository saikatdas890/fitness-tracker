/* The first thing a new person sees. Someone whose meals were copied from Calorie Tracker is told so. */
import { html, useEffect, useLayoutEffect, useRef, useState } from '../vendor/preact.js';
import { S, useStore, saveProf } from '../store.js';
import { Icon } from '../ui.js';
import { Sheet } from '../sheet.js';
import { plural } from '../util.js';
import { phone } from '../phone.js';
import { You, Target, CAUTION, steady } from './settings.js';
import { FilePick, restoreFrom } from './data.js';

const VERSION = 1;   // raise it to show this again
const seen = () => { if (!(S.prof.seen >= VERSION)) saveProf({ seen: VERSION }); };
const POINTS = [
  ['person-simple-run', 'Record runs and walks', `Distance, pace, route and calories${phone ? ', also with the phone locked in your pocket' : ', while the app is open on your phone'}.`],
  ['heartbeat', 'Check your heart rate', phone ? 'From a strap, your watch, or a fingertip on the camera.' : 'With a fingertip on the camera.'],
  ['camera', 'Log meals your way', 'Take a photo, describe it, search over a thousand foods, or scan a pack.'],
  ['lock-simple', 'It stays with you', `What you record is kept ${phone ? 'on this phone' : 'in this browser'}. There is no account.`]
];

export function WelcomeSheet({ brought = 0, close }) {
  useStore();
  const [last, setLast] = useState(null), [page, setPage] = useState('hello'), body = useRef(), moved = useRef(false), known = brought > 0;
  useEffect(() => { phone?.ask('backups').then(setLast, () => {}); return seen; }, []);   // seen: on the way out, however that happens
  useLayoutEffect(() => { if (moved.current) body.current.closest('dialog').querySelector('h2').focus(); moved.current = true; }, [page]);   // the button that was pressed is gone
  const finish = () => { seen(); close(); };

  if (page === 'you') return html`<${Sheet} title="About you" onDismiss=${seen} left=${html`<button type="button" class="text-btn" onClick=${() => setPage('hello')}>Back</button>`}
    foot=${html`<div class="stack"><button type="button" class="btn go wide" onClick=${finish}>Done</button><button type="button" class="text-btn" onClick=${finish}>Skip for now</button></div>`}>
    <div class="step" ref=${body}><p class="lead dim">This sets your daily target and how calories are counted when you run. You can change it later in Settings.</p><${Target} /><${You} /><p class="sec-f">${steady() || CAUTION}</p></div></${Sheet}>`;

  return html`<${Sheet} class="hello" title="Welcome to Fitness Tracker" left=${null} reads onDismiss=${seen}
    foot=${html`<div class="stack"><button type="button" class="btn go wide" onClick=${() => known && S.prof.wt ? finish() : setPage('you')}>Continue</button>${last ? html`<button type="button" class="text-btn" onClick=${() => restoreFrom(new Blob([last]))}>Restore my last backup</button>` : !known && html`<${FilePick} class="text-btn" onFile=${restoreFrom}>Restore a backup</${FilePick}>`}</div>`}>
    <div ref=${body}><p class="t-large center" aria-hidden="true">Welcome to<br /><span class="link">Fitness Tracker</span></p>
      ${known && html`<p class="kept dim center">${plural(brought, 'meal')} from Calorie Tracker ${brought === 1 ? 'was' : 'were'} copied here, with your foods and settings. Calorie Tracker itself is unchanged.</p>`}
      <ul class="points">${POINTS.map(([icon, title, text]) => html`<li key=${title}><${Icon} name=${icon} size=${34} /><div><h3 class="t-head">${title}</h3><p class="t-sub dim">${text}</p></div></li>`)}</ul></div></${Sheet}>`;
}
