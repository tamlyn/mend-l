import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { Pods } from './pods';
import { Planet } from './planet';
import { Wreck } from './wreck';

const planet = new Planet(1);
const wreck = new Wreck(planet);
const home = planet.basin.spawn;

function run(p: Pods, seconds: number, confined = false): void {
  for (let t = 0; t < seconds; t += 0.5) p.update(0.5, home, confined);
}

describe('Pods', () => {
  it('drops the first pod near the robot, carrying a new species', () => {
    const p = new Pods(planet, wreck, new Rng(1), 1);
    run(p, 2);
    const first = p.pods[0]!;
    expect(first.dir.angleTo(home) * planet.radius).toBeLessThan(20);
    expect(first.payload).toMatchObject({ kind: 'seeds', name: CATALOGUE[1]!.name, discovery: true });
  });

  it('only lets landed pods be collected', () => {
    const p = new Pods(planet, wreck, new Rng(1), 1);
    run(p, 1.5);
    const { target, flight } = p.pods[0]!;
    expect(p.collect(target, 2)).toEqual([]);
    run(p, flight + 0.5);
    expect(p.collect(target, 2)).toHaveLength(1);
    expect(p.pods).toHaveLength(0);
  });

  it('keeps to the basin floor and brings only one new species while the robot is stuck there', () => {
    const p = new Pods(planet, wreck, new Rng(2), 1);
    const names = new Set<string>();
    for (let t = 0; t < 3600; t += 0.5) {
      p.update(0.5, home, true);
      for (const pod of p.collect(home, Infinity)) {
        expect(planet.onFloor(pod.dir)).toBe(true);
        if (pod.payload.kind === 'seeds') names.add(pod.payload.name);
      }
      for (const pod of p.pods) pod.age = pod.flight;
    }
    expect(names).toContain(CATALOGUE[1]!.name);
    for (const name of names) expect(CATALOGUE.slice(0, 2).map((c) => c.name)).toContain(name);
  });

  it('releases every catalogue species within an hour once the robot is out', () => {
    const p = new Pods(planet, wreck, new Rng(4), 1);
    const names = new Set<string>();
    for (let t = 0; t < 3600; t += 0.5) {
      p.update(0.5, home, false);
      for (const pod of p.pods) if (pod.payload.kind === 'seeds') names.add(pod.payload.name);
    }
    for (const species of CATALOGUE.slice(1)) expect(names).toContain(species.name);
  });
});
