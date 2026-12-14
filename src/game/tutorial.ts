import type { Chapter } from '../sim/ecosystem';
import type { Hud } from '../ui/hud';
import type { Gardener } from './gardener';

/** what the tutorial needs to know about the game to tell when a step is done */
export interface TutorialWorld {
  tally: Gardener['tally'];
  /** metres driven so far this session */
  driven: number;
  /** whether the player has turned or zoomed the view */
  looked: boolean;
  /** whether the player has opened the planet view themselves */
  surveyed: boolean;
  /** whether a pod is falling or waiting to be picked up */
  podDown: boolean;
  chapter: Chapter;
  flowering: boolean;
  /** whether there's pollen in the canister */
  carrying: boolean;
  menuOpened: boolean;
  labOpened: boolean;
}

interface Step {
  id: string;
  /** `{Key}` is drawn as a key cap */
  text: string;
  /** when the step can be shown; steps wait their turn until then */
  ready?: (w: TutorialWorld) => boolean;
  /** @param shown seconds the step has been on screen */
  done: (w: TutorialWorld, shown: number) => boolean;
}

/**
 * Earlier steps come first, but a step only shows once it's ready, so later
 * ones fill in while it waits. A step done early, before it's shown, is never
 * shown at all.
 */
const STEPS: Step[] = [
  {
    id: 'drive',
    text: 'Drive with {W} and {S}, and steer with {A} and {D}.',
    done: (w) => w.driven > 8,
  },
  {
    id: 'pod',
    text: 'A cargo pod from the wreck has come down! Pods bring new seeds or energy. Follow the marker to pick it up. Hold {Shift} to boost, which burns energy.',
    ready: (w) => w.podDown,
    done: (w) => w.tally.collected > 0,
  },
  {
    id: 'look',
    text: 'Turn the view with {Q} and {E}, or drag with the middle mouse button. Scroll to zoom in and out.',
    done: (w) => w.looked,
  },
  {
    id: 'plant',
    text: 'Click the ground near the robot to plant a seed. Number keys pick which kind.',
    done: (w) => w.tally.planted > 0,
  },
  {
    id: 'grow',
    text: 'Point at a plant and hold the right mouse button to beam energy into it. The bar shows your energy, which recharges slowly.',
    done: (w) => w.tally.beamed > 2,
  },
  {
    id: 'harvest',
    text: 'Plants grow on their own, just slowly. When one goes to seed, click it to harvest the seeds.',
    done: (w) => w.tally.harvested > 0,
  },
  {
    id: 'escape',
    text: 'The crater walls are too steep to climb, and the landslide is too loose. But roots bind loose ground: plant your way up the landslide to climb out.',
    ready: (w) => w.chapter === 1,
    done: (w, shown) => w.chapter > 1 || shown > 15,
  },
  {
    id: 'planet',
    text: 'Press {Tab} to see the whole planet and what you\'re working towards.',
    done: (w) => w.surveyed,
  },
  {
    id: 'menu',
    text: 'Press {Esc} to pause. The pause menu lists all the controls and has the sound settings.',
    done: (w, shown) => w.menuOpened || shown > 12,
  },
  {
    id: 'scan',
    text: "The lab has given you a scanner. Point at a plant to read its traits, and press {F} to keep its genome in the lab's bank.",
    ready: (w) => w.chapter > 1,
    done: (w) => w.tally.scanned > 0,
  },
  {
    id: 'gather',
    text: 'Click a flower to collect its pollen. The canister holds four kinds at once, so pick the plants whose traits you want to pass on.',
    ready: (w) => w.chapter > 1 && w.flowering,
    done: (w) => w.tally.gathered > 0,
  },
  {
    id: 'cross',
    text: "Take the pollen back to the lab and click the lab to open it. Plant a seed on one of its beds with the pollen, and the grow ray will have a head of seeds ready in seconds. The lab's primer explains how genes are passed on.",
    ready: (w) => w.chapter > 1 && w.carrying,
    done: (w) => w.tally.crossed > 0,
  },
  {
    id: 'places',
    text: "Some places are too dry, hot, cold or high for your plants, and they'll wither there. Point at bare ground to read it, and press {Tab} to see where the harsh places are.",
    ready: (w) => w.chapter > 1,
    done: (_, shown) => shown > 15,
  },
  {
    id: 'bank',
    text: 'Press {G} anywhere to look through the genome bank and compare every plant you\'ve scanned.',
    ready: (w) => w.chapter > 1 && w.tally.scanned > 0,
    done: (w, shown) => w.labOpened || shown > 15,
  },
  {
    id: 'mission',
    text: 'Plant cover, plenty of species and animals all bring the planet to life. Once the whole planet can look after itself, your work is done.',
    ready: (w) => w.chapter > 1,
    done: (_, shown) => shown > 12,
  },
];

const KEY = 'space-garden:tutorial';

/**
 * Hints that walk a new player through the controls and ideas in their first
 * few minutes. Progress belongs to the player rather than a planet, so it's
 * stored once, not per save.
 */
export class Tutorial {
  private readonly done: Set<string>;
  private current: Step | null = null;
  private shown = 0;

  /**
   * @param restart start from the beginning, ignoring stored progress
   * @param persist whether to store progress
   */
  constructor(
    private readonly hud: Hud,
    private readonly persist: boolean,
    restart = false,
  ) {
    this.done = new Set(restart ? [] : readProgress());
    hud.onSkipTutorial = () => {
      for (const s of STEPS) this.done.add(s.id);
      this.store();
      hud.setTutorial(null);
    };
  }

  get finished(): boolean {
    return STEPS.every((s) => this.done.has(s.id));
  }

  update(dt: number, w: TutorialWorld): void {
    for (const s of STEPS) {
      if (!this.done.has(s.id) && s.done(w, s === this.current ? this.shown : 0)) {
        this.done.add(s.id);
        this.store();
      }
    }
    const next = STEPS.find((s) => !this.done.has(s.id) && (s.ready?.(w) ?? true)) ?? null;
    if (next !== this.current) {
      this.current = next;
      this.shown = 0;
    }
    this.shown += dt;
    this.hud.setTutorial(next?.text ?? null);
  }

  private store(): void {
    if (this.persist) localStorage.setItem(KEY, JSON.stringify([...this.done]));
  }
}

function readProgress(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
