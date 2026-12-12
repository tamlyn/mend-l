import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  TorusGeometry,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
} from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { Rng } from '../core/Seed';
import type { Wreck } from '../sim/wreck';

const FRAGMENTS = 140;
/**
 * How much faster or slower than the orbit the fastest and slowest debris
 * goes, as a fraction. Debris on slightly different orbits drifts apart, so
 * this sets how quickly the cluster spreads into a ring: about half way round
 * after an hour.
 */
const SHEAR = 0.02;
/** how far the explosion throws debris from the ship, in metres */
const BURST = 7;
/** seconds for the explosion to throw it that far */
const BURST_TIME = 1.2;
const HULL = new Color('#d8d0c8');
const TRIM = new Color('#e0a23c');
const DARK = new Color('#4a4252');

interface Fragment {
  /** where round the orbit it sits relative to the ship, in radians, once the burst has settled */
  phase: number;
  /** how much faster than the orbit it goes, as a fraction */
  drift: number;
  /** how far above the orbit it settles, in metres */
  lift: number;
  /** how far off the orbit's plane it settles, in metres */
  rise: number;
  spin: Vector3;
  spinRate: number;
}

/**
 * The seed ship in orbit, whole for the start of the intro and then as the
 * debris it broke into. The debris starts as a tight cluster where the ship
 * came apart and spreads round the orbit over the game, like a ring still
 * forming.
 */
export class WreckView {
  readonly object = new Group();
  private readonly ship = buildShip();
  private readonly debris: InstancedMesh;
  private readonly fragments: Fragment[] = [];
  private readonly scales: Vector3[] = [];

  constructor(private readonly wreck: Wreck) {
    const rng = new Rng(0x5e3d);
    this.debris = new InstancedMesh(jaggedChunk(rng), new MeshStandardNodeMaterial({ flatShading: true, roughness: 0.6 }), FRAGMENTS);
    this.debris.frustumCulled = false;
    const c = new Color();
    for (let i = 0; i < FRAGMENTS; i++) {
      this.fragments.push({
        phase: rng.range(-1, 1) * 0.05,
        drift: rng.range(-1, 1) * SHEAR,
        lift: rng.range(-1, 1) * 3,
        rise: rng.range(-1, 1) * 2.5,
        spin: new Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize(),
        spinRate: rng.range(0.2, 1.5),
      });
      // mostly small bits, with the odd big piece of hull
      const size = rng.chance(0.08) ? rng.range(1.5, 2.8) : rng.range(0.25, 1);
      this.scales.push(new Vector3(size * rng.range(0.6, 1.6), size * rng.range(0.3, 1), size * rng.range(0.6, 1.4)));
      this.debris.setColorAt(i, c.copy(rng.pick([HULL, HULL, HULL, TRIM, DARK])).offsetHSL(0, 0, rng.range(-0.08, 0.04)));
    }
    this.object.add(this.ship, this.debris);
  }

  /** @param since seconds since the ship broke up, negative before */
  sync(since: number): void {
    const w = this.wreck;
    this.ship.visible = since < 0;
    this.debris.visible = since >= 0;
    if (since < 0) {
      // nose first along the orbit, belly to the planet
      const pos = w.at(w.speed * since, w.radius, this.ship.position);
      const ahead = w.at(w.speed * since + 0.01, w.radius, _a).sub(pos).normalize();
      _up.copy(pos).normalize();
      _side.crossVectors(_up, ahead);
      this.ship.quaternion.setFromRotationMatrix(_m.makeBasis(_side, _up, ahead));
      return;
    }
    const burst = 1 - Math.exp(-since / BURST_TIME);
    // thrown outwards at first, so it starts fast and slows
    const thrown = burst * BURST;
    for (const [i, f] of this.fragments.entries()) {
      const phase = w.speed * since * (1 + f.drift) + f.phase * burst;
      w.at(phase, w.radius + f.lift * burst, _p).addScaledVector(w.normal, f.rise * burst);
      _p.addScaledVector(f.spin, thrown * 0.3);
      _q.setFromAxisAngle(f.spin, f.spinRate * since + i);
      this.debris.setMatrixAt(i, _m.compose(_p, _q, this.scales[i] as Vector3));
    }
    this.debris.instanceMatrix.needsUpdate = true;
  }

  /** where the ship is at `since`, for the robot to fall from */
  shipPosition(since: number, out: Vector3): Vector3 {
    return this.wreck.at(this.wreck.speed * since, this.wreck.radius, out);
  }
}

/** a long hull with a ring, engines and solar wings, about ten metres long, nose along +Z */
function buildShip(): Group {
  const ship = new Group();
  const hull = mat(HULL, 0.5);
  const trim = mat(TRIM, 0.55);
  const dark = mat(DARK, 0.8);
  const glow = mat(new Color('#8ffff0'), 0.3);
  glow.emissive = new Color('#8ffff0');
  glow.emissiveIntensity = 2;
  const add = (geo: BufferGeometry, m: MeshStandardNodeMaterial, x: number, y: number, z: number): Mesh => {
    const mesh = new Mesh(geo, m);
    mesh.position.set(x, y, z);
    ship.add(mesh);
    return mesh;
  };
  add(new BoxGeometry(1.8, 1.6, 7), hull, 0, 0, 0);
  add(new ConeGeometry(1.1, 2.4, 6), trim, 0, 0, 4.7).rotation.x = Math.PI / 2;
  add(new TorusGeometry(2.4, 0.35, 6, 12), hull, 0, 0, 1.2);
  add(new BoxGeometry(0.4, 0.4, 2.2), dark, 0, 0, 1.2);
  for (const side of [-1, 1]) {
    add(new BoxGeometry(3.2, 0.08, 1.4), dark, side * 3, 0, -1.5);
    add(new CylinderGeometry(0.45, 0.6, 1.4, 6), dark, side * 0.55, 0, -4).rotation.x = Math.PI / 2;
    add(new CylinderGeometry(0.4, 0.4, 0.1, 6), glow, side * 0.55, 0, -4.75).rotation.x = Math.PI / 2;
  }
  return ship;
}

function mat(color: Color, roughness: number): MeshStandardNodeMaterial {
  return new MeshStandardNodeMaterial({ color, roughness, flatShading: true });
}

/** a twisted box, so debris doesn't look like building blocks */
function jaggedChunk(rng: Rng): BufferGeometry {
  const geo = new BoxGeometry(1, 1, 1);
  const pos = geo.getAttribute('position') as BufferAttribute;
  const moved = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i)},${pos.getY(i)},${pos.getZ(i)}`;
    let d = moved.get(key);
    if (!d) {
      d = [rng.range(-0.25, 0.25), rng.range(-0.25, 0.25), rng.range(-0.25, 0.25)];
      moved.set(key, d);
    }
    pos.setXYZ(i, pos.getX(i) + d[0], pos.getY(i) + d[1], pos.getZ(i) + d[2]);
  }
  geo.computeVertexNormals();
  return geo;
}

const _p = new Vector3();
const _a = new Vector3();
const _up = new Vector3();
const _side = new Vector3();
const _q = new Quaternion();
const _m = new Matrix4();
