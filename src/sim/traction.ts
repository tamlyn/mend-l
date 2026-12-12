import type { Vector3 } from 'three';
import type { LifeField } from './life';
import type { Planet } from './planet';

/** the steepest loose ground the robot can climb while it's bare, as rise over run */
export const BARE_GRIP = 0.25;
/** the steepest loose ground it can climb once roots have fully bound it */
export const ROOTED_GRIP = 0.85;

/**
 * The steepest grade the robot's treads can climb at `dir`. Firm ground
 * holds at any slope, but loose ground (the basin's walls and the rubble of
 * the landslide) slips unless roots bind it, so the more alive it is, the
 * steeper it can be climbed. The walls are steeper than any roots can hold.
 */
export function grip(planet: Planet, life: LifeField, dir: Vector3): number {
  if (!planet.loose(dir)) return Infinity;
  return BARE_GRIP + (ROOTED_GRIP - BARE_GRIP) * life.at(dir);
}
