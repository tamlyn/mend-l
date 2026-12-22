import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Matrix4,
  Mesh,
  OctahedronGeometry,
  Path,
  PointLight,
  Shape,
  SpotLight,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Scene,
} from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import { Rng } from '../core/Seed';
import { Facets, VIVID, crumple, patchwork, sheet, type Paint } from './facets';

// The corridor runs along -Z with the floor at y = 0, in metres. Its cross-section is an octagon: a floor,
// chamfers up to upright walls, and chamfers in to the ceiling.
/** half the floor's width */
const FLOOR = 2;
/** half the width between the upright walls */
export const HALF_WIDTH = 2.5;
/** how high the upright walls start and stop */
const WALL_FOOT = 0.5;
const WALL_TOP = 2.7;
/** half the ceiling's width */
const CEILING = 1.7;
export const HEIGHT = 3.4;
/** how thick the hull is */
const SKIN = 0.3;
/** how far apart the ribs are */
const RIB = 2;
/** each ceiling light's brightness, in candela, how far it reaches and how wide its cone is, in radians */
export const LIGHT = 13;
const REACH = 11;
const CONE = 1.2;
/** the height of the planter shelves, and how far they stand out from the wall */
const SHELF_Y = 1.62;
const SHELF_DEPTH = 0.42;
/** how big the triangles on the walls are, and how far they stand proud, in metres */
const FACET = 0.55;
const RELIEF = 0.07;
/** the window's outer corners, as a share of the corridor's own cross-section */
const WINDOW = 0.8;
const WINDOW_HUB = 0.3;

const PROFILE = [
  new Vector2(-FLOOR, 0),
  new Vector2(FLOOR, 0),
  new Vector2(HALF_WIDTH, WALL_FOOT),
  new Vector2(HALF_WIDTH, WALL_TOP),
  new Vector2(CEILING, HEIGHT),
  new Vector2(-CEILING, HEIGHT),
  new Vector2(-HALF_WIDTH, WALL_TOP),
  new Vector2(-HALF_WIDTH, WALL_FOOT),
];
const MIDDLE = new Vector2(0, HEIGHT / 2);
/** the profile's edges, by name, each running anticlockwise seen from the front so its inside is to its left */
const EDGE = {
  floor: [0, 1],
  lowerRight: [1, 2],
  right: [2, 3],
  upperRight: [3, 4],
  ceiling: [4, 5],
  upperLeft: [5, 6],
  left: [6, 7],
  lowerLeft: [7, 0],
} as const;
type EdgeName = keyof typeof EDGE;
const EDGES = Object.keys(EDGE) as EdgeName[];

export const PALETTE = {
  plate: new Color('#e6d6e2'),
  scorched: new Color('#5a4048'),
  frame: new Color('#3a2a74'),
  deep: new Color('#1c1240'),
  amber: VIVID.amber,
  glow: new Color('#5ff0e0'),
};
const WARM = new Color('#ffdcb8');
const WALLS = patchwork([new Color('#2f8f98'), new Color('#4a58b8'), new Color('#7c4ec0'), new Color('#c04a8c'), new Color('#ee7a62')], 2.6, 41);
const CHAMFERS = patchwork([new Color('#24688a'), new Color('#4a3f9c'), new Color('#7a3a94')], 2.2, 7);
const FLOORS = patchwork([new Color('#2c6f80'), new Color('#4c3c90'), new Color('#8a3a72')], 1.8, 19);
const LEAVES = patchwork([VIVID.teal, new Color('#3cc488'), VIVID.magenta, VIVID.coral], 1.1, 3);

/** a stretch of corridor: how long it is and what's along it, as positions along Z in metres */
export interface CorridorPlan {
  /** where it ends: a door in front, and a window at the back */
  front: number;
  back: number;
  /** where heavier frames take the place of ribs */
  bulkheads: readonly number[];
  /** where along the ceiling the lights are */
  lights: readonly number[];
  /** which lights cast shadows; each is a pass, so only those that matter */
  shadowed: readonly number[];
  /** the grow lamps' coloured pools down the walls: where, what colour and how bright, in candela */
  lamps: readonly (readonly [x: number, y: number, z: number, color: Color, intensity: number])[];
  /** a hole in the left wall, outlined in its own plane as (-z, y), and roughly where it is; that bay is left bare */
  hole?: { outline: Vector2[]; z: number };
}

