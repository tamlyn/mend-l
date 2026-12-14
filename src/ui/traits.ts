import { CONDITION_NAMES, CONDITIONS, TOLERANCE_FOR } from '../sim/climate';
import { seedsPerHead, spreadRadius } from '../sim/garden';
import { BODY_PLANS, heightFromTrait, type Traits, type Trait } from '../sim/genome';

export interface TraitColumn {
  label: string;
  trait: Trait;
  /** a value of the trait in the player's terms */
  text: (v: number) => string;
  /** how the lab draws the trait's genes and odds */
  kind: 'scale' | 'hue' | 'plan';
}

const percent = (v: number): string => `${Math.round(v * 100)}%`;

/** what each plant copes with, labelled as the conditions are so the two can be held side by side */
export const TOLERANCE_COLUMNS: TraitColumn[] = CONDITIONS.map((c) => ({
  label: CONDITION_NAMES[c],
  trait: TOLERANCE_FOR[c],
  text: percent,
  kind: 'scale',
}));

/** the traits the scanner shows, which are the ones that change how a plant lives */
export const SHOWN_TRAITS: TraitColumn[] = [
  { label: 'Height', trait: 'height', text: (v) => `${heightFromTrait(v).toFixed(1)} m`, kind: 'scale' },
  { label: 'Growth', trait: 'growthRate', text: percent, kind: 'scale' },
  { label: 'Spread', trait: 'spread', text: (v) => `${spreadRadius(v).toFixed(0)} m`, kind: 'scale' },
  { label: 'Seeds', trait: 'seedCount', text: (v) => `${seedsPerHead(v)} a time`, kind: 'scale' },
  { label: 'Nectar', trait: 'nectar', text: percent, kind: 'scale' },
  { label: 'Glow', trait: 'glow', text: percent, kind: 'scale' },
  ...TOLERANCE_COLUMNS,
];

/** what the lab shows genes for: how a plant looks as well as how it lives */
export const GENE_ROWS: TraitColumn[] = [
  { label: 'Shape', trait: 'form', text: (v) => BODY_PLANS[Math.min(BODY_PLANS.length - 1, Math.floor(v * BODY_PLANS.length))]!, kind: 'plan' },
  { label: 'Leaves', trait: 'foliageHue', text: hueName, kind: 'hue' },
  { label: 'Flowers', trait: 'flowerHue', text: hueName, kind: 'hue' },
  ...SHOWN_TRAITS,
];

export function petalColor(g: Traits): string {
  return hueColor(g.flowerHue, 'flowerHue');
}

export function leafColor(g: Traits): string {
  return hueColor(g.foliageHue, 'foliageHue');
}

export function hueColor(hue: number, trait: Trait): string {
  return trait === 'flowerHue' ? `hsl(${Math.round(hue * 360)} 70% 62%)` : `hsl(${Math.round(hue * 360)} 42% 50%)`;
}

const HUES = ['red', 'orange', 'yellow', 'lime', 'green', 'jade', 'teal', 'sky', 'blue', 'violet', 'purple', 'pink'];

function hueName(h: number): string {
  return HUES[Math.round(h * HUES.length) % HUES.length]!;
}
