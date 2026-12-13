import { Color, ConeGeometry, Group, IcosahedronGeometry, Mesh, Quaternion, Vector3 } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { pow, uv } from 'three/tsl';
import { glow } from '../render/podView';
import type { LabView } from '../render/labView';
import type { WreckView } from '../render/wreckView';
import type { Hud } from '../ui/hud';
import type { CameraRig } from './cameraRig';
import type { Robot } from './robot';

/** when the ship breaks up, in seconds from the start */
const BREAKUP = 3.4;
const BLAST_TIME = 1.2;
/**
 * When the lab starts to fall from the wreck, and how long it takes to come
 * down. It lands before the camera dives after the robot, so the planet view
 * sees where it went.
 */
const LAB_FALL_START = BREAKUP + 0.3;
const LAB_FALL = 3;
const LAB_IMPACT = LAB_FALL_START + LAB_FALL;
/** how big the lab's streak and flash are, relative to the robot's */
const LAB_SCALE = 2.5;
const LAB_TUMBLE = 1.5;
/** when the robot starts to fall from the wreck */
const FALL_START = BREAKUP + 0.7;
/** seconds from leaving the wreck to hitting the ground */
const FALL = 4.5;
const IMPACT = FALL_START + FALL;
/** how long before impact the camera dives in from the planet view, in seconds */
const DIVE_LEAD = 1.6;
const END = IMPACT + 11.5;
/** how long the wreck has been breaking up when the game proper starts, in seconds */
export const INTRO_AFTER_BREAKUP = END - BREAKUP;
/** seconds before a key press can skip the intro */
const SKIP_AFTER = 0.5;
/** how fast the robot tumbles on the way down, in radians per second */
const TUMBLE = 5;
const FLASH_TIME = 0.7;
const DUST_TIME = 2.2;
const DUST_PUFFS = 10;
/** how far the dust spreads, in metres */
const DUST_SPREAD = 4;

const CAPTIONS: [from: number, to: number, text: string][] = [
  [0.4, BREAKUP, 'A seed ship, a long way from home.'],
  [BREAKUP + 0.3, IMPACT - 1, 'Something has gone badly wrong.'],
  [IMPACT + 1.6, IMPACT + 4.8, 'One gardening robot, slightly dented, and a pouch of seeds.'],
  [IMPACT + 5, IMPACT + 8.2, 'It has come down in a deep crater on a barren planet.'],
  [IMPACT + 8.4, END, 'Find a way out, and bring this world back to life.'],
];

const HEAT = new Color('#ffb070');
const DUST = new Color('#b8a088');

/**
 * The opening: the seed ship drifts over the planet and breaks apart. The
 * lab falls out of the wreck and comes down beyond the crater's rim, then
 * the robot streaks down like a meteor, crashes, bounces and rights itself,
 * while captions set up the story. Any key or click skips it.
 */
export class Intro {
  readonly object = new Group();
  private t = 0;
  private readonly robotFall: Fall;
  private readonly labFall: Fall;
  private readonly blast: Mesh;
  private readonly flash: Mesh;
  private readonly labFlash: Mesh;
  private readonly dust: Mesh[] = [];
  private readonly dustMat: MeshBasicNodeMaterial;
  private dived = false;
  private crashed = false;
  private labLanded = false;

