import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  OctahedronGeometry,
  Quaternion,
  Vector3,
} from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HOP_HEIGHT, MAX_HOPPERS, MAX_MOTHS, type Fauna, type Hopper, type Moth } from '../sim/fauna';
import type { Genome } from '../sim/genome';
import type { Plant } from '../sim/garden';
import type { Planet } from '../sim/planet';
import { plantColors } from './plants';
import { plantGeometry } from './plantMesh';
import { plantMatrix, plantScale } from './gardenView';

/** how far out, in metres, a moth starts dropping onto the flower it's heading for */
const LANDING = 3;

/** glowing parts are pushed past 1 so bloom catches them */
const MOTH_BODY = new Color('#f4eaff').multiplyScalar(1.6);
const MOTH_WING = new Color('#9ffcf0').multiplyScalar(1.3);
const SEED = new Color('#f4e6c0').multiplyScalar(1.8);
const HOPPER_COATS = ['#e7a3c4', '#9fd8c8', '#c8b4f0', '#f0c49c'].map((c) => new Color(c));
const HOPPER_TAILS = ['#ffd0f0', '#8ffff0', '#e0c8ff', '#fff0b0'].map((c) => new Color(c).multiplyScalar(1.8));

/**
 * Draws the animals: glowing moths with flapping wings, and hoppers that
 * bound along the ground with a glowing tail and any seed they're carrying.
 */
export class FaunaView {
  readonly object = new Group();
  private readonly mothBodies: InstancedMesh;
  private readonly wings: InstancedMesh;
  private readonly hopperBodies: InstancedMesh;
  private readonly tails: InstancedMesh;
  private readonly seeds: InstancedMesh;
  /** each moth's last facing, so it doesn't snap round while hovering */
  private readonly facing = new Map<number, Vector3>();
  /** where each moth is drawn, easing after where the simulation puts it */
  private readonly drawn = new Map<number, Vector3>();
  private t = 0;

  constructor(private readonly planet: Planet) {
    const glow = new MeshBasicNodeMaterial({ side: DoubleSide });
    this.mothBodies = instanced(new OctahedronGeometry(1).scale(0.045, 0.045, 0.12), glow, MAX_MOTHS);
    this.wings = instanced(wingGeometry(), glow, MAX_MOTHS * 2);
    const coat = new MeshStandardNodeMaterial({ vertexColors: true, flatShading: true, roughness: 0.8 });
    this.hopperBodies = instanced(hopperGeometry(), coat, MAX_HOPPERS);
    this.hopperBodies.castShadow = true;
    this.tails = instanced(new IcosahedronGeometry(1, 0).scale(0.07, 0.07, 0.07).translate(0, 0.3, -0.3), glow, MAX_HOPPERS);
    this.seeds = instanced(new IcosahedronGeometry(1, 0).scale(0.07, 0.07, 0.07).translate(0, 0.36, 0.38), glow, MAX_HOPPERS);
    this.object.add(this.mothBodies, this.wings, this.hopperBodies, this.tails, this.seeds);
  }

