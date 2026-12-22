import { el } from './dom';

export interface VisorTask {
  text: string;
  done: boolean;
}

/** how many pixels across the static's noise is drawn, before it's stretched to fill the screen */
const NOISE_WIDTH = 200;
const NOISE_HEIGHT = 112;

/**
 * Mend-L's HUD as seen from inside its head in the intro: a frame, a repair
 * list, a bracket round whatever it's working on, and messages, plus
 * screen-wide flashes, fades and static for the cuts between shots. It's
 * only a display; the intro decides what it says and when.
 */
export class Visor {
  private readonly root = el('div', 'visor');
  private readonly hud = el('div', 'frame');
  private readonly header = el('div', 'header');
  private readonly tasks = el('ul', 'tasks');
  private readonly alert = el('div', 'alert');
  private readonly target = el('div', 'target');
  private readonly lines = el('div', 'lines');
  private readonly message = el('div', 'message');
  private readonly noise = el('canvas', 'static');
  private readonly flash = el('div', 'flash');
  private readonly fade = el('div', 'fade');
  private readonly noiseContext: CanvasRenderingContext2D;
  private readonly noiseImage: ImageData;
  private tasksKey = '';
  private linesKey = '';

  constructor(parent: HTMLElement) {
    for (const corner of ['tl', 'tr', 'bl', 'br']) this.hud.append(el('div', `corner ${corner}`));
    this.target.append(el('span', 'label'));
    this.hud.append(this.header, this.tasks, this.target, this.lines, this.message);
    this.noise.width = NOISE_WIDTH;
    this.noise.height = NOISE_HEIGHT;
    this.noiseContext = this.noise.getContext('2d') as CanvasRenderingContext2D;
    this.noiseImage = this.noiseContext.createImageData(NOISE_WIDTH, NOISE_HEIGHT);
    this.root.append(this.hud, this.alert, this.noise, this.flash, this.fade, el('div', 'skip', 'Press any key to skip'));
    parent.append(this.root);
    this.hudOn = false;
    this.setAlert(null);
    this.setTarget(null);
    this.setMessage(null);
    this.setStatic(0);
  }

  /** shows or hides all of it */
  set visible(on: boolean) {
    this.root.hidden = !on;
  }

  /** whether the HUD's frame and text show, as they do in first person */
  set hudOn(on: boolean) {
    this.hud.hidden = !on;
  }

  setHeader(text: string): void {
    if (this.header.textContent !== text) this.header.textContent = text;
  }

  setTasks(tasks: VisorTask[]): void {
    const key = JSON.stringify(tasks);
    if (key === this.tasksKey) return;
    this.tasksKey = key;
    this.tasks.replaceChildren(...tasks.map((t) => el('li', t.done ? 'done' : '', t.text)));
  }

  /** a warning across the middle of the screen; null hides it */
  setAlert(text: string | null): void {
    this.alert.hidden = text === null;
    if (text !== null && this.alert.textContent !== text) this.alert.textContent = text;
  }

  /** brackets round what's being worked on, in pixels; null hides them */
  setTarget(box: { x: number; y: number; size: number; label: string } | null): void {
    this.target.hidden = box === null;
    if (!box) return;
    this.target.style.transform = `translate(${box.x - box.size / 2}px, ${box.y - box.size / 2}px)`;
    this.target.style.width = this.target.style.height = `${box.size}px`;
    const label = this.target.firstElementChild as HTMLElement;
    if (label.textContent !== box.label) label.textContent = box.label;
  }

  /** status lines in the bottom corner */
  setLines(lines: string[]): void {
    const key = lines.join('\n');
    if (key === this.linesKey) return;
    this.linesKey = key;
    this.lines.replaceChildren(...lines.map((l) => el('div', '', l)));
  }

  /** a big message low in the middle; null hides it */
  setMessage(text: string | null): void {
    this.message.hidden = text === null;
    if (text !== null && this.message.textContent !== text) this.message.textContent = text;
  }

  /** shakes and splits the HUD, from 0 (steady) to 1 */
  setGlitch(amount: number): void {
    const jolt = Math.random() < amount;
    const dx = jolt ? (Math.random() - 0.5) * 16 * amount : 0;
    const dy = jolt ? (Math.random() - 0.5) * 6 * amount : 0;
    this.root.style.setProperty('--split', `${(amount * 4).toFixed(1)}px`);
    this.hud.style.transform = jolt ? `translate(${dx}px, ${dy}px) skewX(${(Math.random() - 0.5) * 8 * amount}deg)` : '';
    this.hud.style.opacity = jolt && Math.random() < amount * 0.5 ? '0.3' : '';
  }

  /** screen-filling noise, from 0 (none) to 1 */
  setStatic(amount: number): void {
    this.noise.hidden = amount <= 0;
    if (amount <= 0) return;
    this.noise.style.opacity = String(amount);
    const data = this.noiseImage.data;
    for (let i = 0; i < data.length; i += 4) {
      const v = Math.random() * 255;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
    this.noiseContext.putImageData(this.noiseImage, 0, 0);
  }

  /** a wash of colour over everything, such as a white flash or the red of an alarm */
  setFlash(color: string, opacity: number): void {
    this.flash.style.background = color;
    this.flash.style.opacity = String(opacity);
  }

  /** fades to black, from 0 (clear) to 1 */
  setFade(opacity: number): void {
    this.fade.style.opacity = String(opacity);
  }

  remove(): void {
    this.root.remove();
  }
}
