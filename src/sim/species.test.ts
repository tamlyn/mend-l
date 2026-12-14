import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { mutate, traitsOf } from './genome';
import { Taxonomy, nameFor } from './species';

describe('Taxonomy', () => {
  it('groups close genomes and founds species for distant ones', () => {
    const t = new Taxonomy();
    const tuftling = t.register('Tuftling', CATALOGUE[0]!.genome);
    expect(t.classify(mutate(CATALOGUE[0]!.genome, new Rng(1), 0.01))).toBe(tuftling);
    const other = t.classify(CATALOGUE.find((c) => c.name === 'Sand gourd')!.genome);
    expect(other).not.toBe(tuftling);
    expect(t.species).toHaveLength(2);
  });

  it('never reuses a name, including catalogue names not yet found', () => {
    const g = traitsOf({ form: 0.375, height: 0.7, foliageHue: 0.75 });
    const taken = new Set(CATALOGUE.map((c) => c.name));
    expect(taken.has('Violet spire')).toBe(true);
    const names = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const name = nameFor(g, new Set([...taken, ...names]));
      expect(names.has(name) || taken.has(name)).toBe(false);
      names.add(name);
    }
  });
});
