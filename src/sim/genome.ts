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

function isHue(t: Trait): boolean {
  return t === 'foliageHue' || t === 'accentHue' || t === 'flowerHue';
}
