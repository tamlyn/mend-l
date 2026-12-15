import {
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  EdgesGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  InstancedBufferGeometry,
  LineSegments,
  Matrix4,
  Mesh,
  Path,
  PlaneGeometry,
  PointLight,
  Points,
  Quaternion,
  Scene,
  Shape,
  SphereGeometry,
  Vector2,
  Vector3,
  type BufferAttribute,
  type Camera,
} from 'three';
import { LineBasicNodeMaterial, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PointsNodeMaterial, RenderPipeline, type WebGPURenderer } from 'three/webgpu';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { dot, float, mix, normalWorld, normalize, pass, pow, saturate, vec3 } from 'three/tsl';
import { Rng } from '../core/Seed';
import { CATALOGUE } from '../sim/catalogue';
import { smoothstep } from '../sim/planet';
import { GrowBeam } from './gardenView';
import { HOLOGRAM_COLOR, hologramMaterial } from './hologram';
import { PlantRenderer, type PlantHandle } from './plants';

// The corridor runs along -Z, in metres, with the floor at y = 0.
const WIDTH = 5;
const HEIGHT = 3.4;
const FRONT = 6;
const BACK = -12;
const WALL = 0.3;
/** the dented hull panel on the left wall, and the hole behind it */
const PANEL_Z = -1;
const PANEL_Y = 1.4;
/** roughly how far the patch's jagged edge reaches from its middle, in metres */
const PATCH_RADIUS = 0.72;
/** how much smaller than the patch the hole it covers is */
const HOLE_SHRINK = 0.82;
/** how many corners the jagged edges have */
const JAGS = 19;
/** the window in the end wall */
const WINDOW_WIDTH = 3.2;
const WINDOW_HEIGHT = 1.4;
const WINDOW_Y = 1.9;
/** the seed beds down the right wall, and which one holds the seedling */
const BED_X = 1.75;
const BED_Z = [-3.5, -5.5, -7.5];
const BED_RADIUS = 0.55;
const BED_HEIGHT = 0.85;
const SEEDLING_BED = 0;
/** where along the ceiling the light strips are; the last is the flickering light 12 */
const STRIPS = [3.5, 0, -3.5, -9];
/** how hard the breach pulls things out through the hole, in metres per second squared */
const SUCTION = 9;
const DEBRIS = 26;
/** each ceiling light's brightness, in candela, and the ambient light's intensity */
const LIGHT = 6;
const AMBIENT = 0.45;
const RED = new Color('#ff2a1a');
const WHITE = new Color('#fff2e0');
const HULL = new Color('#aaa29c');
const SCORCHED = new Color('#7a6a64');
const TRIM = new Color('#e0a23c');
const DARK = new Color('#4a4252');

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
 * corridor with seed beds down one side, a dented hull panel and a window
 * onto the planet. It's a scene of its own, drawn from only a few camera
 * angles, with its own post pass because it isn't on the planet.
 */
export class ShipInterior {
  readonly scene = new Scene();
  readonly beam = new GrowBeam();
  readonly panelCenter = new Vector3(-WIDTH / 2, PANEL_Y, PANEL_Z);
  /** the middle of the grown seedling */
  readonly plantCenter: Vector3;
  readonly light12 = new Vector3(0, HEIGHT, STRIPS[3] as number);
  private readonly pipeline: RenderPipeline;
  private readonly lights: PointLight[] = [];
  private readonly strips: MeshStandardNodeMaterial[] = [];
  private readonly ambient = new AmbientLight(new Color('#9aa0c8'), AMBIENT);
  private readonly panel: Mesh;
  private readonly panelMaterial: MeshStandardNodeMaterial;
  private readonly flat: Float32Array;
  private readonly dented: Float32Array;
  private readonly panelGhost = new Group();
  private readonly sparks: Mesh[] = [];
  private readonly plants: PlantRenderer;
  private readonly plantGhostGroup = new Group();
  private readonly seedling: PlantHandle;
  private readonly debris: { mesh: Mesh; from: Vector3; delay: number }[] = [];
  private plantKey = '';
  /** how far the patch's edge reaches at each of its jagged corners, round from +X */
  private readonly jags: number[];

