/* The main way to log. Foods collect in a bar at the bottom until they are added to the meal together.
     AddSheet    { slot?, d?, way? }          way: 'photo' | 'text' | 'scan' | 'quick' goes straight there
     PickSheet   { title?, slot?, dish?, q? }     the same search for one food; resolves to an item. dish: only the food matters, not the amount */
import { html, useEffect, useLayoutEffect, useMemo, useRef, useState } from '../vendor/preact.js';
import { S, useStore, dayMeals, openSlot, recentMeals, logItems, removeCombo } from '../store.js';
import { Sheet, confirm } from '../sheet.js';
import { Icon, IconBtn, SearchBox, Seg, Swipe } from '../ui.js';
import * as table from '../foods.js';
import { nowSlot } from '../nutrition.js';
import { suits } from '../ideas.js';
import { goesWith } from '../links.js';
import { again, find, kcalOf, keyOf, more, sized } from '../plate.js';
import { cx, fmt, plural, shift, today } from '../util.js';
import { openFood, openMeal, openMyFood, openPhoto, openQuick, openScan } from './index.js';
import { ItemRow, MealTitle, useHabits, useOnce } from './parts.js';

const { byCode, itemOf, local, portion, short } = table;
const kcalText = items => `${fmt(kcalOf(items), 0)} kcal`;

/* ---------- what to offer ---------- */
/* f in the amount this person last had, or one ordinary serving */
const usual = (f, last) => { const it = last.get(f.code); return it ? sized(f, it) : itemOf(f); };
/* for someone with no history yet */
const starters = slot => table.POPULAR[slot].map(c => byCode.get(c)).filter(f => f && suits(f, S.prof.diet)).slice(0, 12);

/* ---------- rows ---------- */
/* Tap the row for details, the round button to add at once. n: how many times it was added */
function Choice({ title, also, sub, img, n = 0, label, onOpen, onAdd }) {
  return html`<div class="choice"><button type="button" class="row" onClick=${onOpen}>${img && html`<img class="thumb" src=${img} alt="" />`}<span class="main"><span class="clip">${title}${also && html` <span class="dim">${also}</span>`}</span><span class="t-sub">${sub}</span></span></button>
    ${onAdd && html`<button type="button" class=${cx('plus', n > 0 && 'on')} aria-label=${n ? `${label}, added${n > 1 ? ` ${n} times` : ''}` : `Add ${label}`} onMouseDown=${e => e.preventDefault()} onClick=${onAdd}><${Icon} name=${n ? 'check' : 'plus'} w="bold" size=${16} />${n > 1 && html`<span>${n}</span>`}</button>`}</div>`;   // mousedown would take the focus from the search field and close the keyboard
}
const FoodChoice = ({ item, times, onOpen, onAdd }) => html`<${Choice} title=${short(item.n)} also=${local(item.n)} sub=${html`<span class="clip num">${portion(item)}, ${kcalText([item])}</span>`} n=${times} label=${`${short(item.n)}, ${portion(item)}`} onOpen=${() => onOpen(item)} onAdd=${onAdd && (() => onAdd(item))} />`;

/* what the search finds, and what to do when it finds nothing */
function Results({ q, last, times, onOpen, onAdd, onCreate, onDescribe }) {
  const top = useRef(), { list, total, close } = useMemo(() => find(q, last), [q, last]), name = q.trim();
  useLayoutEffect(() => { top.current.closest('.sheet-body').scrollTop = 0; }, [q]);
  return html`<div ref=${top}><p class="sr" role="status">${total ? plural(total, close ? 'similar food' : 'food') : 'Nothing found'}</p>
    ${total ? html`${close && html`<h3 class="cap">No exact match, but these are close</h3>`}<div class="list">${list.map(f => html`<${FoodChoice} key=${f.code} item=${usual(f, last)} times=${times(f.code)} onOpen=${onOpen} onAdd=${onAdd} />`)}</div>${total > list.length && html`<p class="sec-f">Showing ${list.length} of ${fmt(total)}. Keep typing to narrow it down.</p>`}`
    : html`<div class="nothing"><h3 class="t-3">Nothing called “${name}”</h3><p class="dim">Check the spelling or try another name for it.</p></div>`}
    <div class="list more"><button type="button" class="row tint" onClick=${() => onCreate(name)}>Create a new food</button>${onDescribe && html`<button type="button" class="row tint" onClick=${() => onDescribe(name)}>Describe it instead</button>`}</div></div>`;
}

