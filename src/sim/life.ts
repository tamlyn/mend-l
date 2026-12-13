import { Vector3 } from 'three';
import type { Plant } from './garden';
import type { Planet } from './planet';

/** square metres of surface per sample, so about one every 2.4 m */
const AREA_PER_SAMPLE = 6;
const CELL = 5;
/** how fast ground comes alive under a plant, in life per second */
const RATE = 1 / 30;
/** recomputing once a second is plenty for something this slow */
const INTERVAL = 1;
/** life above this counts as covered */
const ALIVE = 0.5;

/**
 * How far around itself a plant brings the ground to life, in metres. Only
 * mature plants do, so moss spreads a generation behind the plants.
 */
export function lifeReach(p: Plant): number {
  return p.growth < 1 ? 0 : 2 + p.height * 0.8;
}

/**
 * How alive the ground is, from 0 (dust) to 1 (moss), sampled at points
 * spread evenly over the planet. Plants raise it around them and it never
 * falls, because plants never die. It's what tints the ground and what
 * coverage is measured on, so rocky ground, which takes little moss, can't
 * count as covered.
 */
export class LifeField {
  readonly dirs: Vector3[] = [];
  readonly life: Float32Array;
  /** the most life each sample can reach */
  readonly fertility: Float32Array;
  /** bumped whenever life changes, so views know to redraw */
  version = 0;
  /** samples that changed in the latest version */
  changed: number[] = [];
  /** share of the planet that's alive */
  coverage = 0;
  readonly radius: number;
  private readonly grid = new Map<number, number[]>();
  /** grid cells per axis, so a cell's coordinates pack into one number */
  private readonly span: number;
  /**
   * The reach at which a plant's surroundings were last fully alive. Life
   * never falls, so the plant can be skipped until it grows.
   */
  private settled = new WeakMap<Plant, number>();
  private alive = 0;
  private elapsed = 0;
  private readonly scratch: number[] = [];

  constructor(planet: Planet) {
    this.radius = planet.radius;
    const samples = Math.round((4 * Math.PI * this.radius * this.radius) / AREA_PER_SAMPLE);
    this.life = new Float32Array(samples);
    this.fertility = new Float32Array(samples);
    this.span = Math.ceil((2 * this.radius) / CELL) + 3;
    // a Fibonacci sphere spaces points evenly
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < samples; i++) {
      const y = 1 - ((i + 0.5) / samples) * 2;
      const r = Math.sqrt(1 - y * y);
      const dir = new Vector3(Math.cos(golden * i) * r, y, Math.sin(golden * i) * r);
      this.dirs.push(dir);
      this.fertility[i] = 1 - planet.rockiness(dir) * 0.7;
      const key = this.key(this.cell(dir.x), this.cell(dir.y), this.cell(dir.z));
      const cell = this.grid.get(key) ?? [];
      cell.push(i);
      this.grid.set(key, cell);
    }
  }

  update(dt: number, plants: readonly Plant[]): void {
    this.elapsed += dt;
    if (this.elapsed < INTERVAL) return;
    const step = RATE * this.elapsed;
    this.elapsed = 0;
    const changed = new Set<number>();
    for (const p of plants) {
      const reach = lifeReach(p);
      if (reach === 0 || this.settled.get(p) === reach) continue;
      let done = true;
      for (const i of this.near(p.dir, reach)) {
        const d = (this.dirs[i] as Vector3).distanceTo(p.dir) * this.radius;
        // rounded as stored, so a sample that reaches its target stays there
        const target = Math.fround((this.fertility[i] as number) * (1 - (d / reach) ** 2));
        const before = this.life[i] as number;
        if (target <= before) continue;
        const after = Math.fround(Math.min(target, before + step));
        if (after < target) done = false;
        if (before <= ALIVE && after > ALIVE) this.alive++;
        this.life[i] = after;
        changed.add(i);
      }
      if (done) this.settled.set(p, reach);
    }
    if (changed.size === 0) return;
    this.version++;
    this.changed = [...changed];
    this.coverage = this.alive / this.life.length;
  }

  load(life: Float32Array): void {
    this.life.set(life);
    this.alive = this.life.filter((l) => l > ALIVE).length;
    this.coverage = this.alive / this.life.length;
    this.settled = new WeakMap();
    // views can't patch from the previous version, so they redraw everything
    this.version += 2;
    this.changed = [];
  }

  /** how alive the ground is at `dir`, from its closest sample */
  at(dir: Vector3): number {
    return this.life[this.nearest(dir)] as number;
  }

  /** the mean life within `reach` metres of `dir` */
  around(dir: Vector3, reach: number): number {
    const near = this.near(dir, reach);
    let sum = 0;
    for (const i of near) sum += this.life[i] as number;
    return near.length ? sum / near.length : 0;
  }

  /** index of the sample closest to `dir` */
  nearest(dir: Vector3): number {
    let best = 0;
    let bestDist = Infinity;
    for (const i of this.near(dir, CELL)) {
      const d = (this.dirs[i] as Vector3).distanceToSquared(dir);
      if (d < bestDist) {
        best = i;
        bestDist = d;
      }
    }
    return best;
  }

  /** samples within `reach` metres of `dir`, in a scratch array reused between calls */
  private near(dir: Vector3, reach: number): readonly number[] {
    const out = this.scratch;
    out.length = 0;
    const r = reach / this.radius;
    const n = Math.ceil(reach / CELL);
    const cx = this.cell(dir.x);
    const cy = this.cell(dir.y);
    const cz = this.cell(dir.z);
    for (let x = cx - n; x <= cx + n; x++) {
      for (let y = cy - n; y <= cy + n; y++) {
        for (let z = cz - n; z <= cz + n; z++) {
          const cell = this.grid.get(this.key(x, y, z));
          if (!cell) continue;
          for (const i of cell) if ((this.dirs[i] as Vector3).distanceTo(dir) <= r) out.push(i);
        }
      }
    }
    return out;
  }

  private cell(unit: number): number {
    return Math.floor((unit * this.radius) / CELL);
  }

  private key(x: number, y: number, z: number): number {
    const s = this.span;
    const o = Math.floor(s / 2);
    return ((x + o) * s + (y + o)) * s + (z + o);
  }
}
