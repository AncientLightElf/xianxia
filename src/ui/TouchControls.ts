import type { InputManager } from '../input/InputManager';
import { Button } from '../shared/motor';

const REACH = 52;

/** Floating joystick plus action cluster. The stick appears wherever the thumb lands inside its zone. */
export class TouchControls {
  private readonly zone = document.querySelector<HTMLElement>('#stick-zone')!;
  private readonly stick = document.querySelector<HTMLElement>('#stick')!;
  private readonly knob = document.querySelector<HTMLElement>('#knob')!;
  private readonly sprint = document.querySelector<HTMLElement>('#btn-sprint')!;
  private pointer: number | null = null;
  private origin = { x: 0, y: 0 };
  private sprinting = false;

  constructor(private readonly input: InputManager) {
    this.zone.addEventListener('pointerdown', (e) => {
      if (this.pointer !== null) return;
      e.preventDefault();
      this.pointer = e.pointerId;
      try {
        this.zone.setPointerCapture(e.pointerId);
      } catch {
        // Not capturable; move events inside the zone still arrive.
      }
      const r = this.zone.getBoundingClientRect();
      this.origin = {
        x: Math.min(Math.max(e.clientX, r.left + REACH + 14), r.right - 14),
        y: Math.min(Math.max(e.clientY, r.top + 14), r.bottom - REACH - 14),
      };
      this.stick.style.left = `${this.origin.x - r.left}px`;
      this.stick.style.top = `${this.origin.y - r.top}px`;
      this.stick.classList.add('live');
      this.move(e);
    });
    this.zone.addEventListener('pointermove', (e) => e.pointerId === this.pointer && this.move(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) this.zone.addEventListener(type, (e) => e.pointerId === this.pointer && this.end());

    this.hold('#btn-jump', Button.Jump);
    this.hold('#btn-descend', Button.Descend);
    this.hold('#btn-attack', Button.Strike);
    this.hold('#btn-fly', Button.Fly);
    this.hold('#btn-block', Button.Block);
    this.sprint.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.setSprint(!this.sprinting);
    });
    window.addEventListener('blur', () => this.end());
  }

  private hold(selector: string, button: number): void {
    const el = document.querySelector<HTMLElement>(selector)!;
    const set = (down: boolean) => (e: Event) => {
      e.preventDefault();
      el.classList.toggle('down', down);
      this.input.setVirtual(button, down);
    };
    el.addEventListener('pointerdown', set(true));
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(type, set(false));
  }

  private setSprint(on: boolean): void {
    this.sprinting = on;
    this.sprint.classList.toggle('on', on);
    this.sprint.setAttribute('aria-pressed', String(on));
    this.input.setVirtual(Button.Sprint, on);
  }

  private move(e: PointerEvent): void {
    let x = e.clientX - this.origin.x;
    let y = e.clientY - this.origin.y;
    const l = Math.hypot(x, y);
    if (l > REACH) {
      x *= REACH / l;
      y *= REACH / l;
    }
    this.knob.style.transform = `translate(${x}px, ${y}px)`;
    const m = Math.min(1, l / REACH);
    const live = m < 0.14 ? 0 : 1 / REACH;
    this.input.setStick(x * live, -y * live);
  }

  private end(): void {
    this.pointer = null;
    this.stick.classList.remove('live');
    this.stick.style.left = this.stick.style.top = '';
    this.knob.style.transform = '';
    this.input.setStick(0, 0);
    if (this.sprinting) this.setSprint(false);
  }
}
