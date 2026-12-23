/* Every run and walk by month, and bringing in files from other apps. */
import { html, useMemo, useState } from '../vendor/preact.js';
import { S, useStore, runs, saveRun, lastWeight, twin } from '../store.js';
import { Section, Seg, Empty } from '../ui.js';
import { Sheet, Done, alertBox } from '../sheet.js';
import { toast } from '../notify.js';
import { nice, plural } from '../util.js';
import { replay } from '../track.js';
import { about, count, spell, total } from '../move.js';
import { unit, RunRow } from '../activity.js';

export function HistorySheet() {
  useStore();
  const [show, setShow] = useState(''), u = unit(), list = runs().filter(r => !show || r.type === show), months = useMemo(() => { const out = new Map(); for (const r of list) { const k = r.d.slice(0, 7); if (!out.has(k)) out.set(k, []); out.get(k).push(r); } return [...out]; }, [list.length, show, S.runs]);
  return html`<${Sheet} title="All activity" left=${null} right=${html`<${Done} />`}><${Seg} label="Show" value=${show} options=${[['', 'All'], ['run', 'Runs'], ['walk', 'Walks']]} onChange=${setShow} />
    ${months.length ? months.map(([k, l]) => { const t = total(l); return html`<${Section} key=${k} title=${nice(k + '-01', { month: 'long', year: 'numeric' })} end=${html`<span class="t-sub dim num">${about(t.m, u)} ${u}</span>`} foot=${`${count(l)}, ${spell(t.s)}`}><div class="list photos">${l.map(r => html`<${RunRow} key=${r.id} run=${r} />`)}</div></${Section}>`; })
      : html`<${Empty} icon="path" title="Nothing here yet"><p class="dim">Runs and walks show up here by month.</p></${Empty}>`}</${Sheet}>`;
}

/* ---------- files ---------- */
/* any file can be picked: phones don't know these types, and would grey them out */
export function pick() {
  const box = document.createElement('input'); box.type = 'file'; box.multiple = true; box.className = 'sr'; box.onchange = () => { box.remove(); read([...box.files]); }; box.oncancel = () => box.remove(); document.body.append(box); box.click();
}
export async function read(files) {
  if (!files.length) return; const { readFile, BIG } = await import('../gpx.js'), added = [], wrong = []; let had = 0, other = 0; if (files.length > 3) toast(`Reading ${files.length} files`);
  for (const f of files) {
    try {
      if (f.size > BIG) throw new Error(`“${f.name}” is too large to be a run or a walk.`);
      for (const x of await readFile(await f.arrayBuffer(), f.name)) {
        if (x.type === 'other') { other++; continue; }
        const rows = x.rows.map(r => ({ ...r, cad: r.cad && r.cad < 120 ? r.cad * 2 : r.cad })), made = replay(rows, { type: x.type || 'auto', kg: lastWeight() || 70, unit: unit() }); if (!made || made.run.m < 30) { wrong.push(`“${f.name}” is too short.`); continue; }
        const run = { ...made.run, name: x.name, src: 'file', ext: `file:${made.run.t}` }; if (twin(run)) { had++; continue; } const rec = await saveRun(run, made.track); if (rec) added.push(rec);
      }
    } catch (e) { wrong.push(e.message); }
  }
  const said = [added.length && `${count(added)} added`, had && `${plural(had, 'activity was', 'activities were')} already here`, other && `${plural(other, 'activity', 'activities')} left out, because only runs and walks are kept`].filter(Boolean).join('. ');
  if (wrong.length) await alertBox({ title: added.length ? 'Not everything could be read' : 'That didn’t work', message: [said, ...new Set(wrong.slice(0, 3))].filter(Boolean).join('. ').replace(/\.\./g, '.') }); else toast(said || 'Nothing was added'); return added;
}
