# Mend-L — plan

A gardening game on a small planet. You're Mend-L, a small repair robot from a seed ship that broke up in orbit over a barren world. You crash-land in a deep crater with a handful of seeds. Plant your way out, find the ship's genome lab, then breed new varieties and coax the whole planet back to life until animals arrive and the place can look after itself.

This plan covers the first version: one planet in two chapters, playable start to finish. Later ideas are collected at the end.

## Story and chapters

The seed ship's cargo is scattered: some of it in orbit as a spreading ring of debris that keeps dropping cargo pods, and one big piece, the genome lab, which fell with the robot and came down on the crater's rim. The robot was built to fix the ship, and with the ship beyond repair it takes it on itself to repair the planet instead. Its name, Mend-L, nods to Gregor Mendel, whose laws the lab's crossing follows. Why the planet died, and where the animals come from, is a mystery to leave for later.

1. **The crater.** The robot lands in a deep basin with walls too steep to climb. One side has collapsed into a landslide of loose rubble, gentler than the walls but too loose for the treads. Roots bind loose ground, so the goal is to plant your way up the landslide. There are no score targets in this chapter. Pods land inside the crater and bring only one new species, so the player learns planting, the grow beam, harvesting and pods with little to juggle. Moths can still arrive and cross plants, which hints at what crossing does before the player can do it themselves.
2. **The planet.** At the top of the landslide, just over the rim where the player can't miss it, is the ship's genome lab. Finding it gives the robot a scanner for reading plants and the ground, and the lab's beds grow seeds in seconds, dusted with pollen the robot brings back. From here the goal is to rewild the whole planet. Pods land anywhere and bring the rest of the catalogue, including hardy plants for the parts of the planet that are hard to grow in.

Parts of the planet are dry, hot, frosty or high with thin air, and plants that can't cope there wither and die. Covering them means finding plants with the tolerances you want and breeding them into better plants in the lab, with Mendelian genetics. Steps 1 and 2 of `docs/breeding.md` are built; shade, trade-offs, linkage and alien places are still to come.

## Pillars

- **You're the accelerant, not the engine.** The ecosystem runs on its own, but slowly, and it stalls without you. Plants only spread a short distance, so they can't cross barren gaps. Left alone, a few varieties take over. The player bridges gaps, brings in diversity and sets up the conditions for the next thing to happen.
- **Species come from genetics.** Every plant has a genome. Its shape and colour are generated from that genome, and so are its growth rate and spread. Species are groups of similar genomes, not hard-coded types. Crossing two plants produces something new.
- **The planet shows how you're doing.** There's no HUD progress bar. The world starts muted and dusty, and as it gets wilder it becomes more saturated, more varied and finally psychedelic, with bioluminescent nights under the stars, place by place as each place comes alive. There's no score on screen.
- **Gentle pressure.** Limited energy and seeds, and places that are hard to grow in. Plants die only where they can't cope with their place, and the game always says so before you plant.

## Look

Reference: `reference/style.png`, a faceted low-poly scene with a purple, teal and coral palette under dusk lighting.

- Flat-shaded low-poly everything: faceted planet, icosphere-like canopies, chunky stems.
- Purple atmospheric fog that cools and flattens distant things. On a small planet the horizon is close, so fog matters less for hiding distance and more for mood.
- Small emissive details (flowers, spores, bioluminescence) with gentle bloom.
- Night-time glow is worked out per fragment from the sun direction, so from planet view only the night side glows. Flowers glow brighter at night the wilder their surroundings are; glowing species' foliage and living ground (moss) join in as wildness rises.
- A colour grade driven by local wildness, per pixel. Barren ground is dusty greys and ochres under a purple sky. A lush garden is the full saturated palette of the reference and beyond.
- Starry sky, so night is never fully dark. Night is deep purple, lit increasingly by glowing plants as the planet comes alive.

## Tech

