/* A food of one's own, copied from a label or worked out at home. Resolves to the saved food.
     food   edit this one, or start from it when it has no code yet (a pack that was looked up)
     bar    barcode it belongs to
     name   what the person was searching for */
import { html, useEffect, useMemo, useRef, useState } from '../vendor/preact.js';
import { saveFood } from '../store.js';
import { Sheet, confirm } from '../sheet.js';
import { Note, NumRow, Seg, TextRow } from '../ui.js';
import { byCode } from '../foods.js';
import { NAME, UNIT, at } from '../nutrition.js';
import { cap, fmt } from '../util.js';
import { LABEL, MAIN, doubt, fromLabel, singular, toLabel } from '../pack.js';

const UNITS = ['piece', 'packet', 'katori', 'bowl', 'plate', 'glass', 'cup', 'slice', 'biscuit', 'bar', 'scoop', 'tablespoon', 'teaspoon'];

/* what the form starts with; numbers are kept as they were typed, null means not given */
function starting({ food, bar, name = '' }) {
  if (!food) return { n: cap(name), brand: '', bar: bar || '', u: '', ug: null, per: 1, salt: false, values: {} };
  const none = food.u === '100 g';
  return { n: food.n, brand: food.brand || '', bar: food.bar || bar || '', u: none ? '' : food.u, ug: none ? null : food.ug, ...toLabel(food) };
}
/* the form as a food: a missing serving name is "serving", a missing weight 100 g */
function toFood(form, old) {
  const u = singular(form.u) || (form.ug || form.per === 1 ? 'serving' : '100 g'), ug = form.ug > 0 ? form.ug : 100;
  return { ...old, n: form.n.trim(), brand: form.brand.trim(), bar: form.bar, u, ug, kind: form.bar ? 'pack' : 'food', ...fromLabel({ ...form, ug }, old) };
}

export function MyFoodSheet({ food: old, bar, name, close }) {
  const first = useMemo(() => starting({ food: old, bar, name }), []), [form, set] = useState(first), top = useRef(), busy = useRef(false);
  const extra = LABEL.slice(MAIN), [more, setMore] = useState(() => extra.some(k => first.values[k] != null));
  const put = patch => set(f => ({ ...f, ...patch })), value = (k, x) => set(f => ({ ...f, values: { ...f.values, [k]: x } }));
  useEffect(() => { if (!first.n) top.current.querySelector('input').focus({ preventScroll: true }); }, []);

  const kcal = form.values.kcal, food = toFood(form, old), ready = form.n.trim() && kcal != null, ask = kcal != null && doubt(food);
  const note = useRef(); useEffect(() => { if (ask) note.current.scrollIntoView({ block: 'nearest' }); }, [!!ask]);
  const save = async e => { e.preventDefault(); if (!ready || busy.current) return; busy.current = true; const rec = await saveFood(food); close(rec && (byCode.get(rec.code) || rec)); };   // a failed save has its own message
  const changed = JSON.stringify(form) !== JSON.stringify(first);
  const leave = async () => !!await confirm({ title: old?.code ? 'Discard your changes?' : 'Discard this food?', ok: 'Discard', cancel: 'Keep editing', bad: true });

  const Value = k => html`<${NumRow} key=${k} label=${NAME[k]} value=${form.values[k] ?? null} unit=${UNIT[k]} min="0" placeholder=${k === 'kcal' ? 'Required' : ''} onInput=${x => value(k, x)} />`;
  return html`<${Sheet} title=${old?.code ? 'Edit food' : 'New food'} onDismiss=${changed ? leave : undefined} foot=${html`<button type="submit" form="my-food" class="btn go wide" disabled=${!ready}>Save food</button>`}>
    <form id="my-food" class="form" ref=${top} onSubmit=${save} autocomplete="off">
      <div class="list"><${TextRow} label="Name" value=${form.n} placeholder="Required" maxlength="120" onInput=${n => put({ n })} /><${TextRow} label="Brand" value=${form.brand} placeholder="Optional" maxlength="80" onInput=${brand => put({ brand })} />
        ${form.bar && html`<div class="row"><span>Barcode</span><span class="val num" style="margin-left:auto">${form.bar}</span></div>`}</div>
      <div><h3>One serving</h3><div class="list"><${TextRow} label="Unit" value=${form.u} placeholder="serving" maxlength="40" list="units" autocapitalize="none" onInput=${u => put({ u })} /><${NumRow} label="Weight" value=${form.ug} unit="g" min="1" max="5000" placeholder="100" onInput=${ug => put({ ug })} /></div>
        <datalist id="units">${UNITS.map(u => html`<option key=${u} value=${u} />`)}</datalist></div>
      <div><h3>Nutrition</h3><${Seg} label="Values are" value=${form.per} options=${[[1, 'Per serving'], [100, 'Per 100 g']]} onChange=${per => put({ per })} />
        <div class="list">${LABEL.slice(0, MAIN).map(Value)}
          ${more ? extra.map(k => k === 'na' ? html`<${Sodium} key="na" form=${form} put=${put} />` : Value(k)) : html`<button type="button" class="row tint" onClick=${() => setMore(true)}>Fibre, sugars, sodium and more</button>`}</div>
        ${kcal != null && html`<p class="sec-f num">${other(food)}</p>`}</div>
      ${ask && html`<div ref=${note}><${Note} icon="question"><p>${ask.text}</p>${ask.what === 'basis' && html`<button type="button" class="text-btn" onClick=${() => put({ per: 100 })}>Use per 100 g</button>`}</${Note}></div>`}
    </form></${Sheet}>`;
}

/* the calories the other way round, to compare with the pack */
const other = f => f.label.per === 100 ? (f.u === '100 g' ? '' : `${cap(f.u)} of ${fmt(f.ug)} g: ${fmt(f.v[0] * f.ug / 100, 0)} kcal.`) : `That is ${fmt(f.v[0], 0)} kcal per 100 g.`;

/* Labels give sodium in mg or salt in g. Typing one shows what it comes to as the other */
function Sodium({ form, put }) {
  const x = form.values.na, set = salt => na => put({ salt, values: { ...form.values, na } });
  return html`<${NumRow} label="Sodium" unit="mg" min="0" value=${form.salt ? null : x ?? null} placeholder=${form.salt && x != null ? fmt(x * 400, 0) : ''} onInput=${set(false)} />
    <${NumRow} label="Salt" unit="g" min="0" value=${form.salt ? x ?? null : null} placeholder=${!form.salt && x != null ? fmt(x / 400, 2) : ''} onInput=${set(true)} />`;
}
