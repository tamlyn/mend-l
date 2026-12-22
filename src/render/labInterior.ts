import {
  Color,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  OctahedronGeometry,
  PerspectiveCamera,
  PointLight,
  Quaternion,
  Scene,
  Vector3,
  type Object3D,
} from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial, type RenderPipeline, type WebGPURenderer } from 'three/webgpu';
import { Rng } from '../core/Seed';
import { CATALOGUE } from '../sim/catalogue';
import type { Genome } from '../sim/genome';
import { BEDS, type Lab } from '../sim/lab';
import { smoothstep } from '../sim/planet';
import { ChamberView, fit } from './chamberView';
import { Facets, VIVID, patchwork, ramp, sheet, tube } from './facets';
import { PlantRenderer, plantColors, type PlantHandle } from './plants';
import { vividPipeline } from './post';
import { BED_HEIGHT, buildSeedBeds } from './seedBeds';
import { PALETTE, buildCorridor, type CorridorPlan } from './shipCorridor';

/** which part of the lab the camera is on: the bench where parents are paired, or the beds */
export type LabSpot = 'bench' | 'beds';

const ROOM: CorridorPlan = {
  front: 6,
  back: -8,
  bulkheads: [-2],
  lights: [3, -1, -5],
  shadowed: [-1, -5],
  lamps: [
    [-1.9, 2.3, 0, VIVID.magenta, 9],
    [1.9, 2.3, 0, VIVID.teal, 9],
    [-1.9, 2.3, -5.5, VIVID.teal, 9],
    [1.9, 2.3, -5.5, VIVID.magenta, 9],
  ],
};
/** where the beds stand, side by side across the room, in metres */
const BED_Z = -4;
const BED_X = Array.from({ length: BEDS }, (_, i) => (i - (BEDS - 1) / 2) * 1.5);
/** the pedestals the two parents stand on, either side of the bench, in metres */
const PEDESTAL_X = 1.75;
const PEDESTAL_HEIGHT = 0.8;
/** the biggest a parent gets, as the radius of a ball round it, in metres */
const PARENT_FIT = 0.62;
/** how fast the parents turn, in radians per second, and how long they take to spring up, in seconds */
const TURNTABLE = 0.35;
const SPRING = 0.7;

/** the DNA strung between the parents: how many beads to a strand, how thick it is and how high, in metres */
const BEADS = 25;
const HELIX = 0.17;
const HELIX_Y = 2.32;
/** turns along its length, and how fast it turns, in radians per second */
const TWIST = Math.PI * 5;
const HELIX_SPIN = 0.7;

const VIEWS: Record<LabSpot, { from: Vector3; to: Vector3 }> = {
  bench: { from: new Vector3(0, 1.75, 4.6), to: new Vector3(0, 1.25, 0) },
  beds: { from: new Vector3(0, 2.05, -0.1), to: new Vector3(0, 1.3, -4) },
};
/** where Mend-L stands for each, and which way it faces, in radians from +Z */
const STAND: Record<LabSpot, { at: Vector3; facing: number }> = {
  bench: { at: new Vector3(0, 0, -1), facing: 0 },
  beds: { at: new Vector3(0.75, 0, -5.5), facing: -0.12 },
};
/** seconds the camera takes to move between them */
const MOVE = 1.1;

interface Parent {
  readonly turntable: Group;
  renderer: PlantRenderer | null;
  handle: PlantHandle | null;
  genome: Genome | null;
  /** seconds since it was put there */
  age: number;
}

/**
 * The inside of the genome lab, where the player crosses plants: a stretch
 * of the ship's own corridor, with pedestals for the two parents, their DNA
 * strung between them, and the seed beds beyond. It's a scene of its own,
 * with its own camera.
 */
export class LabInterior {
  readonly camera = new PerspectiveCamera(45, 1, 0.1, 900);
  private readonly scene = new Scene();
  private readonly pipeline: RenderPipeline;
  private readonly chamber: ChamberView;
  private readonly bedTops = BED_X.map((x) => new Vector3(x, BED_HEIGHT, BED_Z));
  private readonly parents: [seed: Parent, pollen: Parent];
  private readonly strands: [InstancedMesh, InstancedMesh];
  private readonly rungs: InstancedMesh;
  private spot: LabSpot = 'bench';
  /** how far the camera has moved from the bench to the beds, from 0 to 1 */
  private along = 0;
  private t = 0;

