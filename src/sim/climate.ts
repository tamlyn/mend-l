import type { Vector3 } from 'three';
import { fbm3 } from '../core/NoiseJS';
import type { Tolerance, Traits } from './genome';
import { smoothstep, type Planet } from './planet';

/** what makes a place hard to grow in */
export const CONDITIONS = ['dry', 'hot', 'frost', 'thin'] as const;
export type Condition = (typeof CONDITIONS)[number];
/** how harsh each condition is somewhere, from 0 (mild) to 1 */
export type Conditions = Record<Condition, number>;

/** the trait that copes with each condition */
export const TOLERANCE_FOR: Record<Condition, Tolerance> = { dry: 'drought', hot: 'heat', frost: 'frost', thin: 'altitude' };

export const CONDITION_NAMES: Record<Condition, string> = { dry: 'Dry', hot: 'Hot', frost: 'Frost', thin: 'Thin air' };

/** what's wrong with a place for a plant that can't cope with it */
export const TOO: Record<Condition, string> = { dry: 'too dry', hot: 'too hot', frost: 'too cold', thin: 'too high' };

/**
 * The planet is mild within MILD_TO metres of the basin's centre, fading
 * over MILD_FADE, so the start and the lab never ask for more than the
 * starter can do.
 */
const MILD_TO = 95;
const MILD_FADE = 40;
/**
 * Latitudes, as the y of a unit direction, since the sun circles the y axis:
 * hottest nearer the equator than EQUATOR, fading out by TROPICS, and
 * frost from ARCTIC, at its worst by POLE.
 */
const EQUATOR = 0.12;
const TROPICS = 0.32;
const ARCTIC = 0.76;
const POLE = 0.9;
/** ground higher than this, in metres above the nominal radius, starts to be short of air */
const HIGH = 0.3;
const PEAK = 1.1;

/**
 * Where the planet is hard to grow in, as fields over its surface like the
 * ground's height, so they're cheap to look up anywhere:
 *
 * - dry: patches of desert, and the rims of craters
 * - hot: a band round the equator, and the dark rock round outcrops
 * - frost: the poles, and the floors of craters where cold air pools
 * - thin: the highest ground
 */
export class Climate {
  private readonly seed: number;

  constructor(private readonly planet: Planet) {
    this.seed = planet.seed;
  }

  at(dir: Vector3, out: Conditions = { dry: 0, hot: 0, frost: 0, thin: 0 }): Conditions {
    const { planet, seed } = this;
    const mild = 1 - smoothstep(MILD_TO, MILD_TO + MILD_FADE, planet.basinDistance(dir));
    const lat = Math.abs(dir.y);
    const crater = planet.craterAt(dir);
    const rock = planet.rockiness(dir);

    const desert = smoothstep(0.12, 0.32, fbm3(dir.x * 1.6 + 5, dir.y * 1.6, dir.z * 1.6, seed + 21, 3));
    const band = smoothstep(TROPICS, EQUATOR, lat) * smoothstep(-0.25, 0.1, fbm3(dir.x * 2.5, dir.y * 2.5 + 9, dir.z * 2.5, seed + 23, 2));
    out.dry = Math.max(desert, crater.rim * 0.6);
    out.hot = Math.max(band, smoothstep(0.1, 0.45, rock) * 0.8);
    out.frost = Math.max(smoothstep(ARCTIC, POLE, lat), crater.floor);
    out.thin = smoothstep(HIGH, PEAK, planet.elevation(dir));
    for (const c of CONDITIONS) out[c] = Math.round(out[c] * (1 - mild) * 100) / 100;
    return out;
  }
}

/**
 * How far short a plant falls of what a place asks of it: the most any
 * condition there exceeds the plant's tolerance for it, from 0 to 1.
 */
export function shortfall(t: Traits, c: Conditions): number {
  let worst = 0;
  for (const k of CONDITIONS) worst = Math.max(worst, c[k] - t[TOLERANCE_FOR[k]]);
  return worst;
}

/** the condition a plant copes with least, if it falls short of any */
export function harshest(t: Traits, c: Conditions): Condition | null {
  let worst: Condition | null = null;
  let gap = 0;
  for (const k of CONDITIONS) {
    const d = c[k] - t[TOLERANCE_FOR[k]];
    if (d > gap) {
      worst = k;
      gap = d;
    }
  }
  return worst;
}

/** how much of a harsh place a plant copes with, from 0 on mild ground to 1 */
export function mastery(t: Traits, c: Conditions): number {
  let best = 0;
  for (const k of CONDITIONS) best = Math.max(best, Math.min(c[k], t[TOLERANCE_FOR[k]]));
  return best;
}
