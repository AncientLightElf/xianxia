import { describe, expect, it } from 'vitest';
import { CollisionWorld, generateWorldTile } from '../src/shared/collision';
import { TICK_DT, TILE_CELLS, TILE_ROW } from '../src/shared/config';
import { ISLANDS, landAt } from '../src/shared/islands';
import { LANDMARKS, PATHS, ROADS, SPAWN, STRUCTURES, samplePolyline } from '../src/shared/layout';
import { Button, createCharacter, stepCharacter, type CharacterState } from '../src/shared/motor';
import { SPECIES } from '../src/shared/scatter';

const world = new CollisionWorld((tx, tz) => generateWorldTile(tx, tz, 1));

/** Drives a character through waypoints the way a player would, returning the index it got stuck at. */
function follow(s: CharacterState, points: { x: number; z: number }[], buttons = 0): number {
  let seq = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    let ticks = 0;
    while (Math.hypot(p.x - s.x, p.z - s.z) > 1.2) {
      if (ticks++ > 420) return i;
      const d = Math.hypot(p.x - s.x, p.z - s.z);
      stepCharacter(s, { seq: seq++, moveX: (p.x - s.x) / d, moveZ: (p.z - s.z) / d, buttons }, world, TICK_DT);
    }
  }
  return -1;
}

describe('terrain tiles', () => {
  const spots = [[0, 0], [-1, 1], [3, 3], [-17, -11], [26, -14], [38, 38]] as const;

  it('are deterministic and free of NaN', () => {
    for (const [x, z] of spots) {
      const [a, b] = [generateWorldTile(x, z, 1), generateWorldTile(x, z, 1)];
      expect(a.heights).toEqual(b.heights);
      for (const s of SPECIES) expect(a.scatter[s]).toEqual(b.scatter[s]);
      expect(a.heights.every(Number.isFinite)).toBe(true);
    }
  });

  it('share identical edges and agree across detail levels', () => {
    for (const [x, z] of spots) {
      const [a, right, coarse] = [generateWorldTile(x, z, 1), generateWorldTile(x + 1, z, 1), generateWorldTile(x, z, 2)];
      for (let j = 0; j < TILE_ROW; j++) expect(a.heights[j * TILE_ROW + TILE_CELLS]).toBeCloseTo(right.heights[j * TILE_ROW]!, 3);
      for (let j = 0; j < TILE_ROW; j += 2) for (let i = 0; i < TILE_ROW; i += 2) expect(coarse.heights[j * TILE_ROW + i]).toBeCloseTo(a.heights[j * TILE_ROW + i]!, 3);
    }
  });

  it('generate quickly', () => {
    const time = (d: 1 | 2): number => {
      const t0 = performance.now();
      for (let i = 0; i < 60; i++) generateWorldTile(-20 + (i % 10) * 4, -20 + Math.floor(i / 10) * 6, d);
      return (performance.now() - t0) / 60;
    };
    time(2);
    const [fine, coarse] = [time(1), time(2)];
    console.log(`tile: ${fine.toFixed(1)} ms near, ${coarse.toFixed(1)} ms far`);
    expect(fine).toBeLessThan(80);
  });
});

describe('archipelago', () => {
  it('is surrounded by open sea', () => {
    for (let v = -40; v < 40; v += 4) for (const [x, z] of [[v, -40], [v, 39], [-40, v], [39, v]] as const) expect(Math.max(...generateWorldTile(x, z, 2).heights)).toBeLessThan(0);
  });

  it('gives every named island dry land under its label and a biome of its own', () => {
    const named = ISLANDS.filter((i) => i.label);
    expect(new Set(named.map((i) => i.biome)).size).toBe(named.length);
    for (const { id, label } of named) {
      const { inland, island } = landAt(...label!);
      expect(island.id).toBe(id);
      expect(inland, id).toBeGreaterThan(100);
    }
  });
});

