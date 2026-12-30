import type { InputFrame } from '../input/InputManager';
import type { CollisionWorld } from '../shared/collision';
import { TICK_DT } from '../shared/config';
import { clamp, lerp, wrapAngle } from '../shared/math';
import { createCharacter, stepCharacter, UNBOUND, type Abilities, type CharacterState, type InputCommand } from '../shared/motor';

const MAX_TICKS_PER_FRAME = 5;

/**
 * Fixed-tick local simulation with render interpolation. Each tick consumes one InputCommand; `onCommand` is the
 * seam where a network layer forwards commands and later reconciles against authoritative snapshots.
 */
export class LocalPlayer {
  readonly state: CharacterState;
  /** Interpolated copy used for rendering. */
  readonly view: CharacterState;
  onCommand: ((command: InputCommand) => void) | null = null;
  /** Runs after every simulated tick; blows, pickups and defeats are settled here. */
  onTick: ((state: CharacterState) => void) | null = null;
  abilities: Abilities = UNBOUND;
  private previous: CharacterState;
  private accumulator = 0;
  private seq = 0;
  private latched = 0;

  constructor(private readonly world: CollisionWorld, saved: Partial<CharacterState> = {}) {
    this.state = { ...createCharacter(), ...saved };
    this.previous = { ...this.state };
    this.view = { ...this.state };
  }

  update(input: InputFrame, cameraYaw: number, dt: number): void {
    // Taps shorter than a tick must still register, so presses are latched until a tick consumes them.
    this.latched |= input.buttons;
    const sin = Math.sin(cameraYaw);
    const cos = Math.cos(cameraYaw);
    const moveX = input.moveX * cos - input.moveY * sin;
    const moveZ = -input.moveX * sin - input.moveY * cos;

    // Tiles under the character may still be on their way after a respawn or travel.
    if (!this.world.ready(this.state.x, this.state.z)) return;

    this.accumulator = Math.min(this.accumulator + dt, TICK_DT * MAX_TICKS_PER_FRAME);
    while (this.accumulator >= TICK_DT) {
      this.accumulator -= TICK_DT;
      Object.assign(this.previous, this.state);
      const command: InputCommand = { seq: ++this.seq, moveX, moveZ, buttons: this.latched };
      stepCharacter(this.state, command, this.world, TICK_DT, this.abilities);
      this.onTick?.(this.state);
      this.onCommand?.(command);
      this.latched = input.buttons;
    }

    const t = clamp(this.accumulator / TICK_DT, 0, 1);
    const [a, b] = [this.previous, this.state];
    Object.assign(this.view, b);
    if (Math.hypot(b.x - a.x, b.z - a.z) > 5) return;
    this.view.x = lerp(a.x, b.x, t);
    this.view.y = lerp(a.y, b.y, t);
    this.view.z = lerp(a.z, b.z, t);
    this.view.yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * t;
  }
}
