import type { Rng } from '../core/Seed';
import { seedsPerHead } from './garden';
import { compatible, cross, decodeGenome, encodeGenome, type Genome } from './genome';
import type { Seed, SeedLibrary } from './library';
import type { Taxonomy } from './species';

/** how many seeds the lab can grow at once */
export const BEDS = 3;
/** seconds the lab's grow ray takes to bring a seed to a ripe head of hybrid seeds */
export const CHAMBER_TIME = 15;
/** how far through that time the plant is mature, and has finished flowering */
const MATURE_AT = 0.6;
const FLOWERED_AT = 0.8;

/** a seed growing on one of the lab's beds, dusted with pollen the player chose */
export interface Experiment {
  readonly seed: Seed;
  readonly pollen: Seed;
  /** seconds under the grow ray */
  time: number;
  /** its hybrid seeds, once it has set them */
  harvest: Seed[] | null;
}

/** how an experiment looks, in the same terms as a plant in the garden */
export interface Stage {
  /** from 0 as a seed to 1 when mature */
  growth: number;
  /** how open its flowers are */
  bloom: number;
  seeded: boolean;
}

type ExperimentSave = [seed: number, seedGenome: string, pollen: number, pollenGenome: string, time: number, harvest: [number, string][] | null];

export interface LabSave {
  /** the scanned genomes */
  bank: [species: number, genome: string][];
  beds: (ExperimentSave | null)[];
}

/**
 * The ship's genome lab. Its bank keeps every genome the robot has scanned.
 * On its beds, a grow ray with power to spare takes a seed from sprout to
 * seed head in seconds, with its flowers dusted by pollen the player chose,
 * so the player picks both parents of every hybrid. The hybrid seeds wait on
 * the bed until they're collected.
 */
export class Lab {
  /** what's growing on each bed */
  readonly beds: (Experiment | null)[];
  private readonly scanned = new Map<string, Seed>();

  constructor(
    private readonly taxonomy: Taxonomy,
    private readonly library: SeedLibrary,
    private readonly rng: Rng,
    beds = BEDS,
  ) {
    this.beds = Array.from({ length: beds }, () => null);
  }

  /** every scanned genome, in the order they were scanned */
  get bank(): Seed[] {
    return [...this.scanned.values()];
  }

  scan(seed: Seed): void {
    this.scanned.set(keyOf(seed.genome), seed);
  }

  isScanned(genome: Genome): boolean {
    return this.scanned.has(keyOf(genome));
  }

  /** why these two can't be crossed now, or null if they can */
  uncrossable(seed: Genome, pollen: Genome): string | null {
    if (!compatible(seed, pollen)) return 'Too different to cross';
    if (!this.beds.includes(null)) return 'Every bed is busy';
    return null;
  }

  /**
   * Takes `seed` out of the library and plants it on a free bed, to be
   * pollinated with `pollen`.
   * @returns whether it was planted
   */
  cross(seed: Seed, pollen: Seed): boolean {
    if (this.uncrossable(seed.genome, pollen.genome) || !this.library.remove(seed)) return false;
    this.beds[this.beds.indexOf(null)] = { seed, pollen, time: 0, harvest: null };
    return true;
  }

  /** @returns how many experiments set seed this tick */
  update(dt: number): number {
    let ripened = 0;
    for (const e of this.beds) {
      if (!e || e.harvest) continue;
      e.time += dt;
      if (e.time < CHAMBER_TIME) continue;
      e.harvest = this.hybrids(e);
      ripened++;
    }
    return ripened;
  }

  /** puts a ripe bed's seeds in the library and clears it; returns them */
  collect(bed: number): Seed[] {
    const seeds = this.beds[bed]?.harvest;
    if (!seeds) return [];
    for (const s of seeds) this.library.add(s);
    this.beds[bed] = null;
    return seeds;
  }

  save(): LabSave {
    return {
      bank: this.bank.map((s) => [s.species, encodeGenome(s.genome)]),
      beds: this.beds.map(
        (e) =>
          e && [
            e.seed.species,
            encodeGenome(e.seed.genome),
            e.pollen.species,
            encodeGenome(e.pollen.genome),
            e.time,
            e.harvest && e.harvest.map((s) => [s.species, encodeGenome(s.genome)]),
          ],
      ),
    };
  }

  load(saved: LabSave): void {
    this.scanned.clear();
    for (const [species, genome] of saved.bank) this.scan({ species, genome: decodeGenome(genome) });
    this.beds.fill(null);
    saved.beds.forEach((e, i) => {
      if (!e || i >= this.beds.length) return;
      const [seed, seedGenome, pollen, pollenGenome, time, harvest] = e;
      this.beds[i] = {
        seed: { species: seed, genome: decodeGenome(seedGenome) },
        pollen: { species: pollen, genome: decodeGenome(pollenGenome) },
        time,
        harvest: harvest && harvest.map(([species, genome]) => ({ species, genome: decodeGenome(genome) })),
      };
    });
  }

  /** a head of hybrid seeds; species they found remember their parents */
  private hybrids(e: Experiment): Seed[] {
    const known = this.taxonomy.species.length;
    const out = Array.from({ length: seedsPerHead(e.seed.genome.traits.seedCount) }, () => {
      const genome = cross(e.seed.genome, e.pollen.genome, this.rng);
      return { species: this.taxonomy.classify(genome).id, genome };
    });
    for (const s of this.taxonomy.species.slice(known)) s.parents = [e.seed.species, e.pollen.species];
    return out;
  }
}

/** how an experiment looks this far through its time on the bed */
export function stageOf(e: Experiment): Stage {
  const t = Math.min(1, e.time / CHAMBER_TIME);
  return {
    growth: Math.min(1, t / MATURE_AT),
    bloom: t < MATURE_AT ? 0 : Math.min(1, (t - MATURE_AT) / (FLOWERED_AT - MATURE_AT)),
    seeded: t >= FLOWERED_AT,
  };
}

/** genomes are compared as saved, so a plant loaded from a save is still recognised */
function keyOf(g: Genome): string {
  return encodeGenome(g);
}
