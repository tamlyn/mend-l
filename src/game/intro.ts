import { Color, ConeGeometry, Group, IcosahedronGeometry, Mesh, Quaternion, Vector3, type PerspectiveCamera } from 'three';
import { MeshBasicNodeMaterial, type WebGPURenderer } from 'three/webgpu';
import { pow, uv } from 'three/tsl';
import { GhostGarden } from '../render/ghostGarden';
import { hologramReveal } from '../render/hologram';
import { glow } from '../render/podView';
import { ShipInterior } from '../render/shipInterior';
import type { LabView } from '../render/labView';
import type { WreckView } from '../render/wreckView';
import type { Planet } from '../sim/planet';
import { smoothstep } from '../sim/planet';
import { Visor } from '../ui/visor';
import type { CameraRig } from './cameraRig';
import { SHIP_END, ShipActs, type IntroSoundsApi } from './introShip';
import type { Robot } from './robot';

/** when the ship breaks up, in seconds from the start, shortly after the cut to outside */
const BREAKUP = SHIP_END + 1;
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

// The landing, in first person, in seconds after impact.
const WHITE_OUT = 0.3;
const STATIC_END = 1.6;
/** status lines as the HUD reboots, and when each appears */
const REBOOT: [at: number, line: string][] = [
  [1, 'Rebooting…'],
  [1.6, 'Optics ........ ok'],
  [2, 'Treads ........ ok'],
  [2.4, 'Dents ......... 3'],
  [3.2, 'Scanning…'],
];
const SCAN = [3.4, 6.4] as const;
/** how far the scan reaches, in metres */
const SCAN_REACH = 80;
const MISSION = 6.6;
const PULL_BACK = [8.6, 10.6] as const;
const END = IMPACT + 10.8;
/** the new task, mangled by the crash */
const MISSION_TEXT = 'MEND #π#©∆%';
const GARBLE = '#π©∆%¶§Ø≠Ω¿';
/** how far up the landslide, and how high above it, the robot looks as it comes round, in metres */
const LOOK_AHEAD = 40;
const LOOK_UP = 6;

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

const HEAT = new Color('#ffb070');
const DUST = new Color('#b8a088');

/**
 * The opening, told without words. Aboard the seed ship, in first person,
 * Mend-L goes about its repairs until the alarm goes and the hull tears
 * open (`ShipActs`). Outside, the ship breaks apart over the planet: the lab
 * falls out of the wreck and comes down beyond the crater's rim, then the
 * robot streaks down like a meteor and crashes. Back in first person, its
 * HUD reboots and a scan fills the crater with holograms of the garden it
 * should be. Then the camera pulls back and play begins. Any key or click
 * skips it.
 */
export class Intro {
  readonly object = new Group();
  private t = 0;
  private readonly ship: ShipInterior;
  private readonly acts: ShipActs;
  private readonly visor: Visor;
  private readonly ghosts: GhostGarden;
  private readonly robotFall: Fall;
  private readonly labFall: Fall;
  private readonly blast: Mesh;
  private readonly flash: Mesh;
  private readonly labFlash: Mesh;
  private readonly dust: Mesh[] = [];
  private readonly dustMat: MeshBasicNodeMaterial;
  private readonly lookTarget = new Vector3();
  private readonly cues = new Set<number>();
  private outside = false;
  private dived = false;
  private crashed = false;
  private labLanded = false;

  constructor(
    private readonly robot: Robot,
    private readonly rig: CameraRig,
    hudRoot: HTMLElement,
    private readonly wreck: WreckView,
    private readonly lab: LabView,
    private readonly sounds: IntroSoundsApi,
    planet: Planet,
    renderer: WebGPURenderer,
  ) {
    this.visor = new Visor(hudRoot);
    this.ship = new ShipInterior(renderer, rig.camera);
    this.acts = new ShipActs(this.ship, robot, this.visor, sounds);
    this.ghosts = new GhostGarden(planet);
    this.ghosts.object.visible = false;
    hologramReveal.radius.value = 1e6;
    hologramReveal.fade.value = 1;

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
    this.object.add(this.robotFall.streak, this.labFall.streak, this.blast, this.flash, this.labFlash, ...this.dust, this.ghosts.object);

    // up the landslide, a little above the ground
    const { spawn, slide } = planet.basin;
    const ahead = spawn.clone().applyAxisAngle(new Vector3().crossVectors(spawn, slide).normalize(), LOOK_AHEAD / planet.radius);
    planet.surfacePoint(ahead, this.lookTarget).addScaledVector(ahead, LOOK_UP);

    robot.object.visible = false;
    lab.object.visible = false;
    rig.setLevel('planet');
    rig.resetOrbit();
    rig.snap();
  }

