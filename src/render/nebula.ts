import { type BufferGeometry, BackSide, Color, IcosahedronGeometry, Mesh, TetrahedronGeometry, Matrix4, Vector3, Quaternion, Euler } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { fbm3 } from '../core/NoiseJS';
import { Rng } from '../core/Seed';
import { Facets, VIVID, crumple } from './facets';

/** how finely the sky is cut into triangles */
const DETAIL = 15;
const STARS = 700;
const VOID = new Color('#1a1046');

/**
 * Deep space as the intro paints it: a sky cut into triangles, with clouds
 * of magenta, violet and teal drifting through it, and stars that are
 * little shards. It's a shell of `radius` metres round its origin. Lower
 * its material's opacity to let whatever sky is behind it show through.
 */
export function buildNebula(radius: number): Mesh<BufferGeometry, MeshBasicNodeMaterial> {
  const rng = new Rng(0x4eb1);
  const sky = new Facets(rng, 0);
  const color = new Color();
  sky.add(crumple(new IcosahedronGeometry(1, DETAIL), 0.02, rng).scale(radius, radius, radius), (p) => {
    const d = _d.copy(p).normalize();
    const cloud = fbm3(d.x * 1.7, d.y * 1.7, d.z * 1.7, 11, 4);
    const hue = fbm3(d.x * 1.3 + 7, d.y * 1.3, d.z * 1.3, 23, 2);
    const density = Math.min(1, Math.max(0, cloud * 1.6 + 0.15));
    color.copy(VIVID.violet).lerp(hue > 0 ? VIVID.magenta : VIVID.teal, Math.min(1, Math.abs(hue) * 3));
    return color.multiplyScalar(0.55).lerp(VOID, 1 - density * density).multiplyScalar(rng.range(0.75, 1.25));
  });
  const star = new Color();
  for (let i = 0; i < STARS; i++) {
    const at = new Vector3(rng.gauss(), rng.gauss(), rng.gauss()).normalize().multiplyScalar(radius * 0.97);
    const big = rng.chance(0.06);
    const size = radius * (big ? rng.range(0.0025, 0.004) : rng.range(0.0008, 0.0018));
    const turn = new Quaternion().setFromEuler(new Euler(rng.range(0, 6), rng.range(0, 6), 0));
    star.set(rng.pick(['#ffffff', '#cfe4ff', '#ffd6ee', '#a8fff0', '#ffe2b0'])).multiplyScalar(big ? 1.6 : rng.range(0.6, 1.2));
    sky.add(new TetrahedronGeometry(1), star, new Matrix4().compose(at, turn, new Vector3().setScalar(size)));
  }
  const material = new MeshBasicNodeMaterial({ vertexColors: true, side: BackSide, transparent: true, depthWrite: false, fog: false });
  const mesh = new Mesh(sky.build(), material);
  mesh.frustumCulled = false;
  // behind everything else that's see-through
  mesh.renderOrder = -1;
  return mesh;
}

const _d = new Vector3();
