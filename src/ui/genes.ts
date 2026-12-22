import { BODY_PLANS, DOMINANT, GENES_OF, RECESSIVE, expressGene, odds, type Allele, type Gene, type Genome, type Outcome, type Trait } from '../sim/genome';
import { el } from './dom';
import { portrait } from './portrait';
import { hueColor, type TraitColumn } from './traits';

/** columns in the odds histograms */
const BINS = 16;
const SVG = 'http://www.w3.org/2000/svg';
/** the two halves of a gem, each as its upper and lower facets */
const HALVES = {
  left: ['12,1 1,12 12,12', '1,12 12,25 12,12'],
  right: ['14,1 25,12 14,12', '25,12 14,25 14,12'],
} as const;
const OUTLINES = { left: '12,1 1,12 12,25', right: '14,1 25,12 14,25' } as const;
/** a colour for each body plan's genes, which have none of their own */
const PLAN_COLORS = ['#48c8a0', '#8a8cf0', '#f08a5a', '#f2c84c'];

export type Side = keyof typeof HALVES;

/**
 * A gene as a gem cut from two halves, one copy each: the left from the
 * seed parent, the right from the pollen parent. A copy that masks the
 * other has a bright edge, and one that hides is hollow.
 */
export function gem(gene: Gene, c: TraitColumn): SVGSVGElement {
  return svg([half(gene[0], 'left', c), half(gene[1], 'right', c)], `${describe(gene[0], c)} + ${describe(gene[1], c)}`);
}

/** one copy on its own, as a parent hands it on */
export function halfGem(a: Allele, side: Side, c: TraitColumn): SVGSVGElement {
  return svg([half(a, side, c)], describe(a, c));
}

/** a plant's gems for each of a trait's genes */
export function gems(g: Genome, c: TraitColumn): HTMLElement {
  const out = el('span', 'gems');
  for (const i of GENES_OF[c.trait]) out.append(gem(g.genes[i]!, c));
  return out;
}

function svg(halves: SVGElement[], title: string): SVGSVGElement {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 26 26');
  s.setAttribute('class', 'gem');
  const t = document.createElementNS(SVG, 'title');
  t.textContent = title;
  s.append(t, ...halves);
  return s;
}

function half(a: Allele, side: Side, c: TraitColumn): SVGElement {
  const g = document.createElementNS(SVG, 'g');
  const color = alleleColor(a, c);
  const hidden = a.dominance === RECESSIVE;
  for (const [i, points] of HALVES[side].entries()) {
    const p = polygon(points);
    p.setAttribute('fill', i ? `color-mix(in srgb, ${color}, #000 28%)` : color);
    p.setAttribute('fill-opacity', hidden ? '0.12' : '1');
    g.append(p);
  }
  const edge = polygon(OUTLINES[side]);
  edge.setAttribute('fill', 'none');
  if (hidden) edge.setAttribute('stroke', color);
  else if (a.dominance === DOMINANT) edge.setAttribute('stroke', '#fff');
  edge.setAttribute('stroke-width', '1.6');
  edge.setAttribute('stroke-linejoin', 'round');
  g.append(edge);
  return g;
}

function polygon(points: string): SVGElement {
  const p = document.createElementNS(SVG, 'polygon');
  p.setAttribute('points', points);
  return p;
}

function alleleColor(a: Allele, c: TraitColumn): string {
  if (c.kind === 'hue') return hueColor(a.value, c.trait);
  if (c.kind === 'plan') return PLAN_COLORS[Math.min(BODY_PLANS.length - 1, Math.floor(a.value * BODY_PLANS.length))]!;
  // from dim for none to bright for the most
  return `hsl(${Math.round(270 - a.value * 225)} 75% ${Math.round(54 + a.value * 14)}%)`;
}

function describe(a: Allele, c: TraitColumn): string {
  const how = a.dominance === DOMINANT ? 'shows over the other' : a.dominance === RECESSIVE ? 'hides behind the other' : 'blends';
  return `${c.text(a.value)} (${how})`;
}

/**
 * Everything two parents can make for one trait. For a trait set by one
 * gene, it's a square: the halves each parent can hand on along two sides,
 * and a picture of the seedling each pairing makes. For one set by several
 * it's a small square of gems for each gene, and the odds of where their
 * sum lands.
 */
export function crossing(seed: Genome, pollen: Genome, c: TraitColumn): HTMLElement {
  const loci = GENES_OF[c.trait];
  const out = el('div', loci.length === 1 ? 'crossing single' : 'crossing several');
  const squares = el('div', 'squares');
  for (const i of loci) {
    squares.append(square(seed.genes[i]!, pollen.genes[i]!, c, loci.length === 1 ? seed : null));
  }
  out.append(squares);
  const all = distinct(odds(seed, pollen, c.trait), c);
  if (loci.length === 1) {
    const tally = el('div', 'tally');
    for (const o of all) {
      const item = el('span', 'outcome', `${chance(o.chance)} `);
      item.append(el('b', '', c.text(o.value)));
      tally.append(item);
    }
    out.append(tally);
  } else out.append(histogram(seed, pollen, c, all));
  return out;
}

