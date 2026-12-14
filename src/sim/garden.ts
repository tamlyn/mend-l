import { Vector3 } from 'three';
import type { Rng } from '../core/Seed';
import { harshest, mastery, shortfall, type Climate, type Condition, type Conditions } from './climate';
import { compatible, cross, decodeGenome, encodeGenome, heightFromTrait, type Genome, type Traits } from './genome';
import type { Seed } from './library';
import { tangentOf, type Planet } from './planet';
import type { Taxonomy } from './species';

/** a plant that has died has left the garden; animals that had it in mind let it go */
export type Phase = 'growing' | 'resting' | 'flowering' | 'seeding' | 'dead';

export interface Plant {
  readonly id: number;
  readonly species: number;
  readonly genome: Genome;
  /** unit vector from the planet's centre */
  readonly dir: Vector3;
  /** ground point the plant stands on */
  readonly position: Vector3;
  /** radius of ground it claims, in metres */
  readonly footprint: number;
  readonly height: number;
  /** 0 when planted, 1 when mature */
  growth: number;
  phase: Phase;
  /** seconds spent in the current phase (after maturity) */
  phaseTime: number;
  /** seeds ready to harvest or drop */
  seeds: number;
  /** neighbours close enough to slow its growth */
  crowding: number;
  /** growth-rate multiplier for this tick, set by the grow beam */
  boost: number;
  /** seconds until the next seed drops, while seeding */
  dropTimer: number;
  /** the other parent of this cycle's seeds, if it's been pollinated */
  pollen: Genome | null;
  /** how far short it falls of what its place asks; see `shortfall` */
  readonly stress: number;
  /** the condition it copes with least, if it falls short */
  readonly harshest: Condition | null;
  /** how much faster it lives and further it spreads, for having a harsh place to itself */
  readonly vigour: number;
  /** from 1, falling to 0 as it withers, when it dies */
  health: number;
}

export interface PlantSave {
  species: number;
  genome: string;
  dir: number[];
  growth: number;
  phase: Phase;
  phaseTime: number;
  seeds: number;
  dropTimer: number;
  pollen: string | null;
  health: number;
}

export const MAX_PLANTS = 16000;
const CELL = 5;
/** chance a dropped seed takes root */
const GERMINATION = 0.5;
/** a dropped seed fails with this many of its own species within KIN_RADIUS */
const MAX_KIN = 2;
const KIN_RADIUS = 4;
/**
 * A seed sown by nature fails with this many plants of any species within
 * KIN_RADIUS, so wild spread pushes outwards rather than packing ground
 * that's already alive. The player can still plant densely by hand.
 */
const MAX_NEIGHBORS = 4;
/** nothing takes root on ground steeper than this, as rise over run, which keeps the basin's walls bare */
const MAX_GRADE = 1.5;
/** a plant this far short of what its place asks, or less, does as well as on mild ground */
export const COPES = 0.1;
/**
 * Further short than this, a plant withers and dies. Between COPES and this
 * it struggles: it grows slowly, never flowers and doesn't bring the ground
 * to life.
 */
export const WITHERS = 0.3;
/** seconds a plant takes to wither away when it's a whole step short of its place */
const WITHER_TIME = 30;
/** how much faster a plant that has mastered a harsh place lives, and how much further it spreads */
const THRIVING = 0.6;

/** How long each part of the life cycle lasts, in seconds at normal speed. */
export function timings(g: Traits): { mature: number; rest: number; flower: number; seed: number } {
  const slow = 1 - g.growthRate;
  return { mature: 70 + slow * 200, rest: 22 + slow * 45, flower: 40, seed: 30 };
}

/** how many seeds a plant sets each time it flowers, for its seed count trait */
export function seedsPerHead(seedCount: number): number {
  return 1 + Math.round(seedCount * 4);
}

/** how far a plant drops its seeds on mild ground, in metres, for its spread trait */
export function spreadRadius(spread: number): number {
  return 2 + spread * 6;
}

export function footprintOf(g: Traits): number {
  return 0.3 + heightFromTrait(g.height) * 0.22;
}

/** whether a plant this far short of its place struggles, or worse */
export function struggles(stress: number): boolean {
  return stress > COPES;
}

/** whether a plant this far short of its place withers and dies */
export function withers(stress: number): boolean {
  return stress > WITHERS;
}

/**
 * Every plant on the planet and its life cycle. Mature plants loop through
 * resting, flowering and seeding. While seeding they drop seeds nearby one
 * at a time, so harvesting early gets you more and leaving them lets the
 * plant spread by itself.
 */
export class Garden {
  readonly plants: Plant[] = [];
  /** how many plants have died, so views know to look for ones to drop */
  deaths = 0;
  private readonly grid = new Map<string, Plant[]>();
  private nextId = 0;

  constructor(
    private readonly planet: Planet,
    private readonly climate: Climate,
    private readonly rng: Rng,
    private readonly taxonomy: Taxonomy,
  ) {}

