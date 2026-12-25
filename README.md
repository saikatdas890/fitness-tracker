# Fitness Tracker

Runs, walks, heart rate and Indian meals in one place. It opens at <https://saikatdas890.github.io/fitness-tracker/>.

<p><img src="screenshots/activity-light.png" width="210" alt="Activity: this week's distance, starting a run or a walk, heart rate and steps"> <img src="screenshots/run-light.png" width="210" alt="One run with its route, numbers and splits"> <img src="screenshots/routes-light.png" width="210" alt="Routes near you: rounds of a chosen length, new ones among them"> <img src="screenshots/today-light.png" width="210" alt="Today: calories left, with those burned in activity added, and meals"></p>

There are two versions with the same screens and the same code: a web app, and an [iPhone app](ios/README.md) that also records with the phone locked. Neither needs an account or a server.

It grew out of [Calorie Tracker](https://github.com/saikatdas890/calorie-tracker), which stays as it is.

## What it does

- Records runs and walks: distance, time, pace, climb, calories, splits and the route on a map
- Starts by itself when you set off, pauses when you stand still, and speaks your time at every kilometre
- Counts your steps where the position is weak, such as in a building or a tunnel
- Shows splits, charts of pace, height and heart rate, zones, your bests, and how each week went
- Reads your heart rate from a fingertip on the camera, or lets you tap along with your pulse
- Suggests routes near you of the length you like, some of them new rounds made of pieces of your own runs and walks, and shows on the map while you record whether you are still on it
- Turns a run into a link, so that somebody else gets it as a route for their own run or walk
- Imports GPX, TCX and FIT files from Strava, Garmin and others, and exports GPX
- Logs meals from a photo, a description, a search over 1,200 foods and dishes, or the barcode on a pack
- Offers what goes with breakfast, lunch, a snack or dinner, first from your own habits and then from typical plates, and similar foods with more of what your week was low in
- Adds what you burned to the day's calories, and compares meals with the ICMR-NIN 2020 allowances
- Logs water and weight, and shows how a week, a month or three months went

## What each version can do

| | Web app | iPhone app |
| --- | --- | --- |
| Record with the screen on | Yes | Yes |
| Record with the phone locked | No, browsers can't | Yes |
| Notice a walk or run without being opened | No | Yes, if you allow location always |
| Heart rate from the camera | Yes | Yes |
| Heart rate from a Bluetooth strap or band | No | Yes |
| Apple Watch and Apple Health | No | Yes |
| Steps of the day | No | Yes |
| Meals, photos, barcodes, offline use | Yes | Yes |

## Put the web app on your phone

- **iPhone:** open the site in Safari, tap **Share**, then **Add to Home Screen**. The app on the Home Screen keeps its own data, apart from Safari.
- **Android:** open the site in Chrome, then **Settings > Install the app** in the app.

The first time, the phone asks about your location, and on an iPhone also about motion and the camera. Allow motion, or steps can't be counted. If you said no by accident:

- **Motion:** close Safari completely, open the app again and tap **Allow** when you start.
- **Camera:** tap **Try again** in the app. If the iPhone doesn't ask, open **Settings > Apps > Safari > Camera** and choose **Ask**.
- **Location:** open **Settings > Privacy & Security > Location Services > Safari Websites**, and turn on **Precise Location**.

While it records, keep it on screen. It stops the screen from turning off by itself, and the lock button gives you a black screen that ignores your pocket.

## How it measures

- **Distance** combines the positions of the phone with the speed it measures from the satellites. In simulated runs it was within 1% under an open sky and within 2% between tall buildings. Real streets can be worse.
- **Where the position is weak**, distance comes from your steps, and the position takes over again when it is good. The step counter was checked with recordings from the phones of real people: it found 99% of the steps of 24 people who walked and jogged with an iPhone in the pocket, and none while they sat or stood. How long a step is differs from person to person, so at first the distance can be off by 10% or more. After a few hundred metres outdoors the app knows your own steps, and uses that.
- **Indoors** uses steps only. In the iPhone app the numbers wait while the phone is locked, and catch up when you open it.
- **Calories** follow the ACSM equations for walking and running, corrected for slopes, and leave out what your body burns at rest.
- **Heart rate from the camera** looks for the beat in the colour of a fingertip. It shows a number only when several looks agree, and none when the camera sends fewer than about 12 pictures a second: heartbeats would get lost between them. It was checked with recordings from a phone's camera of 18 people whose heart was measured with an ECG at the same time. Where the signal was clear, half of the numbers were within 1.3 beats a minute of it, and nine out of ten within 4. When the finger moves or sits badly it mostly gives no number, and one in six that it does give is wrong. It is an estimate for your own interest, not a medical reading.
- **Zones** use a highest heart rate of 208 minus 0.7 times your age, unless you set your own.

## Where your data is kept

What you record stays in this browser, or in the iPhone app, on this device. It does not sync, and clearing the browser's data for the site deletes it.

These things leave the device: photos and descriptions of meals, if you choose Gemini or Claude to read them; the number on a pack, which is looked up at Open Food Facts; and requests for map pictures, from which OpenFreeMap can tell which area you look at. Maps can be turned off.

A route reaches somebody else only when you send them its link with **Share as a route**. Whoever has the link can see where the route goes and what you called it, but not when you were there or how fast, and you can leave out where it starts and ends. Nobody keeps a list of these routes, and suggestions are worked out on the device.

**Settings > Your data** saves everything to one file, restores it, exports CSV files, and deletes everything. A backup from Calorie Tracker can be restored here too. When both sites are open in the same browser, the first start copies the meals by itself.

## Run it

It is a static site without a build step. Serve the folder with any web server:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Browsers only share the location with secure pages, which `localhost` counts as.

## Publish it on GitHub Pages

1. After any change, update the list of files that phones keep. Without this step, people who have the app never get the change.

   ```sh
   node tools/build_sw.mjs
   ```

2. Run the tests. They fail if step 1 was forgotten. They need Node 22 and nothing else.

   ```sh
   node --test "tests/*.test.mjs"
   ```

3. Push to `main`. In the repository, **Settings > Pages** is set to **Deploy from a branch**, `main`, `/ (root)`.

## Reading photos of meals

Choose who reads them in the app under **Settings > Photo reading**.

| | On this device (default) | Google Gemini | Claude |
| --- | --- | --- | --- |
| Cost | Free | Free key, with Google's usage limits | Paid key, billed by Anthropic |
| Needs a key | No | Yes, from [Google AI Studio](https://aistudio.google.com/apikey) | Yes, from the [Anthropic Console](https://platform.claude.com/settings/keys) |
| Where the photo goes | Nowhere | Google, which may use free-key content to improve its products | Anthropic |
| Dishes | Suggests up to 8, you tap the right ones | Names them | Names them |
| Portions | Your usual amount or one serving, which you adjust | Estimated from the photo | Estimated from the photo |

Google or Anthropic gets the photo or your words, and a list of common foods to choose from. The list is the same for everybody apart from foods that your words can mean. What you logged before is never part of it.

Keys are encrypted on the device and sent only to the company they belong to. In the browser the lock for them can't be copied out, and in the iPhone app they are in the Keychain. They are never part of a backup. Never commit a key to this repository. All GitHub Pages sites under one username share a web address, so a page there that someone tampered with could still use a stored key. Use a separate key, and give a paid one a low spending limit.

The reader on the device is described in the [Calorie Tracker readme](https://github.com/saikatdas890/calorie-tracker#how-well-the-on-device-reader-does).

## What keeps it safe

- The page may only run its own files, and only talk to the services named above. Code that is slipped in is refused, even if it finds its way into the page.
- No program comes from another website. Everything in `vendor/` is a copy that is identical to the published one.
- The photo reader checks the program and the model it downloaded before it uses them. A changed or damaged copy is thrown away and fetched again.
- Another website can't show the app inside its own page, switch on the camera with a link, fill its storage, or have a photo read with your key: those wait for your tap.
- Files from other apps and backups are checked for size and for values that can't be true, so a damaged or malicious one is turned down and doesn't freeze the app.
- Links open without telling the other site where you came from, and texts in exported CSV files can't turn into formulas.

`tests/safety.test.mjs` checks these on every change.

## Files

| Path | Purpose |
| --- | --- |
| `index.html`, `css/`, `fonts/` | The page, its styles and the font |
| `js/app.js` | Starts the app and draws the tabs |
| `js/views/`, `js/sheets/` | The four tabs, and everything that opens on top of them |
| `js/track.js` | Turns positions into a run: distance, pace, stops, climb, splits, calories. Also runs inside the iPhone app |
| `js/live.js`, `js/steps.js`, `js/phone.js` | The recording in progress, counting steps, and the bridge to the iPhone app |
| `js/pulse.js`, `js/lens.js` | Heart rate from the colour of a fingertip, and opening the camera for it |
| `js/trust.js` | The only place from which programs, workers and XML may come |
| `js/move.js`, `js/map.js`, `js/gpx.js` | Words and numbers about activities, the map, activity files |
| `js/ways.js` | The map graph: runs and walks laid over each other, new routes made from them, and a route as a link |
| `js/store.js`, `js/disk.js`, `js/model.js` | What is saved, where, and the checks it passes |
| `js/foods.js`, `js/nutrition.js`, `js/ideas.js`, `js/insights.js` | Food table and search, targets, suggestions, trends |
| `js/links.js` | The food graph: what goes with a food, what is like it, and which foods an AI is told about |
| `js/reader.js`, `js/typed.js`, `standalone.js` | Reading photos and descriptions, and the visitor's own keys |
| `vision-worker.js`, `vision/`, `scan-worker.js`, `vendor/` | The photo reader, the barcode reader and the map program |
| `js/pwa.js`, `sw.js`, `manifest.webmanifest` | Installing, offline use, updates and shared photos |
| `foods.json` | Nutrition per 100 g |
| `ios/` | The iPhone app |
| `tests/` | Tests for the parts without a screen |
| `docs/` | How the app is built and why, with diagrams |
| `tools/graph.mjs`, `CLAUDE.md` | Finds its way in this code: `node tools/graph.mjs saveRun` shows where something is and what uses it |

Scripts in `tools/` write `sw.js`, `js/icons.js`, `icon*`, `screenshots/` and `foods.json`. Change the script and not the file.

## Sources

- Energy: American College of Sports Medicine, metabolic equations for walking and running. Slopes: Minetti AE and others, *Energy cost of walking and running at extreme uphill and downhill slopes*, J Appl Physiol 2002. Highest heart rate: Tanaka H and others, *Age-predicted maximal heart rate revisited*, J Am Coll Cardiol 2001.
- Checks with real people: steps with [MotionSense](https://github.com/mmalekzadeh/motion-sense) (Malekzadeh M and others, *Mobile Sensor Data Anonymization*, IoTDI 2019) and [StrideLengthEstimation](https://github.com/Archeries/StrideLengthEstimation) (Chinese Academy of Sciences, 2018), which also gives the length of a step; heart rate with the [Welltory PPG dataset](https://github.com/Welltory/welltory-ppg-dataset) (Neshitov A and others, Sensors 2021, [doi:10.3390/s21206798](https://doi.org/10.3390/s21206798)) and the [Brno University of Technology Smartphone PPG Database](https://physionet.org/content/butppg/2.0.0/) (Nemcova A and others, PhysioNet). None of their recordings are in this repository.
- Maps: [OpenFreeMap](https://openfreemap.org), © [OpenMapTiles](https://www.openmaptiles.org/), data from [OpenStreetMap](https://www.openstreetmap.org/copyright).
- Dishes: [Indian Nutrient Databank](https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-). Vijayakumar A, Dubasi HB, Awasthi A, Jaacks LM, Current Developments in Nutrition, 2024. [doi:10.1016/j.cdnut.2024.103790](https://doi.org/10.1016/j.cdnut.2024.103790)
- Raw foods: Longvah T and others, *Indian Food Composition Tables 2017*, National Institute of Nutrition, ICMR. A few staples: UK CoFID. Dishes INDB lacks are calculated here from typical recipes.
- Packs: [Open Food Facts](https://world.openfoodfacts.org), under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).

The food values are changed from the originals. `tools/build_foods.py` lists each change with its reason. The data belongs to its publishers: check their terms before reusing it.

| Software | Licence |
| --- | --- |
| [Preact](https://preactjs.com) and [htm](https://github.com/developit/htm) | MIT, Apache 2.0 |
| [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) | BSD 3-Clause |
| [Phosphor Icons](https://phosphoricons.com) | MIT |
| [Inter](https://rsms.me/inter/) | SIL Open Font License 1.1 |
| [zxing-wasm](https://github.com/Sec-ant/zxing-wasm), built on [ZXing-C++](https://github.com/zxing-cpp/zxing-cpp) | MIT, Apache 2.0 |
| [TinyCLIP](https://github.com/wkcn/TinyCLIP) and [ONNX Runtime](https://github.com/microsoft/onnxruntime), both from Microsoft | MIT |

## Limits

Distance, calories and heart rate are estimates. Portions read from photos are too, and hidden oil, ghee and sugar are easy to miss. Targets are for adults. Nothing here is medical advice.
