import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { Garden, timings } from './garden';
import { Planet } from './planet';
import { Taxonomy } from './species';

const planet = new Planet(1);
const starter = CATALOGUE[0]!.genome;
const violet = CATALOGUE[1]!.genome;
const spot = planet.flatSpot(planet.rocks[0]!.dir.clone().negate(), new Rng(1));

function fresh(): { g: Garden; taxonomy: Taxonomy } {
  const taxonomy = new Taxonomy();
  taxonomy.register('Tuftling', starter);
  return { g: new Garden(planet, new Rng(2), taxonomy), taxonomy };
}

function run(g: Garden, seconds: number, step = 0.5): void {
  for (let t = 0; t < seconds; t += step) g.update(step);
}

describe('Garden', () => {
  it('grows a seedling to maturity and into flower', () => {
    const { g } = fresh();
    const p = g.plant({ species: 0, genome: starter }, spot)!;
    const t = timings(starter);
    run(g, t.mature + 1);
    expect(p.growth).toBe(1);
    run(g, t.rest + 1);
    expect(p.phase).toBe('flowering');
  });

  it('refuses a seed right on top of another plant', () => {
    const { g } = fresh();
    g.plant({ species: 0, genome: starter }, spot);
    expect(g.blocked(spot, starter)).toBe('Too crowded');
  });

  it('spreads by itself when left alone', () => {
    const { g } = fresh();
    g.plant({ species: 0, genome: starter }, spot);
    run(g, 1200);
    expect(g.plants.length).toBeGreaterThan(3);
  });

  it('hands over all ready seeds when harvested', () => {
    const { g } = fresh();
    const p = g.plant({ species: 0, genome: starter }, spot)!;
    const t = timings(starter);
    run(g, t.mature + t.rest + t.flower + 0.6, 0.25);
    expect(p.phase).toBe('seeding');
    const ready = p.seeds;
    const seeds = g.harvest(p);
    expect(seeds.length).toBe(ready);
    expect(p.phase).toBe('resting');
    expect(g.harvest(p)).toEqual([]);
  });

  it('stays one species after many self-sown generations', () => {
    const { g, taxonomy } = fresh();
    g.plant({ species: 0, genome: starter }, spot);
    run(g, 3600);
    expect(g.plants.length).toBeGreaterThan(20);
    expect(taxonomy.species).toHaveLength(1);
  });

  it('only takes pollen from a compatible plant while flowering', () => {
    const { g } = fresh();
    const p = g.plant({ species: 0, genome: starter }, spot)!;
    expect(g.pollinate(p, violet)).toBe(false);
    run(g, timings(starter).mature + timings(starter).rest + 1);
    expect(p.phase).toBe('flowering');
    expect(g.unpollinatable(p, CATALOGUE[2]!.genome)).toBe('Too different to cross');
    expect(g.pollinate(p, violet)).toBe(true);
  });

  it('makes a new species from a cross', () => {
    const { g, taxonomy } = fresh();
    const p = g.plant({ species: 0, genome: starter }, spot)!;
    const t = timings(starter);
    run(g, t.mature + t.rest + 1, 0.25);
    g.pollinate(p, violet);
    run(g, t.flower, 0.25);
    const seeds = g.harvest(p);
    expect(seeds.length).toBeGreaterThan(0);
    const hybrids = new Set(seeds.map((s) => s.species));
    // siblings come out alike
    expect(hybrids.size).toBe(1);
    expect(hybrids.has(0)).toBe(false);
    expect(taxonomy.species).toHaveLength(2);
    // the next cycle is back to self-pollination
    expect(p.pollen).toBeNull();
  });
});
