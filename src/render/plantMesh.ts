import {
  BufferAttribute,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Matrix4,
  OctahedronGeometry,
  Quaternion,
  Vector3,
} from 'three';
import { Rng, hashString, mix32 } from '../core/Seed';
import { bodyPlan, heightFromTrait, type BodyPlan, type Traits } from '../sim/genome';

/** which instance colour a triangle takes */
export const enum Role {
  Stem = 0,
  Foliage = 1,
  Accent = 2,
  Petal = 3,
}

/** shape traits rounded into a few bins, so similar plants share a mesh */
export interface Shape {
  plan: BodyPlan;
  height: number;
  girth: number;
  branching: number;
  canopy: number;
  flowerSize: number;
}

const BINS = { height: 4, girth: 3, branching: 4, canopy: 4, flowerSize: 3 } as const;

export function shapeOf(g: Traits): Shape {
  const bin = (v: number, n: number): number => (Math.min(n - 1, Math.floor(v * n)) + 0.5) / n;
  return {
    plan: bodyPlan(g),
    height: bin(g.height, BINS.height),
    girth: bin(g.girth, BINS.girth),
    branching: bin(g.branching, BINS.branching),
    canopy: bin(g.canopy, BINS.canopy),
    flowerSize: bin(g.flowerSize, BINS.flowerSize),
  };
}

export function shapeKey(s: Shape): string {
  return `${s.plan}:${s.height}:${s.girth}:${s.branching}:${s.canopy}:${s.flowerSize}`;
}

export interface PlantGeometry {
  body: BufferGeometry;
  flowers: BufferGeometry;
  /** where each flower's centre is, in the mature plant's frame */
  sites: Vector3[];
}

interface FlowerSite {
  pos: Vector3;
  normal: Vector3;
}

/**
 * When a part grows, as fractions of the plant's growth from 0 to 1. It
 * swells out from `from` (where it joins its parent) between `start` and
 * `end`, and is carried along as its parent grows, so a leaf can sprout
 * from a shoot and ride up as the stem lengthens. A shrinking part does
 * the reverse, which is how the seed goes.
 */
interface Grow {
  from: Vector3;
  start: number;
  end: number;
  parent?: Grow;
  shrink?: boolean;
}

function at(from: Vector3, start: number, end: number, parent?: Grow): Grow {
  return { from, start, end: Math.min(1, end), ...(parent && { parent }) };
}

/** the seed the plant starts as, in metres */
const SEED_RADIUS = 0.08;
/** grows in the plant's last stretch */
const ACCENTS = 0.85;

/**
 * Builds the mature plant, with every part tagged with when it grows, so
 * one mesh shows the plant at any stage. Generators emit parts in growth
 * order: a shoot first, then leaves and branches one at a time.
 */
export function buildPlant(shape: Shape): PlantGeometry {
  const rng = new Rng(hashString(shapeKey(shape)));
  const body = new PartBuilder(rng);
  const H = matureHeight(shape);
  const sites: FlowerSite[] = [];
  const seed = new Vector3(0, SEED_RADIUS * 1.9, 0);
  body.add(new IcosahedronGeometry(1, 0), place(seed, SEED_RADIUS, rng, 1.3), Role.Accent, {
    from: seed,
    start: 0,
    end: 0.1,
    shrink: true,
  });
  PLANS[shape.plan](shape, H, body, sites, rng);

  // flowers open from their centres, a few at a time
  const flowers = new PartBuilder(rng);
  const size = (0.1 + shape.flowerSize * 0.25) * Math.sqrt(H / 2);
  for (const site of sites) {
    const start = rng.range(0, 0.4);
    addFlower(flowers, site, size, rng, at(site.pos, start, start + 0.6));
  }
  return { body: body.build(), flowers: flowers.build(), sites: sites.map((s) => s.pos) };
}

const built = new Map<string, PlantGeometry>();

