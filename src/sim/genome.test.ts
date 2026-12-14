import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import {
  ADDITIVE,
  BODY_PLANS,
  DOMINANT,
  GENES_OF,
  LOCI,
  RECESSIVE,
  TRAITS,
  allele,
  bodyPlan,
  cross,
  decodeGenome,
  distance,
  encodeGenome,
  fromGenes,
  genome,
  mutate,
  odds,
  pureLine,
  randomGenome,
  traitsOf,
  type Gene,
  type Genome,
} from './genome';

const named = (name: string): Genome => CATALOGUE.find((c) => c.name === name)!.genome;

/** a genome like `base` with the genes of `trait` replaced */
function withGenes(base: Genome, trait: (typeof TRAITS)[number], genes: Gene[]): Genome {
  const all = [...base.genes];
  GENES_OF[trait].forEach((i, k) => (all[i] = genes[k]!));
  return fromGenes(all);
}

describe('genome', () => {
  it('keeps every trait in range through many mutations', () => {
    const rng = new Rng(1);
    let g = randomGenome(rng);
    for (let i = 0; i < 1000; i++) g = mutate(g, rng, 0.2);
    for (const t of TRAITS) {
      expect(g.traits[t]).toBeGreaterThanOrEqual(0);
      expect(g.traits[t]).toBeLessThanOrEqual(1);
    }
  });

  it('wraps hues round the colour wheel rather than piling up at the ends', () => {
    const rng = new Rng(2);
    const wrapped = Array.from({ length: 200 }, () => mutate(genome({ foliageHue: 0.99 }), rng, 0.5, 0.05).traits.foliageHue);
    expect(wrapped.some((h) => h < 0.1)).toBe(true);
  });

  it('maps the form trait evenly onto body plans', () => {
    BODY_PLANS.forEach((plan, i) => {
      expect(bodyPlan(traitsOf({ form: (i + 0.5) / BODY_PLANS.length }))).toBe(plan);
    });
    expect(bodyPlan(traitsOf({ form: 1 }))).toBe('bulb');
  });

  it('measures hue distance the short way round the colour wheel', () => {
    expect(distance(traitsOf({ foliageHue: 0.95 }), traitsOf({ foliageHue: 0.05 }))).toBeCloseTo(
      distance(traitsOf({ foliageHue: 0.45 }), traitsOf({ foliageHue: 0.55 })),
    );
  });

  it("doesn't count what a plant copes with towards how different it looks", () => {
    expect(distance(traitsOf({ frost: 1, drought: 1 }), traitsOf({}))).toBe(0);
  });

  it('survives saving unchanged', () => {
    const g = cross(named('Coral fan'), named('Ember fan'), new Rng(4));
    const back = decodeGenome(encodeGenome(g));
    expect(back.genes).toEqual(g.genes);
    expect(back.traits).toEqual(g.traits);
  });

  it('breeds true from a pure line', () => {
    const rng = new Rng(5);
    const tuft = named('Tuftling');
    for (let i = 0; i < 20; i++) expect(cross(tuft, tuft, rng, 0).traits).toEqual(tuft.traits);
  });

  it('makes a uniform first generation from two pure lines', () => {
    const rng = new Rng(6);
    const a = named('Tuftling');
    const b = named('Rime moss');
    const first = cross(a, b, rng, 0);
    for (let i = 0; i < 20; i++) expect(cross(a, b, rng, 0).traits).toEqual(first.traits);
  });

  it('hides a recessive in the first generation and shows it in a quarter of the second', () => {
    const rng = new Rng(7);
    const f1 = cross(named('Tuftling'), named('Rime moss'), rng, 0);
    expect(f1.traits.frost).toBe(0);
    let hardy = 0;
    const n = 4000;
    for (let i = 0; i < n; i++) if (cross(f1, f1, rng, 0).traits.frost > 0.5) hardy++;
    expect(hardy / n).toBeCloseTo(0.25, 1);
    expect(odds(f1, f1, 'frost')).toEqual([
      { value: 0, chance: 0.75 },
      { value: expect.closeTo(0.95, 2), chance: 0.25 },
    ]);
  });

  it('shows a dominant gene in the first generation', () => {
    const f1 = cross(named('Pip gourd'), named('Sand gourd'), new Rng(8), 0);
    expect(f1.traits.drought).toBeGreaterThan(0.5);
  });

  it('blends copies that are equally dominant', () => {
    const f1 = cross(named('Coral fan'), named('Ember fan'), new Rng(9), 0);
    expect(f1.traits.heat).toBeCloseTo(0.95 / 2, 2);
  });

  it('lets the second generation beat both parents where several genes set a trait', () => {
    const base = genome({});
    const a = withGenes(base, 'growthRate', [0.9, 0.3, 0.3].map((v) => [allele(v, ADDITIVE), allele(v, ADDITIVE)] as const));
    const b = withGenes(base, 'growthRate', [0.3, 0.9, 0.9].map((v) => [allele(v, ADDITIVE), allele(v, ADDITIVE)] as const));
    const f1 = cross(a, b, new Rng(10), 0);
    const outcomes = odds(f1, f1, 'growthRate');
    const best = outcomes.at(-1)!;
    expect(best.value).toBeGreaterThan(Math.max(a.traits.growthRate, b.traits.growthRate));
    expect(best.chance).toBeCloseTo(1 / 64);
    expect(outcomes.reduce((sum, o) => sum + o.chance, 0)).toBeCloseTo(1);
  });

  it("keeps a body plan whole rather than blending two", () => {
    const blob = genome({ form: 0.125 });
    const fan = genome({ form: 0.625 });
    const f1 = cross(fan, blob, new Rng(11), 0);
    expect(bodyPlan(f1.traits)).toBe('blob');
  });

  it('can carry a recessive gene hidden', () => {
    const plain = pureLine({ glow: 0.2 }, 1);
    const carrier = pureLine({ glow: 0.2 }, 1, { carries: { glow: 1 } });
    expect(carrier.traits.glow).toBe(plain.traits.glow);
    const gene = carrier.genes[GENES_OF.glow[0]!]!;
    expect(gene.map((a) => a.dominance)).toEqual([DOMINANT, RECESSIVE]);
    expect(odds(carrier, carrier, 'glow').at(-1)).toEqual({ value: 1, chance: 0.25 });
  });

  it('keeps a gene for every trait', () => {
    for (const t of TRAITS) expect(GENES_OF[t].length).toBeGreaterThan(0);
    expect(LOCI.length).toBe(TRAITS.reduce((n, t) => n + GENES_OF[t].length, 0));
  });
});
