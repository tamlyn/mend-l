import { Quaternion, Vector3, type Object3D, type PerspectiveCamera } from 'three';
import type { IntroCue, IntroState } from '../audio/introSounds';
import { smoothstep } from '../sim/planet';
import type { ShipInterior } from '../render/shipInterior';
import type { Visor, VisorTask } from '../ui/visor';
import type { Robot } from './robot';

/** how long the opening shot of Mend-L rolling down the corridor lasts, in seconds, before the cut into its head */
const OPENING = 4;
/** where the robot rolls from and to in the opening, along the corridor, in metres; it ends where the first-person view starts */
const ROLL_FROM = 6;
const ROLL_TO = 4.95;
const FADE_IN = 1.2;
// When things happen aboard, in seconds from the cut into first person.
const BOOT = 0.4;
const TASKS = 0.9;
const PANEL_BEAM = [3.4, 6] as const;
const PANEL_DONE = 6.2;
const PLANT_BEAM = [8.4, 11.4] as const;
const PLANT_DONE = 11.6;
const THIRD_TASK = 12.2;
const ALARM = 13;
/** the cut to third person, to see the hull give way */
const THIRD_PERSON = 15.2;
const BREACH = 16;
/** how long after the breach the robot loses its grip */
const LET_GO = 0.35;
const ACTS_END = 18.4;
/** when the shot cuts to the outside of the ship, in seconds from the start of the intro */
export const SHIP_END = OPENING + ACTS_END;
/** how long a mended thing's hologram blinks before it goes */
const BLINK = 0.4;
const EYE_HEIGHT = 1.5;
/** how high the middle of the robot is above its treads, which it tumbles round, in metres */
const ROBOT_MIDDLE = 0.8;

type Key = [t: number, pos: [number, number, number], look: 'panel' | 'plant' | 'light' | 'ahead'];
/** where Mend-L is and what it looks at, in first person */
const PATH: Key[] = [
  [0, [0, EYE_HEIGHT, 4.5], 'ahead'],
  [1.6, [0, EYE_HEIGHT, 3.6], 'ahead'],
  [3.2, [-0.6, EYE_HEIGHT, 0.7], 'panel'],
  [6.6, [-0.5, EYE_HEIGHT, 0.6], 'panel'],
  [8.2, [0.3, EYE_HEIGHT, -1.5], 'plant'],
  [11.8, [0.3, EYE_HEIGHT, -1.6], 'plant'],
  [12.9, [0.2, EYE_HEIGHT, -3], 'light'],
  [13.5, [0.2, EYE_HEIGHT, -3], 'light'],
  [14.1, [0.2, EYE_HEIGHT, -3], 'ahead'],
  [14.9, [0.2, EYE_HEIGHT, -3], 'panel'],
];
/** where the camera watches the breach from, in third person */
const WATCH_FROM = new Vector3(2, 2.6, 1.4);
const WATCH = new Vector3(-1, 1, -2.4);
/** where the opening shot starts and ends */
const OPENING_FROM = new Vector3(1.3, 1, 1.6);
const OPENING_TO = new Vector3(0.25, 1.55, 3.7);

export interface IntroSoundsApi {
  readonly intro: IntroState;
  cue(cue: IntroCue): void;
}

/**
 * The first two acts of the intro, aboard the ship. In first person, Mend-L
 * mends a dented panel and a wilting seedling, its HUD showing each as it
 * should be in blue over how it is. Then the alarm goes, and in third
 * person the hull tears open and Mend-L is pulled out into space.
 */
export class ShipActs {
  /** seconds since the cut into first person, negative during the opening shot */
  private t = -OPENING;
  private readonly cues = new Set<number>();
  private readonly robotHome: Object3D | null;
  private readonly robotStart = new Vector3(0.2, 0, -3);

  constructor(
    private readonly ship: ShipInterior,
    private readonly robot: Robot,
    private readonly visor: Visor,
    private readonly sounds: IntroSoundsApi,
  ) {
    this.robotHome = robot.object.parent;
  }

