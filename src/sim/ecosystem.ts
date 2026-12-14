import type { Vector3 } from 'three';
import { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { Climate } from './climate';
import { Fauna, type FaunaSave } from './fauna';
import { Garden, type PlantSave } from './garden';
import { Lab, type LabSave } from './lab';
import { SeedLibrary } from './library';
import { LifeField } from './life';
import { Planet } from './planet';
import { Pods, type PodsSave, type Payload } from './pods';
import { Taxonomy, type Species, type SpeciesSave } from './species';
import { wildness, type Wildness } from './wildness';
import { Wreck } from './wreck';

/** something that happened in a tick that the player should hear about */
export type Event = 'moths' | 'hopper' | 'lab' | 'ripe';

/**
 * 1 while the robot is stuck in the basin, and 2 once it has climbed out and
 * found the lab, which lets it scan genomes and cross plants.
 */
export type Chapter = 1 | 2;

/** how close the robot has to drive to the lab to find it, in metres beyond its footprint */
const LAB_REACH = 3;

export interface EcosystemSave {
  species: SpeciesSave[];
  plants: PlantSave[];
  library: [species: number, genomes: string[]][];
  lab: LabSave;
  /** the life field's samples as base64 float32s */
  life: string;
  fauna: FaunaSave;
  pods: PodsSave;
  chapter: Chapter;
}

/**
 * Everything simulated on one planet, ticked together. The game, saves and
 * the headless balancing script all drive the planet through this.
 */
export class Ecosystem {
  readonly planet: Planet;
  readonly climate: Climate;
  readonly taxonomy = new Taxonomy();
  readonly garden: Garden;
  readonly library: SeedLibrary;
  readonly lab: Lab;
  readonly life: LifeField;
  readonly fauna: Fauna;
  readonly pods: Pods;
  readonly wreck: Wreck;
  chapter: Chapter = 1;
  private wild: Wildness | null = null;
  private wildKey = '';

  /** @param firstPod seconds until the first pod, for testing */
  constructor(
    readonly seed: number,
    firstPod?: number,
  ) {
    this.planet = new Planet(seed);
    this.climate = new Climate(this.planet);
    this.garden = new Garden(this.planet, this.climate, new Rng(seed ^ 0x9a4d), this.taxonomy);
    this.library = new SeedLibrary(this.taxonomy);
    this.lab = new Lab(this.taxonomy, this.library, new Rng(seed ^ 0x1ab5), this.planet.basin.beds.length);
    this.life = new LifeField(this.planet);
    this.fauna = new Fauna(this.planet, this.garden, new Rng(seed ^ 0xfa07));
    this.wreck = new Wreck(this.planet);
    this.pods = new Pods(this.planet, this.wreck, new Rng(seed ^ 0xc0e7), firstPod);
    const starter = CATALOGUE[0]!;
    this.taxonomy.register(starter.name, starter.genome);
  }

  /** the seeds a new game starts with */
  stockStarter(): void {
    const starter = this.taxonomy.species[0]!;
    this.library.add({ species: starter.id, genome: starter.genome }, 5);
  }

  /**
   * @param robot where the robot is, so the first pod can land nearby and it can find the lab
   * @returns what happened this tick
   */
  update(dt: number, robot: Vector3): Event[] {
    this.garden.update(dt);
    this.life.update(dt, this.garden.plants);
    this.pods.update(dt, robot, this.chapter === 1);
    const events: Event[] = this.fauna.update(dt);
    for (let n = this.lab.update(dt); n > 0; n--) events.push('ripe');
    const { lab } = this.planet.basin;
    if (this.chapter === 1 && lab.dir.distanceTo(robot) * this.planet.radius < lab.radius + LAB_REACH) {
      this.chapter = 2;
      events.push('lab');
    }
    return events;
  }

  save(): EcosystemSave {
    return {
      species: this.taxonomy.save(),
      plants: this.garden.save(),
      library: this.library.save(),
      lab: this.lab.save(),
      life: toBase64(new Uint8Array(this.life.life.buffer)),
      fauna: this.fauna.save(),
      pods: this.pods.save(),
      chapter: this.chapter,
    };
  }

  load(saved: EcosystemSave): void {
    this.taxonomy.load(saved.species);
    this.garden.load(saved.plants);
    this.library.load(saved.library);
    this.lab.load(saved.lab);
    this.life.load(new Float32Array(fromBase64(saved.life).buffer));
    this.fauna.load(saved.fauna);
    this.pods.load(saved.pods);
    this.chapter = saved.chapter;
  }

  /** adds a pod's seeds to the library; returns their species, or null for energy */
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
