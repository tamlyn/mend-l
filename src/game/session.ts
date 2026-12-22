import { Vector3 } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import type { Sound } from '../audio/sound';
import type { Input } from '../core/input';
import { CONDITION_COLORS } from '../render/planetMesh';
import { podHead } from '../render/podView';
import { CONDITION_NAMES, CONDITIONS } from '../sim/climate';
import type { Sky } from '../render/sky';
import type { Ecosystem } from '../sim/ecosystem';
import { encodeGenome } from '../sim/genome';
import type { Pod } from '../sim/pods';
import { ROOTED_GRIP } from '../sim/traction';
import type { Hud } from '../ui/hud';
import { GenomeBank } from '../ui/bank';
import { PauseMenu } from '../ui/menu';
import type { CameraRig } from './cameraRig';
import type { Gardener } from './gardener';
import { LabVisit } from './labVisit';
import type { Robot } from './robot';
import { clearSave, writeSave, type GameSave } from './save';
import type { Tutorial } from './tutorial';
import { podMarkers } from './waypoints';

/** how close the robot must drive to pick up a landed pod, in metres */
const COLLECT_RADIUS = 2.5;
/** seconds between autosaves */
const AUTOSAVE = 30;
/** how far ahead to look for a pod coming into view, so the zoom out has time to happen */
const GLANCE_LEAD = 0.5;
/** seconds between telling the player why the robot is slipping */
const SLIP_HINT_INTERVAL = 12;
/** yaw input from -1 to 1 for the victory lap round the planet */
const LAP_ORBIT = 0.1;
/** set just before reloading for a new game, so the title screen isn't shown twice */
const NEW_GAME = 'space-garden:new-game';

export interface SessionParts {
  renderer: WebGPURenderer;
  seed: number;
  eco: Ecosystem;
  robot: Robot;
  rig: CameraRig;
  gardener: Gardener;
  hud: Hud;
  sky: Sky;
  sound: Sound;
  input: Input;
  tutorial: Tutorial | null;
  /** the save this session continues, if any */
  saved: GameSave | null;
  /** whether to save at all; test setups don't, so they can't clobber a real game */
  saving: boolean;
  /** simulation speed multiplier, for testing */
  speed: number;
}

/**
 * One sitting at the game, from the end of the title screen or intro: the
 * player's controls, pausing, the lab's screen, saving, the big moments
 * (finding the lab and rewilding), pods and the tutorial. The page wires the parts together and
 * runs the frame loop; this decides what happens in play.
 */
export class Session {
  /** seconds of game time played, over every session on this save */
  played: number;
  /**
   * What has the player's attention instead of the garden. The pause menu
   * stops the world; the lab and the genome bank only take the controls, so
   * the beds grow meanwhile.
   */
  private modal: 'menu' | 'lab' | 'bank' | null = null;
  private won: boolean;
  private started = false;
  private saving: boolean;
  private sinceSave = 0;
  private readonly menu: PauseMenu;
  private readonly lab: LabVisit;
  /** the genome bank, as it's read from out in the garden */
  private readonly bank: GenomeBank;
  /** a slow victory lap round the planet while the celebration is up */
  private lapping = false;
  private lastPod: number;
  /** the pod in flight the camera is waiting to see come into view */
  private incoming: Pod | null = null;
  private sinceSlipHint = SLIP_HINT_INTERVAL;
  // what the tutorial watches
  /** metres driven this session */
  private driven = 0;
  private looked = false;
  /** whether the player has opened the planet view themselves */
  private surveyed = false;
  private menuOpened = false;
  private bankOpened = false;
  private readonly lastPosition = new Vector3();

