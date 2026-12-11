# Space Garden — plan

A gardening game on a tiny planet. You're a small robot sent to a barren world with a handful of seeds. Plant them, tend them, breed new varieties and coax the planet back to life until animals arrive and the place can look after itself. Then take your seed library to the next planet.

This plan covers the first version: one planet, playable start to finish. Later ideas are collected at the end.

## Pillars

- **You're the accelerant, not the engine.** The ecosystem runs on its own, but slowly, and it stalls without you. Plants only spread a short distance, so they can't cross barren gaps. Left alone, a few varieties take over. The player bridges gaps, brings in diversity and sets up the conditions for the next thing to happen.
- **Species come from genetics.** Every plant has a genome. Its shape and colour are generated from that genome, and so are its growth rate and spread. Species are groups of similar genomes, not hard-coded types. Crossing two plants produces something new.
- **The planet shows how you're doing.** There's no HUD progress bar. The world starts muted and dusty, and as it gets wilder it becomes more saturated, more varied and finally psychedelic, with bioluminescent nights under the stars. The wildness score only appears in the zoomed-out planet view.
- **No failure.** Plants don't die. There's gentle pressure on choices (limited energy, limited seeds) but nothing to lose.

## Look

Reference: `reference/style.png`, a faceted low-poly scene with a purple, teal and coral palette under dusk lighting.

- Flat-shaded low-poly everything: faceted planet, icosphere-like canopies, chunky stems.
- Purple atmospheric fog that cools and flattens distant things. On a small planet the horizon is close, so fog matters less for hiding distance and more for mood.
- Small emissive details (flowers, spores, bioluminescence) with gentle bloom.
- Night-time glow is worked out per fragment from the sun direction, so from planet view only the night side glows. Flowers glow brighter at night the wilder the planet is; glowing species' foliage and living ground (moss) join in as wildness rises.
- A colour grade driven by the wildness score. At zero it's dusty greys and ochres under a purple sky. At the target it's the full saturated palette of the reference and beyond.
- Starry sky, so night is never fully dark. Night is deep purple, lit increasingly by glowing plants as the planet comes alive.

## Tech

- three.js `WebGPURenderer` with TSL, TypeScript strict, Vite, Vitest. Desktop Chrome, mouse and keyboard. Same stack as `explore-and-survive`.
- Everything procedural. No model or texture assets.
- **No physics engine.** The ground is a height function on the sphere, so walking means radial gravity plus a height lookup. Rapier would be overkill.
- **The simulation is separate from rendering.** The ecosystem (plants, genetics, animals, comets, score) is plain TypeScript running on a fixed tick. It uses three.js maths classes like `Vector3` but nothing from the renderer. That makes it unit-testable and lets a headless script run the planet for hours of game time in seconds, which we'll need for balancing.
- Deterministic from a seed (`?seed=N`) for reproducible screenshots and bugs.
- Code to bring over from `explore-and-survive` (MIT): `Input`, `Spring`, `Seed`/`NoiseJS`, the Playwright screenshot tool, and `docs/THREE-NOTES.md` with its API gotchas. Its rendering and vegetation code targets a realistic look and doesn't suit flat-shaded low-poly, so we start that fresh.

## The planet

- Radius about 50 m, so under a minute and a half to drive round at robot speed. The number is easy to tune, and later planets can be bigger.
- A subdivided icosphere displaced by noise: gentle hills, a few rocky outcrops and craters. Flat shaded.
- The ground height is an analytic function of direction, so ground queries are cheap and need no raycasts against the mesh.
- A **life field** stored on the planet's vertices. Plants raise it around them, and it tints the ground from dust to moss. This shows spread visually and costs nothing to run. The first planet is uniformly fertile, so the life field is cosmetic for now. On later planets it can become real soil fertility.
- A spatial hash on 3D positions, for neighbour queries such as crowding, pollination range and animal targeting.
- Day and night: the sun direction rotates around the planet. Starfield skybox. A cycle lasts perhaps 6–8 minutes. Light is worked out per point from that point's own sun height, so one side of the planet is in day and the other in night. The sky follows the sun's height above the planet's visible edge, so the sun sets when it goes behind the planet.

