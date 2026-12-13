import { NeutralToneMapping, PCFSoftShadowMap, Scene, Vector3 } from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { installHooks } from './core/hooks';
import { Rng } from './core/Seed';
import { Input } from './core/input';
import { CameraRig, ZOOM_LEVELS, type ZoomLevel } from './game/cameraRig';
import { Robot } from './game/robot';
import { Ground, buildRocks } from './render/planetMesh';
import { forceWild, forcedWildness } from './render/world';
import { LifeMap } from './render/lifeMap';
import { WreckView } from './render/wreckView';
import { LabView } from './render/labView';
import { Post } from './render/post';
import { Sky } from './render/sky';
import { GardenView } from './render/gardenView';
import { Ecosystem } from './sim/ecosystem';
import type { Pod } from './sim/pods';
import { ROOTED_GRIP, grip } from './sim/traction';
import { LOCAL_REACH, localWildness } from './sim/wildness';
import { FaunaView } from './render/faunaView';
import { Gardener } from './game/gardener';
import { plantDemo } from './game/demo';
import { Hud } from './ui/hud';
import { PodView, podHead } from './render/podView';
import { podMarkers } from './game/waypoints';
import { clearSave, readSave, writeSave } from './game/save';
import { INTRO_AFTER_BREAKUP, Intro } from './game/intro';
import { Tutorial } from './game/tutorial';
import { showTitle } from './ui/title';
import { Sound } from './audio/sound';
import { PauseMenu } from './ui/menu';

