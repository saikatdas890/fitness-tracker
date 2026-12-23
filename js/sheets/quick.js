/* Calories typed in by hand, for when only the number is known. Resolves to a meal item. */
import { html, useEffect, useRef, useState } from '../vendor/preact.js';
import { Sheet } from '../sheet.js';
import { NumRow, Note, TextRow } from '../ui.js';
import { quickItem } from '../plate.js';

export function QuickSheet({ close }) {
  const [v, set] = useState({ kcal: '' }), [bad, setBad] = useState(null), form = useRef();
  useEffect(() => { form.current.elements.kcal.focus({ preventScroll: true }); }, []);
  const put = k => x => { set(o => ({ ...o, [k]: x })); setBad(null); };
  const add = e => {
    e.preventDefault(); const r = quickItem({ ...v, kcal: +v.kcal }); if (r.item) return close(r.item);
    setBad(r); form.current.elements[r.field].focus();
  };
  const row = (k, label) => html`<${NumRow} label=${label} name=${k} unit="g" placeholder="Optional" min="0" value=${v[k]} aria-invalid=${bad?.field === k} onInput=${put(k)} />`;
  return html`<${Sheet} title="Calories" auto foot=${html`<button type="submit" form="quick" class="btn go wide" disabled=${!v.kcal}>Add</button>`}>
    <form id="quick" class="stack" ref=${form} onSubmit=${add} novalidate>
      <label class="card big-in"><input name="kcal" type="number" inputmode="numeric" min="1" placeholder="0" aria-label="Calories" aria-invalid=${bad?.field === 'kcal'} value=${v.kcal} style=${`width:${Math.max(1, String(v.kcal).length)}ch`} onInput=${e => put('kcal')(e.currentTarget.value)} /><span>kcal</span></label>
      ${bad && html`<${Note} warn>${bad.error}</${Note}>`}
      <div class="list"><${TextRow} label="Name" name="name" placeholder="Optional" maxlength="80" enterkeyhint="done" autocomplete="off" value=${v.name} onInput=${put('name')} />${row('p', 'Protein')}${row('c', 'Carbs')}${row('f', 'Fat')}</div>
    </form></${Sheet}>`;
}
