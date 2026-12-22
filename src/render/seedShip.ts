import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  OctahedronGeometry,
  Quaternion,
  TorusGeometry,
  Vector3,
} from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import { attribute } from 'three/tsl';
import { Rng } from '../core/Seed';
import { Facets, VIVID, crumple, patchwork, ramp, tube } from './facets';

const PLATE = new Color('#eadcd8');
const DARK = new Color('#3a2a74');
const CYAN = new Color('#7ffcf0');
/** how much of its own colour the ship shows in shadow, since space has little light to fill it */
const FILL = 0.3;
/** how big a greenhouse dome is, in metres */
const DOME = 2;
const PETALS = 6;
/** where the solar petals sprout from the hull and how far out they reach, in metres */
const PETAL_ROOT = 1.6;
const PETAL_REACH = 9.5;
/** the habitat ring, in metres */
const RING_Z = 3.6;
const RING_RADIUS = 5.4;
const RING_ARCS = 4;

/** a piece of the ship that comes away whole when it breaks up */
export interface ShipPart {
  object: Group;
  /** where its middle is on the ship, which its geometry is centred on */
  rest: Vector3;
  /** what glows only while the ship has power */
  lights: Mesh | null;
  /** whether it's the genome lab, which falls to the planet instead of staying in orbit */
  lab: boolean;
  /** whether it's part of the habitat ring, which turns about the hull */
  ring: boolean;
}

/**
 * The seed ship from outside, about 28 m long, nose along +Z: a patchwork
 * hull carrying greenhouses under geodesic domes, a habitat ring, the
 * genome lab slung underneath, and solar wings that open round its stern
 * like the petals of a flower. It's built as the parts it breaks into.
 */
