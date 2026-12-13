import { Vector3 } from 'three';
import type { Rng } from '../core/Seed';
import { blend, compatible, crossover, decodeGenome, encodeGenome, heightFromTrait, mutate, type Genome } from './genome';
import type { Seed } from './library';
import { tangentOf, type Planet } from './planet';
import type { Taxonomy } from './species';

export type Phase = 'growing' | 'resting' | 'flowering' | 'seeding';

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
}

export interface PlantSave {
  species: number;
  genome: number[];
  dir: number[];
  growth: number;
  phase: Phase;
  phaseTime: number;
  seeds: number;
  dropTimer: number;
  pollen: number[] | null;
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
const MUTATION = 0.02;
/** nothing takes root on ground steeper than this, as rise over run, which keeps the basin's walls bare */
const MAX_GRADE = 1.5;
/**
 * How far each self-sown generation is pulled back towards its species'
 * leader. Without it, mutations random-walk lineages into new species
 * with no help from the player.
 */
const STABILISING = 0.25;

/** How long each part of the life cycle lasts, in seconds at normal speed. */
export function timings(g: Genome): { mature: number; rest: number; flower: number; seed: number } {
  const slow = 1 - g.growthRate;
  return { mature: 70 + slow * 200, rest: 22 + slow * 45, flower: 40, seed: 30 };
}

/** how many seeds a plant sets each time it flowers */
export function seedsPerHead(g: Genome): number {
  return 1 + Math.round(g.seedCount * 4);
}

/** a seed of seed parent `a` fertilised with pollen parent `b` */
export function hybrid(a: Genome, b: Genome, rng: Rng): Genome {
  return mutate(crossover(a, b, rng), rng, MUTATION);
}

export function spreadRadius(g: Genome): number {
  return 2 + g.spread * 6;
}

export function footprintOf(g: Genome): number {
  return 0.3 + heightFromTrait(g.height) * 0.22;
}

/**
 * Every plant on the planet and its life cycle. Mature plants loop through
 * resting, flowering and seeding. While seeding they drop seeds nearby one
 * at a time, so harvesting early gets you more and leaving them lets the
 * plant spread by itself.
 */
export class Garden {
  readonly plants: Plant[] = [];
  private readonly grid = new Map<string, Plant[]>();

  constructor(
    private readonly planet: Planet,
    private readonly rng: Rng,
    private readonly taxonomy: Taxonomy,
  ) {}

  /** why a seed can't go here, or null if it can */
  blocked(dir: Vector3, genome: Genome): string | null {
    if (this.plants.length >= MAX_PLANTS) return 'The planet is full';
    if (this.planet.rockiness(dir) > 0.45) return 'Too rocky';
    if (this.planet.grade(dir) > MAX_GRADE) return 'Too steep';
    const foot = footprintOf(genome);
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
    }));
  }

  load(saved: PlantSave[]): void {
    this.plants.length = 0;
    this.grid.clear();
    for (const s of saved) {
      const p = this.add({ species: s.species, genome: decodeGenome(s.genome) }, new Vector3().fromArray(s.dir));
      p.growth = s.growth;
      p.phase = s.phase;
      p.phaseTime = s.phaseTime;
      p.seeds = s.seeds;
      p.dropTimer = s.dropTimer;
      p.pollen = s.pollen && decodeGenome(s.pollen);
    }
  }

  private add(seed: Seed, dir: Vector3): Plant {
    const footprint = footprintOf(seed.genome);
    const p: Plant = {
      id: this.plants.length,
      species: seed.species,
      genome: seed.genome,
      dir: dir.clone().normalize(),
      position: this.planet.surfacePoint(dir.clone().normalize()),
      footprint,
      height: heightFromTrait(seed.genome.height),
      growth: 0,
      phase: 'growing',
      phaseTime: 0,
      seeds: 0,
      crowding: 0,
      boost: 1,
      dropTimer: 0,
      pollen: null,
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
    const pos = this.planet.surfacePoint(dir, _p);
    let neighbors = 0;
    for (const _ of this.near(pos, KIN_RADIUS)) if (++neighbors >= MAX_NEIGHBORS) return null;
    return this.plant(seed, dir);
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
    for (let i = 0; i < count; i++) {
      const p = this.plants[i] as Plant;
      const t = timings(p.genome);
      const step = dt * p.boost;
      p.boost = 1;
      if (p.phase === 'growing') {
        p.growth = Math.min(1, p.growth + step / (t.mature * (1 + p.crowding * 0.25)));
        if (p.growth >= 1) this.enter(p, 'resting');
        continue;
      }
      p.phaseTime += step;
      if (p.phase === 'resting' && p.phaseTime > t.rest) this.enter(p, 'flowering');
      else if (p.phase === 'flowering' && p.phaseTime > t.flower) {
        this.enter(p, 'seeding');
        p.seeds = seedsPerHead(p.genome);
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
    return timings(p.genome).seed / (2 + Math.round(p.genome.seedCount * 4));
  }

  /** scatter one seed somewhere within the plant's spread radius */
  private drop(p: Plant): void {
    const seed = this.offspring(p);
    const dist = this.rng.range(p.footprint * 2, spreadRadius(p.genome));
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
    if (kin >= MAX_KIN) return;
    this.sow(seed, _d);
  }

  /** a hybrid if the plant was pollinated, otherwise a near-copy of its parent */
  private offspring(p: Plant): Seed {
    let genome: Genome;
    if (p.pollen) {
      genome = hybrid(p.genome, p.pollen, this.rng);
    } else {
      const leader = this.taxonomy.species[p.species]?.genome ?? p.genome;
      genome = mutate(blend(p.genome, leader, STABILISING), this.rng, MUTATION);
    }
    return { species: this.taxonomy.classify(genome).id, genome };
  }
}

function cellKey(p: Vector3): string {
  return `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)},${Math.floor(p.z / CELL)}`;
}

const _p = new Vector3();
const _d = new Vector3();
const _t1 = new Vector3();
const _t2 = new Vector3();
