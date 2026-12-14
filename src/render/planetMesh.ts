import {
  BufferAttribute,
  Color,
  DodecahedronGeometry,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type BufferGeometry,
} from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { attribute, mix, uniform, vec3 } from 'three/tsl';
import { valueNoise3 } from '../core/NoiseJS';
import { Rng } from '../core/Seed';
import { CONDITIONS, type Climate, type Condition, type Conditions } from '../sim/climate';
import type { LifeField } from '../sim/life';
import { smoothstep, type Planet } from '../sim/planet';
import { nightHere, wildnessHere } from './world';

const DUST = new Color('#c4ae98');
const DUST_DARK = new Color('#a8948c');
const ROCK = new Color('#8a80a0');
/** the basin's sheer walls */
const CLIFF = new Color('#7a6e88');
/** the loose stones of the landslide */
const RUBBLE = new Color('#9a8a86');
const RUBBLE_DARK = new Color('#7c6e72');

/** moss comes in patches of these, so living ground isn't one flat colour */
const MOSSES = [new Color('#c98a84'), new Color('#5f9e8a'), new Color('#8a78b4')];
const MOSS_GLOW = new Color('#4ff0d0');

/** how each condition tints bare ground, and how strongly at its harshest */
const CONDITION_DUST: Record<Condition, [Color, number]> = {
  dry: [new Color('#dcc08c'), 0.55],
  hot: [new Color('#a8705e'), 0.45],
  frost: [new Color('#e2e8f0'), 0.65],
  thin: [new Color('#b4acc4'), 0.4],
};

/** the colour of each condition in the planet view's overlay */
export const CONDITION_COLORS: Record<Condition, string> = {
  dry: '#f2c45a',
  hot: '#ff5a3c',
  frost: '#8ad8ff',
  thin: '#f0e8ff',
};

/** how much of the overlay of conditions shows, from 0 to 1 */
export const overlayStrength = uniform(0);

/**
 * The planet's surface, about 2 m facets so it reads as low-poly from the
 * walk camera. Each face is tinted from dust to moss by the life field, and
 * moss glows faintly at night once the planet gets wild.
 */
export class Ground {
  readonly mesh: Mesh;
  private readonly dust: Float32Array;
  private readonly moss: Float32Array;
  /** the life sample each face reads */
  private readonly sample: Uint32Array;
  /** the faces reading each sample, as `facesOf[sampleStart[s]..sampleStart[s + 1]]` */
  private readonly sampleStart: Uint32Array;
  private readonly facesOf: Uint32Array;
  private readonly colors: BufferAttribute;
  private readonly life: BufferAttribute;
  private version = -1;