  /** why a seed can't go here, or null if it can */
  blocked(dir: Vector3, genome: Genome): string | null {
    if (this.plants.length >= MAX_PLANTS) return 'The planet is full';
    if (this.planet.rockiness(dir) > 0.45) return 'Too rocky';
    if (this.planet.grade(dir) > MAX_GRADE) return 'Too steep';
    const foot = footprintOf(genome.traits);
    const r = this.planet.radius;
    for (const o of this.planet.obstacles) {
      if (o.dir.distanceTo(dir) * r < o.radius + foot) return 'Too rocky';
    }
    const pos = this.planet.surfacePoint(dir, _p);
    for (const other of this.near(pos, foot + 1.5)) {
      if (other.position.distanceTo(pos) < (other.footprint + foot) * 0.8) return 'Too crowded';
    }
    return null;
  }

  plant(seed: Seed, dir: Vector3): Plant | null {
    return this.blocked(dir, seed.genome) ? null : this.add(seed, dir);
  }

  save(): PlantSave[] {
    return this.plants.map((p) => ({
      species: p.species,
      genome: encodeGenome(p.genome),
      dir: p.dir.toArray().map((v) => Math.round(v * 1e6) / 1e6),
      growth: p.growth,
      phase: p.phase,
      phaseTime: p.phaseTime,
      seeds: p.seeds,
      dropTimer: p.dropTimer,
      pollen: p.pollen && encodeGenome(p.pollen),
      health: p.health,
    }));
  }

  load(saved: PlantSave[]): void {
    this.plants.length = 0;
    this.grid.clear();
    this.nextId = 0;
    for (const s of saved) {
      const p = this.add({ species: s.species, genome: decodeGenome(s.genome) }, new Vector3().fromArray(s.dir));
      p.growth = s.growth;
      p.phase = s.phase;
      p.phaseTime = s.phaseTime;
      p.seeds = s.seeds;
      p.dropTimer = s.dropTimer;
      p.pollen = s.pollen ? decodeGenome(s.pollen) : null;
      p.health = s.health;
    }
  }

  /** how a plant with these traits would do at `dir` */
  prospects(traits: Traits, dir: Vector3): { stress: number; harshest: Condition | null; vigour: number } {
    const c = this.climate.at(dir, _c);
    const stress = shortfall(traits, c);
    return { stress, harshest: harshest(traits, c), vigour: struggles(stress) ? 1 : 1 + THRIVING * mastery(traits, c) };
  }

  private add(seed: Seed, dir: Vector3): Plant {
    const { traits } = seed.genome;
    const footprint = footprintOf(traits);
    const unit = dir.clone().normalize();
    const p: Plant = {
      id: this.nextId++,
      species: seed.species,
      genome: seed.genome,
      dir: unit,
      position: this.planet.surfacePoint(unit),
      footprint,
      height: heightFromTrait(traits.height),
      growth: 0,
      phase: 'growing',
      phaseTime: 0,
      seeds: 0,
      crowding: 0,
      boost: 1,
      dropTimer: 0,
      pollen: null,
      ...this.prospects(traits, unit),
      health: 1,
    };
    for (const other of this.near(p.position, CELL - 0.1)) {
      if (other.position.distanceTo(p.position) < (other.footprint + footprint) * 1.6) {
        other.crowding++;
        p.crowding++;
      }
    }
    this.plants.push(p);
    const key = cellKey(p.position);
    const cell = this.grid.get(key) ?? [];
    cell.push(p);
    this.grid.set(key, cell);
    return p;
  }

  /**
   * Sow a seed the way nature does, which fails on ground that's already
   * crowded. Returns the new plant, or null.
   */
  sow(seed: Seed, dir: Vector3): Plant | null {
    return this.sowable(dir, seed.genome) ? this.add(seed, dir) : null;
  }

  private sowable(dir: Vector3, genome: Genome): boolean {
    const pos = this.planet.surfacePoint(dir, _p);
    let neighbors = 0;
    for (const _ of this.near(pos, KIN_RADIUS)) if (++neighbors >= MAX_NEIGHBORS) return false;
    return this.blocked(dir, genome) === null;
  }

  /** take a seeding plant's seeds and start its cycle again */
  harvest(p: Plant): Seed[] {
    if (p.phase !== 'seeding' || p.seeds === 0) return [];
    const seeds = Array.from({ length: p.seeds }, () => this.offspring(p));
    p.seeds = 0;
    this.enter(p, 'resting');
    return seeds;
  }

  /** one seed from a seeding plant, as an animal would take it */
  takeSeed(p: Plant): Seed | null {
    if (p.phase !== 'seeding' || p.seeds === 0) return null;
    p.seeds--;
    return this.offspring(p);
  }

  /** why `pollen` can't fertilise this plant, or null if it can */
  unpollinatable(p: Plant, pollen: Genome): string | null {
    if (p.phase !== 'flowering') return 'Not in flower';
    if (!compatible(p.genome, pollen)) return 'Too different to cross';
    return null;
  }

  /** this cycle's seeds will be crosses with `pollen` */
  pollinate(p: Plant, pollen: Genome): boolean {
    if (this.unpollinatable(p, pollen)) return false;
    p.pollen = pollen;
    return true;
  }

