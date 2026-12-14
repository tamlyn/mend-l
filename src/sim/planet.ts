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
const MAX_ELEVATION = 10;
const MAX_CRATER_DEPTH = 3.5;

// The basin the robot crash-lands in, in metres across the surface from its
// centre. Its walls are too steep to climb, except up the landslide.
/** where the floor ends and the walls start */
const FLOOR = 48;
/** where the walls reach the top */
const RIM = 54;
/** how far below the surrounding ground the floor lies */
const BASIN_DEPTH = 12;
/** how much the planet's hills are flattened in the basin, from 0 to 1 */
const BASIN_CALM = 0.7;
/** height of the raised lip round the rim */
const LIP = 2;
/** how far beyond the rim the lip peaks, and how wide it is */
const LIP_OFFSET = 4;
const LIP_WIDTH = 6;
/** where the landslide starts to rise from the floor, and where it reaches the top */
const SLIDE_TOE = 34;
const SLIDE_TOP = 64;
/** half the landslide's width, as an angle round the basin's centre, in radians */
const SLIDE_HALF_WIDTH = 0.28;
/** the angle over which the landslide's edges blend into the walls, in radians */
const SLIDE_EDGE = 0.22;
/** how far beyond the top of the landslide the lab came down */
const LAB_OFFSET = 8;
const LAB_RADIUS = 2.4;
/**
 * The lab's growing beds, in a row off one end of it, a little towards the
 * landslide so they're in view as the robot comes up to the lab: how far
 * back towards the landslide, how far to the side the first one is, how far
 * apart they are and their radius, in metres.
 */
const BED_BACK = 2;
const BED_SIDE = 6;
const BED_SPACING = 2.7;
const BED_RADIUS = 1;
const BEDS = 3;
/** where the robot lands, back from the centre so the landslide is ahead */
const SPAWN_OFFSET = 4;

export interface Rock {
  dir: Vector3;
  /** footprint radius in metres, also used for collision */
  radius: number;
  seed: number;
}

/** something the robot can't drive through and nothing can grow on */
export interface Obstacle {
  dir: Vector3;
  radius: number;
}

export interface Basin {
  /** unit vector to the centre of the floor */
  readonly center: Vector3;
  /** radius of the flat floor, in metres across the surface */
  readonly floor: number;
  /** unit tangent at the centre, pointing up the landslide */
  readonly slide: Vector3;
  /** where the robot crash-lands, facing up the landslide */
  readonly spawn: Vector3;
  /** the lab module, just beyond the top of the landslide */
  readonly lab: Obstacle;
  /** the lab's growing beds, in a row on its far side */
  readonly beds: Obstacle[];
}

/**
 * The planet's shape: a sphere displaced by noise, craters and rocky
 * outcrops, and the deep basin where the game starts. Height is a pure
 * function of direction so the mesh, the robot and the simulation all agree
 * without raycasting.
 */
export class Planet {
  readonly radius: number;
  readonly rocks: Rock[];
  readonly basin: Basin;
  /** rocks, the lab and its beds */
  readonly obstacles: Obstacle[];
  readonly seed: number;
  private readonly craters: Crater[];
  private readonly side: Vector3;

  constructor(seed: number, radius = 100) {
    this.seed = seed;
    this.radius = radius;
    const rng = new Rng(seed ^ hashString('planet'));
    const center = new Vector3(0.15, 0.2, 1).normalize();
    const slide = tangentOf(center, new Vector3()).applyAxisAngle(center, rng.range(0, Math.PI * 2));
    this.side = new Vector3().crossVectors(center, slide);
    this.basin = {
      center,
      slide,
      floor: FLOOR,
      spawn: this.along(center, slide, -SPAWN_OFFSET),
      lab: { dir: this.along(center, slide, SLIDE_TOP + LAB_OFFSET), radius: LAB_RADIUS },
      beds: Array.from({ length: BEDS }, (_, i) => {
        const dir = this.along(center, slide, SLIDE_TOP + LAB_OFFSET - BED_BACK);
        dir.addScaledVector(this.side, (BED_SIDE + i * BED_SPACING) / radius).normalize();
        return { dir, radius: BED_RADIUS };
      }),
    };
    this.craters = [];
    while (this.craters.length < 7) {
      const crater = { center: randomDir(rng), size: rng.range(0.08, 0.22), depth: rng.range(1.5, MAX_CRATER_DEPTH) };
      // keep clear of the basin so its walls stay clean
      if (crater.center.angleTo(center) * radius < crater.size * radius + RIM + 16) continue;
      this.craters.push(crater);
    }
    // about one rock per 1000 m² of surface
    this.rocks = this.scatterRocks(rng, Math.round((4 * Math.PI * radius * radius) / 1000));
    this.obstacles = [...this.rocks, this.basin.lab, ...this.basin.beds];
  }

  /** whether `dir` is in the basin, walls and landslide included */
  inBasin(dir: Vector3): boolean {
    return this.basinDistance(dir) < RIM + 1;
  }

  /** whether `dir` is on the basin's flat floor, clear of the walls and the landslide */
  onFloor(dir: Vector3, margin = 0): boolean {
    const d = this.basinDistance(dir);
    return d < FLOOR - margin && (d < SLIDE_TOE - margin || this.slideWeight(dir) === 0);
  }

  /**
   * Whether the ground at `dir` is loose: the basin's walls and the rubble of
   * the landslide. Loose ground is only climbable once roots bind it.
   */
  loose(dir: Vector3): boolean {
    return this.inBasin(dir) && this.basinDistance(dir) > Math.min(FLOOR, SLIDE_TOE) - 2;
  }

