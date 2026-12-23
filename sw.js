/* Keeps the app working without a connection.

   The first visit downloads every file the app needs into a cache named after the version. From then on the page and
   its files all come from that one cache, so old and new files never mix, and the app opens at once on any connection.
   (Asking the network for the page first would put a new page on top of the old files, and would make every start wait.)

   The browser downloads this file again when the app opens, and js/pwa.js asks for it now and then. If it changed, the
   new version is downloaded next to the one in use. It takes over when the person taps "Reload" or next opens the app.

   Never touched: other websites, which is where keys go; anything but plain reads; and the photo model, which
   vision-worker.js keeps in a cache of its own, "fitness-vision-...". */

const ROOT = new URL('./', location).pathname;    // the folder this file is in: the app may live in any folder
const MINE = 'fitness-app' + ROOT;                // other apps at the same address have caches too, so only touch names that start like this
const SHARED = 'fitness-shared';                  // photos sent from another app, until js/pwa.js picks them up
const EDITING = ['localhost', '127.0.0.1'].includes(location.hostname);   // while working on the code, an edit shows at the next reload

addEventListener('install', e => e.waitUntil(download()));
addEventListener('activate', e => e.waitUntil(tidy()));
addEventListener('message', e => { if (e.data === 'use-now') skipWaiting(); });
addEventListener('fetch', e => {
  const { request } = e, url = new URL(request.url);
  if (url.origin !== location.origin || !url.pathname.startsWith(ROOT)) return;
  const path = url.pathname.slice(ROOT.length) || 'index.html';
  if (request.method === 'POST' && path === 'share') e.respondWith(receive(request));
  else if (request.method === 'GET' && SUMS.has(path)) e.respondWith(file(path, e));
});

/* ---------- downloading a version: all files or none ---------- */
const link = path => path === 'index.html' ? './' : path;   // some hosts redirect index.html to its folder, and a redirected answer can't be used as a page
/* "no-cache" makes the browser check that its own copy is current, and the checksum refuses a file from any other version */
const get = path => fetch(link(path), { cache: 'no-cache', integrity: 'sha256-' + SUMS.get(path) });
const sum = async res => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', await res.arrayBuffer()))));

async function download() {
  const here = await caches.open(HERE), names = (await caches.keys()).filter(n => n.startsWith(MINE) && n !== HERE);
  const before = await Promise.all(names.map(n => caches.open(n)));
  await Promise.all([...SUMS].map(async ([path, want]) => {
    if (await here.match(link(path))) return;                // an earlier try got this far
    const had = (await Promise.all(before.map(c => c.match(link(path))))).filter(Boolean);
    if (path in LATER && !had.length) return;                // not used on this device so far
    for (const res of had) if (await sum(res.clone()) === want) return here.put(link(path), res);   // unchanged, so no need to download it again
    await here.put(link(path), await get(path));
  }));
}
async function tidy() {
  for (const name of await caches.keys()) if (name.startsWith(MINE) && name !== HERE) await caches.delete(name);
}

/* ---------- answering ---------- */
let refill = null;
async function file(path, event) {
  if (EDITING) { const res = await fetch(link(path), { cache: 'no-cache' }).catch(() => null); if (res?.ok) return res; }
  const here = await caches.open(HERE), kept = await here.match(link(path));
  if (kept) return kept;
  if (path in FILES) event.waitUntil(refill ??= download().catch(() => {}));   // another app at this address cleared our cache: fill it again
  else try { const res = await get(path); event.waitUntil(here.put(link(path), res.clone())); return res; } catch {}   // first use of this file
  return fetch(link(path), { cache: 'no-cache' });
}

/* Android's share sheet posts photos here (share_target in the manifest). They wait in a cache while the app opens.
   Any website can post here too, without a tap. One that gives its address is turned away. One that hides it can't be told from the share sheet,
   so js/sheets/photo.js asks before photos that arrived this way go to anyone. */
const MOST = 5, BIG = 5e7;   // photos, one more than a meal takes, so that the app can say the rest were left out; and bytes in one of them
async function receive(request) {
  const open = to => Response.redirect(new URL(to, location), 303), from = [request.headers.get('origin'), request.referrer].find(x => /^https?:/.test(x));
  if (from && new URL(from).origin !== location.origin) return open('./');
  const form = await request.formData().catch(() => null), photos = (form?.getAll('photos') || []).filter(f => f.size && f.size <= BIG && /^image\/[\w.+*-]+$/.test(f.type)).slice(0, MOST); if (!photos.length) return open('./');
  await caches.delete(SHARED); const box = await caches.open(SHARED);
  for (const [i, f] of photos.entries()) await box.put(`shared/${i}`, new Response(f, { headers: { 'content-type': f.type, 'x-name': encodeURIComponent(f.name) } }));
  return open('./#shared');
}

