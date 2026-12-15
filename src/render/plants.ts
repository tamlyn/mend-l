import {
  BufferGeometry,
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Quaternion,
  Sphere,
  Vector3,
  type Material,
  type Matrix4,
  type Object3D,
} from 'three';
import { MeshStandardNodeMaterial, type Node } from 'three/webgpu';
import { attribute, cross, luminance, mix, positionGeometry, saturate, select, vec3 } from 'three/tsl';
import type { Traits } from '../sim/genome';
import { fibonacciSphere } from '../sim/planet';
import { plantGeometry, shapeKey, shapeOf, type PlantGeometry } from './plantMesh';
import { nightHere, wildnessHere } from './world';
import { hologramMaterial } from './hologram';

export interface PlantColors {
  foliage: Color;
  accent: Color;
  petal: Color;
  glow: number;
}

/** Saturation and lightness are fixed per role so any hue sits in the palette. */
export function plantColors(g: Traits): PlantColors {
  return {
    foliage: new Color().setHSL(g.foliageHue, 0.42, 0.5),
    accent: new Color().setHSL(g.accentHue, 0.55, 0.62),
    petal: new Color().setHSL(g.flowerHue, 0.7, 0.62),
    glow: g.glow * g.glow * 1.5,
  };
}

/**
 * Per-instance data, kept in few buffers because WebGPU allows only eight
 * vertex buffers. Plants are placed in the shader rather than by an
 * InstancedMesh, so that parts can grow in the plant's own frame first.
 *
 * - iPlace: position, and size in the w channel
 * - iTurn: orientation quaternion
 * - iFoliage: colour, and the genome's glow in w
 * - iAccent: colour, and in w how grown the plant is, or for the flowers mesh how open
 * - iPetal: colour, and in w whatever glow the flower or seed head shows
 */
const INSTANCE_ATTRIBUTES = ['iPlace', 'iTurn', 'iFoliage', 'iAccent', 'iPetal'] as const;
type InstanceAttribute = (typeof INSTANCE_ATTRIBUTES)[number];
const VERTEX_ATTRIBUTES = ['position', 'normal', 'part', 'anchor0', 'anchor1', 'anchor2', 'windows01', 'window2'] as const;

/**
 * Where a vertex ends up once its plant has grown and been placed.
 *
 * Each part swells out from where it joins its parent over its own slice of
 * the plant's growth, easing out, then is carried along by each ancestor
 * still growing. A window whose end comes before its start shrinks the part
 * instead.
 */
function plantPosition(): Node<'vec3'> {
  const growth = attribute<'vec4'>('iAccent', 'vec4').w;
  const grow = (p: Node<'vec3'>, anchor: Node<'vec3'>, start: Node<'float'>, end: Node<'float'>): Node<'vec3'> => {
    const t = saturate(growth.sub(start).div(end.sub(start)));
    return mix(anchor, p, t.mul(t.oneMinus().add(1)));
  };
  const windows = attribute<'vec4'>('windows01', 'vec4');
  const last = attribute<'vec2'>('window2', 'vec2');
  const grown = grow(
    grow(grow(positionGeometry, attribute<'vec3'>('anchor0', 'vec3'), windows.x, windows.y), attribute<'vec3'>('anchor1', 'vec3'), windows.z, windows.w),
    attribute<'vec3'>('anchor2', 'vec3'),
    last.x,
    last.y,
  );
  const place = attribute<'vec4'>('iPlace', 'vec4');
  const turn = attribute<'vec4'>('iTurn', 'vec4');
  const v = grown.mul(place.w);
  const rotated = v.add(cross(turn.xyz, cross(turn.xyz, v).add(v.mul(turn.w))).mul(2));
  return rotated.add(place.xyz);
}

