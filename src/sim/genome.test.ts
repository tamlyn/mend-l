import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { BODY_PLANS, TRAITS, bodyPlan, crossover, distance, genome, mutate, randomGenome } from './genome';

describe('genome', () => {
  it('keeps every trait in range through many mutations', () => {
    const rng = new Rng(1);
    let g = randomGenome(rng);
    for (let i = 0; i < 1000; i++) g = mutate(g, rng, 0.2);
    for (const t of TRAITS) {
      expect(g[t]).toBeGreaterThanOrEqual(0);
      expect(g[t]).toBeLessThanOrEqual(1);
    }
  });

  it('wraps hues round the colour wheel rather than piling up at the ends', () => {
    const rng = new Rng(2);
    const wrapped = Array.from({ length: 200 }, () => mutate(genome({ foliageHue: 0.99 }), rng, 0.05).foliageHue);
    expect(wrapped.some((h) => h < 0.1)).toBe(true);
  });

  it('maps the form trait evenly onto body plans', () => {
    BODY_PLANS.forEach((plan, i) => {
      expect(bodyPlan(genome({ form: (i + 0.5) / BODY_PLANS.length }))).toBe(plan);
    });
    expect(bodyPlan(genome({ form: 1 }))).toBe('bulb');
  });

  it('measures hue distance the short way round the colour wheel', () => {
    expect(distance(genome({ foliageHue: 0.95 }), genome({ foliageHue: 0.05 }))).toBeCloseTo(
      distance(genome({ foliageHue: 0.45 }), genome({ foliageHue: 0.55 })),
    );
  });

  it('crosses into something between the parents, shaped like the seed parent', () => {
    const rng = new Rng(3);
    const a = genome({ form: 0.1, height: 0.2, flowerHue: 0.9 });
    const b = genome({ form: 0.4, height: 0.8, flowerHue: 0.1 });
    const child = crossover(a, b, rng);
    expect(child.form).toBe(0.1);
    expect(child.height).toBeGreaterThan(0.2);
    expect(child.height).toBeLessThan(0.8);
    // between 0.9 and 0.1 through 0, not through 0.5
    expect(child.flowerHue > 0.9 || child.flowerHue < 0.1).toBe(true);
  });
});
