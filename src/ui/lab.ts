import type { Ecosystem } from '../sim/ecosystem';
import { DOMINANT, GENES_OF, RECESSIVE, encodeGenome, odds, type Allele, type Genome, type Outcome } from '../sim/genome';
import { CHAMBER_TIME, type Experiment } from '../sim/lab';
import type { Seed } from '../sim/library';
import { el } from './dom';
import { PRIMER } from './primer';
import { GENE_ROWS, SHOWN_TRAITS, hueColor, leafColor, petalColor, type TraitColumn } from './traits';

/** what the robot brings to the bench */
export interface Bench {
  readonly pollen: readonly Seed[];
  /** plants a seed from the library on a bed, to be dusted with pollen from the canister */
  cross(seed: Seed, pollen: Seed): boolean;
  /** takes a ripe bed's seeds */
  collect(bed: number): Seed[];
}

interface Row {
  seed: Seed;
  count?: number;
  selected?: boolean;
  pick?: () => void;
}

/** remembers that the player has read the primer, for every planet */
const PRIMER_READ = 'space-garden:primer';
/** columns in the odds histograms */
const BINS = 20;

/**
 * The genome lab's screen, down the side so the beds stay in view. It shows
 * what's growing on the beds. At the lab it's also a bench for planting a
 * seed on a bed with pollen, showing both parents' genes and the odds of
 * what their seedlings get. Anywhere else it shows the genome bank, every
 * genome the robot has kept, with the genes of whichever is picked. Its
 * primer teaches the genetics, and opens by itself the first time.
 */
export class LabPanel {
  private readonly screen = el('div', 'lab-screen');
  private readonly beds = el('div', 'beds');
  private atBench = false;
  private seed: Seed | null = null;
  private pollen: Seed | null = null;
  /** the banked genome whose genes are shown */
  private inspected: Seed | null = null;
  private message: string | null = null;
  /** the primer's page, or null when it's closed */
  private page: number | null = null;
  /** what the beds showed when they were last drawn, so they're redrawn only when that changes */
  private shown: (Experiment | 'ripe' | null)[] = [];

  /** @param persist whether to remember that the primer has been read */
  constructor(
    private readonly eco: Ecosystem,
    private readonly bench: Bench,
    private readonly onClose: () => void,
    private readonly persist: boolean,
  ) {
    this.screen.hidden = true;
    document.body.append(this.screen);
  }

  get isOpen(): boolean {
    return !this.screen.hidden;
  }

  /** @param atBench whether the robot is at the lab, so it can use the beds */
  open(atBench: boolean): void {
    this.atBench = atBench;
    this.message = null;
    if (localStorage.getItem(PRIMER_READ) === null) this.page = 0;
    this.render();
    this.screen.hidden = false;
  }

