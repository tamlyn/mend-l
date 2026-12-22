import { BufferAttribute, BufferGeometry, Color, Float32BufferAttribute, Matrix4, Vector3 } from 'three';
import { valueNoise3 } from '../core/NoiseJS';
import type { Rng } from '../core/Seed';

/** the colours of the planet at its wildest, for whatever should look as alive as it does */
export const VIVID = {
  teal: new Color('#1fa9a0'),
  blue: new Color('#3a62c8'),
  violet: new Color('#7a48c4'),
  magenta: new Color('#c43a92'),
  coral: new Color('#f0705a'),
  amber: new Color('#f2a93c'),
};

/** picks a face's colour from where it is */
export type Paint = Color | ((centroid: Vector3, normal: Vector3) => Color);

/** how far a face's hue and lightness wander from its paint, from 0 to 1 */
const HUE_JITTER = 0.018;
const LIGHT_JITTER = 0.05;

/**
 * Gathers triangles into one flat-shaded geometry with a colour per face,
 * so a whole patchwork model is a single draw call. Its material needs
 * `vertexColors`.
 */
export class Facets {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];

  constructor(
    private readonly rng: Rng,
    private readonly jitter = 1,
  ) {}

  /** adds a geometry, which is used up, painting each of its triangles */
  add(geometry: BufferGeometry, paint: Paint, place?: Matrix4): this {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (place) flat.applyMatrix4(place);
    const pos = flat.getAttribute('position');
    for (let i = 0; i < pos.count; i += 3) {
      _a.fromBufferAttribute(pos, i);
      _b.fromBufferAttribute(pos, i + 1);
      _c.fromBufferAttribute(pos, i + 2);
      this.triangle(_a, _b, _c, paint);
    }
    geometry.dispose();
    return this;
  }

  triangle(a: Vector3, b: Vector3, c: Vector3, paint: Paint): this {
    if (paint instanceof Color) _color.copy(paint);
    else {
      _centroid.copy(a).add(b).add(c).divideScalar(3);
      _normal.subVectors(c, b).cross(_edge.subVectors(a, b)).normalize();
      _color.copy(paint(_centroid, _normal));
    }
    const { rng, jitter } = this;
    _color.offsetHSL(rng.range(-HUE_JITTER, HUE_JITTER) * jitter, 0, rng.range(-LIGHT_JITTER, LIGHT_JITTER) * jitter);
    for (const v of [a, b, c]) {
      this.positions.push(v.x, v.y, v.z);
      this.colors.push(_color.r, _color.g, _color.b);
    }
    return this;
  }

  build(): BufferGeometry {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    geo.computeVertexNormals();
    return geo;
  }
}

/**
 * Broad patches of each colour with ragged edges between them, like the
 * planet's moss.
 *
 * @param size roughly how big a patch is, in metres
 */
export function patchwork(colors: readonly Color[], size: number, seed: number): (centroid: Vector3) => Color {
  const out = new Color();
  return (p) => {
    const n = valueNoise3(p.x / size, p.y / size, p.z / size, seed) * 0.5 + 0.5;
    const t = Math.min(0.999, Math.max(0, n * 1.7 - 0.35)) * (colors.length - 1);
    const i = Math.floor(t);
    return out.lerpColors(colors[i] as Color, colors[i + 1] as Color, t - i);
  };
}

/** the colour `t` (0 to 1) of the way along a list of colours */
export function ramp(colors: readonly Color[], t: number, out: Color): Color {
  const k = Math.min(0.9999, Math.max(0, t)) * (colors.length - 1);
  const i = Math.floor(k);
  return out.lerpColors(colors[i] as Color, colors[i + 1] as Color, k - i);
}

/** knocks each corner of a geometry about by up to `amount` metres, keeping faces that share a corner joined */
export function crumple(geometry: BufferGeometry, amount: number, rng: Rng): BufferGeometry {
  const pos = geometry.getAttribute('position') as BufferAttribute;
  const moved = new Map<string, Vector3>();
  for (let i = 0; i < pos.count; i++) {
    _a.fromBufferAttribute(pos, i);
    const key = _a.toArray().map((v) => Math.round(v * 1000)).join();
    let d = moved.get(key);
    if (!d) moved.set(key, (d = new Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).multiplyScalar(amount)));
    _a.add(d);
    pos.setXYZ(i, _a.x, _a.y, _a.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * A `width` by `height` panel facing +Z of irregular triangles, about `cell`
 * metres across, that stand up to `relief` metres proud of it.
 */
export function sheet(width: number, height: number, cell: number, relief: number, rng: Rng): BufferGeometry {
  const nx = Math.max(1, Math.round(width / cell));
  const ny = Math.max(1, Math.round(height / cell));
  const grid: Vector3[] = [];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const edgeX = i === 0 || i === nx;
      const edgeY = j === 0 || j === ny;
      grid.push(
        new Vector3(
          (i / nx - 0.5 + (edgeX ? 0 : rng.range(-0.3, 0.3) / nx)) * width,
          (j / ny - 0.5 + (edgeY ? 0 : rng.range(-0.3, 0.3) / ny)) * height,
          edgeX || edgeY ? 0 : rng.range(0, relief),
        ),
      );
    }
  }
  const index: number[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      // the diagonals alternate, so the triangles don't line up into stripes
      if ((i + j) % 2) index.push(a, b, d, a, d, c);
      else index.push(a, b, c, b, d, c);
    }
  }
  return new BufferGeometry().setFromPoints(grid).setIndex(index);
}

/** a cross-section of a tube: how far along Z it is, its radius, and how far its corners are turned, in radians */
export type Ring = readonly [z: number, radius: number, turn?: number];

/**
 * A closed tube along +Z through `rings`, in order of z. Turning alternate
 * rings by half a side makes its walls zigzag triangles instead of quads.
 */
export function tube(rings: readonly Ring[], sides: number): BufferGeometry {
  const corner = (r: number, s: number): Vector3 => {
    const [z, radius, turn = 0] = rings[r] as Ring;
    const a = (s / sides) * Math.PI * 2 + turn;
    return new Vector3(Math.cos(a) * radius, Math.sin(a) * radius, z);
  };
  const points: Vector3[] = [];
  const last = rings.length - 1;
  for (let s = 0; s < sides; s++) {
    for (let r = 0; r < last; r++) {
      // split each wall the way its rings are turned, or its triangles come out as slivers
      const leans = ((rings[r + 1] as Ring)[2] ?? 0) > ((rings[r] as Ring)[2] ?? 0);
      const [a, b, c, d] = [corner(r, s), corner(r, s + 1), corner(r + 1, s), corner(r + 1, s + 1)];
      if (leans) points.push(a, b, c, b, d, c);
      else points.push(a, b, d, a, d, c);
    }
    points.push(new Vector3(0, 0, (rings[0] as Ring)[0]), corner(0, s + 1), corner(0, s));
    points.push(new Vector3(0, 0, (rings[last] as Ring)[0]), corner(last, s), corner(last, s + 1));
  }
  return new BufferGeometry().setFromPoints(points);
}

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _edge = new Vector3();
const _centroid = new Vector3();
const _normal = new Vector3();
const _color = new Color();
