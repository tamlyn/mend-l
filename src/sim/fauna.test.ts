import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { Climate } from './climate';
import { Fauna } from './fauna';
import { Garden, type Phase, type Plant } from './garden';
import { Planet, tangentOf } from './planet';
import { Taxonomy } from './species';

const planet = new Planet(1);
const spot = planet.flatSpot(planet.basin.center, new Rng(1));

/** a disc of mature plants of the given catalogue species, all in one phase */
function patch(species: number[], count: number, radius: number, phase: Phase): { garden: Garden; plants: Plant[] } {
  const taxonomy = new Taxonomy();
  for (const c of CATALOGUE) taxonomy.register(c.name, c.genome);
  const garden = new Garden(planet, new Climate(planet), new Rng(2), taxonomy);
  const rng = new Rng(4);
  const t1 = tangentOf(spot, new Vector3());
  const t2 = new Vector3().crossVectors(spot, t1);
  for (let i = 0; i < count * 4 && garden.plants.length < count; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = (Math.sqrt(rng.float()) * radius) / planet.radius;
    const dir = spot.clone().addScaledVector(t1, Math.cos(a) * d).addScaledVector(t2, Math.sin(a) * d).normalize();
    const s = species[garden.plants.length % species.length]!;
    const p = garden.plant({ species: s, genome: CATALOGUE[s]!.genome }, dir);
    if (!p) continue;
    p.growth = 1;
    p.phase = phase;
    if (phase === 'seeding') p.seeds = 5;
  }
  return { garden, plants: garden.plants };
}

function run(fauna: Fauna, seconds: number, step = 0.1): void {
  for (let t = 0; t < seconds; t += step) fauna.update(step);
}

describe('Fauna', () => {
  it('brings moths to a patch in flower but not to a lone plant', () => {
    const lone = patch([0], 1, 0, 'flowering');
    const quiet = new Fauna(planet, lone.garden, new Rng(1));
    run(quiet, 30);
    expect(quiet.moths).toHaveLength(0);

    const meadow = patch([0, 1], 16, 6, 'flowering');
    const fauna = new Fauna(planet, meadow.garden, new Rng(1));
    run(fauna, 30);
    expect(fauna.moths.length).toBeGreaterThan(0);
  });

  it('cross-pollinates compatible flowers', () => {
    const { garden, plants } = patch([0, 1], 16, 6, 'flowering');
    const fauna = new Fauna(planet, garden, new Rng(1));
    run(fauna, 90);
    expect(fauna.pollinated).toBeGreaterThan(0);
    const crossed = plants.filter((p) => p.pollen && p.pollen !== p.genome && p.pollen !== CATALOGUE[p.species]!.genome);
    expect(crossed.length).toBeGreaterThan(0);
  });

  it('leaves a pollinated flower alone', () => {
    const { garden, plants } = patch([0, 1], 16, 6, 'flowering');
    const hand = CATALOGUE[1]!.genome;
    for (const p of plants) garden.pollinate(p, hand);
    const fauna = new Fauna(planet, garden, new Rng(1));
    run(fauna, 60);
    expect(plants.every((p) => p.pollen === hand)).toBe(true);
  });

  it('sends hoppers to dense mixed planting, where they carry seeds across gaps', () => {
    const { garden, plants } = patch([0, 1, 2, 3], 40, 9, 'seeding');
    const before = plants.length;
    const fauna = new Fauna(planet, garden, new Rng(1));
    run(fauna, 120);
    expect(fauna.hoppers.length).toBeGreaterThan(0);
    expect(fauna.sown).toBeGreaterThan(0);
    const sown = garden.plants.slice(before);
    const far = Math.max(...sown.map((p) => p.position.distanceTo(planet.surfacePoint(spot))));
    // beyond the patch and further than any plant spreads by itself
    expect(far).toBeGreaterThan(9 + 8);
  });

  it('sends no hoppers to a monoculture', () => {
    const { garden } = patch([0], 40, 9, 'seeding');
    const fauna = new Fauna(planet, garden, new Rng(1));
    run(fauna, 30);
    expect(fauna.hoppers).toHaveLength(0);
  });
});
