import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { Planet, randomDir } from './planet';
import { BARE_GRIP, ROOTED_GRIP } from './traction';

describe('Planet', () => {
  const planet = new Planet(1);

  it('keeps the ground close to the nominal radius', () => {
    const rng = new Rng(2);
    for (let i = 0; i < 500; i++) {
      const r = planet.surfaceRadius(randomDir(rng));
      expect(Math.abs(r - planet.radius)).toBeLessThan(24);
    }
  });

  it('has ground normals that point outwards', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 200; i++) {
      const dir = randomDir(rng);
      // the basin's walls are the steepest ground, at about 70°
      expect(planet.surfaceNormal(dir).dot(dir)).toBeGreaterThan(0.2);
    }
  });

  it('finds the same flat spawn spot for the same seed', () => {
    const near = new Vector3(0, 0, 1);
    expect(planet.flatSpot(near, new Rng(5)).equals(planet.flatSpot(near, new Rng(5)))).toBe(true);
  });

  it('sinks the basin floor well below the ground round it', () => {
    const { center, lab } = planet.basin;
    expect(planet.surfaceRadius(lab.dir) - planet.surfaceRadius(center)).toBeGreaterThan(12);
    expect(planet.onFloor(center)).toBe(true);
    expect(planet.onFloor(lab.dir)).toBe(false);
  });

  it('rings the basin with walls too steep to climb, except up the landslide', () => {
    const { center, slide } = planet.basin;
    const at = (toward: Vector3, metres: number): Vector3 =>
      center.clone().multiplyScalar(Math.cos(metres / planet.radius)).addScaledVector(toward, Math.sin(metres / planet.radius)).normalize();
    const steepest = (toward: Vector3): number => {
      let max = 0;
      for (let m = 0; m < 68; m += 0.5) max = Math.max(max, planet.grade(at(toward, m)));
      return max;
    };
    for (const angle of [1, 2, 3, 4, 5]) {
      expect(steepest(slide.clone().applyAxisAngle(center, angle))).toBeGreaterThan(ROOTED_GRIP * 1.5);
    }
    const up = steepest(slide);
    expect(up).toBeGreaterThan(BARE_GRIP);
    expect(up).toBeLessThan(ROOTED_GRIP * 0.9);
    expect(planet.loose(at(slide, 40))).toBe(true);
  });

  it('keeps rocks off the walls and the landslide', () => {
    for (const r of planet.rocks) expect(!planet.inBasin(r.dir) || planet.onFloor(r.dir)).toBe(true);
  });

  it('raycasts onto the ground from above', () => {
    const origin = new Vector3(0, 0, 400);
    const hit = planet.raycast(origin, new Vector3(0, 0, -1));
    expect(hit).not.toBeNull();
    const r = hit!.length();
    expect(Math.abs(r - planet.surfaceRadius(hit!.clone().normalize()))).toBeLessThan(0.01);
    expect(planet.raycast(origin, new Vector3(0, 1, 0))).toBeNull();
  });
});
