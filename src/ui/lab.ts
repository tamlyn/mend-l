import type { Ecosystem } from '../sim/ecosystem';
import { CROSS_RANGE, encodeGenome, type Genome } from '../sim/genome';
import type { Seed } from '../sim/library';
import { el } from './dom';
import { SHOWN_TRAITS, leafColor, petalColor } from './traits';

/** what the robot brings to the bench */
export interface Bench {
  readonly pollen: readonly Seed[];
  /** crosses a seed from the library with pollen from the canister; returns the new seeds */
  cross(seed: Seed, pollen: Seed): Seed[];
}

interface Row {
  seed: Seed;
  count?: number;
  selected?: boolean;
  pick?: () => void;
}

/**
 * The genome lab's screen. At the lab it's a bench for crossing a seed with
 * pollen, showing what the cross can make before it's made. Anywhere else
 * it's just the genome bank, every genome the robot has scanned, for
 * comparing plants.
 */
export class LabPanel {
  private readonly screen = el('div', 'lab-screen');
  private readonly panel = el('div', 'panel');
  private atBench = false;
  private seed: Seed | null = null;
  private pollen: Seed | null = null;
  private result: string | null = null;

  constructor(
    private readonly eco: Ecosystem,
    private readonly bench: Bench,
    private readonly onClose: () => void,
  ) {
    this.screen.append(this.panel);
    this.screen.hidden = true;
    document.body.append(this.screen);
  }

  get isOpen(): boolean {
    return !this.screen.hidden;
  }

  /** @param atBench whether the robot is at the lab, so it can cross plants */
  open(atBench: boolean): void {
    this.atBench = atBench;
    this.result = null;
    this.render();
    this.screen.hidden = false;
  }

  close(): void {
    this.screen.hidden = true;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  private render(): void {
    const close = el('button', '', 'Close');
    close.addEventListener('click', () => this.onClose());
    const head = el('div', 'head');
    head.append(el('h2', '', 'Genome lab'), close);
    this.panel.replaceChildren(head, ...(this.atBench ? this.renderBench() : [el('p', 'note', 'Bring seeds and pollen to the lab to cross them.')]), ...this.renderBank());
  }

  private renderBench(): HTMLElement[] {
    const seeds = this.seedRows();
    const pollen = this.bench.pollen.map((p) => ({ seed: p, selected: p === this.pollen, pick: () => this.pick(null, p) }));
    if (this.pollen && !this.bench.pollen.includes(this.pollen)) this.pollen = null;

    const columns = el('div', 'columns');
    columns.append(
      section('Seed parent', seeds.length ? table(seeds, this.label, true) : el('p', 'note', 'No seeds. Harvest some, or wait for a pod.')),
      section('Pollen parent', pollen.length ? table(pollen, this.label) : el('p', 'note', 'The canister is empty. Click flowers out in the garden to collect their pollen.')),
    );

    const out: HTMLElement[] = [
      el('p', 'intro', 'The growth chamber grows a seed and dusts it with pollen. The hybrids take their body plan from the seed parent, and land somewhere between the two parents in everything else.'),
      columns,
    ];
    const { seed, pollen: p } = this;
    if (seed && p) out.push(section('What the cross can make', preview(seed, p, this.label)));
    const problem = !seed || !p ? 'Pick a seed and a pollen to see what crossing them can make.' : this.eco.lab.uncrossable(seed.genome, p.genome);
    const cross = el('button', 'primary', 'Cross');
    cross.disabled = problem !== null;
    cross.addEventListener('click', () => this.cross());
    const footer = el('div', 'footer');
    const message = this.result ?? problem ?? 'Ready to cross. The seed and the pollen get used up.';
    footer.append(el('p', this.result ? 'result' : problem && seed && p ? 'note problem' : 'note', message), cross);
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
    this.result = null;
    this.render();
  }

  private cross(): void {
    const { seed, pollen } = this;
    if (!seed || !pollen) return;
    const known = this.eco.taxonomy.species.length;
    const out = this.bench.cross(seed, pollen);
    const counts = new Map<number, number>();
    for (const s of out) counts.set(s.species, (counts.get(s.species) ?? 0) + 1);
    const parts = [...counts].map(([id, n]) => {
      const s = this.eco.taxonomy.species[id];
      return `${n} ${s?.name}${id >= known ? ' (new)' : ''}`;
    });
    this.result = out.length ? `Grew ${out.length} seed${out.length === 1 ? '' : 's'}: ${parts.join(', ')}` : 'The cross failed';
    this.pollen = null;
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
