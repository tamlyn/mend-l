import {
  AdditiveBlending,
  Color,
  type Camera,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  Quaternion,
  RingGeometry,
  Vector3,
} from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { mix32 } from '../core/Seed';
import { struggles, type Garden, type Plant } from '../sim/garden';
import { PlantRenderer, type PlantHandle } from './plants';

/** seconds for a plant's flowers to open */
const BLOOM_TIME = 4;
/** how pale a plant that struggles in its place looks, on the scale of `wilt` */
const STRUGGLING_WILT = 0.45;
/** how much of its size a plant has lost by the time it withers away */
const WITHERED_SHRINK = 0.5;

/**
 * Roughly how much of its mature size a plant shows at a growth level, for
 * picking and aiming. Plants grow part by part, so this is only a guide.
 */
export function grownFraction(growth: number): number {
  return 0.1 + 0.9 * growth;
}

/**
 * Draws the garden: keeps each plant's mesh in step with its growth and
 * life cycle, touching only the plants whose look has changed.
 */
export class GardenView {
  readonly object = new Group();
  private readonly renderer = new PlantRenderer(this.object);
  private readonly drawn = new Map<number, { handle: PlantHandle; key: string }>();
  private deaths = 0;

  sync(garden: Garden): void {
    if (garden.deaths !== this.deaths) this.dropDead(garden);
    for (const p of garden.plants) {
      let entry = this.drawn.get(p.id);
      if (!entry) {
        entry = { handle: this.renderer.add(p.genome.traits, plantMatrix(p, _m)), key: '' };
        this.drawn.set(p.id, entry);
      }
      const health = Math.round(p.health * 50) / 50;
      const growth = Math.round(p.growth * (1 - (1 - health) * WITHERED_SHRINK) * 500) / 500;
      const seeded = p.phase === 'seeding' && p.seeds > 0;
      const bloom = seeded ? 1 : p.phase === 'flowering' ? Math.round(Math.min(1, p.phaseTime / BLOOM_TIME) * 20) / 20 : 0;
      const key = `${growth}:${bloom}:${seeded}:${health}`;
      if (key === entry.key) continue;
      entry.key = key;
      const wilt = Math.max(struggles(p.stress) ? STRUGGLING_WILT : 0, 1 - health);
      this.renderer.update(entry.handle, growth, bloom, seeded, wilt);
    }
  }

  private dropDead(garden: Garden): void {
    this.deaths = garden.deaths;
    const living = new Set(garden.plants.map((p) => p.id));
    for (const [id, entry] of this.drawn) {
      if (living.has(id)) continue;
      this.renderer.remove(entry.handle);
      this.drawn.delete(id);
    }
  }

  /** hides the patches of plants the camera can't see; see PlantBatch.cull */
  cull(camera: Camera, planetRadius: number, maxDepth: number): void {
    this.renderer.cull(camera.position, camera.getWorldDirection(_v), planetRadius, maxDepth);
  }
}

/** places a plant's mesh, with a per-plant spin and size wobble */
export function plantMatrix(p: Plant, out: Matrix4): Matrix4 {
  const h = mix32(p.id + 1);
  const yaw = (h / 4294967296) * Math.PI * 2;
  const size = 0.9 + ((h >>> 8) % 1000) / 5000;
  _q.setFromUnitVectors(_y, p.dir).multiply(_spin.setFromAxisAngle(_y, yaw));
  // sink a little so the base never floats over a facet edge
  _v.copy(p.position).addScaledVector(p.dir, -0.08);
  return out.compose(_v, _q, _s.setScalar(size));
}

/** where a plant's centre of mass is, for aiming the beam and picking */
export function plantCenter(p: Plant, out: Vector3): Vector3 {
  return out.copy(p.position).addScaledVector(p.dir, p.height * grownFraction(p.growth) * 0.5);
}

/** Ground marker under the cursor, sized to whatever it's pointing at. */
export class CursorRing {
  readonly object: Mesh;
  private readonly material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    // drawn over the terrain so sloping facets can't hide it
    depthTest: false,
    fog: false,
  });

  constructor() {
    this.object = new Mesh(new RingGeometry(0.82, 1, 32), this.material);
    this.object.renderOrder = 2;
    this.object.visible = false;
  }

  show(position: Vector3, normal: Vector3, radius: number, color: Color, opacity: number): void {
    this.object.visible = true;
    this.object.position.copy(position).addScaledVector(normal, 0.06);
    this.object.quaternion.setFromUnitVectors(_z, normal);
    this.object.scale.setScalar(radius);
    this.material.color.copy(color);
    this.material.opacity = opacity;
  }

  hide(): void {
    this.object.visible = false;
  }
}

/** The grow beam: a shimmering column from the robot's head to a plant. */
export class GrowBeam {
  readonly object: Mesh;
  private t = 0;

  constructor() {
    const mat = new MeshBasicNodeMaterial({
      color: new Color('#8ffff0'),
      transparent: true,
      opacity: 0.55,
      blending: AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.object = new Mesh(new CylinderGeometry(1, 1, 1, 6, 1, true), mat);
    this.object.visible = false;
  }

  show(from: Vector3, to: Vector3, dt: number): void {
    this.t += dt;
    const d = _v.subVectors(to, from);
    const len = d.length();
    this.object.visible = true;
    this.object.position.copy(from).addScaledVector(d, 0.5);
    this.object.quaternion.setFromUnitVectors(_y, d.divideScalar(len));
    const w = 0.05 + Math.sin(this.t * 30) * 0.015;
    this.object.scale.set(w, len, w);
  }

  hide(): void {
    this.object.visible = false;
  }
}

const _m = new Matrix4();
const _q = new Quaternion();
const _spin = new Quaternion();
const _v = new Vector3();
const _s = new Vector3();
const _y = new Vector3(0, 1, 0);
const _z = new Vector3(0, 0, 1);
