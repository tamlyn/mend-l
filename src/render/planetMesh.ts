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
import { valueNoise3 } from '../core/NoiseJS';
import { Rng } from '../core/Seed';
import type { Planet } from '../sim/planet';

const DUST = new Color('#c4ae98');
const DUST_DARK = new Color('#a8948c');
const ROCK = new Color('#8a80a0');

/** About 2 m facets, big enough to read as low-poly from the walk camera. */
export function buildPlanetMesh(planet: Planet): Mesh {
  const detail = Math.round((planet.radius * 1.05) / 2);
  const geo = new IcosahedronGeometry(1, detail);
  const pos = geo.getAttribute('position') as BufferAttribute;
  const colours = new Float32Array(pos.count * 3);
  const v = new Vector3();
  const centroid = new Vector3();
  const c = new Color();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    planet.surfacePoint(v, v);
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  // one colour per face so facets stay crisp
  for (let f = 0; f < pos.count; f += 3) {
    centroid.set(0, 0, 0);
    for (let k = 0; k < 3; k++) centroid.add(v.fromBufferAttribute(pos, f + k));
    centroid.normalize();
    const n = valueNoise3(centroid.x * 40, centroid.y * 40, centroid.z * 40, 17) * 0.5 + 0.5;
    c.copy(DUST).lerp(DUST_DARK, n * 0.7).lerp(ROCK, planet.rockiness(centroid));
    for (let k = 0; k < 3; k++) c.toArray(colours, (f + k) * 3);
  }

  geo.setAttribute('color', new BufferAttribute(colours, 3));
  geo.computeVertexNormals();

  const mat = new MeshStandardNodeMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 });
  const mesh = new Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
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
