import { hashString, Rng } from '../core/Seed';

/**
 * Every trait is a number from 0 to 1. What a trait means is up to whoever
 * reads it: the mesh generator for shape and colour, the simulation for
 * growth, spread and what a plant copes with.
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
  // how harsh a place each copes with, on the same scale as the place's conditions
  'drought',
  'heat',
  'frost',
  'altitude',
] as const;

export type Trait = (typeof TRAITS)[number];
/** what a plant is: its genes as they show */
export type Traits = Readonly<Record<Trait, number>>;

export const TOLERANCES = ['drought', 'heat', 'frost', 'altitude'] as const satisfies readonly Trait[];
export type Tolerance = (typeof TOLERANCES)[number];

/**
 * How one copy of a gene acts with the other. The more dominant copy masks
 * the other; copies that are equally dominant blend.
 */
export const RECESSIVE = 0;
export const ADDITIVE = 1;
export const DOMINANT = 2;
export type Dominance = typeof RECESSIVE | typeof ADDITIVE | typeof DOMINANT;

/** one copy of a gene */
export interface Allele {
  /** the trait's value when both copies are this one */
  readonly value: number;
  readonly dominance: Dominance;
}

/** the two copies of a gene, one from each parent */
export type Gene = readonly [Allele, Allele];

/** what a plant carries, and what it is */
export interface Genome {
  /** in LOCI order */
  readonly genes: readonly Gene[];
  readonly traits: Traits;
}

/**
 * How many genes set each trait. A trait set by several genes can be bred
 * past both parents, by bringing together the best genes from each.
 */
const GENE_COUNT: Record<Trait, number> = {
  form: 1,
  height: 2,
  girth: 1,
  branching: 1,
  canopy: 1,
  foliageHue: 1,
  accentHue: 1,
  flowerHue: 1,
  flowerSize: 1,
  nectar: 2,
  growthRate: 3,
  spread: 2,
  seedCount: 2,
  glow: 1,
  drought: 1,
  heat: 1,
  frost: 1,
  altitude: 1,
};

/** the trait each gene sets, in the order genomes keep their genes */
export const LOCI: readonly Trait[] = TRAITS.flatMap((t) => Array<Trait>(GENE_COUNT[t]).fill(t));

/** the indices into LOCI of each trait's genes */
export const GENES_OF = Object.fromEntries(TRAITS.map((t) => [t, LOCI.flatMap((l, i) => (l === t ? [i] : []))])) as unknown as Record<
  Trait,
  readonly number[]
>;

/**
 * How dominant a tolerance gene is when it carries the tolerance. The plain
 * copy that every other plant has is the opposite, so a frost-hardy gene is
 * hidden behind a plain one and a drought-hardy gene masks it.
 */
export const HARDY_DOMINANCE: Record<Tolerance, Dominance> = {
  drought: DOMINANT,
  heat: ADDITIVE,
  frost: RECESSIVE,
  altitude: DOMINANT,
};

export const BODY_PLANS = ['blob', 'spire', 'fan', 'bulb'] as const;
export type BodyPlan = (typeof BODY_PLANS)[number];

export function bodyPlan(t: Traits): BodyPlan {
  return BODY_PLANS[Math.min(BODY_PLANS.length - 1, Math.floor(t.form * BODY_PLANS.length))] as BodyPlan;
}

/** mature height in metres for a height trait */
export function heightFromTrait(height: number): number {
  return 0.6 + height * 4.4;
}

/** allele values are stored to this many steps, so a genome survives saving unchanged */
const STEPS = 1023;

export function allele(value: number, dominance: Dominance): Allele {
  return { value: Math.round(Math.min(1, Math.max(0, value)) * STEPS) / STEPS, dominance };
}

export function fromGenes(genes: readonly Gene[]): Genome {
  return { genes, traits: express(genes) };
}

/** how a gene shows: the more dominant copy masks the other, and equals blend */
export function expressGene(trait: Trait, [a, b]: Gene): number {
  if (a.dominance !== b.dominance) return (a.dominance > b.dominance ? a : b).value;
  // a body plan can't be half one thing and half another, so the earlier plan wins
  if (trait === 'form') return Math.min(a.value, b.value);
  return isHue(trait) ? hueMix(a.value, b.value, 0.5) : (a.value + b.value) / 2;
}

