/* Add a meal from photos or from a description.
     files  photos that were already taken or chosen: reading starts at once
     shared true when they came from outside, by Android's share sheet: then it asks first
     way    'text' to describe the meal instead; text: what is already written
   Resolves to { items, name, thumb, note }, or undefined when it was cancelled. Also: picked, when the person chose the foods and amounts here;
   missed, the words that matched no food; text, the description. An item has odd: true when its amount made no sense.

   Gemini and Claude name dishes and amounts, so their answer goes straight on to be checked. The reader on this device
   only suggests dishes, so here the person picks the right ones and sets how much of each, on one screen. */
import { html, useEffect, useRef, useState } from '../vendor/preact.js';
import { S, autoName } from '../store.js';
import { Sheet, confirm } from '../sheet.js';
import { Icon, Portion, Row } from '../ui.js';
import { byCode, itemOf, local, measures, portion, short } from '../foods.js';
import { cx, fmt, plural } from '../util.js';
import { toast } from '../notify.js';
import { sumItems } from '../nutrition.js';
import { MOST, WAYS, current, downloaded, photoOf, readBy, readMeal, trouble } from '../reader.js';
import { typed } from '../typed.js';
import { openPick, openReader } from './index.js';

export const PhotoSheet = ({ files, shared, way, text, close }) => way === 'text' ? html`<${Describe} text=${text} close=${close} />` : html`<${Plate} files=${files} shared=${shared} close=${close} />`;

const kcal = items => fmt(sumItems(items)[0], 0);
const mealFrom = (items, thumb = '', note = '') => ({ items, name: autoName(items), thumb, note });

/* ---------- amounts ---------- */
const GRAMS = { id: 'g', one: 'g', many: 'g', g: 1, step: 10 };

/* what this person had of a food last time, or one usual serving */
function usual(food) {
  let last = null, t = 0;
  if (!S.demo) for (const m of S.meals.values()) if (m.t > t) { const it = m.items.find(i => i.code === food.code); if (it) { last = it; t = m.t; } }
  if (!last) return itemOf(food);
  const m = measures(food).find(x => x.one === last.m); return m ? itemOf(food, last.q, m) : itemOf(food, last.g, GRAMS);
}

/* ---------- parts ---------- */
const ReaderLine = ({ by, onClick, note }) => html`<button type="button" class="reads" onClick=${onClick}>${readBy(by)}${note && `. ${note}`}<${Icon} name="caret-right" w="bold" size=${11} /></button>`;

/* the photos of this meal, and room for one more */
const Shots = ({ shots, onAdd }) => html`<div class="shots">${shots.map((s, i) => html`<img key=${s.id} src=${s.url} alt=${`Photo ${i + 1} of this meal`} />`)}
  ${onAdd && shots.length < MOST && html`<button type="button" aria-label="Add another photo" onClick=${onAdd}><${Icon} name="plus" w="bold" size=${20} /></button>`}</div>`;

/* one suggestion. Once chosen, its amount opens right under it. */
function Dish({ row: { item, food, on }, onPick, onItem }) {
  const name = short(item.n), also = local(item.n);
  return html`<div class="dish"><button type="button" class="row" role="checkbox" aria-checked=${on} onClick=${onPick}>
      <span class=${cx('tick', on && 'on')}>${on && html`<${Icon} name="check" w="bold" size=${15} />`}</span>
      <span class="main"><span class="clip clip2">${name}</span>${also && html`<span class="t-sub clip">${also}</span>`}</span>
      <span class="val num"><b>${kcal([item])}</b> <small>kcal</small><span class="t-sub">${on ? `${fmt(item.g)} g` : portion(item)}</span></span></button>
    ${on && html`<div class="much"><${Portion} food=${food} item=${item} onChange=${a => onItem({ ...item, ...a })} /></div>`}</div>`;
}

