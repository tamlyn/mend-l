import { describe, expect, it } from 'vitest';
import { CATALOGUE } from './catalogue';
import { CONDITIONS, Climate, harshest, shortfall, type Condition } from './climate';
import { traitsOf } from './genome';
import { Planet, fibonacciSphere } from './planet';

const planet = new Planet(1);
const climate = new Climate(planet);
const dirs = fibonacciSphere(4000);

describe('Climate', () => {
  it('keeps the basin and the lab mild, so the starter can grow there', () => {
    const starter = CATALOGUE[0]!.genome.traits;
    for (const dir of [planet.basin.center, planet.basin.spawn, planet.basin.lab.dir, ...planet.basin.beds.map((b) => b.dir)]) {
      expect(shortfall(starter, climate.at(dir))).toBe(0);
    }
  });

  it('has somewhere harsh for every condition, but leaves most of the planet mild', () => {
    const harsh = new Set<Condition>();
    let mild = 0;
    for (const dir of dirs) {
      const c = climate.at(dir);
      for (const k of CONDITIONS) {
        expect(c[k]).toBeGreaterThanOrEqual(0);
        expect(c[k]).toBeLessThanOrEqual(1);
        if (c[k] > 0.7) harsh.add(k);
      }
      if (CONDITIONS.every((k) => c[k] < 0.15)) mild++;
    }
    expect([...harsh].sort()).toEqual([...CONDITIONS].sort());
    expect(mild / dirs.length).toBeGreaterThan(0.4);
  });

  it('measures how far a plant falls short by its worst condition', () => {
    const c = { dry: 0.8, hot: 0.35, frost: 0, thin: 0 };
    expect(shortfall(traitsOf({ drought: 0.5 }), c)).toBeCloseTo(0.35);
    expect(harshest(traitsOf({ drought: 0.5 }), c)).toBe('hot');
    expect(shortfall(traitsOf({ drought: 0.9, heat: 0.4 }), c)).toBe(0);
    expect(harshest(traitsOf({ drought: 0.9, heat: 0.4 }), c)).toBeNull();
  });
});