  constructor(renderer: WebGPURenderer, camera: Camera) {
    const s = this.scene;
    const rng = new Rng(0x5b1d);
    this.jags = Array.from({ length: JAGS }, (_, i) => PATCH_RADIUS * (i % 2 ? rng.range(0.78, 0.93) : rng.range(0.98, 1.15)));
    this.buildShell();
    this.buildOutside();

    this.panelMaterial = mat(SCORCHED, 0.6);
    const geo = this.patchGeometry();
    this.flat = (geo.getAttribute('position').array as Float32Array).slice();
    this.dented = dent(this.flat);
    this.panel = new Mesh(geo, this.panelMaterial);
    this.panel.position.copy(this.panelCenter).setX(-WIDTH / 2 + 0.03);
    this.panel.rotation.y = Math.PI / 2;
    s.add(this.panel);

    const ghostGeometry = this.patchGeometry();
    const ghostPlane = new Mesh(ghostGeometry, hologramMaterial());
    // only the jagged rim, since the triangles inside all lie flat
    const outline = new LineSegments(new EdgesGeometry(ghostGeometry), new LineBasicNodeMaterial({ color: HOLOGRAM_COLOR.clone().multiplyScalar(2) }));
    this.panelGhost.add(ghostPlane, outline);
    this.panelGhost.position.copy(this.panelCenter).setX(-WIDTH / 2 + 0.06);
    this.panelGhost.rotation.y = Math.PI / 2;
    s.add(this.panelGhost);

    const spark = new BoxGeometry(0.03, 0.03, 0.03);
    const sparkMat = new MeshBasicNodeMaterial({ color: new Color('#ffc070').multiplyScalar(4) });
    for (let i = 0; i < 8; i++) {
      const m = new Mesh(spark, sparkMat);
      this.sparks.push(m);
      s.add(m);
    }

    this.plants = new PlantRenderer(s);
    const ghosts = new PlantRenderer(this.plantGhostGroup, 'hologram');
    s.add(this.plantGhostGroup);
    const bedTop = (i: number): Vector3 => new Vector3(BED_X, BED_HEIGHT, BED_Z[i] as number);
    const place = (i: number, scale: number, yaw: number): Matrix4 =>
      new Matrix4().compose(bedTop(i), new Quaternion().setFromAxisAngle(_y, yaw), new Vector3().setScalar(scale));
    const starter = CATALOGUE[0]!.genome.traits;
    this.seedling = this.plants.add(starter, place(SEEDLING_BED, 0.85, 0.6));
    ghosts.update(ghosts.add(starter, place(SEEDLING_BED, 0.85, 0.6)), 1, 1, false);
    for (const [bed, name, scale] of [
      [1, 'Coral fan', 0.7],
      [2, 'Violet spire', 0.5],
    ] as const) {
      const species = CATALOGUE.find((c) => c.name === name)!;
      this.plants.update(this.plants.add(species.genome.traits, place(bed, scale, bed)), 1, 1, false);
    }
    this.plantCenter = bedTop(SEEDLING_BED).add(new Vector3(0, 0.5, 0));

    const chunk = new BoxGeometry(0.12, 0.08, 0.1);
    for (let i = 0; i < DEBRIS; i++) {
      const mesh = new Mesh(chunk, mat(rng.pick([HULL, TRIM, DARK, SCORCHED]), 0.7));
      mesh.scale.setScalar(rng.range(0.5, 2));
      const from = new Vector3(rng.range(-2, 2), rng.range(0, 2.5), rng.range(-8, 3));
      this.debris.push({ mesh, from, delay: rng.range(0, 1.2) });
      mesh.visible = false;
      s.add(mesh);
    }

    s.add(this.beam.object);
    const scenePass = pass(s, camera);
    const color = scenePass.getTextureNode('output');
    this.pipeline = new RenderPipeline(renderer, color.add(bloom(color, 0.7, 0.4, 0.8)));
  }

