/* Settings, and the form parts that the welcome, water and weight screens share with it. Every change is saved as it is made. */
import { html, useEffect, useId, useRef, useState } from '../vendor/preact.js';
import { S, useStore, saveProf, patchDay, goals } from '../store.js';
import { Section, Row, Seg, SelectRow, Totals } from '../ui.js';
import { Sheet, Done, openSheet } from '../sheet.js';
import { K, MIN_KCAL } from '../nutrition.js';
import { today, fmt, VERSION } from '../util.js';
import { openReader, openData, openMoveSettings } from './index.js';

/* ---------- a number in a form ----------
   It is saved as soon as it makes sense, so nothing interrupts typing. A number outside lo to hi stays on screen, unsaved,
   and the reason shows once the person pauses or moves on. why(number, text) can give a reason of its own. */
/* 1,200 is twelve hundred, but 72,4 is 72.4 */
export const toNumber = text => Number(String(text).trim().replace(/^(\d*),(\d{1,2})$/, '$1.$2').replace(/,/g, '') || NaN);
const shown = value => value == null ? '' : fmt(value, 2);

export function RangeRow({ label, value, lo, hi, unit, whole, placeholder = 'Not set', why, onSave }) {
  const [text, setText] = useState(shown(value)), [paused, setPaused] = useState(false), typing = useRef(false), timer = useRef(), id = useId();
  useEffect(() => { if (!typing.current) setText(shown(value)); }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const reason = s => {
    if (!s.trim()) return ''; const n = toNumber(s);
    return why?.(n, s) || (n >= lo && n <= hi ? '' : `From ${fmt(lo)} to ${fmt(hi)}${unit ? ' ' + unit : ''}`);
  };
  const input = s => {
    typing.current = true; setText(s); setPaused(false); clearTimeout(timer.current); timer.current = setTimeout(() => setPaused(true), 900);
    if (!reason(s)) { const n = toNumber(s); onSave(Number.isNaN(n) ? null : whole ? Math.round(n) : n); }
  };
  const leave = () => { typing.current = false; clearTimeout(timer.current); setPaused(true); if (!reason(text)) setText(shown(value)); };
  const trouble = paused && reason(text);
  return html`<label class="row range"><span class="main">${label}</span>
    <input class="in num" type="text" inputmode=${whole ? 'numeric' : 'decimal'} enterkeyhint="done" autocomplete="off" placeholder=${placeholder} value=${text} aria-invalid=${trouble ? 'true' : undefined} aria-describedby=${trouble ? id : undefined}
      onInput=${e => input(e.currentTarget.value)} onBlur=${leave} onKeyDown=${e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    ${unit && text && html`<span class="unit">${unit}</span>`}${trouble && html`<span class="why t-foot" id=${id} role="alert">${trouble}</span>`}</label>`;
}

/* ---------- details about the person ---------- */
const bmi = (kg, cm) => kg / (cm / 100) ** 2;
/* below the healthy range for the height; false while the height isn't known */
export const tooLight = (kg, cm) => kg > 0 && cm > 0 && bmi(kg, cm) < 18.5;

/* Many people know their height in feet: "5.8", "5'8" or "5 8" is answered with the centimetres. */
export function feet(text) {
  const m = String(text).trim().match(/^([3-7])(?:\s*['’. ]\s*(\d{1,2}))?\s*["”]?$/), inches = m && Number(m[2] || 0);
  return m && inches < 12 ? `Height is in centimetres. ${m[1]} ft ${inches ? inches + ' in ' : ''}is ${Math.round((m[1] * 12 + inches) * 2.54)} cm.` : '';
}
/* A weight typed here is today's weight, so it shows on Today and in the history too. */
function setWeight(kg) { saveProf({ wt: kg }); if (kg) patchDay(today(), { weight: kg }); }

export function You() {
  const p = S.prof;
  return html`<div class="list">
    <${SelectRow} label="Sex" value=${p.sex} options=${[['', 'Not set'], ['f', 'Woman'], ['m', 'Man']]} onChange=${sex => saveProf({ sex })} />
    <${RangeRow} label="Age" value=${p.age} lo=${18} hi=${100} whole onSave=${age => saveProf({ age })} />
    <${RangeRow} label="Height" unit="cm" value=${p.ht} lo=${100} hi=${230} why=${(n, text) => feet(text)} onSave=${ht => saveProf({ ht })} />
    <${RangeRow} label="Weight" unit="kg" value=${p.wt} lo=${25} hi=${300} onSave=${setWeight} />
    <${SelectRow} label="Activity" value=${p.act ?? 0} options=${[[0, 'Mostly sitting'], [1, 'Moderate'], [2, 'Heavy']]} onChange=${act => saveProf({ act: +act })} />
    <${SelectRow} label="Goal" value=${p.goal || 'keep'} options=${[['keep', 'Maintain'], ['lose', 'Lose slowly'], ['gain', 'Gain slowly']]} onChange=${goal => saveProf({ goal })} />
  </div>`;
}
/* targets() in nutrition.js leaves calories alone here; this says why */
export const steady = () => S.prof.goal === 'lose' && tooLight(S.prof.wt, S.prof.ht) && 'At this height and weight, losing more isn’t advised, so the target keeps your weight steady.';

/* the day's target in four numbers, and what it is based on */
export function Target() {
  const t = goals();
  return html`<div class="target" aria-live="polite"><${Totals} sum=${K.map(k => t[k])} /><p class="sec-f">From ${t.how}.</p></div>`;
}

/* ---------- the screen ---------- */
export const CAUTION = 'Targets are for adults, and are a starting estimate, not medical advice. If you’re pregnant, breastfeeding, managing a condition or have had an eating disorder, get yours from a doctor or dietitian.';
const ACCENTS = [['', 'Green'], ['blue', 'Blue'], ['teal', 'Teal'], ['graphite', 'Graphite']];
const READER = { device: ['On this device', 'Photos are read on this device and go nowhere else.'], gemini: ['Google Gemini', 'Photos go to Google to be read.'], claude: ['Claude', 'Photos go to Anthropic to be read.'] };

const Accent = () => html`<div class="swatches" role="radiogroup" aria-label="Accent colour">${ACCENTS.map(([k, name]) => html`<label key=${k} data-accent=${k || 'green'}><input type="radio" name="accent" aria-label=${name} title=${name} checked=${(S.prof.accent || '') === k} onChange=${() => saveProf({ accent: k })} /></label>`)}</div>`;

/* pwa.js knows whether this browser can install the app; without it there is no such row */
function Install() {
  const [pwa, setPwa] = useState(null);
  useEffect(() => { import('../pwa.js').then(setPwa).catch(() => {}); }, []);
  return pwa?.canInstall?.() ? html`<${Section}><div class="list"><${Row} title="Install the app" chev onClick=${() => pwa.install()} /></div></${Section}>` : null;
}

export function SettingsSheet() {
  useStore();
  const p = S.prof, [reader, photos] = READER[globalThis.readers?.get()] || READER.device;
  return html`<${Sheet} title="Settings" left=${null} right=${html`<${Done} />`}>
    <${Target} />
    <${Section} foot=${steady()}><${You} /></${Section}>
    <${Section} foot=${CAUTION}><div class="list"><${RangeRow} label="Own calorie target" unit="kcal" placeholder="Calculated" value=${p.kcal} lo=${MIN_KCAL} hi=${6000} whole onSave=${kcal => saveProf({ kcal })}
      why=${n => n < MIN_KCAL && `The lowest target here is ${fmt(MIN_KCAL)} kcal. Going below that needs a doctor or dietitian.`} /></div></${Section}>
    <${Section}><div class="list"><${Row} title="Runs and walks" chev onClick=${() => openMoveSettings()} /></div></${Section}>
    <${Section} foot="Ideas on Today only include foods that fit."><div class="list"><${SelectRow} label="Diet" value=${p.diet} options=${[['', 'Any food'], ['egg', 'Vegetarian and egg'], ['veg', 'Vegetarian']]} onChange=${diet => saveProf({ diet })} /></div></${Section}>
    <${Section}><div class="card pad look"><${Seg} label="Appearance" value=${p.theme || ''} options=${[['', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']]} onChange=${theme => saveProf({ theme })} /><${Accent} /></div></${Section}>
    <${Section} foot=${`${photos} Only a small thumbnail is saved.`}><div class="list"><${Row} title="Photo reading" val=${reader} chev onClick=${() => openReader()} /></div></${Section}>
    <${Section}><div class="list"><${Row} title="Your data" chev onClick=${() => openData()} /><${Row} title="About the numbers" chev onClick=${() => openSheet(AboutSheet)} /></div></${Section}>
    <${Install} />
  </${Sheet}>`;
}

/* ---------- where the numbers come from ---------- */
const FACTS = [
  ['Sources', [
    ['Dishes', 'Indian Nutrient Databank (Vijayakumar and others, 2024), built on the ICMR-NIN food tables.'],
    ['Raw foods', 'Indian Food Composition Tables 2017.'],
    ['A few staples', 'UK CoFID food tables.'],
    ['Some dishes', 'Calculated by this app from a typical recipe.'],
    ['Packs', 'Open Food Facts, whose volunteers share it under the Open Database Licence.'],
    ['Daily amounts', 'ICMR-NIN 2020 allowances. Calories use the Mifflin-St Jeor equation.']]],
  ['What this app adjusts', [
    ['Fried food', 'The databank counts all 480 ml of frying oil as eaten. Here a fried dish takes up oil equal to 12% of its raw weight, or of its dough when it is stuffed, leaving out water for gravy, and a dry fried snack also loses 20% of that weight as water.'],
    ['Cooked weight', 'Some recipes left out the water a dish soaks up, or counted water that boils away. Those dishes are set to what they weigh once cooked.'],
    ['Servings', 'Servings as big as a whole batch are cut to one typical piece.'],
    ['Salt', 'The databank counts a teaspoon of salt as 2 g. Here it is 5 g, so sodium reads higher.'],
    ['Chicken', 'The Indian tables give skinless chicken far more fat than its own fatty acids add up to. Here the fatty acids are used.'],
    ['Left out', 'Soups with faulty stock values, so search won’t find them.']]],
  ['Limits', [
    ['Photos', 'Portions read from a photo are estimates. Hidden oil, ghee and sugar are easy to miss, so change the grams when you know better.'],
    ['Not tracked', 'Vitamins B12 and D.'],
    ['Cooking', 'Vitamins lost in cooking are not taken off, so vitamin C, folate and B1 read a little high.'],
    ['Targets', CAUTION]]]
];
function AboutSheet() {
  return html`<${Sheet} title="About the numbers" left=${null} right=${html`<${Done} />`}>
    ${FACTS.map(([title, facts], i) => html`<${Section} key=${title} class=${!i && 'first'} title=${title} foot=${i === 1 && 'These adjustments are this app’s own estimates.'}><div class="list about">${facts.map(([name, text]) => html`<div key=${name} class="row"><div class="main"><h3 class="t-head">${name}</h3><p class="t-sub dim">${text}</p></div></div>`)}</div></${Section}>`)}
    <p class="sec-f center">Fitness Tracker, version ${VERSION}</p>
  </${Sheet}>`;
}
