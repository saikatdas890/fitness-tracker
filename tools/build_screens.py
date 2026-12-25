"""Takes the pictures in screenshots/: for Android's install sheet (listed in manifest.webmanifest) and for the README.
They show the example data on a fixed day, so they only change when the design does.
usage: python3 tools/build_screens.py      needs playwright (with chromium) and pillow. Then run tools/build_sw.mjs."""
import asyncio, functools, http.server, io, threading
from pathlib import Path
from PIL import Image
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
PHONE, WIDE = dict(width=360, height=780), dict(width=1280, height=800)   # 1080x2340 and 1920x1200 in real pixels
OPEN = "import('./js/sheets/index.js').then(async m => { const s = await import(new URL('js/store.js', location.href.split('#')[0]).href); %s })"
SHOTS = [('today-light', 'today', 'light', PHONE, ''), ('activity-light', 'activity', 'light', PHONE, ''), ('run-light', 'activity', 'light', PHONE, OPEN % 'm.openRun({ run: s.runs()[0] });'),
         ('routes-light', 'activity', 'light', PHONE, OPEN % "m.openRoutes({ kind: 'walk' }); setTimeout(() => { const f = document.querySelector('.opts select'); f.value = 3; f.dispatchEvent(new Event('change', { bubbles: true })); }, 400);"), ('trends-light', 'trends', 'light', PHONE, ''), ('add-light', 'today', 'light', PHONE, OPEN % "m.openAdd({ slot: 'Dinner' });"), ('activity-dark', 'activity', 'dark', PHONE, ''), ('wide-light', 'activity', 'light', WIDE, '')]
RUN = "async () => { const at = p => import(new URL(p, location.href.split('#')[0]).href), s = await at('js/store.js'); %s }"
SEEN, FILL = RUN % 'await s.saveProf({ seen: 99 });', RUN % "s.enterDemo((await at('js/demo.js')).demoData(91));"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


async def main():
    web = http.server.ThreadingHTTPServer(('localhost', 0), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=web.serve_forever, daemon=True).start()
    (ROOT / 'screenshots').mkdir(exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for name, tab, scheme, size, then in SHOTS:
            phone = size is PHONE
            page = await browser.new_page(viewport=size, device_scale_factor=3 if phone else 1.5, is_mobile=phone, has_touch=phone, color_scheme=scheme, locale='en-IN', timezone_id='Asia/Kolkata', service_workers='block', bypass_csp=True)   # the page allows no styles from elsewhere, not even the one below
            await page.clock.set_fixed_time('2026-12-20T19:45:00+05:30')
            await page.goto(f'http://localhost:{web.server_port}/#{tab}')
            for step in (SEEN, FILL):   # the welcome sheet is gone after the reload in between
                await page.wait_for_selector('.skel', state='detached')
                await page.evaluate(step)
                if step == SEEN: await page.reload()
            await page.add_style_tag(content='.strip { display: none !important }')   # the "Example data" notice
            await page.wait_for_timeout(900)
            if then: await page.evaluate(then)
            if name.startswith('run'):
                try: await page.wait_for_selector('.map-box.there', timeout=20000)
                except Exception: print(f'{name}: without a map, because its pictures could not be loaded')
            await page.wait_for_timeout(900)
            shot, file = Image.open(io.BytesIO(await page.screenshot())).convert('RGB'), ROOT / f'screenshots/{name}.png'
            shot.quantize(160, dither=Image.Dither.NONE).save(file, optimize=True)   # flat colours, so a small palette looks the same
            print(f'{name}: {shot.width}x{shot.height}, {file.stat().st_size // 1024} KB')
            await page.close()
        await browser.close()
    web.shutdown()

asyncio.run(main())