describe('character motor', () => {
  const idle = { seq: 0, moveX: 0, moveZ: 0, buttons: 0 };

  it('spawns standing on the dock', () => {
    const s = createCharacter();
    for (let i = 0; i < 120; i++) stepCharacter(s, idle, world, TICK_DT);
    expect(s.grounded).toBe(true);
    expect(s.y).toBeCloseTo(SPAWN.y, 2);
    expect(Math.hypot(s.x - SPAWN.x, s.z - SPAWN.z)).toBeLessThan(0.01);
  });

  it('jumps once per press and lands', () => {
    const s = createCharacter();
    let peak = 0;
    let takeoffs = 0;
    for (let i = 0; i < 180; i++) {
      const was = s.grounded;
      stepCharacter(s, { ...idle, buttons: Button.Jump }, world, TICK_DT);
      if (was && !s.grounded) takeoffs++;
      peak = Math.max(peak, s.y - SPAWN.y);
    }
    expect(takeoffs).toBe(1);
    expect(peak).toBeGreaterThan(1.1);
    expect(s.grounded).toBe(true);
  });

  it('swims when it leaves the dock and can climb out', () => {
    const s = createCharacter();
    s.x = 0; s.z = 0; s.y = 2; s.grounded = false;
    for (let i = 0; i < 240; i++) stepCharacter(s, idle, world, TICK_DT);
    expect(s.swimming).toBe(true);
    for (let i = 0; i < 60 * 60 && s.swimming; i++) stepCharacter(s, { ...idle, moveZ: 1 }, world, TICK_DT);
    expect(s.swimming).toBe(false);
  });

  it('drains stamina while sprinting and falls back to running', () => {
    const s = createCharacter();
    s.x = 15; s.z = -121; s.y = 6;
    for (let i = 0; i < 60 * 12; i++) stepCharacter(s, { ...idle, moveX: Math.sin(i / 20), moveZ: Math.cos(i / 20), buttons: Button.Sprint }, world, TICK_DT);
    expect(s.exhausted || s.stamina < 60).toBe(true);
  });

  it('replays identically from the same commands', () => {
    const run = (): CharacterState => {
      const s = createCharacter();
      for (let i = 0; i < 900; i++) stepCharacter(s, { seq: i, moveX: Math.sin(i / 90), moveZ: Math.cos(i / 70), buttons: i % 80 === 0 ? 1 : 2 }, world, TICK_DT);
      return s;
    };
    expect(run()).toEqual(run());
  });

  it.each([...PATHS, ...ROADS].map((p, i) => [i, p] as const))('can walk path %i end to end in both directions', (_, points) => {
    const route = samplePolyline(points, 3);
    for (const way of [route, [...route].reverse()]) {
      const s = createCharacter();
      s.x = way[0]!.x; s.z = way[0]!.z;
      s.y = world.heightAt(s.x, s.z) + 0.5;
      const stuck = follow(s, way);
      expect(stuck, stuck >= 0 ? `stuck at ${JSON.stringify(way[stuck])} from ${s.x.toFixed(1)},${s.y.toFixed(1)},${s.z.toFixed(1)}` : '').toBe(-1);
    }
  });

  it('crosses both bridges and never falls into the river', () => {
    for (const b of STRUCTURES.filter((q) => q.kind === 'bridge')) {
      const dx = Math.cos(b.rot) * (b.w / 2 + 2);
      const dz = -Math.sin(b.rot) * (b.w / 2 + 2);
      const s = createCharacter();
      s.x = b.x - dx; s.z = b.z - dz; s.y = 6;
      expect(follow(s, [{ x: b.x, z: b.z }])).toBe(-1);
      expect(s.y).toBeGreaterThan(b.y! + b.n - 0.4);
      expect(follow(s, [{ x: b.x + dx, z: b.z + dz }])).toBe(-1);
    }
  });

  it('cannot walk through the main hall or off the world', () => {
    const s = createCharacter();
    s.x = 15; s.z = -130; s.y = 6;
    for (let i = 0; i < 600; i++) stepCharacter(s, { ...idle, moveZ: -1 }, world, TICK_DT);
    expect(s.z).toBeGreaterThan(-145);
    const r = createCharacter();
    r.x = 4950; r.z = 60; r.y = 400;
    for (let i = 0; i < 900; i++) stepCharacter(r, { ...idle, moveX: 1 }, world, TICK_DT);
    expect(r.x).toBeLessThanOrEqual(5000);
  });

  it('keeps landmarks above water', () => {
    for (const l of LANDMARKS) expect(world.groundAt(l.x, l.z, 100, 0), l.id).toBeGreaterThan(0);
  });
});
