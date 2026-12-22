export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * A New game button that asks again before throwing the garden away: the
 * first click asks, the second starts again.
 */
export function newGameButton(onConfirm: () => void): { button: HTMLButtonElement; reset: () => void } {
  const button = el('button', 'btn');
  let sure = false;
  const reset = (): void => {
    sure = false;
    button.textContent = 'New game';
  };
  button.addEventListener('click', () => {
    if (sure) return onConfirm();
    sure = true;
    button.textContent = 'Start again? Your garden will be lost';
  });
  reset();
  return { button, reset };
}
