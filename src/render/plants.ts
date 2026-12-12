import {
  BufferGeometry,
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Quaternion,
  Vector3,
  type Matrix4,
  type Object3D,
} from 'three';
import { MeshStandardNodeMaterial, type Node } from 'three/webgpu';
import { attribute, cross, luminance, mix, positionGeometry, saturate, select, vec3 } from 'three/tsl';
import type { Genome } from '../sim/genome';
import { plantGeometry, shapeKey, shapeOf, type PlantGeometry } from './plantMesh';
import { nightHere, wildnessHere } from './world';

export interface PlantColors {
  foliage: Color;
  accent: Color;
  petal: Color;
  glow: number;
}

/** Saturation and lightness are fixed per role so any hue sits in the palette. */
export function plantColors(g: Genome): PlantColors {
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

/** one material for every plant; colours come from per-instance attributes */
function createMaterial(): MeshStandardNodeMaterial {
  const part = attribute<'vec2'>('part', 'vec2');
  const role = part.x;
  const foliageGlowing = attribute<'vec4'>('iFoliage', 'vec4');
  const foliage = foliageGlowing.xyz;
  const accentGrowth = attribute<'vec4'>('iAccent', 'vec4');
  const accent = accentGrowth.xyz;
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

  // Each part swells out from where it joins its parent over its own slice
  // of the plant's growth, easing out, then is carried along by each
  // ancestor still growing. A window whose end comes before its start
  // shrinks the part instead.
  const growth = accentGrowth.w;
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
  mat.positionNode = rotated.add(place.xyz);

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

let material: MeshStandardNodeMaterial | null = null;

/** All the plants that share one shape. Grows its buffers as plants are added. */
export class PlantBatch {
  private body: Mesh<InstancedBufferGeometry>;
  private flowers: Mesh<InstancedBufferGeometry>;
  private capacity = 0;
  private count = 0;

  constructor(
    private readonly template: PlantGeometry,
    private readonly parent: Object3D,
  ) {
    material ??= createMaterial();
    this.body = this.resized(null, template.body, 16);
    this.flowers = this.resized(null, template.flowers, 16);
    this.parent.add(this.body, this.flowers);
    this.capacity = 16;
  }

  add(matrix: Matrix4, colors: PlantColors): number {
    if (this.count === this.capacity) this.grow(this.capacity * 2);
    const i = this.count++;
    matrix.decompose(_p, _q, _s);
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

  /**
   * @param growth from 0 as a seed to 1 when mature
   * @param bloom how open its flowers or seed head are, from 0 to 1
   */
  update(i: number, growth: number, bloom: number, seeded: boolean, colors: PlantColors): void {
    set(this.body, i, 'iAccent', [...colors.accent.toArray(), growth]);
    set(this.flowers, i, 'iAccent', [...colors.accent.toArray(), bloom]);
    const petal = seeded ? SEED_COLOR : colors.petal;
    set(this.flowers, i, 'iPetal', [...petal.toArray(), seeded ? 0.6 : colors.glow]);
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
    const next = new Mesh(geo, material!);
    next.castShadow = true;
    next.receiveShadow = true;
    // instances are spread over the planet, so the template's bounds would cull wrongly
    next.frustumCulled = false;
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

/** Draws plants, sharing a mesh between all plants with the same rounded shape. */
export class PlantRenderer {
  private readonly batches = new Map<string, PlantBatch>();

  constructor(private readonly parent: Object3D) {}

  /** @param matrix places the plant; it stays put */
  add(genome: Genome, matrix: Matrix4): PlantHandle {
    const key = shapeKey(shapeOf(genome));
    let batch = this.batches.get(key);
    if (!batch) {
      batch = new PlantBatch(plantGeometry(genome), this.parent);
      this.batches.set(key, batch);
    }
    const colors = plantColors(genome);
    return { batch, slot: batch.add(matrix, colors), colors };
  }

  /** see PlantBatch.update */
  update(h: PlantHandle, growth: number, bloom: number, seeded: boolean): void {
    h.batch.update(h.slot, growth, bloom, seeded, h.colors);
  }

  get meshCount(): number {
    return this.batches.size;
  }
}

/** seed heads replace the petals once a plant has gone to seed */
const SEED_COLOR = new Color('#f4e6c0');
const _p = new Vector3();
const _q = new Quaternion();
const _s = new Vector3();
