import { AdditiveBlending, Color, DoubleSide, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, OctahedronGeometry, Quaternion, Vector3, BufferGeometry, Float32BufferAttribute } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { Rng } from '../core/Seed';
import { Facets, VIVID, crumple, ramp } from './facets';

/** the trail's colours from its hot head to its cold tail, where it fades to nothing */
const TRAIL = [new Color('#ffe08a'), new Color('#ff9a3a'), VIVID.coral, VIVID.magenta, VIVID.violet, VIVID.blue, new Color('#0a2a40'), new Color('#000000')];
const EMBERS = [new Color('#ffe0a0').multiplyScalar(1.4), VIVID.coral, VIVID.magenta, VIVID.violet, VIVID.teal];
/** how much of its flight the trail lags behind by, as a share of the whole */
const TAIL = 0.42;
const RINGS = 26;
const SIDES = 6;
/** the glowing pieces it sheds along its way, and how long each lasts, as a share of the flight */
const EMBER_COUNT = 170;
const EMBER_LIFE = 0.26;
/** how wide the inner and outer flames are, in head radii */
const FLAMES = [0.8, 1.55];

/** where something is `progress` (0 to 1) of the way along its flight; outside that it stays at the ends */
export type FlightPath = (progress: number, out: Vector3) => Vector3;

/**
 * Something burning up as it falls: a ragged, faceted flame that bends along
 * the path it has flown, cooling from white through coral and magenta to
 * blue, and shedding embers that hang in the sky behind it.
 */
export class Meteor {
  readonly object = new Group();
  private readonly head: Mesh;
  private readonly flames: { mesh: Mesh; width: number; rough: number[] }[] = [];
  private readonly embers: InstancedMesh;
  private readonly shed: { born: number; drift: Vector3; size: number; hue: number }[] = [];

  /** @param size the radius of its head, in metres, given its progress */
  constructor(
    private readonly path: FlightPath,
    private readonly size: (progress: number) => number,
    seed: number,
  ) {
    const rng = new Rng(seed);
    const heat = new Facets(rng, 3);
    heat.add(crumple(new IcosahedronGeometry(1, 1), 0.12, rng), (p) => ramp(TRAIL, 0.14 - p.y * 0.14, _color).clone());
    this.head = new Mesh(heat.build(), new MeshBasicNodeMaterial({ vertexColors: true, fog: false }));
    for (const [i, width] of FLAMES.entries()) {
      const material = new MeshBasicNodeMaterial({ vertexColors: true, transparent: true, opacity: i ? 0.35 : 0.7, side: DoubleSide, blending: AdditiveBlending, depthWrite: false, fog: false });
      const mesh = new Mesh(flameGeometry(rng, i * 0.12), material);
      mesh.frustumCulled = false;
      this.flames.push({ mesh, width, rough: Array.from({ length: (RINGS + 1) * SIDES }, () => rng.range(0.6, 1.3)) });
    }
    this.embers = new InstancedMesh(new OctahedronGeometry(1).scale(1, 0.4, 1.4), new MeshBasicNodeMaterial({ fog: false }), EMBER_COUNT);
    this.embers.frustumCulled = false;
    for (let i = 0; i < EMBER_COUNT; i++) {
      this.shed.push({
        born: (i / EMBER_COUNT) * 0.97,
        drift: new Vector3(rng.gauss(), rng.gauss(), rng.gauss()),
        size: rng.chance(0.15) ? rng.range(0.28, 0.42) : rng.range(0.08, 0.24),
        hue: rng.range(-0.15, 0.15),
      });
      this.embers.setColorAt(i, _color.set('#ffffff'));
    }
    this.object.add(this.head, ...this.flames.map((f) => f.mesh), this.embers);
    this.sync(0);
  }

