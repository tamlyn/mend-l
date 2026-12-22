import { BoxGeometry, Color, CylinderGeometry, Group, IcosahedronGeometry, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import { Rng } from '../core/Seed';
import type { Planet } from '../sim/planet';
import { Facets, VIVID, tube } from './facets';
import { labHull } from './seedShip';

const DARK = new Color('#3a2a74');
const LIGHT = new Color('#8ffff0');
/** seconds per blink of the beacon while the lab waits to be found */
const BLINK = 1.6;

/**
 * The ship's genome lab, which came down in one piece just beyond the top of
 * the landslide: the same drum that hung under the ship, half sunk in the
 * dust, with a hatch in each side, a dome, a bent mast and a beacon that
 * blinks until the robot finds it.
 */
export class LabView {
  readonly object = new Group();
  /** where it lies once it has come down */
  readonly restPosition = new Vector3();
  readonly restQuaternion = new Quaternion();
  private readonly beacon: MeshStandardNodeMaterial;
  private readonly lights = new MeshBasicNodeMaterial({ vertexColors: true });
  private t = 0;

  constructor(planet: Planet) {
    const { dir } = planet.basin.lab;
    this.object.position.copy(planet.surfacePoint(dir)).addScaledVector(dir, -0.5);
    // lying across the top of the landslide, so it's broadside on as the robot climbs out
    const along = new Vector3().crossVectors(dir, planet.basin.slide).normalize();
    const up = new Vector3(0, 1, 0);
    this.object.quaternion.setFromUnitVectors(up, dir);
    const local = along.applyQuaternion(this.object.quaternion.clone().invert());
    this.object.quaternion.multiply(new Quaternion().setFromAxisAngle(up, Math.atan2(local.x, local.z)));
    this.restPosition.copy(this.object.position);
    this.restQuaternion.copy(this.object.quaternion);

    this.beacon = new MeshStandardNodeMaterial({ color: new Color('#ff7ab8'), emissive: new Color('#ff5aa8'), roughness: 0.4, flatShading: true });

    // the drum lies along local Z, tipped a little as it came to rest
    const rng = new Rng(0x1ab);
    const solid = new Facets(rng);
    const glow = new Facets(rng, 0);
    const at = new Matrix4().makeTranslation(0, 1.1, 0);
    labHull(solid, glow, at);
    for (const side of [-1, 1]) {
      const hatch = at.clone().multiply(new Matrix4().makeRotationY((side * Math.PI) / 2));
      solid.add(tube([[1.4, 0.98], [1.78, 0.9]], 8), VIVID.violet, hatch);
      glow.add(tube([[1.7, 0.76], [1.82, 0.72]], 8), LIGHT, hatch);
      solid.add(tube([[1.75, 0.66], [1.86, 0.5, Math.PI / 8]], 8), DARK, hatch);
    }
    glow.add(new IcosahedronGeometry(0.95, 1).translate(0, 2.35, 0.3), LIGHT.clone().multiplyScalar(0.7));
    solid.add(new BoxGeometry(0.5, 0.5, 1.2).translate(1.2, 0.3, -1.6), DARK);
    solid.add(new CylinderGeometry(0.05, 0.07, 2.4, 4).rotateZ(0.5).translate(-0.6, 3.2, -1.2), DARK);
    const body = new Group();
    body.rotation.set(0.08, 0, 0.12);
    const hull = new Mesh(solid.build(), new MeshStandardNodeMaterial({ vertexColors: true, flatShading: true, roughness: 0.6 }));
    hull.castShadow = hull.receiveShadow = true;
    const beacon = new Mesh(new IcosahedronGeometry(0.16, 0), this.beacon);
    beacon.position.set(-1.15, 4.25, -1.2);
    body.add(hull, new Mesh(glow.build(), this.lights), beacon);
    this.object.add(body);
  }

  /** puts it back where it came to rest, after the intro has dropped it there */
  settle(): void {
    this.object.position.copy(this.restPosition);
    this.object.quaternion.copy(this.restQuaternion);
    this.object.visible = true;
  }

  /** @param found whether the robot has found it, which wakes it up */
  sync(dt: number, found: boolean): void {
    this.t += dt;
    const on = this.t % BLINK < 0.25;
    this.beacon.emissiveIntensity = found ? 1.5 : on ? 5 : 0.2;
    this.lights.color.setScalar(found ? 1.1 : 0.45);
  }
}
