import { TILE_SIZE } from '../shared/config';
import { landAt, type Biome } from '../shared/islands';
import { RIVERS, samplePolyline } from '../shared/layout';
import { clamp } from '../shared/math';

/** Flow vectors are stored on a coarse grid: this many cells per tile edge. */
export const FLOW_CELLS = 8;
export const FLOW_SCALE = 2;
const STILL: readonly [number, number] = [0.12, 0.08];
const encode = (v: number): number => Math.round((clamp(v / FLOW_SCALE, -1, 1) * 0.5 + 0.5) * 255);

const segments = RIVERS.map((r, k) => {
  const s = samplePolyline(r.points, 4);
  return s.slice(0, -1).map((p, i) => {
    const n = s[i + 1]!;
    const l = Math.hypot(n.x - p.x, n.z - p.z) || 1;
    return { x: p.x, z: p.z, fx: (n.x - p.x) / l, fz: (n.z - p.z) / l, reach: r.width * 2.4, speed: k === 0 ? 1.7 : 1.15 };
  });
}).flat();

/** Ground palette axes: snow(+)/ash(-) and desert(+)/autumn(-), so neighbouring values blend sensibly. */
const PALETTE: Record<Biome, readonly [number, number]> = {
  meadow: [0, 0], blossom: [0, 0], tropic: [0, 0], snow: [1, 0], ash: [-1, 0], desert: [0, 1], autumn: [0, -1],
};
const signed = (v: number): number => Math.round((v * 0.5 + 0.5) * 254);

/** RG: water flow for one tile, still water drifts slowly. BA: ground palette. */
export function riverFlow(tx: number, tz: number): Uint8Array {
  const out = new Uint8Array(FLOW_CELLS * FLOW_CELLS * 4);
  const cell = TILE_SIZE / FLOW_CELLS;
  const [x0, z0] = [tx * TILE_SIZE, tz * TILE_SIZE];
  const near = segments.filter((p) => p.x > x0 - 40 && p.x < x0 + TILE_SIZE + 40 && p.z > z0 - 40 && p.z < z0 + TILE_SIZE + 40);
  for (let j = 0, o = 0; j < FLOW_CELLS; j++)
    for (let i = 0; i < FLOW_CELLS; i++, o += 4) {
      let best = 1;
      let [fx, fz] = STILL;
      for (const p of near) {
        const d = Math.hypot(p.x - x0 - i * cell, p.z - z0 - j * cell) / p.reach;
        if (d >= best) continue;
        best = d;
        const s = p.speed * clamp(1.25 - d, 0, 1);
        fx = p.fx * s + STILL[0];
        fz = p.fz * s + STILL[1];
      }
      out[o] = encode(fx);
      out[o + 1] = encode(fz);
      const [frost, dry] = PALETTE[landAt(x0 + i * cell, z0 + j * cell).island.biome];
      out[o + 2] = signed(frost);
      out[o + 3] = signed(dry);
    }
  return out;
}
