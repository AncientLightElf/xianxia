import { Game } from './core/Game';
import { loadSettings } from './persistence/settings';
import { toggleFullscreen } from './ui/Hud';
import { setLanguage, t, type TextKey } from './ui/i18n';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

async function boot(): Promise<void> {
  const settings = loadSettings();
  setLanguage(settings.language);
  const [bar, percent, text, enter] = [$('boot-bar'), $('boot-percent'), $('boot-text'), $<HTMLButtonElement>('boot-enter')];

  const offer = (label: TextKey, action: () => void): void => {
    enter.textContent = t(label);
    enter.hidden = false;
    enter.onclick = action;
  };
  const fail = (key: TextKey, error?: unknown): void => {
    if (error) console.error(error);
    text.textContent = t(key);
    percent.textContent = '';
    document.querySelector<HTMLElement>('.load')!.style.bottom = '22%';
    if (key === 'failed') offer('retry', () => location.reload());
  };

  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) return fail('noWebgl');
  probe.getExtension('WEBGL_lose_context')?.loseContext();

  try {
    const game = new Game($<HTMLCanvasElement>('game'), settings);
    if (import.meta.env.DEV || location.hash === '#debug') Object.assign(window, { game });
    await game.load((f) => {
      bar.style.transform = `scaleX(${f})`;
      percent.textContent = `${Math.round(f * 100)}%`;
    });
    document.querySelector<HTMLElement>('.load')!.hidden = true;
    offer('enter', () => {
      if (matchMedia('(pointer: coarse)').matches) void toggleFullscreen(true);
      game.start();
      const screen = $('boot');
      screen.classList.add('gone');
      setTimeout(() => screen.remove(), 900);
    });
    enter.focus({ preventScroll: true });
  } catch (error) {
    fail('failed', error);
  }
}

void boot();
