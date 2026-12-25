/* One food: what an amount of it holds, and the button that logs it or hands it back to the sheet that asked.
     food          from the table, or one of the person's own; can be missing when item is given
     item          start from this amount and these values instead of one usual serving
     slot, d       the meal and day to log to; both can be changed here
     pick, ok      resolve to the item instead of logging it, and what the button says then */
import { html, useEffect, useMemo, useRef, useState } from '../vendor/preact.js';
import { S, useStore, dayMeals, daySum, goals, hasMeals, isFav, toggleFav, openSlot, logItems, removeFood } from '../store.js';
import { Sheet } from '../sheet.js';
import { IconBtn, Portion, Row, Section, SelectRow, Totals } from '../ui.js';
import { K, SLOTS, MIC, NAME, UNIT, at, nowSlot, plain, sumItems } from '../nutrition.js';
import { byCode, itemOf, itemSource, local, portion, short } from '../foods.js';
import { lowIn } from '../insights.js';
import { alike, goesWith } from '../links.js';
import { changed, keyOf, sized } from '../plate.js';
import { daysBack, fmt, today } from '../util.js';
import { openFood, openMyFood, openRecipe } from './index.js';
import { DateRow, fine, useHabits, useOnce } from './parts.js';

const LABEL = ['sug', 'fib', 'sfa', 'na'], VITAMINS = MIC.map(m => m[0]).filter(k => k !== 'fib');

/* two decimals under 1, because a day's B vitamins are only a milligram or two. has: the values a pack's label or the person gave; the others are unknown, not zero */
function Fact({ k, sum, of, has }) {
  const x = sum[at[k]], known = !has || has.includes(k);
  return html`<div class="row"><span class="main">${NAME[k]}</span><span class="val num">${known ? `${fmt(x, x < .995 ? 2 : undefined)} ${UNIT[k]}` : 'Not listed'}</span>${of && known && html`<span class="share num">${fmt(x / of[k] * 100, 0)}%</span>`}</div>`;
}

/* what is usually eaten with it */
function Beside({ it, slot, onOpen }) {
  const { own, last } = useHabits(), list = goesWith([it], { slot, own, last, diet: S.prof.diet });
  return list.length > 0 && html`<${Section} title="Goes with it"><div class="chips">${list.map(x => html`<button type="button" class="chip" key=${keyOf(x)} onClick=${() => onOpen({ food: byCode.get(x.code), item: x })}>${short(x.n)}</button>`)}</div></${Section}>`;
}
/* foods of the same kind with more of what the last seven days were low in */
function Similar({ food, onOpen }) {
  const t = goals(), much = (f, k) => f.v[at[k]] * f.ug / 100, low = useMemo(() => lowIn(daysBack(8).filter(x => x !== today() && hasMeals(x)).map(x => ({ d: x, sum: daySum(x), meals: dayMeals(x) })), t), [S.meals, S.meals.size]);
  let list = []; const k = low.slice(0, 3).find(k => (list = alike(food, k, { diet: S.prof.diet, least: t[k] * .05 })).length); if (!k) return null;
  return html`<${Section} title=${`Similar, with more ${plain(k)}`} foot="Chosen for what the last seven days were low in."><div class="list">${list.map(f => html`<${Row} key=${f.code} title=${short(f.n)} sub=${`${portion(itemOf(f))}, ${fmt(f.v[0] * f.ug / 100, 0)} kcal`} val=${`+${fine(k, much(f, k) - much(food, k))} ${UNIT[k]}`} chev onClick=${() => onOpen({ food: f })} />`)}</div></${Section}>`;
}

export function FoodSheet({ food: given, item, slot: first, d: from = S.date, pick, ok = 'Add', close }) {
  useStore();
  const [food, setFood] = useState(given), [it, setIt] = useState(() => item || itemOf(given)), [slot, setSlot] = useState(() => first || openSlot(from, nowSlot())), [d, setD] = useState(from);
  const name = useRef(), [gone, setGone] = useState(false), one = useOnce(), sum = sumItems([it]), t = goals(), mine = S.foods.get(food?.code), has = food?.label?.has || (!it.code && it.src === 'me' ? K.filter((k, i) => it.v[i] > 0) : undefined), fav = food?.code && isFav(food.code);
  useEffect(() => {   // the name moves into the title bar once it has scrolled away
    const io = new IntersectionObserver(([e]) => setGone(!e.isIntersecting), { root: name.current.closest('.sheet-body') }); io.observe(name.current); return () => io.disconnect();
  }, []);
  const add = one(() => { close(pick ? it : true); if (!pick) logItems({ d, slot, items: [it] }); });
  const other = one(x => openFood({ ...x, slot, d }));
  const edit = one(async () => {
    const saved = await (mine.kind === 'recipe' ? openRecipe : openMyFood)({ food: mine }), now = saved && byCode.get(saved.code);
    if (now) { setFood(now); setIt(sized(now, it)); }
  });
  return html`<${Sheet} label=${short(it.n)} title=${gone ? short(it.n) : ''} class="food" 
      right=${food?.code && html`<${IconBtn} icon="star" w=${fav ? 'fill' : 'bold'} size=${20} class=${fav && 'tint'} label="Favourite" aria-pressed=${!!fav} onClick=${() => toggleFav(food.code)} />`}
      foot=${html`<button type="button" class="btn go wide" onClick=${add}>${pick ? ok : `Add to ${slot.toLowerCase()}`}</button>`}>
    <div class="food-h" ref=${name}><h3 class="t-1">${short(it.n)}</h3>${(food?.brand || local(it.n)) && html`<p class="dim">${food?.brand || local(it.n)}</p>`}</div>
    <div class="stack">
      <${Totals} sum=${sum} />
      <div class="list"><div class="row"><span>Amount</span><${Portion} food=${food} item=${it} onChange=${p => setIt(changed(it, p))} /></div>
        ${!pick && html`<${SelectRow} label="Meal" value=${slot} options=${SLOTS.map(s => [s, s])} onChange=${setSlot} />`}${!pick && from !== today() && html`<${DateRow} label="Day" value=${d} onChange=${setD} />`}</div>
    </div>
    ${!pick && html`<${Beside} it=${it} slot=${slot} onOpen=${other} />`}
    <${Section} title="Nutrition facts" end=${html`<span class="t-sub dim num">${portion(it)}</span>`}><div class="list facts">${LABEL.map(k => html`<${Fact} key=${k} k=${k} sum=${sum} has=${has} />`)}</div></${Section}>
    <${Section} title="Vitamins and minerals" end=${html`<span class="t-sub dim">Daily share</span>`} foot=${`Source: ${itemSource(it)}. The share is of the daily allowance set by ICMR-NIN in 2020.`}><div class="list facts">${VITAMINS.map(k => html`<${Fact} key=${k} k=${k} sum=${sum} of=${t} has=${has} />`)}</div></${Section}>
    ${!pick && food?.cat >= 0 && html`<${Similar} food=${food} onOpen=${other} />`}
    ${mine && html`<div class="list sec"><button type="button" class="row tint" onClick=${edit}>${mine.kind === 'recipe' ? 'Edit recipe' : 'Edit food'}</button><button type="button" class="row bad" onClick=${one(() => { close(); removeFood(mine); })}>${mine.kind === 'recipe' ? 'Delete recipe' : 'Delete food'}</button></div>`}
  </${Sheet}>`;
}