export function buildSeedShip(): ShipPart[] {
  const rng = new Rng(0x5eed);
  const solidMaterial = new MeshStandardNodeMaterial({ vertexColors: true, flatShading: true, roughness: 0.6, side: DoubleSide });
  solidMaterial.emissiveNode = attribute<'vec3'>('color', 'vec3').mul(FILL);
  const glowMaterial = new MeshBasicNodeMaterial({ vertexColors: true });
  const glassMaterial = new MeshBasicNodeMaterial({ color: CYAN, transparent: true, opacity: 0.16, depthWrite: false });
  const parts: ShipPart[] = [];

  const part = (rest: Vector3, build: (solid: Facets, glow: Facets) => BufferGeometry | void, is: { lab?: boolean; ring?: boolean } = {}): void => {
    const solid = new Facets(rng);
    const glow = new Facets(rng, 0);
    const glass = build(solid, glow);
    const object = new Group();
    const centred = (g: BufferGeometry): BufferGeometry => g.translate(-rest.x, -rest.y, -rest.z);
    object.add(new Mesh(centred(solid.build()), solidMaterial));
    if (glass) object.add(new Mesh(centred(glass), glassMaterial));
    const lit = centred(glow.build());
    const lights = lit.getAttribute('position').count > 0 ? new Mesh(lit, glowMaterial) : null;
    if (lights) object.add(lights);
    parts.push({ object, rest, lights, lab: is.lab ?? false, ring: is.ring ?? false });
  };

  const skin = patchwork([PLATE, new Color('#d8b0d8'), new Color('#9a7ad8'), new Color('#4fa8b8'), PLATE], 2.4, 77);
  const half = Math.PI / 8;
  part(new Vector3(0, 0, -7), (solid, glow) => {
    solid.add(tube([[-9.6, 1.5], [-8, 2.1, half], [-6, 2.3], [-4, 2.2, half]], 8), skin);
    solid.add(tube([[-6.4, 2.45], [-6, 2.5, half], [-5.6, 2.45]], 8), VIVID.amber);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
      const at = new Matrix4().makeTranslation(Math.cos(a) * 1.05, Math.sin(a) * 1.05, 0);
      solid.add(tube([[-11.4, 1], [-10.4, 0.75, Math.PI / 6], [-9.2, 0.5]], 6), DARK, at);
      glow.add(tube([[-11.5, 0.8], [-11.42, 0.8]], 6), new Color('#ffb0f0').multiplyScalar(1.5), at);
      // the exhaust: a hot core in a longer, cooler flame
      for (const [length, radius, color] of [[2.2, 0.55, '#ffd0f4'], [4.2, 0.7, '#c040e0']] as const) {
        const cone = crumple(new ConeGeometry(radius, length, 6, 3, true), 0.07, rng).rotateX(-Math.PI / 2).translate(0, 0, -11.5 - length / 2);
        glow.add(cone, new Color(color), at);
      }
    }
  });
  part(new Vector3(0, 0, 0), (solid, glow) => {
    solid.add(tube([[-4, 2.2, half], [-2, 2, 0], [0, 2.1, half], [2, 1.9], [3.6, 1.8, half]], 8), skin);
    solid.add(tube([[-4.1, 2.35], [-3.7, 2.35]], 8), DARK);
    windows(glow, 0.98, -3, 3, 2.02, rng);
  });
  part(new Vector3(0, 0, 8.5), (solid, glow) => {
    solid.add(tube([[3.6, 1.8, half], [6, 1.7], [8.5, 1.45, half], [10.5, 0.95], [12.4, 0.12, half]], 8), skin);
    solid.add(tube([[8.2, 1.62], [8.6, 1.6, half], [9, 1.5]], 8), VIVID.coral);
    solid.add(new CylinderGeometry(0.03, 0.06, 2.6, 4).rotateX(Math.PI / 2).translate(0, 0, 13.4), DARK);
    glow.add(new OctahedronGeometry(0.16).translate(0, 0, 14.7), VIVID.magenta.clone().multiplyScalar(2));
    // the bridge, a band of light round the nose
    glow.add(tube([[9.5, 1.27], [9.85, 1.18]], 8), CYAN);
    windows(glow, 0.9, 4.6, 7.6, 1.66, rng);
  });

  for (let i = 0; i < RING_ARCS; i++) {
    const arc = (Math.PI * 2) / RING_ARCS;
    const from = i * arc + 0.3;
    const mid = from + arc / 2;
    const out = (r: number, z = RING_Z): Vector3 => new Vector3(Math.cos(mid) * r, Math.sin(mid) * r, z);
    part(out(RING_RADIUS), (solid, glow) => {
      solid.add(new TorusGeometry(RING_RADIUS, 0.62, 5, 7, arc).rotateZ(from).translate(0, 0, RING_Z), skin);
      const spoke = new CylinderGeometry(0.16, 0.24, RING_RADIUS - 1.6, 5).rotateZ(mid - Math.PI / 2);
      const at = out((RING_RADIUS + 1.6) / 2);
      solid.add(spoke.translate(at.x, at.y, at.z), VIVID.amber);
      for (let k = 0; k < 6; k++) {
        const a = from + ((k + 0.5) / 6) * arc;
        // on the inside of the ring's front face, looking ahead
        const w = new BoxGeometry(0.42, 0.24, 0.05).rotateZ(a + Math.PI / 2).translate(Math.cos(a) * RING_RADIUS, Math.sin(a) * RING_RADIUS, RING_Z + 0.6);
        glow.add(w, rng.chance(0.3) ? VIVID.magenta : new Color('#ffe0a0'));
      }
    }, { ring: true });
  }

  for (const [x, y, z] of [[0, 2.9, -1.4], [0, 2.5, 6.6], [2.9, 0.4, -1.4], [-2.9, 0.4, -1.4]] as const) {
    const up = new Vector3(x, y, 0).normalize();
    part(new Vector3(x, y, z), (solid) => greenhouse(solid, new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromUnitVectors(_y, up), _one), rng));
  }

  // the genome lab, as it looks when it's found on the planet
  part(new Vector3(0, -3.9, -1.2), (solid, glow) => {
    const at = new Matrix4().makeTranslation(0, -3.9, -1.2);
    labHull(solid, glow, at);
    solid.add(new BoxGeometry(0.7, 1.2, 0.9).translate(0, 2, 0), DARK, at);
  }, { lab: true });

  for (let i = 0; i < PETALS; i++) {
    const a = ((i + 0.5) / PETALS) * Math.PI * 2;
    const turn = new Matrix4().makeRotationZ(a - Math.PI / 2);
    const middle = new Vector3(0, (PETAL_ROOT + PETAL_REACH) / 2, -7.4).applyMatrix4(turn);
    part(middle, (solid, glow) => petal(solid, glow, turn, rng));
  }
  return parts;
}

/** the genome lab: a drum 5 m long lying along Z, with a window at one end and lights down both sides */
export function labHull(solid: Facets, glow: Facets, at: Matrix4): void {
  const half = Math.PI / 8;
  const skin = patchwork([PLATE, new Color('#d8b0d8'), PLATE, new Color('#8fc4d0'), PLATE], 1.3, 5);
  solid.add(tube([[-2.5, 1.55], [-1.2, 1.65, half], [0, 1.62], [1.2, 1.65, half], [2.5, 1.55]], 8), skin, at);
  for (const z of [-2.2, 2.2]) solid.add(tube([[z - 0.18, 1.78], [z + 0.18, 1.78]], 8), VIVID.amber, at);
  glow.add(new BoxGeometry(2, 0.5, 0.1).translate(0, 0.1, 2.52), CYAN, at);
  for (const side of [-1, 1]) {
    for (const z of [-1.4, 1.4]) glow.add(new BoxGeometry(0.08, 0.35, 0.8).translate(side * 1.62, 0.1, z), CYAN, at);
  }
}

