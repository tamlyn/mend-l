import { el, newGameButton } from './dom';

export type TitleChoice = 'new' | 'continue';

/**
 * The title screen, over the planet turning slowly behind it. Starting a new
 * game over an existing one asks again first, since it throws the garden away.
 */
export function showTitle(canContinue: boolean): Promise<TitleChoice> {
  const screen = el('div', 'title-screen');
  const buttons = el('div', 'buttons');
  screen.append(
    el('h1', '', 'Mend-L'),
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
    const primary = el('button', 'btn primary', canContinue ? 'Continue' : 'New game');
    primary.addEventListener('click', () => choose(canContinue ? 'continue' : 'new'));
    buttons.append(primary);
    if (canContinue) {
      buttons.append(newGameButton(() => choose('new')).button);
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.code === 'Enter' || e.code === 'Space') primary.click();
    };
    addEventListener('keydown', onKey);
  });
}

/**
 * Waits for a click or key press before the intro of a new game that came
 * from a reload, because browsers only allow sound after one.
 */
export function waitToBegin(): Promise<void> {
  const screen = el('div', 'title-screen');
  const button = el('button', 'btn primary', 'Begin');
  const buttons = el('div', 'buttons');
  buttons.append(button);
  screen.append(el('h1', '', 'Mend-L'), buttons, el('p', 'small', 'Click or press any key'));
  document.body.append(screen);
  return new Promise((resolve) => {
    const begin = (): void => {
      removeEventListener('pointerdown', begin);
      removeEventListener('keydown', begin);
      screen.classList.add('gone');
      setTimeout(() => screen.remove(), 1000);
      resolve();
    };
    addEventListener('pointerdown', begin);
    addEventListener('keydown', begin);
  });
}