- three.js `WebGPURenderer` with TSL, TypeScript strict, Vite, Vitest. Desktop Chrome, mouse and keyboard. Same stack as `explore-and-survive`.
- Everything procedural. No model or texture assets.
- **No physics engine.** The ground is a height function on the sphere, so walking means radial gravity plus a height lookup. Rapier would be overkill.
- **The simulation is separate from rendering.** The ecosystem (plants, genetics, animals, pods, score) is plain TypeScript running on a fixed tick. It uses three.js maths classes like `Vector3` but nothing from the renderer. That makes it unit-testable and lets a headless script run the planet for hours of game time in seconds, which we'll need for balancing.
- Deterministic from a seed (`?seed=N`) for reproducible screenshots and bugs.
- Code to bring over from `explore-and-survive` (MIT): `Input`, `Spring`, `Seed`/`NoiseJS`, the Playwright screenshot tool, and `docs/THREE-NOTES.md` with its API gotchas. Its rendering and vegetation code targets a realistic look and doesn't suit flat-shaded low-poly, so we start that fresh.

## The planet

- Radius 100 m, so about two and a half minutes to drive round at robot speed. The number is easy to tune.
- A subdivided icosphere displaced by noise: gentle hills, a few rocky outcrops and craters. Flat shaded.
- **The basin** where the game starts: a floor about 30 m in radius, 6 m below the ground round it, ringed by cliffs about 4 m across. On one side a landslide rises from 25.5 m to 40 m from the centre, steepest in the middle at a grade of about 0.65 (33°). The planet's hills are calmed inside the basin so the landslide is about as steep on every seed. The cliffs are coloured as rock and the landslide as speckled rubble.
- **Loose ground**: the basin's walls and the landslide. Firm ground can be driven up at any slope, as before, but on loose ground the robot can only climb a grade of 0.25 when it's bare, rising to 0.85 where the ground is fully alive. The walls are steeper than any roots can hold. Only loose ground has this rule, because the planet's ordinary terrain has steep spots (small crater walls, outcrop flanks) that would trap the robot.
- Nothing takes root on ground steeper than a grade of 1.5, which keeps plants off the cliffs.
- The ground height is an analytic function of direction, so ground queries are cheap and need no raycasts against the mesh.
- A **life field** stored on the planet's vertices. Mature plants raise it around them, and it tints the ground from dust to moss. Growing plants don't, so moss spreads a generation behind the plants, and binding the landslide means waiting for the plants on it to mature. This shows spread visually and costs nothing to run. The first planet is uniformly fertile, so the life field is cosmetic for now. On later planets it can become real soil fertility.
- **Growing conditions**: four analytic fields over the surface, like the height, each from 0 (mild) to 1 (`sim/climate.ts`). **Dry**: patches of desert from noise, and the rims of craters. **Hot**: a band round the equator (the sun circles the y axis), broken up by noise, and the dark rock round outcrops. **Frost**: the poles and the floors of craters. **Thin air**: the highest ground. Within about 95 m of the basin's centre everything fades to mild, so the start and the lab never ask more than the starter can do. Away from the basin about half the plantable ground is mild. Bare ground is tinted by its conditions (sandy, ruddy, pale, grey).
- A spatial hash on 3D positions, for neighbour queries such as crowding, pollination range and animal targeting.
- Day and night: the sun direction rotates around the planet. Starfield skybox. A cycle lasts perhaps 6–8 minutes. Light is worked out per point from that point's own sun height, so one side of the planet is in day and the other in night. The sky follows the sun's height above the planet's visible edge, so the sun sets when it goes behind the planet.

## Opening

