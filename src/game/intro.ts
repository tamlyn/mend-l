import { Group, Mesh, Quaternion, Vector3, type PerspectiveCamera } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import { Blast, DUST } from '../render/blast';
import { GhostGarden } from '../render/ghostGarden';
import { hologramReveal } from '../render/hologram';
import { Meteor } from '../render/meteor';
import { buildNebula } from '../render/nebula';
import { ShipCruise } from '../render/shipCruise';
import { ShipInterior } from '../render/shipInterior';
import type { LabView } from '../render/labView';
import type { WreckView } from '../render/wreckView';
import type { Planet } from '../sim/planet';
import { smoothstep } from '../sim/planet';
import { Visor } from '../ui/visor';
import type { CameraRig } from './cameraRig';
import { ABOARD, ShipActs, type IntroSoundsApi } from './introShip';
import type { Robot } from './robot';

/** how long the opening shot of the ship under way lasts before the cut inside, and its fades from and to black, in seconds */
const CRUISE = 5;
const CRUISE_FADE = [0.8, 0.45] as const;
/** when the shot cuts back to the outside of the ship, in seconds from the start */
const SHIP_END = CRUISE + ABOARD;
/** when the ship breaks up, in seconds from the start, once the shot of it from outside has had time to register */
const BREAKUP = SHIP_END + 2.6;
/** the smaller blasts that run through the ship first: how long before the breakup, where on it, and how big in metres */
const POPS: [lead: number, at: [number, number, number], size: number][] = [
  [2.4, [-2, -3.9, -1.2], 1.6],
  [1.2, [0, 1.6, 7.5], 2.2],
  [0.75, [-1.8, 0.8, 1.5], 2.6],
  [0.35, [0.6, 0, -6.5], 3.4],
];
const POP_TIME = 1;
const BLAST_SIZE = 13;
const BLAST_TIME = 3;

// The ship from outside is seen close to through a long lens, then the camera pulls out to the planet view.
/** where the camera is as the shot starts and ends, from the ship: to its side, above it and ahead of it, in metres */
const CLOSE_FROM = new Vector3(-62, 34, 62);
const CLOSE_TO = new Vector3(-54, 42, 66);
/** the long lens's field of view, in degrees */
const CLOSE_FOV = 18;
const PULL_OUT = [BREAKUP + 1, BREAKUP + 2.7] as const;
/** how hard the breakup shakes the camera, in metres */
const SHAKE = 1.6;

/** where Mend-L was pulled out of the lab, on the ship, and the way it drifts from there, in metres per second */
const HOLE = new Vector3(-1.7, -3.9, -1.2);
const ADRIFT = new Vector3(-2.2, 0.5, 0.9);
/** where the lab hangs on the ship */
const LAB_BERTH = new Vector3(0, -3.9, -1.2);
/**
 * When the lab starts to fall from the wreck, and how long it takes to come
 * down. It lands before the camera dives after the robot, so the planet view
 * sees where it went.
 */
const LAB_FALL_START = BREAKUP + 0.5;
const LAB_FALL = 3.3;
const LAB_IMPACT = LAB_FALL_START + LAB_FALL;
const LAB_TUMBLE = 1.5;
/** when the robot starts to fall from the wreck */
const FALL_START = BREAKUP + 0.9;
/** seconds from leaving the wreck to hitting the ground */
const FALL = 5;
const IMPACT = FALL_START + FALL;
/** how big each one's fireball is as it leaves orbit and as it lands, in metres: larger than life from afar, so they show */
const LAB_FIRE = [3.6, 2.6] as const;
const ROBOT_FIRE = [2.4, 0.7] as const;
/** how long before impact the camera dives in from the planet view, in seconds */
const DIVE_LEAD = 1.6;
/** how long the diving camera takes to turn up to the robot coming down after it, in seconds */
const LOOK_UP_TIME = 0.8;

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
/** how far the dust of each landing spreads, in metres, and how long it takes to settle, in seconds */
const LAB_DUST = { size: 7, duration: 2 };
const ROBOT_DUST = { size: 4, duration: 2.4 };
/** the camera's height above the ground over which the painted sky gives way to the planet's own, in metres */
const NEBULA_FROM = 40;
const NEBULA_TO = 130;

