import type { CollisionWorld } from './collision';
import { PLAY_HALF, WATER_LEVEL } from './config';
import { powerOf } from './cultivation';
import { SPAWN } from './layout';
import { approach, clamp, wrapAngle } from './math';

export const Button = { Jump: 1, Sprint: 2, Mount: 4, Meditate: 8, Fly: 16, Descend: 32, Strike: 64, Wave: 128, Dash: 256, Salute: 512 } as const;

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

export type Stance = 'foot' | 'mounted' | 'meditating' | 'flying';
/** One-shot techniques; `actTime` counts up from the moment they start. */
export type Act = 'none' | 'strike' | 'wave' | 'dash' | 'salute';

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
  /** Cultivated spiritual energy; the realm follows from it. */
  qi: number;
  act: Act;
  actTime: number;
  /** Seconds until each technique is ready again. */
  waveCooldown: number;
  dashCooldown: number;
  /** Falling under a lightness technique: slow, and landing never hurts. */
  gliding: boolean;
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
const GLIDE_SPEED = 9;
const HOVER = 0.55;
const CEILING = 620;

export const FLIGHT = { cruise: 15, sprint: 27, climb: 9, accel: 22, turn: 3.4 } as const;
export const TECHNIQUES: Record<Exclude<Act, 'none'>, { duration: number; cooldown: number; stamina: number }> = {
  strike: { duration: 0.5, cooldown: 0, stamina: 4 }, wave: { duration: 0.6, cooldown: 3, stamina: 18 },
  dash: { duration: 0.26, cooldown: 1.6, stamina: 14 }, salute: { duration: 2.6, cooldown: 0, stamina: 0 },
};
const DASH_SPEED = 27;

