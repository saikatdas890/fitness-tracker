/* Foods: everything that can be logged. The person's own foods come first, then the food table by kind. */
import { html, useEffect, useLayoutEffect, useMemo, useRef, useState } from '../vendor/preact.js';
import { S, removeFood, toggleFav } from '../store.js';
import { Icon, IconBtn, Page, Row, SearchBox, Section, Swipe, focusTitle } from '../ui.js';
import { choose } from '../sheet.js';
import { toast } from '../notify.js';
import * as table from '../foods.js';
import { suits } from '../ideas.js';
import { NAME, UNIT, at } from '../nutrition.js';
import { fmt, plural } from '../util.js';
import { openFood, openMyFood, openRecipe, openScan } from '../sheets/index.js';

const { byCode, itemOf, local, myFoods, portion, search, short } = table;
const PAGE = 60;                                            // rows drawn at a time
const RICH = ['p', 'fib', 'fe', 'ca', 'fol', 'vc'];         // what foods can be ordered by
const lower = k => k === 'vc' ? 'vitamin C' : NAME[k].toLowerCase();
const GLYPH = {
  bread: 'bread', rice: 'grains', dal: 'bowl-steam', veg: 'carrot', paneer: 'cheese', egg: 'egg', meat: 'cooking-pot', fish: 'fish', south: 'sun-horizon', snack: 'popcorn', side: 'bowl-food',
  fruit: 'orange-slice', drink: 'coffee', sweet: 'ice-cream', bakery: 'cookie', world: 'pizza', soup: 'leaf', raw: 'jar'
};

/* ---------- what to list ---------- */
const inServing = (f, k) => f.v[at[k]] * f.ug / 100;
const richest = (list, k) => [...list].sort((a, b) => inServing(b, k) - inServing(a, k));
const fits = f => suits(f, S.prof.diet);
const kinds = () => table.CATS.map(([key, name], i) => ({ key, name, foods: table.F.filter(f => f.cat === i && fits(f)) })).filter(k => k.foods.length);
/* foods with a real serving that isn't a whole day's food, so amounts can be compared fairly */
const rich = k => richest([...myFoods(), ...table.F].filter(f => fits(f) && f.u !== '100 g' && f.ug >= 30 && inServing(f, 'kcal') <= 600), k);
const yours = () => { const mine = [...myFoods()].sort((a, b) => b.t - a.t), of = kind => mine.filter(f => f.kind === kind); return { recipe: of('recipe'), food: of('food'), pack: of('pack'), fav: (S.prof.fav || []).map(c => byCode.get(c)).filter(f => f && f.src !== -1) }; };

/* ---------- rows ---------- */
/* by: show how much of this nutrient a serving has. Swiping takes away a food of one's own, or a favourite */
function Food({ f, by, own }) {
  const row = html`<${Row} title=${html`${short(f.n)}${also(f) && html` <span class="dim">${also(f)}</span>`}`} sub=${html`<span class="num">${portion(itemOf(f))}, ${fmt(inServing(f, 'kcal'), 0)} kcal</span>`} val=${by && html`<b>${fmt(inServing(f, by))}</b> ${UNIT[by]}`} chev onClick=${() => openFood({ food: f })} />`;
  if (!own) return row;
  return html`<${Swipe} label=${f.src === -1 ? 'Delete' : 'Remove'} onDo=${() => f.src === -1 ? removeFood(f) : toggleFav(f.code)}>${row}</${Swipe}>`;
}
const also = f => f.src === -1 ? f.brand : local(f.n);

function List({ foods, by, own }) {
  const [n, setN] = useState(PAGE);
  return html`<div class="list pair">${foods.slice(0, n).map(f => html`<${Food} key=${f.code} f=${f} by=${by} own=${own} />`)}
    ${foods.length > n && html`<button type="button" class="row tint" key="more" onClick=${() => setN(n + PAGE)}>Show more</button>`}</div>`;
}