  close(): void {
    this.screen.hidden = true;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  /** call each frame while open, to keep up with the beds */
  update(): void {
    if (this.page !== null) return;
    const now = this.eco.lab.beds.map((e) => (e?.harvest ? 'ripe' : e));
    if (now.some((e, i) => e !== this.shown[i])) this.renderBeds();
    for (const [i, e] of this.eco.lab.beds.entries()) {
      const fill = this.beds.children[i]?.querySelector<HTMLElement>('.progress .fill');
      if (e && fill) fill.style.width = `${Math.min(1, e.time / CHAMBER_TIME) * 100}%`;
    }
  }

  private render(): void {
    const close = el('button', '', 'Close');
    close.addEventListener('click', () => this.onClose());
    const primer = el('button', '', this.page === null ? 'Genetics primer' : 'Close primer');
    primer.addEventListener('click', () => this.turn(this.page === null ? 0 : null));
    const buttons = el('div', 'buttons');
    buttons.append(primer, close);
    const head = el('div', 'head');
    head.append(el('h2', '', 'Genome lab'), buttons);
    const panel = el('div', 'panel');
    panel.append(head);
    if (this.page !== null) {
      panel.append(this.renderPrimer(this.page));
      this.screen.replaceChildren(panel);
      return;
    }
    this.renderBeds();
    panel.append(section('Beds', this.beds));
    if (this.atBench) panel.append(...this.renderBench());
    else panel.append(el('p', 'note', 'Bring seeds and pollen to the lab to cross them.'));
    panel.append(...this.renderBank());
    this.screen.replaceChildren(panel);
  }

  private turn(page: number | null): void {
    if (page === null && this.persist) localStorage.setItem(PRIMER_READ, '1');
    this.page = page;
    this.render();
  }

  private renderPrimer(page: number): HTMLElement {
    const p = PRIMER[page]!;
    const out = el('div', 'primer');
    out.append(el('h3', '', `${page + 1} of ${PRIMER.length} · ${p.title}`));
    for (const text of p.body) out.append(el('p', '', text));
    if (p.legend) out.append(legend());
    const nav = el('div', 'footer');
    const back = el('button', '', 'Back');
    back.disabled = page === 0;
    back.addEventListener('click', () => this.turn(page - 1));
    const last = page === PRIMER.length - 1;
    const next = el('button', 'primary', last ? 'Done' : 'Next');
    next.addEventListener('click', () => this.turn(last ? null : page + 1));
    nav.append(back, next);
    out.append(nav);
    return out;
  }

  private renderBeds(): void {
    const { beds } = this.eco.lab;
    this.shown = beds.map((e) => (e?.harvest ? 'ripe' : e));
    this.beds.replaceChildren(
      ...beds.map((e, i) => {
        const row = el('div', 'bed');
        if (!e) {
          row.append(el('span', 'swatches'), el('span', 'note', 'Empty'));
          return row;
        }
        const name = el('span', 'name', this.nameOf(e.seed.species));
        name.append(el('small', '', `dusted with ${this.nameOf(e.pollen.species)}`));
        row.append(swatches(e.seed.genome), name);
        if (e.harvest) {
          const collect = el('button', 'primary', `Collect ${e.harvest.length} seed${e.harvest.length === 1 ? '' : 's'}`);
          collect.disabled = !this.atBench;
          collect.title = this.atBench ? '' : 'Collect them at the lab';
          collect.addEventListener('click', () => this.collect(i, e));
          row.append(collect);
        } else {
          const progress = el('span', 'progress');
          progress.append(el('span', 'fill'));
          row.append(progress);
        }
        return row;
      }),
    );
  }

  private renderBench(): HTMLElement[] {
    const seeds = this.seedRows();
    if (this.pollen && !this.bench.pollen.includes(this.pollen)) this.pollen = null;
    const pollen = this.bench.pollen.map((p) => ({ seed: p, selected: p === this.pollen, pick: () => this.pick(null, p) }));

    const out: HTMLElement[] = [
      el('p', 'intro', "Plant a seed on a bed and its flowers are dusted with the pollen you pick. The lab's grow ray has it in seed within seconds. Each seedling gets one copy of every gene from each parent, chosen at random, so pick both parents to see the odds."),
      section('Seed parent', seeds.length ? table(seeds, this.label, true) : el('p', 'note', 'No seeds. Harvest some, or wait for a pod.')),
      section('Pollen parent', pollen.length ? table(pollen, this.label) : el('p', 'note', 'The canister is empty. Click flowers out in the garden to collect their pollen.')),
    ];
    const { seed, pollen: p } = this;
    if (seed || p) out.push(section(seed && p ? 'Genes and odds' : 'Genes', genes(seed, p, this.nameOf)));
    const problem = !seed || !p ? 'Pick a seed and a pollen to see what crossing them can make.' : this.eco.lab.uncrossable(seed.genome, p.genome);
    const plant = el('button', 'primary', 'Plant on a bed');
    plant.disabled = problem !== null;
    plant.addEventListener('click', () => this.cross());
    const footer = el('div', 'footer');
    const text = this.message ?? problem ?? 'Ready. The seed and the pollen get used up.';
    footer.append(el('p', this.message ? 'result' : problem && seed && p ? 'note problem' : 'note', text), plant);
    out.push(footer);
    return out;
  }

  /** the library's seeds, with identical ones (such as a pod's) on one row */
  private seedRows(): Row[] {
    const { library } = this.eco;
    const rows: Row[] = [];
    for (const species of library.stocked) {
      const seen = new Map<string, Row>();
      for (const genome of library.seedsOf(species.id)) {
        const key = encodeGenome(genome);
        const row = seen.get(key);
        if (row) {
          row.count = (row.count ?? 1) + 1;
          continue;
        }
        const seed = { species: species.id, genome };
        const selected = this.seed !== null && this.seed.species === species.id && encodeGenome(this.seed.genome) === key;
        if (selected) this.seed = seed;
        const r: Row = { seed, count: 1, selected, pick: () => this.pick(seed, null) };
        seen.set(key, r);
        rows.push(r);
      }
    }
    if (!rows.some((r) => r.selected)) this.seed = null;
    return rows;
  }

  private pick(seed: Seed | null, pollen: Seed | null): void {
    if (seed) this.seed = seed;
    if (pollen) this.pollen = pollen;
    this.message = null;
    this.render();
  }

  private cross(): void {
    const { seed, pollen } = this;
    if (!seed || !pollen || !this.bench.cross(seed, pollen)) return;
    this.message = `Planted ${this.nameOf(seed.species)}, to be dusted with ${this.nameOf(pollen.species)}`;
    this.pollen = null;
    this.render();
  }

  private collect(bed: number, e: Experiment): void {
    const seeds = this.bench.collect(bed);
    const counts = new Map<number, number>();
    for (const s of seeds) counts.set(s.species, (counts.get(s.species) ?? 0) + 1);
    const parts = [...counts].map(([id, n]) => {
      const parents = this.eco.taxonomy.species[id]?.parents;
      const bred = parents?.[0] === e.seed.species && parents[1] === e.pollen.species;
      return `${n} ${this.nameOf(id)}${bred ? ' (new)' : ''}`;
    });
    this.message = `Collected ${parts.join(', ')}`;
    this.render();
  }

  private renderBank(): HTMLElement[] {
    const bank = this.eco.lab.bank.sort((a, b) => a.species - b.species);
    if (this.inspected && !bank.includes(this.inspected)) this.inspected = null;
    const rows = bank.map((seed) => ({
      seed,
      selected: seed === this.inspected,
      pick: () => {
        this.inspected = seed === this.inspected ? null : seed;
        this.render();
      },
    }));
    const out = [
      el('h3', '', `Genome bank · ${bank.length} kept`),
      bank.length
        ? table(rows, this.label)
        : el('p', 'note', 'Point at a plant out in the garden and press F to keep its genome here.'),
    ];
    if (this.inspected) out.push(section(`Genes of this ${this.nameOf(this.inspected.species)}`, genes(this.inspected, null, this.nameOf)));
    return out;
  }

  private readonly nameOf = (species: number): string => this.eco.taxonomy.species[species]?.name ?? 'Unknown';

  /** the species' name, and for a species bred here, what it was bred from */
  private readonly label = (seed: Seed): HTMLElement => {
    const s = this.eco.taxonomy.species[seed.species];
    const name = el('span', 'name', s?.name ?? 'Unknown');
    if (s?.parents) name.append(el('small', '', `${this.nameOf(s.parents[0])} × ${this.nameOf(s.parents[1])}`));
    return name;
  };
}

function section(title: string, body: HTMLElement): HTMLElement {
  const s = el('section', '');
  s.append(el('h3', '', title), body);
  return s;
}

/** genomes side by side, a row each, so they're easy to compare */
function table(rows: Row[], label: (seed: Seed) => HTMLElement, counts = false): HTMLElement {
  const t = el('div', 'genomes');
  const header = el('div', 'row header');
  header.append(el('span', ''), el('span', '', 'Species'), el('span', ''), ...SHOWN_TRAITS.map((c) => el('span', 'trait', c.label)));
  t.append(header);
  for (const r of rows) {
    const row = el(r.pick ? 'button' : 'div', r.selected ? 'row selected' : 'row');
    const { traits } = r.seed.genome;
    row.append(swatches(r.seed.genome), label(r.seed), el('span', 'count', counts ? `×${r.count ?? 1}` : ''));
    for (const c of SHOWN_TRAITS) row.append(bar(traits[c.trait], `${c.label}: ${c.text(traits[c.trait])}`));
    if (r.pick) row.addEventListener('click', r.pick);
    t.append(row);
  }
  return t;
}

/**
 * Each trait's genes in one or two plants, as pairs of chips, and when
 * there are two, every value their seedlings can get and the odds of each.
 */
function genes(a: Seed | null, b: Seed | null, nameOf: (species: number) => string): HTMLElement {
  const both = a && b;
  const t = el('div', both ? 'genes crossing' : 'genes');
  const header = el('div', 'gene-row header');
  header.append(el('span', ''));
  for (const s of [a, b]) if (s) header.append(el('span', '', nameOf(s.species)));
  if (both) header.append(el('span', '', 'Seedlings'));
  t.append(header);
  for (const c of GENE_ROWS) {
    const row = el('div', 'gene-row');
    row.append(el('span', 'label', c.label));
    for (const s of [a, b]) if (s) row.append(pairs(s.genome, c));
    if (both) row.append(outcomes(odds(a.genome, b.genome, c.trait), c));
    t.append(row);
  }
  t.append(legend());
  return t;
}

/** a plant's copies of each of a trait's genes, and the trait they make */
function pairs(g: Genome, c: TraitColumn): HTMLElement {
  const cell = el('span', 'pairs');
  for (const i of GENES_OF[c.trait]) {
    const pair = el('span', 'pair');
    for (const a of g.genes[i]!) pair.append(chip(a, c));
    cell.append(pair);
  }
  cell.append(el('span', 'value', c.text(g.traits[c.trait])));
  return cell;
}

function chip(a: Allele, c: TraitColumn): HTMLElement {
  const kind = a.dominance === DOMINANT ? 'dominant' : a.dominance === RECESSIVE ? 'recessive' : 'blending';
  // two letters, because blob and bulb share a first one
  const span = el('span', c.kind === 'plan' ? `chip plan ${kind}` : `chip ${kind}`, c.kind === 'plan' ? capitalize(c.text(a.value).slice(0, 2)) : '');
  span.style.setProperty('--c', c.kind === 'scale' ? scaleColor(a.value) : c.kind === 'hue' ? hueColor(a.value, c.trait) : '#d8d0e8');
  span.title = `${c.text(a.value)}, ${kind}`;
  return span;
}

/** a gene copy's value, from dim for none to bright for the most */
function scaleColor(v: number): string {
  return `hsl(${Math.round(270 - v * 225)} 70% ${Math.round(42 + v * 28)}%)`;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** the odds of each value a trait can take in the seedlings */
function outcomes(all: Outcome[], c: TraitColumn): HTMLElement {
  // values that look the same to the player count as one
  const grouped = new Map<string, Outcome>();
  for (const o of all) {
    const key = c.text(o.value);
    const g = grouped.get(key);
    if (g) g.chance += o.chance;
    else grouped.set(key, { ...o });
  }
  const list = [...grouped.values()];
  const cell = el('span', 'odds');
  if (c.kind !== 'scale') {
    for (const o of list) {
      const item = el('span', 'outcome', `${c.kind === 'plan' ? `${c.text(o.value)} ` : ''}${chance(o.chance)}`);
      if (c.kind === 'hue') {
        const dot = el('span', 'swatch');
        dot.style.background = hueColor(o.value, c.trait);
        dot.title = c.text(o.value);
        item.prepend(dot);
      }
      cell.append(item);
    }
    return cell;
  }
  const histogram = el('span', 'histogram');
  const bins = new Array<number>(BINS).fill(0);
  for (const o of all) bins[Math.min(BINS - 1, Math.floor(o.value * BINS))]! += o.chance;
  const tallest = Math.max(...bins);
  for (const [i, p] of bins.entries()) {
    const column = el('span', p > 0 ? 'column' : 'column empty');
    column.style.height = `${p > 0 ? 15 + (p / tallest) * 85 : 0}%`;
    if (p > 0) column.title = `${c.text((i + 0.5) / BINS)}: ${chance(p)}`;
    histogram.append(column);
  }
  const top = list.at(-1)!;
  const text = list.length === 1 ? `all ${c.text(top.value)}` : `best ${c.text(top.value)}, ${chance(top.chance)}`;
  cell.append(histogram, el('span', 'value', text));
  return cell;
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

function legend(): HTMLElement {
  const out = el('div', 'legend');
  const entry = (kind: string, text: string): void => {
    const c = el('span', `chip ${kind}`);
    c.style.setProperty('--c', scaleColor(0.8));
    const item = el('span', 'item');
    item.append(c, text);
    out.append(item);
  };
  entry('dominant', 'dominant: masks the other copy');
  entry('recessive', 'recessive: shows only as a pair');
  entry('blending', 'blends with the other copy');
  return out;
}

function bar(value: number, title: string): HTMLElement {
  const b = el('span', 'bar');
  const fill = el('span', 'fill');
  // a sliver, so a trait at nothing still shows
  fill.style.width = `max(3px, ${value * 100}%)`;
  b.title = title;
  b.append(fill);
  return b;
}

function swatches(g: Genome): HTMLElement {
  const s = el('span', 'swatches');
  const leaf = el('span', 'swatch');
  leaf.style.background = leafColor(g.traits);
  const petal = el('span', 'swatch');
  petal.style.background = petalColor(g.traits);
  s.append(leaf, petal);
  return s;
}