/** the mesh for a genome's rounded shape, built once and shared */
export function plantGeometry(g: Traits): PlantGeometry {
  const shape = shapeOf(g);
  const key = shapeKey(shape);
  let geo = built.get(key);
  if (!geo) {
    geo = buildPlant(shape);
    built.set(key, geo);
  }
  return geo;
}

/** in metres */
export function matureHeight(shape: Shape): number {
  return heightFromTrait(shape.height);
}

type PlanBuilder = (s: Shape, H: number, b: PartBuilder, sites: FlowerSite[], rng: Rng) => void;

const PLANS: Record<BodyPlan, PlanBuilder> = {
  /** a trunk topped with a cluster of faceted canopy balls */
  blob(s, H, b, sites, rng) {
    const trunkH = H * 0.55;
    const r = (0.04 + s.girth * 0.12) * Math.sqrt(H);
    const lean = new Vector3(rng.range(-0.15, 0.15), 1, rng.range(-0.15, 0.15)).normalize();
    const top = lean.clone().multiplyScalar(trunkH);
    const trunk = at(V0, 0.02, 0.6);
    b.add(new CylinderGeometry(r * 0.6, r, 1, 5), along(V0, top), Role.Stem, trunk);

    const R = (0.25 + s.canopy * 0.55) * H * 0.38;
    // the crown sprouts straight away and rides up the trunk, then the side branches come one by one
    const balls: [Vector3, number, Grow][] = [[top.clone().addScaledVector(Y, R * 0.55), R, at(top, 0.04, 0.35, trunk)]];
    const extra = Math.round(s.branching * 4);
    for (let i = 0; i < extra; i++) {
      const a = (i / extra) * Math.PI * 2 + rng.range(-0.4, 0.4);
      const from = top.clone().multiplyScalar(rng.range(0.6, 0.9));
      const out = new Vector3(Math.cos(a), rng.range(0.1, 0.5), Math.sin(a)).normalize();
      const center = from.clone().addScaledVector(out, R * rng.range(0.9, 1.3));
      const t = 0.25 + (0.35 * i) / extra;
      const branch = at(from, t, t + 0.25, trunk);
      b.add(new CylinderGeometry(r * 0.35, r * 0.5, 1, 4), along(from, center), Role.Stem, branch);
      balls.push([center, R * rng.range(0.55, 0.8), at(center, t + 0.02, t + 0.35, branch)]);
    }
    for (const [c, rad, grow] of balls) {
      b.add(new IcosahedronGeometry(1, 1), place(c, rad, rng), Role.Foliage, grow, 0.12);
      for (let k = 0; k < 3; k++) {
        const n = randomUpper(rng, 0.2);
        const p = c.clone().addScaledVector(n, rad * 0.97);
        const t = rng.range(ACCENTS, 0.95);
        b.add(new IcosahedronGeometry(1, 0), place(p, rad * 0.1, rng), Role.Accent, at(p, t, t + 0.08, grow));
      }
      const n = randomUpper(rng, 0.5);
      sites.push({ pos: c.clone().addScaledVector(n, rad * 0.95), normal: n });
    }
  },

  /** a tall stem stacked with tilted cone tiers */
  spire(s, H, b, sites, rng) {
    const r = (0.03 + s.girth * 0.08) * Math.sqrt(H);
    const stem = at(V0, 0.02, 0.8);
    b.add(new CylinderGeometry(r * 0.4, r, 1, 5), along(V0, new Vector3(0, H, 0)), Role.Stem, stem);
    const tiers = 2 + Math.round(s.branching * 4);
    const base = (0.25 + s.canopy * 0.5) * H * 0.3;
    // The stem stretches evenly, so a tier can't wait for the tip to reach it
    // without leaving bare stem above; instead they open close together.
    for (let i = 0; i < tiers; i++) {
      const t = i / tiers;
      const y = H * (0.25 + 0.68 * t);
      const rad = base * (1 - t * 0.65);
      const h = (H * 0.7) / tiers + rad * 0.4;
      const node = new Vector3(0, Math.min(y + h / 2, H), 0);
      const m = new Matrix4().compose(
        new Vector3(0, y, 0),
        new Quaternion().setFromAxisAngle(Y, rng.range(0, Math.PI)),
        new Vector3(rad, h, rad),
      );
      const start = 0.03 + 0.15 * t;
      b.add(new ConeGeometry(1, 1, 6, 1, true), m, Role.Foliage, at(node, start, start + 0.3, stem), 0.08);
      const a = rng.range(0, Math.PI * 2);
      const n = new Vector3(Math.cos(a), -0.4, Math.sin(a)).normalize();
      sites.push({ pos: new Vector3(Math.cos(a) * rad * 0.9, y - h * 0.45, Math.sin(a) * rad * 0.9), normal: n });
    }
    const crown = new Vector3(0, H + base * 0.15, 0);
    b.add(new OctahedronGeometry(1), place(crown, base * 0.18, rng, 1.8), Role.Accent, at(new Vector3(0, H, 0), 0.8, 0.95));
  },

  /** arching fronds from a central bud, with flower stalks rising out of it */
  fan(s, H, b, sites, rng) {
    const fronds = 3 + Math.round(s.branching * 6);
    const L = H * 0.95;
    const w = (0.05 + s.canopy * 0.14) * L;
    const bud = (0.08 + s.girth * 0.12) * Math.sqrt(H);
    b.add(new IcosahedronGeometry(1, 0), place(new Vector3(0, bud * 0.5, 0), bud, rng), Role.Accent, at(V0, 0.02, 0.18));
    // each new frond comes out a golden angle round from the last, as leaves do
    for (let i = 0; i < fronds; i++) {
      const a = i * GOLDEN_ANGLE + rng.range(-0.2, 0.2);
      const t = 0.08 + (0.62 * i) / fronds;
      addFrond(b, a, L * rng.range(0.75, 1), w, rng.range(0.5, 1.1), at(V0, t, t + 0.3));
    }
    const stalks = 1 + Math.round(s.flowerSize * 2);
    for (let i = 0; i < stalks; i++) {
      const tip = new Vector3(rng.range(-0.15, 0.15) * H, H * rng.range(0.85, 1.15), rng.range(-0.15, 0.15) * H);
      const t = ACCENTS + i * 0.04;
      b.add(new CylinderGeometry(0.015 * H, 0.025 * H, 1, 4), along(V0, tip), Role.Stem, at(V0, t, t + 0.12));
      sites.push({ pos: tip, normal: tip.clone().normalize() });
    }
  },

  /** stacked swollen gourds studded with nodules and crowned with tendrils */
  bulb(s, H, b, sites, rng) {
    const segments = 1 + Math.round(s.branching * 2);
    // each gourd swells from the top of the one below, and sprouts its nodules once it's grown
    const step = 0.75 / segments;
    let y = 0;
    let rad = (0.22 + s.girth * 0.3) * H * 0.42;
    let top = new Vector3();
    let below: Grow | undefined;
    for (let i = 0; i < segments; i++) {
      const tall = rad * 1.25;
      const c = new Vector3(rng.range(-0.1, 0.1) * rad, y + tall * 0.85, rng.range(-0.1, 0.1) * rad);
      const m = new Matrix4().compose(c, new Quaternion(), new Vector3(rad, tall, rad));
      const t = i * step;
      const gourd = at(new Vector3(c.x, y, c.z), t, t + step * 1.2, below);
      below = gourd;
      b.add(new IcosahedronGeometry(1, 1), m, Role.Foliage, gourd, 0.1);
      for (let k = 0; k < 6; k++) {
        const a = rng.range(0, Math.PI * 2);
        const n = new Vector3(Math.cos(a), rng.range(-0.5, 0.6), Math.sin(a)).normalize();
        const p = c.clone().add(new Vector3(n.x * rad, n.y * tall, n.z * rad));
        const start = t + step * rng.range(0.9, 1.3);
        b.add(new IcosahedronGeometry(1, 0), place(p, rad * 0.13, rng), Role.Accent, at(p, start, start + 0.1, gourd));
      }
      top = c.clone().addScaledVector(Y, tall * 0.9);
      y += tall * 1.6;
      rad *= 0.68;
    }
    const tendrils = 3 + Math.round(s.canopy * 4);
    for (let i = 0; i < tendrils; i++) {
      const a = (i / tendrils) * Math.PI * 2 + rng.range(-0.3, 0.3);
      const out = new Vector3(Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6).normalize();
      const tip = top.clone().addScaledVector(out, H * rng.range(0.2, 0.35));
      const t = 0.78 + (0.12 * i) / tendrils;
      b.add(new ConeGeometry(0.03 * Math.sqrt(H), 1, 4), along(top, tip), Role.Stem, at(top, t, t + 0.1, below));
      sites.push({ pos: tip, normal: out });
    }
  },
};