/** a trait from its genes, each counting equally */
export function traitFrom(trait: Trait, genes: readonly Gene[]): number {
  const loci = GENES_OF[trait];
  if (isHue(trait) || loci.length === 1) return expressGene(trait, genes[loci[0]!]!);
  let sum = 0;
  for (const i of loci) sum += expressGene(trait, genes[i]!);
  return sum / loci.length;
}

function express(genes: readonly Gene[]): Traits {
  const t = {} as Record<Trait, number>;
  for (const trait of TRAITS) t[trait] = traitFrom(trait, genes);
  return t;
}

/** traits from partial ones, with the rest at the midpoint and tolerances at none */
export function traitsOf(partial: Partial<Record<Trait, number>>): Traits {
  const t = {} as Record<Trait, number>;
  for (const trait of TRAITS) t[trait] = partial[trait] ?? defaultTrait(trait);
  return t;
}

export interface LineOptions {
  /**
   * Recessive genes the line carries hidden, as the value they'd give the
   * trait's first gene. They only show once a seedling inherits two copies.
   */
  carries?: Partial<Record<Trait, number>>;
  /** how far a trait's genes can differ from each other; see `pureLine` */
  spread?: number;
}

/**
 * A pure-breeding line: both copies of every gene alike, so its seeds come
 * true. Where several genes set a trait they differ from each other a
 * little, so lines with the same trait can still be crossed into something
 * better than either. `seed` makes that spread repeatable.
 */
export function pureLine(partial: Partial<Record<Trait, number>>, seed: number, options: LineOptions = {}): Genome {
  const rng = new Rng(seed);
  const spread = options.spread ?? 0.2;
  const genes: Gene[] = [];
  for (const trait of TRAITS) {
    const value = partial[trait] ?? defaultTrait(trait);
    const loci = GENES_OF[trait];
    const reach = Math.min(spread, value, 1 - value);
    const offsets = loci.map(() => rng.range(-reach, reach));
    const mean = offsets.reduce((a, b) => a + b, 0) / offsets.length;
    loci.forEach((_, k) => {
      const a = allele(value + (offsets[k]! - mean), dominanceOf(trait, value));
      genes.push([a, a]);
    });
  }
  for (const [trait, value] of Object.entries(options.carries ?? {}) as [Trait, number][]) {
    const i = GENES_OF[trait][0]!;
    const shown = allele(genes[i]![0].value, DOMINANT);
    genes[i] = [shown, allele(value, RECESSIVE)];
  }
  return fromGenes(genes);
}

/** a genome with traits close to `partial`, for tests and one-offs */
export function genome(partial: Partial<Record<Trait, number>>): Genome {
  return pureLine(partial, hashString(JSON.stringify(partial)), { spread: 0 });
}

export function randomGenome(rng: Rng): Genome {
  return fromGenes(LOCI.map((trait) => {
    const a = (): Allele => allele(rng.float(), trait === 'form' ? DOMINANT : (rng.int(3) as Dominance));
    return [a(), a()] as const;
  }));
}

/** chance each copy of a gene passed on is a new variant of its parent's */
export const MUTATION = 0.004;
/** how far a new variant's value lands from its parent's, as a standard deviation */
const MUTATION_SIZE = 0.06;

/**
 * A seedling of seed parent `a` and pollen parent `b`: each parent passes
 * on one copy of each gene, chosen at random, so a cross between two plants
 * that each carry different good genes can bring them together, and genes
 * hidden in both parents can show.
 */
export function cross(a: Genome, b: Genome, rng: Rng, mutation = MUTATION): Genome {
  return fromGenes(LOCI.map((trait, i) => [gamete(trait, a.genes[i]!, rng, mutation), gamete(trait, b.genes[i]!, rng, mutation)] as const));
}

function gamete(trait: Trait, gene: Gene, rng: Rng, mutation: number): Allele {
  const passed = gene[rng.int(2)]!;
  return rng.chance(mutation) ? mutant(trait, passed, rng, MUTATION_SIZE) : passed;
}

/** the same plant with some of its genes changed a little, as seeds from a different stock */
export function mutate(g: Genome, rng: Rng, rate: number, size = MUTATION_SIZE): Genome {
  return fromGenes(g.genes.map((gene, i) => {
    const trait = LOCI[i]!;
    return gene.map((a) => (rng.chance(rate) ? mutant(trait, a, rng, size) : a)) as unknown as Gene;
  }));
}

