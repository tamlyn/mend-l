# Space Garden

A gardening game on a tiny barren planet. See [docs/plan.md](docs/plan.md).

```
npm install
npm run dev
```

Then open http://localhost:5180 in desktop Chrome (WebGPU only).

The plant gallery at http://localhost:5180/gallery.html shows the catalogue species and a grid of random plants for each body plan.

URL parameters for testing: `seed`, `tod` (time of day, 0–1, 0.5 is noon), `zoom` (`close`, `walk` or `planet`), `yaw`, `freeze=1` (stop the clock).

`npm run shoot -- --out shots/x.png --zoom walk --tod 0.4 --keys KeyW:2000` takes a screenshot in headless Chromium while the dev server is running. Add `--page gallery.html` to shoot the gallery.
