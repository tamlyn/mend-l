import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { Comets } from './comets';
import { Planet } from './planet';

const planet = new Planet(1);
const home = new Vector3(0, 0, 1);

function run(c: Comets, seconds: number): void {
  for (let t = 0; t < seconds; t += 0.5) c.update(0.5, home);
}

describe('Comets', () => {
  it('drops the first comet near the robot, carrying a new species', () => {
    const c = new Comets(planet, new Rng(1), 1);
    run(c, 2);
    const first = c.comets[0]!;
    expect(first.dir.angleTo(home) * planet.radius).toBeLessThan(35);
    expect(first.payload).toMatchObject({ kind: 'seeds', name: CATALOGUE[1]!.name, discovery: true });
  });

  it('only lets landed comets be collected', () => {
    const c = new Comets(planet, new Rng(1), 1);
    run(c, 1.5);
    const { target, flight } = c.comets[0]!;
    expect(c.collect(target, 2)).toEqual([]);
    run(c, flight + 0.5);
    expect(c.collect(target, 2)).toHaveLength(1);
    expect(c.comets).toHaveLength(0);
  });

  it('releases every catalogue species within an hour', () => {
    const c = new Comets(planet, new Rng(4), 1);
    const names = new Set<string>();
    for (let t = 0; t < 3600; t += 0.5) {
      c.update(0.5, home);
      for (const comet of c.comets) if (comet.payload.kind === 'seeds') names.add(comet.payload.name);
    }
    for (const species of CATALOGUE.slice(1)) expect(names).toContain(species.name);
  });
});