  constructor(renderer: WebGPURenderer) {
    const s = this.scene;
    const rng = new Rng(0x1ab0);
    s.fog = new Fog(new Color('#33206a'), 9, 60);
    s.add(new HemisphereLight(new Color('#a08cff'), new Color('#d0509a'), 1.7));
    const { planters } = buildCorridor(s, ROOM);
    s.add(buildSeedBeds(BED_X.map((x) => ({ x, z: BED_Z })), rng), pedestals(rng), outside(rng));
    // daylight through the window, on the backs of the plants on the beds
    const day = new DirectionalLight(new Color('#ffb8a0'), 1.1);
    day.position.set(3, 5, -14);
    // and a little on the front of the parents, which the ceiling lights only catch from above
    const front = new PointLight(new Color('#fff0e0'), 9, 9, 1.5);
    front.position.set(0, 2.2, 3.4);
    s.add(day, front);

    const shelves = new PlantRenderer(s);
    for (const at of planters) {
      const { traits } = rng.pick(CATALOGUE).genome;
      const size = fit(traits, 0.3) * rng.range(0.8, 1.1);
      const place = new Matrix4().compose(at, new Quaternion().setFromAxisAngle(_y, rng.range(0, 6)), new Vector3().setScalar(size));
      shelves.update(shelves.add(traits, place), rng.range(0.75, 1), rng.chance(0.6) ? 1 : 0, false);
    }

    const parent = (x: number): Parent => {
      const turntable = new Group();
      turntable.position.set(x, PEDESTAL_HEIGHT, 0);
      s.add(turntable);
      return { turntable, renderer: null, handle: null, genome: null, age: 0 };
    };
    this.parents = [parent(-PEDESTAL_X), parent(PEDESTAL_X)];
    const strand = (): InstancedMesh => new InstancedMesh(new OctahedronGeometry(0.05), new MeshBasicNodeMaterial(), BEADS);
    this.strands = [strand(), strand()];
    this.rungs = new InstancedMesh(new OctahedronGeometry(1), new MeshBasicNodeMaterial({ color: VIVID.violet.clone().multiplyScalar(1.2) }), BEADS);
    for (const m of [...this.strands, this.rungs]) {
      m.frustumCulled = false;
      m.visible = false;
      s.add(m);
    }
    this.chamber = new ChamberView(this.bedTops);
    s.add(this.chamber.object);
    this.pipeline = vividPipeline(renderer, s, this.camera);
  }

  /** moves the camera to the bench or the beds */
  goTo(spot: LabSpot): void {
    this.spot = spot;
  }

  /** back at the bench straight away, for coming in */
  reset(): void {
    this.spot = 'bench';
    this.along = 0;
  }

  /** stands the two parents on their pedestals; null leaves one bare */
  setParents(seed: Genome | null, pollen: Genome | null): void {
    for (const [i, genome] of [seed, pollen].entries()) {
      const p = this.parents[i] as Parent;
      if (p.genome === genome) continue;
      p.genome = genome;
      p.turntable.clear();
      p.renderer = p.handle = null;
      const strand = this.strands[i] as InstancedMesh;
      strand.visible = genome !== null;
      if (!genome) continue;
      p.age = 0;
      p.renderer = new PlantRenderer(p.turntable);
      p.handle = p.renderer.add(genome.traits, new Matrix4().makeScale(...one(fit(genome.traits, PARENT_FIT))));
      const { petal, foliage } = plantColors(genome.traits);
      for (let k = 0; k < BEADS; k++) strand.setColorAt(k, k % 3 ? petal : foliage);
      strand.instanceColor!.needsUpdate = true;
    }
    this.rungs.visible = seed !== null && pollen !== null;
  }

