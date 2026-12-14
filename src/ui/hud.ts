import { el } from './dom';

export interface HotbarEntry {
  id: number;
  name: string;
  count: number;
  color: string;
}

export interface Marker {
  /** pixel position, clamped to the screen edge when off screen */
  x: number;
  y: number;
  /** points the arrow towards the target when it's off screen */
  angle: number | null;
  label: string;
  color: string;
}

export interface CardButton {
  text: string;
  primary?: boolean;
  /** runs after the card closes */
  action?: () => void;
}

export interface ScanInfo {
  name: string;
  status: string;
  traits: [label: string, value: number, text: string][];
}

/**
 * The on-screen bits: seed hotbar, energy, a scan card for whatever's under
 * the cursor, a hint about what clicking will do, and brief toasts.
 */
export class Hud {
  onSelect: (species: number) => void = () => {};
  onSkipTutorial: () => void = () => {};

  private readonly play = el('div', 'play');
  private readonly caption = el('div', 'caption');
  private readonly tutorial = el('div', 'tutorial');
  private tutorialText = '';
  private readonly hotbar = el('div', 'hotbar');
  private readonly energy = el('div', 'energy');
  private readonly energyFill = el('div', 'fill');
  private readonly scan = el('div', 'scan');
  private readonly hint = el('div', 'hint');
  private readonly toasts = el('div', 'toasts');
  private readonly markers = el('div', 'markers');
  private readonly pollen = el('div', 'pollen');
  private readonly goal = el('div', 'goal');
  private readonly card = el('div', 'card');
  private readonly bottom = el('div', 'bottom');
  private hotbarKey = '';
  private scanKey = '';
  private pollenKey = '';

  constructor(root: HTMLElement) {
    this.energy.append(el('span', 'label', 'Energy'), el('div', 'track'));
    this.energy.lastElementChild?.append(this.energyFill);
    const bottom = this.bottom;
    bottom.append(this.hint, this.pollen, this.hotbar, this.energy);
    this.pollen.hidden = true;
    this.play.append(this.markers, bottom, this.scan, this.toasts, this.goal, this.card, this.tutorial);
    root.append(this.play, this.caption);
    this.card.hidden = true;
    this.goal.hidden = true;
    this.scan.hidden = true;
    this.tutorial.hidden = true;
    this.caption.hidden = true;
  }

  /** shows or hides everything used while playing, as opposed to the intro's captions */
  set playing(on: boolean) {
    this.play.hidden = !on;
  }

  /** hides the hotbar and what's under the pointer, while a screen down the side has the player's attention */
  set docked(on: boolean) {
    this.bottom.hidden = on;
  }

  /** a line of story text for the intro; null hides it */
  setCaption(text: string | null): void {
    this.caption.hidden = text === null;
    const line = this.caption.firstElementChild;
    if (text === null || line?.textContent === text) return;
    const next = el('div', 'line', text);
    const skip = el('div', 'skip', 'Press any key to skip');
    this.caption.replaceChildren(next, skip);
  }

  /** the current tutorial step, where `{Key}` becomes a key cap; null hides it */
  setTutorial(text: string | null): void {
    this.tutorial.hidden = text === null;
    if (text === null || text === this.tutorialText) return;
    this.tutorialText = text;
    const body = el('p', '');
    for (const [i, part] of text.split(/\{(\w+)\}/).entries()) {
      body.append(i % 2 ? el('kbd', '', part) : part);
    }
    const skip = el('button', 'skip', 'Skip tutorial');
    skip.addEventListener('click', () => this.onSkipTutorial());
    this.tutorial.replaceChildren(el('div', 'label', 'Tutorial'), body, skip);
  }

  setHotbar(entries: HotbarEntry[], selected: number | null): void {
    const key = JSON.stringify([entries, selected]);
    if (key === this.hotbarKey) return;
    this.hotbarKey = key;
    this.hotbar.replaceChildren(
      ...entries.map((e, i) => {
        const slot = el('button', e.id === selected ? 'slot selected' : 'slot');
        const swatch = el('span', 'swatch');
        swatch.style.background = e.color;
        slot.append(el('span', 'key', String(i + 1)), swatch, el('span', 'name', e.name), el('span', 'count', `×${e.count}`));
        slot.addEventListener('click', () => this.onSelect(e.id));
        return slot;
      }),
    );
    if (entries.length === 0) this.hotbar.append(el('span', 'empty', 'No seeds'));
  }