- **Title screen**: the barren planet turns slowly behind the game's name. It offers Continue when there's a save for this seed, and New game, which asks again before throwing a garden away.
- **Intro**: a cut scene of a little under fifty seconds, skippable with any key. A new game that starts from a reload (New game over an existing save) first waits for a click on a Begin card, because browsers only allow sound after one. The card sits over the intro's opening shot, which holds until then. There are no captions: the visuals and the robot's HUD tell the story.
  0. **The ship under way.** The seed ship cruises through a nebula towards the planet, dust streaking past, and the camera pushes in through its turning ring to the window of the lab slung underneath, where the next act is set. It's a scene of its own, so it doesn't depend on where the planet or its sun are.
  1. **The ship, in first person.** It opens on Mend-L rolling down a quiet corridor in the ship's genome lab module, the camera pushing in on its face, then cuts to its eyes so the player knows whose view it is. Its HUD boots, the visor darkening towards its edges so the HUD reads over the bright walls: a thin cyan frame and a repair list. The HUD's language is the desired state drawn as a blue hologram over the current state in normal colour. Vibraphone lift music plays from the ship's speakers, thin as a cheap radio. A dented, sparking patch on the hull (a jagged plate welded over an old hole) has the ghost of a flat one over it; the head beam (the grow beam) sweeps it, the panel morphs into its ghost, the ghost fades and the task is ticked. Then a drooping seedling in a seed bed, with the ghost of the grown plant over it; the beam grows it up into its ghost. Two mends, no more, so it stays tight. Setting this in the lab shows the player that the lab is where seed beds are, before they watch it fall.
  2. **The alarm.** As a third task appears (a flickering light), the muzak dies, a klaxon whoops, the lights drop to a throbbing emergency red, the camera shakes and the HUD glitches into a hull breach warning. Cut to third person in the corridor: the patch Mend-L just mended blows out, leaving a jagged hole, and the robot is dragged off its treads, tumbling, out through the breach.
  3. **The wreck.** Cut to the ship from outside, close to through a long lens: a flower of a ship, with greenhouses under geodesic domes, a turning habitat ring, solar wings opening like petals round its stern and the genome lab slung underneath, with Mend-L tumbling away from the hole. Small blasts run through it, then it goes up in a low-poly fireball that cools from white through coral and magenta to violet, and its parts fly off whole. The camera pulls out to the planet view as the genome lab falls out of the wreck first and comes down just beyond the crater's rim with a flash and a distant thud, so the player has seen where it went. Then the robot streaks down like a meteor, the camera dives in and turns up to see it coming, and it crashes into the crater. Meteors trail ragged flames that bend along the path they've flown and shed embers. The sky for this act is a nebula cut into triangles, which fades into the planet's own sky as the camera dives.
  4. **The landing, in first person.** On impact, a white flash and static, then the HUD reboots, counting its dents. The dust settles on the crater floor and the robot's head comes round to look up the landslide. A scan sweeps outwards and fills the crater with blue holograms of real species from the catalogue, thickest up the landslide to hint at the way out, and the game's music comes in. The new task appears, glitched by the crash: `MEND #π#©∆%`. The camera pulls back out through the head into the third-person walk camera, the ghosts fade and play begins.

  The ship interior is a scene of its own, not placed in the planet's world, because the post pass works out each pixel's ground from the depth buffer. It only has to look right from a few camera angles. It looks as alive as the planet does at its wildest, so the player sees what the ship was carrying before it's lost: a long corridor of octagonal ribbed bays whose walls and floor are uneven triangles in patches of teal, violet, magenta and coral, with planter shelves, seed beds, creepers, seed drawers, readouts of DNA, and grow lamps throwing coloured pools between the warm ceiling crystals. It fades into violet haze at both ends, with a closed door behind Mend-L and a big window onto the planet ahead. The bay with the dented patch is left bare so the patch stands out. When the hull gives way, the hull round the hole peels outwards, glowing hot, and leaves and scraps stream out through it.