/** how close the robot must drive to pick up a landed pod, in metres */
const COLLECT_RADIUS = 2.5;
/** seconds between autosaves */
const AUTOSAVE = 30;
/** how far ahead to look for a pod coming into view, so the zoom out has time to happen */
const GLANCE_LEAD = 0.5;
/** how fast the title screen swings round the planet, as yaw input from -1 to 1 */
const TITLE_ORBIT = 0.08;
/** seconds between working out how wild it is round the robot */
const LOCAL_INTERVAL = 0.25;
/** seconds between telling the player why the robot is slipping */
const SLIP_HINT_INTERVAL = 12;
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
  const eco = new Ecosystem(seed, params.has('pod') ? Number(params.get('pod')) : undefined);
  if (saved) eco.load(saved.eco);
  else eco.stockStarter();
  const { planet, garden, life, fauna, pods } = eco;
  const scene = new Scene();
  const ground = new Ground(planet, life);
  scene.add(ground.mesh, buildRocks(planet));

  const traction = (dir: Vector3): number => grip(planet, life, dir);
  const robot = saved
    ? new Robot(planet, traction, new Vector3().fromArray(saved.robot.dir), new Vector3().fromArray(saved.robot.heading))
    : new Robot(planet, traction, planet.basin.spawn, planet.basin.slide);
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
  /** overrides the wildness the look and music are driven by, for testing */
  const forcedWild = parseWild(params.get('wild'));
  if (forcedWild !== null) {
    forceWild.value = 1;
    forcedWildness.value = forcedWild;
  }
  const lifeMap = new LifeMap(life);
  const wreckView = new WreckView(eco.wreck);
  const labView = new LabView(planet);
  const faunaView = new FaunaView(planet);
  const gardenView = new GardenView();
  const hud = new Hud(document.getElementById('hud') as HTMLElement);
  const gardener = new Gardener(eco, robot, rig.camera, hud);
  if (saved) gardener.energy = saved.energy;
  const podView = new PodView();
  const sound = new Sound(eco, robot, rig.camera, gardener.tally);
  let lastPod = pods.pods.at(-1)?.id ?? -1;
  /** the pod in flight the camera is waiting to see come into view */
  let incoming: Pod | null = null;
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
      menu.open(goal());
      save();
    } else menu.close();
  };
  const menu = new PauseMenu(sound, () => setPaused(false), newGame);

  const goal = (): string =>
    eco.chapter === 1
      ? 'Climb out of the crater. The landslide is too loose to climb, but roots bind loose ground: plant your way up it.'
      : 'Bring the whole planet back to life, with plant cover, plenty of species and animals.';

  /** a slow victory lap round the planet while the celebration is up */
  let lapping = false;
  const celebrate = (): void => {
    rig.setLevel('planet');
    lapping = true;
    const { species, animals } = eco.wildness;
    hud.showCard('Rewilded', 'The planet is alive', [`${duration(played / 60)} · ${species} species · ${animals} animals`, 'It can look after itself now.'], [
      { text: 'Keep gardening', primary: true, action: () => (lapping = false) },
      { text: 'Start again', action: newGame },
    ]);
  };
  const labFound = (): void => {
    hud.showCard(
      'Found',
      'The genome lab',
      [
        "The ship's genome lab came down in one piece. Its sequencer can read pollen, so now you can cross plants by hand.",
        'Beyond the crater, the whole planet is waiting.',
      ],
      [{ text: 'Carry on', primary: true }],
    );
  };
  scene.add(
    gardenView.object,
    gardener.cursor.object,
    gardener.beam.object,
    podView.object,
    faunaView.object,
    wreckView.object,
    labView.object,
  );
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
  /** how wild it is round the robot, eased so the music and grade don't jump */
  let around = forcedWild ?? localWildness(life.around(robot.dir, LOCAL_REACH));
  let aroundTarget = around;
  let sinceLocal = 0;
  let sinceSlipHint = SLIP_HINT_INTERVAL;
  /** seconds on the title screen, to keep the ship moving */
  let titleTime = 0;
  const lastPosition = robot.position.clone();

  const startIntro = (): void => {
    mode = 'intro';
    intro = new Intro(robot, rig, hud, wreckView, labView, sound);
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
    // on a new game the lab is still aboard the ship
    robot.object.visible = labView.object.visible = saved !== null;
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
    for (const event of eco.update(dt * speed, robot.dir)) {
      if (event === 'moths') hud.toast('Moths have risen from the ground');
      else if (event === 'hopper') hud.toast('A hopper has come up out of the ground');
      else {
        labFound();
        save();
      }
    }
    sinceSlipHint += dt;
    if (robot.slipping > 0.5 && sinceSlipHint > SLIP_HINT_INTERVAL) {
      sinceSlipHint = 0;
      hud.toast(planet.grade(robot.dir) > ROOTED_GRIP ? 'Too steep to climb' : 'Too loose to climb. Roots would bind it');
    }
    played += dt * speed;
    if (!won && eco.wildness.score >= 1) {
      won = true;
      celebrate();
      save();
    }
    sinceSave += dt;
    if (sinceSave > AUTOSAVE) save();
    const newest = pods.pods.at(-1);
    if (newest && newest.id > lastPod) {
      lastPod = newest.id;
      if (newest.id === 0) {
        hud.toast('A cargo pod is coming down!');
        incoming = newest;
      }
    }
    // The 3/4 view can't see the sky, so step back to watch the first pod
    // land, but only once there's something to see. Later ones the player
    // knows to look out for.
    if (incoming && pods.landed(incoming)) incoming = null;
    if (incoming && rig.sees(podHead(incoming, incoming.age + GLANCE_LEAD * speed, _head))) {
      rig.glance((incoming.flight - incoming.age) / speed + 1.5);
      incoming = null;
    }
    for (const c of pods.collect(robot.position, COLLECT_RADIUS)) gardener.receive(c.payload);
    hud.setMarkers(podMarkers(pods, rig.camera, robot.position, innerWidth, innerHeight));
    if (tutorial && !tutorial.finished) {
      tutorial.update(dt, {
        tally: gardener.tally,
        driven,
        looked,
        surveyed,
        podDown: pods.pods.length > 0,
        chapter: eco.chapter,
        flowering: garden.plants.some((p) => p.phase === 'flowering'),
        menuOpened,
      });
    }
    if (lapping) turn += 0.1;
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
    } else {
      turn = TITLE_ORBIT;
      titleTime += dt;
    }

    gardenView.sync(garden);
    ground.sync(life);
    lifeMap.sync(worldDt);
    faunaView.sync(fauna, worldDt * speed);
    podView.sync(pods, worldDt * speed);
    labView.sync(worldDt, eco.chapter > 1);
    // the intro draws the wreck itself; on the title screen of a new game the ship is still whole
    if (mode === 'play' || saved) wreckView.sync(played + INTRO_AFTER_BREAKUP);
    else if (mode === 'title') wreckView.sync(titleTime - 600);
    sinceLocal += dt;
    if (sinceLocal > LOCAL_INTERVAL) {
      sinceLocal = 0;
      aroundTarget = forcedWild ?? localWildness(life.around(robot.dir, LOCAL_REACH));
    }
    around += (aroundTarget - around) * Math.min(1, dt);
    post.setWildness(around);
    rig.update(dt, turn, mode === 'play' && !paused ? input.wheelSteps : 0);
    if (!frozen) sky.advance(worldDt);
    sky.update(robot.position, rig.camera.position, rig.altitude);
    // beyond the fog's far edge, plants are the colour of the fog anyway
    gardenView.cull(rig.camera, planet.radius, sky.fog.far);
    hud.setGoal(mode === 'play' && rig.levelName === 'planet' && !hud.showingCard ? goal() : null);
    sound.sync(around);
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

function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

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