/* reading: the photo, what is happening, and a way out */
function Reading({ shots, by, at, onStop }) {
  const { step, part = 0, found = [] } = at, device = by === 'device', fresh = step === 'download' || at.fresh;
  const say = !device ? (found.length ? `Found ${found.join(', ')}` : `${WAYS[by].name} is looking at your meal`) : step === 'look' ? 'Looking for dishes' : step === 'download' ? 'Downloading the photo reader' : 'Getting ready';
  const more = !device ? (found.length ? '' : 'This can take up to a minute.') : step === 'download' ? 'About 25 MB, only this once.' : '';
  const done = !step ? 0 : fresh ? (step === 'look' ? .85 + part * .15 : part * .85) : step === 'look' ? .2 + part * .8 : part * .2;   // one bar for fetching and looking
  return html`<div class="state">${shots.length > 0 && html`<${Shots} shots=${shots} />`}
    <p class="t-head" role="status">${say}</p>${more && html`<p class="t-sub dim">${more}</p>`}
    ${device ? html`<div class="meter" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(done * 100)}><i style=${`width:${done * 100}%`}></i></div>` : html`<span class="spin" aria-hidden="true"></span>`}
    <button type="button" class="btn small" onClick=${onStop}>Stop</button></div>`;
}

/* something went wrong, or was stopped: what happened, and every way on from here */
const Stuck = ({ shots = [], what, acts }) => html`<div class="state">${shots.length > 0 && html`<${Shots} shots=${shots} />`}<div role="alert"><h3 class="t-3">${what.title}</h3>${what.body && html`<p class="dim">${what.body}</p>`}</div>
  <div class="acts">${acts.filter(Boolean).map(([label, fn], i) => html`<button type="button" class=${cx('btn wide', !i && 'go')} onClick=${fn}>${label}</button>`)}</div></div>`;

/* ---------- photos ---------- */
let count = 0;
const touch = () => matchMedia('(pointer: coarse)').matches;
/* A website can pass photos off as shared ones, without a tap: see receive() in sw.js. So they only go to Google or Anthropic, or start the big download, once the person says so.
   null when reading them stays on this device and downloads nothing */
export const unasked = (n, way = current()) => way === 'device' && downloaded() ? null
  : { title: n > 1 ? 'Read these photos?' : 'Read this photo?', body: `${n > 1 ? 'They were' : 'It was'} shared from outside this app. ${way === 'device' ? 'The photo reader has to be downloaded first, about 25 MB, once.' : `Reading ${n > 1 ? 'them sends them' : 'it sends it'} to ${WAYS[way].who}.`}`, fix: 'send', other: true };

