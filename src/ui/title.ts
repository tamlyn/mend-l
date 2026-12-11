export type TitleChoice = 'new' | 'continue';

/**
 * The title screen, over the planet turning slowly behind it. Starting a new
 * game over an existing one asks again first, since it throws the garden away.
 */
export function showTitle(canContinue: boolean): Promise<TitleChoice> {
  const screen = el('div', 'title-screen');
  const buttons = el('div', 'buttons');
  screen.append(
    el('h1', '', 'Space Garden'),
    el('p', 'tagline', 'A tiny barren planet, a handful of seeds, and all the time in the world.'),
    buttons,
    el('p', 'small', 'Desktop Chrome · mouse and keyboard'),
  );
  document.body.append(screen);

  return new Promise((resolve) => {
    let chosen = false;
    const choose = (choice: TitleChoice): void => {
      if (chosen) return;
      chosen = true;
      removeEventListener('keydown', onKey);
      screen.classList.add('gone');
      setTimeout(() => screen.remove(), 1000);
      resolve(choice);
    };
    const primary = el('button', 'primary', canContinue ? 'Continue' : 'New game');
    primary.addEventListener('click', () => choose(canContinue ? 'continue' : 'new'));
    buttons.append(primary);
    if (canContinue) {
      const fresh = el('button', '', 'New game');
      let sure = false;
      fresh.addEventListener('click', () => {
        if (sure) return choose('new');
        sure = true;
        fresh.textContent = 'Start again? Your garden will be lost';
      });
      buttons.append(fresh);
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.code === 'Enter' || e.code === 'Space') primary.click();
    };
    addEventListener('keydown', onKey);
  });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}