/* ---------- pages inside the tab ---------- */
/* Which page is open is kept in the browser's history, so the phone's back gesture returns to the front page */
const here = () => history.state?.foods || '';
function useLevel() {
  const [level, set] = useState(here), first = useRef(true);
  useEffect(() => { const f = () => set(here()); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);
  useLayoutEffect(() => { if (first.current) { first.current = false; return; } scrollTo(0, history.state?.y || 0); focusTitle(); }, [level]);   // back where the person was
  return [level, to => { history.replaceState({ ...history.state, y: scrollY }, ''); history.pushState({ foods: to }, ''); set(to); }, !first.current];
}
function Level({ title, children }) {
  return html`<div class="level"><div class="back"><${IconBtn} icon="caret-left" label="Back to foods" onClick=${() => history.back()} /></div><${Page} title=${title}>${children}</${Page}></div>`;
}
const DIET = { veg: 'Vegetarian foods only. Search finds the rest.', egg: 'Vegetarian foods and egg only. Search finds the rest.' };

function Kind({ kind }) {
  const [by, setBy] = useState(''), foods = useMemo(() => by ? richest(kind.foods, by) : kind.foods, [kind.key, by, S.prof.diet]);
  return html`<${Level} title=${kind.name}>
    <div class="order"><span class="dim num">${plural(foods.length, 'food')}</span>
      <label class="unit-pick"><span class="sr">Order</span><select value=${by} onChange=${e => setBy(e.currentTarget.value)}><option value="">Usual order</option>${RICH.map(k => html`<option key=${k} value=${k}>Most ${lower(k)}</option>`)}</select><${Icon} name="caret-up-down" w="bold" size=${14} /></label></div>
    <${List} key=${by} foods=${foods} by=${by} />
    ${DIET[S.prof.diet] && html`<p class="sec-f">${DIET[S.prof.diet]}</p>`}</${Level}>`;
}
const Rich = ({ k }) => html`<${Level} title=${`Rich in ${lower(k)}`}><${List} foods=${rich(k)} by=${k} /><p class="sec-f">In one serving.</p></${Level}>`;
function Yours() {
  const y = yours();
  return html`<${Level} title="Yours">${[['recipe', 'Recipes'], ['food', 'Foods'], ['pack', 'From packs'], ['fav', 'Favourites']].filter(([k]) => y[k].length).map(([k, name]) => html`<${Section} key=${k} title=${name}><${List} foods=${y[k]} own /></${Section}>`)}</${Level}>`;
}

/* ---------- the tab ---------- */
async function create() {
  const what = await choose({ title: 'New', options: [{ label: 'New food', value: 'food' }, { label: 'New recipe', value: 'recipe' }, { label: 'Scan a barcode', value: 'scan' }] });
  if (what === 'scan') { const food = await openScan(); if (food) openFood({ food }); }
  if (what === 'recipe' && await openRecipe()) toast('Recipe saved');
  if (what === 'food' && await openMyFood()) toast('Food saved');
}

function Front({ go }) {
  const y = yours(), mine = [...y.recipe, ...y.food, ...y.pack, ...y.fav], few = mine.length < 5;
  return html`${mine.length > 0 && html`<${Section} title="Yours" end=${!few && html`<button type="button" class="text-btn see" onClick=${() => go('yours')}>See all</button>`}><${List} foods=${few ? mine : mine.slice(0, 3)} own /></${Section}>`}
    <${Section} title="Categories"><div class="list pair icons">${kinds().map(k => html`<${Row} key=${k.key} glyph=${GLYPH[k.key] || 'fork-knife'} title=${k.name} val=${k.foods.length} chev onClick=${() => go(k.key)} />`)}</div></${Section}>
    <${Section} title="Rich in"><div class="chips">${RICH.map(k => html`<button type="button" key=${k} class="chip" onClick=${() => go('rich-' + k)}>${NAME[k]}</button>`)}</div></${Section}>`;
}
function Results({ q }) {
  const foods = useMemo(() => search(q), [q, S.foods]), name = q.trim(), make = async () => { if (await openMyFood({ name })) toast('Food saved'); };
  return html`<p class="sr" role="status">${foods.length ? plural(foods.length, foods.close ? 'similar food' : 'food') : 'Nothing found'}</p>
    ${foods.length ? html`<div class="found">${foods.close && html`<h2 class="cap">No exact match, but these are close</h2>`}<${List} key=${q} foods=${foods} />${foods.close && html`<div class="list more"><button type="button" class="row tint" onClick=${make}>Create a new food</button></div>`}</div>` : html`<div class="empty"><h2 class="t-3">Nothing called “${name}”</h2><p class="dim">Try another name for it, or add it yourself.</p><button type="button" class="btn go" onClick=${make}>Create a new food</button></div>`}`;
}

export function Foods() {
  const [level, go, moved] = useLevel(), [q, setQ] = useState('');
  if (level === 'yours') return html`<${Yours} />`;
  if (level.startsWith('rich-')) return html`<${Rich} k=${level.slice(5)} />`;
  const kind = level && kinds().find(k => k.key === level);
  if (kind) return html`<${Kind} key=${level} kind=${kind} />`;
  return html`<div class=${moved && 'returned'}><${Page} title="Foods" end=${html`<button type="button" class="btn small now-btn" onClick=${create}>New</button>`}>
    <${SearchBox} placeholder="Search foods" value=${q} onInput=${setQ} />
    ${q.trim() ? html`<${Results} q=${q} />` : html`<${Front} go=${go} />`}</${Page}></div>`;
}
