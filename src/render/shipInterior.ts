import {
  BufferGeometry,
  Color,
  DoubleSide,
  EdgesGeometry,
  Fog,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedBufferGeometry,
  InstancedMesh,
  LineSegments,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  Scene,
  TetrahedronGeometry,
  Vector2,
  Vector3,
  type BufferAttribute,
  type Camera,
} from 'three';
import { LineBasicNodeMaterial, MeshBasicNodeMaterial, MeshStandardNodeMaterial, type RenderPipeline, type WebGPURenderer } from 'three/webgpu';
import { Rng } from '../core/Seed';
import { CATALOGUE } from '../sim/catalogue';
import { smoothstep } from '../sim/planet';
import { Facets, VIVID, crumple, patchwork, ramp } from './facets';
import { GrowBeam } from './gardenView';
import { HOLOGRAM_COLOR, hologramMaterial } from './hologram';
import { buildNebula } from './nebula';
import { PlantRenderer, type PlantHandle } from './plants';
import { vividPipeline } from './post';
import { BED_HEIGHT, buildSeedBeds } from './seedBeds';
import { HALF_WIDTH, HEIGHT, LIGHT, PALETTE, buildCorridor, type CorridorLights, type CorridorPlan } from './shipCorridor';

/** the dented hull panel on the left wall, and the hole behind it, in metres */
const PANEL_Z = -1;
const PANEL_Y = 1.4;
/** roughly how far the patch's jagged edge reaches from its middle, in metres */
const PATCH_RADIUS = 0.72;
/** how much smaller than the patch the hole it covers is */
const HOLE_SHRINK = 0.82;
/** how far the hull's torn edge is peeled outwards, in metres */
const PEEL = 0.55;
/** how many corners the jagged edges have */
const JAGS = 19;
/** the seed beds, and what grows in each at what size; the first holds the seedling */
const BEDS: { x: number; z: number; plant: string; scale: number }[] = [
  { x: 1.5, z: -3, plant: 'Tuftling', scale: 0.85 },
  { x: 1.5, z: -5, plant: 'Coral fan', scale: 0.7 },
  { x: 1.5, z: -7, plant: 'Violet spire', scale: 0.5 },
  { x: -1.5, z: -9, plant: 'Glow reed', scale: 0.55 },
  { x: 1.5, z: -10, plant: 'Pip gourd', scale: 0.9 },
  { x: -1.5, z: -14, plant: 'Puff tree', scale: 0.45 },
  { x: 1.5, z: -15, plant: 'Glow reed', scale: 0.6 },
  { x: -1.5, z: 9.5, plant: 'Coral fan', scale: 0.6 },
  { x: 1.5, z: 11, plant: 'Violet spire', scale: 0.5 },
];
/** what grows along the shelves, and at what size */
const SHELF_PLANTS: [name: string, scale: number][] = [
  ['Tuftling', 0.5],
  ['Rime moss', 0.75],
  ['Pip gourd', 0.42],
  ['Cloud spire', 0.3],
  ['Ember fan', 0.4],
  ['Sand gourd', 0.5],
];
const CORRIDOR: CorridorPlan = {
  // long enough to fade into the haze at both ends
  front: 16,
  back: -20,
  bulkheads: [8, -12],
  lights: [13, 9, 5, 1, -3, -7, -11, -15, -19],
  // only those round where the intro happens
  shadowed: [1, -3, -7],
  lamps: [
    [-1.9, 2.3, 6, VIVID.magenta, 9],
    [1.9, 2.3, 4, VIVID.teal, 9],
    [1.6, 2.3, -5, VIVID.teal, 7],
    [-1.9, 2.3, -6, VIVID.magenta, 10],
    [1.9, 2.3, -12, VIVID.violet, 14],
    [-1.9, 2.3, -14, VIVID.teal, 12],
  ],
};
/** which of the ceiling lights is light 12, the flickering one */
const LIGHT_12 = CORRIDOR.lights.indexOf(-7);
/** how hard the breach pulls things out through the hole, in metres per second squared */
const SUCTION = 9;
const DEBRIS = 150;
/** seconds over which the debris is pulled loose */
const DEBRIS_SPREAD = 1.6;
/** the ambient light's intensity, and the haze that the corridor fades into at both ends, in metres from the camera */
const AMBIENT = 1.5;
const FOG_NEAR = 7;
const FOG_FAR = 46;
const RED = new Color('#ff2a1a');
const WHITE = new Color('#ffdcb8');
const HAZE = new Color('#33206a');
const RED_HAZE = new Color('#3a0a1c');

