import {
  AdditiveBlending,
  Color,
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
import type { Garden, Plant } from '../sim/garden';
import { PlantRenderer, type FlowerState, type PlantHandle } from './plants';

/** a seedling's size relative to the mature plant */
const SEEDLING_SCALE = 0.3;

/** fraction of a plant's mature size at a growth level, easing out */
export function plantScale(growth: number): number {
  return SEEDLING_SCALE + (1 - SEEDLING_SCALE) * (1 - (1 - growth) * (1 - growth));
}

/**
 * Draws the garden: keeps each plant's mesh in step with its growth and
 * life cycle, touching only the plants whose look has changed.
 */
export class GardenView {
  readonly object = new Group();
  private readonly renderer = new PlantRenderer(this.object);
  private readonly drawn = new Map<number, { handle: PlantHandle; key: string }>();

  sync(garden: Garden): void {
    for (const p of garden.plants) {
      let entry = this.drawn.get(p.id);
      if (!entry) {
        entry = { handle: this.renderer.add(p.genome), key: '' };
        this.drawn.set(p.id, entry);
      }
      const scale = Math.round(plantScale(p.growth) * 200) / 200;
      const flowers = flowerState(p);
      const key = `${scale}:${flowers}`;
      if (key === entry.key) continue;
      entry.key = key;
      this.renderer.update(entry.handle, plantMatrix(p, scale, _m), flowers);
    }
  }
}

function flowerState(p: Plant): FlowerState {
  if (p.phase === 'flowering') return 'flower';
  if (p.phase === 'seeding' && p.seeds > 0) return 'seed';
  return 'none';
}

/** places a plant's mesh, with a per-plant spin and size wobble */
export function plantMatrix(p: Plant, scale: number, out: Matrix4): Matrix4 {
  const h = mix32(p.id + 1);
  const yaw = (h / 4294967296) * Math.PI * 2;
  const size = scale * (0.9 + ((h >>> 8) % 1000) / 5000);
  _q.setFromUnitVectors(_y, p.dir).multiply(_spin.setFromAxisAngle(_y, yaw));
  // sink a little so the base never floats over a facet edge
  _v.copy(p.position).addScaledVector(p.dir, -0.08);
  return out.compose(_v, _q, _s.setScalar(size));
}

/** where a plant's centre of mass is, for aiming the beam and picking */
export function plantCenter(p: Plant, out: Vector3): Vector3 {
  return out.copy(p.position).addScaledVector(p.dir, p.height * plantScale(p.growth) * 0.5);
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
