import { GENES_OF, compatible, isTolerance, type Genome } from '../sim/genome';
import type { Seed } from '../sim/library';
import { hides, results } from './genes';
import type { TraitColumn } from './traits';

/** what's in front of the player in the lab */
export interface LabScene {
  spot: 'bench' | 'beds';
  seed: Genome | null;
  pollen: Genome | null;
  /** the trait whose genes are showing */
  trait: TraitColumn;
  /** whether a plant on the beds is being dusted with pollen */
  dusting: boolean;
  /** the seeds just collected, while they're on show */
  harvest: readonly Seed[] | null;
}

interface Lesson {
  id: string;
  text: string;
  /** whether what it explains is on screen */
  when: (s: LabScene) => boolean;
}

/**
 * The lab's genetics, a sentence at a time. Each waits until the player's
 * own cross has put what it explains on screen, and is told once. They're
 * in the order they should come when several would fit. This planet's
 * plants are alien, but they inherit their genes the way plants on Earth
 * do, so what the player learns here is real.
 */
const LESSONS: Lesson[] = [
  {
    id: 'pair',
    text: 'Each gem is a gene. It has two halves, because a plant gets one from each parent.',
    when: (s) => s.spot === 'bench' && (s.seed !== null) !== (s.pollen !== null),
  },
  {
    id: 'toss',
    text: "Each parent hands on one of its halves, picked by chance. Here's everything they could make.",
    when: crossing,
  },
  {
    id: 'mask',
    text: 'A bright-edged half hides a hollow one. You can’t see it on the plant, but it can still be handed on.',
    when: (s) => crossing(s) && (hides(s.seed!, s.trait.trait) || hides(s.pollen!, s.trait.trait)),
  },
  {
    id: 'return',
    text: 'Two hollow halves can meet. What was hidden in the parents shows again in their seedlings.',
    when: (s) => crossing(s) && !isBlend(s) && outcomes(s).some((o) => !parentTexts(s).includes(o)),
  },
  {
    id: 'alike',
    text: 'These parents always make the same thing. Grow the seedlings and cross two of them, and the halves get shuffled.',
    when: (s) => crossing(s) && outcomes(s).length === 1 && new Set(parentTexts(s)).size === 2,
  },
  {
    id: 'sum',
    text: 'Several genes add up to this one, so a lucky seedling can beat both parents.',
    when: (s) => crossing(s) && GENES_OF[s.trait.trait].length > 1 && best(s) > Math.max(s.seed!.traits[s.trait.trait], s.pollen!.traits[s.trait.trait]) + 0.02,
  },
  {
    id: 'hardy',
    text: 'To move a hardy gene into a better plant, cross them, then cross the hardy seedlings with the better plant again.',
    when: (s) => crossing(s) && isTolerance(s.trait.trait) && (s.seed!.traits[s.trait.trait] > 0.2) !== (s.pollen!.traits[s.trait.trait] > 0.2),
  },
  {
    id: 'dust',
    text: 'The flowers are open, and your pollen is going in.',
    when: (s) => s.spot === 'beds' && s.dusting,
  },
  {
    id: 'sorted',
    text: 'Same two parents, but each seed drew its own halves. Plant the ones you like, or cross them again.',
    when: (s) => s.harvest !== null,
  },
];

function crossing(s: LabScene): boolean {
  return s.spot === 'bench' && s.seed !== null && s.pollen !== null && compatible(s.seed, s.pollen);
}

function outcomes(s: LabScene): string[] {
  return results(s.seed!, s.pollen!, s.trait).map((o) => s.trait.text(o.value));
}

function parentTexts(s: LabScene): string[] {
  return [s.seed!, s.pollen!].map((g) => s.trait.text(g.traits[s.trait.trait]));
}

/** whether what's new in the seedlings comes from halves blending, rather than hidden ones showing */
function isBlend(s: LabScene): boolean {
  return !hides(s.seed!, s.trait.trait) || !hides(s.pollen!, s.trait.trait);
}

function best(s: LabScene): number {
  return results(s.seed!, s.pollen!, s.trait).at(-1)!.value;
}

const KEY = 'space-garden:lessons';

/** Tells each lesson once, for every planet, and remembers which have been told. */
export class Lessons {
  private readonly told: Set<string>;
  private current: Lesson | null = null;
  /** what was on screen last time, to tell when the player has moved on */
  private scene: unknown[] = [];
  private quiet = false;

  /**
   * @param on whether to tell any at all
   * @param persist whether to remember them after the page closes
   */
  constructor(
    private readonly on: boolean,
    private readonly persist: boolean,
  ) {
    this.told = new Set((persist && localStorage.getItem(KEY)?.split(',')) || []);
  }

  /** the lesson for what's on screen now, if there is one that hasn't been told */
  next(s: LabScene): string | null {
    if (!this.on) return null;
    const scene = [s.spot, s.seed, s.pollen, s.trait, s.dusting, s.harvest];
    if (scene.some((v, i) => v !== this.scene[i])) {
      this.scene = scene;
      this.current = null;
      this.quiet = false;
    }
    if (this.current || this.quiet) return this.current?.text ?? null;
    this.current = LESSONS.find((l) => !this.told.has(l.id) && l.when(s)) ?? null;
    // one for each thing the player does, however many would fit
    this.quiet = true;
    if (!this.current) return null;
    this.told.add(this.current.id);
    if (this.persist) localStorage.setItem(KEY, [...this.told].join());
    return this.current.text;
  }

  dismiss(): void {
    this.current = null;
  }
}
