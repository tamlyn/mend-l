import { CATALOGUE } from './catalogue';
import { bodyPlan, decodeGenome, distance, encodeGenome, type BodyPlan, type Genome, type Traits } from './genome';

export interface Species {
  id: number;
  name: string;
  /** the first member found, which every later member is measured against */
  genome: Genome;
  /** the seed and pollen parents' species, when it was first bred in the lab */
  parents: [seed: number, pollen: number] | null;
}

export interface SpeciesSave {
  name: string;
  genome: string;
  parents?: [number, number];
}

/** genomes within this distance of a species' leader belong to it */
export const SPECIES_RADIUS = 0.1;

/**
 * Sorts genomes into species with a leader algorithm: a genome joins the
 * nearest species whose leader is close enough, or else founds a new one.
 * Leaders never move, so a species can't drift into its neighbours.
 */
export class Taxonomy {
  readonly species: Species[] = [];

  /** a named species, such as one from the catalogue; returns it if it exists */
  register(name: string, genome: Genome): Species {
    return this.species.find((s) => s.name === name) ?? this.found(name, genome);
  }

  classify(genome: Genome): Species {
    let best: Species | null = null;
    let bestDist = SPECIES_RADIUS;
    for (const s of this.species) {
      const d = distance(genome.traits, s.genome.traits);
      if (d < bestDist) {
        best = s;
        bestDist = d;
      }
    }
    return best ?? this.found(nameFor(genome.traits, this.taken()), genome);
  }

  save(): SpeciesSave[] {
    return this.species.map((s) => ({ name: s.name, genome: encodeGenome(s.genome), ...(s.parents && { parents: s.parents }) }));
  }

  load(saved: SpeciesSave[]): void {
    this.species.length = 0;
    for (const s of saved) this.found(s.name, decodeGenome(s.genome)).parents = s.parents ?? null;
  }

  private found(name: string, genome: Genome): Species {
    const s: Species = { id: this.species.length, name, genome, parents: null };
    this.species.push(s);
    return s;
  }

  private taken(): Set<string> {
    // catalogue names stay reserved for when their comets arrive
    return new Set([...this.species.map((s) => s.name), ...CATALOGUE.map((c) => c.name)]);
  }
}

const HUES = ['coral', 'amber', 'saffron', 'lime', 'jade', 'mint', 'teal', 'sky', 'cobalt', 'violet', 'orchid', 'rose'];
const NOUNS: Record<BodyPlan, [short: string, tall: string]> = {
  blob: ['tuft', 'tree'],
  spire: ['spike', 'spire'],
  fan: ['fan', 'reed'],
  bulb: ['pod', 'gourd'],
};

/**
 * A descriptive name, such as "Amber spike" or "Glow rose tree", so the
 * name hints at what the plant looks like.
 */
export function nameFor(g: Traits, taken: Set<string>): string {
  const noun = NOUNS[bodyPlan(g)][g.height < 0.5 ? 0 : 1];
  const color = hueWord(g.foliageHue);
  const flower = `${hueWord(g.flowerHue)}-flowered`;
  const traits = [
    g.glow > 0.7 && 'glow',
    g.height > 0.8 && 'giant',
    g.height < 0.15 && 'dwarf',
    g.nectar > 0.75 && 'honey',
    g.spread > 0.8 && 'drift',
    g.frost > 0.6 && 'frost',
    g.drought > 0.6 && 'sand',
    g.heat > 0.6 && 'ember',
    g.altitude > 0.6 && 'cloud',
  ].filter((w): w is string => !!w);

  const candidates = [
    [color],
    ...traits.map((t) => [t]),
    [flower],
    ...traits.map((t) => [t, color]),
    [flower, color],
    ...traits.map((t) => [t, flower]),
  ];
  for (const c of candidates) {
    const name = capitalize([...c, noun].join(' '));
    if (!taken.has(name)) return name;
  }
  const base = capitalize(`${color} ${noun}`);
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

function hueWord(h: number): string {
  return HUES[Math.round(h * HUES.length) % HUES.length] as string;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