- **Tutorial**: a card of hints for the first few minutes, with a button to skip it. Steps cover driving, pods, the camera, planting, the grow beam, harvesting, how to get out of the crater, the planet view and the pause menu. Once the lab is found they cover scanning, collecting pollen, crossing in the lab, the genome bank and the mission. A step only shows once it's relevant (the pod step waits for a pod, collecting pollen for the lab and a flower, crossing for pollen in the canister), and a step the player has already done is never shown. Progress belongs to the player, not the planet, so it's stored once rather than in each save.
- **Pause menu**: Esc pauses the game and opens a menu with the full list of controls, so they don't need to sit on screen all the time. It also shows the current chapter's goal, and has the music and effects volumes, mute, and New game (asking again first, as on the title screen). The world stops while paused, and it saves. The music plays on, but the world's sounds fall quiet.

## The robot

- A procedural low-poly robot: a boxy body on treads with a head on a neck. Expressive through animation, not detail.
- Tank controls: W/S drive forwards and back, A/D steer. Up is always the surface normal.
- Shift fires rocket boosters for 2.5× speed, burning energy from the same bar as the grow beam, so fetching a far pod is a trade against growing plants.
- Where loose ground is too steep for the treads, the robot can't drive uphill and slides back down, kicking up dust from its treads with a grinding sound, and a toast says whether the ground is too loose (roots would help) or simply too steep.
- Mouse cursor stays free (no pointer lock). In the 3/4 view you point at things.

### Camera

Fixed pitch at each zoom level, following the robot in its local tangent frame. The camera is lazy: it only swings round behind the robot while it's driving, and lets the robot wander a little way from the centre of the frame before following. Q/E or a middle-drag rotates the yaw straight away, without waiting for the robot to move. The mouse wheel steps between levels, and some actions change the level automatically.

- **Close**: for planting, harvesting, collecting pollen and scanning.
- **Walk**: the default 3/4 view.
- **Planet**: the camera pulls right out to show the whole globe, and shows the current chapter's goal. Once the lab is found, an overlay colours the planet by its conditions, fading in as the camera pulls out, with a key under the goal. Toggle with Tab. Here Q/E and middle-drag swing the camera round the globe, to look over the whole garden.

When the first pod comes down the camera pulls out to the planet view, starting just before the pod comes into that view.

### Actions

Every action works on what's under the cursor, within reach of the robot. When the pointer is over several plants it picks the one it's most nearly centred on, leaning towards plants ready to harvest or pollinate.

- **Plant**: pick a seed from the hotbar and click the ground.
- **Harvest**: click a plant that has gone to seed to collect its seeds into the library.
- **Collect pollen** (once the lab is found): click a flowering plant to put its pollen in the robot's canister, which holds four kinds and glows the newest one's colour. Collecting a fifth tips out the oldest. Pollen keeps until it's used in the lab. Nothing is crossed by hand in the field; only moths do that.
- **Grow**: hold the right mouse button to beam at a plant and speed up its growth. Uses energy. A full bar takes most plants from seed to seed.
- **Look**: hover over a plant to see its species, its growth stage and how it's doing in its place (struggling, withering or thriving).
- **Scan** (once the lab is found): the scanner is instant. Hovering over a plant shows its key traits and tolerances as bars with numbers, and hovering over bare ground shows that spot's conditions on the same scale. Press F on a plant to keep its genome in the lab's genome bank. With a seed selected, the hint says before planting whether it would struggle, die or thrive there, and the cursor turns amber if it wouldn't cope.

### The lab

Click the lab when the robot is beside it, or press G, to go inside. The screen fades to a room that is a stretch of the seed ship's own corridor, with Mend-L in it. The world carries on outside. Away from the lab, G opens just the genome bank, down the right-hand side.

