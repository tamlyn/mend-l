import type { Rng } from '../core/Seed';
import { hybrid, seedsPerHead } from './garden';
import { compatible, decodeGenome, encodeGenome, type Genome } from './genome';
import type { Seed, SeedLibrary } from './library';
import type { Taxonomy } from './species';

export type BankSave = [species: number, genome: number[]][];

/**
 * The ship's genome lab. Its bank keeps every genome the robot has scanned,
 * and its growth chamber grows a seed and fertilises it with pollen, so the
 * player picks both parents and the hybrid seeds go straight into the
 * library, already sorted into species.
 */
export class Lab {
  private readonly scanned = new Map<string, Seed>();

  constructor(
    private readonly taxonomy: Taxonomy,
    private readonly library: SeedLibrary,
    private readonly rng: Rng,
  ) {}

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

  /** why these two can't be crossed, or null if they can */
  uncrossable(seed: Genome, pollen: Genome): string | null {
    return compatible(seed, pollen) ? null : 'Too different to cross';
  }

  /**
   * Takes `seed` out of the library, grows it, fertilises it with `pollen`
   * and puts its seeds in the library. Species it founds remember their parents.
   * @returns the new seeds, or none if the cross can't be made
   */
  cross(seed: Seed, pollen: Seed): Seed[] {
    if (this.uncrossable(seed.genome, pollen.genome) || !this.library.remove(seed)) return [];
    const known = this.taxonomy.species.length;
    const out = Array.from({ length: seedsPerHead(seed.genome) }, () => {
      const genome = hybrid(seed.genome, pollen.genome, this.rng);
      return { species: this.taxonomy.classify(genome).id, genome };
    });
    for (const s of this.taxonomy.species.slice(known)) s.parents = [seed.species, pollen.species];
    for (const s of out) this.library.add(s);
    return out;
  }

  save(): BankSave {
    return this.bank.map((s) => [s.species, encodeGenome(s.genome)]);
  }

  load(saved: BankSave): void {
    this.scanned.clear();
    for (const [species, genome] of saved) this.scan({ species, genome: decodeGenome(genome) });
  }
}

/** genomes are compared as saved, so a plant loaded from a save is still recognised */
function keyOf(g: Genome): string {
  return encodeGenome(g).join(',');
}
