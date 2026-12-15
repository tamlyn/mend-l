import type { Camera } from 'three';
import type { Robot } from '../game/robot';
import type { Ecosystem } from '../sim/ecosystem';
import type { IntroCue, IntroState } from './introSounds';
import { Soundscape, type Levels, type Tally } from './soundscape';

const LEVELS_KEY = 'space-garden:sound';
const DEFAULT_LEVELS: Levels = { muted: false, music: 1, effects: 1 };

/**
 * The game's audio switch. Browsers only allow audio after a click or key
 * press, so the soundscape is built on the first one. Audio pauses while the
 * page is hidden, because nothing in the game moves then either.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private scape: Soundscape | null = null;
  private current = readLevels();
  private paused = false;
  /** what the intro wants playing; it sets this as it goes */
  readonly intro: IntroState = { muzak: false, alarm: false, music: true };

  constructor(eco: Ecosystem, robot: Robot, camera: Camera, tally: Tally) {
    const wake = (): void => {
      if (document.visibilityState !== 'visible') return;
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.scape = new Soundscape(this.ctx, this.current, eco, robot, camera, tally);
        this.scape.hold(this.paused);
      } else if (this.ctx.state !== 'running') void this.ctx.resume();
    };
    addEventListener('pointerdown', wake);
    addEventListener('keydown', wake);
    document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? void this.ctx?.suspend() : wake()));
  }

  /** call once a frame, after the camera has moved */
  sync(wildness: number): void {
    if (this.ctx?.state === 'running') this.scape?.sync(wildness, this.intro);
  }

  /** a one-off sound for something in the intro */
  cue(cue: IntroCue): void {
    this.scape?.cue(cue);
  }

  get levels(): Readonly<Levels> {
    return this.current;
  }

  setLevels(change: Partial<Levels>): void {
    this.current = { ...this.current, ...change };
    localStorage.setItem(LEVELS_KEY, JSON.stringify(this.current));
    this.scape?.setLevels(this.current);
  }

  /** @returns whether it's now muted */
  toggleMute(): boolean {
    this.setLevels({ muted: !this.current.muted });
    return this.current.muted;
  }

  /** the music plays on while the game is paused, but the world falls quiet */
  pause(paused: boolean): void {
    this.paused = paused;
    this.scape?.hold(paused);
  }

  /** a sample of the effects volume */
  chime(): void {
    this.scape?.chime();
  }
}

function readLevels(): Levels {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(LEVELS_KEY) ?? '{}');
    return { ...DEFAULT_LEVELS, ...(typeof stored === 'object' ? stored : {}) };
  } catch {
    return DEFAULT_LEVELS;
  }
}
