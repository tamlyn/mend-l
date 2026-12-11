import { NeutralToneMapping, PCFSoftShadowMap, Scene, Vector3 } from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { installHooks } from './core/hooks';
import { Rng } from './core/Seed';
import { Input } from './core/input';
import { CameraRig, ZOOM_LEVELS, type ZoomLevel } from './game/cameraRig';
import { Robot } from './game/robot';
import { Ground, buildRocks } from './render/planetMesh';
import { wildnessLevel } from './render/world';
import { Post } from './render/post';
import { Sky } from './render/sky';
import { GardenView } from './render/gardenView';
import { Ecosystem } from './sim/ecosystem';
import type { Comet } from './sim/comets';
import { FaunaView } from './render/faunaView';
import { Gardener } from './game/gardener';
import { plantDemo } from './game/demo';
import { Hud } from './ui/hud';
import { CometView, cometHead } from './render/cometView';
import { cometMarkers } from './game/waypoints';
import { clearSave, readSave, writeSave } from './game/save';
import { Intro } from './game/intro';
import { Tutorial } from './game/tutorial';
import { showTitle } from './ui/title';
import { Sound } from './audio/sound';
import { PauseMenu } from './ui/menu';

/** how close the robot must drive to pick up a landed comet, in metres */
const COLLECT_RADIUS = 2.5;
/** seconds between autosaves */
const AUTOSAVE = 30;
/** how far ahead to look for a comet coming into view, so the zoom out has time to happen */
const GLANCE_LEAD = 0.5;
/** how fast the title screen swings round the planet, as yaw input from -1 to 1 */
const TITLE_ORBIT = 0.08;
/** set just before reloading for a new game, so the title screen isn't shown twice */
const NEW_GAME = 'space-garden:new-game';

const params = new URLSearchParams(location.search);
const hooks = installHooks();

