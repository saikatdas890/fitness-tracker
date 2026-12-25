/* Pieces shared by the sheets for food. */
import { html, useMemo, useRef } from '../vendor/preact.js';
import { S, goals } from '../store.js';
import { Icon, Portion } from '../ui.js';
import { SLOTS } from '../nutrition.js';
import { byCode, short } from '../foods.js';
import { today, isDate, dayName, nice, fmt } from '../util.js';
import { together } from '../links.js';
import { changed, habits, kcalOf } from '../plate.js';

/* "Today", "Yesterday" or "Thu, 18 Dec" */
export const dayLabel = d => { const n = dayName(d); return n === 'Today' || n === 'Yesterday' ? n : nice(d, { weekday: 'short', day: 'numeric', month: 'short', year: d.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' }); };

/* an amount of a nutrient. Vitamins needed in tiny amounts get two decimals */
export const fine = (k, v) => fmt(v, goals()[k] < 5 && v < 9.95 ? 2 : undefined);

/* What this person eats, see habits() in plate.js, and own: what they eat together, see links.js. Read once for as long as a sheet is open, and again if the meals change underneath it */
export const useHabits = () => useMemo(() => ({ ...habits(S.meals.values()), own: together(S.meals.values()) }), [S.meals, S.meals.size]);

/* The meal as a sheet title that opens the phone's own menu. The day is only shown when it is not today. */
export const MealTitle = ({ slot, d, onChange }) => html`<label class="pull"><span>${slot}<${Icon} name="caret-down" w="bold" size=${13} /></span><select aria-label="Meal" value=${slot} onChange=${e => onChange(e.currentTarget.value)}>${SLOTS.map(s => html`<option key=${s} value=${s} selected=${s === slot}>${s}</option>`)}</select></label>${d !== today() && html`<small>${dayLabel(d)}</small>`}`;

/* a date in a form row; the whole row opens the phone's date picker */
export const DateRow = ({ label = 'Date', value, onChange }) => html`<label class="row date-row"><span>${label}</span><span class="sel"><span class="shown">${dayLabel(value)}</span><${Icon} name="caret-up-down" w="bold" size=${17} /></span>
  <input class="in" type="date" value=${value} max=${today()} onClick=${e => { try { e.currentTarget.showPicker(); } catch {} }} onChange=${e => { const d = e.currentTarget.value; if (isDate(d) && d <= today()) onChange(d); }} /></label>`;

/* One food with its amount: name and calories, then the stepper. onChange gets the whole item; onOpen: tapping the name; end: a button beside the amount */
export function ItemRow({ item, sub, onChange, onOpen, end, children }) {
  const name = short(item.n);
  return html`<div class="row item">
    <${onOpen ? 'button' : 'div'} type=${onOpen && 'button'} class="name" aria-label=${onOpen && `Facts for ${name}`} onClick=${onOpen}><span class="clip clip2">${name}</span>${sub && html`<span class="t-foot dim">${sub}</span>`}</${onOpen ? 'button' : 'div'}>
    <span class="val num"><b>${fmt(kcalOf([item]), 0)}</b> <small>kcal</small></span>
    <${Portion} food=${byCode.get(item.code)} item=${item} onChange=${p => onChange(changed(item, p))} />${end}${children}</div>`;
}

/* Runs one job at a time, so a double tap cannot open two sheets or save twice */
export function useOnce() {
  const busy = useRef(false);
  return job => async (...a) => { if (busy.current) return; busy.current = true; try { return await job(...a); } finally { busy.current = false; } };
}
