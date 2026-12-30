import { itemOf } from './shared/survival/items';
import { PROCESSES, RECIPES } from './shared/survival/recipes';
import { Game } from './core/Game';
import { loadSettings } from './persistence/settings';
import { setLanguage, t } from './ui/i18n';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

async function boot(): Promise<void> {
  const settings = loadSettings();
  setLanguage(settings.language);
  const [bar, percent, text, retry] = [$('boot-bar'), $('boot-percent'), $('boot-text'), $<HTMLButtonElement>('boot-retry')];

  const fail = (key: 'failed' | 'noWebgl', error?: unknown): void => {
    if (error) console.error(error);
    text.textContent = t(key);
    percent.textContent = '';
    document.querySelector<HTMLElement>('.load')!.style.bottom = '22%';
    if (key !== 'failed') return;
    retry.textContent = t('retry');
    retry.hidden = false;
    retry.onclick = () => location.reload();
  };

  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) return fail('noWebgl');
  probe.getExtension('WEBGL_lose_context')?.loseContext();

  try {
    const game = new Game($<HTMLCanvasElement>('game'), settings);
    if (import.meta.env.DEV || location.hash === '#debug') Object.assign(window, { game, itemOf, RECIPES, PROCESSES });
    await game.load((f) => {
      bar.style.transform = `scaleX(${f})`;
      percent.textContent = `${Math.round(f * 100)}%`;
    });
    game.start();
    const screen = $('boot');
    screen.classList.add('gone');
    setTimeout(() => screen.remove(), 900);
  } catch (error) {
    fail('failed', error);
  }
}

void boot();
