/* Settings for recording runs and walks. */
import { html, useEffect, useState } from '../vendor/preact.js';
import { S, useStore, saveProf, burns } from '../store.js';
import { Section, Row, SelectRow, SwitchRow } from '../ui.js';
import { Sheet, Done, alertBox, choose } from '../sheet.js';
import { UNITS } from '../track.js';
import { maxHr } from '../move.js';
import { phone } from '../phone.js';
import { unit } from '../activity.js';
import { RangeRow } from './settings.js';

/* what only the iPhone app can do */
function Phone() {
  const p = S.prof, [can, setCan] = useState(null), [looking, setLooking] = useState(false), sorry = e => alertBox({ title: 'That didn’t work', message: String(e.message || e) }), ask = (what, data) => phone.ask(what, data).then(setCan, sorry);
  const strap = async () => {
    if (looking) return; setLooking(true); const found = await phone.ask('scan').catch(e => { sorry(e); return null; }); setLooking(false); if (!found) return;
    if (!found.length) return alertBox({ title: 'Nothing found', message: 'Put the strap or band on, so that it is awake. A watch has to be set to share its heart rate over Bluetooth.' });
    const i = await choose({ title: 'Heart rate strap', options: found.map((f, i) => ({ label: f.name, value: i + 1 })) }); if (i) ask('strap', found[i - 1]);
  };
  useEffect(() => { ask('can'); return phone.on('can', setCan); }, []); if (!can) return null;
  return html`<${Section} foot="Once you have walked or run for this long, it is recorded without opening the app. That needs location access set to “Always”, and uses a little more battery.">
      <div class="list"><${SwitchRow} label="Record by itself" checked=${!!p.auto} onChange=${async on => { await saveProf({ auto: on }); ask('auto', { on, least: p.least || 10 }); }} />
        ${!!p.auto && html`<${SelectRow} label="At least" value=${p.least || 10} options=${[[5, '5 minutes'], [10, '10 minutes'], [15, '15 minutes'], [20, '20 minutes'], [30, '30 minutes']]} onChange=${async n => { await saveProf({ least: +n }); ask('auto', { on: true, least: +n }); }} />`}</div>
      ${!!p.auto && can.location !== 'always' && html`<div class="list after"><${Row} class="tint" title="Allow location always" sub="Now it only works while the app is open" onClick=${() => ask('settings')} /></div>`}</${Section}>
    <${Section} foot="Brings in runs, walks, steps and heart rate from your watch and other apps, and saves what you record here to Apple Health."><div class="list"><${SwitchRow} label="Apple Health" checked=${!!can.health} onChange=${on => ask('health', { on })} /></div></${Section}>
    <${Section} foot="Any strap or band with Bluetooth heart rate works. It connects by itself when you record."><div class="list"><${Row} title="Heart rate strap" val=${looking ? 'Looking…' : can.strap || 'None'} chev=${!can.strap} onClick=${can.strap ? undefined : strap} />
      ${can.strap && html`<${Row} class="bad" title="Forget it" onClick=${() => ask('strap', {})} />`}</div></${Section}>`;
}

export function MoveSettingsSheet() {
  useStore(); const p = S.prof, u = unit(), U = UNITS[u].m;
  return html`<${Sheet} title="Runs and walks" left=${null} right=${html`<${Done} />`}>
    <${Section} class="first"><div class="list"><${SelectRow} label="Distance in" value=${u} options=${[['km', 'Kilometres'], ['mi', 'Miles']]} onChange=${unit => saveProf({ unit })} />
      <${RangeRow} label="Weekly goal" unit=${u} placeholder="None" value=${p.week ? Math.round(p.week / U * 10) / 10 : null} lo=${1} hi=${300} onSave=${n => saveProf({ week: n ? n * U : 0 })} /></div></${Section}>
    <${Section} foot="When standing doesn’t pause it, waiting at a crossing counts towards your time."><div class="list"><${SwitchRow} label="Pause when I stand still" checked=${p.still !== 0} onChange=${still => saveProf({ still })} />
      <${SwitchRow} label="Spoken updates" sub=${`Time and pace at every ${UNITS[u].one}`} checked=${p.say !== 0} onChange=${say => saveProf({ say })} /></div></${Section}>
    ${phone && html`<${Phone} />`}
    <${Section} foot=${`Adds what you burned to the day’s target on Today. ${p.act ? 'Your target already counts on an active day, so this is off unless you turn it on.' : 'Your target is for a day of mostly sitting, so this is on unless you turn it off.'}`}><div class="list"><${SwitchRow} label="Add activity to calories" checked=${burns()} onChange=${burn => saveProf({ burn })} /></div></${Section}>
    <${Section} foot="Used for the heart rate zones. By age it is 208 minus 0.7 times your age, which can be 10 beats off either way."><div class="list"><${RangeRow} label="Highest heart rate" unit="bpm" placeholder=${maxHr({ age: p.age }) ? `${maxHr({ age: p.age })}, by age` : 'Not set'} value=${p.hrMax} lo=${120} hi=${230} whole onSave=${hrMax => saveProf({ hrMax })} /></div></${Section}>
    <${Section} foot="The map under a route comes from OpenFreeMap, which can tell from the pictures it sends which area you look at. With this off, routes are drawn without a map."><div class="list"><${SwitchRow} label="Show maps" checked=${p.map !== 0} onChange=${map => saveProf({ map })} /></div></${Section}>
  </${Sheet}>`;
}
