import type { Plant } from './garden';

/** share of the planet that counts as fully covered */
export const TARGET_COVERAGE = 0.4;
/** effective number of species that counts as fully diverse */
export const TARGET_SPECIES = 12;

export interface Wildness {
  /** 0 to 1; 1 means rewilded */
  score: number;
  /** 0 to 1, against TARGET_COVERAGE */
  coverage: number;
  /** 0 to 1, against TARGET_SPECIES */
  diversity: number;
  /** species with at least one plant */
  species: number;
}

/**
 * How wild the planet is. Diversity is the effective number of species
 * (the exponential of the Shannon index), so a handful of plants of a rare
 * species counts for less than an even mix.
 */
export function wildness(plants: readonly Pick<Plant, 'species'>[], coverage: number): Wildness {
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
  return { score: (cover + diversity) / 2, coverage: cover, diversity, species: counts.size };
}
