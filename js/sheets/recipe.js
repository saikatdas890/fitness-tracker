/* A dish of one's own from its ingredients. Resolves to the saved recipe.
     food   the recipe to change */
import { html, useMemo, useRef, useState } from '../vendor/preact.js';
import { saveFood } from '../store.js';
import { Sheet, confirm } from '../sheet.js';
import { Icon, IconBtn, Note, NumRow, Portion, Swipe, TextRow, Totals } from '../ui.js';
import { byCode, measures, short } from '../foods.js';
import { MACRO, at } from '../nutrition.js';
import { cx, fmt } from '../util.js';
import { cook } from '../pack.js';
import { openPick } from './index.js';

const MOST = 60, HEAVY = 5000;   // ingredients in one recipe and grams in one serving, as in model.js
let count = 0;
const row = it => ({ key: ++count, it });

/* an ingredient with what its food holds now, in the same amount: the food may have been corrected since */
function renewed(it, self) {
  const f = it.src !== 'ai' && it.code !== self && byCode.get(it.code); if (!f) return it;
  const m = it.q && measures(f).find(x => x.one === it.m);
  return { ...it, n: f.n, u: f.u, ug: f.ug, v: f.v, g: m ? Math.round(it.q * m.g * 10) / 10 : it.g };
}

/* name and calories, then the amount, like the items of a meal */
const Part = ({ it, onChange, onRemove }) => html`<${Swipe} label="Remove" onDo=${onRemove}><div class="row part"><span class="clip clip2">${short(it.n)}</span><span class="val num"><b>${fmt(it.v[0] * it.g / 100, 0)}</b> <small>kcal</small></span>
  <${Portion} food=${byCode.get(it.code)} item=${it} onChange=${onChange} /><${IconBtn} icon="x" class="fill small" size=${14} label=${`Remove ${short(it.n)}`} onClick=${onRemove} /></div></${Swipe}>`;

export function RecipeSheet({ food: old, close }) {
  const first = useMemo(() => ({ n: old?.n || '', serves: old?.serves ?? null, out: old?.out || null }), []), [form, set] = useState(first);
  const [rows, setRows] = useState(() => (old?.parts || []).map(it => row(renewed(it, old.code)))), start = useRef(rows), busy = useRef(false);
  const put = patch => set(f => ({ ...f, ...patch })), parts = rows.map(r => r.it), serves = form.serves >= 1 ? form.serves : 0;
  const pot = cook(parts, serves || 1, form.out), heavy = serves > 0 && pot.ug > HEAVY, ready = form.n.trim() && parts.length && serves && !heavy;

  /* one thing at a time, so a double tap can't open two sheets or save twice */
  const once = job => async e => { e?.preventDefault(); if (busy.current) return; busy.current = true; try { await job(); } finally { busy.current = false; } };
  const add = once(async () => { const it = await openPick({ title: 'Add an ingredient' }); if (it) setRows(l => [...l, row(it)]); });
  const save = once(async () => {
    if (!ready) return;
    const rec = await saveFood({ ...old, n: form.n.trim(), kind: 'recipe', u: 'serving', ug: pot.ug, v: pot.v, parts, serves, out: form.out || 0 }); close(rec && (byCode.get(rec.code) || rec));
  });
  const changed = rows !== start.current || JSON.stringify(form) !== JSON.stringify(first);
  const leave = async () => !!await confirm({ title: old ? 'Discard your changes?' : 'Discard this recipe?', ok: 'Discard', cancel: 'Keep editing', bad: true });
  const macros = MACRO.map(([k, n]) => `${fmt(pot.pot[at[k]])} g ${n.toLowerCase()}`).join(', ');

  return html`<${Sheet} title=${old ? 'Edit recipe' : 'New recipe'} onDismiss=${changed ? leave : undefined}
      foot=${html`<div class="tally">${parts.length > 0 && html`<div aria-live="polite"><b class="num">${fmt((serves ? pot.each : pot.pot)[0], 0)} kcal</b><span class="t-sub dim">${serves ? 'in one serving' : 'in the pot'}</span></div>`}<button type="submit" form="recipe" key="save" class=${cx('btn go', !parts.length && 'wide')} disabled=${!ready}>Save recipe</button></div>`}>
    <form id="recipe" class="form" onSubmit=${save} autocomplete="off">
      <div class="list"><${TextRow} label="Name" value=${form.n} placeholder="Required" maxlength="120" onInput=${n => put({ n })} /></div>
      <div><h3>Ingredients</h3><div class="list">${rows.map(r => html`<${Part} key=${r.key} it=${r.it} onChange=${p => setRows(l => l.map(x => x.key === r.key ? { ...x, it: { ...x.it, ...p } } : x))} onRemove=${() => setRows(l => l.filter(x => x.key !== r.key))} />`)}
        ${rows.length < MOST && html`<button type="button" class="row tint" key="add" onClick=${add}><${Icon} name="plus" w="bold" size=${17} />Add an ingredient</button>`}</div></div>
      <div><h3>What it makes</h3><div class="list"><${NumRow} label="Servings" value=${form.serves} step="1" min="1" max="100" inputmode="numeric" placeholder="Required" onInput=${x => put({ serves: x && Math.min(100, Math.round(x)) })} />
        <${NumRow} label="Cooked weight" value=${form.out} unit="g" min="1" max="100000" placeholder=${pot.raw ? fmt(pot.raw, 0) : 'Optional'} onInput=${out => put({ out })} /></div>
        <p class="sec-f">${form.out ? '' : 'Weigh the cooked dish if you can. Otherwise the weight of the ingredients is used. '}Water that is added or boils off changes the values per 100 g, not per serving.</p></div>
      ${heavy && html`<${Note} icon="question">One serving would weigh ${fmt(pot.ug / 1000, 1)} kg. How many servings does it make?</${Note}>`}
      ${parts.length > 0 && html`<div><h3>${serves ? 'One serving' : 'The whole pot'}</h3><${Totals} sum=${serves ? pot.each : pot.pot} />${serves > 0 && html`<p class="sec-f num">The whole pot: ${fmt(pot.pot[0], 0)} kcal, ${macros}.</p>`}</div>`}
    </form></${Sheet}>`;
}
