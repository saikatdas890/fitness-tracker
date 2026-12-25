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
   Any website can post a form here too, and nothing in it tells the two apart. So only a few pictures of a size that phones take are kept, and the app asks before it reads them. */
const MOST = 4, LARGEST = 3e7;   // photos of one meal, and bytes of one
async function receive(request) {
  const photos = (await request.formData()).getAll('photos').filter(f => f.size > 0 && f.size <= LARGEST && /^image\/(?!svg)/.test(f.type)).slice(0, MOST);
  await caches.delete(SHARED); const box = await caches.open(SHARED);
  for (const [i, f] of photos.entries()) await box.put(`shared/${i}`, new Response(f, { headers: { 'content-type': f.type, 'x-name': encodeURIComponent(f.name) } }));
  return Response.redirect(new URL('./#shared', location), 303);
}

/* written by tools/build_sw.mjs, do not edit */
const VERSION = '7d0240326a';
const FILES = {
  'css/activity.css': 'FmSLzQdEiq0kUAbDNRKDqM34OzGqcXr4+FTnzCc4ZZI=',
  'css/add.css': 'lXi02QdIesrjRrxUdjUxefqU/b/oojDsWbd9szCJdBc=',
  'css/app.css': 'FpqSZm4ifcKDmRq2kza9rIg4em9mdQdDZQemKHVOcr4=',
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
  'index.html': '5JakJycfvuSMJ5zXAhox+xC1evCV5l2rP2QLxTSu1Og=',
  'js/activity.js': 'ysmnCY8CfA5qTwb2C3aYzGeFLWcOkgc4UhANhEoq6Og=',
  'js/app.js': 'b5f0qgzpvgRXfSnZEyXAi1VkeGTMoaF9FfB2W8L/7yE=',
  'js/barcode.js': '7fBXmTrTH0CYLTV09S7ftdbybUr8SsaY/nvHD5kc75M=',
  'js/boot.js': 'xD5R9+26bm/EFwFLw5MGn2zwNuvX/qOzaprrEdPDA38=',
  'js/charts.js': 'cjsGgDXlix0aAj5FLHmMbh4f2u5s84oDXqajhoxCAyo=',
  'js/demo.js': 'PUEmQoJtAwFQeM/t4DoL7zdV0GAb72TLK/TEgMnaciQ=',
  'js/disk.js': 'ctBqfuMFxqFLINjRBrAnSx9AVT1IDMk9xr2100byIHg=',
  'js/files.js': '6uSfJlsRunq9awIckpGADWEVTe9+/dBWnqkxeVdylJA=',
  'js/foods.js': 'roe3Le4bcfCz8q8+mCc6GyPAkizn5bJox79WP/JglTs=',
  'js/give.js': 'ZfybMF1+Y/S69hV38+uPj9jV6D3fCd8P1O6ELyBhkps=',
  'js/gpx.js': 'USdxcndE3cd32UuDRkTI1JMCSJA8IjrEYwu/25D4uwI=',
  'js/health.js': 'dsEcLwQunZcCVrxFFQHVTjYxTiz59O4TKmrBqNmRo/w=',
  'js/icons.js': 'DY6NL6LlaubdjfGo0B4mnXnV6DBv8o9yTDyqeoENV18=',
  'js/ideas.js': 'YfVvpUhJQO5XeEnyUPLN/58shz7b9ykiDpqG16jYF8E=',
  'js/insights.js': 'W//1VNgfU9LN4zKJQig1UrajpvIPEpifAynXSE/n27M=',
  'js/lens.js': 'fUyR+y+TBebog1Rlatk/6AK8zaIh/OqFQj1sjK5iM9o=',
  'js/links.js': '5UF9wnJqoxd/0hdeLxt6Y1+IaCsB9wIX4LXCl0qMWwQ=',
  'js/live.js': 'aXmqEmi+qMvvNqLkRzNMRpJzwcSvVOQnL0MtCrErMgM=',
  'js/map.js': 'DOreclXJBqrSMSFmwdIOmtc6RXJ0pjn+MpympuJ6aq8=',
  'js/model.js': 'haNk5v9Ru4z4RGDrk+rYKHPiztoD/KygbSHYg9y3Pi8=',
  'js/move.js': '1rBETuSMvXuMgFPgFczUbh4K1Qguh//nbq1kILHzv0Y=',
  'js/notify.js': 'XKP0iq0boFIlPIRSf4XdURinMcR11eOgnwD7y4ZKHEE=',
  'js/nutrition.js': 'UR5xlJ6xNC10PmwlMSDE5bCs9pnEF6ZMw11+F4m6e/k=',
  'js/pack.js': 'dU3RS+GFDSvVu004kR8UfnqMGLQXaxDjPhM7Rdl+nhc=',
  'js/phone.js': '04qggSYVxEu/sii7xPgg1w85gSVkGwsXMjk2W1azv0Y=',
  'js/plate.js': 'hhDCdgHC0Wz1GgOg4iCwNiITRHk9YE01TeHVMGJ/75E=',
  'js/pulse.js': 'ltLPWXWFKXgofOLm1q10sivQgDhNplFBCZAwDZEs6zs=',
  'js/pwa.js': 'hDSP2MxRNSb4Pks+R/W4Z1C0VHe6NrPhdiwAT2ts4Fo=',
  'js/reader.js': '0iogDLFXOkRS9tKapiS8OiGr5IccEkA1j1oBiD2mJV4=',
  'js/sheet.js': 'EIzhyY1YxKK5n+X4NtgyH7ZomiiD9VgPels/fFtp9fk=',
  'js/sheets/add.js': 'y7oSMs4igcNLL6Hsr1CEp79awlmqSgavAPGaEJ/EFoE=',
  'js/sheets/body.js': 'XRM5yTLjw8pJisqEwXOFpQQA0+NlBWqU0lUbFnGgn1w=',
  'js/sheets/calendar.js': 'uoFJZ54dhy7V22NdH/w5VI4gzDRdF1wl3L/dnW9ggJc=',
  'js/sheets/data.js': 'fhoI2cEq2dYoTnkekF/L6Mlyfy9/Y4kPc9G6KRwJzuU=',
  'js/sheets/food.js': 'CCUVa8A3l/oUKVPNae2lq16oT1/BYFlKBH1lk4sgHmQ=',
  'js/sheets/index.js': 'u2/HtkNZwOq7DdqDfZ/5j+6Nd9Dqba0Jy+jo+rjXrDg=',
  'js/sheets/meal.js': 'z1MfiGeBH2GbmpujSKQn2l4Eli23RwTa4M4zZFJqcq8=',
  'js/sheets/moves.js': 'LUc2YeW57MAbgpIhpsQl+C/XDc4v1QO2BGyX5XKKvwc=',
  'js/sheets/moveset.js': 'VyaQaIuNy9hXx9XLJCcvDxXRiAHahP7w4px/lpWmFRs=',
  'js/sheets/myfood.js': 'hkBknC2oNuhs9YxATVEmNfy2ljnWhD5b/M+BetHHDg8=',
  'js/sheets/nutrient.js': 'm9Y/7tzI0LVWEPxKXdh3j3MC2XztG+NCGQKCk32W0vc=',
  'js/sheets/parts.js': 'RnCcG9ZKzO8TdtXya80Dow+CjULcwXM72J4hv9HzFrQ=',
  'js/sheets/photo.js': 'q7xuuufTcSdoDdnBOL/2e5to6d1VTH5k0yz0qHmj/xU=',
  'js/sheets/pulse.js': 'QXgMjjeBHzQvnkFdPPafnOAaCja9vg7MxTzmBemKQe4=',
  'js/sheets/quick.js': 'sl/DHSoF6BfDSsBxXzCJGe19NpwE4gsQqEBhY6eMtbI=',
  'js/sheets/reading.js': 'xJX+ZTbIlJk1drTRtDzMtvi6kqoOJI4a3YYfq5c5HXw=',
  'js/sheets/recipe.js': 'aGc3gVeTbxGeXl7fKqHIq3Yv1FSDVGCDTiJX3t8Ldnc=',
  'js/sheets/record.js': 'kdyEmlcYvwiRMXlKLmlCpT0pFlDS/aoFlhUvTdweW5Q=',
  'js/sheets/routes.js': 'JkwW20SoVVTgL7PWmAmb8nv3J2p+lAvhQ1OKIGt+SuA=',
  'js/sheets/run.js': 'APyX8tjSZB1Q6gYh+LzV5x2MgHiP6tfMxCJi84tr9KM=',
  'js/sheets/scan.js': 'drpclw+ElbgO8jF1mTIG5nN7nGdFNHuTUr1AqVIVx7Q=',
  'js/sheets/settings.js': 'PX3nBBu8Nu7EbuwPDVYgCEamto+JD/82fcefOmdt2Fg=',
  'js/sheets/welcome.js': 'J0agXHX3Med2PkLM90+Y+LGPK/NklWQBV0aeApDyBek=',
  'js/steps.js': 'PgwOgzbgZJHdOV/n2WuZwrX8iFHKtNqxsNjROFsCJug=',
  'js/store.js': '9q7zSXeHCnDkRead+KUSUzsHRC1pG3AfbkIs3FpZbTk=',
  'js/track.js': 'OaF8tgG2ORLVVU+M9Y9asYhThmTTryVrlHDiJxGqAWc=',
  'js/trust.js': 'mPPm2sFTfN/xZtJE3LcDtT/vVDEy5uux98cR3pASAqI=',
  'js/typed.js': 'tSl7QPz4C25QhXg2K9jtdeBmaPHzu3g068uBFC29YNs=',
  'js/ui.js': 'rt249wKfl2GyzG9MdIw2/QWr9FK62btBW4VKaN528FE=',
  'js/util.js': '3LAO2hGYeP1q5hQONgxUBVVk+VjL0tqviQmZEfH8sUg=',
  'js/vendor/preact.js': 'vJq4CWKeEHETKQ83LODKWdDsDfD6fzPNB6/s64Yw13c=',
  'js/views/activity.js': 'E5eWI9Y7XZbdVIC8STfy6N0uqVZI7b7VTzlXHefpUvM=',
  'js/views/foods.js': 'e3O1aXxVbhfymKGbMx7JIKDg/cPIV/saAq3NZLiUOgk=',
  'js/views/today.js': 'Wef3JNXJ0TuX43S6sPUFDi8pRrejkY3z9tL5K4USiXA=',
  'js/views/trends.js': 'bOnGACpYoMcmay1ulg9ddDTmcZrO0Fe88yFtNlP0NHg=',
  'js/ways.js': 'CsXwO52rK78typELDrGKbXNEk5T3WQLYjfB4/FIk2BY=',
  'manifest.webmanifest': 'o/r9oeUZHhBTkrN4dpUxzcP+s1Pt/svGZ3Tw+TSodc8=',
  'scan-worker.js': 'w0ahStmnpz1VpUClV3UZ7VPAbnkMuicitVVLNTwdbsk=',
  'standalone.js': 'xsNuDZt6EbdSC1IxM35dwa+53nX+EUfqUdjl0B7T3Hg=',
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