  /** draws it `progress` of the way down, which can run past 1 while its trail catches up and dies */
  sync(progress: number): void {
    this.object.visible = progress < 1 + Math.max(TAIL, EMBER_LIFE);
    if (!this.object.visible) return;
    const started = progress > 0;
    const size = this.size(Math.min(1, Math.max(0, progress)));
    this.head.visible = started && progress < 1;
    this.path(progress, this.head.position);
    this.head.scale.setScalar(size);
    this.head.quaternion.setFromUnitVectors(_y, this.heading(progress, _d));
    for (const flame of this.flames) this.bend(flame, progress, started ? size : 0);

    for (const [i, e] of this.shed.entries()) {
      const age = (progress - e.born) / EMBER_LIFE;
      const alive = age > 0 && age < 1;
      if (alive) this.path(e.born + age * 0.02, _p).addScaledVector(e.drift, size * (0.25 + age * 0.9));
      _q.setFromAxisAngle(_axis.copy(e.drift).normalize(), age * 14);
      this.embers.setMatrixAt(i, _m.compose(_p, _q, _s.setScalar(alive ? e.size * size * (1 - age) : 0)));
      this.embers.setColorAt(i, ramp(EMBERS, age + e.hue, _color));
    }
    this.embers.instanceMatrix.needsUpdate = true;
    if (this.embers.instanceColor) this.embers.instanceColor.needsUpdate = true;
  }

  /** the unit direction it's flying at `progress` */
  heading(progress: number, out: Vector3): Vector3 {
    const p = Math.min(0.98, Math.max(0, progress));
    return this.path(p + 0.02, out).sub(this.path(p, _from)).normalize();
  }

  /** lays a flame along the path behind the head */
  private bend(flame: { mesh: Mesh; width: number; rough: number[] }, progress: number, size: number): void {
    const corners: Vector3[] = [];
    for (let r = 0; r <= RINGS; r++) {
      const k = r / RINGS;
      // rings crowd towards the head, where the flame is fattest
      const back = progress - TAIL * Math.pow(k, 1.4);
      this.path(back, _p);
      _q.setFromUnitVectors(_y, this.heading(back, _d));
      const taper = Math.min(1, 0.35 + k * 9) * Math.pow(1 - k, 1.25);
      for (let s = 0; s < SIDES; s++) {
        // the roughness runs back down the flame as it flies
        const rough = flame.rough[((r + Math.floor(Math.max(0, progress) * 90)) % (RINGS + 1)) * SIDES + s] as number;
        const a = ((s + (r % 2) / 2) / SIDES) * Math.PI * 2;
        const radius = size * flame.width * taper * rough;
        corners.push(new Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius).applyQuaternion(_q).add(_p));
      }
    }
    const pos = flame.mesh.geometry.getAttribute('position');
    let i = 0;
    eachFace((a, b, c) => {
      for (const n of [a, b, c]) {
        const v = corners[n] as Vector3;
        pos.setXYZ(i++, v.x, v.y, v.z);
      }
    });
    pos.needsUpdate = true;
  }
}

/** visits each triangle of a tube of `RINGS` by `SIDES` whose alternate rings are turned half a side */
function eachFace(visit: (a: number, b: number, c: number, ring: number) => void): void {
  for (let r = 0; r < RINGS; r++) {
    for (let s = 0; s < SIDES; s++) {
      const n = (s + 1) % SIDES;
      const [a, b, c, d] = [r * SIDES + s, r * SIDES + n, (r + 1) * SIDES + s, (r + 1) * SIDES + n];
      if (r % 2 === 0) {
        visit(a, b, c, r);
        visit(b, d, c, r);
      } else {
        visit(a, b, d, r);
        visit(a, d, c, r);
      }
    }
  }
}

function flameGeometry(rng: Rng, cooler: number): BufferGeometry {
  const colors: number[] = [];
  eachFace((_a, _b, _c, ring) => {
    ramp(TRAIL, ring / RINGS + cooler + rng.range(-0.05, 0.05), _color).multiplyScalar(rng.range(0.65, 1.1));
    for (let k = 0; k < 3; k++) colors.push(_color.r, _color.g, _color.b);
  });
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(new Float32Array(colors.length), 3).setUsage(DynamicDrawUsage));
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geo;
}

const _y = new Vector3(0, 1, 0);
const _p = new Vector3();
const _d = new Vector3();
const _s = new Vector3();
const _from = new Vector3();
const _axis = new Vector3();
const _q = new Quaternion();
const _m = new Matrix4();
const _color = new Color();