/** what's happening in the ship, set by the intro each frame */
export interface ShipState {
  /** how mended the dented panel is, from 0 to 1 */
  panel: number;
  /** how grown the seedling is, from 0 to 1 */
  plant: number;
  panelGhost: boolean;
  plantGhost: boolean;
  /** whether light 12 is on, as it flickers */
  light12: boolean;
  /** seconds since the alarm went off, or negative before */
  alarm: number;
  /** seconds since the hull tore open, or negative before */
  breach: number;
}

/**
 * The inside of the seed ship's genome lab module, where the intro opens: a
 * long corridor (`buildCorridor`) with seed beds down one side, a dented
 * hull patch and a window onto the planet at the far end. It's a scene of
 * its own, drawn from only a few camera angles, with its own post pass
 * because it isn't on the planet.
 */
export class ShipInterior {
  readonly scene = new Scene();
  readonly beam = new GrowBeam();
  readonly panelCenter = new Vector3(-HALF_WIDTH, PANEL_Y, PANEL_Z);
  /** the middle of the grown seedling */
  readonly plantCenter: Vector3;
  readonly light12 = new Vector3(0, HEIGHT, CORRIDOR.lights[LIGHT_12] as number);
  private readonly pipeline: RenderPipeline;
  private readonly lights: CorridorLights;
  private readonly ambient = new HemisphereLight(new Color('#a08cff'), new Color('#d0509a'), AMBIENT);
  private readonly haze = new Fog(HAZE.clone(), FOG_NEAR, FOG_FAR);
  private readonly panel: Mesh;
  private readonly panelMaterial: MeshStandardNodeMaterial;
  private readonly flat: Float32Array;
  private readonly dented: Float32Array;
  private readonly panelGhost = new Group();
  private readonly sparks: Mesh[] = [];
  private readonly plants: PlantRenderer;
  private readonly plantGhostGroup = new Group();
  private readonly seedling: PlantHandle;
  private readonly debris: InstancedMesh;
  private readonly loose: { from: Vector3; delay: number; size: number; spin: Vector3 }[] = [];
  /** the hull peeled back round the hole, glowing hot once the patch has blown out */
  private readonly tear: Mesh;
  private plantKey = '';
  /** how far the patch's edge reaches at each of its jagged corners, round from +X */
  private readonly jags: number[];