/** one material for every plant; colours come from per-instance attributes */
function createMaterial(): MeshStandardNodeMaterial {
  const part = attribute<'vec2'>('part', 'vec2');
  const role = part.x;
  const foliageGlowing = attribute<'vec4'>('iFoliage', 'vec4');
  const foliage = foliageGlowing.xyz;
  const accent = attribute<'vec4'>('iAccent', 'vec4').xyz;
  const petal = attribute<'vec4'>('iPetal', 'vec4');
  // stems are a dark, greyed take on the foliage
  const stem = mix(foliage, vec3(luminance(foliage)), 0.5).mul(0.5);
  const base = select(
    role.greaterThan(2.5),
    petal.xyz,
    select(role.greaterThan(1.5), accent, select(role.greaterThan(0.5), foliage, stem)),
  );
  const mat = new MeshStandardNodeMaterial({ flatShading: true, side: DoubleSide, roughness: 0.85 });
  mat.colorNode = base.mul(part.y);
  mat.positionNode = plantPosition();

  // Bioluminescence: a glowing species' flowers and accents brighten at night,
  // more so the wilder their surroundings, and its foliage joins in. Petals also carry
  // their own daytime glow, which lets seed heads stand out on any species.
  const glow = foliageGlowing.w;
  const night = nightHere();
  const wild = wildnessHere();
  const nightBoost = glow.mul(night).mul(wild.mul(2.5).add(0.5));
  const petalGlow = petal.w.add(nightBoost);
  const accentGlow = glow.add(nightBoost);
  const foliageGlow = glow.mul(night).mul(wild).mul(0.4);
  mat.emissiveNode = base.mul(
    select(role.greaterThan(2.5), petalGlow, select(role.greaterThan(1.5), accentGlow, select(role.greaterThan(0.5), foliageGlow, 0))),
  );
  return mat;
}

let solid: MeshStandardNodeMaterial | null = null;
let hologram: Material | null = null;

/** how plants are drawn: as themselves, or as holograms in Mend-L's HUD */
export type PlantLook = 'solid' | 'hologram';

function materialFor(look: PlantLook): Material {
  if (look === 'hologram') return (hologram ??= hologramMaterial(plantPosition()));
  return (solid ??= createMaterial());
}

/**
 * How many patches the planet's plants are split into. Each shape gets a
 * batch per patch it grows in, so patches out of sight can be skipped, at
 * the cost of more draw calls for the patches in sight.
 */
const REGIONS = 40;
/**
 * How far below the nominal radius the ground can dip outside the basin, in
 * metres. Below this, a batch is assumed to be hidden behind the planet.
 */
const LOWEST_GROUND = 6;

/**
 * All the plants that share one shape in one patch of the planet. Grows its
 * buffers as plants are added, and keeps bounds round its plants so that
 * it can be culled.
 */
export class PlantBatch {
  private body: Mesh<InstancedBufferGeometry>;
  private flowers: Mesh<InstancedBufferGeometry>;
  private capacity = 0;
  private count = 0;
  /** slots of plants that have gone, to reuse before growing */
  private readonly free: number[] = [];
  /** round every plant fully grown, for frustum culling, which three does from the geometry's bounds */
  private readonly bounds = new Sphere();
  /** how far from its base a mature plant of this shape reaches, at unit size */
  private readonly reach: number;
  /** the lowest ground any of its plants stands on, as distance from the planet's centre */
  private lowest = Infinity;

  private readonly material: Material;

  constructor(
    private readonly template: PlantGeometry,
    private readonly parent: Object3D,
    look: PlantLook,
  ) {
    this.material = materialFor(look);
    this.reach = Math.max(extent(template.body), extent(template.flowers));
    this.body = this.resized(null, template.body, 16);
    this.flowers = this.resized(null, template.flowers, 16);
    this.parent.add(this.body, this.flowers);
    this.capacity = 16;
  }

