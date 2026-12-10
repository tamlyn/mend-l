import type { Genome } from './genome';

export interface Species {
  id: number;
  name: string;
  /** a typical member, for colouring the hotbar */
  genome: Genome;
}

export interface Seed {
  species: number;
  genome: Genome;
}

/**
 * The seeds the robot carries. Each seed keeps its own genome, so what you
 * plant is exactly what you collected.
 */
export class SeedLibrary {
  readonly species: Species[] = [];
  private readonly seeds = new Map<number, Genome[]>();

  addSpecies(name: string, genome: Genome): Species {
    const s = { id: this.species.length, name, genome };
    this.species.push(s);
    return s;
  }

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
    return this.species.filter((s) => this.count(s.id) > 0);
  }

  /** the genome of the seed `take` would return next */
  peek(species: number): Genome | undefined {
    return this.seeds.get(species)?.[0];
  }

  take(species: number): Seed | null {
    const genome = this.seeds.get(species)?.shift();
    return genome ? { species, genome } : null;
  }
}