  sync(fauna: Fauna, dt: number): void {
    this.t += dt;
    fauna.moths.forEach((m, i) => this.poseMoth(m, i, dt));
    this.mothBodies.count = fauna.moths.length;
    this.wings.count = fauna.moths.length * 2;
    let seeds = 0;
    fauna.hoppers.forEach((h, i) => {
      this.poseHopper(h, i);
      this.tails.setMatrixAt(i, _m);
      this.tails.setColorAt(i, HOPPER_TAILS[h.id % HOPPER_TAILS.length] as Color);
      if (h.seed) this.seeds.setMatrixAt(seeds++, _m);
    });
    this.hopperBodies.count = this.tails.count = fauna.hoppers.length;
    this.seeds.count = seeds;
    for (const mesh of [this.mothBodies, this.wings, this.hopperBodies, this.tails, this.seeds]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private poseMoth(m: Moth, i: number, dt: number): void {
    let facing = this.facing.get(m.id);
    if (!facing) {
      facing = new Vector3();
      this.facing.set(m.id, facing);
    }
    if (m.velocity.lengthSq() > 0.05) facing.copy(m.velocity).normalize();
    const flying = m.feeding <= 0;
    const bob = flying ? Math.sin(this.t * 3 + m.id) * 0.12 : 0;
    this.planet.surfacePoint(m.dir, _p).addScaledVector(m.dir, m.altitude + bob);
    if (m.target) {
      const near = flying ? 1 - (m.dir.distanceTo(m.target.dir) * this.planet.radius) / LANDING : 1;
      if (near > 0) _p.lerp(flowerSite(m.target, m.id, _site), near * near * (3 - 2 * near));
    }
    let drawn = this.drawn.get(m.id);
    if (!drawn) {
      drawn = _p.clone();
      this.drawn.set(m.id, drawn);
    }
    // eases take-offs, which jump from the flower back to cruising height
    drawn.lerp(_p, 1 - Math.exp(-dt * 8));
    _p.copy(drawn);
    orient(m.dir, facing, _q);
    const size = Math.min(1, Math.max(0, m.emerged) * 1.5);
    _m.compose(_p, _q, _s.setScalar(size));
    this.mothBodies.setMatrixAt(i, _m);
    this.mothBodies.setColorAt(i, MOTH_BODY);
    // quick beats in flight, slow fanning while feeding
    const phase = this.t + m.id * 0.37;
    const flap = flying ? 0.2 + Math.sin(phase * 28) * 0.7 : 0.9 + Math.sin(phase * 4) * 0.3;
    const wing = m.pollen ? pollenColor(m.pollen) : MOTH_WING;
    for (const side of [1, -1]) {
      _w.makeRotationZ(flap * side).scale(_s.set(side, 1, 1));
      this.wings.setMatrixAt(i * 2 + (side > 0 ? 0 : 1), _wm.multiplyMatrices(_m, _w));
      this.wings.setColorAt(i * 2 + (side > 0 ? 0 : 1), wing);
    }
  }

  /** leaves the hopper's matrix in `_m` for its tail and seed */
  private poseHopper(h: Hopper, i: number): void {
    const k = h.hop < 1 ? Math.sin(Math.PI * h.hop) : 0;
    // rises out of the ground when it arrives
    const height = k * HOP_HEIGHT - (1 - h.emerged) * 0.7;
    this.planet.surfacePoint(h.dir, _p).addScaledVector(h.dir, height);
    orient(h.dir, h.heading, _q);
    // stretches mid-air
    _m.compose(_p, _q, _s.set(1 - k * 0.08, 1 + k * 0.2, 1 - k * 0.08));
    this.hopperBodies.setMatrixAt(i, _m);
    this.hopperBodies.setColorAt(i, HOPPER_COATS[h.id % HOPPER_COATS.length] as Color);
  }
}

/** one of the plant's flowers in world space, picked by `id`, with a little clearance */
function flowerSite(p: Plant, id: number, out: Vector3): Vector3 {
  const sites = plantGeometry(p.genome).sites;
  const site = sites[id % sites.length];
  if (!site) return out.copy(p.position).addScaledVector(p.dir, p.height);
  return out.copy(site).applyMatrix4(plantMatrix(p, plantScale(p.growth), _pm)).addScaledVector(p.dir, 0.08);
}

const pollenColors = new WeakMap<Genome, Color>();

/** wings take on the colour of the pollen a moth carries */
function pollenColor(g: Genome): Color {
  let c = pollenColors.get(g);
  if (!c) {
    c = plantColors(g).petal.multiplyScalar(1.6);
    pollenColors.set(g, c);
  }
  return c;
}

function instanced(geo: BufferGeometry, mat: MeshBasicNodeMaterial | MeshStandardNodeMaterial, capacity: number): InstancedMesh {
  const mesh = new InstancedMesh(geo, mat, capacity);
  mesh.count = 0;
  // animals roam the whole planet, so the template's bounds would cull wrongly
  mesh.frustumCulled = false;
  mesh.setColorAt(0, SEED);
  return mesh;
}

/** rotation with +Y along `up` and +Z along `forward` */
function orient(up: Vector3, forward: Vector3, out: Quaternion): Quaternion {
  _f.copy(forward).addScaledVector(up, -forward.dot(up)).normalize();
  _r.crossVectors(up, _f);
  return out.setFromRotationMatrix(_basis.makeBasis(_r, up, _f));
}

/** one wing reaching out along +X */
function wingGeometry(): BufferGeometry {
  const geo = new BufferGeometry();
  // prettier-ignore
  const v = [
    0, 0, 0.05,  0.3, 0, 0.12,  0.26, 0, -0.08,
    0, 0, 0.05,  0.26, 0, -0.08,  0.02, 0, -0.07,
  ];
  geo.setAttribute('position', new BufferAttribute(new Float32Array(v), 3));
  geo.computeVertexNormals();
  return geo;
}

/** a round body, head and long ears, facing +Z, with dark eyes baked into vertex colours */
function hopperGeometry(): BufferGeometry {
  const part = (geo: BufferGeometry, m: Matrix4, shade: number): BufferGeometry => {
    const g = (geo.index ? geo.toNonIndexed() : geo).applyMatrix4(m);
    g.deleteAttribute('uv');
    g.setAttribute('color', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(shade), 3));
    return g;
  };
  const at = (x: number, y: number, z: number, sx: number, sy: number, sz: number, tiltX = 0, tiltZ = 0): Matrix4 =>
    new Matrix4().compose(
      new Vector3(x, y, z),
      new Quaternion().setFromAxisAngle(_x, tiltX).multiply(new Quaternion().setFromAxisAngle(_z, tiltZ)),
      new Vector3(sx, sy, sz),
    );
  const ico = () => new IcosahedronGeometry(1, 0);
  const geo = mergeGeometries([
    part(ico(), at(0, 0.24, 0, 0.22, 0.2, 0.28), 1),
    part(ico(), at(0, 0.42, 0.22, 0.14, 0.13, 0.15), 1),
    part(new ConeGeometry(0.05, 0.3, 4), at(0.06, 0.62, 0.17, 1, 1, 1, -0.4, -0.3), 1),
    part(new ConeGeometry(0.05, 0.3, 4), at(-0.06, 0.62, 0.17, 1, 1, 1, -0.4, 0.3), 1),
    part(new OctahedronGeometry(1), at(0.075, 0.45, 0.33, 0.028, 0.028, 0.028), 0.08),
    part(new OctahedronGeometry(1), at(-0.075, 0.45, 0.33, 0.028, 0.028, 0.028), 0.08),
  ]);
  geo.computeVertexNormals();
  return geo;
}

const _m = new Matrix4();
const _w = new Matrix4();
const _wm = new Matrix4();
const _basis = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _f = new Vector3();
const _r = new Vector3();
const _x = new Vector3(1, 0, 0);
const _z = new Vector3(0, 0, 1);
const _site = new Vector3();
const _pm = new Matrix4();
