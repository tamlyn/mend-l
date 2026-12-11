import { Vector3 } from 'three';
import { fbm3 } from '../core/NoiseJS';
import { Rng, hashString } from '../core/Seed';

interface Crater {
  center: Vector3;
  /** angular radius in radians */
  size: number;
  depth: number;
}

/** upper bound on how far terrain rises above the nominal radius */
const MAX_ELEVATION = 8;

export interface Rock {
  dir: Vector3;
  /** footprint radius in metres, also used for collision */
  radius: number;
  seed: number;
}

/**
 * The planet's shape: a sphere displaced by noise, craters and rocky
 * outcrops. Height is a pure function of direction so the mesh, the robot
 * and later the simulation all agree without raycasting.
 */
export class Planet {
  readonly radius: number;
  readonly rocks: Rock[];
  private readonly seed: number;
  private readonly craters: Crater[];

  constructor(seed: number, radius = 50) {
    this.seed = seed;
    this.radius = radius;
    const rng = new Rng(seed ^ hashString('planet'));
    this.craters = [];
    for (let i = 0; i < 7; i++) {
      this.craters.push({
        center: randomDir(rng),
        size: rng.range(0.08, 0.22),
        depth: rng.range(1.5, 3.5),
      });
    }
    // about one rock per 1000 m² of surface
    this.rocks = this.scatterRocks(rng, Math.round((4 * Math.PI * radius * radius) / 1000));
  }

  /** distance from the planet's centre to the ground along unit vector `dir` */
  surfaceRadius(dir: Vector3): number {
    return this.radius + this.elevation(dir);
  }

  /** point on the ground along unit vector `dir` */
  surfacePoint(dir: Vector3, out = new Vector3()): Vector3 {
    return out.copy(dir).multiplyScalar(this.surfaceRadius(dir));
  }

  /** ground normal by finite differences across the surface */
  surfaceNormal(dir: Vector3, out = new Vector3()): Vector3 {
    const e = 0.4 / this.radius;
    const t1 = tangentOf(dir, _t1);
    const t2 = _t2.crossVectors(dir, t1);
    const p0 = this.surfacePoint(dir, _p0);
    const px = this.surfacePoint(_d.copy(dir).addScaledVector(t1, e).normalize(), _p1);
    const py = this.surfacePoint(_d.copy(dir).addScaledVector(t2, e).normalize(), _p2);
    out.crossVectors(px.sub(p0), py.sub(p0)).normalize();
    return out.dot(dir) < 0 ? out.negate() : out;
  }

  /**
   * Where a ray first hits the ground, or null if it misses. Jumps to the
   * highest possible terrain shell, then marches and refines.
   */
  raycast(origin: Vector3, direction: Vector3, out = new Vector3()): Vector3 | null {
    const shell = this.radius + MAX_ELEVATION;
    const b = origin.dot(direction);
    const c = origin.lengthSq() - shell * shell;
    const disc = b * b - c;
    if (disc < 0) return null;
    let t = Math.max(0, -b - Math.sqrt(disc));
    const end = -b + Math.sqrt(disc);
    const above = (d: number): boolean => {
      _r.copy(origin).addScaledVector(direction, d);
      return _r.length() > this.surfaceRadius(_d.copy(_r).normalize());
    };
    const step = 0.4;
    while (t < end) {
      if (!above(t + step)) {
        let lo = t;
        let hi = t + step;
        for (let i = 0; i < 10; i++) {
          const mid = (lo + hi) / 2;
          if (above(mid)) lo = mid;
          else hi = mid;
        }
        return out.copy(origin).addScaledVector(direction, hi);
      }
      t += step;
    }
    return null;
  }

  /** the flattest open spot within a few metres of `near` */
  flatSpot(near: Vector3, rng: Rng): Vector3 {
    let best = near.clone().normalize();
    let bestScore = Infinity;
    const t1 = tangentOf(best, new Vector3());
    const t2 = new Vector3().crossVectors(best, t1);
    const d = new Vector3();
    const n = new Vector3();
    for (let i = 0; i < 200; i++) {
      const spread = (rng.range(0, 25) / this.radius);
      const a = rng.range(0, Math.PI * 2);
      d.copy(near).normalize().addScaledVector(t1, Math.cos(a) * spread).addScaledVector(t2, Math.sin(a) * spread).normalize();
      const slope = 1 - this.surfaceNormal(d, n).dot(d);
      const rocky = this.rocks.some((r) => r.dir.distanceTo(d) * this.radius < r.radius + 3);
      const score = slope + this.rockiness(d) + (rocky ? 1 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = d.clone();
      }
    }
    return best;
  }

  /** 0 for open ground, rising to 1 on rocky outcrops; used for colouring */
  rockiness(dir: Vector3): number {
    const n = fbm3(dir.x * 2.2 + 11, dir.y * 2.2, dir.z * 2.2, this.seed + 3, 4);
    return smoothstep(0.18, 0.4, n);
  }

  private elevation(dir: Vector3): number {
    const s = this.seed;
    let h = fbm3(dir.x * 1.7, dir.y * 1.7, dir.z * 1.7, s, 4) * 2.4;
    h += fbm3(dir.x * 6, dir.y * 6, dir.z * 6, s + 1, 3) * 0.3;
    h += this.rockiness(dir) * 3;
    for (const c of this.craters) {
      const a = Math.acos(Math.min(1, dir.dot(c.center))) / c.size;
      if (a < 1) h -= c.depth * (1 - a * a);
      h += c.depth * 0.45 * Math.exp(-((a - 1) * (a - 1)) / 0.04);
    }
    return h;
  }

  private scatterRocks(rng: Rng, count: number): Rock[] {
    const rocks: Rock[] = [];
    let attempts = 0;
    while (rocks.length < count && attempts < count * 20) {
      attempts++;
      const dir = randomDir(rng);
      // cluster on and around the outcrops, sparse elsewhere
      if (!rng.chance(0.15 + this.rockiness(dir) * 0.85)) continue;
      const radius = rng.range(0.4, 1.6) * (rng.chance(0.15) ? 1.8 : 1);
      if (rocks.some((r) => r.dir.distanceTo(dir) * this.radius < r.radius + radius + 1)) continue;
      rocks.push({ dir, radius, seed: rng.u32() });
    }
    return rocks;
  }
}

export function randomDir(rng: Rng): Vector3 {
  const z = rng.range(-1, 1);
  const a = rng.range(0, Math.PI * 2);
  const r = Math.sqrt(1 - z * z);
  return new Vector3(r * Math.cos(a), r * Math.sin(a), z);
}

/** any unit vector perpendicular to unit vector `n` */
export function tangentOf(n: Vector3, out = new Vector3()): Vector3 {
  const ref = Math.abs(n.y) < 0.9 ? _up : _right;
  return out.crossVectors(ref, n).normalize();
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

const _up = new Vector3(0, 1, 0);
const _right = new Vector3(1, 0, 0);
const _t1 = new Vector3();
const _t2 = new Vector3();
const _p0 = new Vector3();
const _p1 = new Vector3();
const _p2 = new Vector3();
const _d = new Vector3();
const _r = new Vector3();
