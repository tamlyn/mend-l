import { Group, Matrix4, Quaternion, Vector3 } from 'three';
import { Rng, hashString } from '../core/Seed';
import { CATALOGUE } from '../sim/catalogue';
import type { Planet } from '../sim/planet';
import { PlantRenderer } from './plants';

/** how many holograms on the landslide, and on the rest of the floor */
const ON_SLIDE = 90;
const ON_FLOOR = 110;
/** how far from where the robot lands the nearest can be, in metres, so none stands in its face */
const CLEARANCE = 7;
/** catalogue species and how often each shows */
const MIX: [name: string, weight: number][] = [
  ['Tuftling', 4],
  ['Violet spire', 2],
  ['Coral fan', 2],
  ['Pip gourd', 1],
  ['Puff tree', 2],
  ['Glow reed', 1],
];

/**
 * The basin as Mend-L wants it: real species from the catalogue as
 * holograms, all over the floor and thickest up the landslide, the way out.
 */
export class GhostGarden {
  readonly object = new Group();

  constructor(planet: Planet) {
    const { center, slide, spawn } = planet.basin;
    const rng = new Rng(planet.seed ^ hashString('ghost garden'));
    const renderer = new PlantRenderer(this.object, 'hologram');
    const species = MIX.map(([name, weight]) => ({ traits: CATALOGUE.find((c) => c.name === name)!.genome.traits, weight }));
    const total = species.reduce((sum, s) => sum + s.weight, 0);
    const r = planet.radius;
    let slideCount = 0;
    let floorCount = 0;
    for (let tries = 0; tries < 5000 && (slideCount < ON_SLIDE || floorCount < ON_FLOOR); tries++) {
      const onSlide = slideCount < ON_SLIDE && (floorCount >= ON_FLOOR || rng.chance(0.5));
      const bearing = onSlide ? rng.range(-0.4, 0.4) : rng.range(-Math.PI, Math.PI);
      const distance = onSlide ? rng.range(28, 66) : Math.sqrt(rng.float()) * 46;
      const tangent = _t.copy(slide).applyAxisAngle(center, bearing);
      const dir = _d.copy(center).applyAxisAngle(_a.crossVectors(center, tangent).normalize(), distance / r);
      if (dir.angleTo(spawn) * r < CLEARANCE) continue;
      if (onSlide ? planet.rubble(dir) < 0.3 : !planet.onFloor(dir, 2)) continue;
      if (onSlide) slideCount++;
      else floorCount++;

      let pick = rng.float() * total;
      const s = species.find((x) => (pick -= x.weight) <= 0) ?? species[0]!;
      const pos = planet.surfacePoint(dir, _p).addScaledVector(dir, -0.08);
      _q.setFromUnitVectors(_y, dir).multiply(_spin.setFromAxisAngle(_y, rng.range(0, Math.PI * 2)));
      const handle = renderer.add(s.traits, _m.compose(pos, _q, _s.setScalar(rng.range(0.8, 1.2))));
      renderer.update(handle, 1, 1, false);
    }
  }
}

const _t = new Vector3();
const _d = new Vector3();
const _a = new Vector3();
const _p = new Vector3();
const _s = new Vector3();
const _y = new Vector3(0, 1, 0);
const _q = new Quaternion();
const _spin = new Quaternion();
const _m = new Matrix4();
