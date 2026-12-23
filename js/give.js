/* Hands a file to the person. On an iPhone that is the share sheet, from which it can be saved or sent on to another app, and elsewhere a download.
     await giveFile({ name, data, type }, { share: true })     share: the share sheet wherever there is one. Resolves to false if they said no */
import { phone } from './phone.js';
import { confirm } from './sheet.js';
import { saveFile, shareFile } from './files.js';
import { iPhone } from './pwa.js';

export async function giveFile(file, { share = iPhone(), again } = {}) {
  if (!share && !phone) return saveFile(file);
  try { return await shareFile(file); } catch (e) {
    if (e.name === 'AbortError') return false; if (e.name !== 'NotAllowedError') throw e; if (again) return saveFile(file);
    return await confirm({ title: 'Your file is ready', ok: 'Share' }) && giveFile(file, { share, again: true });   // Safari only shares right after a tap, and getting a file ready can take longer than that
  }
}