  constructor(private readonly parts: SessionParts) {
    this.played = parts.saved?.played ?? 0;
    this.won = parts.saved?.won ?? false;
    this.saving = parts.saving;
    this.lastPod = parts.eco.pods.pods.at(-1)?.id ?? -1;
    this.menu = new PauseMenu(parts.sound, () => this.setModal(null), () => this.newGame());
    this.lab = new LabVisit(parts.renderer, parts.eco, parts.robot, parts.gardener, () => this.setModal(null), parts.tutorial !== null, parts.saving);
    this.bank = new GenomeBank(parts.eco, () => this.setModal(null));
    this.bank.element.classList.add('remote');
    this.bank.element.hidden = true;
    document.body.append(this.bank.element);
    parts.gardener.onOpenLab = () => this.setModal('lab');
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && this.save());
    addEventListener('pagehide', () => this.save());
  }

  /** whether the player chose New game just before this page loaded */
  static takeNewGameChoice(): boolean {
    const chosen = sessionStorage.getItem(NEW_GAME) !== null;
    sessionStorage.removeItem(NEW_GAME);
    return chosen;
  }

  /** hands the controls to the player */
  start(): void {
    this.started = true;
    this.parts.hud.playing = true;
    this.lastPosition.copy(this.parts.robot.position);
  }

  /** a new game on this planet; reloading is simpler than tearing everything down */
  newGame(): void {
    // stop the unload handlers saving the old game again
    this.saving = false;
    clearSave(this.parts.seed);
    sessionStorage.setItem(NEW_GAME, '1');
    location.reload();
  }

  get paused(): boolean {
    return this.modal === 'menu';
  }

  toggleMute(): void {
    const muted = this.parts.sound.toggleMute();
    if (this.modal === 'menu') this.menu.refresh();
    else if (this.started) this.parts.hud.toast(muted ? 'Sound off' : 'Sound on');
  }

  /**
   * A frame of play, if the player has the controls.
   * @returns the view's yaw input
   */
  update(dt: number): number {
    const { input, hud, rig } = this.parts;
    if (!this.started) {
      hud.setGoal(null);
      return 0;
    }
    if (input.pressed('Escape')) this.setModal(this.modal ? null : 'menu');
    else if (input.pressed('KeyG') && this.modal !== 'menu' && this.parts.eco.chapter > 1) this.setModal(this.modal ? null : this.parts.gardener.atLab ? 'lab' : 'bank');
    const turn = this.paused ? 0 : this.play(dt);
    const key = this.parts.eco.chapter > 1 ? CONDITIONS.map((c) => ({ label: CONDITION_NAMES[c], color: CONDITION_COLORS[c] })) : [];
    hud.setGoal(rig.levelName === 'planet' && !hud.showingCard ? this.goal() : null, key);
    return turn;
  }

  /** whether the player is inside the lab, which is drawn instead of the planet */
  get inLab(): boolean {
    return this.lab.inside;
  }

  /** the part of the frame that comes once the robot has been placed on the planet, since the lab moves it indoors */
  afterRobot(dt: number): void {
    if (!this.started) return;
    this.lab.update(dt);
    this.parts.hud.playing = !this.lab.inside;
  }

  renderLab(): void {
    this.lab.render();
  }

  /** zoom steps the camera should take this frame */
  get zoomSteps(): number {
    return this.started && this.modal === null ? this.parts.input.wheelSteps : 0;
  }

  celebrate(): void {
    const { rig, eco, hud } = this.parts;
    rig.setLevel('planet');
    this.lapping = true;
    const { species, animals } = eco.wildness;
    hud.showCard('Rewilded', 'The planet is alive', [`${duration(this.played / 60)} · ${species} species · ${animals} animals`, 'It can look after itself now.'], [
      { text: 'Keep gardening', primary: true, action: () => (this.lapping = false) },
      { text: 'Start again', action: () => this.newGame() },
    ]);
  }

  private play(dt: number): number {
    const { input, rig, robot, gardener, eco, hud, speed } = this.parts;
    const controls = this.modal === null;
    if (controls && input.pressed('Tab')) {
      rig.setLevel(rig.levelName === 'planet' ? 'walk' : 'planet');
      this.surveyed ||= rig.levelName === 'planet';
    }
    let turn = 0;
    let throttle = 0;
    let steer = 0;
    if (controls) {
      if (input.held('KeyQ')) turn += 1;
      if (input.held('KeyE')) turn -= 1;
      rig.rotate(-input.drag * 0.005);
      this.looked ||= turn !== 0 || input.drag !== 0 || input.wheelSteps !== 0;
      if (input.held('KeyW') || input.held('ArrowUp')) throttle += 1;
      if (input.held('KeyS') || input.held('ArrowDown')) throttle -= 1;
      if (input.held('KeyD') || input.held('ArrowRight')) steer += 1;
      if (input.held('KeyA') || input.held('ArrowLeft')) steer -= 1;
    }
    const boosting = throttle > 0 && (input.held('ShiftLeft') || input.held('ShiftRight')) && gardener.boost(dt);
    robot.update(dt, throttle, steer, boosting);
    this.driven += this.lastPosition.distanceTo(robot.position);
    this.lastPosition.copy(robot.position);
    if (controls) gardener.update(dt, input);
    else gardener.idle();
    for (const event of eco.update(dt * speed, robot.dir)) {
      switch (event) {
        case 'moths':
          hud.toast('Moths have risen from the ground');
          break;
        case 'hopper':
          hud.toast('A hopper has come up out of the ground');
          break;
        case 'lab':
          this.labFound();
          this.save();
          break;
        case 'ripe':
          hud.toast('Hybrid seeds are ripe in the lab');
          break;
        default:
          event satisfies never;
      }
    }
    this.sinceSlipHint += dt;
    if (robot.slipping > 0.5 && this.sinceSlipHint > SLIP_HINT_INTERVAL) {
      this.sinceSlipHint = 0;
      hud.toast(eco.planet.grade(robot.dir) > ROOTED_GRIP ? 'Too steep to climb' : 'Too loose to climb. Roots would bind it');
    }
    this.played += dt * speed;
    if (!this.won && eco.wildness.score >= 1) {
      this.won = true;
      this.celebrate();
      this.save();
    }
    this.sinceSave += dt;
    if (this.sinceSave > AUTOSAVE) this.save();
    this.watchPods();
    this.updateTutorial(dt);
    if (this.lapping) turn += LAP_ORBIT;
    return turn;
  }

  private watchPods(): void {
    const { eco, rig, robot, gardener, hud, speed } = this.parts;
    const { pods } = eco;
    const newest = pods.pods.at(-1);
    if (newest && newest.id > this.lastPod) {
      this.lastPod = newest.id;
      if (newest.id === 0) {
        hud.toast('A cargo pod is coming down!');
        this.incoming = newest;
      }
    }
    // The 3/4 view can't see the sky, so step back to watch the first pod
    // land, but only once there's something to see. Later ones the player
    // knows to look out for.
    const incoming = this.incoming;
    if (incoming && pods.landed(incoming)) this.incoming = null;
    else if (incoming && rig.sees(podHead(incoming, incoming.age + GLANCE_LEAD * speed, _head))) {
      rig.glance((incoming.flight - incoming.age) / speed + 1.5);
      this.incoming = null;
    }
    for (const c of pods.collect(robot.position, COLLECT_RADIUS)) gardener.receive(c.payload);
    hud.setMarkers(podMarkers(pods, rig.camera, robot.position, innerWidth, innerHeight));
  }

  private updateTutorial(dt: number): void {
    const { tutorial, gardener, eco } = this.parts;
    if (!tutorial || tutorial.finished) return;
    tutorial.update(dt, {
      tally: gardener.tally,
      driven: this.driven,
      looked: this.looked,
      surveyed: this.surveyed,
      podDown: eco.pods.pods.length > 0,
      chapter: eco.chapter,
      flowering: eco.garden.plants.some((p) => p.phase === 'flowering'),
      carrying: gardener.pollen.length > 0,
      menuOpened: this.menuOpened,
      bankOpened: this.bankOpened,
    });
  }

  private setModal(modal: 'menu' | 'lab' | 'bank' | null): void {
    if (modal === this.modal) return;
    if (this.modal === 'menu') this.menu.close();
    if (this.modal === 'lab') this.lab.leave();
    if (this.modal === 'bank') this.bank.element.hidden = true;
    this.modal = modal;
    this.parts.sound.pause(modal === 'menu');
    this.parts.hud.docked = modal === 'bank';
    if (modal === 'menu') {
      this.menuOpened = true;
      this.menu.open(this.goal());
      this.save();
    } else if (modal === 'lab') {
      this.lab.enter();
    } else if (modal === 'bank') {
      this.bankOpened = true;
      this.bank.render();
      this.bank.element.hidden = false;
    }
  }

  private goal(): string {
    return this.parts.eco.chapter === 1
      ? 'Climb out of the crater. The landslide is too loose to climb, but roots bind loose ground: plant your way up it.'
      : 'Bring the whole planet back to life, with plant cover, plenty of species and animals. Some places are too harsh for most plants: breed ones that cope.';
  }

  private labFound(): void {
    this.parts.hud.showCard(
      'Found',
      'The genome lab',
      [
        "The ship's genome lab came down in one piece, and its scanner is yours. Bring it pollen, and it can breed plants for places yours can't live.",
      ],
      [{ text: 'Carry on', primary: true }],
    );
  }

  private save(): void {
    if (!this.saving) return;
    const { seed, gardener, sky, robot, eco } = this.parts;
    this.sinceSave = 0;
    writeSave(seed, {
      played: this.played,
      won: this.won,
      energy: gardener.energy,
      pollen: gardener.pollen.map((p) => [p.species, encodeGenome(p.genome)]),
      timeOfDay: sky.timeOfDay,
      robot: { dir: robot.dir.toArray(), heading: robot.heading.toArray() },
      eco: eco.save(),
    });
  }
}

function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

const _head = new Vector3();