  /** 0 off the landslide, rising to 1 on its rubble; used for colouring */
  rubble(dir: Vector3): number {
    const d = this.basinDistance(dir);
    return this.slideWeight(dir) * smoothstep(SLIDE_TOE - 6, SLIDE_TOE + 4, d) * smoothstep(SLIDE_TOP + 4, SLIDE_TOP - 4, d);
  }

  /** the ground's steepness at `dir`, as rise over run */
  grade(dir: Vector3): number {
    const c = this.surfaceNormal(dir, _n).dot(dir);
    return Math.sqrt(Math.max(0, 1 - c * c)) / c;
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
    // no outcrops in or right beside the basin
    return smoothstep(0.18, 0.4, n) * smoothstep(RIM, RIM + 20, this.basinDistance(dir));
  }

  /** how far the ground is above the nominal radius, in metres */
  elevation(dir: Vector3): number {
    const s = this.seed;
    let h = fbm3(dir.x * 1.7, dir.y * 1.7, dir.z * 1.7, s, 4) * 2.4;
    h += fbm3(dir.x * 6, dir.y * 6, dir.z * 6, s + 1, 3) * 0.3;
    // calmer in the basin, so the landslide's steepness doesn't depend on the seed
    h *= 1 - BASIN_CALM * (1 - smoothstep(RIM, RIM + 20, this.basinDistance(dir)));
    h += this.rockiness(dir) * 3;
    for (const c of this.craters) {
      const a = Math.acos(Math.min(1, dir.dot(c.center))) / c.size;
      if (a < 1) h -= c.depth * (1 - a * a);
      h += c.depth * 0.45 * Math.exp(-((a - 1) * (a - 1)) / 0.04);
    }
    return h + this.basinElevation(dir);
  }

  /**
   * How far down into a crater's bowl `dir` is, from 0 at the rim to 1 at
   * the bottom of the deepest crater, and how close it is to a crater's
   * raised rim, from 0 to 1.
   */
  craterAt(dir: Vector3): { floor: number; rim: number } {
    let floor = 0;
    let rim = 0;
    for (const c of this.craters) {
      const a = Math.acos(Math.min(1, dir.dot(c.center))) / c.size;
      if (a < 1) floor = Math.max(floor, (c.depth / MAX_CRATER_DEPTH) * (1 - a * a));
      rim = Math.max(rim, Math.exp(-((a - 1) * (a - 1)) / 0.02));
    }
    return { floor, rim };
  }

  /**
   * The basin's floor and walls. Round most of it the walls rise steeply,
   * but on the landslide the rise is spread over a long slope, gentle at the
   * foot and the top and steepest in the middle.
   */
  private basinElevation(dir: Vector3): number {
    const d = this.basinDistance(dir);
    if (d > RIM + LIP_OFFSET + LIP_WIDTH * 3) return 0;
    const slide = this.slideWeight(dir);
    const wall = smoothstep(FLOOR, RIM, d);
    const ramp = smoothstep(SLIDE_TOE, SLIDE_TOP, d);
    const rise = wall + (ramp - wall) * slide;
    const lip = LIP * Math.exp(-(((d - RIM - LIP_OFFSET) / LIP_WIDTH) ** 2)) * (1 - slide);
    // lumpy rubble, low enough not to change how steep the slope is
    const lumps = fbm3(dir.x * 30, dir.y * 30, dir.z * 30, this.seed + 7, 2) * 0.06 * this.rubble(dir);
    return -BASIN_DEPTH * (1 - rise) + lip + lumps;
  }

  /** metres across the surface from the basin's centre */
  basinDistance(dir: Vector3): number {
    return Math.acos(Math.min(1, Math.max(-1, dir.dot(this.basin.center)))) * this.radius;
  }

  /** 1 in the landslide's direction from the basin's centre, fading to 0 either side */
  private slideWeight(dir: Vector3): number {
    const x = dir.dot(this.basin.slide);
    const y = dir.dot(this.side);
    const angle = Math.abs(Math.atan2(y, x));
    return 1 - smoothstep(SLIDE_HALF_WIDTH, SLIDE_HALF_WIDTH + SLIDE_EDGE, angle);
  }

  /** the point `metres` from `from` along unit tangent `toward` */
  private along(from: Vector3, toward: Vector3, metres: number): Vector3 {
    const a = metres / this.radius;
    return from.clone().multiplyScalar(Math.cos(a)).addScaledVector(toward, Math.sin(a)).normalize();
  }

  private scatterRocks(rng: Rng, count: number): Rock[] {
    const rocks: Rock[] = [];
    let attempts = 0;
    while (rocks.length < count && attempts < count * 20) {
      attempts++;
      const dir = randomDir(rng);
      // cluster on and around the outcrops, sparse elsewhere
      if (!rng.chance(0.15 + this.rockiness(dir) * 0.85)) continue;
      // keep the walls, the landslide, the lab and the landing site clear
      if (this.inBasin(dir) && !this.onFloor(dir, 3)) continue;
      if (dir.distanceTo(this.basin.lab.dir) * this.radius < LAB_RADIUS + 6) continue;
      if (this.basin.beds.some((b) => dir.distanceTo(b.dir) * this.radius < BED_RADIUS + 4)) continue;
      if (dir.distanceTo(this.basin.spawn) * this.radius < 6) continue;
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

/** `n` unit vectors spread evenly over the sphere, on a Fibonacci spiral */
export function fibonacciSphere(n: number): Vector3[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: n }, (_, i) => {
    const y = 1 - ((i + 0.5) / n) * 2;
    const r = Math.sqrt(1 - y * y);
    return new Vector3(Math.cos(golden * i) * r, y, Math.sin(golden * i) * r);
  });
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
const _n = new Vector3();
