import { AdditiveBlending, Color, DoubleSide, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, Quaternion, RingGeometry, TetrahedronGeometry, Group, Vector3 } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { abs, normalFlat, uniform, vec3 } from 'three/tsl';
import { Rng } from '../core/Seed';
import { Facets, VIVID, crumple, ramp } from './facets';

/** a fireball's colours as it cools, from its first instant to its last */
export const FIRE = [new Color('#fff0c0').multiplyScalar(1.5), new Color('#ffc040'), new Color('#ff7a3a'), VIVID.coral, VIVID.magenta, VIVID.violet, new Color('#2c1a6a')];
/** the same for ground thrown up by an impact */
export const DUST = [new Color('#ffe2a0').multiplyScalar(1.3), VIVID.coral, new Color('#e09a80'), new Color('#c4787c'), new Color('#a0689a')];
const SHARDS = [VIVID.teal, VIVID.blue, VIVID.violet, VIVID.magenta, VIVID.coral, VIVID.amber].map((c) => c.clone().multiplyScalar(1.4));
/** the share of its time a puff takes to swell, before it shrinks away */
const SWELL = 0.16;

export interface BlastOptions {
  /** how far the fireball reaches, in metres */
  size: number;
  /** seconds until the last of it is gone */
  duration: number;
  colors?: readonly Color[];
  puffs?: number;
  shards?: number;
  /** keeps it above the ground: nothing is thrown below its own XZ plane */
  dome?: boolean;
}

/** something thrown out from the middle */
interface Thrown {
  dir: Vector3;
  reach: number;
  size: number;
  delay: number;
  spin: number;
}

/**
 * A low-poly explosion: faceted puffs that swell and cool from white hot
 * through coral and magenta to violet, shards of every colour flying past
 * them, and a rainbow shock ring racing out ahead. It's a pure function of
 * the time since it went off.
 */
export class Blast {
  readonly object = new Group();
  private readonly puffs: InstancedMesh;
  private readonly shards: InstancedMesh;
  private readonly ring: Mesh;
  private readonly ringFade = uniform(1);
  private readonly thrownPuffs: Thrown[] = [];
  private readonly thrownShards: Thrown[] = [];
  private readonly colors: readonly Color[];

  constructor(
    seed: number,
    private readonly options: BlastOptions,
  ) {
    const rng = new Rng(seed);
    const { puffs = 46, shards = 130, colors = FIRE, dome = false } = options;
    this.colors = colors;
    const thrown = (reach: number, size: number, delay: number): Thrown => {
      const dir = new Vector3(rng.gauss(), rng.gauss(), rng.gauss()).normalize();
      if (dome) dir.y = Math.abs(dir.y) * 0.45;
      return { dir, reach, size, delay, spin: rng.range(-9, 9) };
    };
    for (let i = 0; i < puffs; i++) {
      const out = Math.sqrt(i / puffs);
      this.thrownPuffs.push(thrown(out * rng.range(0.6, 1.15), rng.range(0.2, 0.38) * (1.25 - out * 0.6) * (dome ? 0.45 : 1), out * 0.12 + rng.range(0, 0.12)));
    }
    for (let i = 0; i < shards; i++) this.thrownShards.push(thrown(rng.range(0.9, 2.6), rng.range(0.02, 0.07), rng.range(0, 0.05)));

    // each facet is a little darker the more it turns away, since nothing lights it
    const puffMaterial = new MeshBasicNodeMaterial({ fog: false });
    puffMaterial.colorNode = vec3(abs(normalFlat.z).mul(0.75).add(0.3));
    this.puffs = new InstancedMesh(crumple(new IcosahedronGeometry(1, 1), 0.13, rng), puffMaterial, puffs);
    this.shards = new InstancedMesh(new TetrahedronGeometry(1).scale(1, 0.3, 1.5), new MeshBasicNodeMaterial({ fog: false }), shards);
    for (const mesh of [this.puffs, this.shards]) mesh.frustumCulled = false;
    for (let i = 0; i < puffs; i++) this.puffs.setColorAt(i, _color.set('#ffffff'));
    for (let i = 0; i < shards; i++) this.shards.setColorAt(i, rng.pick(SHARDS));

    const band = new Facets(rng, 0);
    const wheel = [...SHARDS, SHARDS[0] as Color];
    band.add(crumple(new RingGeometry(0.88, 1, 32, 1).rotateX(-Math.PI / 2), 0.012, rng), (p) => ramp(wheel, Math.atan2(p.z, p.x) / (Math.PI * 2) + 0.5, _color).clone());
    const ringMaterial = new MeshBasicNodeMaterial({ vertexColors: true, transparent: true, side: DoubleSide, blending: AdditiveBlending, depthWrite: false, fog: false });
    ringMaterial.opacityNode = this.ringFade;
    this.ring = new Mesh(band.build(), ringMaterial);
    this.object.add(this.puffs, this.shards, this.ring);
    this.sync(-1);
  }

  /** @param since seconds since it went off, or negative before */
  sync(since: number): void {
    const { size, duration } = this.options;
    const t = since / duration;
    // kept in the scene before it goes off, though too small to see, so its shaders are ready in time
    this.object.visible = t < 1;
    if (t >= 1) return;
    const live = t > 0;
    this.ring.scale.setScalar(live ? size * 3 * (1 - Math.pow(1 - Math.min(1, t * 1.6), 2.5)) + 1e-4 : 1e-4);
    this.ringFade.value = live ? Math.max(0, 1 - t * 2.8) * 0.9 : 0;

    for (const [i, p] of this.thrownPuffs.entries()) {
      const k = Math.min(1, Math.max(0, (t - p.delay) / (1 - p.delay)));
      const swell = k < SWELL ? 1 - Math.pow(1 - k / SWELL, 3) : Math.pow(1 - (k - SWELL) / (1 - SWELL), 0.8);
      this.place(this.puffs, i, p, 1 - Math.exp(-k * 5), swell * p.size * size, k * 0.25);
      this.puffs.setColorAt(i, ramp(this.colors, k * 1.1 + p.reach * 0.28 + p.spin * 0.016 - 0.05, _color));
    }
    for (const [i, s] of this.thrownShards.entries()) {
      const k = Math.min(1, Math.max(0, t - s.delay));
      this.place(this.shards, i, s, 1 - Math.pow(1 - k, 2), live ? s.size * size * Math.min(1, k * 20) * Math.pow(1 - k, 0.7) : 0, t);
    }
    this.puffs.instanceMatrix.needsUpdate = this.shards.instanceMatrix.needsUpdate = true;
    if (this.puffs.instanceColor) this.puffs.instanceColor.needsUpdate = true;
  }

  private place(mesh: InstancedMesh, i: number, thrown: Thrown, out: number, scale: number, turn: number): void {
    _p.copy(thrown.dir).multiplyScalar(out * thrown.reach * this.options.size);
    _q.setFromAxisAngle(_axis.set(thrown.dir.z, thrown.dir.x, thrown.dir.y).normalize(), thrown.spin * turn + i);
    mesh.setMatrixAt(i, _m.compose(_p, _q, _s.setScalar(scale)));
  }
}

const _p = new Vector3();
const _s = new Vector3();
const _axis = new Vector3();
const _q = new Quaternion();
const _m = new Matrix4();
const _color = new Color();