/** rows of lit windows down both flanks of the hull */
function windows(glow: Facets, y: number, z0: number, z1: number, radius: number, rng: Rng): void {
  const x = Math.sqrt(Math.max(0, radius * radius - y * y)) + 0.02;
  for (const side of [-1, 1]) {
    for (const row of [1, -1]) {
      for (let z = z0; z < z1; z += 0.62) {
        if (rng.chance(0.25)) continue;
        glow.add(new BoxGeometry(0.12, 0.2, 0.34).rotateZ(side * row * 0.5).translate(side * x, row * y, z), rng.pick([CYAN, new Color('#ffe0a0'), new Color('#ffe0a0')]));
      }
    }
  }
}

/** a geodesic dome with a garden in it; adds the frame and the garden, and gives back the glass */
function greenhouse(solid: Facets, place: Matrix4, rng: Rng): BufferGeometry {
  solid.add(tube([[-1.1, 0.9], [-0.35, DOME * 0.98, Math.PI / 10], [0, DOME * 1.02]], 10).rotateX(-Math.PI / 2), PLATE, place);
  solid.add(tube([[0, DOME * 0.94], [0.08, DOME * 0.8, Math.PI / 10]], 10).rotateX(-Math.PI / 2), patchwork([VIVID.teal, VIVID.violet, VIVID.coral], 1, 13), place);
  const leaf = [VIVID.teal, VIVID.magenta, VIVID.coral, new Color('#48d0a0'), VIVID.violet, VIVID.amber];
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const r = Math.sqrt(i / 9) * DOME * 0.72;
    const room = Math.sqrt(DOME * DOME - r * r);
    const size = rng.range(0.3, 0.52);
    const height = Math.min(room - size - 0.1, rng.range(0.4, 1.2));
    const color = rng.pick(leaf);
    const at = place.clone().multiply(new Matrix4().makeTranslation(Math.cos(a) * r, 0, Math.sin(a) * r));
    if (rng.chance(0.35)) solid.add(new ConeGeometry(size * 0.7, height + size, 6, 3).translate(0, (height + size) / 2, 0), color, at);
    else {
      solid.add(new CylinderGeometry(0.06, 0.09, height, 4).translate(0, height / 2, 0), DARK, at);
      solid.add(crumple(new IcosahedronGeometry(size, 0), size * 0.12, rng).translate(0, height, 0), color, at);
    }
  }
  const glass = new IcosahedronGeometry(DOME, 1);
  const pos = glass.getAttribute('position');
  const kept: Vector3[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < pos.count; i += 3) {
    const corners = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(pos, i + k)) as [Vector3, Vector3, Vector3];
    // only the half above the garden's floor
    if (corners.reduce((sum, c) => sum + c.y, 0) < 0) continue;
    for (const c of corners) c.y = Math.max(0, c.y);
    kept.push(...corners);
    for (let k = 0; k < 3; k++) {
      const [a, b] = [corners[k] as Vector3, corners[(k + 1) % 3] as Vector3];
      const key = [a, b].map((v) => v.toArray().map((n) => n.toFixed(2)).join()).sort().join('|');
      if (seen.has(key) || a.distanceTo(b) < 0.05) continue;
      seen.add(key);
      const bar = new CylinderGeometry(0.045, 0.045, a.distanceTo(b), 3, 1, true);
      const lie = new Quaternion().setFromUnitVectors(_y, b.clone().sub(a).normalize());
      solid.add(bar, PLATE, place.clone().multiply(new Matrix4().compose(a.clone().lerp(b, 0.5), lie, _one)));
    }
  }
  return new BufferGeometry().setFromPoints(kept).applyMatrix4(place);
}

/** one solar wing, a leaf folded along its middle, before it's turned about the hull by `turn` */
function petal(solid: Facets, glow: Facets, turn: Matrix4, rng: Rng): void {
  const steps = 7;
  const colors = [VIVID.coral, VIVID.magenta, VIVID.violet, VIVID.blue, VIVID.teal, CYAN];
  const at = (k: number, side: number): Vector3 => {
    const width = 2.1 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.1 + k * 0.9)), 0.8);
    // swept back, and cupped so its two halves catch the light differently
    return new Vector3(side * width, PETAL_ROOT + k * (PETAL_REACH - PETAL_ROOT), -6.2 - k * k * 3 + Math.abs(side) * 0.55 * width * 0.5).applyMatrix4(turn);
  };
  const color = new Color();
  for (let i = 0; i < steps; i++) {
    const [k0, k1] = [i / steps, (i + 1) / steps];
    for (const side of [-1, 1]) {
      const paint = (): Color => ramp(colors, k0 + rng.range(-0.02, 0.12), color).clone();
      solid.triangle(at(k0, 0), at(k0, side), at(k1, side), paint());
      solid.triangle(at(k0, 0), at(k1, side), at(k1, 0), paint());
    }
  }
  const tip = at(1, 0);
  glow.add(new OctahedronGeometry(0.14).applyQuaternion(new Quaternion().setFromEuler(new Euler(0.4, 0.2, 0))).translate(tip.x, tip.y, tip.z), CYAN);
}

const _y = new Vector3(0, 1, 0);
const _one = new Vector3(1, 1, 1);
