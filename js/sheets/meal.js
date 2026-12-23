/* A meal: check a new one before it is logged, or look at, correct, copy and delete one that is saved.
     meal   saved meals have an id; a new one is { d, slot, items, name?, thumb?, note?, text?: the description it was read from, missed?: [words that matched no food] }
   Resolves to true once something was logged or changed. */
import { html, useRef, useState } from '../vendor/preact.js';
import { S, useStore, autoName, dayMeals, goTo, logItems, removeMeal, saveCombo, saveMeal } from '../store.js';
import { Sheet, openSheet, choose, confirm } from '../sheet.js';
import { Icon, IconBtn, Note, Row, SelectRow, Swipe, TextRow, Totals } from '../ui.js';
import { SLOTS, sumItems } from '../nutrition.js';
import { byCode, exact, short } from '../foods.js';
import { again, farApart, sized, switchSource, twoSources } from '../plate.js';
import { fmt, gapDays, shift, today } from '../util.js';
import { toast } from '../notify.js';
import { openFood, openPick } from './index.js';
import { DateRow, ItemRow, dayLabel, useOnce } from './parts.js';

/* what was read, when the food it was matched to doesn't go by that name */
const otherName = it => { const f = byCode.get(it.code); return it.seen && (f ? !exact(it.seen, f) : it.seen.toLowerCase() !== it.n.toLowerCase()); };
const SLOT_OPTIONS = SLOTS.map(s => [s, s]);
let count = 0;
const row = it => ({ key: ++count, it });   // a key of its own, so each row keeps its controls when others are removed

/* The photo reader's estimate and the food table are far apart: say so, and offer the other one */
function TwoValues({ it, onSwitch }) {
  const ai = it.src === 'ai', [here, there] = ai ? [it.e, it.db] : [it.db, it.e];
  return html`<div class="two-values t-sub"><p>${ai ? 'The estimate' : 'The food table'} says ${fmt(here[0], 0)} kcal per 100 g, ${ai ? 'the food table' : 'the estimate from your meal'} ${fmt(there[0], 0)}.</p>
    <button type="button" class="text-btn" onClick=${onSwitch}>${ai ? 'Use the food table' : 'Use the estimate'}</button></div>`;
}