  /** @param robot Mend-L, which this places in the room while it's in here */
  sync(lab: Lab, robot: Object3D, dt: number): void {
    this.t += dt;
    const target = this.spot === 'beds' ? 1 : 0;
    this.along += Math.sign(target - this.along) * Math.min(Math.abs(target - this.along), dt / MOVE);
    const k = smoothstep(0, 1, this.along);

    if (robot.parent !== this.scene) this.scene.add(robot);
    robot.position.lerpVectors(STAND.bench.at, STAND.beds.at, k);
    robot.quaternion.setFromAxisAngle(_y, STAND.bench.facing + (STAND.beds.facing - STAND.bench.facing) * k);

    const { camera } = this;
    const aspect = innerWidth / innerHeight;
    if (camera.aspect !== aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    camera.position.lerpVectors(VIEWS.bench.from, VIEWS.beds.from, k);
    // rising over the bench on the way
    camera.position.y += Math.sin(k * Math.PI) * 0.7;
    // steady at the beds, where there are buttons to click that follow the view
    camera.position.x = Math.sin(this.t * 0.3) * 0.05 * (1 - k);
    camera.lookAt(_p.lerpVectors(VIEWS.bench.to, VIEWS.beds.to, k));
    camera.updateMatrixWorld();

    for (const p of this.parents) {
      p.age += dt;
      p.turntable.rotation.y = this.t * TURNTABLE;
      if (!p.renderer || !p.handle) continue;
      const grown = Math.min(1, p.age / SPRING);
      p.renderer.update(p.handle, 0.15 + 0.85 * grown, smoothstep(0.6, 1, grown), false);
    }
    this.syncHelix();
    this.chamber.sync(lab, dt);
  }

  /** where a bed is on screen, in pixels, just below its rim */
  bedOnScreen(bed: number): { x: number; y: number } {
    const p = _p.copy(this.bedTops[bed] as Vector3).setY(BED_HEIGHT * 0.45).project(this.camera);
    return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  }

  render(): void {
    this.pipeline.render();
  }

  /** two strands winding round each other, one from each parent, with rungs once there are both */
  private syncHelix(): void {
    for (let i = 0; i < BEADS; i++) {
      const u = i / (BEADS - 1);
      const x = (u - 0.5) * PEDESTAL_X * 1.9;
      const angle = u * TWIST + this.t * HELIX_SPIN;
      for (const [j, strand] of this.strands.entries()) {
        // each unwinds from its own parent's side, the other end finer
        const near = j === 0 ? 1 - u : u;
        const a = angle + j * Math.PI;
        const paired = this.rungs.visible ? 1 : near;
        _p.set(x, HELIX_Y + Math.sin(a) * HELIX, Math.cos(a) * HELIX);
        strand.setMatrixAt(i, _m.compose(_p, _q.setFromAxisAngle(_x, a), _s.setScalar(paired * 1.1)));
      }
      _p.set(x, HELIX_Y, 0);
      this.rungs.setMatrixAt(i, _m.compose(_p, _q.setFromAxisAngle(_x, angle), _s.set(0.012, 0.012, HELIX * 0.9)));
    }
    for (const m of [...this.strands, this.rungs]) m.instanceMatrix.needsUpdate = true;
  }
}

/** the stands for the two parents, and the bench between them */
function pedestals(rng: Rng): Group {
  const solid = new Facets(rng);
  const glow = new Facets(rng, 0);
  const half = Math.PI / 6;
  const skin = patchwork([PALETTE.plate, new Color('#b89ae0'), new Color('#8ad0d8')], 0.9, 8);
  for (const [x, light] of [[-PEDESTAL_X, VIVID.teal], [PEDESTAL_X, VIVID.magenta]] as const) {
    const upright = new Matrix4().makeRotationX(-Math.PI / 2).setPosition(x, 0, 0);
    solid.add(tube([[0, 0.42], [0.12, 0.36, half], [0.55, 0.22], [PEDESTAL_HEIGHT - 0.12, 0.42, half], [PEDESTAL_HEIGHT, 0.42, half]], 6), skin, upright);
    glow.add(tube([[PEDESTAL_HEIGHT - 0.09, 0.45, half], [PEDESTAL_HEIGHT - 0.05, 0.45, half]], 6), light.clone().multiplyScalar(1.6), upright);
  }
  const mesh = new Mesh(solid.build(), new MeshStandardNodeMaterial({ vertexColors: true, flatShading: true, roughness: 0.6 }));
  mesh.castShadow = mesh.receiveShadow = true;
  const out = new Group();
  out.add(mesh, new Mesh(glow.build(), new MeshBasicNodeMaterial({ vertexColors: true })));
  return out;
}

/** what the window looks out on: the planet's dusty hills under a painted sky, shaded once and for all */
function outside(rng: Rng): Mesh {
  const facets = new Facets(rng, 0.5);
  const color = new Color();
  const sky = [new Color('#ff9a86'), new Color('#d060a8'), new Color('#6a48c0'), new Color('#2c2a80')];
  facets.add(new IcosahedronGeometry(300, 6), (p) => ramp(sky, p.y / 190 + 0.08, color));
  const dust = patchwork([new Color('#c07a78'), new Color('#e8a888'), new Color('#8a6ab0'), new Color('#4fa8a0')], 16, 4);
  const sun = new Vector3(0.5, 0.7, 0.2).normalize();
  const hills = sheet(260, 200, 9, 7, rng).rotateX(-Math.PI / 2).translate(0, -4, -112);
  facets.add(hills, (p, normal) => color.copy(dust(p)).multiplyScalar(0.35 + 0.75 * Math.max(0, normal.dot(sun))));
  const mesh = new Mesh(facets.build(), new MeshBasicNodeMaterial({ vertexColors: true, fog: false, side: DoubleSide }));
  return mesh;
}

function one(s: number): [number, number, number] {
  return [s, s, s];
}

const _p = new Vector3();
const _s = new Vector3();
const _q = new Quaternion();
const _m = new Matrix4();
const _x = new Vector3(1, 0, 0);
const _y = new Vector3(0, 1, 0);