function addFrond(b: PartBuilder, angle: number, length: number, width: number, droop: number, grow: Grow): void {
  const segs = 5;
  const out = new Vector3(Math.cos(angle), 0, Math.sin(angle));
  const side = new Vector3(-out.z, 0, out.x);
  // [left edge, raised midrib, right edge] at each step along the frond
  const rows: Vector3[][] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const center = out
      .clone()
      .multiplyScalar(length * 0.75 * t)
      .addScaledVector(Y, length * (0.9 * t - droop * 0.75 * t * t));
    const half = width * Math.pow(Math.sin(Math.PI * Math.min(0.98, t * 0.85 + 0.08)), 0.8);
    rows.push([
      center.clone().addScaledVector(side, -half),
      center.clone().addScaledVector(Y, half * 0.35),
      center.clone().addScaledVector(side, half),
    ]);
  }
  const tri: number[] = [];
  const push = (...vs: Vector3[]): void => {
    for (const v of vs) tri.push(v.x, v.y, v.z);
  };
  for (let i = 0; i < segs; i++) {
    const [a0, m0, b0] = rows[i] as Vector3[];
    const [a1, m1, b1] = rows[i + 1] as Vector3[];
    push(a0!, m0!, m1!, a0!, m1!, a1!, m0!, b0!, b1!, m0!, b1!, m1!);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(tri), 3));
  b.add(geo, new Matrix4(), Role.Foliage, grow);
}