/**
 * The opening, told without words. The seed ship cruises through space, and
 * the camera pushes in on the lab slung under it (`ShipCruise`). Aboard, in
 * first person, Mend-L goes about its repairs until the alarm goes and the hull tears
 * open (`ShipActs`). Outside, blasts run through the ship and it breaks
 * apart; the camera pulls out to the whole planet as the lab
 * falls out of the wreck and comes down beyond the crater's rim, then the
 * robot streaks down like a meteor and crashes. Back in first person, its
 * HUD reboots and a scan fills the crater with holograms of the garden it
 * should be. Then the camera pulls back and play begins. Any key or click
 * skips it.
 */
export class Intro {
  readonly object = new Group();
  private t = 0;
  private readonly cruise: ShipCruise;
  private readonly ship: ShipInterior;
  private readonly acts: ShipActs;
  private readonly visor: Visor;
  private readonly ghosts: GhostGarden;
  private readonly robotFall: Fall;
  private readonly labFall: Fall;
  private readonly pops = POPS.map(([, , size], i) => new Blast(0x90 + i, { size, duration: POP_TIME, puffs: 16, shards: 40 }));
  private readonly blast = new Blast(0xb1a, { size: BLAST_SIZE, duration: BLAST_TIME, puffs: 70, shards: 260 });
  private readonly labDust = new Blast(0x1ab, { ...LAB_DUST, colors: DUST, dome: true });
  private readonly robotDust = new Blast(0xb07, { ...ROBOT_DUST, colors: DUST, dome: true });
  private readonly nebula = buildNebula(800);
  private readonly fov: number;
  private readonly lookTarget = new Vector3();
  private readonly cues = new Set<number>();
  private readonly fadesIn: boolean;
  private outside = false;
  private dived = false;
  private crashed = false;
  private labLanded = false;

