# Space Garden

A gardening game on a tiny barren planet. See [docs/plan.md](docs/plan.md).

```
npm install
npm run dev
```

Then open http://localhost:5180 in desktop Chrome (WebGPU only).

The plant gallery at http://localhost:5180/gallery.html shows the catalogue species and a grid of random plants for each body plan. Add `?crosses=1` to see each compatible catalogue pair with a brood of hybrids between them.

URL parameters for testing: `seed`, `tod` (time of day, 0–1, 0.5 is noon), `zoom` (`close`, `walk` or `planet`), `yaw`, `freeze=1` (stop the clock), `demo=1` (every catalogue species plus a patch of plants round the robot), `speed` (simulation speed multiplier), `comet` (seconds until the first comet), `wild` (force the look for a wildness from 0 to 1; the score itself is unaffected).

`npx tsx tools/pacing.ts [minutes]` runs the garden headless from a single plant and reports how far it spreads.

`npm run shoot -- --out shots/x.png --zoom walk --tod 0.4 --keys KeyW:2000,move:700:500,Mouse0:80` takes a screenshot in headless Chromium while the dev server is running. Add `--page gallery.html` to shoot the gallery.
