/**
 * Keyboard and mouse state, polled once per frame. The cursor stays free
 * because in a 3/4 view you point at things rather than look around.
 */
export class Input {
  private readonly keys = new Set<string>();
  private readonly presses = new Set<string>();
  private wheel = 0;
  private dragX = 0;
  /** pointer position in normalised device coordinates, or null when off the canvas */
  pointer: { x: number; y: number } | null = null;

  constructor(dom: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') e.preventDefault();
      if (!e.repeat) this.presses.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    dom.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
      this.keys.add(`Mouse${e.button}`);
      this.presses.add(`Mouse${e.button}`);
    });
    window.addEventListener('mouseup', (e) => this.keys.delete(`Mouse${e.button}`));
    window.addEventListener('mousemove', (e) => {
      if (this.keys.has('Mouse1')) this.dragX += e.movementX;
    });
    dom.addEventListener('pointermove', (e) => {
      const r = dom.getBoundingClientRect();
      this.pointer = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 };
    });
    dom.addEventListener('pointerleave', () => (this.pointer = null));
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.wheel += Math.sign(e.deltaY);
      },
      { passive: false },
    );
  }

  held(code: string): boolean {
    return this.keys.has(code);
  }

  /** true once per key press */
  pressed(code: string): boolean {
    return this.presses.has(code);
  }

  /** whether any key or mouse button went down this frame */
  get anyPressed(): boolean {
    return this.presses.size > 0;
  }

  /** wheel notches this frame; positive is scrolling down (zooming out) */
  get wheelSteps(): number {
    return this.wheel;
  }

  /** horizontal middle-drag distance this frame, in pixels */
  get drag(): number {
    return this.dragX;
  }

  endFrame(): void {
    this.presses.clear();
    this.wheel = 0;
    this.dragX = 0;
  }
}
