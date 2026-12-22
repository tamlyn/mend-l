import { Group, InstancedMesh, Matrix4, Quaternion, TetrahedronGeometry, Vector3 } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { Traits } from '../sim/genome';
import { stageOf, type Experiment, type Lab } from '../sim/lab';
import { GrowBeam, grownFraction } from './gardenView';
import { matureHeight, plantGeometry, shapeOf } from './plantMesh';
import { PlantRenderer, plantColors, type PlantHandle } from './plants';

/** the biggest a plant on a bed gets, as the radius of a ball round it, in metres */
const FIT = 0.75;
/** how high above the soil the grow ray comes from, in metres */
const EMITTER = 2.35;
/** grains of pollen that fall while a flower's open */
const GRAINS = 40;

interface Bed {
  /** where a plant on it stands */
  readonly top: Vector3;
  readonly beam: GrowBeam;
  readonly pollen: InstancedMesh;
  plant: { experiment: Experiment; group: Group; renderer: PlantRenderer; handle: PlantHandle; scale: number; key: string } | null;
}

/**
 * What's growing on the lab's beds: each plant shoots up under the grow ray,
 * its flowers open and the chosen pollen drifts down on them. Each gets its
 * own little batch, dropped when its seeds are collected, because the
 * garden's batches never give plants back.
 */
export class ChamberView {
  readonly object = new Group();
  private readonly beds: Bed[];
  private t = 0;

  /** @param tops where a plant on each bed stands */
  constructor(tops: Vector3[]) {
    this.beds = tops.map((top) => {
      const pollen = new InstancedMesh(new TetrahedronGeometry(0.028), new MeshBasicNodeMaterial(), GRAINS);
      pollen.frustumCulled = false;
      const bed: Bed = { top, beam: new GrowBeam(), pollen, plant: null };
      this.object.add(bed.beam.object, pollen);
      return bed;
    });
  }

  sync(lab: Lab, dt: number): void {
    this.t += dt;
    for (const [i, bed] of this.beds.entries()) {
      const e = lab.beds[i] ?? null;
      if (bed.plant?.experiment !== e) this.replant(bed, e);
      const plant = bed.plant;
      bed.pollen.visible = false;
      bed.beam.hide();
      if (!plant) continue;
      const { growth, bloom, seeded } = stageOf(plant.experiment);
      const key = `${Math.round(growth * 200)}:${Math.round(bloom * 20)}:${seeded}`;
      if (key !== plant.key) {
        plant.key = key;
        plant.renderer.update(plant.handle, growth, bloom, seeded);
      }
      if (plant.experiment.harvest) continue;
      const height = matureHeight(shapeOf(plant.experiment.seed.genome.traits)) * plant.scale;
      const from = _a.copy(bed.top).setY(bed.top.y + EMITTER);
      bed.beam.show(from, _v.copy(bed.top).setY(bed.top.y + height * grownFraction(growth) * 0.5), dt);
      if (bloom > 0 && !seeded) this.dust(bed, height);
    }
  }

  /** pollen spiralling down round the flowers */
  private dust(bed: Bed, height: number): void {
    bed.pollen.visible = true;
    for (let i = 0; i < GRAINS; i++) {
      const k = (this.t * 0.5 + i / GRAINS) % 1;
      const angle = i * 2.4 + this.t * 1.5;
      const r = 0.12 + 0.45 * ((i * 0.618) % 1);
      _v.set(Math.cos(angle) * r, height + 0.5 - k * (height + 0.3), Math.sin(angle) * r).add(bed.top);
      bed.pollen.setMatrixAt(i, _m.compose(_v, _q.setFromAxisAngle(_y, angle * 2), _s.setScalar(Math.sin(k * Math.PI))));
    }
    bed.pollen.instanceMatrix.needsUpdate = true;
  }

  private replant(bed: Bed, e: Experiment | null): void {
    if (bed.plant) this.object.remove(bed.plant.group);
    bed.plant = null;
    if (!e) return;
    const { traits } = e.seed.genome;
    const group = new Group();
    const renderer = new PlantRenderer(group);
    const scale = fit(traits, FIT);
    const handle = renderer.add(traits, new Matrix4().compose(bed.top, new Quaternion(), new Vector3().setScalar(scale)));
    bed.plant = { experiment: e, group, renderer, handle, scale, key: '' };
    (bed.pollen.material as MeshBasicNodeMaterial).color = plantColors(e.pollen.genome.traits).petal.multiplyScalar(1.5);
    this.object.add(group);
  }
}

/** how much to shrink a plant by to fit it in a ball of this radius; small ones stay as they are */
export function fit(traits: Traits, radius: number): number {
  const { body } = plantGeometry(traits);
  if (!body.boundingSphere) body.computeBoundingSphere();
  return Math.min(1, radius / body.boundingSphere!.radius);
}

const _a = new Vector3();
const _v = new Vector3();
const _s = new Vector3();
const _q = new Quaternion();
const _m = new Matrix4();
const _y = new Vector3(0, 1, 0);
