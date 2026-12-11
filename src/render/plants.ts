import {
  BufferGeometry,
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  type Object3D,
} from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { attribute, luminance, mix, select, vec3 } from 'three/tsl';
import type { Genome } from '../sim/genome';
import { buildPlant, shapeKey, shapeOf, type PlantGeometry } from './plantMesh';
import { nightHere, wildnessLevel } from './world';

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
 * Per-instance colours, kept few because WebGPU allows only eight vertex
 * buffers. Glow rides in the fourth channel: the genome's glow on the
 * foliage, and on the petals whatever the flower or seed head shows.
 */
const INSTANCE_ATTRIBUTES = [
  ['iFoliage', 4],
  ['iAccent', 3],
  ['iPetal', 4],
] as const;

/** one material for every plant; colours come from per-instance attributes */
function createMaterial(): MeshStandardNodeMaterial {
  const part = attribute<'vec2'>('part', 'vec2');
  const role = part.x;
  const foliageGlowing = attribute<'vec4'>('iFoliage', 'vec4');
  const foliage = foliageGlowing.xyz;
  const accent = attribute<'vec3'>('iAccent', 'vec3');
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
  // Bioluminescence: a glowing species' flowers and accents brighten at night,
  // more so the wilder the planet, and its foliage joins in. Petals also carry
  // their own daytime glow, which lets seed heads stand out on any species.
  const glow = foliageGlowing.w;
  const night = nightHere();
  const nightBoost = glow.mul(night).mul(wildnessLevel.mul(2.5).add(0.5));
  const petalGlow = petal.w.add(nightBoost);
  const accentGlow = glow.add(nightBoost);
  const foliageGlow = glow.mul(night).mul(wildnessLevel).mul(0.4);
  mat.emissiveNode = base.mul(
    select(role.greaterThan(2.5), petalGlow, select(role.greaterThan(1.5), accentGlow, select(role.greaterThan(0.5), foliageGlow, 0))),
  );
  return mat;
}

let material: MeshStandardNodeMaterial | null = null;

/** All the plants that share one shape. Grows its buffers as plants are added. */
export class PlantBatch {
  private body: InstancedMesh;
  private flowers: InstancedMesh;
  private capacity = 0;
  private count = 0;

  constructor(
    private readonly template: PlantGeometry,
    private readonly parent: Object3D,
  ) {
    material ??= createMaterial();
    this.body = new InstancedMesh(template.body, material, 0);
    this.flowers = new InstancedMesh(template.flowers, material, 0);
    this.grow(16);
  }

  /** reserves a slot, hidden until the first update */
  add(colors: PlantColors): number {
    if (this.count === this.capacity) this.grow(this.capacity * 2);
    const i = this.count++;
    this.set(i, 'iFoliage', [...colors.foliage.toArray(), colors.glow]);
    this.set(i, 'iAccent', colors.accent.toArray());
    this.set(i, 'iPetal', [...colors.petal.toArray(), colors.glow]);
    for (const mesh of [this.body, this.flowers]) {
      mesh.setMatrixAt(i, ZERO);
      mesh.count = this.count;
      mesh.instanceMatrix.needsUpdate = true;
    }
    return i;
  }

  update(i: number, matrix: Matrix4, flowers: FlowerState, colors: PlantColors): void {
    this.body.setMatrixAt(i, matrix);
    this.flowers.setMatrixAt(i, flowers === 'none' ? ZERO : matrix);
    const petal = flowers === 'seed' ? SEED_COLOR : colors.petal;
    this.set(i, 'iPetal', [...petal.toArray(), flowers === 'seed' ? 0.6 : colors.glow]);
    this.body.instanceMatrix.needsUpdate = this.flowers.instanceMatrix.needsUpdate = true;
  }

  private set(i: number, name: string, values: number[]): void {
    for (const mesh of [this.body, this.flowers]) {
      const attr = mesh.geometry.getAttribute(name) as InstancedBufferAttribute;
      attr.array.set(values, i * attr.itemSize);
      attr.needsUpdate = true;
    }
  }

  /**
   * Swaps in new meshes with room for more instances. They get new geometry
   * objects too, because the renderer caches a geometry's attribute layout.
   */
  private grow(capacity: number): void {
    const old = [this.body, this.flowers];
    this.body = this.resized(this.body, this.template.body, capacity);
    this.flowers = this.resized(this.flowers, this.template.flowers, capacity);
    this.parent.remove(...old);
    this.parent.add(this.body, this.flowers);
    this.capacity = capacity;
  }

  private resized(mesh: InstancedMesh, template: BufferGeometry, capacity: number): InstancedMesh {
    const geo = new BufferGeometry();
    for (const name of ['position', 'normal', 'part']) geo.setAttribute(name, template.getAttribute(name));
    geo.boundingSphere = template.boundingSphere;
    for (const [name, size] of INSTANCE_ATTRIBUTES) {
      const next = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
      const prev = mesh.geometry.getAttribute(name) as InstancedBufferAttribute | undefined;
      if (prev) next.array.set(prev.array);
      geo.setAttribute(name, next);
    }
    const next = new InstancedMesh(geo, mesh.material, capacity);
    next.instanceMatrix.array.set(mesh.instanceMatrix.array.subarray(0, this.count * 16));
    next.count = this.count;
    next.castShadow = true;
    next.receiveShadow = true;
    // instances are spread over the planet, so the template's bounds would cull wrongly
    next.frustumCulled = false;
    if (mesh.geometry !== template) mesh.geometry.dispose();
    mesh.dispose();
    return next;
  }
}

export type FlowerState = 'none' | 'flower' | 'seed';

export interface PlantHandle {
  readonly batch: PlantBatch;
  readonly slot: number;
  readonly colors: PlantColors;
}

/** Draws plants, sharing a mesh between all plants with the same rounded shape. */
export class PlantRenderer {
  private readonly batches = new Map<string, PlantBatch>();

  constructor(private readonly parent: Object3D) {}

  add(genome: Genome): PlantHandle {
    const key = shapeKey(shapeOf(genome));
    let batch = this.batches.get(key);
    if (!batch) {
      batch = new PlantBatch(buildPlant(shapeOf(genome)), this.parent);
      this.batches.set(key, batch);
    }
    const colors = plantColors(genome);
    return { batch, slot: batch.add(colors), colors };
  }

  update(h: PlantHandle, matrix: Matrix4, flowers: FlowerState): void {
    h.batch.update(h.slot, matrix, flowers, h.colors);
  }

  get meshCount(): number {
    return this.batches.size;
  }
}

/** seed heads replace the petals once a plant has gone to seed */
const SEED_COLOR = new Color('#f4e6c0');
const ZERO = new Matrix4().makeScale(0, 0, 0);
