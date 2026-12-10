import { Vector3 } from 'three';
import type { Plant } from './garden';

/** about one sample every 2.5 m on a 75 m planet */
const SAMPLES = 12000;
const CELL = 5;
/** how fast ground comes alive under a plant, in life per second */
const RATE = 1 / 30;
/** recomputing once a second is plenty for something this slow */
const INTERVAL = 1;
/** life above this counts as covered */
const ALIVE = 0.5;

/** how far around itself a plant brings the ground to life, in metres */
export function lifeReach(p: Plant): number {
  return (1.2 + p.height * 0.6) * (0.3 + 0.7 * p.growth);
}

/**
 * How alive the ground is, from 0 (dust) to 1 (moss), sampled at points
 * spread evenly over the planet. Plants raise it around them and it never
 * falls, because plants never die. It's what tints the ground and what
 * coverage is measured on.
 */
export class LifeField {
  readonly dirs: Vector3[] = [];
  readonly life = new Float32Array(SAMPLES);
  /** bumped whenever life changes, so views know to redraw */
  version = 0;
  /** share of the planet that's alive */
  coverage = 0;
  private readonly grid = new Map<string, number[]>();
  private elapsed = 0;

  constructor(private readonly radius: number) {
    // a Fibonacci sphere spaces points evenly
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < SAMPLES; i++) {
      const y = 1 - ((i + 0.5) / SAMPLES) * 2;
      const r = Math.sqrt(1 - y * y);
      const dir = new Vector3(Math.cos(golden * i) * r, y, Math.sin(golden * i) * r);
      this.dirs.push(dir);
      const key = this.key(dir);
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
    let changed = false;
    for (const p of plants) {
      const reach = lifeReach(p);
      for (const i of this.near(p.dir, reach)) {
        const d = (this.dirs[i] as Vector3).distanceTo(p.dir) * this.radius;
        const target = 1 - (d / reach) ** 2;
        const life = this.life[i] as number;
        if (target > life) {
          this.life[i] = Math.min(target, life + step);
          changed = true;
        }
      }
    }
    if (!changed) return;
    this.version++;
    let alive = 0;
    for (const l of this.life) if (l > ALIVE) alive++;
    this.coverage = alive / SAMPLES;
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

  /** samples within `reach` metres of `dir` (reach at most one cell) */
  private *near(dir: Vector3, reach: number): Generator<number> {
    const r = reach / this.radius;
    const cx = Math.floor((dir.x * this.radius) / CELL);
    const cy = Math.floor((dir.y * this.radius) / CELL);
    const cz = Math.floor((dir.z * this.radius) / CELL);
    for (let x = cx - 1; x <= cx + 1; x++) {
      for (let y = cy - 1; y <= cy + 1; y++) {
        for (let z = cz - 1; z <= cz + 1; z++) {
          for (const i of this.grid.get(`${x},${y},${z}`) ?? []) {
            if ((this.dirs[i] as Vector3).distanceTo(dir) <= r) yield i;
          }
        }
      }
    }
  }

  private key(dir: Vector3): string {
    const s = this.radius / CELL;
    return `${Math.floor(dir.x * s)},${Math.floor(dir.y * s)},${Math.floor(dir.z * s)}`;
  }
}
