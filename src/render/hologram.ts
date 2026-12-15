import { AdditiveBlending, Color, DoubleSide, Vector3 } from 'three';
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu';
import { abs, distance, dot, float, fract, normalFlat, normalize, positionView, positionWorld, screenCoordinate, sin, smoothstep, step, time, uniform, vec3 } from 'three/tsl';

/** the blue of Mend-L's HUD, for things as they should be */
export const HOLOGRAM_COLOR = new Color('#4fb4ff');

/**
 * Shared by every hologram: they show only within `radius` metres of
 * `origin`, with a bright band at the edge, so a scan can sweep them in, and
 * `fade` dims them all from 1 to 0.
 */
export const hologramReveal = {
  origin: uniform(new Vector3()),
  radius: uniform(1e6),
  fade: uniform(1),
};

/**
 * A see-through, glowing blue material for the desired state of things in
 * Mend-L's HUD. Its scanlines are in screen space because it's drawn on the
 * robot's visor, not in the world.
 *
 * @param positionNode for meshes placed in the shader, such as plants
 */
export function hologramMaterial(positionNode?: Node<'vec3'>): MeshBasicNodeMaterial {
  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    fog: false,
  });
  if (positionNode) mat.positionNode = positionNode;
  const facing = abs(dot(normalFlat, normalize(positionView.negate())));
  const rim = float(1).sub(facing);
  const lines = step(0.5, fract(screenCoordinate.y.div(4))).mul(0.45).add(0.55);
  const flicker = sin(time.mul(37)).mul(0.06).add(0.94);
  const { origin, radius, fade } = hologramReveal;
  const d = distance(positionWorld, origin);
  const inside = step(d, radius);
  const edge = smoothstep(radius.sub(3), radius, d).mul(inside);
  const glow = rim.mul(rim).mul(1.1).add(0.18).mul(lines).mul(flicker).add(edge.mul(2));
  mat.colorNode = vec3(HOLOGRAM_COLOR.r, HOLOGRAM_COLOR.g, HOLOGRAM_COLOR.b).mul(glow);
  mat.opacityNode = inside.mul(fade);
  return mat;
}
