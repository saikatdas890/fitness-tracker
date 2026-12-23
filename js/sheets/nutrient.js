/* Vitamins and minerals: all of them against the daily allowance, and each one over time, with where it came from and which everyday foods hold most of it. */
import { html, useRef, useState } from '../vendor/preact.js';
import { S, useStore, dayMeals, daySum, hasMeals, goals } from '../store.js';
import { Sheet, Done } from '../sheet.js';
import { Section, Row, Seg, Empty } from '../ui.js';
import { today, daysBack, gapDays, nice, fmt, cap, plural } from '../util.js';
import { NAME, UNIT, CAP, at } from '../nutrition.js';
import { short, portion, itemOf } from '../foods.js';
import { sources, topSources } from '../ideas.js';
import { BarCard, MeterRow } from '../charts.js';
import { bars, barName, counted, mean, lowFirst, bare } from '../insights.js';
import { openFood, openNutrient } from './index.js';

/* what it does, in one sentence. General nutrition facts, no advice */
const ROLE = {
  p: 'Protein builds and repairs muscle and other tissue.',
  c: 'Carbohydrates are the body’s main source of energy.',
  f: 'Fat supplies energy and helps the body to absorb vitamins A, D, E and K.',
  fib: 'Fibre helps digestion and prevents constipation.',
  fe: 'Iron is needed to make red blood cells, which carry oxygen around the body.',
  ca: 'Calcium builds bones and teeth, and muscles need it to contract.',
  zn: 'Zinc is needed to make new cells and to heal wounds.',
  mg: 'Magnesium helps to turn food into energy, and muscles and nerves need it.',
  k: 'Potassium balances the fluids in the body and helps the heart muscle to work.',
  ph: 'Phosphorus builds bones and teeth and helps to release energy from food.',
  va: 'Vitamin A is needed for sight in dim light, for skin and for the immune system.',
  vc: 'Vitamin C helps wounds to heal and helps the body to absorb iron from plant foods.',
  fol: 'Folate is needed to make red blood cells, and matters most before and early in pregnancy.',
  b1: 'Thiamine helps to release energy from food and keeps nerves healthy.',
  b2: 'Riboflavin helps to release energy from food and keeps skin and eyes healthy.',
  b3: 'Niacin helps to release energy from food and keeps skin and nerves healthy.',
  b6: 'Vitamin B6 helps the body to use protein and to make haemoglobin.',
  na: 'Sodium comes mostly from salt, and a high intake raises blood pressure. 2,000 mg is about 5 g of salt.',
  sfa: 'A high intake of saturated fat raises cholesterol. Ghee, butter, cream and coconut hold a lot of it.'
};
/* vitamins needed in tiny amounts get two decimals */
const fine = (k, v) => fmt(v, goals()[k] < 5 && v < 9.95 ? 2 : undefined);
const plain = k => NAME[k].replace(/ \(.*/, '').replace(/^./, c => c.toLowerCase());

/* k: the nutrient, days: the dates its amount is averaged over */
export function NutrientSheet({ k, days = [S.date] }) {
  useStore();
  const now = today(), limit = CAP.some(c => c[0] === k), unit = UNIT[k], of = goals()[k], use = days.filter(hasMeals), n = use.length || 1, val = d => hasMeals(d) ? daySum(d)[at[k]] : null, v = use.reduce((a, d) => a + val(d), 0) / n;
  const share = x => `${fmt(x / of * 100, 0)}% of your ${fmt(of)} ${unit} ${limit ? 'limit' : 'target'}`;
  /* thirty days, or three months when the amount covers more than that. The bars it is made of are solid, the others pale */
  const far = gapDays(use[0] || now, now) > 29, span = !far ? daysBack(30) : n > 1 ? daysBack(91) : daysBack(30, use[0]), list = bars(span, val, now).map(b => ({ ...b, off: !use.some(d => d >= b.from && d <= b.to) }));
  const words = b => b.v == null ? { name: barName(b, now), unit: 'Nothing logged' } : { name: barName(b, now), big: fine(k, b.v), unit: b.from === b.to ? unit : `${unit} a day`, line: share(b.v) };
  const from = topSources(use.flatMap(d => dayMeals(d).flatMap(m => m.items)), k, n, 5), add = limit || ['c', 'f'].includes(k) ? [] : sources(k, S.prof.diet, 5);
  return html`<${Sheet} title=${NAME[k]} left=${null} right=${html`<${Done} />`}>
    <${BarCard} rest=${{ name: n > 1 ? `Average of ${n} days` : barName({ from: use[0] || days[0], to: use[0] || days[0] }, now), big: fine(k, v), unit, line: share(v) }} list=${list} words=${words} hue=${['p', 'c', 'f'].includes(k) && k}
      target=${of} goalName=${limit ? 'Limit' : 'Target'} over=${limit ? of : undefined} tick=${x => fine(k, x)} label=${`${NAME[k]} by ${list[0].from === list[0].to ? 'day' : 'week'}. ${fine(k, v)} ${unit}, ${share(v)}`} />
    <p class="sec-f">${ROLE[k]}</p>
    ${from.length > 0 && html`<${Section} title="Where it came from"><div class="list">${from.map(([name, x]) => html`<${Row} key=${name} title=${cap(name)} val=${`${fine(k, x)} ${unit}`} />`)}</div></${Section}>`}
    ${add.length > 0 && html`<${Section} title=${`Foods high in ${plain(k)}`}><div class="list">${add.map(([f, x]) => html`<${Row} key=${f.code} title=${short(f.n)} sub=${`${portion(itemOf(f))}, ${fmt(f.v[0] * f.ug / 100, 0)} kcal`} val=${`${fine(k, x)} ${unit}`} chev onClick=${() => openFood({ food: f, d: S.date })} />`)}</div></${Section}>`}
  </${Sheet}>`;
}

/* All of them, lowest first, for one day or the last seven */
export function NutrientsSheet({ by: first = 'day' }) {
  useStore();
  const [by, setBy] = useState(first), now = today(), t = goals(), order = useRef({}), days = (by === 'day' ? [S.date] : daysBack(7)).filter(hasMeals).map(d => ({ d, sum: daySum(d), items: dayMeals(d).flatMap(m => m.items) })), use = counted(days, now), sum = mean(use);
  /* a row never moves while the list is open: adding a food must not shuffle what someone is reading */
  const key = by + (by === 'day' ? S.date : '') + !!sum; if (sum && order.current.key !== key) order.current = { key, list: lowFirst(sum, t) };
  const row = (k, limit) => html`<${MeterRow} key=${k} name=${NAME[k]} value=${sum[at[k]]} of=${t[k]} cap=${limit} onClick=${() => openNutrient({ k, days: use.map(x => x.d) })} />`, blank = new Set(use.flatMap(x => x.items).filter(bare).map(i => i.code || i.n)).size;
  return html`<${Sheet} title="Vitamins and minerals" left=${null} right=${html`<${Done} />`}>
    <${Seg} label="Period" value=${by} options=${[['day', S.date === now ? 'Today' : nice(S.date)], ['week', '7 days']]} onChange=${setBy} />
    ${sum ? html`<${Section} foot=${[by === 'week' && `Daily average of ${plural(use.length, 'logged day')}.`, blank && `${plural(blank, 'food')} you logged ${blank === 1 ? 'has' : 'have'} no vitamin data, so the real amounts may be higher.`].filter(Boolean).join(' ')}><div class="list">${order.current.list.map(k => row(k))}</div></${Section}>
      <${Section} title="Keep under" foot=${`Allowances are from ICMR-NIN 2020 for adults${S.prof.sex ? '' : ', using the higher of the two values until your sex is set in Settings'}. Vitamins B12 and D are not here, because the Indian food tables have no usable values for them. Both often run low in India, and a blood test is the reliable check.`}><div class="list">${CAP.map(m => row(m[0], true))}</div></${Section}>`
    : html`<${Empty} icon="leaf" title=${by === 'week' ? 'Nothing logged in 7 days' : S.date === now ? 'Nothing logged today' : `Nothing logged on ${nice(S.date, { day: 'numeric', month: 'long' })}`}><p class="dim">Vitamins and minerals add up as you log meals.</p></${Empty}>`}
  </${Sheet}>`;
}