function mutant(trait: Trait, a: Allele, rng: Rng, size: number): Allele {
  // a new body plan would be a new plant altogether
  if (trait === 'form') return a;
  const v = a.value + rng.gauss() * size;
  return allele(isHue(trait) ? v - Math.floor(v) : v, a.dominance);
}

export interface Outcome {
  value: number;
  /** from 0 to 1 */
  chance: number;
}

/**
 * Every value a trait can take in a seedling of `a` and `b`, and the chance
 * of each, worked out from every way their genes can pair up. Mutation is
 * left out: it's too rare to plan for.
 */
export function odds(a: Genome, b: Genome, trait: Trait): Outcome[] {
  const loci = GENES_OF[trait];
  const pairs = loci.map((i) => {
    const ga = a.genes[i]!;
    const gb = b.genes[i]!;
    return [0, 1].flatMap((x) => [0, 1].map((y) => [ga[x]!, gb[y]!] as Gene));
  });
  const outcomes = new Map<number, number>();
  const combos = 4 ** loci.length;
  const genes: Gene[] = [];
  for (let n = 0; n < combos; n++) {
    let k = n;
    for (let l = 0; l < loci.length; l++) {
      genes[loci[l]!] = pairs[l]![k % 4]!;
      k = Math.floor(k / 4);
    }
    const value = Math.round(traitFrom(trait, genes) * 1e6) / 1e6;
    outcomes.set(value, (outcomes.get(value) ?? 0) + 1 / combos);
  }
  return [...outcomes].map(([value, chance]) => ({ value, chance })).sort((x, y) => x.value - y.value);
}

/** body plan dominates how different two plants look; what they cope with doesn't count */
const DISTANCE_WEIGHTS: Partial<Record<Trait, number>> = { form: 6, drought: 0, heat: 0, frost: 0, altitude: 0 };
const TOTAL_WEIGHT = TRAITS.reduce((sum, t) => sum + (DISTANCE_WEIGHTS[t] ?? 1), 0);

/** How different two plants look: a weighted RMS of trait differences, from 0 to about 1. */
export function distance(a: Traits, b: Traits): number {
  let sum = 0;
  for (const t of TRAITS) {
    const w = DISTANCE_WEIGHTS[t] ?? 1;
    if (w === 0) continue;
    let d = Math.abs(a[t] - b[t]);
    // half way round the colour wheel is as different as hues get
    if (isHue(t)) d = Math.min(d, 1 - d) * 2;
    sum += w * d * d;
  }
  return Math.sqrt(sum / TOTAL_WEIGHT);
}

/** plants further apart than this won't cross */
export const COMPATIBLE = 0.3;

export function compatible(a: Genome, b: Genome): boolean {
  return distance(a.traits, b.traits) < COMPATIBLE;
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** a compact form for saving: two characters per copy of each gene */
export function encodeGenome(g: Genome): string {
  let out = '';
  for (const gene of g.genes) {
    for (const a of gene) {
      const code = Math.round(a.value * STEPS) * 4 + a.dominance;
      out += BASE64[code >> 6]! + BASE64[code & 63]!;
    }
  }
  return out;
}

export function decodeGenome(text: string): Genome {
  const read = (i: number): Allele => {
    const code = BASE64.indexOf(text[i]!) * 64 + BASE64.indexOf(text[i + 1]!);
    return { value: (code >> 2) / STEPS, dominance: (code & 3) as Dominance };
  };
  return fromGenes(LOCI.map((_, i) => [read(i * 4), read(i * 4 + 2)] as const));
}

export function isHue(t: Trait): boolean {
  return t === 'foliageHue' || t === 'accentHue' || t === 'flowerHue';
}

export function isTolerance(t: Trait): t is Tolerance {
  return (TOLERANCES as readonly Trait[]).includes(t);
}

/** `t` of the way from hue a to hue b, the short way round the colour wheel */
function hueMix(a: number, b: number, t: number): number {
  let d = b - a;
  d -= Math.round(d);
  const v = a + d * t;
  return v - Math.floor(v);
}

function defaultTrait(t: Trait): number {
  return isTolerance(t) ? 0 : 0.5;
}

function dominanceOf(trait: Trait, value: number): Dominance {
  if (trait === 'form') return DOMINANT;
  if (!isTolerance(trait)) return ADDITIVE;
  const hardy = HARDY_DOMINANCE[trait];
  // the plain copy is the opposite of the hardy one
  return value > 0 ? hardy : ((2 - hardy) as Dominance);
}
