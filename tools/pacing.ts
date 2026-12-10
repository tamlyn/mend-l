/**
 * Runs the garden headless from a single starter plant and reports how far
 * it spreads over time, for tuning the pace of the game.
 *
 *   npx tsx tools/pacing.ts [minutes]
 */
import { Rng } from '../src/core/Seed';
import { CATALOGUE } from '../src/sim/catalogue';
import { Garden } from '../src/sim/garden';
import { Planet } from '../src/sim/planet';
import { Taxonomy } from '../src/sim/species';

const minutes = Number(process.argv[2] ?? 40);
const planet = new Planet(1);
const taxonomy = new Taxonomy();
const garden = new Garden(planet, new Rng(3), taxonomy);
const spot = planet.flatSpot(planet.rocks[0]!.dir.clone().negate(), new Rng(1));
const starter = CATALOGUE[0]!;
garden.plant({ species: taxonomy.register(starter.name, starter.genome).id, genome: starter.genome }, spot);

const started = performance.now();
for (let m = 1; m <= minutes; m++) {
  for (let t = 0; t < 60; t += 0.5) garden.update(0.5);
  const far = Math.max(...garden.plants.map((p) => p.position.distanceTo(garden.plants[0]!.position)));
  console.log(
    `${String(m).padStart(3)} min  ${String(garden.plants.length).padStart(5)} plants  furthest ${far.toFixed(0)} m  ${taxonomy.species.length} species`,
  );
}
console.log(`(${((performance.now() - started) / 1000).toFixed(1)} s)`);
