/* Water and weight: log them, fix them, and see the last few. */
import { html, useEffect, useId, useRef, useState } from '../vendor/preact.js';
import { S, useStore, goals, water, weights, lastWeight, addWater, leaveDemo, patchDay, saveProf, saveWeight } from '../store.js';
import { Icon, Section, Row, Swipe, Meter } from '../ui.js';
import { Sheet, Done, confirm } from '../sheet.js';
import { toast } from '../notify.js';
import { today, nice, dayName, daysBack, gapDays, isDate, fmt, plural, clamp, cx } from '../util.js';
import { keepData } from '../files.js';
import { RangeRow, toNumber, tooLight } from './settings.js';

const TextBtn = ({ onClick, children }) => html`<button type="button" class="text-btn" onClick=${onClick}>${children}</button>`;

/* ---------- water ---------- */
const GLASS = 250, BOTTLE = 500, MOST = 20000;

/* One tumbler for each glass of the goal, filled as far as the day has got. Tap one to say "this many so far", or the last full one to empty it. */
function Glasses({ ml, glass, goal, onSet }) {
  const name = useId(), full = ml / glass, count = Math.max(Math.ceil(goal / glass), Math.ceil(full - .01));
  if (count > 16) return html`<${Meter} value=${ml} of=${goal} />`;   // tiny glasses, or a very large goal
  return html`<div class="glasses" role="radiogroup" aria-label="Glasses so far" style=${`--n:${count > 8 ? Math.ceil(count / 2) : count}`}>${Array.from({ length: count }, (_, i) => {
    const n = i + 1, exact = Math.abs(full - n) < .01, level = clamp(full - i, 0, 1);
    return html`<label key=${n}><input type="radio" name=${name} checked=${exact} aria-label=${plural(n, 'glass', 'glasses')} onClick=${() => onSet((exact ? i : n) * glass)} />
      <svg viewBox="0 0 28 36" aria-hidden="true"><clipPath id=${name + n}><path d="M4 0h20a4 4 0 0 1 4 4.4l-2.5 27A5 5 0 0 1 20.500 36h-13a5 5 0 0 1-5-4.600L0 4.400A4 4 0 0 1 4 0z" /></clipPath><g clip-path=${`url(#${name + n})`}><rect class="track" width="28" height="36" /><rect class="level" width="28" height="36" style=${`transform:translateY(${37 * (1 - level)}px)`} /></g></svg></label>`;
  })}</div>`;
}

/* each bar fills up to the goal */
const Week = ({ days, goal }) => html`<ol class="card pad week7 c-water">${days.map(d => html`<li key=${d} class=${cx(d === today() && 'now')}><i aria-hidden="true"><u style=${`height:${Math.min(100, water(d) / goal * 100)}%`}></u></i><span aria-hidden="true">${nice(d, { weekday: 'narrow' })}</span><span class="sr">${nice(d, { weekday: 'long' })}: ${fmt(water(d), 0)} ml</span></li>`)}</ol>`;

/* over the days that have something logged; null until there are two of them */
function average(days) { const l = days.map(water).filter(Boolean); return l.length > 1 ? Math.round(l.reduce((a, x) => a + x, 0) / l.length / 10) * 10 : null; }