/** @param plant whose other traits the pictures borrow; null shows only gems */
function square(a: Gene, b: Gene, c: TraitColumn, plant: Genome | null): HTMLElement {
  const grid = el('div', 'square');
  const tops = b.map((x) => {
    const h = el('div', 'handed top');
    h.append(halfGem(x, 'right', c));
    return h;
  });
  grid.append(el('div', ''), ...tops);
  for (const [row, x] of a.entries()) {
    const side = el('div', 'handed side');
    side.append(halfGem(x, 'left', c));
    grid.append(side);
    for (const [col, y] of b.entries()) {
      const gene: Gene = [x, y];
      const value = expressGene(c.trait, gene);
      const cell = el('div', 'cell');
      cell.style.setProperty('--n', String(row * 2 + col));
      cell.title = c.text(value);
      if (plant) cell.append(portrait({ ...plant.traits, [c.trait]: value }));
      if (plant && c.kind === 'scale') cell.append(meter(value));
      cell.append(gem(gene, c));
      // shows whose halves went into it
      const light = (on: boolean): void => {
        for (const h of [side, tops[col]!]) h.classList.toggle('lit', on);
      };
      cell.addEventListener('pointerenter', () => light(true));
      cell.addEventListener('pointerleave', () => light(false));
      grid.append(cell);
    }
  }
  return grid;
}

/** how likely each value is, against what each parent has */
function histogram(seed: Genome, pollen: Genome, c: TraitColumn, all: Outcome[]): HTMLElement {
  const bins = new Array<number>(BINS).fill(0);
  for (const o of all) bins[Math.min(BINS - 1, Math.floor(o.value * BINS))]! += o.chance;
  const tallest = Math.max(...bins);
  const chart = el('div', 'histogram');
  for (const [i, p] of bins.entries()) {
    const column = el('span', p > 0 ? 'column' : 'column none');
    column.style.height = p > 0 ? `${12 + (p / tallest) * 88}%` : '0';
    if (p > 0) column.title = `${c.text((i + 0.5) / BINS)}: ${chance(p)}`;
    chart.append(column);
  }
  for (const [g, side] of [[seed, 'left'], [pollen, 'right']] as const) {
    const mark = el('span', `mark ${side}`);
    mark.style.left = `${g.traits[c.trait] * 100}%`;
    mark.title = `${side === 'left' ? 'Seed' : 'Pollen'} parent: ${c.text(g.traits[c.trait])}`;
    chart.append(mark);
  }
  const top = all.at(-1)!;
  const tally = el('div', 'tally');
  const item = el('span', 'outcome', all.length === 1 ? 'all ' : `${chance(top.chance)} reach `);
  item.append(el('b', '', c.text(top.value)));
  tally.append(item);
  const out = el('div', 'odds');
  out.append(chart, tally);
  return out;
}

/** values that look the same to the player count as one */
export function distinct(all: Outcome[], c: TraitColumn): Outcome[] {
  const grouped = new Map<string, Outcome>();
  for (const o of all) {
    const key = c.text(o.value);
    const g = grouped.get(key);
    if (g) g.chance += o.chance;
    else grouped.set(key, { ...o });
  }
  return [...grouped.values()];
}

/** the values seedlings of these two can show for a trait */
export function results(a: Genome, b: Genome, c: TraitColumn): Outcome[] {
  return distinct(odds(a, b, c.trait), c);
}

/** whether one of a plant's copies of a trait's gene is masked by the other */
export function hides(g: Genome, trait: Trait): boolean {
  return GENES_OF[trait].some((i) => {
    const [a, b] = g.genes[i]!;
    return a.dominance !== b.dominance && a.value !== b.value;
  });
}

/** a chance as the fraction of seedlings it would be, such as "3 in 16" */
function chance(p: number): string {
  if (p > 0.999) return 'all';
  // every chance here is a whole number of 64ths: three genes, four ways each
  let n = Math.round(p * 64);
  let d = 64;
  while (n % 2 === 0 && d > 1) {
    n /= 2;
    d /= 2;
  }
  return `${n} in ${d}`;
}

export function meter(value: number): HTMLElement {
  const m = el('span', 'meter');
  const fill = el('span', 'fill');
  // a sliver, so a trait at nothing still shows
  fill.style.width = `max(3px, ${value * 100}%)`;
  m.append(fill);
  return m;
}
