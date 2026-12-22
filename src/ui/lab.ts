import type { Ecosystem } from '../sim/ecosystem';
import { GENES_OF, compatible, encodeGenome, type Genome } from '../sim/genome';
import { CHAMBER_TIME, stageOf, type Experiment } from '../sim/lab';
import type { Seed } from '../sim/library';
import { GenomeBank } from './bank';
import { el } from './dom';
import { crossing, gems, meter, results } from './genes';
import { Lessons } from './lessons';
import { portrait } from './portrait';
import { GENE_ROWS, type TraitColumn } from './traits';

/** what the robot brings to the bench */
export interface Bench {
  readonly pollen: readonly Seed[];
  /** plants a seed from the library on a bed, to be dusted with pollen from the canister */
  cross(seed: Seed, pollen: Seed): boolean;
  /** takes a ripe bed's seeds */
  collect(bed: number): Seed[];
}

/** the room the screen is laid over */
export interface LabRoom {
  goTo(spot: 'bench' | 'beds'): void;
  setParents(seed: Genome | null, pollen: Genome | null): void;
  bedOnScreen(bed: number): { x: number; y: number };
}

/**
 * What's drawn over the inside of the lab. At the bench the player picks a
 * seed and some pollen, whose plants spring up on the pedestals, and sees
 * what a trait's genes can make between them. At the beds they watch the
 * seed grow and collect what it sets. `Lessons` explains the genetics as
 * it comes up.
 */
export class LabPanel {
  private readonly screen = el('div', 'lab');
  private readonly lesson = el('div', 'lesson facet');
  private readonly bedLabels = el('div', 'bed-labels');
  private readonly bank: GenomeBank;
  private readonly lessons: Lessons;
  private spot: 'bench' | 'beds' = 'bench';
  private seed: Seed | null = null;
  private pollen: Seed | null = null;
  private trait: TraitColumn = GENE_ROWS[0]!;
  /** whether the player chose the trait, rather than it following the parents */
  private traitChosen = false;
  private harvest: Seed[] | null = null;
  private lessonText: string | null = null;
  /** what the beds showed when they were last drawn, so they're redrawn only when that changes */
  private shown: (Experiment | 'ripe' | null)[] = [];

  /**
   * @param teach whether to explain the genetics as it comes up
   * @param persist whether to remember what's been explained
   */
  constructor(
    private readonly eco: Ecosystem,
    private readonly bench: Bench,
    private readonly room: LabRoom,
    private readonly onLeave: () => void,
    teach: boolean,
    persist: boolean,
  ) {
    this.lessons = new Lessons(teach, persist);
    this.bank = new GenomeBank(eco, () => (this.bank.element.hidden = true));
    this.screen.hidden = true;
    document.body.append(this.screen);
  }

  open(): void {
    this.bank.element.hidden = true;
    this.harvest = null;
    // whatever's ripe is what the player came for
    this.go(this.eco.lab.beds.some((e) => e?.harvest) ? 'beds' : 'bench');
    this.screen.hidden = false;
  }

