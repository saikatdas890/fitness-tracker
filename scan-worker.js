/* Finds a barcode in a picture, for browsers that can't do it themselves (Chrome on Android can).
   ZXing runs as WebAssembly. The page's security policy doesn't allow that on the page, but a worker loaded from its own file may.
   In:  { data, width, height } with RGBA pixels.
   Out: { text, format, lines } where lines is how many rows of the picture agreed, {} when there is no barcode, or { fail: true }. */
import { prepareZXingModule, readBarcodes } from './vendor/zxing.js';

const LOOK = { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], maxNumberOfSymbols: 4, tryInvert: false };
/* The left half of an Indian EAN-13 (890...) can pass for a UPC-E code of number system 1, which nobody prints */
const real = x => x.format !== 'UPCE' || JSON.parse(x.extra || '{}').UPCE?.[0] === '0';

let ready = null;
const load = () => ready ??= prepareZXingModule({ overrides: { locateFile: () => new URL('vendor/zxing.wasm', import.meta.url).href }, fireImmediately: true });

onmessage = async ({ data: { data, width, height } }) => {
  try {
    await load();
    const hit = (await readBarcodes({ data, width, height, colorSpace: 'srgb' }, LOOK)).find(real);
    postMessage(hit ? { text: hit.text, format: hit.format, lines: hit.lineCount } : {});
  } catch { ready = null; postMessage({ fail: true }); }   // the next message tries the download again
};
