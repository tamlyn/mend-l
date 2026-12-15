import { NeutralToneMapping, PCFSoftShadowMap, Scene, Vector3 } from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { installHooks } from './core/hooks';
import { Rng } from './core/Seed';
import { Input } from './core/input';
import { CameraRig, ZOOM_LEVELS, type ZoomLevel } from './game/cameraRig';
import { Robot } from './game/robot';
import { Ground, buildRocks, overlayStrength } from './render/planetMesh';
import { forceWild, forcedWildness } from './render/world';
import { LifeMap } from './render/lifeMap';
import { WreckView } from './render/wreckView';
import { LabView } from './render/labView';
import { ChamberView } from './render/chamberView';
import { Post } from './render/post';
import { Sky } from './render/sky';
import { GardenView } from './render/gardenView';
import { Ecosystem } from './sim/ecosystem';
import { grip } from './sim/traction';
import { smoothstep } from './sim/planet';
import { LOCAL_REACH, localWildness } from './sim/wildness';
import { FaunaView } from './render/faunaView';
import { Gardener } from './game/gardener';
import { plantDemo } from './game/demo';
import { Hud } from './ui/hud';
import { PodView } from './render/podView';
import { clearSave, readSave } from './game/save';
import { decodeGenome } from './sim/genome';
import { Session } from './game/session';
import { INTRO_AFTER_BREAKUP, Intro } from './game/intro';
import { Tutorial } from './game/tutorial';
import { showTitle, waitToBegin } from './ui/title';
import { Sound } from './audio/sound';

