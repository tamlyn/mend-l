import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { Climate } from './climate';
import { Garden } from './garden';
import { LifeField } from './life';
import { Planet, randomDir } from './planet';
import { Taxonomy } from './species';
import { TARGET_COVERAGE, wildness } from './wildness';

const planet = new Planet(1);
const spot = planet.flatSpot(planet.basin.center, new Rng(1));

describe('LifeField', () => {
  it('brings the ground to life around plants, gradually', () => {
    const garden = new Garden(planet, new Climate(planet), new Rng(1), new Taxonomy());
    garden.plant({ species: 0, genome: CATALOGUE[0]!.genome }, spot)!.growth = 1;
    const field = new LifeField(planet);
    const under = field.nearest(spot);
    field.update(1, garden.plants);
    expect(field.life[under]).toBeGreaterThan(0);
    expect(field.life[under]).toBeLessThan(0.5);
    for (let t = 0; t < 60; t++) field.update(1, garden.plants);
    expect(field.life[under]).toBeGreaterThan(0.6);
    expect(field.coverage).toBeGreaterThan(0);
    expect(field.life[field.nearest(spot.clone().negate())]).toBe(0);
  });

  it('keeps coverage in step with life, and never raises ground past its fertility', () => {
    const garden = new Garden(planet, new Climate(planet), new Rng(2), new Taxonomy());
    const rng = new Rng(3);
    for (let i = 0; i < 300; i++) {
      const p = garden.plant({ species: 0, genome: CATALOGUE[0]!.genome }, randomDir(rng));
      if (p) p.growth = 1;
    }
    const field = new LifeField(planet);
    for (let t = 0; t < 40; t++) field.update(1, garden.plants);
    const alive = field.life.filter((l) => l > 0.5).length;
    expect(field.coverage).toBeCloseTo(alive / field.life.length, 6);
    field.life.forEach((l, i) => expect(l).toBeLessThanOrEqual(field.fertility[i]! + 1e-6));
    expect(field.fertility.some((f) => f < 0.5)).toBe(true);
  });

  it('settles once a mature plant has brought its ground to life', () => {
    const garden = new Garden(planet, new Climate(planet), new Rng(1), new Taxonomy());
    garden.plant({ species: 0, genome: CATALOGUE[0]!.genome }, spot)!.growth = 1;
    const field = new LifeField(planet);
    for (let t = 0; t < 40; t++) field.update(1, garden.plants);
    const version = field.version;
    field.update(1, garden.plants);
    expect(field.version).toBe(version);
  });

  it('reports which samples changed', () => {
    const garden = new Garden(planet, new Climate(planet), new Rng(1), new Taxonomy());
    garden.plant({ species: 0, genome: CATALOGUE[0]!.genome }, spot)!.growth = 1;
    const field = new LifeField(planet);
    field.update(1, garden.plants);
    expect(field.changed).toContain(field.nearest(spot));
    expect(field.changed.every((i) => field.life[i]! > 0)).toBe(true);
  });
});

describe('wildness', () => {
  it('rewards an even mix of species over a monoculture', () => {
    const plants = (species: number[]) => species.map((s) => ({ species: s }));
    const none = { moths: 0, hoppers: 0 };
    const mono = wildness(plants([0, 0, 0, 0, 0, 0]), 0.2, none);
    const mixed = wildness(plants([0, 1, 2, 3, 4, 5]), 0.2, none);
    expect(mono.diversity).toBe(0);
    expect(mixed.diversity).toBeGreaterThan(0.4);
    expect(mixed.score).toBeGreaterThan(mono.score);
    expect(mono.coverage).toBeCloseTo(0.2 / TARGET_COVERAGE);
  });

  it('counts both kinds of animal, each up to its target', () => {
    const plants = [{ species: 0 }];
    expect(wildness(plants, 0, { moths: 0, hoppers: 0 }).fauna).toBe(0);
    expect(wildness(plants, 0, { moths: 1000, hoppers: 0 }).fauna).toBe(0.5);
    expect(wildness(plants, 0, { moths: 1000, hoppers: 1000 }).fauna).toBe(1);
  });
});
