import type { Sound } from '../audio/sound';

/** keys (separated by `/`) and what they do */
const CONTROLS: [keys: string, action: string][] = [
  ['W/S', 'Drive forwards and back'],
  ['A/D', 'Steer'],
  ['Shift', 'Boost, using energy'],
  ['Click', 'Plant, harvest or pollinate'],
  ['Right mouse', 'Hold to beam energy into a plant'],
  ['1–9', 'Pick seeds'],
  ['Q/E', 'Turn the view, or middle-drag'],
  ['Scroll', 'Zoom in and out'],
  ['Tab', 'Planet view'],
  ['M', 'Mute'],
  ['Esc', 'Pause'],
];

/**
 * The pause screen: the controls, sound settings and starting again. Starting
 * again asks twice, like the title screen, since it throws the garden away.
 */
export class PauseMenu {
  private readonly screen = el('div', 'pause-screen');
  private readonly mute = document.createElement('input');
  private readonly music = slider();
  private readonly effects = slider();
  private readonly fresh = el('button', '', 'New game');
  private readonly goal = el('p', 'goal');
  /** whether New game has been clicked once and is asking to be sure */
  private sure = false;

  constructor(
    private readonly sound: Pick<Sound, 'levels' | 'setLevels' | 'chime'>,
    onResume: () => void,
    onNewGame: () => void,
  ) {
    const resume = el('button', 'primary', 'Resume');
    resume.addEventListener('click', onResume);
    this.fresh.addEventListener('click', () => {
      if (this.sure) return onNewGame();
      this.sure = true;
      this.fresh.textContent = 'Start again? Your garden will be lost';
    });
    const buttons = el('div', 'buttons');
    buttons.append(resume, this.fresh);

    this.mute.type = 'checkbox';
    this.mute.addEventListener('change', () => sound.setLevels({ muted: this.mute.checked }));
    this.music.addEventListener('input', () => sound.setLevels({ music: Number(this.music.value) }));
    this.effects.addEventListener('input', () => sound.setLevels({ effects: Number(this.effects.value) }));
    this.effects.addEventListener('change', () => sound.chime());
    const settings = el('div', 'settings');
    settings.append(
      setting('Music', this.music),
      setting('Effects', this.effects),
      setting('Mute', this.mute),
    );

    const controls = el('dl', 'controls');
    for (const [keys, action] of CONTROLS) {
      const dt = el('dt', '');
      for (const [i, key] of keys.split('/').entries()) {
        if (i > 0) dt.append(' ');
        dt.append(el('kbd', '', key));
      }
      controls.append(dt, el('dd', '', action));
    }

    const panel = el('div', 'panel');
    panel.append(
      el('h2', '', 'Paused'),
      this.goal,
      buttons,
      el('h3', '', 'Sound'),
      settings,
      el('h3', '', 'Controls'),
      controls,
    );
    this.screen.append(panel);
    this.screen.hidden = true;
    document.body.append(this.screen);
  }

  get isOpen(): boolean {
    return !this.screen.hidden;
  }

  /** @param goal what the player is working towards */
  open(goal: string): void {
    this.goal.textContent = goal;
    this.sure = false;
    this.fresh.textContent = 'New game';
    this.refresh();
    this.screen.hidden = false;
  }

  close(): void {
    this.screen.hidden = true;
    // so Space or the arrow keys don't go on working a button or slider
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  /** shows the sound settings as they are now, which M can change while the menu is open */
  refresh(): void {
    const { muted, music, effects } = this.sound.levels;
    this.mute.checked = muted;
    this.music.value = String(music);
    this.effects.value = String(effects);
  }
}

function slider(): HTMLInputElement {
  const s = document.createElement('input');
  s.type = 'range';
  s.min = '0';
  s.max = '1';
  s.step = '0.05';
  return s;
}

function setting(label: string, input: HTMLInputElement): HTMLLabelElement {
  const row = el('label', 'setting');
  row.append(el('span', '', label), input);
  return row;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}