export function WaterSheet({ d = today() }) {
  useStore();
  const [past, setPast] = useState([]), [other, setOther] = useState('');
  const ml = water(d), goal = goals().water, glass = S.prof.glass || GLASS, extra = toNumber(other), extraOk = extra >= 1 && extra <= 5000, days = daysBack(7, d), mean = average(days);
  const add = n => { if (S.demo && n > 0) leaveDemo(); const was = water(d), by = clamp(was + n, 0, MOST) - was; if (!by) return; setPast(p => [...p, by]); addWater(d, by); keepData(); };
  const undo = () => { addWater(d, -past.at(-1)); setPast(past.slice(0, -1)); };
  const addOther = () => { if (extraOk) { add(extra); setOther(''); } };
  const Plus = () => html`<span class="disc tint-disc"><${Icon} name="plus" w="bold" size=${15} /></span>`;
  return html`<${Sheet} title="Water" left=${past.length ? html`<${TextBtn} onClick=${undo}>Undo</${TextBtn}>` : null} right=${html`<${Done} />`}>
    <div class="card pad water c-water"><p class="t-sub dim">${dayName(d)}</p>
      <div class="figure" aria-live="polite">${fmt(ml, 0)}<small> ml</small></div><p class="t-sub dim num">of ${fmt(goal, 0)} ml</p>
      <${Glasses} ml=${ml} glass=${glass} goal=${goal} onSet=${n => add(n - ml)} /></div>
    <div class="list add-water">
      <${Row} title="Glass" val=${`${fmt(glass)} ml`} aria-label=${`Add a glass, ${fmt(glass)} ml`} onClick=${() => add(glass)}><${Plus} /></${Row}>
      <${Row} title="Bottle" val=${`${BOTTLE} ml`} aria-label=${`Add a bottle, ${BOTTLE} ml`} onClick=${() => add(BOTTLE)}><${Plus} /></${Row}>
      <div class="row"><label class="main other"><span>Other amount</span><input class="in num" type="text" inputmode="numeric" enterkeyhint="done" autocomplete="off" placeholder="0" value=${other} onInput=${e => setOther(e.currentTarget.value)} onKeyDown=${e => { if (e.key === 'Enter') addOther(); }} /><span class="unit">ml</span></label><button type="button" class="ico small fill tint" aria-label="Add this amount" disabled=${!extraOk} onClick=${addOther}><${Icon} name="plus" w="bold" size=${15} /></button></div>
    </div>
    <${Section} title=${d === today() ? 'Last 7 days' : `7 days to ${nice(d)}`} end=${mean && html`<span class="t-sub dim num">${fmt(mean)} ml on average</span>`}><${Week} days=${days} goal=${goal} /></${Section}>
    <${Section} foot="ICMR-NIN suggests about 2 litres a day for a healthy adult, other drinks included, and more in hot weather or with hard exercise."><div class="list">
      <${RangeRow} label="Daily goal" unit="ml" value=${goal} lo=${500} hi=${6000} whole onSave=${n => saveProf({ water: n })} />
      <${RangeRow} label="Size of a glass" unit="ml" value=${glass} lo=${50} hi=${1000} whole onSave=${n => saveProf({ glass: n })} /></div></${Section}>
  </${Sheet}>`;
}