export const createCharacter = (): CharacterState => ({
  seq: 0, x: SPAWN.x, y: SPAWN.y, z: SPAWN.z, vx: 0, vy: 0, vz: 0, yaw: SPAWN.yaw,
  grounded: true, swimming: false, stance: 'foot', health: MAX_HEALTH, stamina: MAX_STAMINA, exhausted: false, held: 0,
  qi: 0, act: 'none', actTime: 0, waveCooldown: 0, dashCooldown: 0, gliding: false,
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

  if (pressed & Button.Mount && !s.swimming && s.stance !== 'flying') s.stance = s.stance === 'mounted' ? 'foot' : 'mounted';
  if (pressed & Button.Fly) {
    if (s.stance === 'flying') {
      s.stance = 'foot';
      s.gliding = true;
    } else {
      s.stance = 'flying';
      s.swimming = false;
      s.vy = 5;
    }
  }
  if (pressed & Button.Meditate && s.grounded && !s.swimming && s.stance !== 'mounted') s.stance = s.stance === 'meditating' ? 'foot' : 'meditating';
  if (s.stance === 'meditating' && (amount > 0.1 || pressed & Button.Jump)) s.stance = 'foot';

  const power = powerOf(s.qi);
  stepTechniques(s, pressed, amount > 0.1, dt);
  if (s.stance === 'flying') {
    fly(s, cmd.buttons, mx, mz, amount, power, world, dt);
    return;
  }

  const gait = GAITS[s.stance === 'mounted' ? 'mounted' : 'foot'];
  const moving = amount > 0.05 && s.stance !== 'meditating' && s.act !== 'dash';

  if (s.stamina <= 0) s.exhausted = true;
  else if (s.stamina > 25) s.exhausted = false;
  const sprinting = moving && !s.swimming && !s.exhausted && (cmd.buttons & Button.Sprint) !== 0 && amount > 0.5;
  s.stamina = clamp(s.stamina + (sprinting ? -11 / power : s.stance === 'meditating' ? 30 : 13) * dt, 0, MAX_STAMINA);
  s.health = clamp(s.health + (s.stance === 'meditating' ? 9 : 0.6) * dt, 0, MAX_HEALTH);

  if (s.stance === 'meditating') s.qi += qiRate(s.y) * dt;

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
  if (s.act === 'dash') {
    s.vx = Math.sin(s.yaw) * DASH_SPEED;
    s.vz = Math.cos(s.yaw) * DASH_SPEED;
  }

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
  if (s.gliding) s.vy = Math.max(s.vy, -GLIDE_SPEED);
  s.y += s.vy * dt;

  if (ground < float && s.y <= float + 0.02 && s.vy <= 0.5) {
    if (s.vy < -6) s.vy *= 0.5;
    s.swimming = true;
    s.gliding = false;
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
    s.gliding = false;
    if (steep) {
      s.vx += normal.x * GRAVITY * 0.9 * dt;
      s.vz += normal.z * GRAVITY * 0.9 * dt;
      s.x += normal.x * 3.2 * dt;
      s.z += normal.z * 3.2 * dt;
      s.y = Math.min(s.y, world.groundAt(s.x, s.z, s.y, STEP));
    }
  } else s.grounded = false;

  if (s.health <= 0) Object.assign(s, createCharacter(), { seq: s.seq, held: s.held, qi: s.qi });
}

/** Qi is richer near the heavens: meditating on a summit is worth several times the valley floor. */
export const qiRate = (y: number): number => 1 + 3 * clamp(y / 220, 0, 1);

function stepTechniques(s: CharacterState, pressed: number, moving: boolean, dt: number): void {
  s.waveCooldown = Math.max(0, s.waveCooldown - dt);
  s.dashCooldown = Math.max(0, s.dashCooldown - dt);
  if (s.act !== 'none') {
    s.actTime += dt;
    if (s.actTime >= TECHNIQUES[s.act].duration || (s.act === 'salute' && moving)) {
      if (s.act === 'dash') {
        s.vx *= 0.35;
        s.vz *= 0.35;
      }
      s.act = 'none';
    }
  }
  const begin = (act: Exclude<Act, 'none'>): boolean => {
    if (s.act !== 'none' && s.act !== 'salute') return false;
    if (s.stamina < TECHNIQUES[act].stamina) return false;
    s.stamina -= TECHNIQUES[act].stamina;
    s.act = act;
    s.actTime = 0;
    if (s.stance === 'meditating') s.stance = 'foot';
    return true;
  };
  if (s.swimming || s.stance === 'mounted') return;
  if (pressed & Button.Wave && s.waveCooldown === 0 && begin('wave')) s.waveCooldown = TECHNIQUES.wave.cooldown;
  if (pressed & Button.Strike) begin('strike');
  if (s.stance === 'flying') return;
  if (pressed & Button.Dash && s.dashCooldown === 0 && begin('dash')) s.dashCooldown = TECHNIQUES.dash.cooldown;
  if (pressed & Button.Salute && s.grounded) begin('salute');
}

/** Sword flight: level by default, Jump climbs, Descend sinks and lands on whatever is below. */
function fly(s: CharacterState, buttons: number, mx: number, mz: number, amount: number, power: number, world: CollisionWorld, dt: number): void {
  s.swimming = s.grounded = false;
  if (s.stamina <= 0) s.exhausted = true;
  else if (s.stamina > 25) s.exhausted = false;
  const fast = amount > 0.5 && !s.exhausted && (buttons & Button.Sprint) !== 0;
  s.stamina = clamp(s.stamina + (fast ? -7 / power : 10) * dt, 0, MAX_STAMINA);
  s.health = clamp(s.health + 0.6 * dt, 0, MAX_HEALTH);
  if (amount > 0.05) {
    const delta = wrapAngle(Math.atan2(mx, mz) - s.yaw);
    s.yaw = wrapAngle(s.yaw + clamp(delta, -FLIGHT.turn * dt, FLIGHT.turn * dt));
  }
  const speed = (fast ? FLIGHT.sprint : FLIGHT.cruise * amount) * power;
  const going = amount > 0.05 ? speed : 0;
  s.vx = approach(s.vx, Math.sin(s.yaw) * going, FLIGHT.accel * dt);
  s.vz = approach(s.vz, Math.cos(s.yaw) * going, FLIGHT.accel * dt);
  const lift = Number((buttons & Button.Jump) !== 0) - Number((buttons & Button.Descend) !== 0);
  s.vy = approach(s.vy, lift * FLIGHT.climb * power, 26 * dt);

  const [px, pz] = [s.x, s.z];
  s.x = clamp(s.x + s.vx * dt, -PLAY_HALF, PLAY_HALF);
  s.z = clamp(s.z + s.vz * dt, -PLAY_HALF, PLAY_HALF);
  world.resolve(s, s.y, 0.6, GAITS.foot.height, 0.2);
  // Cliff faces stop the sword; gentle ground simply lifts it.
  if (world.heightAt(s.x, s.z) > s.y + 1.2) {
    world.normalAt(s.x, s.z, normal);
    const l = Math.hypot(normal.x, normal.z) || 1;
    const [nx, nz] = [normal.x / l, normal.z / l];
    const into = Math.min(0, (s.x - px) * nx + (s.z - pz) * nz);
    s.x -= into * nx;
    s.z -= into * nz;
    if (world.heightAt(s.x, s.z) > s.y + 1.2) [s.x, s.z] = [px, pz];
  }
  s.y = Math.min(s.y + s.vy * dt, CEILING);
  const floor = Math.max(WATER_LEVEL, world.groundAt(s.x, s.z, s.y, 0.6)) + HOVER;
  if (s.y > floor) return;
  s.y = floor;
  s.vy = Math.max(0, s.vy);
  if (lift < 0 && floor > WATER_LEVEL + HOVER) s.stance = 'foot';
}