  /** whether it's aboard the ship, which is drawn instead of the planet */
  get inShip(): boolean {
    return this.t < SHIP_END;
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
    this.wreck.sync(t - BREAKUP);
    if (t < SHIP_END) {
      this.acts.update(t);
      return false;
    }
    if (!this.outside) this.goOutside();
    this.visor.setFlash('#ffffff', 1 - smoothstep(SHIP_END, SHIP_END + 0.5, t));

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
      if (!this.crashed) this.sounds.cue('crash');
      this.crashed = true;
      this.landed(dt, t - IMPACT);
    }
    return false;
  }

  /** puts the camera where this moment is seen from, after the camera rig has had its turn */
  frame(camera: PerspectiveCamera, dt: number): void {
    if (this.t < SHIP_END) return this.acts.frame(camera, dt);
    if (this.t < IMPACT) return;
    // first person, pulling back out of the head to the rig's view as play begins
    this.robot.eye(_eye, _eyeTurn);
    const k = smoothstep(PULL_BACK[0], PULL_BACK[1], this.t - IMPACT);
    camera.position.lerpVectors(_eye, camera.position, k);
    camera.quaternion.slerpQuaternions(_eyeTurn, camera.quaternion, k);
    camera.updateMatrixWorld();
  }

  renderShip(): void {
    this.ship.render();
  }

  /** jumps ahead to `seconds` into the intro, for testing */
  skipTo(seconds: number): void {
    while (this.t < seconds - 1e-6) this.update(Math.min(1 / 30, seconds - this.t), false);
    // the rig only moves in the frame loop, so catch it up
    this.rig.snap();
  }

  private goOutside(): void {
    this.outside = true;
    this.acts.finish();
    this.sounds.intro.muzak = this.sounds.intro.alarm = false;
    this.visor.hudOn = false;
    this.visor.setAlert(null);
    this.visor.setGlitch(0);
    this.visor.setFade(0);
    this.ship.beam.hide();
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
      this.sounds.cue('thud');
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
    robot.lookTarget = since > 2 ? this.lookTarget : null;
    robot.update(dt, 0, 0);
    // seen from inside until the camera pulls back
    robot.object.visible = since > PULL_BACK[0];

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
    this.reboot(since);
  }

  /** the HUD coming back after the crash, scanning, and the new task */
  private reboot(since: number): void {
    const v = this.visor;
    this.cueAt(since, 0.05, 'static');
    this.cueAt(since, REBOOT[0]![0], 'reboot');
    this.cueAt(since, SCAN[0], 'scan');
    this.cueAt(since, MISSION, 'glitch');
    v.setFlash('#ffffff', 1 - smoothstep(0, WHITE_OUT, since));
    v.setStatic(since < STATIC_END ? 0.7 * (1 - smoothstep(0.6, STATIC_END, since)) : 0);
    const glitching = since < STATIC_END ? 0.8 : since > MISSION && since < MISSION + 0.6 ? 0.6 : 0.05;
    v.setGlitch(glitching);
    v.hudOn = since > REBOOT[0]![0] && since < PULL_BACK[0] + 0.3;
    v.setHeader('Mend-L · system restart');
    v.setTasks([]);
    v.setLines(REBOOT.filter(([at]) => since > at && since < MISSION).map(([, line]) => line));
    v.setMessage(since > MISSION ? garble(MISSION_TEXT) : null);
    this.sounds.intro.music = since > SCAN[0];

    this.ghosts.object.visible = since > SCAN[0];
    hologramReveal.origin.value.copy(this.robot.position);
    hologramReveal.radius.value = SCAN_REACH * smoothstep(SCAN[0], SCAN[1], since);
    hologramReveal.fade.value = 1 - smoothstep(PULL_BACK[0] + 0.4, PULL_BACK[1], since);
  }

  private cueAt(since: number, at: number, cue: Parameters<IntroSoundsApi['cue']>[0]): void {
    if (since < at || this.cues.has(at)) return;
    this.cues.add(at);
    this.sounds.cue(cue);
  }

  private finish(): void {
    this.acts.finish();
    this.visor.remove();
    this.ship.dispose();
    Object.assign(this.sounds.intro, { muzak: false, alarm: false, music: true });
    hologramReveal.fade.value = 0;
    this.robot.lookTarget = null;
    this.robot.object.visible = true;
    this.robot.update(0, 0, 0);
    this.lab.settle();
    this.object.removeFromParent();
    // the holograms share their plants' geometry with the garden, so it must outlive them
    this.ghosts.object.removeFromParent();
    this.object.traverse((o) => o instanceof Mesh && o.geometry.dispose());
    this.rig.setLevel('walk');
  }
}

/** the mission text, its garbled end flickering between wrong characters */
function garble(text: string): string {
  const keep = text.indexOf(' ') + 1;
  return [...text].map((c, i) => (i >= keep && Math.random() < 0.08 ? GARBLE[Math.floor(Math.random() * GARBLE.length)] : c)).join('');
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
const _eye = new Vector3();
const _eyeTurn = new Quaternion();