  constructor(
    private readonly robot: Robot,
    private readonly rig: CameraRig,
    private readonly hud: Hud,
    private readonly wreck: WreckView,
    private readonly lab: LabView,
    private readonly sounds: { crash(): void; thud(): void },
  ) {
    this.robotFall = new Fall(wreck.shipPosition(FALL_START - BREAKUP, new Vector3()), robot.position, FALL_START, FALL, 1);
    this.labFall = new Fall(wreck.shipPosition(LAB_FALL_START - BREAKUP, new Vector3()), lab.restPosition, LAB_FALL_START, LAB_FALL, LAB_SCALE);

    this.blast = new Mesh(new IcosahedronGeometry(1, 2), glow(HEAT, 3, 1));
    wreck.shipPosition(0, this.blast.position);
    this.blast.visible = false;

    this.flash = new Mesh(new IcosahedronGeometry(1, 2), glow(HEAT, 3, 1));
    this.flash.position.copy(robot.position);
    this.flash.visible = false;
    this.labFlash = this.flash.clone();
    this.labFlash.position.copy(lab.restPosition);

    this.dustMat = new MeshBasicNodeMaterial({ color: DUST, transparent: true, depthWrite: false });
    const puff = new IcosahedronGeometry(0.6, 0);
    for (let i = 0; i < DUST_PUFFS; i++) {
      const m = new Mesh(puff, this.dustMat);
      m.visible = false;
      this.dust.push(m);
    }
    this.object.add(this.robotFall.streak, this.labFall.streak, this.blast, this.flash, this.labFlash, ...this.dust);

    robot.object.visible = false;
    lab.object.visible = false;
    rig.setLevel('planet');
    rig.resetOrbit();
    rig.snap();
  }

  /** @returns true once the intro is over */
  update(dt: number, skip: boolean): boolean {
    this.t += dt;
    // ignore the press that started the game
    if ((skip && this.t > SKIP_AFTER) || this.t >= END) {
      this.finish();
      return true;
    }
    const t = this.t;
    const caption = CAPTIONS.find(([from, to]) => t >= from && t < to);
    this.hud.setCaption(caption?.[2] ?? null);
    this.wreck.sync(t - BREAKUP);

    const since = t - BREAKUP;
    this.blast.visible = since > 0 && since < BLAST_TIME;
    if (this.blast.visible) {
      this.blast.scale.setScalar(1 + since * 5);
      (this.blast.material as MeshBasicNodeMaterial).opacity = 0.9 * (1 - since / BLAST_TIME);
    }

    this.labFalling(t);

    if (!this.dived && t >= IMPACT - DIVE_LEAD) {
      this.dived = true;
      this.rig.setLevel('walk');
    }
    if (t < IMPACT) this.falling(dt, t);
    else {
      if (!this.crashed) this.sounds.crash();
      this.crashed = true;
      this.landed(dt, t - IMPACT);
    }
    return false;
  }

  /** how long the wreck has been breaking up, for drawing it */
  get wreckTime(): number {
    return this.t - BREAKUP;
  }

  private labFalling(t: number): void {
    const lab = this.lab.object;
    if (t < LAB_IMPACT) {
      const ahead = this.labFall.update(t, lab.position);
      lab.visible = ahead !== null;
      if (ahead) lab.quaternion.setFromUnitVectors(_z, ahead).multiply(_q.setFromAxisAngle(_y, t * LAB_TUMBLE));
      return;
    }
    if (!this.labLanded) {
      this.labLanded = true;
      this.labFall.streak.visible = false;
      this.lab.settle();
      this.sounds.thud();
    }
    const since = t - LAB_IMPACT;
    this.labFlash.visible = since < FLASH_TIME * 1.5;
    if (this.labFlash.visible) {
      this.labFlash.scale.setScalar(LAB_SCALE * (1 + since * 8));
      (this.labFlash.material as MeshBasicNodeMaterial).opacity = 0.8 * (1 - since / (FLASH_TIME * 1.5));
    }
  }

  private falling(dt: number, t: number): void {
    const robot = this.robot;
    robot.update(dt, 0, 0, t >= FALL_START);
    const ahead = this.robotFall.update(t, robot.object.position);
    robot.object.visible = ahead !== null;
    // nose first, boosters trailing, rolling as it comes
    if (ahead) robot.object.quaternion.setFromUnitVectors(_z, ahead).multiply(_q.setFromAxisAngle(_z, t * TUMBLE));
  }