export function MealSheet({ meal, close }) {
  useStore();
  const isNew = !meal.id, one = useOnce();
  const [m, setM] = useState(() => ({ slot: meal.slot, d: meal.d, name: meal.name === autoName(meal.items) ? '' : meal.name || '' })), [rows, setRows] = useState(() => meal.items.map(row)), [missed, setMissed] = useState(meal.missed || []);
  const items = rows.map(r => r.it), now = JSON.stringify([m, items]), first = useRef(now), changed = now !== first.current, name = m.name.trim();
  const put = patch => setM(o => ({ ...o, ...patch }));
  const swap = (key, it) => setRows(l => l.map(r => r.key === key ? { key, it } : r));
  const drop = key => setRows(l => l.filter(r => r.key !== key));

  const save = one(async () => {
    close(true);
    if (isNew) return logItems({ d: m.d, slot: m.slot, items, name, thumb: meal.thumb });
    if (!items.length) return removeMeal(meal);
    const same = a => b => JSON.stringify(a) === JSON.stringify(b), late = (S.meals.get(meal.id)?.items || []).filter(i => !meal.items.some(same(i)));   // added to it in another window since it was opened
    /* moved to where there already is a meal: the two become one, as when logging */
    const there = (m.d !== meal.d || m.slot !== meal.slot) && !S.demo && dayMeals(m.d).filter(x => x.slot === m.slot && x.id !== meal.id).at(-1);
    if (there) { if (await logItems({ d: m.d, slot: m.slot, items: [...items, ...late], quiet: true })) { await removeMeal(meal, true); toast(`Added to ${m.slot.toLowerCase()}`, 'Undo', () => { saveMeal(there); saveMeal(meal); }); } return; }
    const rec = await saveMeal({ ...meal, d: m.d, slot: m.slot, name, items: [...items, ...late], t: meal.t + gapDays(meal.d, m.d) * 864e5 });
    if (rec) toast(m.d === meal.d ? 'Meal saved' : `Moved to ${dayLabel(m.d)}`, 'Undo', () => saveMeal(meal));
  });
  const facts = one(async ({ key, it }) => { const got = await openFood({ food: byCode.get(it.code), item: it, pick: true, ok: 'Done' }); if (got) swap(key, got); });
  const addFood = one(async () => { const got = await openPick({ title: 'Add food', slot: m.slot }); if (got) setRows(l => [...l, row(got)]); });
  const look = one(async w => { const got = await openPick({ title: 'Find a food', slot: m.slot, q: w }); if (got) { setRows(l => [...l, row(got)]); setMissed(l => l.filter(x => x !== w)); } });
  const options = one(async ({ key, it }) => {
    const pick = await choose({ title: short(it.n), options: [{ label: 'Change dish', value: 'dish' }, twoSources(it) && { label: it.src === 'ai' ? 'Use the food table' : 'Use the estimate', value: 'values' }, { label: 'Remove', value: 'drop', bad: true }] });
    if (pick === 'dish') { const got = await openPick({ title: 'Change dish', slot: m.slot, dish: true }); if (got) swap(key, sized(byCode.get(got.code) || got, it)); }
    if (pick === 'values') swap(key, switchSource(it));
    if (pick === 'drop') drop(key);
  });
  const menu = one(async () => {
    const pick = await choose({ title: m.slot, options: [m.d !== today() && { label: 'Copy to today', value: 'today' }, { label: 'Copy to another day', value: 'day' }, { label: 'Save for later', value: 'keep' }, !S.demo && { label: 'Delete meal', value: 'delete', bad: true }] });
    if (pick === 'delete') { close(true); removeMeal(meal); }
    if (pick === 'keep') { const as = await openSheet(KeepSheet, { name: meal.name }); if (as) { close(true); if (await saveCombo({ name: as, items: items.map(again) })) toast('Saved. Find it under Saved meals when you add food.'); } }
    const to = pick === 'today' ? { d: today(), slot: m.slot } : pick === 'day' && await openSheet(CopySheet, { d: m.d === today() ? shift(m.d, -1) : today(), slot: m.slot });
    if (to) { close(true); goTo(to.d); logItems({ ...to, items: items.map(again), name, thumb: meal.thumb }); }
  });
  const leave = async () => !!await confirm({ title: isNew ? 'Discard this meal?' : 'Discard your changes?', ok: 'Discard', cancel: 'Keep editing', bad: true });

  const main = isNew ? html`<button type="button" class="btn go wide" disabled=${!items.length} onClick=${save}>Add to ${m.slot.toLowerCase()}</button>`
    : changed && (items.length ? html`<button type="button" class="btn go wide" onClick=${save}>Save meal</button>` : html`<button type="button" class="btn bad wide" onClick=${save}>Delete meal</button>`);
  return html`<${Sheet} auto label=${m.slot} title=${html`${m.slot}${m.d !== today() && html`<small>${dayLabel(m.d)}</small>`}`} foot=${main} onDismiss=${(isNew ? items.length : changed) ? leave : undefined}
      left=${isNew || changed ? undefined : html`<button type="button" class="text-btn" onClick=${() => close()}>Close</button>`}
      right=${!isNew && !changed && html`<${IconBtn} icon="dots-three" size=${22} label="More" onClick=${menu} />`}>
    <div class="stack">
      ${meal.note && html`<${Note}>${meal.note}</${Note}>`}
      ${meal.thumb && html`<div class="meal-h"><img src=${meal.thumb} alt="" /><h3 class="t-3 clip clip2">${name || autoName(items)}</h3></div>`}
      <${Totals} sum=${sumItems(items)} />
      <div class="list">${rows.map(r => html`<${Swipe} key=${r.key} label="Remove" onDo=${() => drop(r.key)}><${ItemRow} item=${r.it} onChange=${it => swap(r.key, it)} onOpen=${() => facts(r)}
          sub=${isNew && [otherName(r.it) && `${meal.text ? 'For' : 'Seen as'} “${r.it.seen}”`, r.it.sure === 'low' && 'Not sure about this one', r.it.odd && 'Check the amount'].filter(Boolean).join('. ')}
          end=${html`<${IconBtn} icon="dots-three" class="fill small" size=${20} label=${`More for ${short(r.it.n)}`} onClick=${() => options(r)} />`}>${farApart(r.it) && html`<${TwoValues} it=${r.it} onSwitch=${() => swap(r.key, switchSource(r.it))} />`}</${ItemRow}></${Swipe}>`)}
        <button type="button" class="row tint" key="add" onClick=${addFood}><${Icon} name="plus" w="bold" size=${17} />Add food</button></div>
      ${missed.length > 0 && html`<div><h3 class="cap">Not found</h3><div class="list">${missed.map(w => html`<${Row} key=${w} title=${w} val="Search" chev onClick=${() => look(w)} />`)}</div></div>`}
      <div class="list"><${SelectRow} label="Meal" value=${m.slot} options=${SLOT_OPTIONS} onChange=${slot => put({ slot })} /><${DateRow} value=${m.d} onChange=${d => put({ d })} /><${TextRow} label="Name" value=${m.name} placeholder=${autoName(items) || 'Optional'} maxlength="80" enterkeyhint="done" onInput=${name => put({ name })} /></div>
    </div></${Sheet}>`;
}

/* asks what to call a meal that is kept for later */
function KeepSheet({ name: was, close }) {
  const [name, set] = useState(was);
  return html`<${Sheet} title="Save for later" auto foot=${html`<button type="submit" form="keep" class="btn go wide" disabled=${!name.trim()}>Save</button>`}>
    <form id="keep" onSubmit=${e => { e.preventDefault(); if (name.trim()) close(name.trim()); }}><div class="list"><${TextRow} label="Name" value=${name} maxlength="80" enterkeyhint="done" onInput=${set} /></div></form></${Sheet}>`;
}
/* asks where a copy should go */
function CopySheet({ d: day, slot: first, close }) {
  const [d, setD] = useState(day), [slot, setSlot] = useState(first);
  return html`<${Sheet} title="Copy to" auto foot=${html`<button type="button" class="btn go wide" onClick=${() => close({ d, slot })}>Copy to ${slot.toLowerCase()}</button>`}>
    <div class="list"><${DateRow} label="Day" value=${d} onChange=${setD} /><${SelectRow} label="Meal" value=${slot} options=${SLOT_OPTIONS} onChange=${setSlot} /></div></${Sheet}>`;
}
