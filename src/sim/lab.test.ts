import { describe, expect, it } from 'vitest';
import { Rng } from '../core/Seed';
import { CATALOGUE } from './catalogue';
import { seedsPerHead } from './garden';
import { bodyPlan, compatible, decodeGenome, encodeGenome, genome } from './genome';
import { Lab } from './lab';
import { SeedLibrary } from './library';
import { Taxonomy } from './species';

const starter = CATALOGUE[0]!;
const violet = CATALOGUE[1]!;

function fresh(): { lab: Lab; library: SeedLibrary; taxonomy: Taxonomy } {
  const taxonomy = new Taxonomy();
  const library = new SeedLibrary(taxonomy);
  const lab = new Lab(taxonomy, library, new Rng(1));
  taxonomy.register(starter.name, starter.genome);
  taxonomy.register(violet.name, violet.genome);
  return { lab, library, taxonomy };
}

describe('Lab', () => {
  it('remembers scanned genomes, even after a save', () => {
    const { lab } = fresh();
    lab.scan({ species: 0, genome: starter.genome });
    expect(lab.isScanned(starter.genome)).toBe(true);
    expect(lab.isScanned(violet.genome)).toBe(false);
    expect(lab.isScanned(decodeGenome(encodeGenome(starter.genome)))).toBe(true);

    const other = fresh().lab;
    other.load(lab.save());
    expect(other.bank).toHaveLength(1);
    expect(other.isScanned(starter.genome)).toBe(true);
  });

  it('crosses a seed with pollen into a pouchful of hybrids', () => {
    const { lab, library, taxonomy } = fresh();
    expect(compatible(starter.genome, violet.genome)).toBe(true);
    const seed = { species: 0, genome: starter.genome };
    library.add(seed, 2);
    const out = lab.cross(seed, { species: 1, genome: violet.genome });
    expect(out).toHaveLength(seedsPerHead(starter.genome));
    expect(library.count(0)).toBe(1 + out.filter((s) => s.species === 0).length);
    for (const s of out) expect(bodyPlan(s.genome)).toBe(bodyPlan(starter.genome));
    const bred = taxonomy.species.slice(2);
    expect(bred.length).toBeGreaterThan(0);
    for (const s of bred) expect(s.parents).toEqual([0, 1]);
  });

  it('needs the seed to be in the library', () => {
    const { lab } = fresh();
    expect(lab.cross({ species: 0, genome: starter.genome }, { species: 1, genome: violet.genome })).toEqual([]);
  });

  it('refuses plants too different to cross', () => {
    const { lab, library } = fresh();
    const far = genome({ form: 0.99, height: 1, foliageHue: 0.5, flowerHue: 0.5, growthRate: 0, nectar: 0 });
    const seed = { species: 0, genome: starter.genome };
    library.add(seed);
    expect(lab.uncrossable(starter.genome, far)).not.toBeNull();
    expect(lab.cross(seed, { species: 0, genome: far })).toEqual([]);
    expect(library.count(0)).toBe(1);
  });
});
