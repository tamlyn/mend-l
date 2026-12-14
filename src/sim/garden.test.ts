import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { Climate } from './climate';
import { Garden, struggles, timings, withers } from './garden';
import { Planet, fibonacciSphere } from './planet';
import { Taxonomy } from './species';

const planet = new Planet(1);
const starter = CATALOGUE[0]!.genome;
const violet = CATALOGUE[1]!.genome;
const spot = planet.flatSpot(planet.basin.center, new Rng(1));

function fresh(): { g: Garden; taxonomy: Taxonomy } {
  const taxonomy = new Taxonomy();
  taxonomy.register('Tuftling', starter);
  return { g: new Garden(planet, new Climate(planet), new Rng(2), taxonomy), taxonomy };
}

const climate = new Climate(planet);
/** somewhere open with a lot of frost and nothing else much */
const frosty = fibonacciSphere(4000).find((d) => {
  const c = climate.at(d);
  return c.frost > 0.8 && c.dry < 0.1 && c.hot < 0.1 && c.thin < 0.1 && planet.rockiness(d) < 0.2 && planet.grade(d) < 0.5;
})!;
const moss = CATALOGUE.find((c) => c.name === 'Rime moss')!.genome;

function run(g: Garden, seconds: number, step = 0.5): void {
  for (let t = 0; t < seconds; t += step) g.update(step);
}

describe('Garden', () => {
  it('grows a seedling to maturity and into flower', () => {
    const { g } = fresh();
    const p = g.plant({ species: 0, genome: starter }, spot)!;
    const t = timings(starter.traits);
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
    const t = timings(starter.traits);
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
    run(g, timings(starter.traits).mature + timings(starter.traits).rest + 1);
    expect(p.phase).toBe('flowering');
    expect(g.unpollinatable(p, CATALOGUE.find((c) => c.name === 'Sand gourd')!.genome)).toBe('Too different to cross');
    expect(g.pollinate(p, violet)).toBe(true);
  });

  it('makes a new species from a cross', () => {
    const { g, taxonomy } = fresh();
    const p = g.plant({ species: 0, genome: starter }, spot)!;
    const t = timings(starter.traits);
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

  it("withers and dies where it can't cope, and drops out of the garden", () => {
    const { g } = fresh();
    const p = g.plant({ species: 0, genome: starter }, frosty)!;
    expect(withers(p.stress)).toBe(true);
    expect(p.harshest).toBe('frost');
    run(g, 120);
    expect(p.phase).toBe('dead');
    expect(g.plants).not.toContain(p);
    expect(g.deaths).toBe(1);
    expect([...g.near(p.position, 1)]).toEqual([]);
  });

  it('thrives where it copes with what others cannot', () => {
    const { g, taxonomy } = fresh();
    taxonomy.register('Rime moss', moss);
    const p = g.plant({ species: 1, genome: moss }, frosty)!;
    expect(struggles(p.stress)).toBe(false);
    expect(p.vigour).toBeGreaterThan(1.3);
    run(g, 600);
    expect(p.health).toBe(1);
    expect(p.growth).toBe(1);
  });

  it('never flowers while it struggles', () => {
    const { g } = fresh();
    const p = g.plant({ species: 0, genome: starter }, spot)!;
    Object.assign(p, { stress: 0.2 });
    run(g, 2000);
    expect(p.growth).toBe(1);
    expect(p.phase).toBe('resting');
    expect(p.health).toBe(1);
  });
});
