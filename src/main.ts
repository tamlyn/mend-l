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
import { CATALOGUE } from './sim/catalogue';
import { Garden } from './sim/garden';
import { SeedLibrary } from './sim/library';
import { Taxonomy } from './sim/species';
import { LifeField } from './sim/life';
import { wildness } from './sim/wildness';
import { Fauna } from './sim/fauna';
import { FaunaView } from './render/faunaView';
import { Gardener } from './game/gardener';
import { plantDemo } from './game/demo';
import { Hud } from './ui/hud';
import { CometView } from './render/cometView';
import { Comets } from './sim/comets';
import { cometMarkers } from './game/waypoints';

/** how close the robot must drive to pick up a landed comet, in metres */
const COLLECT_RADIUS = 2.5;
import { Planet } from './sim/planet';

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
  const planet = new Planet(seed);
  const scene = new Scene();
  const life = new LifeField(planet);
  const ground = new Ground(planet, life);
  scene.add(ground.mesh, buildRocks(planet));

  const robot = new Robot(planet, planet.flatSpot(new Vector3(0.15, 0.2, 1), new Rng(seed)));
  scene.add(robot.object);
  const rig = new CameraRig(robot, planet.radius);
  const zoom = params.get('zoom');
  if (zoom && (ZOOM_LEVELS as readonly string[]).includes(zoom)) rig.setLevel(zoom as ZoomLevel);
  rig.rotate(Number(params.get('yaw') ?? 0));
  rig.snap();

  const sky = new Sky(scene, planet.radius);
  const tod = params.get('tod');
  if (tod !== null) sky.timeOfDay = Number(tod);
  const frozen = params.get('freeze') === '1';

  const post = new Post(renderer, scene, rig.camera);
  const input = new Input(renderer.domElement);

  const taxonomy = new Taxonomy();
  const garden = new Garden(planet, new Rng(seed ^ 0x9a4d), taxonomy);
  const library = new SeedLibrary(taxonomy);
  const starter = CATALOGUE[0]!;
  library.add({ species: taxonomy.register(starter.name, starter.genome).id, genome: starter.genome }, 5);
  if (params.get('demo') === '1') {
    plantDemo(garden, library, taxonomy, robot.dir, planet.radius, new Rng(seed + 7));
    // as if the demo garden had been there a while
    life.update(60, garden.plants);
  }
  /** overrides the wildness the look is driven by, for testing */
  const forcedWild = parseWild(params.get('wild'));
  const fauna = new Fauna(planet, garden, new Rng(seed ^ 0xfa07));
  const faunaView = new FaunaView(planet);
  const census = () => ({ moths: fauna.moths.length, hoppers: fauna.hoppers.length });
  let wild = wildness(garden.plants, life.coverage, census());
  /** wildness only changes when life spreads, plants are added or animals arrive */
  let wildKey = '';
  const gardenView = new GardenView();
  const hud = new Hud(document.getElementById('hud') as HTMLElement);
  const gardener = new Gardener(planet, garden, library, taxonomy, robot, rig.camera, hud);
  const comets = new Comets(planet, new Rng(seed ^ 0xc0e7), params.has('comet') ? Number(params.get('comet')) : undefined);
  const cometView = new CometView();
  let lastComet = -1;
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

  let last = performance.now();
  let fpsAccum = 0;
  let fpsFrames = 0;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (input.pressed('Tab')) rig.setLevel(rig.levelName === 'planet' ? 'walk' : 'planet');
    let turn = 0;
    if (input.held('KeyQ')) turn += 1;
    if (input.held('KeyE')) turn -= 1;
    rig.rotate(-input.drag * 0.005);

    let throttle = 0;
    let steer = 0;
    if (input.held('KeyW') || input.held('ArrowUp')) throttle += 1;
    if (input.held('KeyS') || input.held('ArrowDown')) throttle -= 1;
    if (input.held('KeyD') || input.held('ArrowRight')) steer += 1;
    if (input.held('KeyA') || input.held('ArrowLeft')) steer -= 1;
    robot.update(dt, throttle, steer);
    gardener.update(dt, input);
    garden.update(dt * speed);
    gardenView.sync(garden);
    life.update(dt * speed, garden.plants);
    ground.sync(life);
    for (const kind of fauna.update(dt * speed)) {
      hud.toast(kind === 'moths' ? 'Moths have risen from the ground' : 'A hopper has come up out of the ground');
    }
    faunaView.sync(fauna, dt * speed);
    const key = `${life.version}:${garden.plants.length}:${fauna.moths.length}:${fauna.hoppers.length}`;
    if (key !== wildKey) {
      wildKey = key;
      wild = wildness(garden.plants, life.coverage, census());
    }
    const look = forcedWild ?? wild.score;
    wildnessLevel.value = look;
    post.setWildness(look);
    comets.update(dt * speed, robot.dir);
    const newest = comets.comets.at(-1);
    if (newest && newest.id > lastComet) {
      lastComet = newest.id;
      hud.toast('A comet is coming down!');
      // the 3/4 view can't see the sky, so step back to watch it land
      rig.glance(newest.flight / speed + 1.5);
    }
    for (const c of comets.collect(robot.position, COLLECT_RADIUS)) gardener.receive(c.payload);
    cometView.sync(comets, dt * speed);
    hud.setMarkers(cometMarkers(comets, rig.camera, robot.position, innerWidth, innerHeight));
    rig.update(dt, turn, input.wheelSteps);
    if (!frozen) sky.advance(dt);
    sky.update(robot.position, robot.dir, rig.camera.position, rig.altitude);
    hud.setWildness(rig.levelName === 'planet' ? wild : null);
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

function parseWild(value: string | null): number | null {
  const w = value === null || value === '' ? NaN : Number(value);
  return Number.isFinite(w) ? Math.min(1, Math.max(0, w)) : null;
}

boot().catch((e: unknown) => {
  const message = e instanceof Error ? e.message : String(e);
  hooks.error = message;
  const el = document.getElementById('help');
  if (el) el.textContent = message;
  console.error(e);
});
