import { Color, ConeGeometry, Group, IcosahedronGeometry, Mesh, Quaternion, Vector3 } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { pow, uv } from 'three/tsl';
import { glow } from '../render/cometView';
import type { Hud } from '../ui/hud';
import type { CameraRig } from './cameraRig';
import type { Robot } from './robot';

/** when the robot appears in the sky, in seconds from the start */
const FALL_START = 2;
/** seconds from appearing to hitting the ground */
const FALL = 4.5;
const IMPACT = FALL_START + FALL;
/** how long before impact the camera dives in from the planet view, in seconds */
const DIVE_LEAD = 1.6;
const END = IMPACT + 8.5;
/** seconds before a key press can skip the intro */
const SKIP_AFTER = 0.5;
/** where the fall starts, relative to the landing site, in metres */
const FALL_HEIGHT = 70;
const FALL_ACROSS = 120;
/** how fast the robot tumbles on the way down, in radians per second */
const TUMBLE = 5;
const FLASH_TIME = 0.7;
const DUST_TIME = 2.2;
const DUST_PUFFS = 10;
/** how far the dust spreads, in metres */
const DUST_SPREAD = 4;

const CAPTIONS: [from: number, to: number, text: string][] = [
  [0.4, 3.8, 'A barren planet, far from anywhere.'],
  [4, 6.4, 'Something is coming down.'],
  [IMPACT + 1.6, IMPACT + 4.6, 'One gardening robot, slightly dented, and a pouch of seeds.'],
  [IMPACT + 4.8, END, 'Your mission: bring this world back to life.'],
];

const HEAT = new Color('#ffb070');
const DUST = new Color('#b8a088');

/**
 * The opening: the robot streaks down out of the sky like a comet, crashes,
 * bounces and rights itself, while captions set up the mission. Any key or
 * click skips it.
 */
export class Intro {
  readonly object = new Group();
  private t = 0;
  private readonly start = new Vector3();
  private readonly target = new Vector3();
  private readonly fall = new Vector3();
  private readonly streak = new Group();
  private readonly flash: Mesh;
  private readonly dust: Mesh[] = [];
  private readonly dustMat: MeshBasicNodeMaterial;
  private dived = false;
  private crashed = false;

  constructor(
    private readonly robot: Robot,
    private readonly rig: CameraRig,
    private readonly hud: Hud,
    private readonly onImpact: () => void,
  ) {
    this.target.copy(robot.position);
    const across = new Vector3().crossVectors(robot.dir, robot.heading);
    this.start.copy(this.target).addScaledVector(robot.dir, FALL_HEIGHT).addScaledVector(across, FALL_ACROSS);
    this.fall.subVectors(this.target, this.start).normalize();

    // the streak points its tail back up the flight path, along its -Y
    const tailMat = glow(HEAT, 1.5, 1);
    tailMat.opacityNode = pow(uv().y, 1.5).mul(0.6);
    const tail = new Mesh(new ConeGeometry(0.9, 26, 8, 1, true), tailMat);
    tail.position.y = -13;
    this.streak.add(tail, new Mesh(new IcosahedronGeometry(1.1, 1), glow(HEAT, 2.5, 0.5)));
    this.streak.quaternion.setFromUnitVectors(_y, this.fall);
    this.streak.visible = false;

    this.flash = new Mesh(new IcosahedronGeometry(1, 2), glow(HEAT, 3, 1));
    this.flash.position.copy(this.target);
    this.flash.visible = false;

    this.dustMat = new MeshBasicNodeMaterial({ color: DUST, transparent: true, depthWrite: false });
    const puff = new IcosahedronGeometry(0.6, 0);
    for (let i = 0; i < DUST_PUFFS; i++) {
      const m = new Mesh(puff, this.dustMat);
      m.visible = false;
      this.dust.push(m);
    }
    this.object.add(this.streak, this.flash, ...this.dust);

    robot.object.visible = false;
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

    if (!this.dived && t >= IMPACT - DIVE_LEAD) {
      this.dived = true;
      this.rig.setLevel('walk');
    }
    if (t < IMPACT) this.falling(dt, t);
    else {
      if (!this.crashed) this.onImpact();
      this.crashed = true;
      this.landed(dt, t - IMPACT);
    }
    return false;
  }

  private falling(dt: number, t: number): void {
    const robot = this.robot;
    const flying = t >= FALL_START;
    robot.update(dt, 0, 0, flying);
    robot.object.visible = this.streak.visible = flying;
    if (!flying) return;
    // accelerates as it falls, like a comet
    const f = Math.pow((t - FALL_START) / FALL, 1.25);
    robot.object.position.lerpVectors(this.start, this.target, f);
    this.streak.position.copy(robot.object.position);
    // nose first, boosters trailing, rolling as it comes
    robot.object.quaternion
      .setFromUnitVectors(_z, this.fall)
      .multiply(_q.setFromAxisAngle(_z, t * TUMBLE));
  }

  private landed(dt: number, since: number): void {
    const robot = this.robot;
    this.streak.visible = false;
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
        .copy(this.target)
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
    this.object.removeFromParent();
    this.object.traverse((o) => o instanceof Mesh && o.geometry.dispose());
    this.rig.setLevel('walk');
  }
}

const _y = new Vector3(0, 1, 0);
const _z = new Vector3(0, 0, 1);
/** the robot's local side-to-side axis, so it rocks forwards and back */
const _wobble = new Vector3(1, 0, 0.4).normalize();
const _a = new Vector3();
const _q = new Quaternion();