/** the lights the intro dims, flickers and turns red, with the glowing fittings they hang from */
export interface CorridorLights {
  spots: SpotLight[];
  fittings: MeshStandardNodeMaterial[];
  lamps: { light: PointLight; color: Color; intensity: number }[];
}

export interface Corridor {
  lights: CorridorLights;
  /** where plants stand along the shelves */
  planters: Vector3[];
}

/**
 * Builds a corridor of the seed ship's genome lab module into `scene`: an
 * octagonal hull of ribbed bays, faceted all over in the colours of a
 * living planet, with planter shelves, creepers and grow lamps. The intro
 * and the lab the player works in are both stretches of it. It never moves,
 * so it's merged into two meshes: what's lit, and what glows.
 */
export function buildCorridor(scene: Scene, plan: CorridorPlan): Corridor {
  const { front, back, hole } = plan;
  const rng = new Rng(0xc0aa);
  const kit = new Kit(rng);
  const planters: Vector3[] = [];

  // the hull's skin, lapped past each corner so no crack shows at the seams
  for (const name of EDGES) {
    if (name !== 'left') kit.slab(PALETTE.deep, name, 0, 1, -SKIN, 0, back, front, SKIN);
  }
  const wall = new Shape([new Vector2(-front, WALL_FOOT), new Vector2(-back, WALL_FOOT), new Vector2(-back, WALL_TOP), new Vector2(-front, WALL_TOP)]);
  if (hole) wall.holes.push(new Path(hole.outline));
  // the shape's x runs back down the corridor, and its extrusion goes out through the hull
  kit.solid.add(new ExtrudeGeometry(wall, { depth: SKIN, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-HALF_WIDTH - SKIN, 0, 0), new Color('#5a4a9c'));
  door(kit, front);
  irisWindow(kit, back);

  for (let z = front - RIB; z > back; z -= RIB) {
    if (plan.bulkheads.includes(z)) bulkhead(kit, z);
    else for (const name of EDGES) if (name !== 'floor') kit.slab(PALETTE.frame, name, 0, 1, 0, 0.13, z - 0.09, z + 0.09);
  }
  for (let z = front; z > back; z -= RIB) {
    const bare = hole !== undefined && z - RIB < hole.z && hole.z < z;
    bay(kit, rng, z - RIB, z, bare, planters);
  }
  // conduits along the lower left, a main along each top corner; the seed beds stand against the lower right
  for (const [s, r, color] of [[0.22, 0.05, VIVID.coral], [0.5, 0.07, VIVID.teal], [0.78, 0.05, VIVID.violet]] as const) kit.pipe(color, 'lowerLeft', s, r + 0.1, r, back, front);
  for (const name of ['upperLeft', 'upperRight'] as const) kit.pipe(PALETTE.frame, name, 0.12, 0.16, 0.1, back, front);

  const solid = new Mesh(kit.solid.build(), new MeshStandardNodeMaterial({ vertexColors: true, flatShading: true, roughness: 0.75 }));
  solid.castShadow = solid.receiveShadow = true;
  scene.add(solid, new Mesh(kit.glow.build(), new MeshBasicNodeMaterial({ vertexColors: true })));
  return { lights: addLights(scene, plan), planters };
}

function addLights(scene: Scene, plan: CorridorPlan): CorridorLights {
  const spots: SpotLight[] = [];
  const fittings: MeshStandardNodeMaterial[] = [];
  for (const z of plan.lights) {
    const fitting = new MeshStandardNodeMaterial({ color: WARM.clone(), emissive: WARM.clone(), flatShading: true });
    // a long cut crystal, sunk in the ceiling
    const crystal = new Mesh(new OctahedronGeometry(1).scale(0.34, 0.16, 0.95), fitting);
    crystal.position.set(0, HEIGHT - 0.04, z);
    scene.add(crystal);
    fittings.push(fitting);
    const spot = new SpotLight(WARM, LIGHT, REACH, CONE, 0.6, 1.2);
    spot.position.set(0, HEIGHT - 0.2, z);
    spot.target.position.set(0, 0, z);
    if (plan.shadowed.includes(z)) {
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.bias = -0.0015;
      spot.shadow.normalBias = 0.02;
    }
    scene.add(spot, spot.target);
    spots.push(spot);
  }
  const lamps = plan.lamps.map(([x, y, z, color, intensity]) => {
    const light = new PointLight(color, intensity, 7, 1.6);
    light.position.set(x, y, z);
    scene.add(light);
    return { light, color, intensity };
  });
  return { spots, fittings, lamps };
}

/** one bay between two ribs: faceted panels, a shelf of plants, creepers, and a grated walkway */
function bay(kit: Kit, rng: Rng, z0: number, z1: number, bareLeft: boolean, planters: Vector3[]): void {
  const a = z0 + 0.12;
  const b = z1 - 0.12;
  const mid = (z0 + z1) / 2;

  for (const side of [-1, 1] as const) {
    if (side === -1 && bareLeft) continue;
    const name = side === -1 ? 'left' : 'right';
    const s = (y: number): number => (side === 1 ? y - WALL_FOOT : WALL_TOP - y) / (WALL_TOP - WALL_FOOT);
    const panel = (y0: number, y1: number): void => kit.sheet(WALLS, name, Math.min(s(y0), s(y1)), Math.max(s(y0), s(y1)), 0.03, a, b);
    panel(WALL_FOOT + 0.05, 1.5);
    panel(1.56, WALL_TOP - 0.05);
    lowerFitting(kit, rng, side, mid);
    if (rng.chance(0.62)) shelf(kit, rng, side, a, b, planters);
    else readout(kit, rng, side, mid);
    creepers(kit, rng, side, a, b);
  }
  for (const name of ['upperLeft', 'upperRight', 'lowerRight', 'lowerLeft'] as const) kit.sheet(CHAMFERS, name, 0.05, 0.95, 0.02, a, b);
  kit.sheet(CHAMFERS, 'ceiling', 0.04, 0.96, 0.01, a, b);

  // the walkway: cross slats over a dark trough, edged with light
  for (let z = z0 + 0.1; z < z1; z += 0.2) kit.box(kit.solid, PALETTE.frame, 1.5, 0.04, 0.11, 0, 0.02, z);
  for (const x of [-0.78, 0.78]) {
    kit.box(kit.solid, PALETTE.amber, 0.07, 0.06, z1 - z0, x, 0.03, mid);
    kit.box(kit.glow, VIVID.magenta, 0.02, 0.03, z1 - z0 - 0.5, x * 1.06, 0.045, mid);
  }
  for (const [s0, s1] of [[0.01, 0.29], [0.71, 0.99]] as const) kit.sheet(FLOORS, 'floor', s0, s1, 0.015, a - 0.1, b + 0.1, 0.03);
}

/** seed drawers, a vent or nothing on the lower half of a wall */
function lowerFitting(kit: Kit, rng: Rng, side: -1 | 1, z: number): void {
  const kind = rng.pick(['plain', 'vent', 'drawers', 'drawers'] as const);
  const on = (to: Facets, color: Color, inset: number, height: number, width: number, y: number, dz: number): void =>
    kit.box(to, color, 0.04, height, width, side * (HALF_WIDTH - inset), y, z + dz);
  if (kind === 'vent') {
    for (let i = 0; i < 4; i++) on(kit.solid, PALETTE.deep, 0.12, 0.07, 1.1, 0.76 + i * 0.17, 0);
  } else if (kind === 'drawers') {
    for (let row = 0; row < 2; row++) {
      for (let col = -1; col <= 1; col++) {
        const y = 0.8 + row * 0.42;
        on(kit.solid, rng.pick([PALETTE.plate, VIVID.amber, VIVID.coral, PALETTE.plate]), 0.12, 0.34, 0.46, y, col * 0.54);
        on(kit.glow, rng.pick([PALETTE.glow, VIVID.magenta, VIVID.amber]), 0.145, 0.03, 0.14, y + 0.09, col * 0.54);
      }
    }
  }
}

/** a trough of soil along the wall with a grow lamp over it, and places for plants to stand */
function shelf(kit: Kit, rng: Rng, side: -1 | 1, z0: number, z1: number, planters: Vector3[]): void {
  const x = side * (HALF_WIDTH - SHELF_DEPTH / 2);
  const mid = (z0 + z1) / 2;
  const length = z1 - z0 - 0.1;
  const trough = new BoxGeometry(SHELF_DEPTH, 0.22, length);
  kit.solid.add(crumple(trough, 0.02, rng).translate(x, SHELF_Y - 0.11, mid), PALETTE.plate);
  kit.box(kit.solid, new Color('#5a3040'), SHELF_DEPTH - 0.08, 0.03, length - 0.08, x, SHELF_Y + 0.005, mid);
  kit.box(kit.glow, PALETTE.glow, 0.02, 0.035, length - 0.1, x - side * (SHELF_DEPTH / 2 + 0.01), SHELF_Y - 0.11, mid);
  kit.box(kit.glow, VIVID.magenta.clone().multiplyScalar(1.6), 0.05, 0.05, length - 0.3, side * (HALF_WIDTH - 0.12), WALL_TOP - 0.1, mid);
  const count = 2 + rng.int(2);
  for (let i = 0; i < count; i++) planters.push(new Vector3(x, SHELF_Y, z0 + ((i + 0.5 + rng.range(-0.15, 0.15)) / count) * (z1 - z0)));
}

/** a screen showing a strand of DNA as rows of glowing triangles */
function readout(kit: Kit, rng: Rng, side: -1 | 1, z: number): void {
  const x = side * (HALF_WIDTH - 0.12);
  kit.box(kit.solid, PALETTE.deep, 0.05, 0.8, 1.45, x, 2.12, z);
  const phase = rng.range(0, 6);
  for (let i = 0; i < 13; i++) {
    const dz = (i / 12 - 0.5) * 1.2;
    const wave = Math.sin(i * 0.75 + phase) * 0.24;
    for (const [y, color] of [[wave, PALETTE.glow], [-wave, VIVID.magenta]] as const) {
      kit.glow.add(new OctahedronGeometry(0.045).scale(0.3, 1, 1).translate(x - side * 0.035, 2.12 + y, z + dz), color);
    }
    if (i % 2 === 0) kit.box(kit.glow, VIVID.violet, 0.01, Math.abs(wave) * 2, 0.014, x - side * 0.03, 2.12, z + dz);
  }
}

/** strands of leaves hanging from the main along the top corner */
function creepers(kit: Kit, rng: Rng, side: -1 | 1, z0: number, z1: number): void {
  const strands = rng.int(4);
  for (let i = 0; i < strands; i++) {
    const x = side * rng.range(1.85, 2.15);
    const z = rng.range(z0, z1);
    const leaves = 4 + rng.int(8);
    for (let k = 0; k < leaves; k++) {
      const size = 0.095 * (1 - (k / leaves) * 0.5);
      const swing = k % 2 ? 1 : -1;
      kit.solid.add(
        new OctahedronGeometry(size)
          .scale(0.45, 1.3, 0.9)
          .rotateX(swing * 0.7)
          .rotateY(rng.range(0, 3))
          .translate(x + Math.sin(k * 0.8 + i) * 0.03, 3 - k * 0.1, z + swing * 0.05),
        LEAVES,
      );
    }
  }
}

/** a heavier frame, standing out further than a rib, with a line of light round its face */
function bulkhead(kit: Kit, z: number): void {
  for (const name of EDGES) {
    if (name === 'floor') {
      kit.slab(PALETTE.frame, name, 0, 1, 0, 0.06, z - 0.3, z + 0.3);
      continue;
    }
    kit.slab(new Color('#5a3c9c'), name, 0, 1, 0, 0.3, z - 0.25, z + 0.25);
    kit.slab(PALETTE.amber, name, 0.03, 0.97, 0.3, 0.33, z - 0.12, z + 0.12);
  }
}

function door(kit: Kit, front: number): void {
  kit.solid.add(new ExtrudeGeometry(new Shape(PROFILE.map((p) => p.clone())), { depth: SKIN, bevelEnabled: false }).translate(0, 0, front), PALETTE.deep);
  const z = front - 0.05;
  const box = (color: Color, w: number, h: number, d: number, x: number, y: number, dz: number): void => kit.box(kit.solid, color, w, h, d, x, y, z - dz);
  box(PALETTE.frame, 2.2, 2.7, 0.1, 0, 1.35, 0);
  for (const x of [-0.46, 0.46]) box(VIVID.violet, 0.9, 2.4, 0.08, x, 1.2, 0.05);
  box(PALETTE.amber, 1.84, 0.12, 0.1, 0, 1.1, 0.06);
  kit.box(kit.glow, VIVID.magenta, 0.4, 0.06, 0.06, 0, 2.6, z - 0.1);
}

/** the big window at the far end, its panes cut into a flower of triangles round a hub */
function irisWindow(kit: Kit, back: number): void {
  const scaled = (k: number): Vector2[] => PROFILE.map((p) => p.clone().sub(MIDDLE).multiplyScalar(k).add(MIDDLE));
  const wall = new Shape(PROFILE.map((p) => p.clone()));
  const rim = scaled(WINDOW);
  const hub = scaled(WINDOW_HUB);
  wall.holes.push(new Path(rim));
  kit.solid.add(new ExtrudeGeometry(wall, { depth: SKIN, bevelEnabled: false }).translate(0, 0, back - SKIN), PALETTE.frame);
  const z = back + 0.05;
  for (let i = 0; i < rim.length; i++) {
    const next = (i + 1) % rim.length;
    const [a, b, c, d] = [rim[i], rim[next], hub[i], hub[next]] as [Vector2, Vector2, Vector2, Vector2];
    kit.strut(PALETTE.amber, a, b, 0.14, z);
    kit.strut(PALETTE.frame, c, d, 0.07, z);
    kit.strut(PALETTE.frame, a, c, 0.07, z);
    kit.strut(PALETTE.frame, a, d, 0.05, z);
  }
}

/**
 * Collects the corridor's faces, both those that are lit and those that
 * glow, with helpers for placing them against its walls.
 */
class Kit {
  readonly solid: Facets;
  readonly glow: Facets;

  constructor(private readonly rng: Rng) {
    this.solid = new Facets(rng);
    this.glow = new Facets(rng, 0);
  }

  box(to: Facets, paint: Paint, w: number, h: number, d: number, x: number, y: number, z: number): void {
    to.add(new BoxGeometry(w, h, d).translate(x, y, z), paint);
  }

  /**
   * A box lying along one of the profile's edges, from `s0` to `s1` of the
   * way along it and lapped `lap` metres past both ends, `from` to `to`
   * metres in from the hull's inner face (negative is outside it), and from
   * `z0` to `z1`.
   */
  slab(paint: Paint, edge: EdgeName, s0: number, s1: number, from: number, to: number, z0: number, z1: number, lap = 0): void {
    const length = edgeFrame(edge).length;
    const start = s0 * length - lap;
    const end = s1 * length + lap;
    this.solid.add(this.against(new BoxGeometry(end - start, z1 - z0, to - from), edge, (start + end) / 2, (from + to) / 2, (z0 + z1) / 2), paint);
  }

  /** a panel of uneven triangles lying `inset` metres in from one of the profile's edges */
  sheet(paint: Paint, edge: EdgeName, s0: number, s1: number, inset: number, z0: number, z1: number, relief = RELIEF): void {
    const length = edgeFrame(edge).length;
    this.solid.add(this.against(sheet((s1 - s0) * length, z1 - z0, FACET, relief, this.rng), edge, ((s0 + s1) / 2) * length, inset, (z0 + z1) / 2), paint);
  }

  /** a pipe of radius `r` running from `z0` to `z1`, `s` of the way along an edge and `inset` metres in from it */
  pipe(paint: Paint, edge: EdgeName, s: number, inset: number, r: number, z0: number, z1: number): void {
    const length = edgeFrame(edge).length;
    this.solid.add(this.against(new CylinderGeometry(r, r, z1 - z0, 6, Math.round((z1 - z0) / 1.5)), edge, s * length, inset, (z0 + z1) / 2), paint);
  }

  /** a bar between two points of the cross-section, at `z` */
  strut(paint: Paint, from: Vector2, to: Vector2, width: number, z: number): void {
    const d = to.clone().sub(from);
    const mid = from.clone().add(to).multiplyScalar(0.5);
    this.solid.add(new BoxGeometry(d.length() + width * 0.5, width, 0.16).rotateZ(d.angle()).translate(mid.x, mid.y, z), paint);
  }

  /** stands a geometry on an edge: its X runs along the edge, its Y back down the corridor and its Z into it */
  private against(geometry: BufferGeometry, edge: EdgeName, along: number, inset: number, z: number): BufferGeometry {
    const { a, dir, inward } = edgeFrame(edge);
    const at = a.clone().addScaledVector(dir, along).addScaledVector(inward, inset);
    const m = new Matrix4().makeBasis(new Vector3(dir.x, dir.y, 0), new Vector3(0, 0, -1), new Vector3(inward.x, inward.y, 0));
    return geometry.applyMatrix4(m.setPosition(at.x, at.y, z));
  }
}

function edgeFrame(edge: EdgeName): { a: Vector2; dir: Vector2; inward: Vector2; length: number } {
  const [i, j] = EDGE[edge];
  const a = PROFILE[i] as Vector2;
  const b = PROFILE[j] as Vector2;
  const dir = b.clone().sub(a).normalize();
  return { a, dir, inward: new Vector2(-dir.y, dir.x), length: a.distanceTo(b) };
}
