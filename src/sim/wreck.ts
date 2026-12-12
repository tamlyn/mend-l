import { Vector3 } from 'three';
import { tangentOf, type Planet } from './planet';

/** how far the wreck orbits from the planet's centre, in planet radii */
const ORBIT = 1.4;
/** seconds per orbit */
const PERIOD = 240;
/**
 * How steeply the orbit is tilted away from the planet view at the start, in
 * radians: a right angle would face the camera as a circle, so this flattens
 * it into an ellipse across the screen.
 */
const TILT = 0.95;
/** how far round the orbit from straight out to the side the ship broke up, in radians */
const BREAKUP_ANGLE = 0.6;

/**
 * The orbit of the seed ship that broke up over the planet. It's placed so
 * that from the planet view at the start the orbit is a flattened ring round
 * the planet, and the ship comes apart off to one side, in plenty of sky.
 * Cargo pods fall from it in the direction the debris travels.
 */
export class Wreck {
  /** distance from the planet's centre, in metres */
  readonly radius: number;
  /** radians per second */
  readonly speed = (Math.PI * 2) / PERIOD;
  /** unit vector to where the ship broke up */
  readonly breakup: Vector3;
  /** the orbit's axis */
  readonly normal: Vector3;
  /** unit direction the debris was travelling when the ship broke up */
  private readonly motion: Vector3;

  constructor(planet: Planet) {
    // The planet view at the start looks down on the basin with the landslide
    // at the top, so `side` runs across the screen and `rising` tilts up out of it.
    const { center, slide } = planet.basin;
    const side = new Vector3().crossVectors(center, slide);
    const rising = slide.clone().multiplyScalar(Math.cos(TILT)).addScaledVector(center, Math.sin(TILT));
    this.radius = planet.radius * ORBIT;
    this.breakup = side.clone().multiplyScalar(Math.cos(BREAKUP_ANGLE)).addScaledVector(rising, Math.sin(BREAKUP_ANGLE));
    this.motion = side.clone().multiplyScalar(-Math.sin(BREAKUP_ANGLE)).addScaledVector(rising, Math.cos(BREAKUP_ANGLE));
    this.normal = new Vector3().crossVectors(this.breakup, this.motion);
  }

  /** the point on the orbit `phase` radians on from the breakup, at `radius` metres from the centre */
  at(phase: number, radius: number, out: Vector3): Vector3 {
    return out
      .copy(this.breakup)
      .multiplyScalar(Math.cos(phase))
      .addScaledVector(this.motion, Math.sin(phase))
      .multiplyScalar(radius);
  }

  /** unit tangent at `dir` in the direction the debris passes over it */
  passing(dir: Vector3, out: Vector3): Vector3 {
    out.crossVectors(this.normal, dir);
    // right under the orbit's axis, any direction will do
    return out.lengthSq() > 1e-4 ? out.normalize() : tangentOf(dir, out);
  }
}
