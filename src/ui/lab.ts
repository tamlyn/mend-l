import type { Ecosystem } from '../sim/ecosystem';
import { CROSS_RANGE, encodeGenome, type Genome } from '../sim/genome';
import { CHAMBER_TIME, type Experiment } from '../sim/lab';
import type { Seed } from '../sim/library';
import { el } from './dom';
import { SHOWN_TRAITS, leafColor, petalColor } from './traits';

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

/**
 * The genome lab's screen, down the side so the beds stay in view. It shows
 * what's growing on the beds. At the lab it's also a bench for planting a
 * seed on a bed with pollen, showing what the cross can make first.
 * Anywhere else it shows the genome bank, every genome the robot has
 * scanned, for comparing plants.
 */
export class LabPanel {
  private readonly screen = el('div', 'lab-screen');
  private readonly beds = el('div', 'beds');
  private atBench = false;
  private seed: Seed | null = null;
  private pollen: Seed | null = null;
  private message: string | null = null;
  /** what the beds showed when they were last drawn, so they're redrawn only when that changes */
  private shown: (Experiment | 'ripe' | null)[] = [];

  constructor(
    private readonly eco: Ecosystem,
    private readonly bench: Bench,
    private readonly onClose: () => void,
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
    this.render();
    this.screen.hidden = false;
  }

  close(): void {
    this.screen.hidden = true;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  /** call each frame while open, to keep up with the beds */
  update(): void {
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
    const head = el('div', 'head');
    head.append(el('h2', '', 'Genome lab'), close);
    this.renderBeds();
    const panel = el('div', 'panel');
    panel.append(head, section('Beds', this.beds));
    if (this.atBench) panel.append(...this.renderBench());
    else panel.append(el('p', 'note', 'Bring seeds and pollen to the lab to cross them.'));
    panel.append(...this.renderBank());
    this.screen.replaceChildren(panel);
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
      el('p', 'intro', "Plant a seed on a bed and its flowers are dusted with the pollen you pick. The lab's grow ray has it in seed within seconds. The hybrids take their body plan from the seed parent, and land somewhere between the two parents in everything else."),
      section('Seed parent', seeds.length ? table(seeds, this.label, true) : el('p', 'note', 'No seeds. Harvest some, or wait for a pod.')),
      section('Pollen parent', pollen.length ? table(pollen, this.label) : el('p', 'note', 'The canister is empty. Click flowers out in the garden to collect their pollen.')),
    ];
    const { seed, pollen: p } = this;
    if (seed && p) out.push(section('What the cross can make', preview(seed, p, this.label)));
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
        const key = encodeGenome(genome).join(',');
        const row = seen.get(key);
        if (row) {
          row.count = (row.count ?? 1) + 1;
          continue;
        }
        const seed = { species: species.id, genome };
        const selected = this.seed !== null && this.seed.species === species.id && encodeGenome(this.seed.genome).join(',') === key;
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
    return [
      el('h3', '', `Genome bank · ${bank.length} scanned`),
      bank.length
        ? table(bank.map((seed) => ({ seed })), this.label)
        : el('p', 'note', 'Point at a plant out in the garden and hold F to scan its genome.'),
    ];
  }

  private nameOf(species: number): string {
    return this.eco.taxonomy.species[species]?.name ?? 'Unknown';
  }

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
  header.append(el('span', ''), el('span', '', 'Species'), el('span', ''), ...SHOWN_TRAITS.map((c) => el('span', '', c.label)));
  t.append(header);
  for (const r of rows) {
    const row = el(r.pick ? 'button' : 'div', r.selected ? 'row selected' : 'row');
    row.append(swatches(r.seed.genome), label(r.seed), el('span', 'count', counts ? `×${r.count ?? 1}` : ''));
    for (const c of SHOWN_TRAITS) row.append(bar(0, r.seed.genome[c.trait], c.text(r.seed.genome)));
    if (r.pick) row.addEventListener('click', r.pick);
    t.append(row);
  }
  return t;
}

/** the two parents, and where each trait of their hybrids can land between them */
function preview(seed: Seed, pollen: Seed, label: (seed: Seed) => HTMLElement): HTMLElement {
  const t = table([{ seed }, { seed: pollen }], label);
  const row = el('div', 'row hybrid');
  row.append(el('span', ''), el('span', 'name', 'Hybrid seeds'), el('span', ''));
  for (const c of SHOWN_TRAITS) {
    const a = seed.genome[c.trait];
    const b = pollen.genome[c.trait];
    const ends = CROSS_RANGE.map((k) => a + (b - a) * k);
    row.append(bar(Math.min(...ends), Math.max(...ends), `${c.text(seed.genome)} to ${c.text(pollen.genome)}`));
  }
  t.append(row);
  return t;
}

function bar(from: number, to: number, title: string): HTMLElement {
  const b = el('span', 'bar');
  const fill = el('span', 'fill');
  fill.style.left = `${from * 100}%`;
  // a sliver, so a range between near-identical parents still shows
  fill.style.width = `max(3px, ${(to - from) * 100}%)`;
  b.title = title;
  b.append(fill);
  return b;
}

function swatches(g: Genome): HTMLElement {
  const s = el('span', 'swatches');
  const leaf = el('span', 'swatch');
  leaf.style.background = leafColor(g);
  const petal = el('span', 'swatch');
  petal.style.background = petalColor(g);
  s.append(leaf, petal);
  return s;
}
