import { Vector3 } from 'three';
import type { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { decodeGenome, encodeGenome, mutate, type Genome } from './genome';
import { randomDir, tangentOf, type Planet } from './planet';

export type Payload =
  | { kind: 'seeds'; name: string; genome: Genome; count: number; discovery: boolean }
  | { kind: 'energy'; amount: number };

export interface Comet {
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

export interface CometsSave {
  nextId: number;
  timer: number;
  released: number;
  energyStreak: number;
  comets: { id: number; dir: number[]; start: number[]; payload: SavedPayload; age: number }[];
}

const FLIGHT = 7;
const ENERGY = 35;
/** the first comet comes soon and lands near the start so new players see one */
const FIRST_DELAY = 25;
const FIRST_DISTANCE = [15, 30] as const;

/**
 * Comets fall every minute or two, landing anywhere on the planet. Some
 * carry seeds of a new species, released in catalogue order; others carry
 * energy for the grow beam. Landed comets wait until the robot drives up.
 */
export class Comets {
  readonly comets: Comet[] = [];
  private nextId = 0;
  private timer: number;
  /** catalogue index of the next undiscovered species; 0 is the starter */
  private released = 1;
  private energyStreak = 0;

  constructor(
    private readonly planet: Planet,
    private readonly rng: Rng,
    firstDelay = FIRST_DELAY,
  ) {
    this.timer = firstDelay;
  }

  /** @param near where the robot is, so the first comet can land nearby */
  update(dt: number, near: Vector3): void {
    for (const c of this.comets) c.age += dt;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.launch(this.nextId === 0 ? near : null);
      this.timer = this.rng.range(60, 120);
    }
  }

  landed(c: Comet): boolean {
    return c.age >= c.flight;
  }

  /** removes and returns landed comets within `radius` of `pos` */
  collect(pos: Vector3, radius: number): Comet[] {
    const got = this.comets.filter((c) => this.landed(c) && c.target.distanceTo(pos) < radius);
    for (const c of got) this.comets.splice(this.comets.indexOf(c), 1);
    return got;
  }

  save(): CometsSave {
    return {
      nextId: this.nextId,
      timer: this.timer,
      released: this.released,
      energyStreak: this.energyStreak,
      comets: this.comets.map((c) => ({
        id: c.id,
        dir: c.dir.toArray(),
        start: c.start.toArray(),
        payload: c.payload.kind === 'seeds' ? { ...c.payload, genome: encodeGenome(c.payload.genome) } : c.payload,
        age: c.age,
      })),
    };
  }

  load(saved: CometsSave): void {
    this.nextId = saved.nextId;
    this.timer = saved.timer;
    this.released = saved.released;
    this.energyStreak = saved.energyStreak;
    this.comets.length = 0;
    for (const c of saved.comets) {
      const dir = new Vector3().fromArray(c.dir).normalize();
      const payload: Payload = c.payload.kind === 'seeds' ? { ...c.payload, genome: decodeGenome(c.payload.genome) } : c.payload;
      this.comets.push({
        id: c.id,
        dir,
        target: this.planet.surfacePoint(dir),
        start: new Vector3().fromArray(c.start),
        payload,
        age: c.age,
        flight: FLIGHT,
      });
    }
  }

  private launch(near: Vector3 | null): void {
    const dir = this.landingSite(near);
    const target = this.planet.surfacePoint(dir);
    const across = tangentOf(dir, new Vector3()).applyAxisAngle(dir, this.rng.range(0, Math.PI * 2));
    // a shallow approach skims across the sky, where the 3/4 camera can see it
    const start = target.clone().addScaledVector(dir, 60).addScaledVector(across, 200);
    const payload = this.payload();
    this.comets.push({ id: this.nextId++, dir, target, start, payload, age: 0, flight: FLIGHT });
  }

  private payload(): Payload {
    const first = this.nextId === 0;
    const seeds = first || this.energyStreak >= 2 || this.rng.chance(0.55);
    if (!seeds) {
      this.energyStreak++;
      return { kind: 'energy', amount: ENERGY };
    }
    this.energyStreak = 0;
    const discovery = this.released < CATALOGUE.length;
    const species = CATALOGUE[discovery ? this.released++ : this.rng.int(CATALOGUE.length)]!;
    // repeat visits bring fresh variation, not more of the same
    const genome = discovery ? species.genome : mutate(species.genome, this.rng, 0.05);
    return { kind: 'seeds', name: species.name, genome, count: 3 + this.rng.int(3), discovery };
  }

  private landingSite(near: Vector3 | null): Vector3 {
    for (let i = 0; i < 50; i++) {
      let dir: Vector3;
      if (near) {
        const t1 = tangentOf(near, new Vector3());
        const t2 = new Vector3().crossVectors(near, t1);
        const a = this.rng.range(0, Math.PI * 2);
        const d = this.rng.range(...FIRST_DISTANCE) / this.planet.radius;
        dir = near.clone().addScaledVector(t1, Math.cos(a) * d).addScaledVector(t2, Math.sin(a) * d).normalize();
      } else {
        dir = randomDir(this.rng);
      }
      if (this.planet.rockiness(dir) < 0.3) return dir;
    }
    return randomDir(this.rng);
  }
}