/* ---------- weight ---------- */
const LO = 25, HI = 300;
const one = kg => (Math.round(kg * 10) / 10).toFixed(1);
const when = d => gapDays(d, today()) < 2 ? dayName(d) : nice(d, { weekday: 'short', day: 'numeric', month: 'short', year: d.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' });
/* a slip such as 7.24 or 742 for 72.4 is worth a question */
export const farOff = (kg, last) => last > 0 && Math.abs(kg - last) > last * .1;

/* runs fn on press, then again and again while the button is held */
function useHold(fn) {
  const run = useRef(fn), timer = useRef(); run.current = fn;
  const stop = () => clearTimeout(timer.current), again = wait => { timer.current = setTimeout(() => { run.current(); again(70); }, wait); };
  return { onClick: () => run.current(), onPointerDown: () => again(450), onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop, onContextMenu: e => e.preventDefault() };
}

function History({ onPick, onRemove }) {
  const [all, setAll] = useState(false), list = weights().reverse(), few = all || list.length < 13 ? list : list.slice(0, 10); if (!list.length) return null;
  return html`<${Section} title="History"><div class="list">${few.map(([d, kg]) => html`<${Swipe} key=${d} label=${html`Delete<span class="sr"> ${when(d)}</span>`} onDo=${() => onRemove(d)}><${Row} title=${when(d)} val=${`${one(kg)} kg`} onClick=${() => onPick(d)} /></${Swipe}>`)}
    ${few.length < list.length && html`<${Row} class="tint" title=${`Show all ${fmt(list.length)}`} onClick=${() => setAll(true)} />`}</div></${Section}>`;
}

export function WeightSheet({ d = today(), close }) {
  useStore();
  const at = day => S.days.get(day)?.weight, first = at(d) ?? lastWeight();
  const [date, setDate] = useState(d), [text, setText] = useState(first ? one(first) : ''), [gone, setGone] = useState(null), box = useRef(), field = useRef();
  useEffect(() => { if (!text) field.current.focus(); }, []);   // nothing to adjust yet, so go straight to typing
  const kg = Math.round(toNumber(text) * 10) / 10, ok = kg >= LO && kg <= HI, wrong = text.trim() && !ok;
  const nudge = by => setText(t => one(clamp((toNumber(t) || LO) + by, LO, HI))), less = useHold(() => nudge(-.1)), more = useHold(() => nudge(.1));
  const pick = day => { setDate(day); if (at(day)) setText(one(at(day))); };
  const save = async () => {
    const last = lastWeight(), was = at(date) || 0, wt = S.prof.wt; if (!ok) return;
    if (farOff(kg, last) && !await confirm({ title: `Save ${fmt(kg, 1)} kg?`, message: `The last weight here is ${fmt(last, 1)} kg.`, ok: 'Save', cancel: 'Change it' })) return;
    saveWeight(date, kg); keepData(); close();
    toast('Weight saved', 'Undo', () => { patchDay(date, { weight: was }); saveProf({ wt }); });
  };
  const remove = day => { setGone([day, at(day)]); saveWeight(day, 0); };   // saveWeight, so targets go back to the latest one left
  const restore = () => { saveWeight(...gone); setGone(null); };
  return html`<${Sheet} title="Weight" auto=${!weights().length} right=${gone && html`<${TextBtn} onClick=${restore}>Undo</${TextBtn}>`}
    foot=${html`<button type="button" class="btn go wide" disabled=${!ok} onClick=${save}>Save</button>`}>
    <div class="list" ref=${box}>
      <div class="weigh"><button type="button" class="ico fill tint" aria-label="0.1 kg less" disabled=${!ok || kg <= LO} ...${less}><${Icon} name="minus" w="bold" size=${18} /></button>
        <label class="figure"><span class="fit"><span aria-hidden="true">${text || '0.0'}</span><input type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" aria-label="Weight in kilograms" placeholder="0.0" value=${text} ref=${field} onFocus=${e => e.currentTarget.select()} onInput=${e => setText(e.currentTarget.value)} onKeyDown=${e => { if (e.key === 'Enter') save(); }} /></span><small> kg</small></label>
        <button type="button" class="ico fill tint" aria-label="0.1 kg more" disabled=${!ok || kg >= HI} ...${more}><${Icon} name="plus" w="bold" size=${18} /></button></div>
      <label class="row"><span class="main">Date</span><span class="val">${when(date)}</span><input type="date" class="date" value=${date} max=${today()} onChange=${e => { const v = e.currentTarget.value; if (isDate(v) && v <= today()) pick(v); }} /></label>
    </div>
    ${wrong && html`<p class="sec-f" role="alert">Between ${LO} and ${HI} kg, such as 72.4.</p>`}
    <div class="list goal-row"><${RangeRow} label="Goal weight" unit="kg" value=${S.prof.goalWt} lo=${30} hi=${HI} onSave=${goalWt => saveProf({ goalWt })}
      why=${n => tooLight(n, S.prof.ht) && 'This is below the healthy range for your height, so it isn’t set; talk to a doctor first.'} /></div>
    <${History} onPick=${day => { pick(day); box.current.scrollIntoView({ block: 'end' }); }} onRemove=${remove} />
  </${Sheet}>`;
}