  update(dt: number): void {
    // plants added this tick wait for the next one
    const count = this.plants.length;
    let died: Plant[] | null = null;
    for (let i = 0; i < count; i++) {
      const p = this.plants[i] as Plant;
      if (withers(p.stress)) {
        p.health -= (dt * p.stress) / WITHER_TIME;
        if (p.health <= 0) (died ??= []).push(p);
      }
      const t = timings(p.genome.traits);
      const step = dt * p.boost * pace(p);
      p.boost = 1;
      if (p.phase === 'growing') {
        p.growth = Math.min(1, p.growth + step / (t.mature * (1 + p.crowding * 0.25)));
        if (p.growth >= 1) this.enter(p, 'resting');
        continue;
      }
      p.phaseTime += step;
      if (p.phase === 'resting' && p.phaseTime > t.rest && !struggles(p.stress)) this.enter(p, 'flowering');
      else if (p.phase === 'flowering' && p.phaseTime > t.flower) {
        this.enter(p, 'seeding');
        p.seeds = seedsPerHead(p.genome.traits.seedCount);
        p.dropTimer = this.dropInterval(p);
      } else if (p.phase === 'seeding') {
        p.dropTimer -= step;
        while (p.dropTimer <= 0 && p.seeds > 0) {
          p.seeds--;
          this.drop(p);
          p.dropTimer += this.dropInterval(p);
        }
        if (p.phaseTime > t.seed) {
          p.seeds = 0;
          this.enter(p, 'resting');
        }
      }
    }
    if (died) for (const p of died) this.remove(p);
  }

  private remove(p: Plant): void {
    this.plants.splice(this.plants.indexOf(p), 1);
    const cell = this.grid.get(cellKey(p.position));
    cell?.splice(cell.indexOf(p), 1);
    for (const other of this.near(p.position, CELL - 0.1)) {
      if (other.position.distanceTo(p.position) < (other.footprint + p.footprint) * 1.6) other.crowding--;
    }
    p.phase = 'dead';
    p.seeds = 0;
    p.pollen = null;
    this.deaths++;
  }

  /** plants whose centre is within `radius` of `pos` */
  *near(pos: Vector3, radius: number): Generator<Plant> {
    const n = Math.ceil(radius / CELL);
    const cx = Math.floor(pos.x / CELL);
    const cy = Math.floor(pos.y / CELL);
    const cz = Math.floor(pos.z / CELL);
    for (let x = cx - n; x <= cx + n; x++) {
      for (let y = cy - n; y <= cy + n; y++) {
        for (let z = cz - n; z <= cz + n; z++) {
          for (const p of this.grid.get(`${x},${y},${z}`) ?? []) {
            if (p.position.distanceTo(pos) <= radius) yield p;
          }
        }
      }
    }
  }

  private enter(p: Plant, phase: Phase): void {
    p.phase = phase;
    p.phaseTime = 0;
    if (phase === 'resting') p.pollen = null;
  }

  private dropInterval(p: Plant): number {
    return timings(p.genome.traits).seed / (2 + Math.round(p.genome.traits.seedCount * 4));
  }

  /** scatter one seed somewhere within the plant's spread radius */
  private drop(p: Plant): void {
    const dist = this.rng.range(p.footprint * 2, spreadRadius(p.genome.traits.spread) * p.vigour);
    const t1 = tangentOf(p.dir, _t1);
    const t2 = _t2.crossVectors(p.dir, t1);
    const a = this.rng.range(0, Math.PI * 2);
    const r = this.planet.radius;
    _d.copy(p.dir)
      .addScaledVector(t1, (Math.cos(a) * dist) / r)
      .addScaledVector(t2, (Math.sin(a) * dist) / r)
      .normalize();
    if (!this.rng.chance(GERMINATION)) return;
    // a species thins itself out, leaving gaps for the player to fill
    const pos = this.planet.surfacePoint(_d, _p);
    let kin = 0;
    for (const other of this.near(pos, KIN_RADIUS)) if (other.species === p.species) kin++;
    // a seedling's genes cost something to work out, so only for seeds that can grow, judged by the parent's size
    if (kin >= MAX_KIN || !this.sowable(_d, p.genome)) return;
    this.add(this.offspring(p), _d);
  }

  /** a cross if the plant was pollinated, otherwise it pollinates itself */
  private offspring(p: Plant): Seed {
    const genome = cross(p.genome, p.pollen ?? p.genome, this.rng);
    return { species: this.taxonomy.classify(genome).id, genome };
  }
}

/** how fast a plant lives for how well it suits its place */
function pace(p: Plant): number {
  return struggles(p.stress) ? Math.max(0.2, 1 - p.stress * 2) : p.vigour;
}

function cellKey(p: Vector3): string {
  return `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)},${Math.floor(p.z / CELL)}`;
}

const _c: Conditions = { dry: 0, hot: 0, frost: 0, thin: 0 };
const _p = new Vector3();
const _d = new Vector3();
const _t1 = new Vector3();
const _t2 = new Vector3();