/* ---------- the sheets ---------- */
let count = 0;
const NONE = { rows: [], name: '', thumb: '' };   // rows: [{ id, from: what it was added from, times, it }]

export function AddSheet({ slot: first, d = today(), way, close }) {
  useStore();
  const [slot, setSlot] = useState(() => first || openSlot(d, nowSlot())), [q, setQ] = useState(''), [tab, setTab] = useState('recent');
  const [tray, setTray] = useState(NONE), [open, setOpen] = useState(false), file = useRef(), box = useRef(), one = useOnce();
  const { last, likely, own } = useHabits(), items = tray.rows.map(r => r.it);
  const beside = useMemo(() => items.length ? goesWith([...items, ...dayMeals(d).filter(m => m.slot === slot).flatMap(m => m.items)], { slot, own, last, diet: S.prof.diet }) : [], [tray.rows, own, slot, d]);
  const times = from => tray.rows.find(r => r.from === from)?.times || 0;

  /* ---------- collecting ---------- */
  const setRows = fn => setTray(t => { const rows = fn(t.rows); return rows.length ? { ...t, rows } : (setOpen(false), NONE); });
  const change = (id, it) => setRows(l => l.map(r => r.id === id ? { ...r, it, times: 1 } : r));
  /* a food: tapped again, it grows; coming back from its own sheet, it is replaced */
  const addFood = (it, replace) => {
    const from = keyOf(it);
    setTray(t => t.rows.some(r => r.from === from) ? { ...t, rows: t.rows.map(r => r.from !== from ? r : replace ? { ...r, it, times: 1 } : { ...r, it: more(r.it, it), times: r.times + 1 }) } : { ...t, name: '', rows: [...t.rows, { id: ++count, from, times: 1, it }] });
    const input = box.current.querySelector('input'); if (q && document.activeElement === input) input.select();   // the next word typed starts a new search
  };
  /* several foods at once, such as a saved meal. Tapped again, they are taken out */
  const addMeal = (from, list, name = '', thumb = '') => times(from) ? setRows(l => l.filter(r => r.from !== from))
    : setTray(t => ({ rows: [...t.rows, ...list.map(it => ({ id: ++count, from, times: 1, it }))], name: t.rows.length ? '' : name, thumb: t.thumb || thumb }));

  const save = one(async () => { close(true); await logItems({ d, slot, items, name: tray.name, thumb: tray.thumb }); });
  const leave = async () => !!await confirm({ title: `Discard ${plural(items.length, 'item')}?`, ok: 'Discard', cancel: 'Keep adding', bad: true });

  /* ---------- ways in ---------- */
  const check = async meal => { if (await openMeal({ meal: { ...meal, d, slot, items: [...items, ...meal.items] } })) close(true); };
  const openItem = one(async item => { const had = tray.rows.find(r => r.from === keyOf(item)), got = await openFood({ food: byCode.get(item.code), item: had?.it || item, pick: true, ok: had ? 'Done' : 'Add' }); if (got) addFood(got, true); });
  const openList = one((list, name, thumb) => check({ items: list, name, thumb }));
  const said = useRef('');   // a description that wasn't logged is still there the next time
  const read = one(async props => {
    const r = await openPhoto(props); if (r?.text) said.current = r.text;
    if (r?.items?.length || r?.missed?.length) r.picked ? addMeal('r' + ++count, r.items, r.name, r.thumb) : await check(r);
  });
  const ways = {
    photo: () => read({}), text: () => read({ way: 'text', text: said.current }),
    scan: one(async () => { const food = await openScan(), got = food && await openFood({ food, pick: true }); if (got) addFood(got); }),
    quick: one(async () => { const got = await openQuick({ slot, d }); if (got) addMeal('q' + ++count, [got]); })
  };
  const create = one(async name => { const food = await openMyFood({ name }), got = food && await openFood({ food: byCode.get(food.code) || food, pick: true }); if (got) { setQ(''); addFood(got); } });
  useEffect(() => { ways[way]?.(); }, []);

  const total = `${plural(items.length, 'item')}, ${kcalText(items)}`;
  return html`<${Sheet} label=${`Add to ${slot.toLowerCase()}`} title=${html`<${MealTitle} slot=${slot} d=${d} onChange=${setSlot} />`} onDismiss=${items.length ? leave : undefined}
      foot=${items.length > 0 && html`<div class="tray">${open && html`<div class="list" id="tray">${tray.rows.map(r => html`<${ItemRow} key=${r.id} item=${r.it} onChange=${it => change(r.id, it)} end=${html`<${IconBtn} icon="x" class="fill small" size=${14} label=${`Remove ${short(r.it.n)}`} onClick=${() => setRows(l => l.filter(x => x.id !== r.id))} />`} />`)}</div>`}
        ${!open && beside.length > 0 && html`<div class="chips scroll" role="group" aria-label="Goes with it">${beside.map(it => html`<button type="button" class="chip" key=${keyOf(it)} aria-label=${`Add ${short(it.n)}, ${portion(it)}`} onMouseDown=${e => e.preventDefault()} onClick=${() => addFood(it)}><${Icon} name="plus" w="bold" size=${14} />${short(it.n)}</button>`)}</div>`}
        <div class="tray-bar"><button type="button" class="tray-sum" aria-expanded=${open} aria-controls="tray" aria-label=${`${total}. ${open ? 'Hide' : 'Review'}`} onClick=${() => setOpen(!open)}><span><b>${plural(items.length, 'item')}<${Icon} name=${open ? 'caret-down' : 'caret-up'} w="bold" size=${13} /></b><span class="t-sub dim num">${kcalText(items)}</span></span></button>
          <button type="button" class="btn go" onClick=${save}>Add to ${slot.toLowerCase()}</button></div></div>`}>
    <div class="find" ref=${box}><${SearchBox} placeholder="Search food" value=${q} onInput=${setQ} /></div>
    <p class="sr" role="status">${items.length > 0 && total}</p>
    ${q.trim() ? html`<${Results} q=${q} last=${last} times=${times} onOpen=${openItem} onAdd=${addFood} onCreate=${create} onDescribe=${text => read({ way: 'text', text })} />` : html`
      <div class="ways"><button type="button" class="card" onClick=${() => file.current.click()}><${Icon} name="camera" size=${26} />Photo</button><button type="button" class="card" onClick=${ways.text}><${Icon} name="note-pencil" size=${26} />Describe</button><button type="button" class="card" onClick=${ways.scan}><${Icon} name="barcode" size=${26} />Scan</button><button type="button" class="card" onClick=${ways.quick}><${Icon} name="flame" size=${26} />Enter kcal</button></div>
      <input type="file" accept="image/*" multiple hidden ref=${file} onChange=${e => { const files = [...e.currentTarget.files]; e.currentTarget.value = ''; if (files.length) read({ files }); }} />
      ${(S.combos.size > 0 || S.prof.fav?.length > 0) && html`<${Seg} label="Show" value=${tab} options=${[['recent', 'Recent'], ['fav', 'Favourites'], ['saved', 'Saved meals']]} onChange=${setTab} />`}
      <div class="stack offer">${tab === 'recent' ? html`<${Recent} foods=${likely(slot)} slot=${slot} d=${d} times=${times} onOpen=${openItem} onAdd=${addFood} onOpenMeal=${openList} onAddMeal=${addMeal} />`
        : tab === 'fav' ? html`<${Favourites} last=${last} times=${times} onOpen=${openItem} onAdd=${addFood} />` : html`<${SavedMeals} times=${times} onOpen=${openList} onAdd=${addMeal} />`}</div>`}
  </${Sheet}>`;
}

