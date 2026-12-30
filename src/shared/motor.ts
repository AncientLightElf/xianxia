import type { CollisionWorld } from './collision';
import { PLAY_HALF, WATER_LEVEL } from './config';
import { SPAWN } from './layout';
import { approach, clamp, wrapAngle } from './math';

export const Button = { Jump: 1, Sprint: 2, Mount: 4, Meditate: 8 } as const;

/**
 * One simulation tick of intent. This is the exact message a networked client will send:
 * the server replays it through `stepCharacter` and stays authoritative.
 */
export interface InputCommand {
  seq: number;
  /** World-space move direction, length 0..1 (analog walk/run). */
  moveX: number;
  moveZ: number;
  buttons: number;
}

export type Stance = 'foot' | 'mounted' | 'meditating';

/** Plain serialisable data: network snapshot, save record and render input are all this one shape. */
export interface CharacterState {
  seq: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number;
  grounded: boolean;
  swimming: boolean;
  stance: Stance;
  health: number;
  stamina: number;
  exhausted: boolean;
  /** Buttons held on the previous tick, for edge detection. */
  held: number;
}

export const MAX_HEALTH = 100;
export const MAX_STAMINA = 100;

interface Gait { walk: number; run: number; sprint: number; accel: number; turn: number; jump: number; radius: number; height: number }
export const GAITS: Record<'foot' | 'mounted', Gait> = {
  foot: { walk: 1.9, run: 5, sprint: 8, accel: 34, turn: 13, jump: 7.6, radius: 0.36, height: 1.85 },
  mounted: { walk: 2.6, run: 8.4, sprint: 13.5, accel: 17, turn: 4.4, jump: 8.4, radius: 0.75, height: 2.4 },
};

const GRAVITY = 21;
const STEP = 0.55;
const SWIM_SPEED = 2.5;
const SWIM_DEPTH = 1.2;
const MIN_WALKABLE = 0.66;
const SAFE_FALL_SPEED = 15.5;

export const createCharacter = (): CharacterState => ({
  seq: 0, x: SPAWN.x, y: SPAWN.y, z: SPAWN.z, vx: 0, vy: 0, vz: 0, yaw: SPAWN.yaw,
  grounded: true, swimming: false, stance: 'foot', health: MAX_HEALTH, stamina: MAX_STAMINA, exhausted: false, held: 0,
});

const normal = { x: 0, y: 1, z: 0 };