  private landed(dt: number, since: number): void {
    const robot = this.robot;
    this.robotFall.streak.visible = false;
    robot.update(dt, 0, 0);

    // two shrinking bounces and a wobble as it settles
    const hop = 1.4 * Math.abs(Math.sin(since * 5.5)) * Math.exp(-since * 2.6);
    robot.object.position.addScaledVector(robot.up, hop);
    const wobble = 0.7 * Math.exp(-since * 2.2) * Math.sin(since * 8);
    robot.object.quaternion.multiply(_q.setFromAxisAngle(_wobble, wobble));

    this.flash.visible = since < FLASH_TIME;
    if (this.flash.visible) {
      this.flash.scale.setScalar(0.5 + since * 6);
      (this.flash.material as MeshBasicNodeMaterial).opacity = 0.8 * (1 - since / FLASH_TIME);
    }

    const puffs = since < DUST_TIME;
    const k = since / DUST_TIME;
    const spread = DUST_SPREAD * (1 - Math.pow(1 - k, 3));
    this.dustMat.opacity = 0.7 * (1 - k);
    const across = _a.crossVectors(robot.dir, robot.heading);
    for (const [i, m] of this.dust.entries()) {
      m.visible = puffs;
      if (!puffs) continue;
      const angle = (i / DUST_PUFFS) * Math.PI * 2;
      m.position
        .copy(this.flash.position)
        .addScaledVector(robot.heading, Math.cos(angle) * spread)
        .addScaledVector(across, Math.sin(angle) * spread)
        .addScaledVector(robot.dir, 0.3 + k * 0.8);
      m.scale.setScalar(0.6 + k * 1.6);
    }
  }

  private finish(): void {
    this.hud.setCaption(null);
    this.robot.object.visible = true;
    this.robot.update(0, 0, 0);
    this.lab.settle();
    this.object.removeFromParent();
    this.object.traverse((o) => o instanceof Mesh && o.geometry.dispose());
    this.rig.setLevel('walk');
  }
}

/** something falling out of the wreck and streaking down to the ground like a meteor */
class Fall {
  readonly streak = new Group();
  private readonly from: Vector3;
  private readonly fromDir: Vector3;
  private readonly to: Vector3;

  /**
   * @param start when it leaves the wreck, in seconds from the start of the intro
   * @param duration seconds from leaving the wreck to hitting the ground
   * @param size how big its streak is
   */
  constructor(
    from: Vector3,
    to: Vector3,
    private readonly start: number,
    private readonly duration: number,
    size: number,
  ) {
    this.from = from.clone();
    this.fromDir = from.clone().normalize();
    this.to = to.clone();
    // the streak points its tail back up the flight path, along its -Y
    const tailMat = glow(HEAT, 1.5, 1);
    tailMat.opacityNode = pow(uv().y, 1.5).mul(0.6);
    const tail = new Mesh(new ConeGeometry(0.9, 26, 8, 1, true), tailMat);
    tail.position.y = -13;
    this.streak.add(tail, new Mesh(new IcosahedronGeometry(1.1, 1), glow(HEAT, 2.5, 0.5)));
    this.streak.scale.setScalar(size);
    this.streak.visible = false;
  }

  /**
   * Moves the streak to where it is at time `t` and copies that into `out`.
   * @returns the unit direction it's travelling, or null if it isn't in the air
   */
  update(t: number, out: Vector3): Vector3 | null {
    const flying = t >= this.start && t < this.start + this.duration;
    this.streak.visible = flying;
    if (!flying) return null;
    const pos = this.at((t - this.start) / this.duration, out);
    const ahead = this.at((t + 0.05 - this.start) / this.duration, _ahead).sub(pos).normalize();
    this.streak.position.copy(pos);
    this.streak.quaternion.setFromUnitVectors(_y, ahead);
    return ahead;
  }

  /** where it is `progress` (0 to 1) of the way down, accelerating as it curves out of orbit */
  private at(progress: number, out: Vector3): Vector3 {
    const f = Math.pow(Math.min(1, progress), 1.25);
    const radius = this.from.length() + (this.to.length() - this.from.length()) * f;
    return out.lerpVectors(this.fromDir, _d.copy(this.to).normalize(), f).normalize().multiplyScalar(radius);
  }
}

const _y = new Vector3(0, 1, 0);
const _z = new Vector3(0, 0, 1);
/** the robot's local side-to-side axis, so it rocks forwards and back */
const _wobble = new Vector3(1, 0, 0.4).normalize();
const _a = new Vector3();
const _d = new Vector3();
const _ahead = new Vector3();
const _q = new Quaternion();