  constructor(planet: Planet, field: LifeField, climate: Climate) {
    const detail = Math.round((planet.radius * 1.05) / 2);
    const geo = new IcosahedronGeometry(1, detail);
    const pos = geo.getAttribute('position') as BufferAttribute;
    const faces = pos.count / 3;
    this.dust = new Float32Array(faces * 3);
    this.moss = new Float32Array(faces * 3);
    this.sample = new Uint32Array(faces);
    this.colors = new BufferAttribute(new Float32Array(pos.count * 3), 3);
    this.life = new BufferAttribute(new Float32Array(pos.count), 1);
    const overlay = new BufferAttribute(new Float32Array(pos.count * 4), 4);
    const conditions: Conditions = { dry: 0, hot: 0, frost: 0, thin: 0 };
    const tint = new Color();
    const v = new Vector3();
    const centroid = new Vector3();
    const c = new Color();
    const rubble = new Color();

    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).normalize();
      planet.surfacePoint(v, v);
      pos.setXYZ(i, v.x, v.y, v.z);
    }

    // one colour per face so facets stay crisp
    for (let f = 0; f < faces; f++) {
      centroid.set(0, 0, 0);
      for (let k = 0; k < 3; k++) centroid.add(v.fromBufferAttribute(pos, f * 3 + k));
      centroid.normalize();
      const n = valueNoise3(centroid.x * 40, centroid.y * 40, centroid.z * 40, 17) * 0.5 + 0.5;
      const rockiness = planet.rockiness(centroid);
      const cliff = smoothstep(0.9, 1.6, planet.grade(centroid));
      // speckled, so the rubble reads as stones rather than a stain
      const stones = rubble.copy(RUBBLE).lerp(RUBBLE_DARK, valueNoise3(centroid.x * 90, centroid.y * 90, centroid.z * 90, 5) * 0.5 + 0.5);
      c.copy(DUST).lerp(DUST_DARK, n * 0.7);
      climate.at(centroid, conditions);
      let harshest = 0;
      tint.setRGB(0, 0, 0);
      for (const k of CONDITIONS) {
        const [color, strength] = CONDITION_DUST[k];
        c.lerp(color, conditions[k] * strength);
        tint.add(_o.set(CONDITION_COLORS[k]).multiplyScalar(conditions[k]));
        harshest = Math.max(harshest, conditions[k]);
      }
      const total = CONDITIONS.reduce((sum, k) => sum + conditions[k], 0);
      if (total > 0) tint.multiplyScalar(1 / total);
      // anything harsh enough to make a plant struggle shows in full
      const shown = smoothstep(0.1, 0.5, harshest);
      for (let corner = 0; corner < 3; corner++) overlay.setXYZW(f * 3 + corner, tint.r, tint.g, tint.b, shown);
      c.lerp(ROCK, rockiness).lerp(stones, planet.rubble(centroid) * 0.85).lerp(CLIFF, cliff);
      c.toArray(this.dust, f * 3);
      // broad patches of each moss colour, with per-face jitter
      const m = valueNoise3(centroid.x * 6, centroid.y * 6, centroid.z * 6, 31) * 0.5 + 0.5;
      const t = Math.min(0.999, Math.max(0, m * 1.6 - 0.3)) * (MOSSES.length - 1);
      const lo = MOSSES[Math.floor(t)] as Color;
      const hi = MOSSES[Math.ceil(t)] as Color;
      c.lerpColors(lo, hi, t - Math.floor(t)).offsetHSL(0, 0, (n - 0.5) * 0.08);
      c.toArray(this.moss, f * 3);
      this.sample[f] = field.nearest(centroid);
    }

    const samples = field.life.length;
    this.sampleStart = new Uint32Array(samples + 1);
    for (const s of this.sample) this.sampleStart[s + 1]++;
    for (let s = 0; s < samples; s++) this.sampleStart[s + 1] += this.sampleStart[s];
    this.facesOf = new Uint32Array(faces);
    const fill = this.sampleStart.slice(0, samples);
    this.sample.forEach((s, f) => (this.facesOf[fill[s]++] = f));

    geo.setAttribute('color', this.colors);
    geo.setAttribute('life', this.life);
    geo.setAttribute('overlay', overlay);
    geo.computeVertexNormals();

    const mat = new MeshStandardNodeMaterial({ flatShading: true, roughness: 0.95 });
    const shown = attribute<'vec4'>('overlay', 'vec4');
    const amount = shown.w.mul(overlayStrength);
    mat.colorNode = mix(attribute<'vec3'>('color', 'vec3'), shown.xyz, amount.mul(0.9));
    const glow = attribute<'float'>('life', 'float').mul(nightHere()).mul(wildnessHere()).mul(0.25);
    // the overlay glows a little, so it reads on the night side too
    mat.emissiveNode = vec3(MOSS_GLOW.r, MOSS_GLOW.g, MOSS_GLOW.b).mul(glow).add(shown.xyz.mul(amount).mul(0.35));
    this.mesh = new Mesh(geo, mat);
    // so the basin's walls shade what grows at their feet
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.sync(field);
  }

  /** repaints the faces whose life changed, or everything if it missed a version */
  sync(field: LifeField): void {
    if (field.version === this.version) return;
    const partial = this.version >= 0 && field.version === this.version + 1;
    this.version = field.version;
    let touched: number[];
    if (partial) {
      touched = [];
      for (const s of field.changed) {
        for (let j = this.sampleStart[s]; j < this.sampleStart[s + 1]; j++) touched.push(this.facesOf[j]);
      }
      touched.sort((a, b) => a - b);
    } else {
      touched = Array.from(this.sample.keys());
    }
    const colors = this.colors.array as Float32Array;
    const lifeAttr = this.life.array as Float32Array;
    for (const f of touched) {
      const life = field.life[this.sample[f]];
      for (let k = 0; k < 3; k++) {
        const d = this.dust[f * 3 + k];
        const m = this.moss[f * 3 + k];
        const value = d + (m - d) * life;
        for (let corner = 0; corner < 3; corner++) colors[(f * 3 + corner) * 3 + k] = value;
      }
      lifeAttr[f * 3] = lifeAttr[f * 3 + 1] = lifeAttr[f * 3 + 2] = life;
    }
    // upload runs of nearby faces rather than the whole planet
    for (const [first, last] of runs(touched, RUN_GAP)) {
      const count = last - first + 1;
      this.colors.addUpdateRange(first * 9, count * 9);
      this.life.addUpdateRange(first * 3, count * 3);
    }
    this.colors.needsUpdate = true;
    this.life.needsUpdate = true;
  }
}

const _o = new Color();

/** faces this close in the buffer are uploaded together rather than separately */
const RUN_GAP = 64;

/** groups sorted indices into [first, last] runs, bridging gaps up to `gap` */
function runs(sorted: readonly number[], gap: number): [number, number][] {
  const out: [number, number][] = [];
  for (const i of sorted) {
    const run = out.at(-1);
    if (run && i - run[1] <= gap) run[1] = i;
    else out.push([i, i]);
  }
  return out;
}

export function buildRocks(planet: Planet): InstancedMesh {
  const geo = jaggedRock(new Rng(planet.rocks.length));
  const mat = new MeshStandardNodeMaterial({ flatShading: true, roughness: 0.9 });
  const mesh = new InstancedMesh(geo, mat, planet.rocks.length);
  const m = new Matrix4();
  const q = new Quaternion();
  const spin = new Quaternion();
  const p = new Vector3();
  const s = new Vector3();
  const c = new Color();
  const up = new Vector3(0, 1, 0);

  planet.rocks.forEach((rock, i) => {
    const rng = new Rng(rock.seed);
    planet.surfacePoint(rock.dir, p).addScaledVector(rock.dir, -rock.radius * 0.25);
    q.setFromUnitVectors(up, rock.dir);
    spin.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
    q.multiply(spin);
    s.set(rock.radius, rock.radius * rng.range(0.6, 1.1), rock.radius * rng.range(0.8, 1.2));
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.copy(ROCK).offsetHSL(rng.range(-0.03, 0.03), 0, rng.range(-0.06, 0.04)));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function jaggedRock(rng: Rng): BufferGeometry {
  const geo = new DodecahedronGeometry(1, 0);
  const pos = geo.getAttribute('position') as BufferAttribute;
  const v = new Vector3();
  // the same corner appears in several faces, so perturb by position, not index
  const offsets = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let k = offsets.get(key);
    if (k === undefined) {
      k = rng.range(0.75, 1.2);
      offsets.set(key, k);
    }
    v.multiplyScalar(k);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}
