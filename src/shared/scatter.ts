import { GRID_STEP, TILE_CELLS, tileOf, TILE_ROW, TILE_SIZE, WORLD_SEED } from './config';
import { islandsNear, landAt, VOLCANO, type Biome } from './islands';
import { BAMBOO_GROVE, PADS, SPAWN, STRUCTURES } from './layout';
import { fbm, mulberry32, smoothstep } from './math';
import { tileHeight, type TerrainTile } from './terrain';

export const SPECIES = ['pine', 'oak', 'sakura', 'bamboo', 'palm', 'rock'] as const;
export type Species = (typeof SPECIES)[number];
/** x, y, z, scale, yaw, tint. The integer part of the tint selects a foliage palette. */
export const SCATTER_STRIDE = 6;
/** Stable name of anything rooted in the world; coordinates never move between sessions or detail levels. */
export const nodeKey = (x: number, z: number): string => `${Math.round(x * 10)},${Math.round(z * 10)}`;
export type Scatter = Record<Species, Float32Array>;

/** Trunk radius at scale 1; zero disables collision. */
export const TRUNK_RADIUS: Record<Species, number> = { pine: 0.34, oak: 0.38, sakura: 0.36, bamboo: 0, palm: 0.26, rock: 0 };

/** Foliage palettes, in the order the renderer lists its colours. */
const enum Palette { Lush, Autumn, Frost, Scorched, Cinder }
const PALETTE: Record<Biome, Palette> = { meadow: Palette.Lush, blossom: Palette.Lush, tropic: Palette.Lush, autumn: Palette.Autumn, snow: Palette.Frost, ash: Palette.Cinder, desert: Palette.Scorched };
/** Relative tree cover outside the valley. */
const COVER: Record<Biome, number> = { meadow: 1, snow: 0.55, ash: 0.1, desert: 0.03, autumn: 0.85, blossom: 0.5, tropic: 0.95 };

const SPOTS = 20;
const SPOT = TILE_SIZE / SPOTS;