  /** @param time seconds from the start of the intro */
  update(time: number): void {
    const t = (this.t = time - OPENING);
    const { visor, sounds } = this;
    this.cue(BOOT, 'boot');
    this.cue(TASKS, 'task');
    this.cue(PANEL_BEAM[0], 'beam');
    this.cue(PANEL_DONE, 'tick');
    this.cue(PLANT_BEAM[0], 'beam');
    this.cue(PLANT_DONE, 'tick');
    this.cue(THIRD_TASK, 'task');
    this.cue(ALARM, 'glitch');
    this.cue(BREACH, 'breach');
    sounds.intro.muzak = t < ALARM;
    sounds.intro.alarm = t >= ALARM;
    sounds.intro.music = false;

    const alarm = t - ALARM;
    const flicker = Math.sin(t * 13) + Math.sin(t * 31.7) > 1.1;
    this.ship.sync(
      {
        panel: progress(t, PANEL_BEAM),
        plant: progress(t, PLANT_BEAM),
        panelGhost: t > 2.8 && shown(t, PANEL_DONE),
        plantGhost: t > 7.8 && shown(t, PLANT_DONE),
        light12: alarm > 0 || !flicker,
        alarm,
        breach: t - BREACH,
      },
      t,
    );

    const firstPerson = t < THIRD_PERSON;
    visor.hudOn = firstPerson && t > BOOT;
    visor.setFade(1 - smoothstep(-OPENING, FADE_IN - OPENING, t));
    visor.setHeader('Mend-L · repair routine');
    const tasks: VisorTask[] = [];
    if (t > TASKS) {
      tasks.push({ text: 'Hull panel 4C · dented', done: t > PANEL_DONE }, { text: 'Seed bed 2 · wilting', done: t > PLANT_DONE });
    }
    if (t > THIRD_TASK) tasks.push({ text: 'Light 12 · flickering', done: false });
    visor.setTasks(alarm > 0 ? [] : tasks);
    visor.setLines(alarm > 0 ? ['Hull integrity 12%', 'Cabin pressure falling'] : ['Power 98%', 'Hull integrity 100%']);
    visor.setAlert(alarm > 0 && firstPerson ? 'Hull breach' : null);
    visor.setGlitch(alarm > 0 ? Math.min(0.8, 0.2 + alarm * 0.2) : 0);
    const pulse = 0.5 + 0.5 * Math.sin(alarm * Math.PI * 2 * 1.1);
    visor.setFlash('#ff1a0a', alarm > 0 ? 0.04 + 0.08 * pulse : 0);

    this.placeRobot(t);
  }

  /** puts the camera where this moment is seen from, after the camera rig has had its turn */
  frame(camera: PerspectiveCamera, dt: number): void {
    const t = this.t;
    const shake = t > ALARM ? 0.03 + (t > BREACH ? 0.05 : 0) : 0;
    if (t < 0) {
      // in front of the robot as it rolls up, pushing in on its face
      const k = smoothstep(-OPENING, 0, t);
      const z = this.robot.object.position.z;
      camera.position.lerpVectors(OPENING_FROM, OPENING_TO, k);
      camera.up.set(0, 1, 0);
      camera.lookAt(_look.set(0, 0.9 + 0.6 * k, z));
      this.ship.beam.hide();
      this.visor.setTarget(null);
      return;
    }
    if (t >= THIRD_PERSON) {
      camera.position.copy(WATCH_FROM);
      camera.up.set(0, 1, 0);
      camera.lookAt(WATCH);
      jolt(camera, shake * 1.5);
      this.ship.beam.hide();
      this.visor.setTarget(null);
      return;
    }
    const [pos, look] = this.pathAt(t);
    // a gentle bob as it rolls along
    pos.y += Math.sin(t * 9) * 0.01;
    camera.position.copy(pos);
    camera.up.set(0, 1, 0);
    camera.lookAt(look);
    jolt(camera, shake);
    camera.updateMatrixWorld();

    const beaming = within(t, PANEL_BEAM) ? this.ship.panelCenter : within(t, PLANT_BEAM) ? this.ship.plantCenter : null;
    if (beaming) {
      // from the head, just below the view
      const from = _from.set(0, -0.35, -0.3).applyQuaternion(camera.quaternion).add(camera.position);
      this.ship.beam.show(from, beaming, dt);
    } else this.ship.beam.hide();

    const target =
      t > 3 && t < PANEL_DONE + 0.2
        ? { at: this.ship.panelCenter, size: 1.6, label: 'Hull panel 4C' }
        : t > 8 && t < PLANT_DONE + 0.2
          ? { at: this.ship.plantCenter, size: 1.4, label: 'Seed bed 2' }
          : t > 12.8 && t < ALARM
            ? { at: this.ship.light12, size: 1.2, label: 'Light 12' }
            : null;
    this.visor.setTarget(target ? onScreen(camera, target.at, target.size, target.label) : null);
  }

  /** returns the robot to the planet's scene */
  finish(): void {
    if (this.robotHome && this.robot.object.parent !== this.robotHome) this.robotHome.add(this.robot.object);
    this.robot.object.visible = false;
  }

