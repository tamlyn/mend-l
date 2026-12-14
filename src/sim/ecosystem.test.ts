import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { Ecosystem } from './ecosystem';
import { tangentOf } from './planet';
import { grip } from './traction';

/** a mixed patch left to grow until animals have arrived */
function grown(): Ecosystem {
  const eco = new Ecosystem(1, 5);
  eco.stockStarter();
  const rng = new Rng(3);
  const spot = eco.planet.flatSpot(eco.planet.basin.center, new Rng(1));
  const t1 = tangentOf(spot, new Vector3());
  const t2 = new Vector3().crossVectors(spot, t1);
  for (const c of CATALOGUE) eco.taxonomy.register(c.name, c.genome);
  for (let i = 0; i < 200; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = (Math.sqrt(rng.float()) * 10) / eco.planet.radius;
    const dir = spot.clone().addScaledVector(t1, Math.cos(a) * d).addScaledVector(t2, Math.sin(a) * d).normalize();
    const s = eco.taxonomy.species[i % 4]!;
    const p = eco.garden.plant({ species: s.id, genome: s.genome }, dir);
    if (p) p.growth = 1;
  }
  for (let t = 0; t < 300; t += 0.5) eco.update(0.5, spot);
  return eco;
}

describe('Ecosystem', () => {
  it('comes back from a save as it was', () => {
    const eco = grown();
    expect(eco.fauna.moths.length + eco.fauna.hoppers.length).toBeGreaterThan(0);
    const saved = JSON.parse(JSON.stringify(eco.save()));
    const loaded = new Ecosystem(1);
    loaded.load(saved);

    expect(loaded.garden.plants.length).toBe(eco.garden.plants.length);
    expect(loaded.taxonomy.species.map((s) => s.name)).toEqual(eco.taxonomy.species.map((s) => s.name));
    expect(loaded.library.count(0)).toBe(eco.library.count(0));
    expect(loaded.fauna.moths.length).toBe(eco.fauna.moths.length);
    expect(loaded.fauna.hoppers.length).toBe(eco.fauna.hoppers.length);
    expect(loaded.pods.pods.length).toBe(eco.pods.pods.length);
    expect(loaded.chapter).toBe(eco.chapter);
    expect(loaded.life.coverage).toBe(eco.life.coverage);
    expect(loaded.wildness.score).toBeCloseTo(eco.wildness.score, 3);
    const p = eco.garden.plants[17]!;
    const q = loaded.garden.plants[17]!;
    expect(q.phase).toBe(p.phase);
    expect(q.growth).toBe(p.growth);
    expect(q.position.distanceTo(p.position)).toBeLessThan(0.01);
    expect(q.genome.traits).toEqual(p.genome.traits);
    expect(q.health).toBe(p.health);
  });

  it('carries on growing after loading', () => {
    const loaded = new Ecosystem(1);
    loaded.load(JSON.parse(JSON.stringify(grown().save())));
    const before = loaded.garden.plants.length;
    for (let t = 0; t < 300; t += 0.5) loaded.update(0.5, loaded.garden.plants[0]!.dir);
    expect(loaded.garden.plants.length).toBeGreaterThan(before);
  });

  it('moves on to the second chapter when the robot reaches the lab', () => {
    const eco = new Ecosystem(1);
    expect(eco.update(0.5, eco.planet.basin.spawn)).not.toContain('lab');
    expect(eco.chapter).toBe(1);
    expect(eco.update(0.5, eco.planet.basin.lab.dir)).toContain('lab');
    expect(eco.chapter).toBe(2);
    expect(eco.update(0.5, eco.planet.basin.lab.dir)).not.toContain('lab');
  });

  it('only lets the robot climb the landslide once plants have bound it', () => {
    const eco = new Ecosystem(1);
    const { planet, life } = eco;
    const { center, slide } = planet.basin;
    // the steepest point up the middle of the landslide
    let steepest = center;
    for (let m = 0; m < 32; m += 0.5) {
      const dir = center.clone().multiplyScalar(Math.cos(m / 50)).addScaledVector(slide, Math.sin(m / 50)).normalize();
      if (planet.grade(dir) > planet.grade(steepest)) steepest = dir;
    }
    expect(grip(planet, life, planet.basin.spawn.clone().negate())).toBe(Infinity);
    expect(grip(planet, life, steepest)).toBeLessThan(planet.grade(steepest));
    const species = eco.taxonomy.species[0]!;
    const p = eco.garden.plant({ species: species.id, genome: species.genome }, steepest);
    expect(p).not.toBeNull();
    p!.growth = 1;
    for (let t = 0; t < 60; t += 1) eco.update(1, center);
    expect(grip(planet, life, steepest)).toBeGreaterThan(planet.grade(steepest));
  });
});
