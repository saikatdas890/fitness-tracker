# Fitness Tracker

A static web app (Preact, no build step): `index.html`, `js/`, `css/`. The iPhone app in `ios/` shows the same files in a web view. How it fits together: `docs/architecture.md`.

## Find things with the graph instead of opening files

    node tools/graph.mjs                    every file and what it is for
    node tools/graph.mjs saveRun            where it is, its code, what it uses, what uses it, its tests
    node tools/graph.mjs store.js           what is in a file, without its code
    node tools/graph.mjs "heart rate"       search, also in the words on screen

It also takes messages to the iPhone app (`begin`), saved keys (`ft-look`), styles (`.strip`), and several questions at once. It reads the code each time, so it is never out of date. Before an edit, read only the lines it names. Read a whole file only to change most of it.

Never print `vendor/`, `js/vendor/`, `js/icons.js`, `foods.json` or `vision/`.

## After a change

1. `node tools/build_sw.mjs` if the web app changed. Without it, phones keep the old version.
2. `node --test "tests/*.test.mjs"`

Scripts in `tools/` write `sw.js`, `js/icons.js`, `foods.json`, `icon.svg` and `screenshots/`: change the script. If `main` has moved, a conflict in `sw.js` means nothing: take either side and run step 1.
