import type { Wildness } from '../sim/wildness';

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

  private readonly hotbar = el('div', 'hotbar');
  private readonly energy = el('div', 'energy');
  private readonly energyFill = el('div', 'fill');
  private readonly scan = el('div', 'scan');
  private readonly hint = el('div', 'hint');
  private readonly toasts = el('div', 'toasts');
  private readonly markers = el('div', 'markers');
  private readonly pollen = el('div', 'pollen');
  private readonly wildness = el('div', 'wildness');
  private readonly celebration = el('div', 'celebration');
  private wildnessKey = '';
  private hotbarKey = '';
  private scanKey = '';

  constructor(root: HTMLElement) {
    this.energy.append(el('span', 'label', 'Energy'), el('div', 'track'));
    this.energy.lastElementChild?.append(this.energyFill);
    const bottom = el('div', 'bottom');
    bottom.append(this.hint, this.pollen, this.hotbar, this.energy);
    this.pollen.hidden = true;
    root.append(this.markers, bottom, this.scan, this.toasts, this.wildness, this.celebration);
    this.celebration.hidden = true;
    this.wildness.hidden = true;
    this.scan.hidden = true;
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

  setPollen(pollen: { name: string; color: string } | null): void {
    const text = pollen ? `Carrying ${pollen.name} pollen` : '';
    this.pollen.hidden = !pollen;
    if (!pollen || this.pollen.textContent === text) return;
    const swatch = el('span', 'swatch');
    swatch.style.background = pollen.color;
    this.pollen.replaceChildren(swatch, text);
  }

  /** the planet-view readout; null hides it */
  setWildness(w: Wildness | null): void {
    this.wildness.hidden = !w;
    if (!w) return;
    const key = JSON.stringify(w, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 100) : v));
    if (key === this.wildnessKey) return;
    this.wildnessKey = key;
    this.wildness.replaceChildren(
      el('div', 'label', 'Wildness'),
      el('div', 'score', `${Math.round(w.score * 100)}%`),
      traitRow('Cover', w.coverage, `${Math.round(w.coverage * 100)}%`),
      traitRow('Diversity', w.diversity, `${w.species} species`),
      traitRow('Fauna', w.fauna, w.animals === 1 ? '1 animal' : `${w.animals} animals`),
    );
  }

  get celebrating(): boolean {
    return !this.celebration.hidden;
  }

  /** the end of the game: the planet is rewilded */
  celebrate(stats: { minutes: number; species: number; animals: number }, onRestart: () => void): void {
    const keep = el('button', 'primary', 'Keep gardening');
    const restart = el('button', '', 'Start again');
    keep.addEventListener('click', () => (this.celebration.hidden = true));
    restart.addEventListener('click', onRestart);
    const buttons = el('div', 'buttons');
    buttons.append(keep, restart);
    this.celebration.replaceChildren(
      el('div', 'label', 'Rewilded'),
      el('div', 'title', 'The planet is alive'),
      el('p', 'stats', `${duration(stats.minutes)} · ${stats.species} species · ${stats.animals} animals`),
      el('p', '', 'It can look after itself now.'),
      buttons,
    );
    this.celebration.hidden = false;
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

function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

/** a labelled bar from 0 to 1 */
function traitRow(label: string, value: number, text: string): HTMLElement {
  const row = el('div', 'trait');
  const bar = el('div', 'bar');
  const fill = el('div', 'fill');
  fill.style.width = `${Math.round(value * 100)}%`;
  bar.append(fill);
  row.append(el('span', 'label', label), bar, el('span', 'value', text));
  return row;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}