function Plate({ files, shared, close }) {
  const [ask] = useState(() => shared && files?.length ? unasked(files.length) : null);
  const [shots, setShots] = useState([]), [stage, setStage] = useState(ask ? 'stuck' : files?.length ? 'read' : 'choose'), [at, setAt] = useState({}), [by, setBy] = useState(current()), [rows, setRows] = useState([]), [hint, setHint] = useState({}), [what, setWhat] = useState(ask);
  const all = useRef([]), waiting = useRef([]), job = useRef(null), picks = useRef(rows), camera = useRef(), album = useRef();
  picks.current = rows;
  const chosen = rows.filter(r => r.on).map(r => r.item), thumb = () => all.current.find(s => s.thumb)?.thumb || '';

  /* read the photos that have not been read yet */
  async function read(way = current()) {
    job.current?.abort(); const mine = job.current = new AbortController(), live = () => job.current === mine; let fresh = false;
    setBy(way); setAt({}); setStage('read'); setWhat(null);
    try {
      const list = waiting.current; for (const s of list) if (!s.blob) Object.assign(s, await photoOf(s.file));
      const r = await readMeal({ photos: list.map(s => s.blob), way, signal: mine.signal, onProgress: p => { if (live()) { fresh ||= p.step === 'download'; setAt({ ...p, fresh }); } } });
      if (!live()) return;
      if (r.items) return close({ ...r, thumb: thumb() });
      const have = picks.current, kept = have.filter(x => x.on || x.own), old = new Map(have.map(x => [x.food, x]));   // what was chosen stays, then the new photo's dishes, then earlier ones
      const news = r.guesses.filter(g => !kept.some(x => x.food === g.food)).map(g => old.get(g.food) || { id: ++count, food: g.food, item: usual(g.food), on: false });
      waiting.current = []; setRows([...kept, ...news, ...have.filter(x => !kept.includes(x) && !news.includes(x))]); setHint(r); setStage('pick');
    } catch (e) {
      if (!live() || e?.code === 'cancelled') return;
      if (e?.code === 'bad_file') { drop(waiting.current.filter(s => !s.blob)); if (picks.current.length) setStage('pick'); }
      setWhat(trouble(e, { way })); if (!(e?.code === 'bad_file' && picks.current.length)) setStage('stuck');
    }
  }
  const drop = gone => { gone.forEach(s => URL.revokeObjectURL(s.url)); all.current = all.current.filter(s => !gone.includes(s)); waiting.current = waiting.current.filter(s => !gone.includes(s)); setShots(all.current); };
  async function take(list, wait) {
    const free = MOST - all.current.length; if (list.length > free) toast(`A meal takes up to ${plural(all.current.length + free, 'photo')}, so the rest were left out.`);
    const news = [...list].slice(0, free).map(file => ({ id: ++count, file, url: URL.createObjectURL(file) })); if (!news.length) return;
    all.current = [...all.current, ...news]; waiting.current = [...waiting.current, ...news]; setShots(all.current); if (!wait) read();
  }
  const stop = () => { job.current?.abort(); job.current = null; if (rows.length) { drop(waiting.current); return setStage('pick'); } setWhat({ title: 'Reading stopped', fix: 'again', other: true }); setStage('stuck'); };
  useEffect(() => { if (files?.length) take(files, ask); return () => { job.current?.abort(); job.current = null; all.current.forEach(s => URL.revokeObjectURL(s.url)); }; }, []);

  /* on a computer, photos can also be dropped or pasted */
  const drops = useRef(); drops.current = list => { const pics = [...list].filter(f => f.type.startsWith('image/')); if (pics.length && stage !== 'read') take(pics); };
  useEffect(() => {
    const over = e => e.preventDefault(), onDrop = e => { e.preventDefault(); drops.current(e.dataTransfer?.files || []); }, onPaste = e => drops.current(e.clipboardData?.files || []);
    addEventListener('dragover', over); addEventListener('drop', onDrop); addEventListener('paste', onPaste);
    return () => { removeEventListener('dragover', over); removeEventListener('drop', onDrop); removeEventListener('paste', onPaste); };
  }, []);

  const change = (id, patch) => setRows(l => l.map(r => r.id === id ? { ...r, ...patch } : r));
  const search = async () => { const item = await openPick({ title: 'Find a dish' }); if (item) setRows(l => [{ id: ++count, item, food: byCode.get(item.code), on: true, own: true }, ...l.filter(r => !item.code || r.item.code !== item.code)]); return item; };
  const instead = async () => { const item = await openPick({ title: 'Find a dish' }); if (item) close({ ...mealFrom([item], thumb()), picked: true }); };
  const reader = async () => { const was = current(); await openReader({}); if (current() !== was || (stage === 'stuck' && what.fix === 'key')) { setBy(current()); if (all.current.length) { waiting.current = [...all.current]; read(); } } else setBy(b => b); };
  const leave = async () => !chosen.length || !!await confirm({ title: 'Discard these dishes?', ok: 'Discard', cancel: 'Keep choosing', bad: true });
  const pickFile = ref => () => ref.current.click(), onFile = e => { const l = [...e.currentTarget.files]; e.currentTarget.value = ''; if (!l.length) return; if (stage === 'stuck') drop(all.current); take(l); };

  const foot = stage === 'pick' && html`<button type="button" class="btn go wide" disabled=${!chosen.length} onClick=${() => close({ ...mealFrom(chosen, thumb()), picked: true })}>${chosen.length ? `Add ${plural(chosen.length, 'dish', 'dishes')}, ${kcal(chosen)} kcal` : 'Add'}</button>`;
  return html`<${Sheet} title=${stage === 'choose' ? 'Add a photo' : 'What’s on the plate?'} auto=${stage === 'choose'} foot=${foot} onDismiss=${leave}>
    <input ref=${camera} type="file" accept="image/*" capture="environment" hidden onChange=${onFile} /><input ref=${album} type="file" accept="image/*" multiple hidden onChange=${onFile} />
    ${stage === 'choose' && html`<div class="list icons">${touch() && html`<${Row} icon="camera" title="Take a photo" onClick=${pickFile(camera)} />`}<${Row} icon="image" title="Choose a photo" onClick=${pickFile(album)} /></div>
      <p class="sec-f">${touch() ? 'Shoot from above, with the whole plate in view.' : 'You can also drop a photo here, or paste one.'}</p><${ReaderLine} by=${by} onClick=${reader} note=${by === 'device' && !downloaded() && 'Downloads 25 MB once'} />`}
    ${stage === 'read' && html`<${Reading} shots=${shots} by=${by} at=${at} onStop=${stop} />`}
    ${stage === 'stuck' && html`<${Stuck} shots=${shots} what=${what} acts=${[
      { send: [by === 'device' ? 'Download and read' : `Read with ${WAYS[by].name}`, () => read(by)], again: [what.body ? 'Try again' : 'Read it again', () => read(by)], photo: [touch() ? 'Take another photo' : 'Choose another photo', pickFile(touch() ? camera : album)], key: ['Change key', reader], reader: ['Choose another way', reader] }[what.fix],
      by !== 'device' && what.other && ['Read it on this device', () => read('device')], ['Search instead', instead]]} />`}
    ${stage === 'pick' && html`<${Shots} shots=${shots} onAdd=${pickFile(touch() ? camera : album)} />
      <p class="hint t-sub dim">${what ? `${what.title}. ${what.body}` : hint.miss ? `This looks like ${hint.miss}, which isn’t in the food list. Choose something close.` : hint.weak ? 'This photo was hard to read, so these may be wrong.' : 'Tap each dish you see, then set how much.'}</p>
      <div class="list dishes">${rows.map(r => html`<${Dish} key=${r.id} row=${r} onPick=${() => change(r.id, { on: !r.on })} onItem=${item => change(r.id, { item })} />`)}
        <button type="button" class="row tint" onClick=${search}><span class="tick bare"><${Icon} name="plus" w="bold" size=${17} /></span>Something else</button></div>
      <${ReaderLine} by=${by} onClick=${reader} />`}
  </${Sheet}>`;
}

