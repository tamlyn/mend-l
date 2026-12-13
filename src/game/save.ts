import type { EcosystemSave } from '../sim/ecosystem';

/** bump when the shape changes; older saves are then ignored */
export const SAVE_VERSION = 5;

export interface GameSave {
  version: number;
  /** seconds of game time played */
  played: number;
  won: boolean;
  energy: number;
  /** the pollen in the robot's canister */
  pollen: [species: number, genome: number[]][];
  timeOfDay: number;
  robot: { dir: number[]; heading: number[] };
  eco: EcosystemSave;
}

/** one save per planet seed, so testing other seeds can't clobber a game */
const key = (seed: number): string => `space-garden:${seed}`;

export function readSave(seed: number): GameSave | null {
  try {
    const text = localStorage.getItem(key(seed));
    const save = text ? (JSON.parse(text) as GameSave) : null;
    return save?.version === SAVE_VERSION ? save : null;
  } catch (e) {
    console.warn('Ignoring unreadable save', e);
    return null;
  }
}

export function writeSave(seed: number, save: Omit<GameSave, 'version'>): void {
  try {
    localStorage.setItem(key(seed), JSON.stringify({ version: SAVE_VERSION, ...save }));
  } catch (e) {
    // most likely the storage quota; the game carries on unsaved
    console.warn('Could not save', e);
  }
}

export function clearSave(seed: number): void {
  localStorage.removeItem(key(seed));
}
