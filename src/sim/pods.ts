import { Vector3 } from 'three';
import type { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { decodeGenome, encodeGenome, mutate, type Genome } from './genome';
import { randomDir, tangentOf, type Planet } from './planet';
import type { Wreck } from './wreck';

export type Payload =
  | { kind: 'seeds'; name: string; genome: Genome; count: number; discovery: boolean }
  | { kind: 'energy'; amount: number };

export interface Pod {
  readonly id: number;
  /** unit vector to where it lands */
  readonly dir: Vector3;
  /** ground point it lands on */
  readonly target: Vector3;
  /** where it first appears in the sky */
  readonly start: Vector3;
  readonly payload: Payload;
  /** seconds since it appeared */
  age: number;
  readonly flight: number;
}

type SavedPayload =
  | { kind: 'seeds'; name: string; genome: number[]; count: number; discovery: boolean }
  | { kind: 'energy'; amount: number };

export interface PodsSave {
  nextId: number;
  timer: number;
  released: number;
  energyStreak: number;
  pods: { id: number; dir: number[]; start: number[]; payload: SavedPayload; age: number }[];
}

/** seconds from appearing in the sky to landing */
const FLIGHT = 7;
const ENERGY = 35;
/** the first pod comes soon and lands near the robot so new players see one */
const FIRST_DELAY = 25;
const FIRST_DISTANCE = [8, 16] as const;
/** seconds between pods after the first */
const INTERVAL = [150, 240] as const;
/** species that can be found while the robot is stuck in the basin, counting the starter */
const BASIN_SPECIES = 2;

/**
 * Cargo pods from the wrecked seed ship, falling out of orbit every few
 * minutes. Some carry seeds of a new species, released in catalogue order;
 * others carry energy for the grow beam. Landed pods wait until the robot
 * drives up. While the robot is stuck in the basin, pods land on its floor
 * and bring only the first new species.
 */
export class Pods {
  readonly pods: Pod[] = [];
  private nextId = 0;
  private timer: number;
  /** catalogue index of the next undiscovered species; 0 is the starter */
  private released = 1;
  private energyStreak = 0;

  constructor(
    private readonly planet: Planet,
    private readonly wreck: Wreck,
    private readonly rng: Rng,
    firstDelay = FIRST_DELAY,
  ) {
    this.timer = firstDelay;
  }

  /**
   * @param near where the robot is, so the first pod can land nearby
   * @param confined whether the robot is still stuck in the basin
   */
  update(dt: number, near: Vector3, confined: boolean): void {
    for (const p of this.pods) p.age += dt;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.launch(near, confined);
      this.timer = this.rng.range(...INTERVAL);
    }
  }

  landed(p: Pod): boolean {
    return p.age >= p.flight;
  }

  /** removes and returns landed pods within `radius` of `pos` */
  collect(pos: Vector3, radius: number): Pod[] {
    const got = this.pods.filter((p) => this.landed(p) && p.target.distanceTo(pos) < radius);
    for (const p of got) this.pods.splice(this.pods.indexOf(p), 1);
    return got;
  }

  save(): PodsSave {
    return {
      nextId: this.nextId,
      timer: this.timer,
      released: this.released,
      energyStreak: this.energyStreak,
      pods: this.pods.map((p) => ({
        id: p.id,
        dir: p.dir.toArray(),
        start: p.start.toArray(),
        payload: p.payload.kind === 'seeds' ? { ...p.payload, genome: encodeGenome(p.payload.genome) } : p.payload,
        age: p.age,
      })),
    };
  }

  load(saved: PodsSave): void {
    this.nextId = saved.nextId;
    this.timer = saved.timer;
    this.released = saved.released;
    this.energyStreak = saved.energyStreak;
    this.pods.length = 0;
    for (const p of saved.pods) {
      const dir = new Vector3().fromArray(p.dir).normalize();
      const payload: Payload = p.payload.kind === 'seeds' ? { ...p.payload, genome: decodeGenome(p.payload.genome) } : p.payload;
      this.pods.push({
        id: p.id,
        dir,
        target: this.planet.surfacePoint(dir),
        start: new Vector3().fromArray(p.start),
        payload,
        age: p.age,
        flight: FLIGHT,
      });
    }
  }

  private launch(near: Vector3, confined: boolean): void {
    const dir = this.landingSite(this.nextId === 0 ? near : null, near, confined);
    const target = this.planet.surfacePoint(dir);
    const passing = this.wreck.passing(dir, new Vector3());
    // a shallow approach skims across the sky, where the 3/4 camera can see it
    const start = target.clone().addScaledVector(dir, 60).addScaledVector(passing, -200);
    const payload = this.payload(confined);
    this.pods.push({ id: this.nextId++, dir, target, start, payload, age: 0, flight: FLIGHT });
  }

  private payload(confined: boolean): Payload {
    const first = this.nextId === 0;
    const seeds = first || this.energyStreak >= 2 || this.rng.chance(0.55);
    if (!seeds) {
      this.energyStreak++;
      return { kind: 'energy', amount: ENERGY };
    }
    this.energyStreak = 0;
    const discovery = this.released < (confined ? BASIN_SPECIES : CATALOGUE.length);
    const species = CATALOGUE[discovery ? this.released++ : this.rng.int(this.released)]!;
    // repeat visits bring fresh variation, not more of the same
    const genome = discovery ? species.genome : mutate(species.genome, this.rng, 0.05);
    return { kind: 'seeds', name: species.name, genome, count: 3 + this.rng.int(3), discovery };
  }

  /**
   * @param close somewhere to land a short drive from, or null for anywhere
   * @param robot where the robot is, which a confined pod keeps clear of
   */
  private landingSite(close: Vector3 | null, robot: Vector3, confined: boolean): Vector3 {
    const { planet } = this;
    for (let i = 0; i < 200; i++) {
      let dir: Vector3;
      if (close) {
        dir = this.offset(close, this.rng.range(...FIRST_DISTANCE));
      } else if (confined) {
        dir = this.offset(planet.basin.center, Math.sqrt(this.rng.float()) * planet.basin.floor);
      } else {
        dir = randomDir(this.rng);
      }
      if (planet.rockiness(dir) > 0.3) continue;
      if (confined && (!planet.onFloor(dir, 3) || dir.distanceTo(robot) * planet.radius < 6)) continue;
      if (planet.obstacles.some((o) => o.dir.distanceTo(dir) * planet.radius < o.radius + 1.5)) continue;
      return dir;
    }
    return confined ? planet.basin.center.clone() : randomDir(this.rng);
  }

  private offset(from: Vector3, metres: number): Vector3 {
    const t = tangentOf(from, _t).applyAxisAngle(from, this.rng.range(0, Math.PI * 2));
    return from.clone().addScaledVector(t, metres / this.planet.radius).normalize();
  }
}

const _t = new Vector3();
