# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Mend-L is a browser gardening game on a small low-poly planet: three.js `WebGPURenderer` with TSL, strict TypeScript, Vite and Vitest. It runs only in desktop Chrome (WebGPU). Everything is procedural, with no model or texture assets. The design, the current feedback backlog and later ideas live in `docs/plan.md`. Read it before you change gameplay, and keep it up to date when the design changes.

## Commands

```
npm run dev                       # dev server on http://localhost:5180 (strict port); gallery at /gallery.html
npm run build                     # typecheck + production build
npm run typecheck
npm test                          # vitest run
npx vitest run src/sim/garden.test.ts      # one test file
npx vitest run -t "name of test"           # tests matching a name
npx tsx tools/balance.ts [--minutes 180] [--seed 1] [--every 6] [--idle] [--save shots/late.json]   # headless full game with a scripted gardener
npm run shoot -- --out shots/x.png --zoom walk --tod 0.4 --keys KeyW:2000   # screenshot; needs the dev server running
npm run shoot -- --out shots/x.png --load shots/late.json --zoom planet    # screenshot a save from balance.ts, e.g. to check performance with a full planet
```

The README documents the full `shoot` key syntax and the URL parameters used for testing (`seed`, `tod`, `zoom`, `yaw`, `freeze`, `demo`, `speed`, `pod`, `wild`, `rewilded`, `fresh`, `save`, `title`, `tutorial`). Use `save=0` or `demo=1` for experiments so a real save in localStorage isn't overwritten.

To check visual changes, take screenshots with `tools/shoot.ts` into `shots/` (gitignored) and look at them. `tools/launch.ts` finds a Chromium launch recipe that has a real WebGPU adapter and caches it in `.cache/webgpu-flags.json`. The page exposes `window.__garden` (`src/core/hooks.ts`) with `ready`, `error`, `settle(frames)` and render stats for the tooling.

## Architecture

The code is split into layers, and the split is deliberate:

