import { Color, CylinderGeometry, Group, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { heightFromTrait } from '../sim/genome';
import { stageOf, type Experiment, type Lab } from '../sim/lab';
import type { Planet } from '../sim/planet';
import { GrowBeam, grownFraction } from './gardenView';
import { PlantRenderer, type PlantHandle } from './plants';

/** how high a bed's soil is above the ground, in metres */
const BED_HEIGHT = 0.3;
/** where the grow ray comes from, above the lab's dome, in metres above the ground */
const EMITTER_HEIGHT = 3.6;

interface Bed {
  /** where a plant on it stands */
  readonly top: Vector3;
  readonly up: Vector3;
  readonly beam: GrowBeam;
  plant: { experiment: Experiment; group: Group; renderer: PlantRenderer; handle: PlantHandle; key: string } | null;
}

/**
 * The lab's growing beds, and what's growing on them under the lab's grow
 * ray. Each plant gets its own little batch, dropped when its seeds are
 * collected, because the garden's batches never give plants back.
 */
export class ChamberView {
  readonly object = new Group();
  private readonly beds: Bed[];
  private readonly emitter: Vector3;

  constructor(planet: Planet) {
    const { lab, beds } = planet.basin;
    this.emitter = planet.surfacePoint(lab.dir).addScaledVector(lab.dir, EMITTER_HEIGHT);
    const frame = material(new Color('#d8d0c8'), 0.5);
    const soil = material(new Color('#5a3e36'), 0.95);
    const rim = material(new Color('#8ffff0'), 0.3);
    rim.emissive = new Color('#8ffff0');
    rim.emissiveIntensity = 1.2;
    this.beds = beds.map(({ dir, radius }) => {
      const up = dir.clone();
      const ground = planet.surfacePoint(dir);
      const turn = new Quaternion().setFromUnitVectors(_y, up);
      const box = new Group();
      box.position.copy(ground);
      box.quaternion.copy(turn);
      const add = (mesh: Mesh, y: number): void => {
        mesh.position.y = y;
        mesh.castShadow = mesh.receiveShadow = true;
        box.add(mesh);
      };
      // sunk a little, so it sits flush on sloping facets
      add(new Mesh(new CylinderGeometry(radius, radius * 1.08, BED_HEIGHT + 0.3, 8), frame), (BED_HEIGHT - 0.3) / 2);
      add(new Mesh(new CylinderGeometry(radius * 0.86, radius * 0.86, 0.04, 8), soil), BED_HEIGHT + 0.01);
      add(new Mesh(new CylinderGeometry(radius * 1.01, radius * 1.01, 0.05, 8), rim), BED_HEIGHT - 0.05);
      this.object.add(box);
      const bed: Bed = { top: ground.clone().addScaledVector(up, BED_HEIGHT), up, beam: new GrowBeam(), plant: null };
      this.object.add(bed.beam.object);
      return bed;
    });
    this.object.visible = false;
  }

  /** @param found whether the robot has found the lab, which sets its beds out */
  sync(lab: Lab, found: boolean, dt: number): void {
    this.object.visible = found;
    if (!found) return;
    for (const [i, bed] of this.beds.entries()) {
      const e = lab.beds[i] ?? null;
      if (bed.plant?.experiment !== e) this.replant(bed, e);
      const plant = bed.plant;
      if (!plant) {
        bed.beam.hide();
        continue;
      }
      const { growth, bloom, seeded } = stageOf(plant.experiment);
      const key = `${Math.round(growth * 200)}:${Math.round(bloom * 20)}:${seeded}`;
      if (key !== plant.key) {
        plant.key = key;
        plant.renderer.update(plant.handle, growth, bloom, seeded);
      }
      if (plant.experiment.harvest) {
        bed.beam.hide();
        continue;
      }
      const height = heightFromTrait(plant.experiment.seed.genome.traits.height) * grownFraction(growth);
      bed.beam.show(this.emitter, _v.copy(bed.top).addScaledVector(bed.up, height * 0.5), dt);
    }
  }

  private replant(bed: Bed, e: Experiment | null): void {
    if (bed.plant) this.object.remove(bed.plant.group);
    bed.plant = null;
    if (!e) return;
    const group = new Group();
    const renderer = new PlantRenderer(group);
    const matrix = _m.compose(bed.top, _q.setFromUnitVectors(_y, bed.up), _s.setScalar(1));
    bed.plant = { experiment: e, group, renderer, handle: renderer.add(e.seed.genome.traits, matrix), key: '' };
    this.object.add(group);
  }
}

function material(color: Color, roughness: number): MeshStandardNodeMaterial {
  return new MeshStandardNodeMaterial({ color, roughness, flatShading: true });
}

const _m = new Matrix4();
const _q = new Quaternion();
const _s = new Vector3();
const _v = new Vector3();
const _y = new Vector3(0, 1, 0);
