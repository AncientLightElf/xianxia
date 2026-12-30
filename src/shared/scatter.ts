import { GRID_STEP, PLAY_HALF, TILE_CELLS, TILE_ROW, TILE_SIZE, WORLD_SEED } from './config';
import { BAMBOO_GROVE, PADS, SPAWN, STRUCTURES } from './layout';
import { fbm, mulberry32, smoothstep } from './math';
import { tileHeight, type TerrainTile } from './terrain';

export const SPECIES = ['pine', 'oak', 'sakura', 'bamboo', 'rock'] as const;
export type Species = (typeof SPECIES)[number];
/** x, y, z, scale, yaw, tint */
export const SCATTER_STRIDE = 6;
export type Scatter = Record<Species, Float32Array>;

/** Trunk radius at scale 1; zero disables collision. */
export const TRUNK_RADIUS: Record<Species, number> = { pine: 0.34, oak: 0.38, sakura: 0.36, bamboo: 0, rock: 0 };

const SPOTS = 20;
const SPOT = TILE_SIZE / SPOTS;

/** Deterministic vegetation placement for one tile: identical on every client and on the server. */
export function generateScatter(tile: TerrainTile): Scatter {
  const rnd = mulberry32((Math.imul(tile.tx, 92837111) ^ Math.imul(tile.tz, 689287499) ^ (WORLD_SEED + 100)) >>> 0);
  const out: Record<Species, number[]> = { pine: [], oak: [], sakura: [], bamboo: [], rock: [] };
  const ox = tile.tx * TILE_SIZE;
  const oz = tile.tz * TILE_SIZE;
  const inReach = (x: number, z: number, r: number): boolean => x + r > ox && x - r < ox + TILE_SIZE && z + r > oz && z - r < oz + TILE_SIZE;
  const structures = STRUCTURES.map((s) => ({ x: s.x, z: s.z, r: Math.max(s.w, s.d) * 0.62 + 2.4 })).filter((s) => inReach(s.x, s.z, s.r));
  const pads = PADS.filter((p) => inReach(p.x, p.z, p.r));
  const blocked = (x: number, z: number): boolean =>
    structures.some((s) => Math.hypot(s.x - x, s.z - z) < s.r) || (Math.hypot(SPAWN.x - x, SPAWN.z - z) < 22 && Math.abs(SPAWN.x - x) < 9);

  for (let j = 0; j < SPOTS; j++)
    for (let i = 0; i < SPOTS; i++) {
      const x = ox + (i + rnd()) * SPOT;
      const z = oz + (j + rnd()) * SPOT;
      const pick = rnd();
      const size = rnd();
      const yaw = rnd() * Math.PI * 2;
      const tint = rnd();
      const kind = rnd();
      const y = tileHeight(tile, x, z);
      if (y < -0.4 || Math.max(Math.abs(x), Math.abs(z)) > PLAY_HALF + 60) continue;
      const road = tile.pathDistance[Math.round((z - oz) / GRID_STEP) * TILE_ROW + Math.min(TILE_CELLS, Math.round((x - ox) / GRID_STEP))]!;
      if (road < 3.6 || blocked(x, z)) continue;
      const ny = slope(tile, x, z);
      const rr = Math.hypot(x, z);

      const shore = y < 1.5;
      const onPad = pads.some((p) => Math.hypot(p.x - x, p.z - z) < p.r);
      if (pick > (shore ? 0.8 : 0.955 - (1 - ny) * 0.1)) {
        if (onPad) continue;
        out.rock.push(x, y - 0.15, z, 0.45 + size * size * 2.1, yaw, tint);
        continue;
      }
      if (shore || y > 190) continue;
      if (ny < 0.72) {
        // Shrubs and stunted trees cling to ledges.
        if (ny < 0.2 || pick > 0.7 * smoothstep(-0.3, 0.12, fbm(x * 0.03, z * 0.03, 2, WORLD_SEED + 121))) continue;
        if (pick < 0.46) out.oak.push(x, y - 0.5, z, 0.42 + size * 0.4, yaw, tint);
        else out.pine.push(x, y - 0.4, z, 0.34 + size * 0.3, yaw, tint);
        continue;
      }

      const grove = Math.hypot(x - BAMBOO_GROVE.x, z - BAMBOO_GROVE.z);
      const wildGrove = rr > 700 ? smoothstep(0.36, 0.46, fbm(x * 0.0042, z * 0.0042, 2, WORLD_SEED + 131)) : 0;
      if (grove < BAMBOO_GROVE.r || wildGrove > 0) {
        const fill = grove < BAMBOO_GROVE.r ? 1 - smoothstep(BAMBOO_GROVE.r * 0.6, BAMBOO_GROVE.r, grove) : wildGrove;
        if (pick < 0.95 * fill) out.bamboo.push(x, y - 0.05, z, 0.8 + size * 0.4, yaw, tint);
        if (fill > 0.3 || grove < BAMBOO_GROVE.r) continue;
      }
      if (onPad) {
        if (pick < 0.09) out.sakura.push(x, y - 0.1, z, 0.85 + size * 0.35, yaw, tint);
        continue;
      }
      const lakeside = rr < 700 ? 1 - smoothstep(105, 165, rr) : 1 - smoothstep(3, 8, y);
      const roadside = 1 - smoothstep(5, 13, road);
      const blossom = rr < 230 || (rr > 640 && fbm(x * 0.004, z * 0.004, 2, WORLD_SEED + 141) > 0);
      if (pick < 0.05 + 0.2 * Math.max(lakeside, 0.4) * roadside) {
        if (blossom) out.sakura.push(x, y - 0.1, z, 0.9 + size * 0.7, yaw, tint);
        continue;
      }
      const forest = smoothstep(-0.12, 0.3, fbm(x * 0.013, z * 0.013, 3, WORLD_SEED + 111)) * (0.18 + 0.82 * smoothstep(95, 190, rr));
      if (pick > 0.08 + forest * (rr > 640 ? 0.46 : 0.66)) continue;
      const conifer = rr < 640 ? smoothstep(130, 260, rr + y * 1.6) : smoothstep(-0.25, 0.25, fbm(x * 0.0023, z * 0.0023, 2, WORLD_SEED + 151) + (y - 16) * 0.012);
      if (kind < 0.12 + conifer * 0.8) out.pine.push(x, y - 0.2, z, 0.62 + size * 0.62, yaw, tint);
      else out.oak.push(x, y - 0.12, z, 0.75 + size * 0.7, yaw, tint);
    }

  return Object.fromEntries(SPECIES.map((s) => [s, Float32Array.from(out[s])])) as Scatter;
}

/** Vertical component of the surface normal. */
function slope(tile: TerrainTile, x: number, z: number): number {
  const e = 1.6;
  const dx = tileHeight(tile, x + e, z) - tileHeight(tile, x - e, z);
  const dz = tileHeight(tile, x, z + e) - tileHeight(tile, x, z - e);
  return 1 / Math.hypot(1, dx / (2 * e), dz / (2 * e));
}
