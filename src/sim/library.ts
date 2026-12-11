import { decodeGenome, encodeGenome, type Genome } from './genome';
import type { Species, Taxonomy } from './species';

export interface Seed {
  species: number;
  genome: Genome;
}

/**
 * The seeds the robot carries. Each seed keeps its own genome, so what you
 * plant is exactly what you collected.
 */
export class SeedLibrary {
  private readonly seeds = new Map<number, Genome[]>();

  constructor(private readonly taxonomy: Taxonomy) {}

  add(seed: Seed, count = 1): void {
    const list = this.seeds.get(seed.species) ?? [];
    for (let i = 0; i < count; i++) list.push(seed.genome);
    this.seeds.set(seed.species, list);
  }

  count(species: number): number {
    return this.seeds.get(species)?.length ?? 0;
  }

  /** species with at least one seed, in discovery order */
  get stocked(): Species[] {
    return this.taxonomy.species.filter((s) => this.count(s.id) > 0);
  }

  /** the genome of the seed `take` would return next */
  peek(species: number): Genome | undefined {
    return this.seeds.get(species)?.[0];
  }

  save(): [species: number, genomes: number[][]][] {
    return [...this.seeds].map(([species, genomes]) => [species, genomes.map(encodeGenome)]);
  }

  load(saved: [species: number, genomes: number[][]][]): void {
    this.seeds.clear();
    for (const [species, genomes] of saved) this.seeds.set(species, genomes.map(decodeGenome));
  }

  take(species: number): Seed | null {
    const genome = this.seeds.get(species)?.shift();
    return genome ? { species, genome } : null;
  }
}