## Opening

- **Title screen**: the barren planet turns slowly behind the game's name. It offers Continue when there's a save for this seed, and New game, which asks again before throwing a garden away.
- **Intro**: about fifteen seconds, skippable with any key. The robot streaks down out of the sky like a comet, the camera dives in from the planet view, and it crashes, bounces and rights itself. Captions set up the story: a barren planet, a dented gardening robot with a pouch of seeds, and the mission to bring the world back to life.
- **Tutorial**: a card of hints for the first few minutes, with a button to skip it. Steps cover driving, comets, the camera, planting, the grow beam, pollinating, harvesting, the planet view and the pause menu, then the mission. A step only shows once it's relevant (the comet step waits for a comet, pollinating for a flower), and a step the player has already done is never shown. Progress belongs to the player, not the planet, so it's stored once rather than in each save.
- **Pause menu**: Esc pauses the game and opens a menu with the full list of controls, so they don't need to sit on screen all the time. It also has the music and effects volumes, mute, and New game (asking again first, as on the title screen). The world stops while paused, and it saves. The music plays on, but the world's sounds fall quiet.

## The robot

- A procedural low-poly robot: a boxy body on treads with a head on a neck. Expressive through animation, not detail.
- Tank controls: W/S drive forwards and back, A/D steer. Up is always the surface normal.
- Shift fires rocket boosters for 2.5× speed, burning energy from the same bar as the grow beam, so fetching a far comet is a trade against growing plants.
- Mouse cursor stays free (no pointer lock). In the 3/4 view you point at things.

### Camera

Fixed pitch at each zoom level, following the robot in its local tangent frame. The camera is lazy: it only swings round behind the robot while it's driving, and lets the robot wander a little way from the centre of the frame before following. Q/E or a middle-drag rotates the yaw straight away, without waiting for the robot to move. The mouse wheel steps between levels, and some actions change the level automatically.

- **Close**: for planting, harvesting, dusting and scanning.
- **Walk**: the default 3/4 view.
- **Planet**: the camera pulls right out to show the whole globe. Also shows the wildness score and its three bars, with cover given as a share of the planet against the 25% target. Above 50% it adds a tip on the bar that lags most, because late in the game it's not obvious what's holding the score back (usually diversity, which rewards an even mix rather than more of the common species). Toggle with Tab. Here Q/E and middle-drag swing the camera round the globe, to look over the whole garden.

When a comet comes down the camera pulls out to the planet view, starting just before the comet comes into that view.

### Actions

Every action works on what's under the cursor, within reach of the robot. When the pointer is over several plants it picks the one it's most nearly centred on, leaning towards plants ready to harvest or pollinate.

- **Plant**: pick a seed from the hotbar and click the ground.
- **Harvest**: click a plant that has gone to seed to collect its seeds into the library.
- **Dust pollen**: click a flowering plant to pick up its pollen, then click a compatible flowering plant to fertilise it. Its next seeds are hybrids. This is the only way to cross plants until pollinators arrive. Pollen stays in the robot's canister, glowing the flower's colour, until used. Clicking a flower the pollen can't cross with takes that flower's pollen instead, so every click does something.
- **Grow**: hold the right mouse button to beam at a plant and speed up its growth. Uses energy. A full bar takes most plants from seed to seed.
- **Scan**: hover over a plant to see its species, growth stage and key traits.

## Plants and genetics

### Genome

A small vector of numeric traits in [0, 1], roughly:

| Group | Traits |
|---|---|
| Form | body plan (blob canopy / spire / fan / bulb), height, girth, branching, canopy size |
| Colour | foliage hue, accent hue, flower hue |
| Flower | flower size, nectar (attracts pollinators) |
| Life | growth rate, spread radius, seed count, glow |

The body plan picks a generator, and the remaining traits are its parameters. Starting species and comet species are hand-picked genomes, with a little random variation per seed.

### Inheritance