  sync(state: ShipState, t: number): void {
    this.syncPanel(state, t);
    this.syncPlant(state);
    this.syncLights(state, t);
    for (const d of this.debris) {
      const since = state.breach - d.delay;
      d.mesh.visible = since > 0;
      if (since > 0) {
        this.suction(d.from, since, d.mesh.position);
        d.mesh.rotation.set(since * 7, since * 5, 0);
      }
    }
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
      if (o instanceof Mesh || o instanceof LineSegments || o instanceof Points) o.geometry.dispose();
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
    this.panelMaterial.color.copy(SCORCHED).lerp(HULL, k);
    this.panelGhost.visible = state.panelGhost;

    if (state.breach > 0) {
      // blown out into space, tumbling
      const out = 0.5 * SUCTION * state.breach * state.breach;
      this.panel.position.set(-WIDTH / 2 + 0.03 - out, PANEL_Y + out * 0.1, PANEL_Z);
      this.panel.rotation.set(state.breach * 3, Math.PI / 2 + state.breach * 2, 0);
    } else if (state.alarm > 0) {
      // the hull straining before it gives
      this.panel.position.x = -WIDTH / 2 + 0.03 + Math.max(0, Math.sin(t * 23)) * 0.03 * Math.min(1, state.alarm);
    }

    const sparking = state.panel < 0.95 || state.alarm > 0;
    for (const [i, s] of this.sparks.entries()) {
      s.visible = sparking && state.breach < 0 && Math.random() < 0.35;
      if (!s.visible) continue;
      // from the panel's torn top corner, falling
      const life = (t * 3 + i / this.sparks.length) % 1;
      s.position.set(-WIDTH / 2 + 0.1 + life * 0.3, PANEL_Y + 0.6 - life * life * 0.9, PANEL_Z + 0.55 + (i % 3) * 0.05);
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
    for (const [i, light] of this.lights.entries()) {
      light.color.copy(WHITE).lerp(RED, alarm * 0.8);
      const on = i === this.lights.length - 1 && !state.light12 ? 0.15 : 1;
      light.intensity = LIGHT * on * falter * level;
    }
    for (const [i, strip] of this.strips.entries()) {
      const on = i === this.strips.length - 1 && !state.light12 ? 0.05 : 1;
      strip.emissive.copy(WHITE).lerp(RED, alarm);
      strip.emissiveIntensity = 2.5 * on * falter * level;
    }
    this.ambient.intensity = AMBIENT * (1 - alarm * 0.6);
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

  private buildShell(): void {
    const s = this.scene;
    const hull = mat(HULL, 0.6);
    const trim = mat(TRIM, 0.55);
    const dark = mat(DARK, 0.85);
    const add = (w: number, h: number, d: number, x: number, y: number, z: number, m: MeshStandardNodeMaterial): Mesh => {
      const mesh = new Mesh(new BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      s.add(mesh);
      return mesh;
    };
    const length = FRONT - BACK;
    const mid = (FRONT + BACK) / 2;
    add(WIDTH + WALL * 2, WALL, length, 0, -WALL / 2, mid, dark);
    add(0.5, 0.01, length, 0, 0.005, mid, trim);
    add(WIDTH + WALL * 2, WALL, length, 0, HEIGHT + WALL / 2, mid, hull);
    add(WALL, HEIGHT, length, WIDTH / 2 + WALL / 2, HEIGHT / 2, mid, hull);
    add(WIDTH, HEIGHT, WALL, 0, HEIGHT / 2, FRONT + WALL / 2, hull);

    // the left wall, round the jagged hole behind the patch, extruded from its outline seen from the corridor
    const wall = new Shape([
      new Vector2(-FRONT, 0),
      new Vector2(-BACK, 0),
      new Vector2(-BACK, HEIGHT),
      new Vector2(-FRONT, HEIGHT),
    ]);
    const hole = Array.from({ length: JAGS * 2 }, (_, i) => {
      const angle = (i / (JAGS * 2)) * Math.PI * 2;
      const r = this.edgeAt(angle) * HOLE_SHRINK;
      return new Vector2(-PANEL_Z + Math.cos(angle) * r, PANEL_Y + Math.sin(angle) * r);
    });
    wall.holes.push(new Path(hole));
    // the shape's x runs back down the corridor, and its extrusion goes out through the hull
    const wallGeometry = new ExtrudeGeometry(wall, { depth: WALL, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-WIDTH / 2 - WALL, 0, 0);
    s.add(new Mesh(wallGeometry, hull));

    // the end wall, round the window
    const bz = BACK - WALL / 2;
    const w0 = WINDOW_Y - WINDOW_HEIGHT / 2;
    const w1 = WINDOW_Y + WINDOW_HEIGHT / 2;
    const side = (WIDTH - WINDOW_WIDTH) / 2;
    add(side, HEIGHT, WALL, -WIDTH / 2 + side / 2, HEIGHT / 2, bz, hull);
    add(side, HEIGHT, WALL, WIDTH / 2 - side / 2, HEIGHT / 2, bz, hull);
    add(WINDOW_WIDTH, w0, WALL, 0, w0 / 2, bz, hull);
    add(WINDOW_WIDTH, HEIGHT - w1, WALL, 0, (HEIGHT + w1) / 2, bz, hull);
    add(WINDOW_WIDTH + 0.2, 0.12, 0.2, 0, w0, BACK, trim);

    // ribs every couple of metres, missing where the panel is
    for (let z = FRONT - 1.5; z > BACK; z -= 2.5) {
      const nearPanel = Math.abs(z - PANEL_Z) < 1.1;
      add(0.12, HEIGHT, 0.25, WIDTH / 2 - 0.06, HEIGHT / 2, z, trim);
      if (!nearPanel) add(0.12, HEIGHT, 0.25, -WIDTH / 2 + 0.06, HEIGHT / 2, z, trim);
      add(WIDTH, 0.12, 0.25, 0, HEIGHT - 0.06, z, trim);
    }
    // more panels like the dented one, so it's one of a row
    const panel = mat(HULL.clone().offsetHSL(0, 0, -0.06), 0.55);
    for (const z of [3, -5, -8.5]) add(0.04, 1.4, 1.4, -WIDTH / 2 + 0.02, PANEL_Y, z, panel);
    // pipes along the top corners
    for (const x of [-1, 1]) {
      const pipe = new Mesh(new CylinderGeometry(0.09, 0.09, length, 8), dark);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(x * (WIDTH / 2 - 0.25), HEIGHT - 0.3, mid);
      s.add(pipe);
    }

    for (const z of STRIPS) {
      const strip = mat(WHITE, 0.4);
      strip.emissive = WHITE.clone();
      strip.emissiveIntensity = 2.5;
      add(0.5, 0.05, 1.8, 0, HEIGHT - 0.03, z, strip);
      this.strips.push(strip);
      const light = new PointLight(WHITE, LIGHT, 14, 1.6);
      light.position.set(0, HEIGHT - 0.4, z);
      s.add(light);
      this.lights.push(light);
    }
    s.add(this.ambient);

    const soil = mat(new Color('#5a3e36'), 0.95);
    const rim = mat(new Color('#8ffff0'), 0.3);
    rim.emissive = new Color('#8ffff0');
    rim.emissiveIntensity = 1.2;
    for (const z of BED_Z) {
      const pot = new Mesh(new CylinderGeometry(BED_RADIUS, BED_RADIUS * 1.1, BED_HEIGHT, 8), hull);
      pot.position.set(BED_X, BED_HEIGHT / 2, z);
      const top = new Mesh(new CylinderGeometry(BED_RADIUS * 0.86, BED_RADIUS * 0.86, 0.02, 8), soil);
      top.position.set(BED_X, BED_HEIGHT + 0.005, z);
      const ring = new Mesh(new CylinderGeometry(BED_RADIUS * 1.01, BED_RADIUS * 1.01, 0.05, 8), rim);
      ring.position.set(BED_X, BED_HEIGHT - 0.06, z);
      s.add(pot, top, ring);
    }
  }

  /** stars all round, and the planet below the window */
  private buildOutside(): void {
    const rng = new Rng(0x57a2);
    const stars: number[] = [];
    for (let i = 0; i < 1500; i++) {
      const v = new Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize().multiplyScalar(400);
      stars.push(v.x, v.y, v.z);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(stars, 3));
    this.scene.add(new Points(geo, new PointsNodeMaterial({ color: new Color('#ffffff').multiplyScalar(1.5) })));

    const planet = new MeshBasicNodeMaterial();
    const sun = normalize(vec3(1, 0.7, 0.4));
    const lit = saturate(dot(normalWorld, sun).mul(0.9).add(0.05));
    const night = vec3(0.03, 0.02, 0.06);
    const day = vec3(0.46, 0.36, 0.36);
    // a thin haze of atmosphere round its edge
    const edge = pow(float(1).sub(saturate(dot(normalWorld, vec3(0, 0, 1)))), 3);
    planet.colorNode = mix(night, day, lit.mul(lit.oneMinus().mul(0.5).add(0.5))).add(vec3(0.5, 0.4, 0.7).mul(edge).mul(lit.add(0.15)));
    const ball = new Mesh(new SphereGeometry(75, 48, 32), planet);
    ball.position.set(-20, -62, -260);
    this.scene.add(ball);
  }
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

function mat(color: Color, roughness: number): MeshStandardNodeMaterial {
  return new MeshStandardNodeMaterial({ color: color.clone(), roughness, flatShading: true });
}

const _y = new Vector3(0, 1, 0);
const _h = new Vector3();
/** the way out through the hole */
const _out = new Vector3(-1, 0.05, 0.1).normalize();
