# Upkeep

Last run: 2026-12-13, at c49e984

## Open

### Split the play session out of `main.ts`

`src/main.ts` wires the game together and also runs everything that happens around the gardening itself: switching between the title screen, the intro and play, pausing, autosaving, the lab card and the celebration, the first pod's camera glance, slip hints, and feeding the tutorial. It has the most churn in the repository (18 of the last 30 commits) because most features add a branch to it. All of that sits in one 360-line `boot()` closure with about twenty loose `let`s, so it can't be tested and a change to one moment means reading the whole loop. I'd move the play-mode state and per-frame rules into a `Session` class in `src/game/`, leaving `main.ts` to build the objects and run the frame loop. Behaviour would stay the same. Size: M.

**Decision needed:** this is a large diff in the file you touch most, and nothing is broken today. Do you want it now, or should it wait until the next feature (biomes, the lab's cross preview) adds more to the loop? I recommend doing it before the next feature, because the feature's diff would then be readable on its own.

**Answer:**

## Decided