  private placeRobot(t: number): void {
    const object = this.robot.object;
    if (object.parent !== this.ship.scene) this.ship.scene.add(object);
    // seen in the opening shot and the breach; in between, the camera is its eyes
    object.visible = t < 0 || t >= THIRD_PERSON;
    if (t < 0) {
      object.position.set(0, 0, ROLL_FROM + (ROLL_TO - ROLL_FROM) * smoothstep(-OPENING, 0, t));
      object.quaternion.setFromAxisAngle(_up, Math.PI);
      return;
    }
    if (t < THIRD_PERSON) return;
    const facing = Math.atan2(this.ship.panelCenter.x - this.robotStart.x, this.ship.panelCenter.z - this.robotStart.z);
    const since = t - BREACH - LET_GO;
    if (since < 0) {
      // braced against the pull, treads skidding
      const skid = t > BREACH ? (t - BREACH) * 0.4 : 0;
      object.position.copy(this.robotStart).add(_skid.set(-skid, 0, skid * 0.4));
      object.position.x += (Math.random() - 0.5) * 0.02;
      object.quaternion.setFromAxisAngle(_up, facing);
      return;
    }
    // dragged by its middle, tumbling round it, so it lifts off the floor rather than spinning into it
    const middle = this.ship.suction(_middle.copy(this.robotStart).setY(ROBOT_MIDDLE), since, _p2);
    object.quaternion.setFromAxisAngle(_up, facing + since * 3).multiply(_q.setFromAxisAngle(_tumble, since * since * 5));
    object.position.copy(middle).sub(_skid.set(0, ROBOT_MIDDLE, 0).applyQuaternion(object.quaternion));
  }

  private pathAt(t: number): [Vector3, Vector3] {
    let i = 0;
    while (i < PATH.length - 1 && (PATH[i + 1] as Key)[0] <= t) i++;
    const a = PATH[i] as Key;
    const b = PATH[Math.min(PATH.length - 1, i + 1)] as Key;
    const k = b === a ? 1 : smoothstep(a[0], b[0], t);
    _pos.fromArray(a[1]).lerp(_b.fromArray(b[1]), k);
    _look.copy(this.lookAt(a[2])).lerp(this.lookAt(b[2]), k);
    return [_pos, _look];
  }

  private lookAt(what: Key[2]): Vector3 {
    if (what === 'panel') return this.ship.panelCenter;
    if (what === 'plant') return this.ship.plantCenter;
    if (what === 'light') return this.ship.light12;
    return _ahead;
  }

  /** plays a cue once, as the intro passes its time */
  private cue(at: number, cue: IntroCue): void {
    if (this.t < at || this.cues.has(at)) return;
    this.cues.add(at);
    this.sounds.cue(cue);
  }
}

function progress(t: number, [from, to]: readonly [number, number]): number {
  return Math.min(1, Math.max(0, (t - from) / (to - from)));
}

function within(t: number, [from, to]: readonly [number, number]): boolean {
  return t >= from && t < to;
}

/** whether a hologram still shows: until it's mended, then blinking briefly */
function shown(t: number, done: number): boolean {
  return t < done || (t < done + BLINK && Math.sin(t * 60) > 0);
}

/** knocks the camera about a little */
function jolt(camera: PerspectiveCamera, amount: number): void {
  if (amount <= 0) return;
  camera.position.x += (Math.random() - 0.5) * amount;
  camera.position.y += (Math.random() - 0.5) * amount;
  camera.rotateZ((Math.random() - 0.5) * amount);
}

/** a square on screen round a point, in pixels, about `size` metres across */
function onScreen(camera: PerspectiveCamera, at: Vector3, size: number, label: string): { x: number; y: number; size: number; label: string } | null {
  const p = _p.copy(at).project(camera);
  if (p.z > 1) return null;
  const distance = camera.position.distanceTo(at);
  const px = (size * innerHeight) / (2 * distance * Math.tan((camera.fov * Math.PI) / 360));
  return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight, size: px, label };
}

const _pos = new Vector3();
const _b = new Vector3();
const _look = new Vector3();
const _ahead = new Vector3(0, EYE_HEIGHT, -12);
const _from = new Vector3();
const _p = new Vector3();
const _up = new Vector3(0, 1, 0);
const _tumble = new Vector3(1, 0, 0.3).normalize();
const _skid = new Vector3();
const _q = new Quaternion();
const _middle = new Vector3();
const _p2 = new Vector3();
