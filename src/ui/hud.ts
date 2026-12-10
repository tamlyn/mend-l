export interface HotbarEntry {
  id: number;
  name: string;
  count: number;
  colour: string;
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
  private hotbarKey = '';
  private scanKey = '';

  constructor(root: HTMLElement) {
    this.energy.append(el('span', 'label', 'Energy'), el('div', 'track'));
    this.energy.lastElementChild?.append(this.energyFill);
    const bottom = el('div', 'bottom');
    bottom.append(this.hint, this.hotbar, this.energy);
    root.append(bottom, this.scan, this.toasts);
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
        swatch.style.background = e.colour;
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
      ...info.traits.map(([label, value, text]) => {
        const row = el('div', 'trait');
        const bar = el('div', 'bar');
        const fill = el('div', 'fill');
        fill.style.width = `${Math.round(value * 100)}%`;
        bar.append(fill);
        row.append(el('span', 'label', label), bar, el('span', 'value', text));
        return row;
      }),
    );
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

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}