function addFlower(b: PartBuilder, site: FlowerSite, size: number, rng: Rng, grow: Grow): void {
  const q = new Quaternion().setFromUnitVectors(Y, site.normal);
  const petals = 5;
  const spin = rng.range(0, Math.PI);
  for (let i = 0; i < petals; i++) {
    const a = spin + (i / petals) * Math.PI * 2;
    const local = new Quaternion()
      .setFromAxisAngle(Y, a)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -1.1));
    const m = new Matrix4().compose(
      site.pos.clone().add(new Vector3(Math.cos(a), 0.3, -Math.sin(a)).multiplyScalar(size * 0.35).applyQuaternion(q)),
      q.clone().multiply(local),
      new Vector3(size * 0.32, size, size * 0.12),
    );
    b.add(new OctahedronGeometry(1), m, Role.Petal, grow);
  }
  b.add(new IcosahedronGeometry(1, 0), place(site.pos, size * 0.25, rng), Role.Accent, grow);
}

/** matrix that stretches a unit-height, Y-aligned, centred primitive from `a` to `b` */
function along(a: Vector3, b: Vector3): Matrix4 {
  const d = b.clone().sub(a);
  const len = d.length();
  const q = new Quaternion().setFromUnitVectors(Y, d.divideScalar(len));
  return new Matrix4().compose(a.clone().lerp(b, 0.5), q, new Vector3(1, len, 1));
}

function place(center: Vector3, radius: number, rng: Rng, stretchY = 1): Matrix4 {
  const q = new Quaternion().setFromAxisAngle(Y, rng.range(0, Math.PI * 2));
  return new Matrix4().compose(center, q, new Vector3(radius, radius * stretchY, radius));
}

