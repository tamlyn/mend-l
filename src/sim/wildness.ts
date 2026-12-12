import type { Plant } from './garden';

/** share of the planet that counts as fully covered */
export const TARGET_COVERAGE = 0.25;
/** effective number of species that counts as fully diverse */
export const TARGET_SPECIES = 8;
export const TARGET_MOTHS = 30;
export const TARGET_HOPPERS = 8;

/** how far round a point counts as its surroundings for local wildness, in metres */
export const LOCAL_REACH = 12;
/** mean life over the surroundings at which a place looks and sounds fully wild */
const LUSH = 0.55;

/**
 * How wild somewhere looks and sounds, from 0 to 1, given the mean life
 * within LOCAL_REACH of it. This is what the colour grade, the glow and the
 * music follow, so a lush garden feels alive even while the rest of the
 * planet is barren.
 */
export function localWildness(meanLife: number): number {
  const t = Math.min(1, Math.max(0, meanLife / LUSH));
  return t * t * (3 - 2 * t);
}

export interface Wildness {
  /** 0 to 1; 1 means rewilded */
  score: number;
  /** 0 to 1, against TARGET_COVERAGE */
  coverage: number;
  /** 0 to 1, against TARGET_SPECIES */
  diversity: number;
  /** species with at least one plant */
  species: number;
  /** 0 to 1, against the targets for each kind of animal */
  fauna: number;
  animals: number;
}

export interface FaunaCount {
  moths: number;
  hoppers: number;
}

/**
 * How wild the planet is. Diversity is the effective number of species
 * (the exponential of the Shannon index), so a handful of plants of a rare
 * species counts for less than an even mix. Each kind of animal counts for
 * half of the fauna share, so having both matters more than lots of one.
 */
export function wildness(plants: readonly Pick<Plant, 'species'>[], coverage: number, fauna: FaunaCount): Wildness {
  const counts = new Map<number, number>();
  for (const p of plants) counts.set(p.species, (counts.get(p.species) ?? 0) + 1);
  let shannon = 0;
  for (const n of counts.values()) {
    const share = n / plants.length;
    shannon -= share * Math.log(share);
  }
  const effective = Math.exp(shannon);
  const cover = Math.min(1, coverage / TARGET_COVERAGE);
  const diversity = Math.min(1, (effective - 1) / (TARGET_SPECIES - 1));
  const animals = (Math.min(1, fauna.moths / TARGET_MOTHS) + Math.min(1, fauna.hoppers / TARGET_HOPPERS)) / 2;
  return {
    score: (cover + diversity + animals) / 3,
    coverage: cover,
    diversity,
    species: counts.size,
    fauna: animals,
    animals: fauna.moths + fauna.hoppers,
  };
}