/** Advances `s` in place by one fixed tick. Deterministic; touches neither DOM nor renderer. */
export function stepCharacter(s: CharacterState, cmd: InputCommand, world: CollisionWorld, dt: number): void {
  s.seq = cmd.seq;
  const pressed = cmd.buttons & ~s.held;
  s.held = cmd.buttons;

  let mx = cmd.moveX;
  let mz = cmd.moveZ;
  let amount = Math.hypot(mx, mz);
  if (amount > 1) {
    mx /= amount;
    mz /= amount;
    amount = 1;
  }

  if (pressed & Button.Mount && !s.swimming) s.stance = s.stance === 'mounted' ? 'foot' : 'mounted';
  if (pressed & Button.Meditate && s.grounded && !s.swimming && s.stance !== 'mounted') s.stance = s.stance === 'meditating' ? 'foot' : 'meditating';
  if (s.stance === 'meditating' && (amount > 0.1 || pressed & Button.Jump)) s.stance = 'foot';

  const gait = GAITS[s.stance === 'mounted' ? 'mounted' : 'foot'];
  const moving = amount > 0.05 && s.stance !== 'meditating';

  if (s.stamina <= 0) s.exhausted = true;
  else if (s.stamina > 25) s.exhausted = false;
  const sprinting = moving && !s.swimming && !s.exhausted && (cmd.buttons & Button.Sprint) !== 0 && amount > 0.5;
  s.stamina = clamp(s.stamina + (sprinting ? -11 : s.stance === 'meditating' ? 30 : 13) * dt, 0, MAX_STAMINA);
  s.health = clamp(s.health + (s.stance === 'meditating' ? 9 : 0.6) * dt, 0, MAX_HEALTH);

  let speed = 0;
  if (moving) {
    if (s.swimming) speed = SWIM_SPEED * amount;
    else if (sprinting) speed = gait.sprint;
    else speed = amount < 0.55 ? gait.walk * Math.max(0.6, amount / 0.55) : gait.walk + (gait.run - gait.walk) * clamp((amount - 0.55) / 0.35, 0, 1);
  }

  if (moving) {
    const delta = wrapAngle(Math.atan2(mx, mz) - s.yaw);
    s.yaw = wrapAngle(s.yaw + clamp(delta, -gait.turn * dt, gait.turn * dt));
  }

  // On foot velocity follows the stick; a horse can only push along its own heading.
  const dirX = s.stance === 'mounted' ? Math.sin(s.yaw) : moving ? mx / amount : 0;
  const dirZ = s.stance === 'mounted' ? Math.cos(s.yaw) : moving ? mz / amount : 0;
  const accel = gait.accel * (s.grounded || s.swimming ? 1 : 0.28) * dt;
  s.vx = approach(s.vx, dirX * speed, accel);
  s.vz = approach(s.vz, dirZ * speed, accel);

  if (pressed & Button.Jump && (s.grounded || s.swimming)) {
    s.vy = s.swimming ? gait.jump * 0.75 : gait.jump;
    s.grounded = false;
  }

  const [px, pz] = [s.x, s.z];
  s.x += s.vx * dt;
  s.z += s.vz * dt;
  const feet = s.y;
  world.resolve(s, feet, gait.radius, gait.height, STEP);

  s.x = clamp(s.x, -PLAY_HALF, PLAY_HALF);
  s.z = clamp(s.z, -PLAY_HALF, PLAY_HALF);

  let ground = world.groundAt(s.x, s.z, feet, STEP);
  const bare = world.heightAt(s.x, s.z);
  world.normalAt(s.x, s.z, normal);
  const steep = normal.y < MIN_WALKABLE && ground <= bare + 0.02;

  // Cliffs: refuse to climb, slide along them instead.
  if (steep && bare > world.heightAt(px, pz) + 1e-3 && feet < bare + 0.4) {
    const l = Math.hypot(normal.x, normal.z) || 1;
    const [nx, nz] = [normal.x / l, normal.z / l];
    const into = (s.x - px) * nx + (s.z - pz) * nz;
    if (into < 0) {
      s.x -= into * nx;
      s.z -= into * nz;
      const v = s.vx * nx + s.vz * nz;
      if (v < 0) {
        s.vx -= v * nx;
        s.vz -= v * nz;
      }
    }
    ground = world.groundAt(s.x, s.z, feet, STEP);
  }

  const float = WATER_LEVEL - SWIM_DEPTH;
  s.vy -= GRAVITY * dt;
  s.y += s.vy * dt;

  if (ground < float && s.y <= float + 0.02 && s.vy <= 0.5) {
    if (s.vy < -6) s.vy *= 0.5;
    s.swimming = true;
    s.grounded = false;
    s.vy = clamp((float - s.y) * 6, -4, 3);
    if (s.y > float - 0.05) {
      s.y = float;
      s.vy = 0;
    }
    return;
  }
  s.swimming = false;

  const snap = s.grounded && s.vy <= 0 ? 0.45 : 0;
  if (s.y <= ground + snap && s.vy <= 0) {
    const impact = -s.vy;
    if (!s.grounded && impact > SAFE_FALL_SPEED) s.health = Math.max(0, s.health - (impact - SAFE_FALL_SPEED) * 6);
    s.y = ground;
    s.vy = 0;
    s.grounded = true;
    if (steep) {
      s.vx += normal.x * GRAVITY * 0.9 * dt;
      s.vz += normal.z * GRAVITY * 0.9 * dt;
      s.x += normal.x * 3.2 * dt;
      s.z += normal.z * 3.2 * dt;
      s.y = Math.min(s.y, world.groundAt(s.x, s.z, s.y, STEP));
    }
  } else s.grounded = false;

  if (s.health <= 0) Object.assign(s, createCharacter(), { seq: s.seq, held: s.held });
}
