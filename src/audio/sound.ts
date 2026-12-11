import type { Camera } from 'three';
import type { Robot } from '../game/robot';
import type { Ecosystem } from '../sim/ecosystem';
import { Soundscape, type Tally } from './soundscape';

const MUTED_KEY = 'space-garden:muted';

/**
 * The game's audio switch. Browsers only allow audio after a click or key
 * press, so the soundscape is built on the first one. Audio pauses while the
 * page is hidden, because nothing in the game moves then either.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private scape: Soundscape | null = null;
  private muted = localStorage.getItem(MUTED_KEY) === '1';

  constructor(eco: Ecosystem, robot: Robot, camera: Camera, tally: Tally) {
    const wake = (): void => {
      if (document.visibilityState !== 'visible') return;
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.scape = new Soundscape(this.ctx, this.muted, eco, robot, camera, tally);
      } else if (this.ctx.state !== 'running') void this.ctx.resume();
    };
    addEventListener('pointerdown', wake);
    addEventListener('keydown', wake);
    document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? void this.ctx?.suspend() : wake()));
  }

  /** call once a frame, after the camera has moved */
  sync(wildness: number): void {
    if (this.ctx?.state === 'running') this.scape?.sync(wildness);
  }

  /** the robot hitting the ground in the intro */
  crash(): void {
    this.scape?.crash();
  }

  /** @returns whether it's now muted */
  toggleMute(): boolean {
    this.muted = !this.muted;
    localStorage.setItem(MUTED_KEY, this.muted ? '1' : '0');
    this.scape?.mute(this.muted);
    return this.muted;
  }
}