- **Self-seeding** produces near-clones with a small mutation.
- **Self-seeding** is pulled a little back towards the species' leader each generation (stabilising selection), so unattended lineages don't drift into new species.
- **Pollination** (by hand or by insects) produces hybrids. Each trait lands somewhere between the parents, plus mutation, so siblings are alike and a cross makes one recognisable new species. The body plan comes from the seed parent: you choose the shape by choosing which plant to dust.
- **Distance** is a weighted RMS of trait differences, with body plan weighted heavily and hues measured round the colour wheel.
- Two plants are **compatible** if their genomes are closer than a threshold. Very different plants won't cross. Bridging species through intermediate hybrids becomes a puzzle. The first comet species crosses with the starter.
- **Species** are found by clustering genomes with a simple leader algorithm. Each cluster gets a generated descriptive name (such as "Cobalt tree" or "Glow amber spike") and an icon colour. Diversity is measured over these clusters.

### Life cycle

Seed → sprout → juvenile → mature → flowering → seeding, then back to flowering. Growth speed depends on the growth-rate trait, the grow beam and crowding. When seeding, a plant occasionally drops seeds within its spread radius onto open ground. A crowding cap stops monocultures from filling every gap and leaves space for the player to intervene.

### Rendering

Thousands of plants that each look unique would be expensive. The trade-off:

- Shape traits are rounded to a few levels each. Plants with the same rounded shape share one generated mesh, drawn as an `InstancedMesh`.
- Colour, glow and growth are set per instance, so colours stay continuous even though shapes are shared.
- Plants grow part by part. The generators emit parts in growth order, and each vertex records where its part joins its parent and the slice of growth over which it swells out. The vertex shader grows the parts from the plant's growth, and a part is carried along as its parent grows. So a plant starts as a seed, a first leaf pops out on a short shoot and rides up as the stem lengthens, and more leaves and branches follow. Growth nests three parts deep; an ancestor that has finished growing before a part starts doesn't count towards that limit. Flowers open the same way on their own clock when the plant flowers.
- Meshes are generated lazily and cached.
- Budget: about 4,000 plants for the first version.

## Seed library

- Seeds keep their own genome, grouped by species. Breeding only means something if the seed you plant is the cross you made.
- The hotbar shows species. A library panel lists every seed you hold and the species you've discovered.
- Library entries are what you carry to the next planet (later).

## Comets

- Every 1–2 minutes a comet streaks across the sky and lands somewhere random, often on the far side. Walking to it gets you exploring.
- A comet carries either **seeds** of a new species (hand-picked genomes, released roughly in order of complexity) or **energy** for the grow beam.
- A slow passive trickle of energy means you're never completely stuck waiting for a comet. Once the bar runs dry, the boosters and beam stay off until it has recharged to 10%.

## Animals

Where animals come from is left as a mystery for later. For now they rise out of the ground near the conditions that attract them, which hints at something.

1. **Pollinators**: small glowing moth-like insects in loose flocks. They arrive when there are enough flowering plants with high nectar in an area. They fly between flowering plants, carry pollen and make hybrids without you, which is when the ecosystem starts running itself.
2. **Seed carriers**: small hopping creatures. They arrive once there's enough plant cover and diversity. They pick up seeds from seeding plants and drop them some distance away, crossing gaps that plants can't cross by themselves.

Animals are simple steering agents in the simulation. The player can watch them but not interact.

Arrival is checked every few seconds against a sample of plants, so the cost doesn't grow with the garden:

- A flock of moths rises where flowering plants within 8 m add up to enough nectar, away from other flocks. Each moth forages within 14 m of where its flock rose, favouring high-nectar flowers. A flower that's already been pollinated, by hand or by moth, keeps its cross, so moths never undo the player's breeding.
- A hopper comes up beside a mature plant with at least 20 plants of 3 or more species within 10 m. It takes seeds from seeding plants near its home and buries each one 15–35 m away, retrying nearby if the spot is blocked.

## Wildness score

Computed in the simulation and used for the colour grade, bioluminescence and the win condition:

- **Coverage**: the share of the planet's surface that the life field marks as alive.
- **Diversity**: a Shannon index over species.
- **Fauna**: which animal types are present, and how many.