  constructor(renderer: WebGPURenderer, camera: Camera) {
    const s = this.scene;
    const rng = new Rng(0x5b1d);
    this.jags = Array.from({ length: JAGS }, (_, i) => PATCH_RADIUS * (i % 2 ? rng.range(0.78, 0.93) : rng.range(0.98, 1.15)));
    s.fog = this.haze;
    s.add(this.ambient);
    const hole = this.holeOutline();
    const corridor = buildCorridor(s, { ...CORRIDOR, hole: { outline: hole, z: PANEL_Z } });
    this.lights = corridor.lights;
    this.tear = tearMesh(hole, rng);
    s.add(this.tear);
    const planet = barrenPlanet(rng);
    planet.position.set(-20, -62, -260);
    s.add(buildSeedBeds(BEDS, rng), buildNebula(400), planet);

    this.panelMaterial = new MeshStandardNodeMaterial({ color: PALETTE.scorched.clone(), roughness: 0.6, flatShading: true });
    const geo = this.patchGeometry();
    this.flat = (geo.getAttribute('position').array as Float32Array).slice();
    this.dented = dent(this.flat);
    this.panel = new Mesh(geo, this.panelMaterial);
    this.panel.position.copy(this.panelCenter).setX(-HALF_WIDTH + 0.03);
    this.panel.castShadow = this.panel.receiveShadow = true;
    this.panel.rotation.y = Math.PI / 2;
    s.add(this.panel);

    const ghostGeometry = this.patchGeometry();
    const ghostPlane = new Mesh(ghostGeometry, hologramMaterial());
    // only the jagged rim, since the triangles inside all lie flat
    const outline = new LineSegments(new EdgesGeometry(ghostGeometry), new LineBasicNodeMaterial({ color: HOLOGRAM_COLOR.clone().multiplyScalar(2) }));
    this.panelGhost.add(ghostPlane, outline);
    this.panelGhost.position.copy(this.panelCenter).setX(-HALF_WIDTH + 0.06);
    this.panelGhost.rotation.y = Math.PI / 2;
    s.add(this.panelGhost);

    const spark = new TetrahedronGeometry(0.035);
    const sparkMat = new MeshBasicNodeMaterial({ color: new Color('#ffb060').multiplyScalar(2.5) });
    for (let i = 0; i < 16; i++) {
      const m = new Mesh(spark, sparkMat);
      this.sparks.push(m);
      s.add(m);
    }

    this.plants = new PlantRenderer(s);
    const ghosts = new PlantRenderer(this.plantGhostGroup, 'hologram');
    s.add(this.plantGhostGroup);
    const place = (at: Vector3, scale: number, yaw: number): Matrix4 =>
      new Matrix4().compose(at, new Quaternion().setFromAxisAngle(_y, yaw), new Vector3().setScalar(scale));
    const traits = (name: string): (typeof CATALOGUE)[number]['genome']['traits'] => CATALOGUE.find((c) => c.name === name)!.genome.traits;
    const beds = BEDS.map((bed, i) => ({ ...bed, matrix: place(new Vector3(bed.x, BED_HEIGHT, bed.z), bed.scale, i + 0.6) }));
    const seedbed = beds[0]!;
    this.seedling = this.plants.add(traits(seedbed.plant), seedbed.matrix);
    ghosts.update(ghosts.add(traits(seedbed.plant), seedbed.matrix), 1, 1, false);
    for (const bed of beds.slice(1)) this.plants.update(this.plants.add(traits(bed.plant), bed.matrix), 1, 1, false);
    for (const at of corridor.planters) {
      const [name, scale] = rng.pick(SHELF_PLANTS);
      this.plants.update(this.plants.add(traits(name), place(at, scale * rng.range(0.8, 1.2), rng.range(0, 6))), rng.range(0.7, 1), rng.chance(0.6) ? 1 : 0, false);
    }
    this.plantCenter = new Vector3(seedbed.x, BED_HEIGHT + 0.5, seedbed.z);

    // leaves, petals and scraps of hull, torn loose by the breach
    const scrap = new MeshStandardNodeMaterial({ roughness: 0.7, flatShading: true, side: DoubleSide });
    this.debris = new InstancedMesh(new TetrahedronGeometry(0.1).scale(1, 0.35, 0.8), scrap, DEBRIS);
    this.debris.frustumCulled = false;
    for (let i = 0; i < DEBRIS; i++) {
      this.loose.push({
        from: new Vector3(rng.range(-2.2, 2.2), rng.range(0, 3), rng.range(-12, 2)),
        delay: rng.range(0, DEBRIS_SPREAD),
        size: rng.chance(0.12) ? rng.range(1.5, 2.6) : rng.range(0.4, 1.1),
        spin: new Vector3(rng.gauss(), rng.gauss(), rng.gauss()).normalize(),
      });
      this.debris.setColorAt(i, rng.pick([VIVID.teal, VIVID.magenta, VIVID.coral, VIVID.amber, PALETTE.plate, PALETTE.frame]));
    }
    s.add(this.debris);

    s.add(this.beam.object);
    this.pipeline = vividPipeline(renderer, s, camera);
  }

  sync(state: ShipState, t: number): void {
    this.syncPanel(state, t);
    this.tear.visible = state.breach > 0;
    this.syncPlant(state);
    this.syncLights(state, t);
    this.debris.visible = state.breach > 0;
    if (!this.debris.visible) return;
    for (const [i, d] of this.loose.entries()) {
      const since = state.breach - d.delay;
      const at = this.suction(d.from, Math.max(0, since), _p);
      _q.setFromAxisAngle(d.spin, since * 9);
      this.debris.setMatrixAt(i, _m.compose(at, _q, _s.setScalar(since > 0 ? d.size : 0)));
    }
    this.debris.instanceMatrix.needsUpdate = true;
  }

  /**
   * Where something that was at `from` has been dragged to, `since` seconds
   * after the breach started pulling it towards the hole and out into space.
   */
  suction(from: Vector3, since: number, out: Vector3): Vector3 {
    const hole = _h.copy(this.panelCenter);
    const toHole = from.distanceTo(hole);
    const travelled = 0.5 * SUCTION * since * since;
    if (travelled < toHole) return out.lerpVectors(from, hole, travelled / toHole);
    return out.copy(hole).addScaledVector(_out, travelled - toHole);
  }

  render(): void {
    this.pipeline.render();
  }

  dispose(): void {
    this.pipeline.dispose();
    this.scene.traverse((o) => {
      // plants share their geometry with the garden's, so it must outlive them
      if (o instanceof Mesh && o.geometry instanceof InstancedBufferGeometry) return;
      if (o instanceof Mesh || o instanceof LineSegments) o.geometry.dispose();
    });
  }