/* ---------- a description ---------- */
function Describe({ text: first = '', close }) {
  const [text, setText] = useState(first), [stage, setStage] = useState('write'), [by, setBy] = useState(current()), [at, setAt] = useState({}), [what, setWhat] = useState(null), job = useRef(null), box = useRef();
  useEffect(() => { box.current?.focus(); return () => { job.current?.abort(); job.current = null; }; }, []);

  async function read(way = by) {
    setBy(way);
    if (way === 'device') { const r = typed(text); return close({ ...mealFrom(r.items), missed: r.missed, text }); }
    job.current?.abort(); const mine = job.current = new AbortController(), live = () => job.current === mine; setAt({}); setStage('read');
    try { const r = await readMeal({ text: text.trim(), way, signal: mine.signal, onProgress: p => live() && setAt(p) }); if (live()) close({ ...r, thumb: '', text }); }
    catch (e) { if (!live() || e?.code === 'cancelled') return; setWhat(trouble(e, { way, text: true })); setStage('stuck'); }
  }
  const stop = () => { job.current?.abort(); job.current = null; setStage('write'); };
  const reader = async () => { await openReader({}); setBy(current()); if (stage !== 'read') setStage('write'); };
  const instead = async () => { const item = await openPick({ title: 'Find a food' }); if (item) close({ ...mealFrom([item]), picked: true }); };
  const leave = async () => text.trim().length < 25 || text === first || !!await confirm({ title: 'Discard this description?', ok: 'Discard', cancel: 'Keep writing', bad: true });

  return html`<${Sheet} title="Describe your meal" auto onDismiss=${leave}>
    ${stage === 'write' && html`<textarea ref=${box} class="field" rows="3" aria-label="Your meal" placeholder="2 roti with ghee, 1 katori dal, bhindi" value=${text} onInput=${e => setText(e.currentTarget.value)}></textarea>
      <button type="button" class="btn go wide read-it" disabled=${!text.trim()} onClick=${() => read(current())}>${by === 'device' ? 'Find foods' : 'Estimate the meal'}</button><${ReaderLine} by=${by} onClick=${reader} />`}
    ${stage === 'read' && html`<${Reading} shots=${[]} by=${by} at=${at} onStop=${stop} />`}
    ${stage === 'stuck' && html`<${Stuck} what=${what} acts=${[
      { again: ['Try again', () => read(by)], photo: ['Change the description', () => setStage('write')], key: ['Change key', reader], reader: ['Choose another way', reader] }[what.fix],
      ['Match by name instead', () => read('device')], ['Search instead', instead]]} />`}
  </${Sheet}>`;
}
