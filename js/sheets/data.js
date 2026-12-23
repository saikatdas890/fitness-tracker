/* Your data: back up, restore, export and delete. The welcome screen restores through the same steps. */
import { html, useEffect, useState } from '../vendor/preact.js';
import { S, useStore, everything, restore, leaveDemo } from '../store.js';
import { Section, Row, Note } from '../ui.js';
import { Sheet, Done, openSheet, closeSheets, confirm, alertBox } from '../sheet.js';
import { toast } from '../notify.js';
import { drop } from '../live.js';
import { phone } from '../phone.js';
import { today, isDate, nice, gapDays, dayName } from '../util.js';
import { backupName, packBackup, readBackup, contents, describe, mealsCsv, daysCsv, runsCsv, keepData, isKept } from '../files.js';
import { giveFile } from '../give.js';

const list = kind => [...S[kind].values()];
const here = () => contents({ meals: list('meals'), days: list('days'), foods: list('foods'), combos: list('combos'), runs: list('runs') });

/* when the last backup was made, remembered in this browser */
const LAST = 'ft-backup';
const lastBackup = () => { try { const d = localStorage.getItem(LAST); return isDate(d) ? d : ''; } catch { return ''; } };
const noteBackup = () => { try { localStorage.setItem(LAST, today()); } catch {} };
const ago = d => gapDays(d, today()) < 2 ? dayName(d) : nice(d, { day: 'numeric', month: 'short', year: d.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' });

/* ---------- restoring ---------- */
/* Android files backups under several types, depending on the app that saved them, so all of those can be chosen; readBackup() then checks what is inside. */
const LARGE = 3e8;   // bytes. Ten years of meals with photos and daily runs stay well below it
const TYPES = '.json,application/json,text/json,text/plain,text/csv,application/octet-stream';
export const FilePick = ({ class: c, onFile, children }) => html`<label class=${c}>${children}<input type="file" class="sr" accept=${TYPES} onChange=${e => { const f = e.currentTarget.files[0]; e.currentTarget.value = ''; if (f) onFile(f); }} /></label>`;

/* Shows what is in a chosen file and restores it. Resolves to true once that is done, with every sheet closed. */
export async function restoreFrom(file) {
  let found; try { if (file.size > LARGE) throw new Error('This file is far too large to be a backup.'); found = readBackup(await file.text()); } catch (e) { await alertBox({ title: 'This file can’t be restored', message: e.message }); return false; }
  if (S.demo) leaveDemo();
  if (!await openSheet(RestoreSheet, { found })) return false;
  closeSheets(); toast('Backup restored'); return true;
}
function RestoreSheet({ found, close }) {
  const [busy, setBusy] = useState(false), mine = here();
  const go = async mode => {
    if (mode === 'replace' && mine && !await confirm({ title: 'Replace what is here?', message: `This deletes ${mine} from this browser.`, ok: 'Replace', bad: true })) return;
    setBusy(true);
    try { await restore(found, mode); close(true); }
    catch { setBusy(false); alertBox({ title: 'That didn’t work', message: 'Nothing was changed. The browser may be out of space.' }); }
  };
  return html`<${Sheet} title="Restore a backup" auto onDismiss=${() => !busy}>
    <p class="card pad">${describe(found)}.</p>
    <div class="list picks" aria-busy=${busy}>${busy ? html`<div class="row dim" role="status">Restoring…</div>` : !mine
      ? html`<${Row} class="tint" title="Restore" onClick=${() => go('replace')} />`   // nothing here to keep, so take the settings from the file too
      : html`<${Row} class="tint" title="Merge" sub="Adds what is in the file. Where both have the same entry, the one in the file is kept. Your settings stay as they are." lines=${3} onClick=${() => go('merge')} />
        <${Row} class="bad" title="Replace" sub="Deletes what is here first." onClick=${() => go('replace')} />`}</div>
  </${Sheet}>`;
}

/* ---------- deleting ---------- */
/* what this app keeps outside its database: looks, keys and the last backup; in the iPhone app also recordings, daily backups and settings of the app itself */
async function forget() {
  globalThis.caches?.delete('fitness-shared').catch(() => {});   // photos another app sent
  await globalThis.readers?.forget().catch(() => {}); await phone?.ask('wipe');
  for (const box of ['localStorage', 'sessionStorage']) try { for (const k of Object.keys(window[box])) if (/^ft-/.test(k)) window[box].removeItem(k); } catch {}
}
async function deleteAll() {
  if (S.demo) leaveDemo(); const mine = here();
  if (!await confirm({ title: 'Delete everything?', message: phone ? `This deletes ${mine ? `${mine}, ` : ''}your settings, any saved key and the backups in the Files app from this iPhone. What was saved to Apple Health stays there.` : `${mine ? `This deletes ${mine}, and` : 'This deletes'} your settings and any saved key from this browser.`, ok: 'Delete everything', bad: true })) return;
  if (!await confirm({ title: 'This can’t be undone', message: 'Without a backup, there is no way to get it back.', ok: 'Delete everything', cancel: 'Keep it', bad: true })) return;
  try { await drop(); await restore({ app: 'fitness-tracker', meals: [] }, 'replace'); } catch { return alertBox({ title: 'That didn’t work', message: 'Nothing was deleted. Reload the app, then try again.' }); }
  try { await forget(); } catch (e) { console.error(e); return alertBox({ title: 'Not everything is deleted', message: 'Your records are, but backups in the Files app may still be there. Delete them in the Files app, under Fit Tracker.' }); }
  closeSheets(); toast('Everything is deleted');
}

/* ---------- the screen ---------- */
const PLACE = {
  browser: phone ? 'What you record is kept on this phone only. Save a backup now and then, and before you change phones or reinstall the app.' : 'What you record is kept in this browser, on this device only. Save a backup now and then, and before you change phones.',
  memory: 'This browser isn’t keeping what you record, so it is gone once you close this page. Save a backup first.'
};
/* what the browser answered when asked to keep the data: true, false, or null when it can't be asked */
const KEPT = {
  true: ['On', 'This browser has agreed to keep your data when the device runs out of space. Clearing its site data still deletes it.'],
  false: ['Off', 'This browser hasn’t agreed to keep your data, so it may delete it when the device runs out of space. A backup is the safe copy.'],
  null: ['Off', 'This browser can’t promise to keep your data when the device runs out of space. A backup is the safe copy.']
};
const REFUSED = 'This browser said no for now. Browsers often agree once an app is installed or used regularly. Until then, a backup is the safe copy.';
function Storage({ kept, onAsk }) {
  const [asked, setAsked] = useState(false), [answer, why] = KEPT[kept];
  return html`<${Section} foot=${kept === false && asked ? REFUSED : why}><div class="list"><${Row} title="Protected storage" val=${answer} />
    ${kept === false && html`<${Row} class="tint" title="Turn on" onClick=${async () => { await onAsk(); setAsked(true); }} />`}</div></${Section}>`;
}
const gather = () => everything().catch(() => { throw new Error('What you saved could not be read. Close the app, open it and try again.'); });
const EMPTY = { meals: 'No meals are logged yet.', days: 'No water, weight or pulse is logged yet.', runs: 'No runs or walks are recorded yet.' };

export function DataSheet() {
  useStore();
  const [busy, setBusy] = useState(''), [kept, setKept] = useState(), [last, setLast] = useState(lastBackup), site = S.where === 'browser';
  useEffect(() => { isKept().then(setKept); }, []);
  /* one job at a time; what goes wrong is shown as it is */
  const run = (name, job) => async () => {
    if (busy) return; setBusy(name);
    try { await job(); } catch (e) { alertBox({ title: 'The file wasn’t saved', message: e.message }); } finally { setBusy(''); }
  };
  const ask = async () => { const yes = await keepData(); setKept(yes); return yes; };
  const backUp = run('backup', async () => {
    const all = await gather(); if (!await giveFile({ name: backupName(), data: packBackup(all), type: 'application/json' })) return;
    noteBackup(); setLast(lastBackup()); if (site) ask();
  });
  /* \ufeff tells Excel that the file is UTF-8, or it garbles names in Indian scripts */
  const sheet = (name, kind, csv) => run(name, async () => {
    const all = await gather(); if (!all[kind].length) throw new Error(EMPTY[kind]);
    await giveFile({ name: `fitness-tracker-${name}-${today()}.csv`, data: '\ufeff' + csv(all[kind]), type: 'text/csv' });
  });
  const val = (name, else_) => busy === name ? 'Preparing…' : else_;
  return html`<${Sheet} title="Your data" left=${null} right=${html`<${Done} />`}>
    ${S.where === 'memory' && html`<${Note} warn>${PLACE.memory}</${Note}>`}
    <${Section} class=${S.where !== 'memory' && 'first'} foot=${S.where !== 'memory' && PLACE[S.where]}><div class="list">
      <${Row} class="tint" title="Back up" val=${val('backup', last && `Last: ${ago(last)}`) || null} onClick=${backUp} />
      <${FilePick} class="row tint" onFile=${restoreFrom}><span class="main">Restore a backup</span></${FilePick}></div></${Section}>
    <${Section} foot="CSV files, for Excel or Google Sheets."><div class="list">
      <${Row} class="tint" title="Export runs and walks" val=${val('activity')} onClick=${sheet('activity', 'runs', runsCsv)} />
      <${Row} class="tint" title="Export meals" val=${val('meals')} onClick=${sheet('meals', 'meals', mealsCsv)} />
      <${Row} class="tint" title="Export water, weight and pulse" val=${val('body')} onClick=${sheet('body', 'days', daysCsv)} /></div></${Section}>
    ${site && !phone && kept !== undefined && html`<${Storage} kept=${kept} onAsk=${ask} />`}
    <${Section}><div class="list"><${Row} class="bad" title="Delete everything" onClick=${deleteAll} /></div></${Section}>
  </${Sheet}>`;
}
