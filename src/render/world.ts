import { Vector3 } from 'three';
import { dot, normalize, positionWorld, smoothstep, uniform } from 'three/tsl';

/** unit vector towards the sun, kept up to date by the sky */
export const sunDirection = uniform(new Vector3(0, 1, 0));

/** how alive the planet is, from 0 to 1; drives bioluminescence and the grade */
export const wildnessLevel = uniform(0);

/**
 * 0 in daylight, 1 at night, for the fragment being shaded. The planet sits
 * at the origin, so a fragment's position is also its local up.
 */
export function nightHere() {
  return smoothstep(0.1, -0.2, dot(normalize(positionWorld), sunDirection));
}