function randomUpper(rng: Rng, minY: number): Vector3 {
  const a = rng.range(0, Math.PI * 2);
  return new Vector3(Math.cos(a), rng.range(minY, 1.2), Math.sin(a)).normalize();
}

/** how many growing parts deep a part's growth can nest */
const DEPTH = 3;
/**
 * Floats per vertex: position, normal, role and shade, then an anchor for
 * the part and each growing ancestor, then their growth windows.
 */
const STRIDE = 8 + DEPTH * 3 + DEPTH * 2;
/** a window that has always finished, for unused nesting levels */
const DONE = [-1, 0];

/**
 * Collects primitives into one flat-shaded triangle soup. Each vertex
 * carries its part's role, a shade wobble and when and where it grows.
 */
class PartBuilder {
  private readonly data: number[] = [];

  constructor(private readonly rng: Rng) {}

  /** @param jitter fraction of the primitive's size to wobble its corners by */
  add(geo: BufferGeometry, m: Matrix4, role: Role, grow: Grow, jitter = 0): void {
    const nesting = chainOf(grow);
    const anchors = nesting.flatMap((g) => g.from.toArray());
    // a shrinking part runs its clock backwards
    const windows = nesting.flatMap((g) => (g.shrink ? [g.end, g.start] : [g.start, g.end]));
    for (let i = nesting.length; i < DEPTH; i++) {
      anchors.push(0, 0, 0);
      windows.push(...DONE);
    }
    const g = geo.index ? geo.toNonIndexed() : geo;
    const pos = g.getAttribute('position') as BufferAttribute;
    const seed = this.rng.u32();
    const tri = [new Vector3(), new Vector3(), new Vector3()] as const;
    for (let i = 0; i < pos.count; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = tri[k]!.fromBufferAttribute(pos, i + k);
        if (jitter > 0) {
          // keyed by position so the copies of a shared corner move together
          const h = (j: number): number =>
            (mix32(seed ^ hashString(`${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}:${j}`)) / 4294967296 - 0.5) * 2;
          v.set(v.x + h(0) * jitter, v.y + h(1) * jitter, v.z + h(2) * jitter);
        }
        v.applyMatrix4(m);
      }
      const n = _n.subVectors(tri[2], tri[1]).cross(_e.subVectors(tri[0], tri[1])).normalize();
      const shade = 1 + this.rng.range(-0.07, 0.07);
      for (const v of tri) this.data.push(v.x, v.y, v.z, n.x, n.y, n.z, role, shade, ...anchors, ...windows);
    }
  }

  build(): BufferGeometry {
    const buffer = new InterleavedBuffer(new Float32Array(this.data), STRIDE);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new InterleavedBufferAttribute(buffer, 3, 0));
    geo.setAttribute('normal', new InterleavedBufferAttribute(buffer, 3, 3));
    geo.setAttribute('part', new InterleavedBufferAttribute(buffer, 2, 6));
    for (let i = 0; i < DEPTH; i++) geo.setAttribute(`anchor${i}`, new InterleavedBufferAttribute(buffer, 3, 8 + i * 3));
    const windows = 8 + DEPTH * 3;
    geo.setAttribute('windows01', new InterleavedBufferAttribute(buffer, 4, windows));
    geo.setAttribute('window2', new InterleavedBufferAttribute(buffer, 2, windows + 4));
    geo.computeBoundingSphere();
    return geo;
  }
}

/**
 * A part and the ancestors still growing while it does, innermost first.
 * An ancestor that has finished before the part starts makes no difference
 * to it, which keeps the nesting shallow.
 */
function chainOf(grow: Grow): Grow[] {
  const chain = [grow];
  for (let g = grow.parent; g; g = g.parent) if (g.end > grow.start) chain.push(g);
  if (chain.length > DEPTH) throw new Error(`Plant parts can only nest ${DEPTH} deep while growing`);
  return chain;
}

/** turns between successive leaves, spacing them evenly however many there are */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const _n = new Vector3();
const _e = new Vector3();
const V0 = new Vector3();
const Y = new Vector3(0, 1, 0);
