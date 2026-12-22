import { Color, Group, Matrix4, Mesh } from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import type { Rng } from '../core/Seed';
import { Facets, VIVID, patchwork, tube } from './facets';
import { PALETTE } from './shipCorridor';

const RADIUS = 0.55;
/** how high a bed's soil is above the floor, in metres */
export const BED_HEIGHT = 0.85;

/** the ship's seed beds: faceted pots on feet, with a band of light round the rim, standing at `places` */
export function buildSeedBeds(places: readonly { x: number; z: number }[], rng: Rng): Group {
  const solid = new Facets(rng);
  const glow = new Facets(rng, 0);
  const pots = patchwork([PALETTE.plate, new Color('#b89ae0'), new Color('#8ad0d8')], 1.5, 5);
  const half = Math.PI / 8;
  for (const { x, z } of places) {
    const upright = new Matrix4().makeRotationX(-Math.PI / 2).setPosition(x, 0, z);
    solid.add(tube([[0, 0.55], [0.1, 0.52]], 8), PALETTE.frame, upright);
    solid.add(tube([[0.1, 0.44], [0.48, 0.5, half], [BED_HEIGHT - 0.1, RADIUS], [BED_HEIGHT, RADIUS]], 8), pots, upright);
    solid.add(tube([[BED_HEIGHT, RADIUS * 0.88], [BED_HEIGHT + 0.015, RADIUS * 0.8, half]], 8), new Color('#5a3040'), upright);
    glow.add(tube([[BED_HEIGHT - 0.09, RADIUS * 1.03], [BED_HEIGHT - 0.045, RADIUS * 1.03]], 8), PALETTE.glow, upright);
    glow.add(tube([[0.12, 0.47], [0.15, 0.47]], 8), VIVID.magenta, upright);
  }
  const mesh = new Mesh(solid.build(), new MeshStandardNodeMaterial({ vertexColors: true, flatShading: true, roughness: 0.6 }));
  mesh.castShadow = mesh.receiveShadow = true;
  const beds = new Group();
  beds.add(mesh, new Mesh(glow.build(), new MeshBasicNodeMaterial({ vertexColors: true })));
  return beds;
}
