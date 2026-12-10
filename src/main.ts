import { NeutralToneMapping, PCFSoftShadowMap, Scene, Vector3 } from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { installHooks } from './core/hooks';
import { Rng } from './core/Seed';
import { Input } from './core/input';
import { CameraRig, ZOOM_LEVELS, type ZoomLevel } from './game/cameraRig';
import { Robot } from './game/robot';
import { buildPlanetMesh, buildRocks } from './render/planetMesh';
import { Post } from './render/post';
import { Sky } from './render/sky';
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
  scene.add(buildPlanetMesh(planet), buildRocks(planet));

  const robot = new Robot(planet, planet.flatSpot(new Vector3(0.15, 0.2, 1), new Rng(seed)));
  scene.add(robot.object);
  const rig = new CameraRig(robot, planet.radius);
  const zoom = params.get('zoom');
  if (zoom && (ZOOM_LEVELS as readonly string[]).includes(zoom)) rig.setLevel(zoom as ZoomLevel, true);
  rig.rotate(Number(params.get('yaw') ?? 0));

  const sky = new Sky(scene, planet.radius);
  const tod = params.get('tod');
  if (tod !== null) sky.timeOfDay = Number(tod);
  const frozen = params.get('freeze') === '1';

  const post = new Post(renderer, scene, rig.camera);
  const input = new Input(renderer.domElement);

  const resize = (): void => {
    renderer.setSize(innerWidth, innerHeight);
    rig.camera.aspect = innerWidth / innerHeight;
    rig.camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  const want = new Vector3();
  const right = new Vector3();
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

    right.crossVectors(rig.forward, robot.dir);
    want.set(0, 0, 0);
    if (input.held('KeyW') || input.held('ArrowUp')) want.add(rig.forward);
    if (input.held('KeyS') || input.held('ArrowDown')) want.sub(rig.forward);
    if (input.held('KeyD') || input.held('ArrowRight')) want.add(right);
    if (input.held('KeyA') || input.held('ArrowLeft')) want.sub(right);

    robot.update(dt, want);
    rig.update(dt, turn, input.wheelSteps);
    if (!frozen) sky.advance(dt);
    sky.update(robot.position, robot.dir, rig.camera.position, rig.altitude);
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

boot().catch((e: unknown) => {
  const message = e instanceof Error ? e.message : String(e);
  hooks.error = message;
  const el = document.getElementById('help');
  if (el) el.textContent = message;
  console.error(e);
});