/** how fast the title screen swings round the planet, as yaw input from -1 to 1 */
const TITLE_ORBIT = 0.08;
/** seconds between working out how wild it is round the robot */
const LOCAL_INTERVAL = 0.25;
/** camera heights over which the overlay of conditions fades in, in metres */
const OVERLAY_FROM = 60;
const OVERLAY_TO = 200;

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
  const saving = !params.has('demo') && params.get('save') !== '0';
  if (params.has('fresh')) clearSave(seed);
  const saved = saving ? readSave(seed) : null;
  const eco = new Ecosystem(seed, params.has('pod') ? Number(params.get('pod')) : undefined);
  if (saved) eco.load(saved.eco);
  else eco.stockStarter();
  const { planet, garden, life, fauna, pods } = eco;
  const scene = new Scene();
  const ground = new Ground(planet, life, eco.climate);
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
    // as if the lab had been found, so everything can be tried
    eco.chapter = 2;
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
  const chamberView = new ChamberView(planet);
  const faunaView = new FaunaView(planet);
  const gardenView = new GardenView();
  const hud = new Hud(document.getElementById('hud') as HTMLElement);
  const gardener = new Gardener(eco, robot, rig.camera, hud);
  if (saved) {
    gardener.energy = saved.energy;
    gardener.pollen.push(...saved.pollen.map(([species, genome]) => ({ species, genome: decodeGenome(genome) })));
  }
  const podView = new PodView();
  const sound = new Sound(eco, robot, rig.camera, gardener.tally);
  scene.add(
    gardenView.object,
    gardener.cursor.object,
    gardener.beam.object,
    podView.object,
    faunaView.object,
    wreckView.object,
    labView.object,
    chamberView.object,
  );
  /** simulation speed multiplier, for testing */
  const speed = Number(params.get('speed') ?? 1);
  const tutorialParam = params.get('tutorial');
  const tutorial = tutorialParam === '0' ? null : new Tutorial(hud, saving, tutorialParam === '1');
  const session = new Session({ seed, eco, robot, rig, gardener, hud, sky, sound, input, tutorial, saved, saving, speed });

  const resize = (): void => {
    renderer.setSize(innerWidth, innerHeight);
    rig.camera.aspect = innerWidth / innerHeight;
    rig.camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  type Mode = 'title' | 'intro' | 'play';
  let mode: Mode = 'title';
  let intro: Intro | null = null;
  /** how wild it is round the robot, eased so the music and grade don't jump */
  let around = forcedWild ?? localWildness(life.around(robot.dir, LOCAL_REACH));
  let aroundTarget = around;
  let sinceLocal = 0;
  /** seconds on the title screen, to keep the ship moving */
  let titleTime = 0;

  const startIntro = (): Intro => {
    mode = 'intro';
    intro = new Intro(robot, rig, document.getElementById('hud') as HTMLElement, wreckView, labView, sound, planet, renderer);
    scene.add(intro.object);
    return intro;
  };
  const startPlay = (): void => {
    mode = 'play';
    intro = null;
    session.start();
    if (params.get('rewilded') === '1') session.celebrate();
  };

  hud.playing = false;
  const newGameChosen = Session.takeNewGameChoice();
  if (params.has('intro')) {
    startIntro().skipTo(Number(params.get('intro')));
  } else if (params.get('title') === '0') startPlay();
  else if (newGameChosen && !saved) {
    rig.setLevel('planet');
    rig.snap();
    robot.object.visible = labView.object.visible = false;
    void waitToBegin().then(startIntro);
  }
  else {
    rig.setLevel('planet');
    rig.snap();
    // on a new game the lab is still aboard the ship
    robot.object.visible = labView.object.visible = saved !== null;
    void showTitle(saved !== null).then((choice) => {
      if (choice === 'new' && saved) session.newGame();
      else if (choice === 'new') startIntro();
      else {
        rig.setLevel('walk');
        startPlay();
      }
    });
  }

  let last = performance.now();
  let fpsAccum = 0;
  let fpsFrames = 0;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (input.pressed('KeyM')) session.toggleMute();
    let turn = session.update(dt);
    /** how much time passes in the world this frame */
    const worldDt = session.paused ? 0 : dt;
    if (mode === 'intro') {
      if (intro?.update(dt, input.anyPressed)) startPlay();
    } else if (mode === 'title') {
      turn = TITLE_ORBIT;
      titleTime += dt;
    }

    gardenView.sync(garden);
    ground.sync(life);
    lifeMap.sync(worldDt);
    faunaView.sync(fauna, worldDt * speed);
    podView.sync(pods, worldDt * speed);
    labView.sync(worldDt, eco.chapter > 1);
    chamberView.sync(eco.lab, eco.chapter > 1, worldDt);
    // the intro draws the wreck itself; on the title screen of a new game the ship is still whole
    if (mode === 'play' || saved) wreckView.sync(session.played + INTRO_AFTER_BREAKUP);
    else if (mode === 'title') wreckView.sync(titleTime - 600);
    sinceLocal += dt;
    if (sinceLocal > LOCAL_INTERVAL) {
      sinceLocal = 0;
      aroundTarget = forcedWild ?? localWildness(life.around(robot.dir, LOCAL_REACH));
    }
    around += (aroundTarget - around) * Math.min(1, dt);
    post.setWildness(around);
    rig.update(dt, turn, session.zoomSteps);
    intro?.frame(rig.camera, dt);
    // the conditions matter once the scanner can read them
    overlayStrength.value = eco.chapter > 1 && mode === 'play' ? smoothstep(OVERLAY_FROM, OVERLAY_TO, rig.altitude) : 0;
    if (!frozen) sky.advance(worldDt);
    sky.update(robot.position, rig.camera.position, rig.altitude);
    // beyond the fog's far edge, plants are the colour of the fog anyway
    gardenView.cull(rig.camera, planet.radius, sky.fog.far);
    sound.sync(around);
    if (intro?.inShip) intro.renderShip();
    else post.render();
    input.endFrame();

    const s = hooks.stats;
    s.triangles = renderer.info.render.triangles;
    s.calls = renderer.info.render.drawCalls;
    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum > 0.5) {
      s.fps = Math.round(fpsFrames / fpsAccum);
      fpsAccum = fpsFrames = 0;
    }
    hooks.endFrame();
  });

  hooks.ready = true;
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
