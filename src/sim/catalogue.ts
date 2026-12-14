import { hashString } from '../core/Seed';
import { pureLine, type Genome, type LineOptions, type Trait } from './genome';

export interface CatalogueSpecies {
  name: string;
  genome: Genome;
}

const form = { blob: 0.125, spire: 0.375, fan: 0.625, bulb: 0.875 };

function species(name: string, traits: Partial<Record<Trait, number>>, options?: LineOptions): CatalogueSpecies {
  return { name, genome: pureLine(traits, hashString(name), options) };
}

/**
 * Hand-picked species: the first is what you start with, and the rest
 * arrive by pod in this order. The first to arrive can cross with the
 * starter. The hardy ones each carry one tolerance on an otherwise poor
 * plant, and each can be crossed with a vigorous one to bring the
 * tolerance over. Some carry a hidden recessive gene that only shows in
 * their grandchildren.
 */
export const CATALOGUE: CatalogueSpecies[] = [
  species('Tuftling', {
    form: form.blob, height: 0.15, girth: 0.4, branching: 0.4, canopy: 0.6,
    foliageHue: 0.47, accentHue: 0.95, flowerHue: 0.02, flowerSize: 0.5,
    nectar: 0.4, growthRate: 0.65, spread: 0.4, seedCount: 0.4, glow: 0.2,
  }),
  species('Violet spire', {
    form: form.spire, height: 0.7, girth: 0.3, branching: 0.6, canopy: 0.5,
    foliageHue: 0.74, accentHue: 0.88, flowerHue: 0.92, flowerSize: 0.3,
    nectar: 0.5, growthRate: 0.5, spread: 0.4, seedCount: 0.5, glow: 0.4,
  }),
  species('Rime moss', {
    form: form.blob, height: 0.05, girth: 0.45, branching: 0.3, canopy: 0.5,
    foliageHue: 0.55, accentHue: 0.9, flowerHue: 0.1, flowerSize: 0.35,
    nectar: 0.2, growthRate: 0.25, spread: 0.2, seedCount: 0.15, glow: 0.35,
    frost: 0.95,
  }),
  species('Coral fan', {
    form: form.fan, height: 0.3, girth: 0.3, branching: 0.6, canopy: 0.5,
    foliageHue: 0.02, accentHue: 0.5, flowerHue: 0.14, flowerSize: 0.6,
    nectar: 0.7, growthRate: 0.55, spread: 0.45, seedCount: 0.45, glow: 0.3,
  }, { carries: { height: 1 } }),
  species('Sand gourd', {
    form: form.bulb, height: 0.2, girth: 0.75, branching: 0.4, canopy: 0.4,
    foliageHue: 0.95, accentHue: 0.45, flowerHue: 0.5, flowerSize: 0.3,
    nectar: 0.2, growthRate: 0.2, spread: 0.25, seedCount: 0.2, glow: 0.5,
    drought: 0.9,
  }),
  species('Pip gourd', {
    form: form.bulb, height: 0.35, girth: 0.6, branching: 0.5, canopy: 0.5,
    foliageHue: 0.9, accentHue: 0.48, flowerHue: 0.55, flowerSize: 0.4,
    nectar: 0.3, growthRate: 0.5, spread: 0.5, seedCount: 0.5, glow: 0.6,
    drought: 0.3,
  }),
  species('Ember fan', {
    form: form.fan, height: 0.2, girth: 0.25, branching: 0.5, canopy: 0.35,
    foliageHue: 0.06, accentHue: 0.55, flowerHue: 0.08, flowerSize: 0.45,
    nectar: 0.4, growthRate: 0.25, spread: 0.2, seedCount: 0.2, glow: 0.2,
    heat: 0.95,
  }),
  species('Puff tree', {
    form: form.blob, height: 0.85, girth: 0.7, branching: 0.8, canopy: 0.8,
    foliageHue: 0.03, accentHue: 0.72, flowerHue: 0.8, flowerSize: 0.6,
    nectar: 0.6, growthRate: 0.4, spread: 0.4, seedCount: 0.5, glow: 0.2,
  }, { carries: { glow: 1 } }),
  species('Glow reed', {
    form: form.fan, height: 0.55, girth: 0.2, branching: 0.9, canopy: 0.1,
    foliageHue: 0.5, accentHue: 0.6, flowerHue: 0.48, flowerSize: 0.2,
    nectar: 0.5, growthRate: 0.55, spread: 0.45, seedCount: 0.45, glow: 0.9,
    altitude: 0.3,
  }),
  species('Cloud spire', {
    form: form.spire, height: 0.35, girth: 0.2, branching: 0.5, canopy: 0.35,
    foliageHue: 0.68, accentHue: 0.85, flowerHue: 0.85, flowerSize: 0.25,
    nectar: 0.3, growthRate: 0.2, spread: 0.25, seedCount: 0.2, glow: 0.45,
    altitude: 0.95,
  }),
];