  close(): void {
    this.screen.hidden = true;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  /** call each frame while open, to keep up with the beds */
  update(): void {
    const { beds } = this.eco.lab;
    const now = beds.map((e) => (e?.harvest ? 'ripe' : e));
    if (now.some((e, i) => e !== this.shown[i])) this.render();
    if (this.spot === 'beds') {
      for (const [i, e] of beds.entries()) {
        const label = this.bedLabels.children[i] as HTMLElement | undefined;
        if (!label) continue;
        const { x, y } = this.room.bedOnScreen(i);
        label.style.transform = `translate(${x}px, ${y}px) translateX(-50%)`;
        const fill = label.querySelector<HTMLElement>('.fill');
        if (e && fill) fill.style.width = `${Math.min(1, e.time / CHAMBER_TIME) * 100}%`;
      }
    }
    this.teach();
  }

  private go(spot: 'bench' | 'beds'): void {
    this.spot = spot;
    this.room.goTo(spot);
    this.render();
  }

  private render(): void {
    this.shown = this.eco.lab.beds.map((e) => (e?.harvest ? 'ripe' : e));
    // picking from a rack shouldn't scroll it back to the start
    const scrolled = [...this.screen.querySelectorAll('.rack .tiles')].map((r) => r.scrollTop);
    this.screen.replaceChildren(this.header(), this.lesson, ...(this.spot === 'bench' ? this.renderBench() : this.renderBeds()), this.bank.element);
    this.screen.querySelectorAll('.rack .tiles').forEach((r, i) => (r.scrollTop = scrolled[i] ?? 0));
    this.teach();
  }

  private header(): HTMLElement {
    const head = el('header', '');
    const tab = (text: string, on: boolean, action: () => void): HTMLButtonElement => {
      const b = el('button', on ? 'tab facet selected' : 'tab facet', text);
      b.addEventListener('click', action);
      return b;
    };
    const ripe = this.eco.lab.beds.filter((e) => e?.harvest).length;
    const beds = tab('Beds', this.spot === 'beds', () => this.go('beds'));
    if (ripe) beds.append(el('span', 'badge', String(ripe)));
    head.append(
      tab('Bench', this.spot === 'bench', () => {
        this.harvest = null;
        this.go('bench');
      }),
      beds,
      tab('Genome bank', false, () => {
        this.bank.render();
        this.bank.element.hidden = !this.bank.element.hidden;
      }),
      el('span', 'gap'),
      tab('Leave', false, this.onLeave),
    );
    return head;
  }

  private teach(): void {
    const text = this.lessons.next({
      spot: this.spot,
      seed: this.seed?.genome ?? null,
      pollen: this.pollen?.genome ?? null,
      trait: this.trait,
      dusting: this.eco.lab.beds.some((e) => {
        if (!e) return false;
        const { bloom, seeded } = stageOf(e);
        return bloom > 0 && !seeded;
      }),
      harvest: this.harvest,
    });
    this.lesson.hidden = text === null;
    if (text === null || text === this.lessonText) return;
    this.lessonText = text;
    const done = el('button', 'btn', 'Got it');
    done.addEventListener('click', () => {
      this.lessons.dismiss();
      this.teach();
    });
    this.lesson.replaceChildren(el('p', '', text), done);
  }

  // The bench

  private renderBench(): HTMLElement[] {
    const seeds = this.seeds();
    if (this.pollen && !this.bench.pollen.includes(this.pollen)) this.pollen = null;
    const { seed, pollen } = this;
    this.room.setParents(seed?.genome ?? null, pollen?.genome ?? null);
    if (!this.traitChosen && seed && pollen) this.trait = telling(seed.genome, pollen.genome);

    const parents = el('div', 'parents');
    parents.append(
      this.parent(seed, 'seed', seeds.length ? 'Pick a seed' : 'No seeds'),
      this.parent(pollen, 'pollen', this.bench.pollen.length ? 'Pick some pollen' : 'No pollen'),
    );
    const out = [parents, this.racks(seeds)];
    if (seed && pollen) out.push(this.middle(seed, pollen));
    return out;
  }

  /** a parent's name and the genes it has for the trait being looked at, under its pedestal */
  private parent(seed: Seed | null, side: 'seed' | 'pollen', prompt: string): HTMLElement {
    const card = el('div', `parent ${side}`);
    if (!seed) {
      card.append(el('span', 'prompt', prompt));
      return card;
    }
    const { trait } = this;
    const genes = el('div', 'genes');
    genes.append(gems(seed.genome, trait), el('span', 'value', trait.text(seed.genome.traits[trait.trait])));
    card.append(this.label(seed), genes);
    return card;
  }

  private middle(seed: Seed, pollen: Seed): HTMLElement {
    const middle = el('div', 'middle facet');
    const problem = this.eco.lab.uncrossable(seed.genome, pollen.genome);
    if (!compatible(seed.genome, pollen.genome)) {
      middle.append(el('span', 'problem', problem ?? ''));
      return middle;
    }
    const traits = el('div', 'traits');
    for (const c of GENE_ROWS) {
      const b = el('button', c === this.trait ? 'trait selected' : 'trait', c.label);
      // those the seedlings could differ in are the ones worth a look
      if (results(seed.genome, pollen.genome, c).length > 1) b.classList.add('varies');
      b.addEventListener('click', () => {
        this.trait = c;
        this.traitChosen = true;
        this.render();
      });
      traits.append(b);
    }
    const plant = el('button', 'btn primary', 'Plant the cross');
    plant.disabled = problem !== null;
    plant.addEventListener('click', () => this.cross());
    const footer = el('div', 'footer');
    if (problem) footer.append(el('span', 'problem', problem));
    footer.append(plant);
    middle.append(traits, crossing(seed.genome, pollen.genome, this.trait), footer);
    return middle;
  }

  private racks(seeds: { seed: Seed; count: number }[]): HTMLElement {
    const racks = el('div', 'racks');
    const seedRack = el('div', 'rack facet');
    const tiles = el('div', 'tiles');
    for (const { seed, count } of seeds) {
      const tile = this.tile(seed, this.seed === seed, this.pollen, () => (this.seed = seed));
      if (count > 1) tile.append(el('span', 'count', `×${count}`));
      tiles.append(tile);
    }
    if (!seeds.length) tiles.append(el('p', 'note', 'Harvest some out in the garden, or wait for a pod.'));
    seedRack.append(el('h3', '', 'Seeds'), tiles);

    const pollenRack = el('div', 'rack pollen facet');
    const vials = el('div', 'tiles');
    for (const p of this.bench.pollen) vials.append(this.tile(p, this.pollen === p, this.seed, () => (this.pollen = p)));
    if (!this.bench.pollen.length) vials.append(el('p', 'note', 'Click flowers out in the garden to fill your canister with pollen.'));
    pollenRack.append(el('h3', '', 'Pollen'), vials);
    racks.append(seedRack, pollenRack);
    return racks;
  }

  /**
   * A plant to pick, with the genes it has for the trait being looked at, so
   * carriers can be found.
   *
   * @param mate the other parent, if it's picked; plants it can't cross with are dimmed
   */
  private tile(seed: Seed, selected: boolean, mate: Seed | null, pick: () => void): HTMLButtonElement {
    const tile = el('button', selected ? 'tile selected' : 'tile');
    if (mate && !compatible(seed.genome, mate.genome)) tile.classList.add('unfit');
    const name = this.nameOf(seed.species);
    const { trait } = this;
    tile.title = `${name} · ${trait.label.toLowerCase()} ${trait.text(seed.genome.traits[trait.trait])}`;
    tile.append(portrait(seed.genome.traits), GENES_OF[trait.trait].length === 1 ? gems(seed.genome, trait) : meter(seed.genome.traits[trait.trait]), el('span', 'name', name));
    tile.addEventListener('click', () => {
      pick();
      this.render();
    });
    return tile;
  }

  /** the library's seeds, with identical ones (such as a pod's) together */
  private seeds(): { seed: Seed; count: number }[] {
    const { library } = this.eco;
    const rows = new Map<string, { seed: Seed; count: number }>();
    const chosen = this.seed && `${this.seed.species}:${encodeGenome(this.seed.genome)}`;
    this.seed = null;
    for (const species of library.stocked) {
      for (const genome of library.seedsOf(species.id)) {
        const key = `${species.id}:${encodeGenome(genome)}`;
        const row = rows.get(key);
        if (row) {
          row.count++;
          continue;
        }
        const seed = { species: species.id, genome };
        if (key === chosen) this.seed = seed;
        rows.set(key, { seed, count: 1 });
      }
    }
    return [...rows.values()];
  }

  private cross(): void {
    const { seed, pollen } = this;
    if (!seed || !pollen || !this.bench.cross(seed, pollen)) return;
    this.seed = this.pollen = null;
    this.harvest = null;
    this.traitChosen = false;
    this.room.setParents(null, null);
    this.go('beds');
  }

  // The beds

  private renderBeds(): HTMLElement[] {
    this.bedLabels.replaceChildren(
      ...this.eco.lab.beds.map((e, i) => {
        const label = el('div', 'bed');
        if (!e) return label;
        const pair = el('div', 'pair');
        pair.append(portrait(e.seed.genome.traits), el('span', '', '×'), portrait(e.pollen.genome.traits));
        label.append(pair);
        if (e.harvest) {
          const collect = el('button', 'btn primary', `Collect ${e.harvest.length} seed${e.harvest.length === 1 ? '' : 's'}`);
          collect.addEventListener('click', () => this.collect(i, e));
          label.append(collect);
        } else label.append(meter(0));
        return label;
      }),
    );
    const out: HTMLElement[] = [this.bedLabels];
    if (this.harvest) out.push(this.renderHarvest(this.harvest));
    return out;
  }

  private collect(bed: number, e: Experiment): void {
    // the trait these seeds differ in is the one worth sorting them by
    if (!this.traitChosen) this.trait = telling(e.seed.genome, e.pollen.genome);
    this.harvest = this.bench.collect(bed);
    this.render();
  }

  /** the seeds from a cross, side by side as the plants they'll be, in order of the trait they were bred for */
  private renderHarvest(seeds: Seed[]): HTMLElement {
    const { trait } = this;
    const card = el('div', 'harvest facet');
    const tiles = el('div', 'tiles');
    const sorted = [...seeds].sort((a, b) => a.genome.traits[trait.trait] - b.genome.traits[trait.trait]);
    for (const [i, s] of sorted.entries()) {
      const tile = el('div', 'tile');
      tile.style.setProperty('--n', String(i));
      tile.append(portrait(s.genome.traits), gems(s.genome, trait), el('span', 'name', trait.text(s.genome.traits[trait.trait])));
      tiles.append(tile);
    }
    const kinds = [...new Set(seeds.map((s) => s.species))].map((id) => this.nameOf(id)).join(', ');
    const done = el('button', 'btn primary', 'Keep them');
    done.addEventListener('click', () => {
      this.harvest = null;
      this.render();
    });
    card.append(el('h2', '', kinds), el('div', 'label', trait.label), tiles, done);
    return card;
  }

  private nameOf(species: number): string {
    return this.eco.taxonomy.species[species]?.name ?? 'Unknown';
  }

  /** the species' name, and for a species bred here, what it was bred from */
  private label(seed: Seed): HTMLElement {
    const s = this.eco.taxonomy.species[seed.species];
    const name = el('span', 'name', s?.name ?? 'Unknown');
    if (s?.parents) name.append(el('small', '', `${this.nameOf(s.parents[0])} × ${this.nameOf(s.parents[1])}`));
    return name;
  }
}

/**
 * The trait that best shows what crossing these two does: one whose
 * seedlings come out different, or failing that one the parents differ in,
 * starting with those that can be seen on the plant.
 */
function telling(a: Genome, b: Genome): TraitColumn {
  const differ = (c: TraitColumn): boolean => c.text(a.traits[c.trait]) !== c.text(b.traits[c.trait]);
  return GENE_ROWS.find((c) => results(a, b, c).length > 1) ?? GENE_ROWS.find(differ) ?? GENE_ROWS[0]!;
}