  add(matrix: Matrix4, colors: PlantColors): number {
    if (this.free.length === 0 && this.count === this.capacity) this.grow(this.capacity * 2);
    const i = this.free.pop() ?? this.count++;
    matrix.decompose(_p, _q, _s);
    this.bounds.union(_sphere.set(_p, this.reach * _s.x));
    this.lowest = Math.min(this.lowest, _p.length());
    for (const mesh of [this.body, this.flowers]) {
      set(mesh, i, 'iPlace', [_p.x, _p.y, _p.z, _s.x]);
      set(mesh, i, 'iTurn', [_q.x, _q.y, _q.z, _q.w]);
      set(mesh, i, 'iFoliage', [...colors.foliage.toArray(), colors.glow]);
      set(mesh, i, 'iAccent', [...colors.accent.toArray(), 0]);
      set(mesh, i, 'iPetal', [...colors.petal.toArray(), colors.glow]);
      mesh.geometry.instanceCount = this.count;
    }
    return i;
  }

  /** hides a plant that has gone, and frees its slot */
  remove(i: number): void {
    for (const mesh of [this.body, this.flowers]) set(mesh, i, 'iPlace', [0, 0, 0, 0]);
    this.free.push(i);
  }

  /**
   * @param growth from 0 as a seed to 1 when mature
   * @param bloom how open its flowers or seed head are, from 0 to 1
   * @param wilt how sickly it looks, from 0 when healthy to 1 when all but dead
   */
  update(i: number, growth: number, bloom: number, seeded: boolean, colors: PlantColors, wilt: number): void {
    const foliage = _f.copy(colors.foliage).lerp(WILTED, wilt * 0.8);
    const accent = _a.copy(colors.accent).lerp(WILTED, wilt * 0.8);
    const glow = colors.glow * (1 - wilt);
    for (const mesh of [this.body, this.flowers]) set(mesh, i, 'iFoliage', [...foliage.toArray(), glow]);
    set(this.body, i, 'iAccent', [...accent.toArray(), growth]);
    set(this.flowers, i, 'iAccent', [...accent.toArray(), bloom]);
    const petal = seeded ? SEED_COLOR : colors.petal;
    set(this.flowers, i, 'iPetal', [...petal.toArray(), seeded ? 0.6 : glow]);
  }

  /**
   * Shows the batch unless it's certainly out of sight: deeper into the view
   * than `maxDepth`, or behind the planet. The renderer does the frustum
   * culling, for the shadows too.
   *
   * @param forward unit vector the camera looks along
   */
  cull(eye: Vector3, forward: Vector3, planetRadius: number, maxDepth: number): void {
    const b = this.bounds;
    const toward = _v.subVectors(b.center, eye);
    const depth = toward.dot(forward);
    const distance = toward.length();
    const visible = depth - b.radius < maxDepth && !behind(eye, b, distance, Math.min(planetRadius - LOWEST_GROUND, this.lowest - 1));
    this.body.visible = this.flowers.visible = visible;
  }

  /**
   * Swaps in new meshes with room for more instances. They get new geometry
   * objects too, because the renderer caches a geometry's attribute layout.
   *
   * The old geometries are deliberately not disposed: that would destroy the
   * GPU buffers of every attribute they used, including the vertex attributes
   * shared with the template and the new meshes. Their instance buffers are
   * freed when garbage collected instead.
   */
  private grow(capacity: number): void {
    const old = [this.body, this.flowers];
    this.body = this.resized(this.body, this.template.body, capacity);
    this.flowers = this.resized(this.flowers, this.template.flowers, capacity);
    this.parent.remove(...old);
    this.parent.add(this.body, this.flowers);
    this.capacity = capacity;
  }

  private resized(
    mesh: Mesh<InstancedBufferGeometry> | null,
    template: BufferGeometry,
    capacity: number,
  ): Mesh<InstancedBufferGeometry> {
    const geo = new InstancedBufferGeometry();
    for (const name of VERTEX_ATTRIBUTES) geo.setAttribute(name, template.getAttribute(name));
    for (const name of INSTANCE_ATTRIBUTES) {
      const next = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      const prev = mesh?.geometry.getAttribute(name);
      if (prev) next.array.set(prev.array as Float32Array);
      geo.setAttribute(name, next);
    }
    geo.instanceCount = this.count;
    // the template's bounds are for one plant at the origin
    geo.boundingSphere = this.bounds;
    const next = new Mesh(geo, this.material);
    next.castShadow = next.receiveShadow = this.material === solid;
    return next;
  }
}

