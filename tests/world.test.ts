import { describe, expect, it } from 'vitest';
import { CollisionWorld, generateWorldTile } from '../src/shared/collision';
import { TICK_DT, TILE_CELLS, TILE_ROW } from '../src/shared/config';
import { ISLANDS, landAt } from '../src/shared/islands';
import { CREATURES, LANDMARKS, PATHS, ROADS, SPAWN, STRUCTURES, samplePolyline } from '../src/shared/layout';
import { cultivationOf, qiForLevel } from '../src/shared/cultivation';
import { Button, createCharacter, qiRate, stepCharacter, type CharacterState } from '../src/shared/motor';
import { SPECIES } from '../src/shared/scatter';
import { baseHeight } from '../src/shared/terrain';
import { parseRecord } from '../src/persistence/CharacterStore';

const world = new CollisionWorld((tx, tz) => generateWorldTile(tx, tz, 1));

/** Drives a character through waypoints the way a player would, returning the index it got stuck at. */
function follow(s: CharacterState, points: { x: number; z: number }[], buttons = 0, reach = 1.2): number {
  let seq = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    let ticks = 0;
    while (Math.hypot(p.x - s.x, p.z - s.z) > reach) {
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

  it('flies on the sword, clears mountains and lands unhurt', () => {
    const s = createCharacter();
    for (let i = 0; i < 90; i++) stepCharacter(s, { ...idle, buttons: Button.Fly }, world, TICK_DT);
    expect(s.stance).toBe('flying');
    for (let i = 0; i < 60 * 40; i++) stepCharacter(s, { ...idle, moveZ: -1, buttons: Button.Jump }, world, TICK_DT);
    expect(s.y).toBeGreaterThan(200);
    expect(s.z).toBeLessThan(-400);
    expect(s.y).toBeGreaterThan(world.heightAt(s.x, s.z));
    stepCharacter(s, { ...idle, buttons: Button.Fly }, world, TICK_DT);
    for (let i = 0; i < 60 * 90 && !s.grounded && !s.swimming; i++) stepCharacter(s, idle, world, TICK_DT);
    expect(s.grounded || s.swimming).toBe(true);
    expect(s.health).toBe(100);
  });

  it('never flies through a mountain at low altitude', () => {
    const s = createCharacter();
    stepCharacter(s, { ...idle, buttons: Button.Fly }, world, TICK_DT);
    for (let i = 0; i < 60 * 60; i++) {
      stepCharacter(s, { ...idle, moveX: Math.sin(i / 400), moveZ: Math.cos(i / 400) }, world, TICK_DT);
      expect(s.y).toBeGreaterThan(world.heightAt(s.x, s.z));
    }
  });

  it('lands on floating isles, which hang clear of the ground', () => {
    for (const isle of STRUCTURES.filter((q) => q.kind === 'isle')) {
      for (let a = 0; a < 6; a++) for (const [d, depth] of [[0, 1.7], [0.5, 1.1], [0.95, 0.35]] as const)
        expect(world.heightAt(isle.x + Math.cos(a) * d * isle.w / 2, isle.z + Math.sin(a) * d * isle.w / 2), `${isle.x},${isle.z}`).toBeLessThan(isle.y! - depth * isle.w / 2);
      const s = createCharacter();
      Object.assign(s, { x: isle.x + 6, z: isle.z, y: isle.y! + 12, stance: 'flying', grounded: false });
      for (let i = 0; i < 240 && s.stance === 'flying'; i++) stepCharacter(s, { ...idle, buttons: Button.Descend }, world, TICK_DT);
      for (let i = 0; i < 60; i++) stepCharacter(s, idle, world, TICK_DT);
      expect(s.grounded).toBe(true);
      expect(s.y).toBeGreaterThan(isle.y! - 0.1);
    }
  });

  it('gathers qi while meditating, faster on high ground, and advances in realm', () => {
    const gain = (y: number): number => qiRate(y);
    expect(gain(220)).toBeGreaterThan(gain(5) * 3);
    const s = createCharacter();
    for (let i = 0; i < 60 * 40; i++) stepCharacter(s, { ...idle, buttons: i === 5 ? Button.Meditate : 0 }, world, TICK_DT);
    expect(s.stance).toBe('meditating');
    expect(cultivationOf(s.qi).level).toBeGreaterThan(1);
    for (let level = 1; level <= 54; level++) expect(cultivationOf(qiForLevel(level)).level).toBe(level);
  });

  it('dashes forward and respects its cooldown', () => {
    const s = createCharacter();
    s.x = 15; s.z = -118; s.y = 6; s.yaw = Math.PI / 2;
    for (let i = 0; i < 30; i++) stepCharacter(s, idle, world, TICK_DT);
    const x = s.x;
    for (let i = 0; i < 30; i++) stepCharacter(s, { ...idle, buttons: i % 2 ? Button.Dash : 0 }, world, TICK_DT);
    expect(s.x - x).toBeGreaterThan(5);
    expect(s.x - x).toBeLessThan(11);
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

  it('climbs the stairs of Langya Pavilion from the plaza to the tower platform', () => {
    const s = createCharacter();
    Object.assign(s, { x: 430, z: 588, y: world.heightAt(430, 588) });
    const stairs = [[430, 638], [422, 644.8], [416.3, 646.7], [408.6, 647.4], [408.8, 649.6], [410.1, 650.7], [411, 657.6], [415.4, 658.7], [416.3, 660.8], [409.4, 663.6], [407.9, 670], [408, 695.6], [409.6, 696.8], [411.7, 697.6], [412.2, 702.5], [414.2, 702.4], [414.3, 694]] as const;
    const route = [[430, 588] as const, ...stairs].flatMap(([x, z], i, all) => {
      const [px, pz] = all[Math.max(0, i - 1)]!;
      const n = Math.ceil(Math.hypot(x - px, z - pz) / 4);
      return Array.from({ length: n }, (_, k) => ({ x: px + ((x - px) * (k + 1)) / n, z: pz + ((z - pz) * (k + 1)) / n }));
    });
    const stuck = follow(s, route, 0, 0.5);
    expect(stuck, `stuck at ${JSON.stringify(route[stuck])} from ${s.x.toFixed(1)}, ${s.y.toFixed(1)}, ${s.z.toFixed(1)}`).toBe(-1);
    expect(s.y).toBeGreaterThan(58);
  });

  it('gives every creature firm, dry ground clear of the roads', () => {
    const roads = PATHS.flatMap((p) => samplePolyline(p, 2));
    const found = STRUCTURES.filter((s) => s.creature);
    expect(new Set(found.map((s) => s.creature)).size).toBe(Object.keys(CREATURES).length);
    for (const s of found) {
      if (CREATURES[s.creature!].flying) expect(s.y! - world.heightAt(s.x, s.z), s.creature).toBeGreaterThan(12);
      else {
        expect(world.heightAt(s.x, s.z), s.creature).toBeGreaterThan(0.3);
        for (const p of roads) expect(Math.hypot(p.x - s.x, p.z - s.z), `${s.creature} at ${s.x}, ${s.z}`).toBeGreaterThan(s.w / 2 + 0.6);
      }
    }
  });

  it('keeps landmarks above water', () => {
    for (const l of LANDMARKS) expect(world.groundAt(l.x, l.z, 100, 0), l.id).toBeGreaterThan(0);
  });
});

describe('saved characters', () => {
  it('accepts first-release saves and rejects damaged ones', () => {
    const old = { version: 1, name: 'Wang Lin', state: { x: 1, y: 2, z: 3, yaw: 0, health: 90, stamina: 80 }, discovered: ['dock'], savedAt: 5 };
    expect(parseRecord(old)).toMatchObject({ name: 'Wang Lin', body: 'wanglin', state: { x: 1, qi: 0, stance: 'foot' }, discovered: ['dock'] });
    expect(parseRecord({ ...old, state: null })?.state).toBeNull();
    for (const bad of [null, 7, {}, { ...old, version: 9 }, { ...old, state: { ...old.state, x: 'a' } }]) expect(parseRecord(bad)).toBeNull();
  });
});

describe('landscape', () => {
  it('is mostly highland with only occasional beaches', () => {
    let [land, high, coast, beach] = [0, 0, 0, 0];
    for (let z = -4600; z < 4600; z += 137) for (let x = -4600; x < 4600; x += 137) {
      const { inland } = landAt(x, z);
      if (inland < 10) continue;
      const h = baseHeight(x, z);
      if (h < 0) continue;
      land++;
      if (h > 30) high++;
      if (inland < 60) {
        coast++;
        if (h < 6) beach++;
      }
    }
    expect(high / land).toBeGreaterThan(0.7);
    expect(beach / coast).toBeLessThan(0.25);
  });
});
