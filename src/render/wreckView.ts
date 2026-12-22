import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { Rng } from '../core/Seed';
import type { Wreck } from '../sim/wreck';
import { VIVID, crumple } from './facets';
import { buildSeedShip, type ShipPart } from './seedShip';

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
/** how far the ship's own parts fly from where they were, in metres */
const PART_BURST = 9;
/** radians per second the habitat ring turns, for its gravity */
const RING_SPIN = 0.25;
const HULL = new Color('#eadcd8');
const DEBRIS_COLORS = [HULL, HULL, HULL, VIVID.amber, VIVID.coral, VIVID.violet, VIVID.teal, new Color('#4a4252')];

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
 * parts and debris it broke into. The debris starts as a tight cluster where the ship
 * came apart and spreads round the orbit over the game, like a ring still
 * forming.
 */
export class WreckView {
  readonly object = new Group();
  private readonly parts: { part: ShipPart; fragment: Fragment }[] = [];
  private readonly debris: InstancedMesh;
  private readonly fragments: Fragment[] = [];
  private readonly scales: Vector3[] = [];

  constructor(private readonly wreck: Wreck) {
    const rng = new Rng(0x5e3d);
    this.debris = new InstancedMesh(crumple(new BoxGeometry(1, 1, 1), 0.25, rng), new MeshStandardNodeMaterial({ flatShading: true, roughness: 0.6 }), FRAGMENTS);
    this.debris.frustumCulled = false;
    const c = new Color();
    const fragment = (spread: number): Fragment => ({
      phase: rng.range(-1, 1) * spread,
      drift: rng.range(-1, 1) * SHEAR,
      lift: rng.range(-1, 1) * 3,
      rise: rng.range(-1, 1) * 2.5,
      spin: new Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize(),
      spinRate: rng.range(0.2, 1.5),
    });
    for (let i = 0; i < FRAGMENTS; i++) {
      this.fragments.push(fragment(0.05));
      // mostly small bits, with the odd big piece of hull
      const size = rng.chance(0.08) ? rng.range(1.5, 2.8) : rng.range(0.25, 1);
      this.scales.push(new Vector3(size * rng.range(0.6, 1.6), size * rng.range(0.3, 1), size * rng.range(0.6, 1.4)));
      this.debris.setColorAt(i, c.copy(rng.pick(DEBRIS_COLORS)).offsetHSL(0, 0, rng.range(-0.08, 0.04)));
    }
    for (const part of buildSeedShip()) {
      this.parts.push({ part, fragment: fragment(0.02) });
      this.object.add(part.object);
    }
    this.object.add(this.debris);
  }

  /** @param since seconds since the ship broke up, negative before */
  sync(since: number): void {
    const w = this.wreck;
    this.debris.visible = since >= 0;
    this.syncParts(since);
    if (since < 0) return;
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

  /** each part in its place on the ship, and after the breakup flying outwards from it */
  private syncParts(since: number): void {
    const w = this.wreck;
    const after = Math.max(0, since);
    const burst = 1 - Math.exp(-after / BURST_TIME);
    for (const { part, fragment: f } of this.parts) {
      const { object, rest, lights, lab } = part;
      object.visible = !lab || since < 0;
      if (lights) lights.visible = since < 0;
      const phase = w.speed * since * (since < 0 ? 1 : 1 + f.drift) + f.phase * burst;
      const frame = this.frame(phase, _m);
      _p.copy(rest);
      if (part.ring) _p.applyAxisAngle(_z, Math.min(0, since) * RING_SPIN);
      _p.addScaledVector(_a.copy(rest).normalize(), burst * PART_BURST).applyMatrix4(frame);
      object.position.copy(_p).addScaledVector(_up, f.lift * burst).addScaledVector(w.normal, f.rise * burst);
      object.quaternion.setFromRotationMatrix(frame);
      if (part.ring) object.quaternion.multiply(_q.setFromAxisAngle(_z, Math.min(0, since) * RING_SPIN));
      object.quaternion.multiply(_q.setFromAxisAngle(f.spin, f.spinRate * after));
    }
  }

  /** where a point on the ship, in its own frame, is at `since`, before the breakup */
  onShip(local: Vector3, since: number, out: Vector3): Vector3 {
    return out.copy(local).applyMatrix4(this.frame(this.wreck.speed * since, _m));
  }

  /** the frame of something `phase` round the orbit: nose first along it, belly to the planet */
  private frame(phase: number, out: Matrix4): Matrix4 {
    const w = this.wreck;
    const pos = w.at(phase, w.radius, _b);
    const ahead = w.at(phase + 0.01, w.radius, _ahead).sub(pos).normalize();
    _up.copy(pos).normalize();
    _side.crossVectors(_up, ahead);
    return out.makeBasis(_side, _up, ahead).setPosition(pos);
  }

  /** where the ship is at `since`, for the robot to fall from */
  shipPosition(since: number, out: Vector3): Vector3 {
    return this.wreck.at(this.wreck.speed * since, this.wreck.radius, out);
  }
}

const _p = new Vector3();
const _a = new Vector3();
const _b = new Vector3();
const _ahead = new Vector3();
const _z = new Vector3(0, 0, 1);
const _up = new Vector3();
const _side = new Vector3();
const _q = new Quaternion();
const _m = new Matrix4();