/* written by tools/build_sw.mjs, do not edit */
const VERSION = '874fa84479';
const FILES = {
  'css/activity.css': 'WoMspREtoVeKbiTJJ8RVmRfygTxrF63BrFLVSAh9hws=',
  'css/add.css': 'WtYesciz7PRfvRhhrpAfS86F9tnQ5tD5T9fTN4FpPF0=',
  'css/app.css': 'hM4RPPdjbMqH0ZTNmXu6sbTRgZKklqBjv6VBbILIA3A=',
  'css/body.css': 'ml9ZBdt/sTg/AfjPjJeX9mju6ANxNsD2RYGn1MhZVyU=',
  'css/foods.css': 'xcFteMzOYG0HxQhaxcfOsgZm9ndEyE/bhLROPHc4uaM=',
  'css/photo.css': 'leATCD5kO6fVa2iCQvVTVh8+Ld2kUhEFlsTbeK8V+jw=',
  'css/trends.css': 'e/zzJpYLDvV81Aw2buyyFTwhRxJI0DtV83OcOHCMbwg=',
  'fonts/inter.woff2': 'LCldmeJtzzV9TQG88nD9aSS2AMmhPdjDY+8RT0xpdvo=',
  'foods.json': 'x+O2Zb0Mtm5OMl6uFHkAvgzyVH0xvAu7vCcEoKM3wBU=',
  'icon-180.png': 'Pl7bWPP+Lg6eJK9tw88SBXJZk127N1TfJPSOr2hMRqA=',
  'icon-192.png': '3YqwXqwf091o83TLJCMyxVQgGFmZx442TkItTQffel4=',
  'icon-512.png': 'biDGOpJugLjk1EWlOf75ppQaMzz6vqa0PnirV+paBEQ=',
  'icon-add-192.png': 'VsJWtXC9jb2UJtLdxkzV1+RPzlZPFAfQaeXY55LH1Co=',
  'icon-maskable-512.png': 'ybCQk/iqrKz0iVStEw2Yrncr+XmI2WggD8qcoN5ZI10=',
  'icon-mono-512.png': 'yBsgRUn3FbFxjvHhfy2/6a85EVfTaf034kIeRLxddTA=',
  'icon-run-192.png': 'OCYE2qPBri3BMquf7/RcxgH7K4xBg8UlGYT9ACtGMhw=',
  'icon-walk-192.png': 'BvQFODQBOSshAQvb5eCQ8CLFM4sAAyG4JnH/z4ruYoY=',
  'icon-water-192.png': 't65hBginUgBSaMxo/0RTsHAxbIB80n3cLR6j3C5iKZk=',
  'icon.svg': 'Zy/jQJLnUIOPI3ZQBVq1rrE/JvA0bwgv+DeM6JnFPFk=',
  'index.html': 'Aq5gl/OVdoyU3Ax6ZKdytn34c8Do4cyOTtP8xUFhR60=',
  'js/activity.js': 'QqL7K8x3nYOO44nfed86mPyjBcK3du+9+DJeeqdEnqk=',
  'js/app.js': 'cUBYtkmjNRQouKgSbc1kXWeK+TZu5vlnAhgzIQC77ls=',
  'js/barcode.js': 'bhCE6M8rjFMkXA8ATcSGk4fJjE0t+xxnG80szyQUh0Y=',
  'js/boot.js': 'Kdc8JttrflldlxCcgB4QcV/ng93E2u3sc6kBLUznb8A=',
  'js/charts.js': 'cjsGgDXlix0aAj5FLHmMbh4f2u5s84oDXqajhoxCAyo=',
  'js/demo.js': 'PUEmQoJtAwFQeM/t4DoL7zdV0GAb72TLK/TEgMnaciQ=',
  'js/disk.js': 'ctBqfuMFxqFLINjRBrAnSx9AVT1IDMk9xr2100byIHg=',
  'js/files.js': 'dqvePUWC8z/7CSs6fbfzwSHd/BCdXkX2sMEyZhliwZ8=',
  'js/foods.js': 'U5Aim41WlJ9OqNjJQ7Ftw4FY1HSc/2uAfj3n+KCU/ps=',
  'js/give.js': '6ss2mWPH24u3TvEaIwuSTRil/B9oMxOlGW+etPe4OzU=',
  'js/gpx.js': 'Xyx6j2QsakQdzogZuwesOqWmZcjcmNa9C77q33YLT+w=',
  'js/health.js': 'dsEcLwQunZcCVrxFFQHVTjYxTiz59O4TKmrBqNmRo/w=',
  'js/icons.js': 'DY6NL6LlaubdjfGo0B4mnXnV6DBv8o9yTDyqeoENV18=',
  'js/ideas.js': 'YfVvpUhJQO5XeEnyUPLN/58shz7b9ykiDpqG16jYF8E=',
  'js/insights.js': '5kdDf8iWuKY1VtDQbS3aaw2Z2SlKmSNy9RDDXZG1cRY=',
  'js/live.js': 'yU8er0Sp7i6C4TfKMO4aJaC+Ttq/q6CwkFIUryMNhWY=',
  'js/map.js': 'hjhhc845mqa0f7QdFMcNGWaoA6aOcd9CTuzIvDy+0VE=',
  'js/model.js': 'CPALD10IAIps+ZmkpsGjgjzW6YwCD25KX+7769fCdBo=',
  'js/move.js': '1rBETuSMvXuMgFPgFczUbh4K1Qguh//nbq1kILHzv0Y=',
  'js/notify.js': 'XKP0iq0boFIlPIRSf4XdURinMcR11eOgnwD7y4ZKHEE=',
  'js/nutrition.js': 'YzRoKjZOYv6qeC1vZuFw1fB9+D7cOXD9PHl/wtxIdN4=',
  'js/pack.js': 'uoOZtd+uDObcxSi2bzGkU81Qydtyio8d8AKXtmTtcCI=',
  'js/phone.js': '04qggSYVxEu/sii7xPgg1w85gSVkGwsXMjk2W1azv0Y=',
  'js/plate.js': 'hhDCdgHC0Wz1GgOg4iCwNiITRHk9YE01TeHVMGJ/75E=',
  'js/pulse.js': 'xxvpmiIvcyC1VvmIQ7rRBrYUi8/tzyHJUHqD1gTo0Js=',
  'js/pwa.js': 'qjR91L8U50MA5sNby3YvJaS9FuXz3VJKm86vyTy5PkE=',
  'js/reader.js': 'fhEuPViRm1+mleezyeNoXU9qonIMELqxAYzwskfqwLA=',
  'js/sheet.js': 'uE8ZLn7H24XtbUutQWmVTK6WRmiPLiPurCyyJyyxFRE=',
  'js/sheets/add.js': 'QYyKOtAOYT+hIGxTSWW9chYpj6hAKDatrwk4xpxhxpE=',
  'js/sheets/body.js': 'XRM5yTLjw8pJisqEwXOFpQQA0+NlBWqU0lUbFnGgn1w=',
  'js/sheets/calendar.js': 'uoFJZ54dhy7V22NdH/w5VI4gzDRdF1wl3L/dnW9ggJc=',
  'js/sheets/data.js': 'CpV1mcsbf4YisirF1RoiNglUSg1Vm7o6AX78ivpC2lc=',
  'js/sheets/food.js': 'hZz40XgFFQ/4nnk9Fn54cdEF2JenBZww5k+pyS2/34g=',
  'js/sheets/index.js': 'YbsQmBFOBD+GrWsgclV1Y48H9n/E/mmd3hpNHZYYR9k=',
  'js/sheets/meal.js': 'z1MfiGeBH2GbmpujSKQn2l4Eli23RwTa4M4zZFJqcq8=',
  'js/sheets/moves.js': 'iw9Rig/Mfo8l5VPuxsstiZMjBEvFFqZXVQSIaMafqV4=',
  'js/sheets/moveset.js': 'VyaQaIuNy9hXx9XLJCcvDxXRiAHahP7w4px/lpWmFRs=',
  'js/sheets/myfood.js': 'hkBknC2oNuhs9YxATVEmNfy2ljnWhD5b/M+BetHHDg8=',
  'js/sheets/nutrient.js': 'Lzc+rYslgmQacHdSOq3LqPh33aetJEy3bjsCkMO9CDI=',
  'js/sheets/parts.js': 'GAVxIgln+EI4xswOYaqzwAjcyjnsspyNicXYE/ZAJoE=',
  'js/sheets/photo.js': 'RtsOA9m5Q9A0mNuYu95TytP23jkQGR40KaDbzQ8VYmM=',
  'js/sheets/pulse.js': 'MdRuWLZAF3wNZ/Eoyt+GQxEdKE9SEleTyXjigRjwZwQ=',
  'js/sheets/quick.js': 'sl/DHSoF6BfDSsBxXzCJGe19NpwE4gsQqEBhY6eMtbI=',
  'js/sheets/reading.js': 'zqUw5NSUtu6k/nJ4F0VI5vCGikXOI4ZoAeWKQSmB21Q=',
  'js/sheets/recipe.js': 'aGc3gVeTbxGeXl7fKqHIq3Yv1FSDVGCDTiJX3t8Ldnc=',
  'js/sheets/record.js': 'rrsBqJlIWcCdn4Y3b3UZ2+7kfU2GhEVGnM1luQJSfrU=',
  'js/sheets/run.js': 'sSNTnQjr8UHhWZbkFjYCnxP4nxvg8P0CZMTGNSev1mU=',
  'js/sheets/scan.js': 'VBbARuUPOKxkRQUwXD1Q6n4THv4/zSQAKaoSy0m8MXs=',
  'js/sheets/settings.js': 'PX3nBBu8Nu7EbuwPDVYgCEamto+JD/82fcefOmdt2Fg=',
  'js/sheets/welcome.js': 'J0agXHX3Med2PkLM90+Y+LGPK/NklWQBV0aeApDyBek=',
  'js/steps.js': '7v8N7biQ1JdIlXqFc59iDtZuYIfPjxBQJ+iNmTFVSyg=',
  'js/store.js': 'lEtr57iklcS1VVAhVSEOaYwLCEyoNr7YhMGCBKZx6Og=',
  'js/track.js': 'ZUEisZC+lEyp6woQHvixokIZdGE3rKfNdz6DG9lTWUg=',
  'js/typed.js': 'bhAQtDDWrG2aOVNhPuwG3XljXzbauamtYLGQc/irLOM=',
  'js/ui.js': 'rt249wKfl2GyzG9MdIw2/QWr9FK62btBW4VKaN528FE=',
  'js/util.js': 'JdN306f6DjomqTFJtBRauURx2aATNSKvxcNlFA29nCk=',
  'js/vendor/preact.js': 'vJq4CWKeEHETKQ83LODKWdDsDfD6fzPNB6/s64Yw13c=',
  'js/views/activity.js': '/nCettu1qtGMEf9cPMd3ffhEQiRfjsFmCf3Surmlho0=',
  'js/views/foods.js': 'e3O1aXxVbhfymKGbMx7JIKDg/cPIV/saAq3NZLiUOgk=',
  'js/views/today.js': 'Wef3JNXJ0TuX43S6sPUFDi8pRrejkY3z9tL5K4USiXA=',
  'js/views/trends.js': 'bOnGACpYoMcmay1ulg9ddDTmcZrO0Fe88yFtNlP0NHg=',
  'manifest.webmanifest': 'o/r9oeUZHhBTkrN4dpUxzcP+s1Pt/svGZ3Tw+TSodc8=',
  'scan-worker.js': 'w0ahStmnpz1VpUClV3UZ7VPAbnkMuicitVVLNTwdbsk=',
  'standalone.js': '9Dh7Syi0YhwzSHnuf/BSd5L9u5X2qg7qTduT5lBl8Zo=',
  'vision-worker.js': 'IbE/MmPC4wzcgnDl9Ec5NNORE4eWqgEE9OB4PU1uwGs=',
  'vision/ort.mjs': 'JEqN+ooY2jnw9UXFrA/EKx4l2narhS3Ig5d7D7M6dII='
};
const LATER = {
  'vendor/maplibre/maplibre-gl-worker.mjs': '/Yt1T7ywwbiYATQDs8YpGFHPV3CXjpS7/h8ZQ5+Wx2I=',
  'vendor/maplibre/maplibre-gl.mjs': 'MIgFW12dFkOZzB9hbma+Lgvzetr8ml2rGkb2Q0oXP5o=',
  'vendor/zxing.js': 'ywm8X65IHn/dcZCG39ov/EXoVYJTHD2NqjIYf3sIi6k=',
  'vendor/zxing.wasm': 'mDVM1lPKRd2HVnPDSrSw6ZVnLz7adY1qt5oe2Ld4EfE='
};
/* end of the written part */
const HERE = MINE + VERSION, SUMS = new Map(Object.entries({ ...FILES, ...LATER }));