async function boot(): Promise<void> {
  if (!('gpu' in navigator)) throw new Error('This game needs WebGPU. Try a recent desktop Chrome.');
  const app = document.getElementById('app') as HTMLElement;

  const renderer = new WebGPURenderer({ antialias: true });
  await renderer.init();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  app.appendChild(renderer.domElement);

  const seed = Number(params.get('seed') ?? 1);
  // test setups neither load nor save, so they can't clobber a real game
  let saving = !params.has('demo') && params.get('save') !== '0';
  if (params.has('fresh')) clearSave(seed);
  const saved = saving ? readSave(seed) : null;
  const eco = new Ecosystem(seed, params.has('comet') ? Number(params.get('comet')) : undefined);
  if (saved) eco.load(saved.eco);
  else eco.stockStarter();
  const { planet, garden, life, fauna, comets } = eco;
  const scene = new Scene();
  const ground = new Ground(planet, life);
  scene.add(ground.mesh, buildRocks(planet));

  const robot = saved
    ? new Robot(planet, new Vector3().fromArray(saved.robot.dir), new Vector3().fromArray(saved.robot.heading))
    : new Robot(planet, planet.flatSpot(new Vector3(0.15, 0.2, 1), new Rng(seed)));
  scene.add(robot.object);
  const rig = new CameraRig(robot, planet.radius);
  const zoom = params.get('zoom');
  if (zoom && (ZOOM_LEVELS as readonly string[]).includes(zoom)) rig.setLevel(zoom as ZoomLevel);
  rig.rotate(Number(params.get('yaw') ?? 0));
  rig.snap();

  const sky = new Sky(scene, planet.radius);
  const tod = params.get('tod');
  if (tod !== null) sky.timeOfDay = Number(tod);
  else if (saved) sky.timeOfDay = saved.timeOfDay;
  const frozen = params.get('freeze') === '1';

  const post = new Post(renderer, scene, rig.camera);
  const input = new Input(renderer.domElement);

  if (params.get('demo') === '1') {
    plantDemo(garden, eco.library, eco.taxonomy, robot.dir, planet.radius, new Rng(seed + 7));
    // as if the demo garden had been there a while
    life.update(60, garden.plants);
  }
  /** overrides the wildness the look is driven by, for testing */
  const forcedWild = parseWild(params.get('wild'));
  const faunaView = new FaunaView(planet);
  const gardenView = new GardenView();
  const hud = new Hud(document.getElementById('hud') as HTMLElement);
  const gardener = new Gardener(eco, robot, rig.camera, hud);
  if (saved) gardener.energy = saved.energy;
  const cometView = new CometView();
  const sound = new Sound(eco, robot, rig.camera, gardener.tally);
  let lastComet = comets.comets.at(-1)?.id ?? -1;
  /** the comet in flight the camera is waiting to see come into view */
  let incoming: Comet | null = null;
  let played = saved?.played ?? 0;
  let won = saved?.won ?? false;
  let sinceSave = 0;

  /** a new game on this planet; reloading is simpler than tearing everything down */
  const newGame = (): void => {
    // stop the unload handlers saving the old game again
    saving = false;
    clearSave(seed);
    sessionStorage.setItem(NEW_GAME, '1');
    location.reload();
  };

  const save = (): void => {
    if (!saving) return;
    sinceSave = 0;
    writeSave(seed, {
      played,
      won,
      energy: gardener.energy,
      timeOfDay: sky.timeOfDay,
      robot: { dir: robot.dir.toArray(), heading: robot.heading.toArray() },
      eco: eco.save(),
    });
  };
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && save());
  addEventListener('pagehide', save);

  let paused = false;
  /** whether the player has opened the pause menu, for the tutorial */
  let menuOpened = false;
  const setPaused = (on: boolean): void => {
    paused = on;
    sound.pause(on);
    if (on) {
      menuOpened = true;
      menu.open();
      save();
    } else menu.close();
  };
  const menu = new PauseMenu(sound, () => setPaused(false), newGame);

  const celebrate = (): void => {
    rig.setLevel('planet');
    hud.celebrate(
      { minutes: played / 60, species: eco.wildness.species, animals: eco.wildness.animals },
      newGame,
    );
  };
  scene.add(gardenView.object, gardener.cursor.object, gardener.beam.object, cometView.object, faunaView.object);
  /** simulation speed multiplier, for testing */
  const speed = Number(params.get('speed') ?? 1);

  const resize = (): void => {
    renderer.setSize(innerWidth, innerHeight);
    rig.camera.aspect = innerWidth / innerHeight;
    rig.camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  const waiters: { frame: number; resolve: () => void }[] = [];
  hooks.settle = (frames) =>
    new Promise((resolve) => waiters.push({ frame: hooks.stats.frame + frames, resolve }));

  type Mode = 'title' | 'intro' | 'play';
  let mode: Mode = 'title';
  let intro: Intro | null = null;
  const tutorialParam = params.get('tutorial');
  const tutorial = tutorialParam === '0' ? null : new Tutorial(hud, saving, tutorialParam === '1');
  /** metres driven this session, for the tutorial */
  let driven = 0;
  let looked = false;
  /** whether the player has opened the planet view themselves */
  let surveyed = false;
  const lastPosition = robot.position.clone();

  const startIntro = (): void => {
    mode = 'intro';
    intro = new Intro(robot, rig, hud, () => sound.crash());
    scene.add(intro.object);
  };
  const startPlay = (): void => {
    mode = 'play';
    intro = null;
    hud.playing = true;
    lastPosition.copy(robot.position);
    if (params.get('rewilded') === '1') celebrate();
  };

  hud.playing = false;
  const newGameChosen = sessionStorage.getItem(NEW_GAME) !== null;
  sessionStorage.removeItem(NEW_GAME);
  if (params.get('title') === '0') startPlay();
  else if (newGameChosen && !saved) startIntro();
  else {
    rig.setLevel('planet');
    rig.snap();
    robot.object.visible = saved !== null;
    void showTitle(saved !== null).then((choice) => {
      if (choice === 'new' && saved) newGame();
      else if (choice === 'new') startIntro();
      else {
        rig.setLevel('walk');
        startPlay();
      }
    });
  }

  /** a frame of the game proper; returns the view's yaw input */
  const playFrame = (dt: number): number => {
    if (input.pressed('Tab')) {
      rig.setLevel(rig.levelName === 'planet' ? 'walk' : 'planet');
      surveyed ||= rig.levelName === 'planet';
    }
    let turn = 0;
    if (input.held('KeyQ')) turn += 1;
    if (input.held('KeyE')) turn -= 1;
    rig.rotate(-input.drag * 0.005);
    looked ||= turn !== 0 || input.drag !== 0 || input.wheelSteps !== 0;

    let throttle = 0;
    let steer = 0;
    if (input.held('KeyW') || input.held('ArrowUp')) throttle += 1;
    if (input.held('KeyS') || input.held('ArrowDown')) throttle -= 1;
    if (input.held('KeyD') || input.held('ArrowRight')) steer += 1;
    if (input.held('KeyA') || input.held('ArrowLeft')) steer -= 1;
    const boosting = throttle > 0 && (input.held('ShiftLeft') || input.held('ShiftRight')) && gardener.boost(dt);
    robot.update(dt, throttle, steer, boosting);
    driven += lastPosition.distanceTo(robot.position);
    lastPosition.copy(robot.position);
    gardener.update(dt, input);
    for (const kind of eco.update(dt * speed, robot.dir)) {
      hud.toast(kind === 'moths' ? 'Moths have risen from the ground' : 'A hopper has come up out of the ground');
    }
    played += dt * speed;
    if (!won && eco.wildness.score >= 1) {
      won = true;
      celebrate();
      save();
    }
    sinceSave += dt;
    if (sinceSave > AUTOSAVE) save();
    const newest = comets.comets.at(-1);
    if (newest && newest.id > lastComet) {
      lastComet = newest.id;
      if (newest.id === 0) {
        hud.toast('A comet is coming down!');
        incoming = newest;
      }
    }
    // The 3/4 view can't see the sky, so step back to watch the first comet
    // land, but only once there's something to see. Later ones the player
    // knows to look out for.
    if (incoming && comets.landed(incoming)) incoming = null;
    if (incoming && rig.sees(cometHead(incoming, incoming.age + GLANCE_LEAD * speed, _head))) {
      rig.glance((incoming.flight - incoming.age) / speed + 1.5);
      incoming = null;
    }
    for (const c of comets.collect(robot.position, COLLECT_RADIUS)) gardener.receive(c.payload);
    hud.setMarkers(cometMarkers(comets, rig.camera, robot.position, innerWidth, innerHeight));
    if (tutorial && !tutorial.finished) {
      tutorial.update(dt, {
        tally: gardener.tally,
        driven,
        looked,
        surveyed,
        cometDown: comets.comets.length > 0,
        flowering: garden.plants.some((p) => p.phase === 'flowering'),
        menuOpened,
      });
    }
    // a slow victory lap round the planet while the celebration is up
    if (hud.celebrating) turn += 0.1;
    return turn;
  };

  let last = performance.now();
  let fpsAccum = 0;
  let fpsFrames = 0;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (mode === 'play' && input.pressed('Escape')) setPaused(!paused);
    if (input.pressed('KeyM')) {
      const muted = sound.toggleMute();
      if (paused) menu.refresh();
      else if (mode === 'play') hud.toast(muted ? 'Sound off' : 'Sound on');
    }
    /** how much time passes in the world this frame */
    const worldDt = paused ? 0 : dt;
    let turn = 0;
    if (mode === 'play') turn = paused ? 0 : playFrame(dt);
    else if (mode === 'intro') {
      if (intro?.update(dt, input.anyPressed)) startPlay();
    } else turn = TITLE_ORBIT;

    gardenView.sync(garden);
    ground.sync(life);
    faunaView.sync(fauna, worldDt * speed);
    cometView.sync(comets, worldDt * speed);
    const wild = eco.wildness;
    const look = forcedWild ?? wild.score;
    wildnessLevel.value = look;
    post.setWildness(look);
    rig.update(dt, turn, mode === 'play' && !paused ? input.wheelSteps : 0);
    if (!frozen) sky.advance(worldDt);
    sky.update(robot.position, rig.camera.position, rig.altitude);
    hud.setWildness(mode === 'play' && rig.levelName === 'planet' ? wild : null);
    sound.sync(look);
    post.render();
    input.endFrame();

    const s = hooks.stats;
    s.frame++;
    s.triangles = renderer.info.render.triangles;
    s.calls = renderer.info.render.drawCalls;
    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum > 0.5) {
      s.fps = Math.round(fpsFrames / fpsAccum);
      fpsAccum = fpsFrames = 0;
    }
    for (let i = waiters.length - 1; i >= 0; i--) {
      const w = waiters[i];
      if (w && s.frame >= w.frame) {
        w.resolve();
        waiters.splice(i, 1);
      }
    }
  });

  hooks.ready = true;
}

const _head = new Vector3();

function parseWild(value: string | null): number | null {
  const w = value === null || value === '' ? NaN : Number(value);
  return Number.isFinite(w) ? Math.min(1, Math.max(0, w)) : null;
}

boot().catch((e: unknown) => {
  const message = e instanceof Error ? e.message : String(e);
  hooks.error = message;
  const el = document.getElementById('error');
  if (el) {
    el.textContent = message;
    el.hidden = false;
  }
  console.error(e);
});
