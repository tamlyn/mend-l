import { ClampToEdgeWrapping, DataTexture, LinearFilter, RedFormat, RepeatWrapping, UnsignedByteType, Vector3 } from 'three';
import type { Node } from 'three/webgpu';
import { dot, equirectUV, mix, normalize, positionWorld, smoothstep, texture, uniform } from 'three/tsl';

/** unit vector towards the sun, kept up to date by the sky */
export const sunDirection = uniform(new Vector3(0, 1, 0));

/** texels round the equator of the wildness map, and from pole to pole */
export const WILD_MAP_WIDTH = 256;
export const WILD_MAP_HEIGHT = 128;

/**
 * Local wildness over the whole planet, from 0 to 1, as an equirectangular
 * map indexed by direction from the planet's centre (see `equirectUV`).
 * `LifeMap` fills it in.
 */
export const wildMap = new DataTexture(
  new Uint8Array(WILD_MAP_WIDTH * WILD_MAP_HEIGHT),
  WILD_MAP_WIDTH,
  WILD_MAP_HEIGHT,
  RedFormat,
  UnsignedByteType,
);
wildMap.wrapS = RepeatWrapping;
wildMap.wrapT = ClampToEdgeWrapping;
wildMap.magFilter = wildMap.minFilter = LinearFilter;
wildMap.generateMipmaps = false;

/** when `forceWild` is 1, everywhere looks as wild as `forcedWildness`, for testing */
export const forceWild = uniform(0);
export const forcedWildness = uniform(0);

/** how wild the planet is in direction `dir` from its centre, from 0 to 1 */
export function wildnessToward(dir: Node<'vec3'>): Node<'float'> {
  const mapped = texture(wildMap, equirectUV(normalize(dir))).r;
  return mix(mapped, forcedWildness, forceWild);
}

/** how wild the planet is at the fragment being shaded; drives bioluminescence */
export function wildnessHere(): Node<'float'> {
  return wildnessToward(positionWorld);
}

/**
 * Sine of the sun's angle above the local horizon at the fragment being
 * shaded. The planet sits at the origin, so a fragment's position is also its
 * local up.
 */
export function sunElevationHere() {
  return dot(normalize(positionWorld), sunDirection);
}

/** 0 in daylight, 1 at night, for the fragment being shaded */
export function nightHere() {
  return smoothstep(0.1, -0.2, sunElevationHere());
}
