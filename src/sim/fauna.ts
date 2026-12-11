import { Vector3 } from 'three';
import type { Rng } from '../core/Seed';
import type { Garden, Plant } from './garden';
import type { Genome } from './genome';
import type { Seed } from './library';
import { tangentOf, type Planet } from './planet';

/** how often arrival conditions are checked, in seconds */
const CHECK = 5;
/** plants examined per check, so the cost doesn't grow with the garden */
const CANDIDATES = 60;
/** seconds an animal takes to rise out of the ground */
const EMERGE = 2;

// Pollinators gather where there's plenty of nectar in flower.
const MAX_FLOCKS = 6;
const FLOCK_SIZE = 6;
export const MAX_MOTHS = MAX_FLOCKS * FLOCK_SIZE;
const ATTRACT_RADIUS = 8;
/** total nectar trait of flowering plants within ATTRACT_RADIUS */
const NECTAR_NEEDED = 2.5;
/** how far apart flocks settle */
const FLOCK_SPACING = 25;
/** how far from home a flock forages */
const FORAGE_RANGE = 14;
const MOTH_SPEED = 3.5;
const CRUISE = 3;

// Seed carriers come to dense, mixed planting.
export const MAX_HOPPERS = 10;
const COVER_RADIUS = 10;
const COVER_PLANTS = 20;
const COVER_SPECIES = 3;
const HOPPER_SPACING = 20;
/** how far from home a hopper looks for seeds */
const SEEK_RANGE = 15;
/** how far a hopper carries a seed before burying it */
const CARRY = [15, 35] as const;
const HOP_LENGTH = 1.4;
const HOP_TIME = 0.4;
export const HOP_HEIGHT = 0.6;

export interface Moth {
  readonly id: number;
  /** unit vector from the planet's centre to the moth's spot on the ground */
  readonly dir: Vector3;
  /** tangent velocity in metres per second */
  readonly velocity: Vector3;
  /** height above the ground */
  altitude: number;
  /** where the flock forages around */
  readonly home: Vector3;
  /** the flower it's flying to or feeding at */
  target: Plant | null;
  /** seconds left feeding, or 0 while flying */
  feeding: number;
  /** pollen from the last flower it fed at */
  pollen: Genome | null;
  /** 0 to 1 while rising out of the ground */
  emerged: number;
  last: Plant | null;
  /** somewhere to drift to while nothing is in flower */
  wander: Vector3;
}

export interface FaunaSave {
  flocks: { home: number[]; moths: number[][] }[];
  hoppers: { dir: number[]; home: number[] }[];
}

export interface Hopper {
  readonly id: number;
  /** unit vector from the planet's centre, between hops' ends while mid-hop */
  readonly dir: Vector3;
  /** unit tangent it faces */
  readonly heading: Vector3;
  readonly from: Vector3;
  readonly to: Vector3;
  /** progress through the current hop, 0 to 1 */
  hop: number;
  /** seconds to wait before the next hop */
  rest: number;
  readonly home: Vector3;
  /** the seeding plant it's heading for */
  target: Plant | null;
  /** the seed in its mouth */
  seed: Seed | null;
  /** where it's taking the seed */
  goal: Vector3 | null;
  /** places tried for the seed so far */
  tries: number;
  emerged: number;
}

/**
 * The animals. They rise out of the ground where conditions attract them
 * and then look after the garden in ways it can't by itself. Moths fly
 * between flowers, carrying pollen and making hybrids. Hoppers take seeds
 * from seeding plants and bury them across gaps that plants can't spread
 * over.
 */
export class Fauna {
  readonly moths: Moth[] = [];
  readonly hoppers: Hopper[] = [];
  /** flowers moths have fertilised, for testing and balancing */
  pollinated = 0;
  /** seeds hoppers have planted */
  sown = 0;
  private readonly flocks: Vector3[] = [];
  private nextId = 0;
  private timer = CHECK;

  constructor(
    private readonly planet: Planet,
    private readonly garden: Garden,
    private readonly rng: Rng,
  ) {}