  /** @param held whether to stay on the opening shot until `begin` is called */
  constructor(
    private held: boolean,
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
    // a card is over the shot already, so there's nothing to fade in from
    this.fadesIn = !held;
    this.visor.visible = !held;
    this.cruise = new ShipCruise(renderer, rig.camera);
    this.ship = new ShipInterior(renderer, rig.camera);
    this.acts = new ShipActs(this.ship, robot, this.visor, sounds);
    this.ghosts = new GhostGarden(planet);
    this.ghosts.object.visible = false;
    hologramReveal.radius.value = 1e6;
    hologramReveal.fade.value = 1;

    this.fov = rig.camera.fov;
    this.robotFall = new Fall(this.adrift(FALL_START, new Vector3()), robot.position, FALL_START, FALL, ROBOT_FIRE);
    this.labFall = new Fall(wreck.onShip(LAB_BERTH, LAB_FALL_START - BREAKUP, new Vector3()), lab.restPosition, LAB_FALL_START, LAB_FALL, LAB_FIRE);
    wreck.shipPosition(0, this.blast.object.position);
    for (const [dust, at] of [[this.labDust, lab.restPosition], [this.robotDust, robot.position]] as const) {
      dust.object.position.copy(at);
      dust.object.quaternion.setFromUnitVectors(_y, _a.copy(at).normalize());
    }
    this.object.add(
      this.nebula,
      ...this.pops.map((p) => p.object),
      ...[this.blast, this.labDust, this.robotDust].map((b) => b.object),
      this.robotFall.fire.object,
      this.labFall.fire.object,
      this.ghosts.object,
    );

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

  /** whether it's still on or aboard the ship, which is drawn instead of the planet */
  get inShip(): boolean {
    return this.t < SHIP_END;
  }

  /** lets go of the opening shot */
  begin(): void {
    this.held = false;
    this.visor.visible = true;
  }

  /** @returns true once the intro is over */
  update(dt: number, skip: boolean): boolean {
    if (this.held) return false;
    this.t += dt;
    // ignore the press that started the game
    if ((skip && this.t > SKIP_AFTER) || this.t >= END) {
      this.finish();
      return true;
    }
    const t = this.t;
    this.wreck.sync(t - BREAKUP);
    if (t < CRUISE) {
      Object.assign(this.sounds.intro, { muzak: true, alarm: false, music: false });
      const [from, to] = CRUISE_FADE;
      this.visor.setFade(Math.max(this.fadesIn ? 1 - smoothstep(0, from, t) : 0, smoothstep(CRUISE - to, CRUISE, t)));
      return false;
    }
    if (t < SHIP_END) {
      this.acts.update(t - CRUISE);
      return false;
    }
    if (!this.outside) this.goOutside();
    this.visor.setFlash('#ffffff', 1 - smoothstep(SHIP_END, SHIP_END + 0.5, t));

    this.breakup(t);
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
    if (this.t < CRUISE) return this.cruise.sync(dt, this.t / CRUISE);
    if (this.t < SHIP_END) return this.acts.frame(camera, dt);
    // seen from the ground, the sky is the planet's own
    this.nebula.material.opacity = smoothstep(NEBULA_FROM, NEBULA_TO, this.rig.altitude);
    if (this.t < IMPACT) return this.frameShip(camera);
    // first person, pulling back out of the head to the rig's view as play begins
    this.robot.eye(_eye, _eyeTurn);
    const k = smoothstep(PULL_BACK[0], PULL_BACK[1], this.t - IMPACT);
    camera.position.lerpVectors(_eye, camera.position, k);
    camera.quaternion.slerpQuaternions(_eyeTurn, camera.quaternion, k);
    camera.updateMatrixWorld();
  }

  renderShip(): void {
    if (this.t < CRUISE) this.cruise.render();
    else this.ship.render();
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

  /** the ship from close to, then out to the rig's view of the whole planet */
  private frameShip(camera: PerspectiveCamera): void {
    const t = this.t;
    const out = smoothstep(PULL_OUT[0], PULL_OUT[1], t);
    camera.fov = CLOSE_FOV + (this.fov - CLOSE_FOV) * out;
    camera.updateProjectionMatrix();
    if (out < 1) {
      _eyeTurn.copy(camera.quaternion);
      _a.copy(camera.position);
      this.wreck.onShip(_d.lerpVectors(CLOSE_FROM, CLOSE_TO, (t - SHIP_END) / (PULL_OUT[1] - SHIP_END)), t - BREAKUP, camera.position);
      const shake = t > BREAKUP ? SHAKE * Math.exp(-(t - BREAKUP) * 2.5) : 0;
      for (const axis of ['x', 'y', 'z'] as const) camera.position[axis] += (Math.random() - 0.5) * shake;
      camera.up.copy(camera.position).normalize();
      camera.lookAt(this.wreck.shipPosition(t - BREAKUP, _d));
      camera.position.lerp(_a, out);
      camera.quaternion.slerp(_eyeTurn, out);
    } else if (this.dived) {
      _eyeTurn.copy(camera.quaternion);
      camera.lookAt(this.robot.object.position);
      const turned = smoothstep(IMPACT - DIVE_LEAD, IMPACT - DIVE_LEAD + LOOK_UP_TIME, t);
      camera.quaternion.slerpQuaternions(_eyeTurn, _q.copy(camera.quaternion), turned);
    }
    camera.updateMatrixWorld();
  }

  /** where the robot has drifted to at `t` since it was pulled out of the ship */
  private adrift(t: number, out: Vector3): Vector3 {
    return this.wreck.onShip(_d.copy(HOLE).addScaledVector(ADRIFT, t - SHIP_END), t - BREAKUP, out);
  }

  private breakup(t: number): void {
    for (const [i, [lead, at]] of POPS.entries()) {
      const pop = this.pops[i] as Blast;
      const since = t - BREAKUP + lead;
      this.wreck.onShip(_d.fromArray(at), Math.min(0, t - BREAKUP), pop.object.position);
      pop.sync(since);
      this.cueAt(since, -lead, 'thud', 0);
    }
    this.blast.sync(t - BREAKUP);
    this.cueAt(t, BREAKUP, 'breach');
  }

  private labFalling(t: number): void {
    const lab = this.lab.object;
    this.labFall.fire.sync(this.labFall.progress(t));
    this.labDust.sync(t - LAB_IMPACT);
    if (t < LAB_IMPACT) {
      const ahead = this.labFall.update(t, lab.position);
      lab.visible = ahead !== null;
      if (ahead) lab.quaternion.setFromUnitVectors(_z, ahead).multiply(_q.setFromAxisAngle(_y, t * LAB_TUMBLE));
      return;
    }
    if (this.labLanded) return;
    this.labLanded = true;
    this.lab.settle();
    this.sounds.cue('thud');
  }

  private falling(dt: number, t: number): void {
    const robot = this.robot;
    robot.update(dt, 0, 0, t >= FALL_START);
    this.robotFall.fire.sync(this.robotFall.progress(t));
    const ahead = this.robotFall.update(t, robot.object.position);
    robot.object.visible = true;
    // tumbling away from the ship until it starts to fall, then nose first, boosters trailing, rolling as it comes
    if (!ahead) {
      this.adrift(t, robot.object.position);
      robot.object.quaternion.setFromAxisAngle(_wobble, t * TUMBLE * 0.5);
    } else robot.object.quaternion.setFromUnitVectors(_z, ahead).multiply(_q.setFromAxisAngle(_z, t * TUMBLE));
  }

  private landed(dt: number, since: number): void {
    const robot = this.robot;
    this.robotFall.fire.object.visible = false;
    this.robotDust.sync(since);
    robot.lookTarget = since > 2 ? this.lookTarget : null;
    robot.update(dt, 0, 0);
    // seen from inside until the camera pulls back
    robot.object.visible = since > PULL_BACK[0];

    // two shrinking bounces and a wobble as it settles
    const hop = 1.4 * Math.abs(Math.sin(since * 5.5)) * Math.exp(-since * 2.6);
    robot.object.position.addScaledVector(robot.up, hop);
    const wobble = 0.7 * Math.exp(-since * 2.2) * Math.sin(since * 8);
    robot.object.quaternion.multiply(_q.setFromAxisAngle(_wobble, wobble));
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

  /**
   * Plays a cue once, as `since` passes a time.
   * @param at identifies the cue, and is when it plays unless `when` says otherwise
   */
  private cueAt(since: number, at: number, cue: Parameters<IntroSoundsApi['cue']>[0], when = at): void {
    if (since < when || this.cues.has(at)) return;
    this.cues.add(at);
    this.sounds.cue(cue);
  }

  private finish(): void {
    this.acts.finish();
    this.visor.remove();
    this.ship.dispose();
    this.cruise.dispose();
    Object.assign(this.sounds.intro, { muzak: false, alarm: false, music: true });
    hologramReveal.fade.value = 0;
    this.rig.camera.fov = this.fov;
    this.rig.camera.updateProjectionMatrix();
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

/** something falling out of the wreck and burning up on its way down to the ground like a meteor */
class Fall {
  readonly fire: Meteor;
  private readonly from: Vector3;
  private readonly fromDir: Vector3;
  private readonly to: Vector3;
  private readonly toDir: Vector3;

  /**
   * @param start when it leaves the wreck, in seconds from the start of the intro
   * @param duration seconds from leaving the wreck to hitting the ground
   * @param size the radius of its fireball at the start and the end, in metres
   */
  constructor(
    from: Vector3,
    to: Vector3,
    private readonly start: number,
    private readonly duration: number,
    size: readonly [number, number],
  ) {
    this.from = from.clone();
    this.fromDir = from.clone().normalize();
    this.to = to.clone();
    this.toDir = to.clone().normalize();
    this.fire = new Meteor((p, out) => this.at(p, out), (p) => size[0] + (size[1] - size[0]) * p * p, 0xfa11);
  }

  /** how far through its fall it is, from 0 to 1, or outside that before and after */
  progress(t: number): number {
    return (t - this.start) / this.duration;
  }

  /**
   * Copies where it is at time `t` into `out`.
   * @returns the unit direction it's travelling, or null if it isn't in the air
   */
  update(t: number, out: Vector3): Vector3 | null {
    const p = this.progress(t);
    if (p < 0 || p >= 1) return null;
    this.at(p, out);
    return this.fire.heading(p, _ahead);
  }

  /** where it is `progress` of the way down, accelerating as it curves out of orbit */
  private at(progress: number, out: Vector3): Vector3 {
    const f = Math.pow(Math.min(1, Math.max(0, progress)), 1.25);
    const radius = this.from.length() + (this.to.length() - this.from.length()) * f;
    return out.lerpVectors(this.fromDir, this.toDir, f).normalize().multiplyScalar(radius);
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