- **`src/sim/`**: the whole simulation, in plain TypeScript. It may use three.js maths classes (`Vector3`) but must never import from `render/`, `game/` or `ui/`, or from `three/webgpu`/`three/tsl`. This is what makes it unit-testable and lets `tools/balance.ts` run hours of game time in seconds. All tests live here, next to the modules they test.
- **`src/render/`**: three.js views that read sim state and draw it (`GardenView`, `FaunaView`, `PodView`, `WreckView`, `LabView`, `ChamberView` for the lab's beds, `Ground`, `Sky`, `Post`), plus the intro's `ShipInterior` (a scene of its own with its own post pass, because the planet's post pass looks up wildness from the ground behind each pixel) and its holograms (`hologram.ts`, `GhostGarden`). Views have `sync(...)` methods called every frame and only update what has changed.
- **`src/game/`**: player-facing control: the robot, camera rig, `Gardener` (player actions: plant, harvest, grow beam, energy, and once the lab is found, scanning and the pollen canister), `Session` (what happens in play round the gardening: pausing, the lab's screen, autosaving, finding the lab, the celebration, the first pod's camera glance and the tutorial), save/load, pod waypoints and the intro (`Intro`, with `ShipActs` for its first two acts aboard the ship).
- **`src/audio/`**: Web Audio music and sound effects. Like the views, `Soundscape.sync` reads sim and robot state every frame and plays what has changed. `Music` schedules generative notes slightly ahead on the audio clock, and `Muzak` does the same for the intro's ship tune. The intro sets `Sound.intro` for what should play continuously and calls `Sound.cue` for one-offs. `Sound` builds the audio graph on the first user gesture, because browsers block audio before one.
- **`src/ui/`**: the DOM HUD (hotbar, scan info, pollen, toasts, the goal in the planet view, and cards for big moments such as finding the lab and the celebration), the intro's `Visor` (Mend-L's first-person HUD, and the flashes, fades and static between shots), the lab's screen (`LabPanel`: the crossing bench and the genome bank), the title screen and the pause menu.
- **`src/main.ts`**: wires everything together, switches between the title screen, the intro and play, and runs the frame loop, syncing the views. `src/gallery.ts` is a separate entry point (`gallery.html`) for viewing generated plants.

Key concepts that span several files:

- **`Ecosystem`** (`sim/ecosystem.ts`) owns one planet's `Planet`, `Taxonomy`, `Garden`, `SeedLibrary`, `Lab`, `LifeField`, `Fauna`, `Wreck` and `Pods`, and ticks them together. The game, saves and the balancing script all drive the planet through it. It also holds the `chapter`: 1 while the robot is stuck in the starting basin, 2 once it reaches the lab, which unlocks scanning and crossing and lets pods land anywhere.
- **The lab** (`sim/lab.ts`) keeps the genome bank (genomes kept from the field, matched by their saved encoding so they survive a reload) and runs the beds, where a library seed dusted with pollen from the robot's canister ripens into seeds in `CHAMBER_TIME`. Bed plants aren't in the `Garden`; `ChamberView` draws each in its own small batch. The lab's screen (`ui/lab.ts`) shows genes and the odds of a cross, and has a genetics primer (`ui/primer.ts`). It takes the controls but doesn't pause the world. Field crossing is left to moths; the player only crosses in the lab. Once the lab is found the scanner is instant: hovering shows a plant's traits or the ground's conditions. `wildness` is cached and recomputed only when its inputs change.
- **Places**: `Climate` (`sim/climate.ts`) gives the dry, hot, frost and thin-air conditions anywhere as analytic fields. A plant's `stress` (its shortfall: the most any condition exceeds its tolerance trait) and `vigour` are worked out once when it's planted. Over `COPES` it struggles; over `WITHERS` it loses health and dies, and `Garden` removes it, sets its phase to `'dead'` so animals let go of it, and bumps `deaths` so `GardenView` drops it from its batch (`PlantBatch` reuses freed slots). `Ground` bakes the conditions into a tint and the planet view's overlay.
- **The basin and traction**: `Planet` carves a deep basin into its height function, with cliffs all round except a landslide. The basin's walls and the landslide are *loose* ground. `grip` (`sim/traction.ts`) gives the steepest grade the robot can climb there, which rises with the life field, so planting is what lets it climb out. The robot slides back down ground steeper than its grip.
- **The wreck**: `Wreck` (`sim/wreck.ts`) is the orbit of the seed ship that broke up, placed relative to the basin so the intro frames it well. `WreckView` draws the debris as a pure function of time since the breakup, so it isn't saved. Pods fall along the orbit's direction.
- **Determinism**: everything derives from the seed through `Rng` (`core/Seed.ts`). Each subsystem gets its own stream (`seed ^ constant`). Don't use `Math.random()` in the simulation.
- **Planet**: the ground height is an analytic function of direction (`Planet`), so ground queries need no raycasts. There is no physics engine: movement is radial gravity plus a height lookup.
- **Genome → plant**: a genome (`sim/genome.ts`) is diploid genes, a pair of alleles for each entry of `LOCI`, plus the `traits` in [0, 1] worked out from them once. Everything that draws or simulates a plant reads `genome.traits`; crossing (`cross`), odds and saving work on the genes. Genomes are immutable, and libraries and the bank compare them by identity or by `encodeGenome`. The `form` trait picks a body plan. Species are clusters of traits (not counting tolerances) found by a leader algorithm in `Taxonomy` (`sim/species.ts`), not hard-coded types. For rendering, `shapeOf` rounds the shape traits into bins, and plants with the same `shapeKey` share one lazily built, cached geometry (`render/plantMesh.ts`, `render/plants.ts`). Each vertex carries the anchor and growth window of its part and up to two still-growing ancestors (so parts ride on growing parents), and the vertex shader grows the parts and then places the plant from per-instance attributes. This is why plants use `InstancedBufferGeometry` rather than `InstancedMesh`: the material's `positionNode` runs after an `InstancedMesh`'s own transform, but growth has to happen in the plant's frame first. WebGPU allows only eight vertex buffers, so per-vertex data is interleaved into one buffer and the instance attributes are kept few. Each shape is batched separately per patch of the planet (`REGIONS`), with bounds round its plants, so the renderer can frustum-cull batches (the shadow pass too) and `GardenView.cull` hides those behind the planet or beyond the fog.
- **Wildness** (`sim/wildness.ts`) comes in two kinds. *Local wildness* is the mean life within `LOCAL_REACH` of a point. `LifeMap` keeps a blurred map of it in a GPU texture (`wildMap` in `render/world.ts`), which the post pass samples per pixel for the colour grade (finding each pixel's ground from the depth buffer) and materials sample per fragment for bioluminescence. The music follows it round the robot. The planet's *score* combines coverage, diversity and fauna from 0 to 1. It isn't shown, and reaching 1 wins the game. The balancing targets and current results are in `docs/plan.md`. Re-run `tools/balance.ts` after changing growth, spread, fauna or scoring numbers.
- **Saves**: localStorage, one save per seed (`game/save.ts`). Each sim class has `save()`/`load()`, and `Ecosystem` aggregates them. Bump `SAVE_VERSION` in `save.ts` whenever the save's shape changes, because older saves are then ignored rather than migrated.

## Conventions

- Import core maths and geometry from `three`, the renderer and node materials from `three/webgpu`, and TSL functions from `three/tsl`. Vite aliases bare `three` to `three/webgpu` so the core isn't loaded twice.
- Before using an unfamiliar three.js/TSL API, check it against `node_modules/three` and `node_modules/@types/three`, and record what you find in `docs/THREE-NOTES.md`.
- Tunable constants sit at the top of their module with a doc comment giving their units.