  private syncPanel(state: ShipState, t: number): void {
    const pos = this.panel.geometry.getAttribute('position') as BufferAttribute;
    const k = smoothstep(0, 1, state.panel);
    const array = pos.array as Float32Array;
    for (let i = 0; i < array.length; i++) array[i] = (this.dented[i] as number) + ((this.flat[i] as number) - (this.dented[i] as number)) * k;
    pos.needsUpdate = true;
    this.panel.geometry.computeVertexNormals();
    this.panel.rotation.x = 0.14 * (1 - k);
    this.panelMaterial.color.copy(PALETTE.scorched).lerp(PALETTE.plate, k);
    this.panelGhost.visible = state.panelGhost;

    if (state.breach > 0) {
      // blown out into space, tumbling
      const out = 0.5 * SUCTION * state.breach * state.breach;
      this.panel.position.set(-HALF_WIDTH + 0.03 - out, PANEL_Y + out * 0.1, PANEL_Z);
      this.panel.rotation.set(state.breach * 3, Math.PI / 2 + state.breach * 2, 0);
    } else if (state.alarm > 0) {
      // the hull straining before it gives
      this.panel.position.x = -HALF_WIDTH + 0.03 + Math.max(0, Math.sin(t * 23)) * 0.03 * Math.min(1, state.alarm);
    }

    const sparking = state.panel < 0.95 || state.alarm > 0;
    for (const [i, s] of this.sparks.entries()) {
      s.visible = sparking && state.breach < 0 && Math.random() < 0.35;
      if (!s.visible) continue;
      // from the panel's torn top corner, falling
      const life = (t * 3 + i / this.sparks.length) % 1;
      s.position.set(-HALF_WIDTH + 0.1 + life * 0.3, PANEL_Y + 0.6 - life * life * 0.9, PANEL_Z + 0.55 + (i % 3) * 0.05);
    }
  }

  private syncPlant(state: ShipState): void {
    const p = state.plant;
    const growth = 0.2 + 0.8 * smoothstep(0, 1, p);
    const bloom = smoothstep(0.7, 1, p);
    const wilt = 0.8 * (1 - p);
    const key = `${growth.toFixed(3)}:${bloom.toFixed(2)}`;
    if (key !== this.plantKey) {
      this.plantKey = key;
      this.plants.update(this.seedling, growth, bloom, false, wilt);
    }
    this.plantGhostGroup.visible = state.plantGhost;
  }

  private syncLights(state: ShipState, t: number): void {
    const alarm = state.alarm > 0 ? Math.min(1, state.alarm * 3) : 0;
    const pulse = 0.5 + 0.5 * Math.sin(state.alarm * Math.PI * 2 * 1.1);
    // after the breach the power falters too
    const falter = state.breach > 0 && Math.sin(t * 31) > 0.6 ? 0.3 : 1;
    // the lights drop to emergency red, throbbing with the alarm
    const level = 1 - alarm * (0.75 - 0.45 * pulse);
    for (const [i, light] of this.lights.spots.entries()) {
      light.color.copy(WHITE).lerp(RED, alarm * 0.8);
      const on = i === LIGHT_12 && !state.light12 ? 0.15 : 1;
      light.intensity = LIGHT * on * falter * level;
    }
    for (const [i, fitting] of this.lights.fittings.entries()) {
      const on = i === LIGHT_12 && !state.light12 ? 0.05 : 1;
      fitting.emissive.copy(WHITE).lerp(RED, alarm);
      fitting.emissiveIntensity = 1.8 * on * falter * level;
    }
    for (const { light, color, intensity } of this.lights.lamps) {
      light.color.copy(color).lerp(RED, alarm * 0.55);
      light.intensity = intensity * falter * (1 - alarm * (0.55 - 0.35 * pulse));
    }
    this.ambient.intensity = AMBIENT * (1 - alarm * 0.55);
    this.haze.color.copy(HAZE).lerp(RED_HAZE, alarm);
  }

  /** how far the patch's jagged edge is from its middle in the direction `angle`, round from +X */
  private edgeAt(angle: number): number {
    const k = (((angle / (Math.PI * 2)) % 1) + 1) % 1 * JAGS;
    const i = Math.floor(k);
    const a = this.jags[i % JAGS] as number;
    const b = this.jags[(i + 1) % JAGS] as number;
    return a + (b - a) * (k - i);
  }

