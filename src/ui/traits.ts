import { seedsPerHead, spreadRadius } from '../sim/garden';
import { heightFromTrait, type Genome, type Trait } from '../sim/genome';

export interface TraitColumn {
  label: string;
  trait: Trait;
  /** the trait in the player's terms */
  text: (g: Genome) => string;
}

/** the traits a scan reveals, which are the ones that change how a plant lives */
export const SHOWN_TRAITS: TraitColumn[] = [
  { label: 'Height', trait: 'height', text: (g) => `${heightFromTrait(g.height).toFixed(1)} m` },
  { label: 'Growth', trait: 'growthRate', text: (g) => (g.growthRate < 0.33 ? 'slow' : g.growthRate < 0.66 ? 'steady' : 'fast') },
  { label: 'Spread', trait: 'spread', text: (g) => `${spreadRadius(g).toFixed(0)} m` },
  { label: 'Seeds', trait: 'seedCount', text: (g) => `${seedsPerHead(g)} a time` },
  { label: 'Nectar', trait: 'nectar', text: (g) => `${Math.round(g.nectar * 100)}%` },
  { label: 'Glow', trait: 'glow', text: (g) => `${Math.round(g.glow * 100)}%` },
];

export function petalColor(g: Genome): string {
  return `hsl(${Math.round(g.flowerHue * 360)} 70% 62%)`;
}

export function leafColor(g: Genome): string {
  return `hsl(${Math.round(g.foliageHue * 360)} 42% 50%)`;
}
