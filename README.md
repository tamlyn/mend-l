# Mend-L

A gardening game on a small barren planet. See [docs/plan.md](docs/plan.md).

```
npm install
npm run dev
```

Then open http://localhost:5180 in desktop Chrome (WebGPU only).

The plant gallery at http://localhost:5180/gallery.html shows the catalogue species and a grid of random plants for each body plan. Add `?crosses=1` to see each compatible catalogue pair with a brood of hybrids between them, or `?stages=1` to see each catalogue species growing from seed to flower. `?growth=` (0–1) sets how grown the plants are, and `?wild=` (0–1, default 0.4) sets the colour grade.

URL parameters for testing: `seed`, `tod` (time of day, 0–1, 0.5 is noon), `zoom` (`close`, `walk` or `planet`), `yaw`, `freeze=1` (stop the clock), `demo=1` (every catalogue species, a patch of plants round the robot, and the lab already found), `speed` (simulation speed multiplier), `pod` (seconds until the first cargo pod), `wild` (force the look and music for a local wildness from 0 to 1, everywhere; the score itself is unaffected), `rewilded=1` (show the end-of-game celebration), `title=0` (skip the title screen and the intro and go straight into the game), `intro` (start the intro this many seconds in, for shooting a moment of it), `tutorial` (`0` turns the tutorial and the lab's lessons off, `1` starts the tutorial again from the beginning).

The game saves to localStorage every 30 seconds and when the page is hidden, one save per seed. `fresh=1` deletes the save and starts again. `save=0` neither loads nor saves, and nor does `demo=1`.

`npx tsx tools/balance.ts [--minutes 180] [--seed 1] [--every 6] [--idle] [--save shots/late.json]` plays a whole game headless with a scripted gardener, reports when it climbs out of the basin and the wildness score every five minutes, then the plants per species. `--idle` plants the starter seeds and leaves the planet alone. `--save` writes the end state as a game save.

`npm run shoot -- --out shots/x.png --zoom walk --tod 0.4 --keys KeyW:2000,move:700:500,Mouse0:80` takes a screenshot in headless Chromium while the dev server is running. It passes `title=0` and `tutorial=0` unless told otherwise, so add `--title 1` to shoot the title screen and intro. Join keys with `+` to hold them together (`ShiftLeft+KeyW:700`), and end a step with `:hold` to keep the keys down for the screenshot. Add `--page gallery.html` to shoot the gallery, and `--load shots/late.json` to open a save written by the balance script, which is handy for checking performance with a full planet.