  /** @returns the kinds of animal that arrived this tick */
  update(dt: number): ('moths' | 'hopper')[] {
    const arrived: ('moths' | 'hopper')[] = [];
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = CHECK;
      if (this.attractPollinators()) arrived.push('moths');
      if (this.attractCarrier()) arrived.push('hopper');
    }
    for (const m of this.moths) this.updateMoth(m, dt);
    for (const h of this.hoppers) this.updateHopper(h, dt);
    return arrived;
  }

  private attractPollinators(): boolean {
    if (this.flocks.length >= MAX_FLOCKS) return false;
    const p = this.findPlant((p) => {
      if (p.phase !== 'flowering' || p.genome.nectar < 0.3) return false;
      if (this.flocks.some((home) => this.metres(home, p.dir) < FLOCK_SPACING)) return false;
      let nectar = 0;
      for (const o of this.garden.near(p.position, ATTRACT_RADIUS)) if (o.phase === 'flowering') nectar += o.genome.nectar;
      return nectar >= NECTAR_NEEDED;
    });
    if (!p) return false;
    const home = p.dir.clone();
    // staggered so they don't all rise at once
    this.addFlock(home, Array.from({ length: FLOCK_SIZE }, () => this.offset(home, this.rng.range(0.5, 2.5))), (i) => -i * 0.15);
    return true;
  }

  private attractCarrier(): boolean {
    if (this.hoppers.length >= MAX_HOPPERS) return false;
    const p = this.findPlant((p) => {
      if (p.growth < 1) return false;
      if (this.hoppers.some((h) => this.metres(h.home, p.dir) < HOPPER_SPACING)) return false;
      let plants = 0;
      const species = new Set<number>();
      for (const o of this.garden.near(p.position, COVER_RADIUS)) {
        plants++;
        species.add(o.species);
      }
      return plants >= COVER_PLANTS && species.size >= COVER_SPECIES;
    });
    if (!p) return false;
    this.addHopper(this.offset(p.dir, p.footprint + 1), p.dir.clone(), 0);
    return true;
  }

  /** where the animals are; what they were doing starts afresh on load */
  save(): FaunaSave {
    const vec = (v: Vector3): number[] => v.toArray().map((x) => Math.round(x * 1e6) / 1e6);
    return {
      flocks: this.flocks.map((home) => ({ home: vec(home), moths: this.moths.filter((m) => m.home === home).map((m) => vec(m.dir)) })),
      hoppers: this.hoppers.map((h) => ({ dir: vec(h.dir), home: vec(h.home) })),
    };
  }

  load(saved: FaunaSave): void {
    this.moths.length = this.hoppers.length = this.flocks.length = 0;
    const vec = (a: number[]): Vector3 => new Vector3().fromArray(a).normalize();
    for (const f of saved.flocks) this.addFlock(vec(f.home), f.moths.map(vec), () => 1);
    for (const h of saved.hoppers) this.addHopper(vec(h.dir), vec(h.home), 1);
  }

  private addFlock(home: Vector3, dirs: Vector3[], emerged: (i: number) => number): void {
    this.flocks.push(home);
    dirs.forEach((dir, i) => {
      const e = emerged(i);
      this.moths.push({
        id: this.nextId++,
        dir,
        velocity: new Vector3(),
        altitude: e >= 1 ? CRUISE : 0,
        home,
        target: null,
        feeding: 0,
        pollen: null,
        emerged: e,
        last: null,
        wander: dir.clone(),
      });
    });
  }

  private addHopper(dir: Vector3, home: Vector3, emerged: number): void {
    this.hoppers.push({
      id: this.nextId++,
      dir,
      heading: tangentOf(dir, new Vector3()),
      from: dir.clone(),
      to: dir.clone(),
      hop: 1,
      rest: emerged >= 1 ? 0.5 : EMERGE,
      home,
      target: null,
      seed: null,
      goal: null,
      tries: 0,
      emerged,
    });
  }

  /** the first of a random sample of plants that passes `test` */
  private findPlant(test: (p: Plant) => boolean): Plant | null {
    const plants = this.garden.plants;
    if (plants.length === 0) return null;
    const start = this.rng.int(plants.length);
    const step = Math.max(1, Math.floor(plants.length / CANDIDATES));
    for (let k = 0; k < Math.min(CANDIDATES, plants.length); k++) {
      const p = plants[(start + k * step) % plants.length] as Plant;
      if (test(p)) return p;
    }
    return null;
  }

  private updateMoth(m: Moth, dt: number): void {
    if (m.emerged < 1) {
      m.emerged += dt / EMERGE;
      m.altitude = Math.max(0, m.emerged) * CRUISE;
      return;
    }
    if (m.feeding > 0) {
      const p = m.target as Plant;
      m.feeding -= dt;
      m.velocity.multiplyScalar(Math.max(0, 1 - dt * 4));
      if (m.feeding <= 0 || p.phase !== 'flowering') this.feed(m, p);
      return;
    }
    if (m.target?.phase !== 'flowering') m.target = this.chooseFlower(m);
    let goal: Vector3;
    let altitude = CRUISE;
    if (m.target) {
      goal = m.target.dir;
    } else {
      if (this.metres(m.dir, m.wander) < 1.5) m.wander = this.offset(m.home, this.rng.range(0, FORAGE_RANGE * 0.6));
      goal = m.wander;
    }
    const dist = this.metres(m.dir, goal);
    if (m.target && dist < 3) altitude = flowerHeight(m.target);
    // fly towards the goal, easing off as it gets close
    const desired = towards(m.dir, goal, _desired).multiplyScalar(MOTH_SPEED * Math.min(1, dist / 2 + 0.2));
    m.velocity.lerp(desired, Math.min(1, dt * 3));
    this.move(m.dir, m.velocity, dt);
    m.altitude += (altitude - m.altitude) * Math.min(1, dt * 2);
    if (m.target && dist < 0.4) m.feeding = this.rng.range(2, 4);
  }

  /** leaves pollen from the last flower and takes this one's */
  private feed(m: Moth, p: Plant): void {
    m.feeding = 0;
    // a flower that's already been pollinated, by hand or by moth, keeps its cross
    if (m.pollen && p.pollen === null && this.garden.pollinate(p, m.pollen)) this.pollinated++;
    if (p.phase === 'flowering') m.pollen = p.genome;
    m.last = p;
    m.target = null;
  }

  /** a flower near home, favouring nectar */
  private chooseFlower(m: Moth): Plant | null {
    const flowers: Plant[] = [];
    let total = 0;
    for (const p of this.garden.near(this.planet.surfacePoint(m.home, _p), FORAGE_RANGE)) {
      if (p.phase !== 'flowering' || p === m.last || p.genome.nectar <= 0) continue;
      flowers.push(p);
      total += p.genome.nectar;
    }
    let pick = this.rng.range(0, total);
    for (const p of flowers) {
      pick -= p.genome.nectar;
      if (pick <= 0) return p;
    }
    return flowers.at(-1) ?? null;
  }

  private updateHopper(h: Hopper, dt: number): void {
    if (h.emerged < 1) h.emerged = Math.min(1, h.emerged + dt / EMERGE);
    if (h.hop < 1) {
      h.hop = Math.min(1, h.hop + dt / HOP_TIME);
      h.dir.lerpVectors(h.from, h.to, h.hop).normalize();
      if (h.hop === 1) this.land(h);
      return;
    }
    h.rest -= dt;
    if (h.rest <= 0) this.startHop(h);
  }

  private land(h: Hopper): void {
    h.rest = this.rng.range(0.15, 0.5);
    if (h.seed && h.goal && this.metres(h.dir, h.goal) < 1) {
      if (this.garden.sow(h.seed, h.dir)) {
        this.sown++;
        h.seed = null;
        h.goal = null;
      } else if (++h.tries > 6) {
        h.seed = null;
        h.goal = null;
      } else {
        h.goal = this.offset(h.goal, this.rng.range(2, 4));
      }
      h.rest += 0.6;
      return;
    }
    const p = h.target;
    if (!h.seed && p && this.metres(h.dir, p.dir) < p.footprint + 0.8) {
      h.target = null;
      h.seed = this.garden.takeSeed(p);
      if (!h.seed) return;
      h.goal = this.offset(p.dir, this.rng.range(...CARRY));
      h.tries = 0;
      h.rest += 0.6;
    }
  }

  private startHop(h: Hopper): void {
    if (!h.seed) {
      if (h.target?.phase !== 'seeding' || h.target.seeds === 0) h.target = this.findSeeds(h);
      h.goal = h.target ? h.target.dir : null;
    }
    const goal = h.goal ?? this.offset(h.home, this.rng.range(0, SEEK_RANGE * 0.5));
    const dist = this.metres(h.dir, goal);
    const length = Math.min(HOP_LENGTH, dist);
    towards(h.dir, goal, h.heading).applyAxisAngle(h.dir, this.rng.range(-0.3, 0.3));
    h.from.copy(h.dir);
    h.to.copy(h.dir).addScaledVector(h.heading, length / this.planet.radius).normalize();
    h.hop = 0;
  }

  private findSeeds(h: Hopper): Plant | null {
    let best: Plant | null = null;
    let bestDist = Infinity;
    for (const p of this.garden.near(this.planet.surfacePoint(h.home, _p), SEEK_RANGE)) {
      if (p.phase !== 'seeding' || p.seeds === 0) continue;
      const d = this.metres(h.dir, p.dir);
      if (d < bestDist) {
        best = p;
        bestDist = d;
      }
    }
    return best;
  }

  /** steps `dir` along the surface and keeps `velocity` tangent */
  private move(dir: Vector3, velocity: Vector3, dt: number): void {
    dir.addScaledVector(velocity, dt / this.planet.radius).normalize();
    velocity.addScaledVector(dir, -velocity.dot(dir));
  }

  /** a random direction `metres` away from `dir` */
  private offset(dir: Vector3, metres: number): Vector3 {
    const t = tangentOf(dir, _t).applyAxisAngle(dir, this.rng.range(0, Math.PI * 2));
    return dir.clone().addScaledVector(t, metres / this.planet.radius).normalize();
  }

  private metres(a: Vector3, b: Vector3): number {
    return a.distanceTo(b) * this.planet.radius;
  }
}

/** how high above the ground a moth feeds at this plant's flowers */
export function flowerHeight(p: Plant): number {
  return p.height * 0.9 + 0.25;
}

/** unit tangent at `from` pointing towards `to` */
function towards(from: Vector3, to: Vector3, out: Vector3): Vector3 {
  out.copy(to).addScaledVector(from, -from.dot(to));
  return out.lengthSq() > 1e-12 ? out.normalize() : tangentOf(from, out);
}

const _p = new Vector3();
const _t = new Vector3();
const _desired = new Vector3();
