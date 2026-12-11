import { genome, type Genome } from './genome';

export interface CatalogueSpecies {
  name: string;
  genome: Genome;
}

const form = { blob: 0.125, spire: 0.375, fan: 0.625, bulb: 0.875 };

/**
 * Hand-picked species: the first is what you start with, and the rest
 * arrive by comet, roughly in this order. The first to arrive can cross
 * with the starter.
 */
export const CATALOGUE: CatalogueSpecies[] = [
  {
    name: 'Tuftling',
    genome: genome({
      form: form.blob, height: 0.15, girth: 0.4, branching: 0.4, canopy: 0.6,
      foliageHue: 0.47, accentHue: 0.95, flowerHue: 0.02, flowerSize: 0.5,
      nectar: 0.4, growthRate: 0.65, spread: 0.4, seedCount: 0.4, glow: 0.2,
    }),
  },
  {
    name: 'Violet spire',
    genome: genome({
      form: form.spire, height: 0.7, girth: 0.3, branching: 0.6, canopy: 0.5,
      foliageHue: 0.74, accentHue: 0.88, flowerHue: 0.92, flowerSize: 0.3,
      nectar: 0.5, growthRate: 0.5, spread: 0.4, seedCount: 0.5, glow: 0.4,
    }),
  },
  {
    name: 'Coral fan',
    genome: genome({
      form: form.fan, height: 0.3, girth: 0.3, branching: 0.6, canopy: 0.5,
      foliageHue: 0.02, accentHue: 0.5, flowerHue: 0.14, flowerSize: 0.6,
      nectar: 0.7, growthRate: 0.55, spread: 0.45, seedCount: 0.45, glow: 0.3,
    }),
  },
  {
    name: 'Pip gourd',
    genome: genome({
      form: form.bulb, height: 0.35, girth: 0.6, branching: 0.5, canopy: 0.5,
      foliageHue: 0.9, accentHue: 0.48, flowerHue: 0.55, flowerSize: 0.4,
      nectar: 0.3, growthRate: 0.5, spread: 0.5, seedCount: 0.5, glow: 0.6,
    }),
  },
  {
    name: 'Puff tree',
    genome: genome({
      form: form.blob, height: 0.85, girth: 0.7, branching: 0.8, canopy: 0.8,
      foliageHue: 0.03, accentHue: 0.72, flowerHue: 0.8, flowerSize: 0.6,
      nectar: 0.6, growthRate: 0.4, spread: 0.4, seedCount: 0.5, glow: 0.2,
    }),
  },
  {
    name: 'Glow reed',
    genome: genome({
      form: form.fan, height: 0.55, girth: 0.2, branching: 0.9, canopy: 0.1,
      foliageHue: 0.5, accentHue: 0.6, flowerHue: 0.48, flowerSize: 0.2,
      nectar: 0.5, growthRate: 0.55, spread: 0.45, seedCount: 0.45, glow: 0.9,
    }),
  },
];
