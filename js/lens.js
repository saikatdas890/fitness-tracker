/* Opening the camera: with its light on for a fingertip, or for barcodes.

   Both have to be called by the tap itself, before anything is waited for: after one "Don't Allow" an iPhone only asks again when a tap wants the camera,
   and turns down everything else without a word. Resolves to { stream, stop }, or rejects with an Error whose message is 'refused', 'missing' or 'busy'
   and whose cause is what the browser said. */
const SIZE = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }, BACK = { facingMode: { ideal: 'environment' } };
const KIND = { NotAllowedError: 'refused', SecurityError: 'refused', NotFoundError: 'missing', DevicesNotFoundError: 'missing', NotSupportedError: 'missing' };
const get = video => navigator.mediaDevices.getUserMedia({ audio: false, video }), off = stream => stream.getTracks().forEach(t => t.stop());
const trouble = e => Object.assign(new Error(KIND[e?.name] || (e?.name === 'OverconstrainedError' ? 'missing' : 'busy')), { cause: e?.name || '' });

const facesBack = d => { const f = d.getCapabilities?.().facingMode; return f?.length ? f.includes('environment') : /back|rear/i.test(d.label); };
/* An iPhone with two or three lenses hands out a camera made of all of them, and that one changes the lens when something comes close, such as a finger. The plain one stays as it is */
async function plain(stream) {
  if (!/iPhone|iPad|iPod/.test(navigator.userAgent)) return stream; const now = stream.getVideoTracks()[0]; let one;
  try { const back = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.label && facesBack(d)); one = back.find(d => /^back camera$/i.test(d.label)) || back.sort((a, b) => a.label.length - b.label.length)[0]; } catch {}   // the others have longer names in every language
  if (!one || one.label === now.label) return stream;
  off(stream); try { return await get({ deviceId: { exact: one.deviceId }, ...SIZE }); } catch { return get({ ...BACK, ...SIZE }); }   // only one of them can be on at a time
}

export async function openLens() {
  if (!navigator.mediaDevices?.getUserMedia) throw trouble({ name: 'NotFoundError' }); let stream;
  try { stream = await get({ ...BACK, ...SIZE }); } catch (e) { if (KIND[e?.name]) throw trouble(e); try { stream = await get({ facingMode: 'environment' }); } catch (f) { throw trouble(f); } }   // some phones stumble over the first wish
  try { stream = await plain(stream); } catch (e) { throw trouble(e); }
  return { stream, stop: () => off(stream) };
}

/* Turns on the light beside the lens. Resolves to whether it shines. Some phones only know after a moment that they have one, and it goes out when the camera starts, so this is asked more than once */
export async function shine(track) {
  try {
    if (!track.getCapabilities?.().torch) return false; if (track.getSettings().torch === true) return true;
    await Promise.race([track.applyConstraints({ advanced: [{ torch: true }] }), new Promise((_, no) => { setTimeout(no, 2500); })]); return track.getSettings().torch !== false;
  } catch { return false; }
}

/* The back camera for barcodes, in the tap as well */
export async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) throw trouble({ name: 'NotFoundError' });
  try { const stream = await get({ ...BACK, width: { ideal: 1280 }, height: { ideal: 720 } }); return { stream, stop: () => off(stream) }; } catch (e) { throw trouble(e); }
}