/* the same meal a day earlier, foods eaten lately and whole meals; well-known foods until there is a history */
function Recent({ foods, slot, d, times, onOpen, onAdd, onOpenMeal, onAddMeal }) {
  const before = dayMeals(d).some(m => m.slot === slot) ? [] : dayMeals(shift(d, -1)).filter(m => m.slot === slot), same = before.flatMap(m => m.items);
  const meals = useMemo(() => onAddMeal ? recentMeals(slot, 8).filter(m => m.items.length > 1 && !before.includes(m)).slice(0, 4) : [], [slot, d, S.meals, S.meals.size]);
  const meal = (id, title, name, list, thumb, sub) => html`<${Choice} key=${id} title=${title} img=${thumb} sub=${sub} n=${times(id)} label=${title} onOpen=${() => onOpenMeal(list, name, thumb)} onAdd=${() => onAddMeal(id, list, name, thumb)} />`;
  const parts = list => `${kcalText(list)}: ${list.map(i => short(i.n)).join(', ')}`;
  if (!foods.length) return html`<h3 class="cap">Popular for ${slot.toLowerCase()}</h3><div class="list">${starters(slot).map(f => html`<${FoodChoice} key=${f.code} item=${itemOf(f)} times=${times(f.code)} onOpen=${onOpen} onAdd=${onAdd} />`)}</div>`;
  return html`<div class="list">${onAddMeal && same.length > 0 && meal('same', d === today() ? 'Same as yesterday' : 'Same as the day before', before[0].name, same.map(again), before[0].thumb, parts(same))}
      ${foods.map(it => html`<${FoodChoice} key=${keyOf(it)} item=${it} times=${times(keyOf(it))} onOpen=${onOpen} onAdd=${onAdd} />`)}</div>
    ${meals.length > 0 && html`<h3 class="cap">Whole meals</h3><div class="list">${meals.map(m => meal(m.id, m.name, m.name, m.items.map(again), m.thumb, html`<span class="num">${plural(m.items.length, 'item')}, ${kcalText(m.items)}</span>`))}</div>`}`;
}
function Favourites({ last, times, onOpen, onAdd }) {
  const foods = (S.prof.fav || []).map(c => byCode.get(c)).filter(Boolean);
  if (!foods.length) return html`<div class="nothing"><h3 class="t-3">No favourites yet</h3><p class="dim">Open a food and tap the star to keep it here.</p></div>`;
  return html`<div class="list">${foods.map(f => html`<${FoodChoice} key=${f.code} item=${usual(f, last)} times=${times(f.code)} onOpen=${onOpen} onAdd=${onAdd} />`)}</div>`;
}
function SavedMeals({ times, onOpen, onAdd }) {
  const list = [...S.combos.values()].sort((a, b) => b.t - a.t);
  if (!list.length) return html`<div class="nothing"><h3 class="t-3">No saved meals yet</h3><p class="dim">Open a meal you have logged and choose Save for later.</p></div>`;
  const remove = async c => { if (await confirm({ title: `Delete “${c.name}”?`, message: 'Meals you have logged stay as they are.', ok: 'Delete', bad: true })) removeCombo(c); };
  return html`<div class="list">${list.map(c => { const items = c.items.map(again); return html`<${Swipe} key=${c.id} onDo=${() => remove(c)}><${Choice} title=${c.name} sub=${html`<span class="num">${plural(items.length, 'item')}, ${kcalText(items)}</span>`} n=${times(c.id)} label=${c.name} onOpen=${() => onOpen(items, c.name)} onAdd=${() => onAdd(c.id, items, c.name)} /></${Swipe}>`; })}</div>`;
}

export function PickSheet({ title = 'Choose a food', slot = nowSlot(), dish, q: start = '', close }) {
  useStore();
  const [q, setQ] = useState(start), { last, likely } = useHabits(), one = useOnce(), times = () => 0;
  const openItem = one(async item => { const got = dish ? item : await openFood({ food: byCode.get(item.code), item, pick: true }); if (got) close(got); });
  const create = one(async name => { const food = await openMyFood({ name }); if (food) { const f = byCode.get(food.code) || food, got = dish ? itemOf(f) : await openFood({ food: f, pick: true }); if (got) close(got); } });
  return html`<${Sheet} title=${title}><div class="find"><${SearchBox} placeholder="Search food" focus value=${q} onInput=${setQ} /></div>
    ${q.trim() ? html`<${Results} q=${q} last=${last} times=${times} onOpen=${openItem} onAdd=${!dish && close} onCreate=${create} />` : html`<div class="stack offer"><${Recent} foods=${likely(slot, 14)} slot=${slot} d=${today()} times=${times} onOpen=${openItem} onAdd=${!dish && close} /></div>`}</${Sheet}>`;
}
