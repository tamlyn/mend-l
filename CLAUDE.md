# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Space Garden is a browser gardening game on a tiny low-poly planet: three.js `WebGPURenderer` with TSL, strict TypeScript, Vite and Vitest. It runs only in desktop Chrome (WebGPU). Everything is procedural, with no model or texture assets. The design, the current feedback backlog and later ideas live in `docs/plan.md`. Read it before you change gameplay, and keep it up to date when the design changes.

## Commands

```
npm run dev                       # dev server on http://localhost:5180 (strict port); gallery at /gallery.html
npm run build                     # typecheck + production build
npm run typecheck
npm test                          # vitest run
npx vitest run src/sim/garden.test.ts      # one test file
npx vitest run -t "name of test"           # tests matching a name
npx tsx tools/balance.ts [--minutes 180] [--seed 1] [--every 6] [--idle]   # headless full game with a scripted gardener
npm run shoot -- --out shots/x.png --zoom walk --tod 0.4 --keys KeyW:2000   # screenshot; needs the dev server running
```

The README documents the full `shoot` key syntax and the URL parameters used for testing (`seed`, `tod`, `zoom`, `yaw`, `freeze`, `demo`, `speed`, `comet`, `wild`, `rewilded`, `fresh`, `save`, `title`, `tutorial`). Use `save=0` or `demo=1` for experiments so a real save in localStorage isn't overwritten.

To check visual changes, take screenshots with `tools/shoot.ts` into `shots/` (gitignored) and look at them. `tools/launch.ts` finds a Chromium launch recipe that has a real WebGPU adapter and caches it in `.cache/webgpu-flags.json`. The page exposes `window.__garden` (`src/core/hooks.ts`) with `ready`, `error`, `settle(frames)` and render stats for the tooling.

## Architecture

The code is split into layers, and the split is deliberate:

- **`src/sim/`**: the whole simulation, in plain TypeScript. It may use three.js maths classes (`Vector3`) but must never import from `render/`, `game/` or `ui/`, or from `three/webgpu`/`three/tsl`. This is what makes it unit-testable and lets `tools/balance.ts` run hours of game time in seconds. All tests live here, next to the modules they test.
- **`src/render/`**: three.js views that read sim state and draw it (`GardenView`, `FaunaView`, `CometView`, `Ground`, `Sky`, `Post`). Views have `sync(...)` methods called every frame and only update what has changed.
- **`src/game/`**: player-facing control: the robot, camera rig, `Gardener` (player actions: plant, harvest, pollinate, grow beam, energy), save/load and comet waypoints.
- **`src/audio/`**: Web Audio music and sound effects. Like the views, `Soundscape.sync` reads sim and robot state every frame and plays what has changed. `Music` schedules generative notes slightly ahead on the audio clock. `Sound` builds the audio graph on the first user gesture, because browsers block audio before one.
- **`src/ui/hud.ts`**: the DOM HUD (hotbar, scan info, toasts, wildness panel, celebration).
- **`src/main.ts`**: wires everything together and runs the frame loop. `src/gallery.ts` is a separate entry point (`gallery.html`) for viewing generated plants.

Key concepts that span several files:

- **`Ecosystem`** (`sim/ecosystem.ts`) owns one planet's `Planet`, `Taxonomy`, `Garden`, `SeedLibrary`, `LifeField`, `Fauna` and `Comets`, and ticks them together. The game, saves and the balancing script all drive the planet through it. `wildness` is cached and recomputed only when its inputs change.
- **Determinism**: everything derives from the seed through `Rng` (`core/Seed.ts`). Each subsystem gets its own stream (`seed ^ constant`). Don't use `Math.random()` in the simulation.
- **Planet**: the ground height is an analytic function of direction (`Planet`), so ground queries need no raycasts. There is no physics engine: movement is radial gravity plus a height lookup.
- **Genome → plant**: a genome is a fixed list of traits in [0, 1] (`sim/genome.ts`). The `form` trait picks a body plan. Species are clusters of genomes found by a leader algorithm in `Taxonomy` (`sim/species.ts`), not hard-coded types. For rendering, `shapeOf` rounds the shape traits into bins, and plants with the same `shapeKey` share one lazily built, cached geometry (`render/plantMesh.ts`, `render/plants.ts`). Each vertex carries the anchor and growth window of its part and up to two still-growing ancestors (so parts ride on growing parents), and the vertex shader grows the parts and then places the plant from per-instance attributes. This is why plants use `InstancedBufferGeometry` rather than `InstancedMesh`: the material's `positionNode` runs after an `InstancedMesh`'s own transform, but growth has to happen in the plant's frame first. WebGPU allows only eight vertex buffers, so per-vertex data is interleaved into one buffer and the instance attributes are kept few.
- **Wildness** (`sim/wildness.ts`) combines coverage, diversity and fauna into a score from 0 to 1. It drives the colour grade and bioluminescence through the shared TSL uniform `wildnessLevel` (`render/world.ts`), and reaching 1 wins the game. The balancing targets and current results are in `docs/plan.md`. Re-run `tools/balance.ts` after changing growth, spread, fauna or scoring numbers.
- **Saves**: localStorage, one save per seed (`game/save.ts`). Each sim class has `save()`/`load()`, and `Ecosystem` aggregates them. Bump `VERSION` in `save.ts` whenever the save's shape changes, because older saves are then ignored rather than migrated.

## Conventions

- Import core maths and geometry from `three`, the renderer and node materials from `three/webgpu`, and TSL functions from `three/tsl`. Vite aliases bare `three` to `three/webgpu` so the core isn't loaded twice.
- Before using an unfamiliar three.js/TSL API, check it against `node_modules/three` and `node_modules/@types/three`, and record what you find in `docs/THREE-NOTES.md`.
- Tunable constants sit at the top of their module with a doc comment giving their units.
