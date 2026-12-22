import type { Ecosystem } from '../sim/ecosystem';
import type { Seed } from '../sim/library';
import { el } from './dom';
import { gems, meter } from './genes';
import { portrait } from './portrait';
import { GENE_ROWS } from './traits';

/**
 * The genome bank: a picture of every plant whose genome the robot has
 * kept, and the genes of whichever is picked.
 */
export class GenomeBank {
  readonly element = el('div', 'bank facet');
  private inspected: Seed | null = null;

  /** @param onClose adds a close button that calls it */
  constructor(
    private readonly eco: Ecosystem,
    private readonly onClose: () => void,
  ) {}

  render(): void {
    const kept = this.eco.lab.bank.sort((a, b) => a.species - b.species);
    if (!this.inspected || !kept.includes(this.inspected)) this.inspected = kept[0] ?? null;
    const close = el('button', 'btn', 'Close');
    close.addEventListener('click', this.onClose);
    const head = el('div', 'head');
    head.append(el('h2', '', 'Genome bank'), el('span', 'count', `${kept.length} kept`), close);
    this.element.replaceChildren(head);
    if (!this.inspected) {
      this.element.append(el('p', 'note', 'Point at a plant out in the garden and press F to keep its genome here.'));
      return;
    }
    const shelf = el('div', 'shelf');
    for (const seed of kept) {
      const tile = el('button', seed === this.inspected ? 'tile selected' : 'tile');
      tile.append(portrait(seed.genome.traits), el('span', 'name', this.nameOf(seed.species)));
      tile.addEventListener('click', () => {
        this.inspected = seed;
        this.render();
      });
      shelf.append(tile);
    }
    this.element.append(shelf, this.genes(this.inspected));
  }

  private genes(seed: Seed): HTMLElement {
    const { traits } = seed.genome;
    const rows = el('div', 'gene-rows');
    for (const c of GENE_ROWS) {
      const row = el('div', 'gene-row');
      row.append(el('span', 'label', c.label), gems(seed.genome, c), c.kind === 'scale' ? meter(traits[c.trait]) : el('span', ''), el('span', 'value', c.text(traits[c.trait])));
      rows.append(row);
    }
    const about = el('div', 'about');
    about.append(portrait(seed.genome.traits, 'portrait big'), el('h3', '', this.nameOf(seed.species)));
    const out = el('div', 'inspected');
    out.append(about, rows);
    return out;
  }

  private nameOf(species: number): string {
    return this.eco.taxonomy.species[species]?.name ?? 'Unknown';
  }
}
