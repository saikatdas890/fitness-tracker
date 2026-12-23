/* Who reads photos: this device, Google Gemini or Claude. Resolves to true once the choice is ready to use. */
import { html, useState } from '../vendor/preact.js';
import { Sheet, confirm } from '../sheet.js';
import { Icon, Section, SwitchRow } from '../ui.js';
import { WAYS, choose, current, dropKey, hasKey, ready, saveKey, ways } from '../reader.js';
import { phone } from '../phone.js';

/* name, one line on what it costs and does, and what choosing it means */
const SAYS = {
  device: ['On this device', 'Free. Suggests dishes, not amounts.', 'You pick the dishes and how much of each. Photos stay on this device. The first one downloads the reader, about 25 MB, once.'],
  gemini: ['Google Gemini', 'Free key. Dishes and amounts.', 'Names the dishes and estimates how much there is. With a free key, Google limits how many photos you can send, and may use them to improve its products.'],
  claude: ['Claude', 'Paid key. Dishes and amounts.', 'Names the dishes and estimates how much there is. Anthropic charges you for each photo.']
};

export function ReaderSheet({ close }) {
  const [now, setNow] = useState(current()), [open, setOpen] = useState(now), [key, setKey] = useState(''), [keep, setKeep] = useState(true), [error, setError] = useState('');
  const done = () => close(ready());
  const pick = way => { setOpen(way); setKey(''); setError(''); if (choose(way)) setNow(way); };
  const save = async () => { const wrong = await saveKey(open, key.trim(), keep); if (wrong) return setError(wrong); choose(open); close(true); };
  const remove = async () => { if (!await confirm({ title: `Remove your ${open === 'claude' ? 'Anthropic' : 'Gemini'} key?`, message: 'Photos will be read on this device.', ok: 'Remove', bad: true })) return; await dropKey(open); choose('device'); setNow('device'); setOpen('device'); };
  const w = WAYS[open], has = hasKey(open);
  return html`<${Sheet} title="Photo reading" auto left=${null} right=${html`<button type="button" class="text-btn strong" onClick=${done}>Done</button>`}>
    <div class="list" role="radiogroup" aria-label="Who reads your photos">${ways().map(k => html`<button key=${k} type="button" class="row way" role="radio" aria-checked=${now === k} onClick=${() => pick(k)}>
      <span class="main"><span>${SAYS[k][0]}</span><span class="t-sub">${SAYS[k][1]}</span></span>${now === k ? html`<${Icon} name="check" w="bold" size=${20} class="yes" />` : !ready(k) && html`<span class="link">Add key</span>`}</button>`)}</div><p class="sec-f">${SAYS[open][2]}</p>
    ${open !== 'device' && html`<${Section} title=${open === 'claude' ? 'Anthropic key' : 'Gemini key'} foot=${html`Get a key from <a href=${w.url} target="_blank" rel="noopener">${w.site}</a>. ${open === 'claude' ? 'Make one for this app alone, with a low spending limit. ' : ''}It is sent only to ${w.who}. ${phone ? 'This iPhone keeps it in its keychain.' : 'A remembered key is encrypted, but whoever uses this browser can use it here, so don’t keep it on a shared computer.'}`}>
      <div class="list"><label class="row"><span>Key</span><input class="in" type="password" autocomplete="off" autocapitalize="off" spellcheck=${false} placeholder=${has ? 'Saved' : 'Paste it here'} value=${key} aria-invalid=${error ? 'true' : undefined} aria-describedby=${error ? 'key-error' : undefined} onInput=${e => { setKey(e.currentTarget.value); setError(''); }} onKeyDown=${e => { if (e.key === 'Enter' && key.trim()) save(); }} /></label>
        ${(!has || key) && html`<${SwitchRow} label="Remember on this device" checked=${keep} onChange=${setKeep} />`}
        ${has && !key && html`<button type="button" class="row bad" onClick=${remove}>Remove key</button>`}</div>
      ${error && html`<p class="wrong" id="key-error" role="alert">${error}</p>`}
      ${(!has || key) && html`<button type="button" class="btn go wide save" disabled=${!key.trim()} onClick=${save}>${has ? 'Replace key' : `Save and use ${open === 'claude' ? 'Claude' : 'Gemini'}`}</button>`}</${Section}>`}
  </${Sheet}>`;
}
