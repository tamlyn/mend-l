/**
 * Debug page: a grid of plants for judging the generators by eye. With
 * `?crosses=1`, each row is a compatible catalogue pair with a brood of
 * their hybrids between them. With `?stages=1`, each row is a catalogue
 * species growing from seed to flower. `?growth=` sets how grown the
 * other views are.
 */
import { CircleGeometry, Color, DirectionalLight, Group, HemisphereLight, Matrix4, Mesh, NeutralToneMapping, PCFSoftShadowMap, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three';
import { MeshStandardNodeMaterial, WebGPURenderer } from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { installHooks } from './core/hooks';
import { Rng } from './core/Seed';
import { Post } from './render/post';
import { forceWild, forcedWildness } from './render/world';
import { PlantRenderer } from './render/plants';
import { CATALOGUE } from './sim/catalogue';
import { BODY_PLANS, compatible, crossover, mutate, randomGenome, type Genome } from './sim/genome';

const SPACING = 7;
const PER_ROW = 8;
const params = new URLSearchParams(location.search);
const hooks = installHooks();

async function boot(): Promise<void> {
  const renderer = new WebGPURenderer({ antialias: true });
  await renderer.init();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);

  const scene = new Scene();
  const ground = new Mesh(new CircleGeometry(60, 40), new MeshStandardNodeMaterial({ color: '#b8a294', flatShading: true }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const sun = new DirectionalLight('#ffe2c4', 2.6);
  sun.position.set(-20, 30, 15);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, far: 100 });
  const ambient = new HemisphereLight('#b8a8d8', '#8a6a68', 1.5);
  scene.add(sun, ambient);

  const camera = new PerspectiveCamera(40, 1, 0.1, 500);
  camera.position.set(0, 26, 42).multiplyScalar(Number(params.get('dist') ?? 1));
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 2, 0);
  controls.update();

  const post = new Post(renderer, scene, camera);
  // there's no planet here, so the look is set by hand: `wild`, from 0 to 1
  forceWild.value = 1;
  forcedWildness.value = Number(params.get('wild') ?? 0.4);

  let seed = Number(params.get('seed') ?? 1);
  let garden = new Group();
  const plant = (): void => {
    scene.remove(garden);
    garden = new Group();
    scene.add(garden);
    const plants = new PlantRenderer(garden);
    const rng = new Rng(seed);
    const rows: Genome[][] = [CATALOGUE.map((c) => c.genome)];
    const stages = params.get('stages') === '1';
    if (stages) {
      rows.length = 0;
      for (const { genome } of CATALOGUE) rows.push(Array.from({ length: PER_ROW }, () => genome));
    } else if (params.get('crosses') === '1') {
      for (const { genome: a } of CATALOGUE) {
        for (const { genome: b } of CATALOGUE) {
          if (a === b || !compatible(a, b)) continue;
          const brood = Array.from({ length: PER_ROW - 2 }, () => mutate(crossover(a, b, rng), rng, 0.02));
          rows.push([a, ...brood, b]);
        }
      }
    } else {
      for (const plan of BODY_PLANS) {
        const form = (BODY_PLANS.indexOf(plan) + 0.5) / BODY_PLANS.length;
        rows.push(Array.from({ length: PER_ROW }, () => ({ ...randomGenome(rng), form })));
      }
    }
    const m = new Matrix4();
    rows.forEach((row, r) => {
      row.forEach((g, i) => {
        const pos = new Vector3((i - (row.length - 1) / 2) * SPACING, 0, (2 - r) * SPACING);
        m.compose(pos, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), rng.range(0, 6.28)), new Vector3(1, 1, 1));
        // the last stage of a growing row is in flower
        const growth = stages ? i / (row.length - 2) : Number(params.get('growth') ?? 1);
        plants.update(plants.add(g, m), Math.min(1, growth), growth > 1 || (!stages && growth >= 1) ? 1 : 0, false);
      });
    });
    console.log(`seed ${seed}: ${plants.meshCount} distinct meshes`);
  };
  plant();

  let night = params.get('night') === '1';
  const light = (): void => {
    sun.intensity = night ? 0 : 2.6;
    ambient.intensity = night ? 0.6 : 1.5;
    scene.background = new Color(night ? '#120c26' : '#4a3a6a');
  };
  light();

  addEventListener('keydown', (e) => {
    if (e.code === 'KeyR') {
      seed++;
      plant();
    }
    if (e.code === 'KeyN') {
      night = !night;
      light();
    }
  });

  const resize = (): void => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  const waiters: { frame: number; resolve: () => void }[] = [];
  hooks.settle = (frames) => new Promise((resolve) => waiters.push({ frame: hooks.stats.frame + frames, resolve }));
  renderer.setAnimationLoop(() => {
    controls.update();
    post.render();
    hooks.stats.frame++;
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (hooks.stats.frame >= waiters[i]!.frame) waiters.splice(i, 1)[0]!.resolve();
    }
  });
  hooks.ready = true;
}

boot().catch((e: unknown) => {
  hooks.error = e instanceof Error ? e.message : String(e);
  console.error(e);
});