Coverage counts against a target of 25% of the surface, and diversity is the effective number of species (the exponential of the Shannon index) against a target of 8. Fauna counts moths against a target of 30 and hoppers against 8, each kind making up half of the fauna share. The three parts are averaged.

Balancing (`tools/balance.ts`) plays with a bot that does one job every 6 seconds, leaning towards whichever bar lags, and never uses the grow beam. It rewilds in 42–51 minutes across eight seeds. Left alone, the planet stays a monoculture and reaches about 30% after 90 minutes. Diversity fills by 20 minutes and fauna by 40, so the last stretch is coverage alone.

Combined into a value from 0 to 1. At 1, the planet is rewilded and the first version ends with a celebratory planet view. In later versions this is where you move to the next planet.

## Sound

Everything is synthesised with Web Audio, with no samples, in keeping with the procedural look. Audio starts on the first click or key press (the browser requires one), pauses while the page is hidden, and M mutes it. The pause menu sets the music and effects volumes, which are stored for the player rather than in each save.

- **Music**: sparse generative ambient in D major. Soft pads drift between five chords every 14–22 seconds, a bell melody wanders between nearby chord notes, and a deep bass note sometimes sits under a chord. On a barren planet there's a note every few seconds and the pads come and go. As wildness rises, the pads fill in and brighten, notes come more often, short phrases appear and octave sparkles join in. The pads and bells share a long reverb and the bells trail into a slow echo.
- **Effects** are quiet and sit under the music. They're as loud as they are near the robot and panned to where they are on screen. The robot whirs and its treads patter as it drives, and the boosters roar. The grow beam hums on the current chord's root and fifth. Moths flutter, louder the more are nearby. Hoppers chirp as they take off and pat as they land. A falling comet whistles down in pitch, then thuds and roars as it lands, duller on the far side of the planet. Planting, harvesting, pollinating and opening a comet have small sounds, and the chimes use notes from the current chord so they stay in tune with the music. The intro's crash has a thud, a clang and a clank for each bounce.
- Plants are silent.

## Save

localStorage, versioned, one save per seed. Saves genomes, plants (position, genome, age, stage), the life field, library, energy, time of day, comets, the robot and where the animals are. What the animals were doing starts afresh on load. Autosaves every 30 seconds and when the page is hidden. Time only passes while playing. A full planet saves to about 1 MB.

## Milestones

All eight milestones of the first version are done: world, plants, gardening, comets, breeding, coming alive, animals, and save, balancing and the win state.

## Feedback to address

- **Seeds should appear and ripen one by one**, not all at once, and you should see them fall, blown or tumbled by the wind. Plant parts already carry their own growth timing in the mesh, and flowers open on a separate per-instance clock, so seed heads could ripen the same way.
- **Hand pollination and hybridising is hard to make sense of.** It could be really cool, but it's easy to ignore at the moment. Maybe it becomes a mechanic for later stages (a later planet, or once moths show what crossing does) instead of being there from the start.
- **The flowering window is short for hand pollination** (40 s, and less under the grow beam). If carrying pollen between flowers feels fiddly, lengthen it or let pollen be applied to a plant that's about to flower.
- **The robot drives through plants.** It feels wrong, but solid plants can trap the robot in dense planting, since hand planting packs plants closer than the robot is wide. Options: collide only with the stems of plants taller than the robot, or have plants bend and spring back as it pushes through.

## Ideas for later

- **More planets** with different conditions: gravity (jump height, plant height), poor soil that plants must improve, light, temperature, water. Plants adapted to one planet struggle on another, so breeding for the destination matters.
- **Travel**: a ship, a star map, bringing the seed library with you.
- **Tools and upgrades**: bigger seed pouch, wider grow beam, faster treads, a soil conditioner, a pollen sprayer. Possibly found in comets.
- **Where the animals come from**: a mystery to uncover across planets.
- **Larger animals**: grazers that trim plants and keep monocultures down, burrowers that improve soil, and eventually something big to watch from afar.
- **Seasons, drought or plant death** if the game needs more pressure.
- **Photo mode.**
- **Water**: pools and streams that plants need on drier planets.
