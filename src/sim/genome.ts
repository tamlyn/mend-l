import type { Rng } from '../core/Seed';

/**
 * Every trait is a number from 0 to 1. What a trait means is up to whoever
 * reads it: the mesh generator for shape and colour, the simulation for
 * growth and spread.
 */
export const TRAITS = [
  /** picks the body plan; see BODY_PLANS */
  'form',
  'height',
  'girth',
  /** how many branches, tiers, fronds or segments */
  'branching',
  'canopy',
  'foliageHue',
  'accentHue',
  'flowerHue',
  'flowerSize',
  'nectar',
  'growthRate',
  'spread',
  'seedCount',
  'glow',
] as const;

export type Trait = (typeof TRAITS)[number];
export type Genome = Readonly<Record<Trait, number>>;

export const BODY_PLANS = ['blob', 'spire', 'fan', 'bulb'] as const;
export type BodyPlan = (typeof BODY_PLANS)[number];

export function bodyPlan(g: Genome): BodyPlan {
  return BODY_PLANS[Math.min(BODY_PLANS.length - 1, Math.floor(g.form * BODY_PLANS.length))] as BodyPlan;
}

/** mature height in metres for a height trait */
export function heightFromTrait(height: number): number {
  return 0.6 + height * 4.4;
}

export function randomGenome(rng: Rng): Genome {
  const g = {} as Record<Trait, number>;
  for (const t of TRAITS) g[t] = rng.float();
  return g;
}

/** a genome built from partial traits, with the rest at the midpoint */
export function genome(traits: Partial<Record<Trait, number>>): Genome {
  const g = {} as Record<Trait, number>;
  for (const t of TRAITS) g[t] = traits[t] ?? 0.5;
  return g;
}

/**
 * Nudge every trait by a little gaussian noise. The form trait mutates
 * more gently, because crossing a body-plan boundary changes everything.
 * Hues wrap round the colour wheel; other traits clamp.
 */
export function mutate(g: Genome, rng: Rng, amount = 0.03): Genome {
  const out = {} as Record<Trait, number>;
  for (const t of TRAITS) {
    const v = g[t] + rng.gauss() * amount * (t === 'form' ? 0.3 : 1);
    out[t] = isHue(t) ? v - Math.floor(v) : Math.min(1, Math.max(0, v));
  }
  return out;
}

/** body plan dominates how different two plants look */
const DISTANCE_WEIGHTS: Partial<Record<Trait, number>> = { form: 6 };
const TOTAL_WEIGHT = TRAITS.reduce((sum, t) => sum + (DISTANCE_WEIGHTS[t] ?? 1), 0);

/** How different two genomes are: a weighted RMS of trait differences, from 0 to about 1. */
export function distance(a: Genome, b: Genome): number {
  let sum = 0;
  for (const t of TRAITS) {
    let d = Math.abs(a[t] - b[t]);
    // half way round the colour wheel is as different as hues get
    if (isHue(t)) d = Math.min(d, 1 - d) * 2;
    sum += (DISTANCE_WEIGHTS[t] ?? 1) * d * d;
  }
  return Math.sqrt(sum / TOTAL_WEIGHT);
}

/** plants further apart than this won't cross */
export const COMPATIBLE = 0.3;

export function compatible(a: Genome, b: Genome): boolean {
  return distance(a, b) < COMPATIBLE;
}

/** `t` of the way from a to b, trait by trait, taking the short way round for hues */
export function blend(a: Genome, b: Genome, t: number | (() => number)): Genome {
  const out = {} as Record<Trait, number>;
  for (const trait of TRAITS) {
    const k = typeof t === 'number' ? t : t();
    let d = b[trait] - a[trait];
    if (isHue(trait)) d -= Math.round(d);
    const v = a[trait] + d * k;
    out[trait] = isHue(trait) ? v - Math.floor(v) : v;
  }
  return out;
}

/** where a hybrid's traits can land, as a fraction of the way from seed parent to pollen parent */
export const CROSS_RANGE = [0.2, 0.8] as const;

/**
 * A hybrid of seed parent `a` and pollen parent `b`. Traits land somewhere
 * between the parents, which keeps siblings alike, so a cross makes one
 * recognisable new species rather than a scatter of them. The body plan
 * comes from the seed parent: blending it would land between two plans
 * and split siblings across them.
 */
export function crossover(a: Genome, b: Genome, rng: Rng): Genome {
  return { ...blend(a, b, () => rng.range(...CROSS_RANGE)), form: a.form };
}

/** a compact form for saving: traits in TRAITS order, rounded */
export function encodeGenome(g: Genome): number[] {
  return TRAITS.map((t) => Math.round(g[t] * 1e4) / 1e4);
}

export function decodeGenome(values: readonly number[]): Genome {
  const g = {} as Record<Trait, number>;
  TRAITS.forEach((t, i) => (g[t] = values[i] ?? 0.5));
  return g;
}

function isHue(t: Trait): boolean {
  return t === 'foliageHue' || t === 'accentHue' || t === 'flowerHue';
}
