import type { WebGPURenderer } from 'three/webgpu';
import { LabInterior } from '../render/labInterior';
import type { Ecosystem } from '../sim/ecosystem';
import { el } from '../ui/dom';
import { LabPanel, type Bench, type LabRoom } from '../ui/lab';
import type { Robot } from './robot';

/** seconds the screen takes to go dark, and to come back */
const FADE = 0.35;
/** frames to draw behind the dark, so the hitch as the room's shaders compile isn't seen */
const WARM_UP = 4;

/**
 * Going into the genome lab and coming out: it fades between the planet and
 * the lab's interior, takes Mend-L along, and shows the lab's screen while
 * the player is in there. The room is built the first time it's needed.
 */
export class LabVisit {
  /** whether the lab is what's drawn, instead of the planet */
  inside = false;
  private wanted = false;
  private cover = 0;
  private warming = 0;
  private room: LabInterior | null = null;
  private readonly curtain = el('div', 'curtain');
  private readonly panel: LabPanel;
  private readonly home: Robot['object']['parent'];

  constructor(
    private readonly renderer: WebGPURenderer,
    private readonly eco: Ecosystem,
    private readonly robot: Robot,
    bench: Bench,
    onLeave: () => void,
    teach: boolean,
    persist: boolean,
  ) {
    this.home = robot.object.parent;
    const room: LabRoom = {
      goTo: (spot) => this.room?.goTo(spot),
      setParents: (seed, pollen) => this.room?.setParents(seed, pollen),
      bedOnScreen: (bed) => this.room?.bedOnScreen(bed) ?? { x: 0, y: 0 },
    };
    this.panel = new LabPanel(eco, bench, room, onLeave, teach, persist);
    this.curtain.hidden = true;
    document.body.append(this.curtain);
  }

  enter(): void {
    this.wanted = true;
  }

  leave(): void {
    this.wanted = false;
    this.panel.close();
  }

  /** call each frame, after the robot has been placed on the planet */
  update(dt: number): void {
    if (this.wanted !== this.inside) {
      this.cover = Math.min(1, this.cover + dt / FADE);
      if (this.cover === 1) this.swap();
    } else if (this.warming > 0) this.warming--;
    else this.cover = Math.max(0, this.cover - dt / FADE);
    this.curtain.style.opacity = String(this.cover);
    this.curtain.hidden = this.cover === 0;
    if (!this.inside) return;
    this.room?.sync(this.eco.lab, this.robot.object, dt);
    if (this.wanted) this.panel.update();
  }

  render(): void {
    this.room?.render();
  }

  private swap(): void {
    this.inside = this.wanted;
    this.warming = WARM_UP;
    if (this.inside) {
      this.room ??= new LabInterior(this.renderer);
      this.room.reset();
      this.panel.open();
    } else this.home?.add(this.robot.object);
  }
}
