import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { Garden } from './garden';
import { LifeField } from './life';
import { Planet } from './planet';
import { Taxonomy } from './species';
import { wildness } from './wildness';

const planet = new Planet(1);
const spot = planet.flatSpot(planet.rocks[0]!.dir.clone().negate(), new Rng(1));

describe('LifeField', () => {
  it('brings the ground to life around plants, gradually', () => {
    const garden = new Garden(planet, new Rng(1), new Taxonomy());
    garden.plant({ species: 0, genome: CATALOGUE[0]!.genome }, spot)!.growth = 1;
    const field = new LifeField(planet.radius);
    const under = field.nearest(spot);
    field.update(1, garden.plants);
    expect(field.life[under]).toBeGreaterThan(0);
    expect(field.life[under]).toBeLessThan(0.5);
    for (let t = 0; t < 60; t++) field.update(1, garden.plants);
    expect(field.life[under]).toBeGreaterThan(0.6);
    expect(field.coverage).toBeGreaterThan(0);
    expect(field.life[field.nearest(spot.clone().negate())]).toBe(0);
  });
});

describe('wildness', () => {
  it('rewards an even mix of species over a monoculture', () => {
    const plants = (species: number[]) => species.map((s) => ({ species: s }));
    const mono = wildness(plants([0, 0, 0, 0, 0, 0]), 0.2);
    const mixed = wildness(plants([0, 1, 2, 3, 4, 5]), 0.2);
    expect(mono.diversity).toBe(0);
    expect(mixed.diversity).toBeGreaterThan(0.4);
    expect(mixed.score).toBeGreaterThan(mono.score);
    expect(mono.coverage).toBeCloseTo(0.5);
  });
});
