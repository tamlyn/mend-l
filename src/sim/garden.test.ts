import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { Garden, timings } from './garden';
import { Planet } from './planet';

const planet = new Planet(1);
const starter = CATALOGUE[0]!.genome;
const spot = planet.flatSpot(planet.rocks[0]!.dir.clone().negate(), new Rng(1));

function fresh(): Garden {
  return new Garden(planet, new Rng(2));
}

function run(g: Garden, seconds: number, step = 0.5): void {
  for (let t = 0; t < seconds; t += step) g.update(step);
}

describe('Garden', () => {
  it('grows a seedling to maturity and into flower', () => {
    const g = fresh();
    const p = g.plant({ species: 0, genome: starter }, spot)!;
    const t = timings(starter);
    run(g, t.mature + 1);
    expect(p.growth).toBe(1);
    run(g, t.rest + 1);
    expect(p.phase).toBe('flowering');
  });

  it('refuses a seed right on top of another plant', () => {
    const g = fresh();
    g.plant({ species: 0, genome: starter }, spot);
    expect(g.blocked(spot, starter)).toBe('Too crowded');
  });

  it('spreads by itself when left alone', () => {
    const g = fresh();
    g.plant({ species: 0, genome: starter }, spot);
    run(g, 1200);
    expect(g.plants.length).toBeGreaterThan(3);
  });

  it('hands over all ready seeds when harvested', () => {
    const g = fresh();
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
});
