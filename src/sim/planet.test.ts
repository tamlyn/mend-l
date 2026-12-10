import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { Planet, randomDir } from './planet';

describe('Planet', () => {
  const planet = new Planet(1);

  it('keeps the ground close to the nominal radius', () => {
    const rng = new Rng(2);
    for (let i = 0; i < 500; i++) {
      const r = planet.surfaceRadius(randomDir(rng));
      expect(Math.abs(r - planet.radius)).toBeLessThan(10);
    }
  });

  it('has ground normals that point outwards', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 200; i++) {
      const dir = randomDir(rng);
      expect(planet.surfaceNormal(dir).dot(dir)).toBeGreaterThan(0.3);
    }
  });

  it('finds the same flat spawn spot for the same seed', () => {
    const near = new Vector3(0, 0, 1);
    expect(planet.flatSpot(near, new Rng(5)).equals(planet.flatSpot(near, new Rng(5)))).toBe(true);
  });

  it('raycasts onto the ground from above', () => {
    const origin = new Vector3(0, 0, 200);
    const hit = planet.raycast(origin, new Vector3(0, 0, -1));
    expect(hit).not.toBeNull();
    const r = hit!.length();
    expect(Math.abs(r - planet.surfaceRadius(hit!.clone().normalize()))).toBeLessThan(0.01);
    expect(planet.raycast(origin, new Vector3(0, 1, 0))).toBeNull();
  });
});