- **The bench** has two pedestals. Along the bottom are racks of every seed in the library (identical ones, such as a pod's, share a tile) and the canister's pollen, as pictures of the plants they make. Picking one stands its plant on a pedestal and strings its half of a DNA helix across the room; the second parent completes it. Once one parent is picked, plants it can't cross with are dimmed.
- **Genes are gems** cut from two halves, the left from the seed parent and the right from the pollen parent, coloured by value or hue. A dominant half has a bright edge, a recessive one is hollow and a blending one is plain. The racks show each plant's gems for the trait being looked at, so carriers can be found.
- **The crossing square** appears between the parents, for one trait at a time: the halves each can hand on along two sides, and a picture of the seedling each pairing makes, with the odds under it. Pointing at a seedling shows whose halves went into it. A trait set by several genes has a small square for each, and a histogram of where they add up to, marked with where each parent stands. The odds are exact, worked out from every way the genes can pair up. It starts on a trait whose seedlings differ, and traits that vary are lit.
- **The three beds** stand beyond the bench. Planting a cross uses up the seed and the pollen, and moves the camera to the beds. The lab's grow ray, which has power to spare, takes the plant from seed to seed head in 15 seconds: it grows for 9, flowers for 3 as the chosen pollen drifts down on it, and then sets seed. A toast says when a head is ripe, if the player has left. The seeds wait on the bed until they're collected there, which lays them out as the plants they'll be, in order of the trait they differ in. They go into the library, sorted into species: as many as the plant would set in the field. A species founded by a cross records its parents, which the lab shows under its name.
- **The genetics is taught by doing.** There is no primer. One-sentence lessons (`ui/lessons.ts`) wait until the player's own cross has put what they explain on screen: halves, handing them on, hidden halves, hidden halves meeting, parents that always make the same thing, several genes adding up, and crossing back to keep a hardy gene. There's at most one for each thing the player does, and each is told once, for every planet.
- **The genome bank** shows every kept genome as a picture. Picking one shows its genes, including recessive ones it carries without showing.

## Plants and genetics

### Genome

A plant's traits are numbers in [0, 1], roughly:

| Group | Traits |
|---|---|
| Form | body plan (blob canopy / spire / fan / bulb), height, girth, branching, canopy size |
| Colour | foliage hue, accent hue, flower hue |
| Flower | flower size, nectar (attracts pollinators) |
| Life | growth rate, spread radius, seed count, glow |
| Tolerance | drought, heat, frost, altitude, on the same scale as the conditions they cope with |

The body plan picks a generator, and the remaining traits are its parameters.

The traits come from genes (`sim/genome.ts`). The genome is diploid: each trait is set by one to three genes (growth rate by three; height, nectar, spread and seed count by two; the rest by one), and each gene has two copies, one from each parent. Each copy is an allele with a value and a dominance: dominant, recessive or blending. The more dominant copy masks the other, and copies that are equally dominant blend half way (hues the short way round the colour wheel). A body plan never blends: between equals, the earlier plan wins. A trait is the mean of its genes. A genome keeps its genes and the traits worked out from them, and everything that draws or simulates a plant reads the traits.

Each tolerance is one major gene. The hardy allele is dominant for drought and altitude, blending for heat and recessive for frost, and the plain allele every other plant has is the opposite, so hardiness shows in the first generation for some and only in the second for others.

Catalogue species are pure-breeding lines. Where several genes set a trait they differ a little from each other in a repeatable way, so crossing two lines can bring the best genes of each together.

### Inheritance

- **Crossing** (by moths in the field, or in the lab): each parent passes on one copy of each gene, picked at random. The first cross of two pure lines is uniform; crossing those seedlings shuffles everything, so some can beat both grandparents and recessive traits come back in a quarter of them. Body plans segregate like any other trait.
- **Self-pollination**: a field plant that no moth has visited pollinates itself, so a pure line breeds true and a hybrid's seeds segregate.
- **Mutation**: each copy passed on has a 0.4% chance of becoming a slightly different allele (never for the body plan). Repeat pods bring their species with more mutation, as seed from a different stock.
- **Distance** is a weighted RMS of trait differences, with body plan weighted heavily, hues measured round the colour wheel and tolerances not counted, so a frost-hardy line of a species is still that species.
- Two plants are **compatible** if they're closer than a threshold. Very different plants won't cross. Bridging species through intermediate hybrids becomes a puzzle. The first pod species crosses with the starter, and each hardy species crosses with a vigorous one.
- **Species** are found by clustering traits with a simple leader algorithm. Each cluster gets a generated descriptive name (such as "Cobalt tree" or "Glow amber spike") and an icon colour. Diversity is measured over these clusters.

### Life cycle

Seed → sprout → juvenile → mature → flowering → seeding, then back to flowering. Growth speed depends on the growth-rate trait, the grow beam and crowding. When seeding, a plant occasionally drops seeds within its spread radius onto open ground. A crowding cap stops monocultures from filling every gap and leaves space for the player to intervene.

How a plant does depends on its place. Its **shortfall** is the most any condition there exceeds its tolerance for it, worked out once when it's planted.

- Up to 0.1 short, it copes. If it copes with a harsh condition, it has the place to itself: it lives faster and spreads further, by up to 60% when it has mastered a condition at full strength.
- Between 0.1 and 0.3 short, it **struggles**: it grows slowly, never flowers, doesn't bring the ground to life and looks pale.
- More than 0.3 short, it **withers**: it greys and shrinks, and dies in 30 seconds divided by its shortfall (a minute and a half at 0.35). A dead plant leaves the garden; the life it brought to the ground stays.

Seeds that fall into a harsh place sprout and wither, so the garden's edge shows where its plants stop coping.

### Rendering

Thousands of plants that each look unique would be expensive. The trade-off:

- Shape traits are rounded to a few levels each. Plants with the same rounded shape share one generated mesh, instanced.
- The planet is split into 40 patches, and each shape gets a batch per patch it grows in, with bounds round its plants. The renderer skips batches outside the view (and outside the shadow camera's view in the shadow pass), and each frame a batch is hidden if it's wholly behind the planet or beyond the fog. In a late game this halves the triangles drawn, at the cost of more draw calls: about 600 in the walk view and 950 in the planet view, against 410 with one batch per shape. Finer patches cull a little more but cost more draw calls in the planet view.
- Colour, glow and growth are set per instance, so colours stay continuous even though shapes are shared.
- Plants grow part by part. The generators emit parts in growth order, and each vertex records where its part joins its parent and the slice of growth over which it swells out. The vertex shader grows the parts from the plant's growth, and a part is carried along as its parent grows. So a plant starts as a seed, a first leaf pops out on a short shoot and rides up as the stem lengthens, and more leaves and branches follow. Growth nests three parts deep; an ancestor that has finished growing before a part starts doesn't count towards that limit. Flowers open the same way on their own clock when the plant flowers.
- Meshes are generated lazily and cached.
- At most 16,000 plants. A rewilded planet has about 3,000.
- A plant that dies is hidden in its batch and its slot reused by the next plant added to that batch.

## Seed library

- Seeds keep their own genome, grouped by species. Breeding only means something if the seed you plant is the cross you made.
- The hotbar shows species, each as a picture of its plant. The lab's bench has every seed you hold.
- Pictures of plants (`ui/portrait.ts`) are drawn on a 2D canvas from the plant's own mesh, so they need no render pass and always match what grows. Panels are cut like the low-poly models, with corners sliced off and faces catching different light (`.facet` in `ui/styles.css`).
- Library entries are what you carry to the next planet (later).

## The wreck and its pods

- The ship broke up in an orbit 1.4 planet radii out, tilted so that from the planet view at the start it's a flattened ring round the planet, with the ship coming apart off to one side. The debris starts as a tight cluster and spreads round the orbit because each piece goes a little faster or slower than the rest: about half way round after an hour, like a ring still forming. It orbits every four minutes. It's a pure function of time since the breakup, so it isn't saved.
- **Cargo pods** fall out of it every 2½–4 minutes, burning in like meteors along the direction the debris travels, and land somewhere random. The first comes 25 seconds in and lands near the robot. While the robot is in the crater they land on its floor.
- A pod carries either **seeds** of a new species (hand-picked genomes, released roughly in order of complexity) or **energy** for the grow beam. In the crater only the first new species is released; later seed pods bring more of a species already found, with some variation.
- A slow passive trickle of energy means you're never completely stuck waiting for a pod. Once the bar runs dry, the boosters and beam stay off until it has recharged to 10%.

## Animals

Where animals come from is left as a mystery for later. For now they rise out of the ground near the conditions that attract them, which hints at something.

1. **Pollinators**: small glowing moth-like insects in loose flocks. They arrive when there are enough flowering plants with high nectar in an area. They fly between flowering plants, carry pollen and make hybrids without you, which is when the ecosystem starts running itself.
2. **Seed carriers**: small hopping creatures. They arrive once there's enough plant cover and diversity. They pick up seeds from seeding plants and drop them some distance away, crossing gaps that plants can't cross by themselves.

Animals are simple steering agents in the simulation. The player can watch them but not interact.

Arrival is checked every few seconds against a sample of plants, so the cost doesn't grow with the garden:

- A flock of moths rises where flowering plants within 8 m add up to enough nectar, away from other flocks. Each moth forages within 14 m of where its flock rose, favouring high-nectar flowers. A flower that's already been pollinated keeps its cross.
- A hopper comes up beside a mature plant with at least 20 plants of 3 or more species within 10 m. It takes seeds from seeding plants near its home and buries each one 15–35 m away, retrying nearby if the spot is blocked.

## Wildness

**Local wildness** is what the player sees and hears: how alive the ground is within about 12 m, from the mean of the life field, reaching 1 at a mean of 0.55. It drives:

- the **colour grade**, per pixel. A 128×64 equirectangular map of local wildness is kept on the GPU (redrawn at most once a second, by blurring the life field), and the post pass looks up each pixel's ground from the depth buffer. So a lush garden is vivid while the dust round it stays muted, and from the planet view the living patches stand out. The sky takes the wildness round the robot.
- **bioluminescence**: each fragment looks up the same map, so only living places glow at night.
- the **music** and the extra bloom, from the wildness round the robot.

The planet's **wildness score** isn't shown any more. It decides when the planet is rewilded and the game ends:

- **Coverage**: the share of the planet's surface that the life field marks as alive.
- **Diversity**: a Shannon index over species.
- **Fauna**: which animal types are present, and how many.

Coverage counts against a target of 25% of the surface, and diversity is the effective number of species (the exponential of the Shannon index) against a target of 8. Fauna counts moths against a target of 30 and hoppers against 8, each kind making up half of the fauna share. The three parts are averaged.

Without the readout, only coverage shows (as colour). Diversity and animals still count towards the ending without the player being able to see them. If that's confusing, either fold them into local wildness or make the ending about coverage once biomes give diversity a job.

Balancing (`tools/balance.ts`) plays with a bot that does one job every 6 seconds and never uses the grow beam. In the crater it plants up the landslide as far as the treads can climb, needing a path about 2 m wide. Out of the crater it leans towards whichever bar lags, and to cross plants it collects pollen from a flower and drives it back to the lab. It collects whatever has ripened on the lab's beds each time it's there. It never plants a seed where it would struggle, and prefers spots where it would thrive, but it doesn't breed for places. With growing conditions and Mendelian genetics, across three seeds it climbs out in 10 minutes (12–17 before the basin shrank to three quarters of its size) and rewilds in 210–244 minutes, almost all of it on mild ground: hardy plants barely spread into the harsh places by themselves. Before conditions it rewilded in 153–178 minutes across eight seeds. (When it crossed flowers in the field, six seeds rewilded in 152–170 minutes and the other two stalled at 98% for hours because one species dominated.) Since the planet's radius doubled to 100 m, rewilding takes about three times as long as it did (44–51 minutes). Climbing out took 5–10 minutes before moss waited for plants to mature. A real player, learning and steering, will take longer in the crater; the grow beam makes it much faster.

Combined into a value from 0 to 1. At 1, the planet is rewilded and the first version ends with a celebratory planet view. In later versions this is where you move to the next planet.

## Sound

Everything is synthesised with Web Audio, with no samples, in keeping with the procedural look. Audio starts on the first click or key press (the browser requires one), pauses while the page is hidden, and M mutes it. The pause menu sets the music and effects volumes, which are stored for the player rather than in each save.

- **Music**: sparse generative ambient in D major. Soft pads drift between five chords every 14–22 seconds, a bell melody wanders between nearby chord notes, and a deep bass note sometimes sits under a chord. In barren places there's a note every few seconds and the pads come and go. As the wildness round the robot rises, the pads fill in and brighten, notes come more often, short phrases appear and octave sparkles join in. The pads and bells share a long reverb and the bells trail into a slow echo.
- **Effects** are quiet and sit under the music. They're as loud as they are near the robot and panned to where they are on screen. The robot whirs and its treads patter as it drives, grinding louder and higher when they slip, and the boosters roar. The grow beam hums on the current chord's root and fifth. Moths flutter, louder the more are nearby. Hoppers chirp as they take off and pat as they land. A falling pod whistles down in pitch, then thuds and roars as it lands, duller on the far side of the planet. Planting, harvesting, collecting pollen, scanning, crossing and opening a pod have small sounds, and the chimes use notes from the current chord so they stay in tune with the music. In the intro the ship's speakers play a looping vibraphone shuffle of lift music, filtered like a cheap radio (nothing below about 900 Hz or above 3 kHz, and a little overdriven), until the power goes and it sags and dies, and then the alarm whoops through the same speakers. The intro's crash has a thud, a clang and a clank for each bounce, and the HUD beeps as it boots, ticks off repairs, reboots and scans.
- Plants are silent.

## Save

localStorage, versioned, one save per seed. Saves genomes as their genes (two base64 characters per allele), plants (position, genome, age, stage, health), the life field, library, the genome bank, what's growing on the lab's beds, the pollen in the canister, energy, time of day, pods, the chapter, the robot and where the animals are. What the animals were doing starts afresh on load. Autosaves every 30 seconds and when the page is hidden. Time only passes while playing. A full planet saves to about 1 MB.

## Milestones

All eight milestones of the first version are done: world, plants, gardening, comets, breeding, coming alive, animals, and save, balancing and the win state.

## Feedback to address

- **Seeds should appear and ripen one by one**, not all at once, and you should see them fall, blown or tumbled by the wind. Plant parts already carry their own growth timing in the mesh, and flowers open on a separate per-instance clock, so seed heads could ripen the same way.
- **The lab is a long drive from most of the planet.** Every cross means a trip back to the crater's rim, up to half way round the planet. The four-pollen canister and three beds make trips worthwhile, but if it drags, pods could later bring a portable bed.
- **The robot drives through plants.** It feels wrong, but solid plants can trap the robot in dense planting, since hand planting packs plants closer than the robot is wide. Options: collide only with the stems of plants taller than the robot, or have plants bend and spring back as it pushes through.

## Ideas for later

- **More of breeding for places**: trade-offs, linkage, lab selfing, bigger lab heads, shade and soil, alien places, and places as goals; see `docs/breeding.md`. The balance bot needs a breeder to say how long each place takes.
- **More plants.** Distant patches could use simpler shapes, which would cut the planet view's triangles. explore-and-survive goes further, culling on the GPU and drawing distant trees as impostors, which handles about 160,000 trees.
- **Tools and upgrades**: bigger seed pouch, wider grow beam, faster treads, a soil conditioner, a pollen sprayer. Possibly found in pods.
- **Where the animals come from**: a mystery to uncover across planets.
- **Larger animals**: grazers that trim plants and keep monocultures down, burrowers that improve soil, and eventually something big to watch from afar.
- **Seasons or drought** if the game needs more pressure.
- **Photo mode.**
- **Water**: pools and streams that plants need on drier planets.
