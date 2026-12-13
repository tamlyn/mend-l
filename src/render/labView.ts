import { BoxGeometry, Color, CylinderGeometry, Group, Mesh, Quaternion, SphereGeometry, Vector3, type BufferGeometry } from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import type { Planet } from '../sim/planet';

const HULL = new Color('#d8d0c8');
const TRIM = new Color('#e0a23c');
const DARK = new Color('#4a4252');
const LIGHT = new Color('#8ffff0');
/** seconds per blink of the beacon while the lab waits to be found */
const BLINK = 1.6;

/**
 * The ship's genome lab, which came down in one piece just beyond the top of
 * the landslide: a drum of hull on its side, half sunk in the dust, with a
 * dome, a bent mast and a beacon that blinks until the robot finds it.
 */
export class LabView {
  readonly object = new Group();
  /** where it lies once it has come down */
  readonly restPosition = new Vector3();
  readonly restQuaternion = new Quaternion();
  private readonly beacon: MeshStandardNodeMaterial;
  private readonly window: MeshStandardNodeMaterial;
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

    const hull = mat(HULL, 0.5);
    const trim = mat(TRIM, 0.55);
    const dark = mat(DARK, 0.8);
    this.window = mat(LIGHT, 0.3);
    this.window.emissive = LIGHT.clone();
    this.window.emissiveIntensity = 0.4;
    this.beacon = mat(new Color('#ff7ab8'), 0.4);
    this.beacon.emissive = new Color('#ff5aa8');

    // the drum lies along local Z, tipped a little as it came to rest
    const body = new Group();
    body.rotation.set(0.08, 0, 0.12);
    this.object.add(body);
    const add = (geo: BufferGeometry, m: MeshStandardNodeMaterial, x: number, y: number, z: number): Mesh => {
      const mesh = new Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      body.add(mesh);
      return mesh;
    };
    add(new CylinderGeometry(1.6, 1.6, 5, 8), hull, 0, 1.1, 0).rotation.x = Math.PI / 2;
    for (const z of [-2.2, 2.2]) add(new CylinderGeometry(1.75, 1.75, 0.35, 8), trim, 0, 1.1, z).rotation.x = Math.PI / 2;
    add(new SphereGeometry(1.1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), this.window, 0, 2.4, 0.6);
    add(new BoxGeometry(2.2, 0.6, 0.08), this.window, 0, 1.3, -2.58);
    add(new BoxGeometry(0.5, 0.5, 1.2), dark, 1.2, 0.5, -1.4);
    const mast = add(new CylinderGeometry(0.05, 0.07, 2.4, 4), dark, -0.6, 3.2, -1.2);
    mast.rotation.z = 0.5;
    add(new SphereGeometry(0.16, 8, 6), this.beacon, -1.15, 4.25, -1.2);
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
    this.window.emissiveIntensity = found ? 1.6 : 0.4;
  }
}

function mat(color: Color, roughness: number): MeshStandardNodeMaterial {
  return new MeshStandardNodeMaterial({ color, roughness, flatShading: true });
}
