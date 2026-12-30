import { Button } from '../shared/motor';

/** Device-independent intent for one rendered frame. */
export interface InputFrame {
  /** Right / forward, length 0..1. */
  moveX: number;
  moveY: number;
  lookX: number;
  lookY: number;
  zoom: number;
  buttons: number;
}

export type UiAction = 'map' | 'settings' | 'cultivation' | 'recall' | 'lantern' | 'clean' | 'perf' | 'close' | 'backpack' | 'craft' | 'build' | 'rotate' | 'interact' | 'secondary' | `slot${number}`;

/** Ctrl descends as on most games, Z does the same because Ctrl+W would close the browser tab. */
const KEY_BUTTONS: Record<string, number> = {
  Space: Button.Jump, ShiftLeft: Button.Sprint, ShiftRight: Button.Sprint, KeyF: Button.Fly, KeyH: Button.Mount, ControlLeft: Button.Descend, KeyZ: Button.Descend, KeyJ: Button.Strike,
  KeyQ: Button.Wave, KeyV: Button.Dash, KeyT: Button.Meditate, KeyG: Button.Salute,
};
const KEY_ACTIONS: Record<string, UiAction> = {
  KeyM: 'map', KeyO: 'settings', KeyK: 'cultivation', KeyN: 'recall', KeyL: 'lantern', KeyU: 'clean', F3: 'perf', Escape: 'close', KeyI: 'backpack', Tab: 'backpack', KeyC: 'craft', KeyB: 'build', KeyR: 'rotate', KeyE: 'interact',
  ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`Digit${i + 1}`, `slot${i}` as UiAction])),
};
const MOUSE_SPEED = 0.0024;
const TOUCH_SPEED = 0.0062;

/** Merges keyboard, mouse and touch into InputFrame values. */
export class InputManager {
  onAction: ((action: UiAction) => void) | null = null;
  onTouch: (() => void) | null = null;
  enabled = false;
  sensitivity = 1;

  private readonly keys = new Set<string>();
  private readonly frame: InputFrame = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, zoom: 0, buttons: 0 };
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private stick = { x: 0, y: 0 };
  private virtual = 0;
  /** Mouse buttons held while the pointer is locked. */
  private mouse = 0;
  /** Presses since the last poll, so a tap shorter than one slow frame still counts. */
  private tapped = 0;
  private lookX = 0;
  private lookY = 0;
  private zoom = 0;
  private walk = false;
  private pinch = 0;

  constructor(private readonly surface: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => document.hidden && this.reset());
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === surface) this.look(e.movementX * MOUSE_SPEED, e.movementY * MOUSE_SPEED);
    });
    surface.addEventListener('pointerdown', this.onPointerDown);
    surface.addEventListener('pointermove', this.onPointerMove);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) surface.addEventListener(type, (e) => this.release(e.pointerId));
    window.addEventListener('mouseup', (e) => { this.mouse &= ~(e.button === 0 ? Button.Strike : e.button === 2 ? Button.Block : 0); });
    document.addEventListener('pointerlockchange', () => { this.mouse = 0; });
    surface.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom += Math.sign(e.deltaY) * 0.11;
    }, { passive: false });
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setStick(x: number, y: number): void {
    this.stick = { x, y };
  }

  setVirtual(button: number, down: boolean): void {
    this.virtual = down ? this.virtual | button : this.virtual & ~button;
    if (down) this.tapped |= button;
  }

  tap(button: number): void {
    this.tapped |= button;
  }

  /** Returns this frame's intent and clears accumulated look deltas. */
  poll(): InputFrame {
    const f = this.frame;
    const axis = (neg: string[], posKeys: string[]): number => Number(posKeys.some((k) => this.keys.has(k))) - Number(neg.some((k) => this.keys.has(k)));
    let x = axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    let y = axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
    const l = Math.hypot(x, y);
    if (l > 0) {
      const k = (this.walk ? 0.5 : 1) / l;
      x *= k;
      y *= k;
    }
    x += this.stick.x;
    y += this.stick.y;
    const m = Math.max(1, Math.hypot(x, y));
    let buttons = this.virtual | this.tapped | this.mouse;
    this.tapped = 0;
    for (const k of this.keys) buttons |= KEY_BUTTONS[k] ?? 0;
    f.moveX = this.enabled ? x / m : 0;
    f.moveY = this.enabled ? y / m : 0;
    f.buttons = this.enabled ? buttons : 0;
    f.lookX = this.enabled ? this.lookX : 0;
    f.lookY = this.enabled ? this.lookY : 0;
    f.zoom = this.enabled ? this.zoom : 0;
    this.lookX = this.lookY = this.zoom = 0;
    return f;
  }

  private press(button: number): void {
    this.mouse |= button;
    this.tapped |= button;
  }

  private look(x: number, y: number): void {
    this.lookX += x * this.sensitivity;
    this.lookY += y * this.sensitivity;
  }

  private reset(): void {
    this.keys.clear();
    this.pointers.clear();
    this.stick = { x: 0, y: 0 };
    this.virtual = this.tapped = this.mouse = 0;
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.code !== 'Escape') return;
    if (!this.enabled) return;
    if (e.code in KEY_BUTTONS || e.code.startsWith('Arrow') || e.code === 'F3' || e.code === 'Tab') e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    this.tapped |= KEY_BUTTONS[e.code] ?? 0;
    if (e.code === 'KeyX') this.walk = !this.walk;
    const action = KEY_ACTIONS[e.code];
    if (action) this.onAction?.(action);
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      this.surface.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic or already-released pointers cannot be captured; tracking still works.
    }
    if (e.pointerType === 'mouse') {
      // Pointer lock may be refused (iframes, automation); dragging keeps working either way.
      if (e.button === 2) {
        this.press(Button.Block);
        this.onAction?.('secondary');
      } else if (e.button === 0 && document.pointerLockElement === this.surface) this.press(Button.Strike);
      else if (e.button === 0) void Promise.resolve(this.surface.requestPointerLock?.()).catch(() => undefined);
    } else this.onTouch?.();
    this.pinch = this.span();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p || document.pointerLockElement === this.surface) return;
    const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pointers.size === 2) {
      const span = this.span();
      if (this.pinch > 0 && span > 0) this.zoom += Math.log(this.pinch / span);
      this.pinch = span;
      return;
    }
    const k = e.pointerType === 'mouse' ? MOUSE_SPEED * 1.6 : TOUCH_SPEED;
    this.look(dx * k, dy * k);
  };

  private release(id: number): void {
    this.pointers.delete(id);
    this.pinch = this.span();
  }

  private span(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }
}
