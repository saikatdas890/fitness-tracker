/* Hands a file to the person. On an iPhone that is the share sheet, from which it can be saved or sent on to another app, and elsewhere a download.
     await giveFile({ name, data, type }, { share: true })     share: the share sheet wherever there is one. Resolves to false if they said no */
import { phone } from './phone.js';
import { confirm, alertBox } from './sheet.js';
import { toast } from './notify.js';
import { saveFile, shareFile } from './files.js';
import { iPhone } from './pwa.js';

/* Hands a link to the person: with the share sheet of a phone, or copied, to be pasted into a message */
export async function giveLink(title, url) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) try { await navigator.share({ title, url }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  let copied = false; try { await navigator.clipboard.writeText(url); copied = true; } catch {   // not everywhere allowed, and not there in the iPhone app
    const put = e => { e.clipboardData.setData('text/plain', url); e.preventDefault(); copied = true; }; document.addEventListener('copy', put, true); document.execCommand('copy'); document.removeEventListener('copy', put, true);
  }
  copied ? toast('Link copied. Paste it into a message.') : await alertBox({ title: 'Copy this link', message: url }); return true;
}
export async function giveFile(file, { share = iPhone(), again } = {}) {
  if (!share && !phone) return saveFile(file);
  try { return await shareFile(file); } catch (e) {
    if (e.name === 'AbortError') return false; if (e.name !== 'NotAllowedError') throw e; if (again) return saveFile(file);
    return await confirm({ title: 'Your file is ready', ok: 'Share' }) && giveFile(file, { share, again: true });   // Safari only shares right after a tap, and getting a file ready can take longer than that
  }
}