  /**
   * A flat, jagged-edged patch facing +Z, with plenty of vertices inside to
   * dent: a grid squeezed out to the jagged edge along each direction from
   * the middle.
   */
  private patchGeometry(): BufferGeometry {
    const geo = new PlaneGeometry(2, 2, 12, 12);
    const pos = geo.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const out = Math.max(Math.abs(x), Math.abs(y));
      const angle = Math.atan2(y, x);
      const r = out * this.edgeAt(angle);
      pos.setXY(i, Math.cos(angle) * r, Math.sin(angle) * r);
    }
    return geo;
  }

  /** the jagged hole the patch covers, in the left wall's own plane as (-z, y) */
  private holeOutline(): Vector2[] {
    return Array.from({ length: JAGS * 2 }, (_, i) => {
      const angle = (i / (JAGS * 2)) * Math.PI * 2;
      const r = this.edgeAt(angle) * HOLE_SHRINK;
      return new Vector2(-PANEL_Z + Math.cos(angle) * r, PANEL_Y + Math.sin(angle) * r);
    });
  }
}

/** the barren planet from out in space, its faces shaded by the sun once and for all, 75 m in radius */
export function barrenPlanet(rng: Rng): Mesh {
  const facets = new Facets(rng, 0.6);
  const ground = patchwork([new Color('#8a5a6a'), new Color('#d09a80'), new Color('#7a68a8')], 22, 9);
  const sun = new Vector3(0.6, 0.7, 0.4).normalize();
  const color = new Color();
  facets.add(crumple(new IcosahedronGeometry(75, 14), 1.1, rng), (p, normal) => {
    const lit = Math.max(0, normal.dot(sun));
    // a haze of atmosphere towards its edge
    const edge = Math.pow(1 - Math.abs(p.z) / 75, 3);
    return color.copy(ground(p)).multiplyScalar(0.18 + lit).lerp(_haze.set('#b08aff'), edge * 0.6);
  });
  return new Mesh(facets.build(), new MeshBasicNodeMaterial({ vertexColors: true, fog: false }));
}

/** the hull round the hole, burst outwards into jagged petals, white hot at the hole's edge */
function tearMesh(hole: Vector2[], rng: Rng): Mesh {
  const facets = new Facets(rng, 1.5);
  const heat = [new Color('#ffc46a').multiplyScalar(1.3), new Color('#ff7a3a'), VIVID.magenta, VIVID.violet];
  const at = (p: Vector2, scale: number, x: number): Vector3 =>
    new Vector3(-HALF_WIDTH + x, PANEL_Y + (p.y - PANEL_Y) * scale, -(-PANEL_Z + (p.x + PANEL_Z) * scale));
  const color = new Color();
  for (let i = 0; i < hole.length; i++) {
    const a = hole[i] as Vector2;
    const b = hole[(i + 1) % hole.length] as Vector2;
    const paint = (k: number): Color => ramp(heat, k + rng.range(-0.1, 0.1), color).clone();
    // a rim of scorched splinters on the inside wall
    const reach = rng.range(1.04, 1.26);
    facets.triangle(at(a, 1, 0.012), at(b, 1, 0.012), at(a.clone().lerp(b, 0.5), reach, 0.05), paint(0.35 * reach));
    // and petals peeled out through the skin
    const out = -PEEL * rng.range(0.5, 1);
    facets.triangle(at(a, 1, 0), at(b, 1, 0), at(a.clone().lerp(b, 0.5), rng.range(0.85, 1), out), paint(0.15));
  }
  const mesh = new Mesh(facets.build(), new MeshBasicNodeMaterial({ vertexColors: true, side: DoubleSide }));
  mesh.visible = false;
  return mesh;
}

/** pushes a dent into the middle of a flat panel and crumples its corner */
function dent(flat: Float32Array): Float32Array {
  const out = flat.slice();
  for (let i = 0; i < out.length; i += 3) {
    const x = out[i] as number;
    const y = out[i + 1] as number;
    const bowl = Math.exp(-((x - 0.15) ** 2 + (y + 0.1) ** 2) / 0.12);
    const corner = Math.max(0, x + y - 0.7);
    out[i + 2] = -0.2 * bowl + 0.25 * corner + 0.02 * Math.sin(x * 23 + y * 17);
  }
  return out;
}

const _y = new Vector3(0, 1, 0);
const _h = new Vector3();
const _p = new Vector3();
const _s = new Vector3();
const _q = new Quaternion();
const _m = new Matrix4();
const _haze = new Color();
/** the way out through the hole */
const _out = new Vector3(-1, 0.05, 0.1).normalize();