function set(mesh: Mesh<InstancedBufferGeometry>, i: number, name: InstanceAttribute, values: number[]): void {
  const attr = mesh.geometry.getAttribute(name) as InstancedBufferAttribute;
  attr.array.set(values, i * 4);
  attr.needsUpdate = true;
}

export interface PlantHandle {
  readonly batch: PlantBatch;
  readonly slot: number;
  readonly colors: PlantColors;
}

/**
 * Draws plants, sharing a mesh between all the plants in a patch of the
 * planet with the same rounded shape.
 */
export class PlantRenderer {
  private readonly batches = new Map<string, PlantBatch>();
  /** the centre of each patch, spread evenly over the planet */
  private readonly regions = fibonacciSphere(REGIONS);

  constructor(
    private readonly parent: Object3D,
    private readonly look: PlantLook = 'solid',
  ) {}

  /** @param matrix places the plant; it stays put */
  add(traits: Traits, matrix: Matrix4): PlantHandle {
    const key = `${shapeKey(shapeOf(traits))}|${this.regionOf(_v.setFromMatrixPosition(matrix))}`;
    let batch = this.batches.get(key);
    if (!batch) {
      batch = new PlantBatch(plantGeometry(traits), this.parent, this.look);
      this.batches.set(key, batch);
    }
    const colors = plantColors(traits);
    return { batch, slot: batch.add(matrix, colors), colors };
  }

  /** see PlantBatch.update */
  update(h: PlantHandle, growth: number, bloom: number, seeded: boolean, wilt = 0): void {
    h.batch.update(h.slot, growth, bloom, seeded, h.colors, wilt);
  }

  remove(h: PlantHandle): void {
    h.batch.remove(h.slot);
  }

  /** see PlantBatch.cull */
  cull(eye: Vector3, forward: Vector3, planetRadius: number, maxDepth: number): void {
    for (const batch of this.batches.values()) batch.cull(eye, forward, planetRadius, maxDepth);
  }

  get meshCount(): number {
    return this.batches.size;
  }

  private regionOf(pos: Vector3): number {
    let best = 0;
    let bestDot = -Infinity;
    for (const [i, c] of this.regions.entries()) {
      const d = c.dot(pos);
      if (d > bestDot) {
        bestDot = d;
        best = i;
      }
    }
    return best;
  }
}

/**
 * Whether a sphere seen from `eye` is wholly hidden behind a ball of radius
 * `occluder` at the origin: it lies inside the cone the ball fills, and
 * beyond the distance at which sight lines in that cone hit it.
 */
function behind(eye: Vector3, s: Sphere, distance: number, occluder: number): boolean {
  const eyeDistance = eye.length();
  if (eyeDistance <= occluder || distance <= s.radius) return false;
  const tangent = Math.sqrt(eyeDistance * eyeDistance - occluder * occluder);
  if (distance - s.radius < tangent) return false;
  const cone = Math.asin(occluder / eyeDistance);
  const angle = Math.acos(Math.min(1, Math.max(-1, -_v.subVectors(s.center, eye).dot(eye) / (distance * eyeDistance))));
  return angle + Math.asin(s.radius / distance) < cone;
}

/** how far from its origin a geometry reaches */
function extent(geo: BufferGeometry): number {
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  const b = geo.boundingSphere!;
  // a shape without flowers has an empty flowers geometry
  return b.radius >= 0 ? b.center.length() + b.radius : 0;
}

/** seed heads replace the petals once a plant has gone to seed */
const SEED_COLOR = new Color('#f4e6c0');
/** what a plant fades towards as it wilts */
const WILTED = new Color('#a08a6a');
const _f = new Color();
const _a = new Color();
const _p = new Vector3();
const _q = new Quaternion();
const _s = new Vector3();
const _v = new Vector3();
const _sphere = new Sphere();