  setEnergy(fraction: number): void {
    this.energyFill.style.width = `${Math.round(fraction * 100)}%`;
  }

  /** a card for the plant under the pointer; traits only show once it's been scanned */
  setScan(info: ScanInfo | null): void {
    const key = JSON.stringify(info);
    if (key === this.scanKey) return;
    this.scanKey = key;
    this.scan.hidden = info === null;
    if (!info) return;
    this.scan.replaceChildren(
      el('div', 'title', info.name),
      el('div', 'status', info.status),
      ...info.traits.map(([label, value, text]) => traitRow(label, value, text)),
    );
  }

  setMarkers(markers: Marker[]): void {
    while (this.markers.children.length < markers.length) {
      const m = el('div', 'marker');
      m.append(el('div', 'arrow'), el('div', 'label'));
      this.markers.append(m);
    }
    [...this.markers.children].forEach((child, i) => {
      const m = markers[i];
      const node = child as HTMLElement;
      node.hidden = !m;
      if (!m) return;
      node.style.transform = `translate(${m.x}px, ${m.y}px)`;
      node.style.color = m.color;
      const arrow = node.firstElementChild as HTMLElement;
      arrow.style.transform = m.angle === null ? 'rotate(45deg)' : `rotate(${m.angle}rad)`;
      arrow.className = m.angle === null ? 'arrow here' : 'arrow';
      (node.lastElementChild as HTMLElement).textContent = m.label;
    });
  }

  /** what's in the robot's pollen canister */
  setPollen(pollen: { name: string; color: string }[]): void {
    const key = JSON.stringify(pollen);
    if (key === this.pollenKey) return;
    this.pollenKey = key;
    this.pollen.hidden = pollen.length === 0;
    this.pollen.replaceChildren(
      el('span', 'label', 'Pollen'),
      ...pollen.map((p) => {
        const swatch = el('span', 'swatch');
        swatch.style.background = p.color;
        const item = el('span', 'item');
        item.append(swatch, p.name);
        return item;
      }),
    );
  }

  /**
   * What the player is working towards, shown in the planet view, with a
   * key to the colours of the overlay; null hides it.
   */
  setGoal(text: string | null, key: { label: string; color: string }[] = []): void {
    this.goal.hidden = text === null;
    if (text === null || this.goal.querySelector('p')?.textContent === text) return;
    const legend = el('div', 'key');
    for (const k of key) {
      const swatch = el('span', 'swatch');
      swatch.style.background = k.color;
      const item = el('span', 'item');
      item.append(swatch, k.label);
      legend.append(item);
    }
    this.goal.replaceChildren(el('div', 'label', 'Goal'), el('p', '', text), ...(key.length ? [legend] : []));
  }

  get showingCard(): boolean {
    return !this.card.hidden;
  }

  /** a card in the middle of the screen for big moments; any button closes it */
  showCard(label: string, title: string, lines: string[], buttons: CardButton[]): void {
    const row = el('div', 'buttons');
    for (const b of buttons) {
      const button = el('button', b.primary ? 'primary' : '', b.text);
      button.addEventListener('click', () => {
        this.card.hidden = true;
        b.action?.();
      });
      row.append(button);
    }
    this.card.replaceChildren(el('div', 'label', label), el('div', 'title', title), ...lines.map((l) => el('p', '', l)), row);
    this.card.hidden = false;
  }

  setHint(text: string | null): void {
    if (this.hint.textContent !== (text ?? '')) this.hint.textContent = text ?? '';
  }

  toast(text: string): void {
    const t = el('div', 'toast', text);
    this.toasts.append(t);
    setTimeout(() => t.classList.add('gone'), 2200);
    setTimeout(() => t.remove(), 3000);
  }
}

function traitRow(label: string, value: number, text: string): HTMLElement {
  const row = el('div', 'trait');
  const bar = el('div', 'bar');
  const fill = el('div', 'fill');
  fill.style.width = `${Math.round(value * 100)}%`;
  bar.append(fill);
  row.append(el('span', 'label', label), bar, el('span', 'value', text));
  return row;
}
