import type { Vector3 } from 'three';
import { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { Comets, type CometsSave, type Payload } from './comets';
import { Fauna, type FaunaSave } from './fauna';
import { Garden, type PlantSave } from './garden';
import { SeedLibrary } from './library';
import { LifeField } from './life';
import { Planet } from './planet';
import { Taxonomy, type Species } from './species';
import { wildness, type Wildness } from './wildness';

export type Arrival = 'moths' | 'hopper';

export interface EcosystemSave {
  species: { name: string; genome: number[] }[];
  plants: PlantSave[];
  library: [species: number, genomes: number[][]][];
  /** the life field's samples as base64 float32s */
  life: string;
  fauna: FaunaSave;
  comets: CometsSave;
}

/**
 * Everything simulated on one planet, ticked together. The game, saves and
 * the headless balancing script all drive the planet through this.
 */
export class Ecosystem {
  readonly planet: Planet;
  readonly taxonomy = new Taxonomy();
  readonly garden: Garden;
  readonly library: SeedLibrary;
  readonly life: LifeField;
  readonly fauna: Fauna;
  readonly comets: Comets;
  private wild: Wildness | null = null;
  private wildKey = '';

  /** @param firstComet seconds until the first comet, for testing */
  constructor(
    readonly seed: number,
    firstComet?: number,
  ) {
    this.planet = new Planet(seed);
    this.garden = new Garden(this.planet, new Rng(seed ^ 0x9a4d), this.taxonomy);
    this.library = new SeedLibrary(this.taxonomy);
    this.life = new LifeField(this.planet);
    this.fauna = new Fauna(this.planet, this.garden, new Rng(seed ^ 0xfa07));
    this.comets = new Comets(this.planet, new Rng(seed ^ 0xc0e7), firstComet);
    const starter = CATALOGUE[0]!;
    this.taxonomy.register(starter.name, starter.genome);
  }

  /** the seeds a new game starts with */
  stockStarter(): void {
    const starter = this.taxonomy.species[0]!;
    this.library.add({ species: starter.id, genome: starter.genome }, 5);
  }

  /**
   * @param near where the robot is, so the first comet can land nearby
   * @returns animals that arrived this tick
   */
  update(dt: number, near: Vector3): Arrival[] {
    this.garden.update(dt);
    this.life.update(dt, this.garden.plants);
    this.comets.update(dt, near);
    return this.fauna.update(dt);
  }

  save(): EcosystemSave {
    return {
      species: this.taxonomy.save(),
      plants: this.garden.save(),
      library: this.library.save(),
      life: toBase64(new Uint8Array(this.life.life.buffer)),
      fauna: this.fauna.save(),
      comets: this.comets.save(),
    };
  }

  load(saved: EcosystemSave): void {
    this.taxonomy.load(saved.species);
    this.garden.load(saved.plants);
    this.library.load(saved.library);
    this.life.load(new Float32Array(fromBase64(saved.life).buffer));
    this.fauna.load(saved.fauna);
    this.comets.load(saved.comets);
  }

  /** adds a comet's seeds to the library; returns their species, or null for energy */
  unpack(payload: Payload): Species | null {
    if (payload.kind === 'energy') return null;
    const species = payload.discovery
      ? this.taxonomy.register(payload.name, payload.genome)
      : this.taxonomy.classify(payload.genome);
    this.library.add({ species: species.id, genome: payload.genome }, payload.count);
    return species;
  }

  /** recalculated only when life spreads, plants are added or animals arrive */
  get wildness(): Wildness {
    const { garden, life, fauna } = this;
    const key = `${life.version}:${garden.plants.length}:${fauna.moths.length}:${fauna.hoppers.length}`;
    if (!this.wild || key !== this.wildKey) {
      this.wildKey = key;
      this.wild = wildness(garden.plants, life.coverage, { moths: fauna.moths.length, hoppers: fauna.hoppers.length });
    }
    return this.wild;
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}
