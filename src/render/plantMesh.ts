import {
  BufferAttribute,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  Matrix4,
  OctahedronGeometry,
  Quaternion,
  Vector3,
} from 'three';
import { Rng, hashString, mix32 } from '../core/Seed';
import { bodyPlan, heightFromTrait, type BodyPlan, type Genome } from '../sim/genome';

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

export function shapeOf(g: Genome): Shape {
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

/** Builds the mature plant. Growth stages are just scale, applied per instance. */
export function buildPlant(shape: Shape): PlantGeometry {
  const rng = new Rng(hashString(shapeKey(shape)));
  const body = new PartBuilder(rng);
  const H = matureHeight(shape);
  const sites: FlowerSite[] = [];
  PLANS[shape.plan](shape, H, body, sites, rng);

  const flowers = new PartBuilder(rng);
  const size = (0.1 + shape.flowerSize * 0.25) * Math.sqrt(H / 2);
  for (const site of sites) addFlower(flowers, site, size, rng);
  return { body: body.build(), flowers: flowers.build(), sites: sites.map((s) => s.pos) };
}

const built = new Map<string, PlantGeometry>();

/** the mesh for a genome's rounded shape, built once and shared */
export function plantGeometry(g: Genome): PlantGeometry {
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
    b.add(new CylinderGeometry(r * 0.6, r, 1, 5), along(V0, top), Role.Stem);

    const R = (0.25 + s.canopy * 0.55) * H * 0.38;
    const balls: [Vector3, number][] = [[top.clone().addScaledVector(Y, R * 0.55), R]];
    const extra = Math.round(s.branching * 4);
    for (let i = 0; i < extra; i++) {
      const a = (i / extra) * Math.PI * 2 + rng.range(-0.4, 0.4);
      const from = top.clone().multiplyScalar(rng.range(0.6, 0.9));
      const out = new Vector3(Math.cos(a), rng.range(0.1, 0.5), Math.sin(a)).normalize();
      const center = from.clone().addScaledVector(out, R * rng.range(0.9, 1.3));
      b.add(new CylinderGeometry(r * 0.35, r * 0.5, 1, 4), along(from, center), Role.Stem);
      balls.push([center, R * rng.range(0.55, 0.8)]);
    }
    for (const [c, rad] of balls) {
      b.add(new IcosahedronGeometry(1, 1), place(c, rad, rng), Role.Foliage, 0.12);
      for (let k = 0; k < 3; k++) {
        const n = randomUpper(rng, 0.2);
        b.add(new IcosahedronGeometry(1, 0), place(c.clone().addScaledVector(n, rad * 0.97), rad * 0.1, rng), Role.Accent);
      }
      const n = randomUpper(rng, 0.5);
      sites.push({ pos: c.clone().addScaledVector(n, rad * 0.95), normal: n });
    }
  },

  /** a tall stem stacked with tilted cone tiers */
  spire(s, H, b, sites, rng) {
    const r = (0.03 + s.girth * 0.08) * Math.sqrt(H);
    b.add(new CylinderGeometry(r * 0.4, r, 1, 5), along(V0, new Vector3(0, H, 0)), Role.Stem);
    const tiers = 2 + Math.round(s.branching * 4);
    const base = (0.25 + s.canopy * 0.5) * H * 0.3;
    for (let i = 0; i < tiers; i++) {
      const t = i / tiers;
      const y = H * (0.25 + 0.68 * t);
      const rad = base * (1 - t * 0.65);
      const h = (H * 0.7) / tiers + rad * 0.4;
      const m = new Matrix4().compose(
        new Vector3(0, y, 0),
        new Quaternion().setFromAxisAngle(Y, rng.range(0, Math.PI)),
        new Vector3(rad, h, rad),
      );
      b.add(new ConeGeometry(1, 1, 6, 1, true), m, Role.Foliage, 0.08);
      const a = rng.range(0, Math.PI * 2);
      const n = new Vector3(Math.cos(a), -0.4, Math.sin(a)).normalize();
      sites.push({ pos: new Vector3(Math.cos(a) * rad * 0.9, y - h * 0.45, Math.sin(a) * rad * 0.9), normal: n });
    }
    b.add(new OctahedronGeometry(1), place(new Vector3(0, H + base * 0.15, 0), base * 0.18, rng, 1.8), Role.Accent);
  },

  /** arching fronds from a central bud, with flower stalks rising out of it */
  fan(s, H, b, sites, rng) {
    const fronds = 3 + Math.round(s.branching * 6);
    const L = H * 0.95;
    const w = (0.05 + s.canopy * 0.14) * L;
    for (let i = 0; i < fronds; i++) {
      const a = (i / fronds) * Math.PI * 2 + rng.range(-0.3, 0.3);
      addFrond(b, a, L * rng.range(0.75, 1), w, rng.range(0.5, 1.1));
    }
    const bud = (0.08 + s.girth * 0.12) * Math.sqrt(H);
    b.add(new IcosahedronGeometry(1, 0), place(new Vector3(0, bud * 0.5, 0), bud, rng), Role.Accent);
    const stalks = 1 + Math.round(s.flowerSize * 2);
    for (let i = 0; i < stalks; i++) {
      const tip = new Vector3(rng.range(-0.15, 0.15) * H, H * rng.range(0.85, 1.15), rng.range(-0.15, 0.15) * H);
      b.add(new CylinderGeometry(0.015 * H, 0.025 * H, 1, 4), along(V0, tip), Role.Stem);
      sites.push({ pos: tip, normal: tip.clone().normalize() });
    }
  },

  /** stacked swollen gourds studded with nodules and crowned with tendrils */
  bulb(s, H, b, sites, rng) {
    const segments = 1 + Math.round(s.branching * 2);
    let y = 0;
    let rad = (0.22 + s.girth * 0.3) * H * 0.42;
    let top = new Vector3();
    for (let i = 0; i < segments; i++) {
      const tall = rad * 1.25;
      const c = new Vector3(rng.range(-0.1, 0.1) * rad, y + tall * 0.85, rng.range(-0.1, 0.1) * rad);
      const m = new Matrix4().compose(c, new Quaternion(), new Vector3(rad, tall, rad));
      b.add(new IcosahedronGeometry(1, 1), m, Role.Foliage, 0.1);
      for (let k = 0; k < 6; k++) {
        const a = rng.range(0, Math.PI * 2);
        const n = new Vector3(Math.cos(a), rng.range(-0.5, 0.6), Math.sin(a)).normalize();
        const p = c.clone().add(new Vector3(n.x * rad, n.y * tall, n.z * rad));
        b.add(new IcosahedronGeometry(1, 0), place(p, rad * 0.13, rng), Role.Accent);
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
      b.add(new ConeGeometry(0.03 * Math.sqrt(H), 1, 4), along(top, tip), Role.Stem);
      sites.push({ pos: tip, normal: out });
    }
  },
};

function addFrond(b: PartBuilder, angle: number, length: number, width: number, droop: number): void {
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
  b.add(geo, new Matrix4(), Role.Foliage);
}

function addFlower(b: PartBuilder, site: FlowerSite, size: number, rng: Rng): void {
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
    b.add(new OctahedronGeometry(1), m, Role.Petal);
  }
  b.add(new IcosahedronGeometry(1, 0), place(site.pos, size * 0.25, rng), Role.Accent);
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

/** collects primitives into one flat-shaded triangle soup with a role per vertex */
class PartBuilder {
  private readonly positions: number[] = [];
  /** role and brightness, per vertex */
  private readonly parts: number[] = [];

  constructor(private readonly rng: Rng) {}

  /** @param jitter fraction of the primitive's size to wobble its corners by */
  add(geo: BufferGeometry, m: Matrix4, role: Role, jitter = 0): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const pos = g.getAttribute('position') as BufferAttribute;
    const v = new Vector3();
    const seed = this.rng.u32();
    let shade = 1;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (jitter > 0) {
        // keyed by position so the copies of a shared corner move together
        const h = (k: number): number =>
          (mix32(seed ^ hashString(`${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}:${k}`)) / 4294967296 - 0.5) * 2;
        v.set(v.x + h(0) * jitter, v.y + h(1) * jitter, v.z + h(2) * jitter);
      }
      v.applyMatrix4(m);
      this.positions.push(v.x, v.y, v.z);
      if (i % 3 === 0) shade = 1 + this.rng.range(-0.07, 0.07);
      this.parts.push(role, shade);
    }
  }

  build(): BufferGeometry {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geo.setAttribute('part', new BufferAttribute(new Float32Array(this.parts), 2));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }
}

const V0 = new Vector3();
const Y = new Vector3(0, 1, 0);