/** Deterministic vegetation placement for one tile: identical on every client and on the server. */
export function generateScatter(tile: TerrainTile): Scatter {
  const rnd = mulberry32((Math.imul(tile.tx, 92837111) ^ Math.imul(tile.tz, 689287499) ^ (WORLD_SEED + 100)) >>> 0);
  const out: Record<Species, number[]> = { pine: [], oak: [], sakura: [], bamboo: [], palm: [], rock: [] };
  const ox = tile.tx * TILE_SIZE;
  const oz = tile.tz * TILE_SIZE;
  const islands = islandsNear(ox + TILE_SIZE / 2, oz + TILE_SIZE / 2, TILE_SIZE);
  const { biome } = landAt(ox + TILE_SIZE / 2, oz + TILE_SIZE / 2, islands).island;
  const palette = PALETTE[biome];
  const barren = biome === 'ash' || biome === 'desert';
  const inReach = (x: number, z: number, r: number): boolean => x + r > ox && x - r < ox + TILE_SIZE && z + r > oz && z - r < oz + TILE_SIZE;
  const structures = STRUCTURES.filter((s) => s.kind !== 'isle').map((s) => ({ x: s.x, z: s.z, r: Math.max(s.w, s.d) * 0.62 + 2.4 })).filter((s) => inReach(s.x, s.z, s.r));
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
      const tint = rnd() + palette;
      const kind = rnd();
      const y = tileHeight(tile, x, z);
      if (y < -0.4 || (biome === 'ash' && Math.hypot(x - VOLCANO.x, z - VOLCANO.z) < VOLCANO.lake * 1.4)) continue;
      const road = tile.pathDistance[Math.round((z - oz) / GRID_STEP) * TILE_ROW + Math.min(TILE_CELLS, Math.round((x - ox) / GRID_STEP))]!;
      if (road < 3.6 || blocked(x, z)) continue;
      const ny = slope(tile, x, z);
      const rr = Math.hypot(x, z);

      const shore = y < 1.5;
      const onPad = pads.some((p) => Math.hypot(p.x - x, p.z - z) < p.r);
      if (pick > (shore ? 0.93 : 0.955 - (1 - ny) * 0.1)) {
        if (onPad) continue;
        out.rock.push(x, y - 0.15, z, 0.45 + size * size * 2.1, yaw, tint);
        continue;
      }
      if (rr > 640 && y > 1.1 && y < 5.5 && ny > 0.9 && (biome === 'tropic' || biome === 'desert' || biome === 'blossom') && !onPad) {
        const beach = landAt(x, z, islands).inland < 95;
        if (beach && pick < (biome === 'tropic' ? 0.16 : 0.07)) {
          out.palm.push(x, y - 0.15, z, 0.75 + size * 0.5, yaw, tint - palette);
          continue;
        }
      }
      if (shore || y > 270) continue;
      if (ny < 0.72) {
        // Shrubs and stunted trees cling to ledges.
        if (ny < 0.2 || (barren && kind > 0.12) || pick > 0.7 * smoothstep(-0.3, 0.12, fbm(x * 0.03, z * 0.03, 2, WORLD_SEED + 121))) continue;
        if (pick < 0.46) out.oak.push(x, y - 0.5, z, 0.42 + size * 0.4, yaw, tint);
        else out.pine.push(x, y - 0.4, z, 0.34 + size * 0.3, yaw, tint);
        continue;
      }

      const grove = Math.hypot(x - BAMBOO_GROVE.x, z - BAMBOO_GROVE.z);
      const wildGrove = rr > 700 && (biome === 'meadow' || biome === 'tropic') ? smoothstep(0.36, 0.46, fbm(x * 0.0042, z * 0.0042, 2, WORLD_SEED + 131)) : 0;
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
      const blossom = biome === 'blossom' || rr < 230 || (rr > 640 && (biome === 'meadow' || biome === 'autumn') && fbm(x * 0.004, z * 0.004, 2, WORLD_SEED + 141) > 0);
      if (pick < 0.05 + 0.2 * Math.max(lakeside, 0.4) * roadside) {
        if (blossom) out.sakura.push(x, y - 0.1, z, 0.9 + size * 0.7, yaw, tint);
        continue;
      }
      if (biome === 'blossom' && pick < 0.17) {
        out.sakura.push(x, y - 0.1, z, 0.85 + size * 0.75, yaw, tint);
        continue;
      }
      const forest = smoothstep(-0.12, 0.3, fbm(x * 0.013, z * 0.013, 3, WORLD_SEED + 111)) * (0.18 + 0.82 * smoothstep(95, 190, rr));
      if (pick > (0.08 + forest * (rr > 640 ? 0.46 : 0.66)) * (rr > 640 ? COVER[biome] : 1)) continue;
      if (biome === 'tropic' && kind < 0.55) {
        out.palm.push(x, y - 0.15, z, 0.8 + size * 0.6, yaw, tint);
        continue;
      }
      const conifer = rr < 640 ? smoothstep(130, 260, rr + y * 1.6) : smoothstep(-0.25, 0.25, fbm(x * 0.0023, z * 0.0023, 2, WORLD_SEED + 151) + (y - 16) * 0.012);
      const pines = biome === 'snow' || biome === 'ash' ? 1 : biome === 'autumn' ? 0.12 : biome === 'tropic' ? 0 : 0.12 + conifer * 0.8;
      if (kind < pines) out.pine.push(x, y - 0.2, z, 0.62 + size * 0.62, yaw, tint);
      else out.oak.push(x, y - 0.12, z, 0.75 + size * 0.7, yaw, tint);
    }

  for (const isle of STRUCTURES) {
    if (isle.kind !== 'isle' || tileOf(isle.x) !== tile.tx || tileOf(isle.z) !== tile.tz) continue;
    const seed = mulberry32(isle.n * 977);
    for (let k = 0; k < isle.w * 0.55; k++) {
      const [a, d, size, kind] = [seed() * Math.PI * 2, (0.24 + 0.62 * Math.sqrt(seed())) * (isle.w / 2), seed(), seed()];
      const at = [isle.x + Math.cos(a) * d, isle.y! - 0.1, isle.z + Math.sin(a) * d] as const;
      if (kind < 0.42) out.sakura.push(...at, 0.7 + size * 0.5, a, size + palette);
      else if (kind < 0.7) out.pine.push(...at, 0.5 + size * 0.4, a, size + palette);
      else out.rock.push(...at, 0.4 + size * 0.8, a, size + palette);
    }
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
