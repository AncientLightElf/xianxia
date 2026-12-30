import { GRID_STEP, TILE_CELLS, TILE_ROW, TILE_SIZE, WORLD_SEED } from './config';
import { ISLANDS, islandsNear, landAt, MASSIFS, VOLCANO, type Biome, type Island, type Land } from './islands';
import { FALL_DIR, LAKE, LANGYA_HILL, LAKES, MESA, PADS, PATHS, PEAKS, RIVERS, ROADS, samplePolyline, type Peak } from './layout';
import { clamp, fbm, lerp, mulberry32, noise2, ridged, smoothstep } from './math';

const FAR = 1e3;
/** Wilderness karst towers live one per cell. */
const PEAK_CELL = 132;
const ROAD_CLEAR = 46;
/** Mountain ranges leave a valley this wide for a road. */
const ROAD_VALLEY = 170;
/** Farther out than this no relief can surface. */
const SEA_ONLY = 60;

/** Samples along curves, bucketed for fast lookup by position. */
class CurveIndex {
  private static readonly SIZE = 64;
  private readonly buckets = new Map<number, number[]>();

  constructor(curves: readonly { x: number; z: number; y: number }[][]) {
    for (const c of curves) for (const p of c) {
      const key = CurveIndex.key(Math.floor(p.x / CurveIndex.SIZE), Math.floor(p.z / CurveIndex.SIZE));
      let b = this.buckets.get(key);
      if (!b) this.buckets.set(key, (b = []));
      b.push(p.x, p.z, p.y);
    }
  }

  private static key(i: number, j: number): number {
    return (j + 512) * 1024 + i + 512;
  }

  /** Flat x, z, y triples of every sample in the rectangle grown by `pad`. */
  collect(x0: number, z0: number, x1: number, z1: number, pad: number): number[] {
    const out: number[] = [];
    const cell = (v: number): number => Math.floor(v / CurveIndex.SIZE);
    for (let j = cell(z0 - pad); j <= cell(z1 + pad); j++)
      for (let i = cell(x0 - pad); i <= cell(x1 + pad); i++) {
        const b = this.buckets.get(CurveIndex.key(i, j));
        if (b) for (const v of b) out.push(v);
      }
    return out;
  }
}

const nearest = (samples: readonly number[], x: number, z: number): number => {
  let best = FAR * FAR;
  for (let i = 0; i < samples.length; i += 3) best = Math.min(best, (samples[i]! - x) ** 2 + (samples[i + 1]! - z) ** 2);
  return Math.sqrt(best);
};

const RIVER_INDEX = RIVERS.map((r) => new CurveIndex([samplePolyline(r.points, 1.5)]));
const ROAD_INDEX = new CurveIndex(ROADS.map((r) => samplePolyline(r, 4)));

const RIM_PEAKS: readonly Peak[] = (() => {
  const rnd = mulberry32(WORLD_SEED + 5);
  const river = samplePolyline(RIVERS[1]!.points, 12);
  const peaks: Peak[] = [...PEAKS];
  for (let i = 0; i < 90 && peaks.length < 58; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 300 + rnd() * 200;
    const p = { x: Math.cos(a) * d, z: Math.sin(a) * d, r: 42 + rnd() * 34, h: 80 + rnd() * 90 };
    if (river.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < p.r + 26)) continue;
    if (peaks.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < (p.r + q.r) * 0.62)) continue;
    peaks.push(p);
  }
  return peaks;
})();

/** Share of 132 m cells that carry a tower, and how tall it grows. */
const PEAK_STYLE: Record<Biome, readonly [chance: number, height: number]> = {
  meadow: [0.72, 1], snow: [0.3, 1.1], ash: [0.16, 0.7], desert: [0.5, 0.72], autumn: [0.34, 0.85], blossom: [0.55, 0.95], tropic: [0.4, 0.9],
};

interface Highland { /** Height of the interior plateau. */ upland: number; /** Height of the ranges on top. */ range: number; /** Share of mountains, -1..1. */ cover: number; /** Share of coast that is beach, -1..1. */ beach: number }
const HIGHLAND: Record<Biome, Highland> = {
  meadow: { upland: 38, range: 230, cover: 0.12, beach: -0.18 }, snow: { upland: 62, range: 290, cover: 0.3, beach: -0.45 },
  ash: { upland: 48, range: 190, cover: 0.2, beach: -0.5 }, desert: { upland: 26, range: 165, cover: 0, beach: 0.12 },
  autumn: { upland: 52, range: 215, cover: 0.2, beach: -0.2 }, blossom: { upland: 46, range: 225, cover: 0.12, beach: -0.15 },
  tropic: { upland: 40, range: 210, cover: 0.18, beach: 0 },
};

function peaksNear(x0: number, z0: number, x1: number, z1: number): Peak[] {
  const reach = (p: Peak): boolean => p.x + p.r + 14 > x0 && p.x - p.r - 14 < x1 && p.z + p.r + 14 > z0 && p.z - p.r - 14 < z1;
  const out = RIM_PEAKS.filter(reach);
  for (let j = Math.floor((z0 - 100) / PEAK_CELL); j <= Math.floor((z1 + 100) / PEAK_CELL); j++)
    for (let i = Math.floor((x0 - 100) / PEAK_CELL); i <= Math.floor((x1 + 100) / PEAK_CELL); i++) {
      const [cx, cz] = [(i + 0.5) * PEAK_CELL, (j + 0.5) * PEAK_CELL];
      if (Math.hypot(cx, cz) < 640) continue;
      const rnd = mulberry32((Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ WORLD_SEED) >>> 0);
      const roll = rnd();
      if (roll > 0.78) continue;
      const { inland, island } = landAt(cx, cz);
      if (inland < -330) continue;
      const [chance, height] = PEAK_STYLE[island.biome];
      if (inland < 25) {
        // Sea stacks stand in the shallows.
        if (inland > -45 || roll > 0.15) continue;
        const p = { x: cx + (rnd() - 0.5) * 60, z: cz + (rnd() - 0.5) * 60, r: 24 + rnd() * 26, h: 45 + rnd() * 60 };
        if (reach(p)) out.push(p);
        continue;
      }
      const density = smoothstep(-0.12, 0.34, fbm(cx * 0.0011, cz * 0.0011, 2, WORLD_SEED + 210));
      if (roll > 0.05 + density * chance) continue;
      const p = { x: cx + (rnd() - 0.5) * 70, z: cz + (rnd() - 0.5) * 70, r: 40 + rnd() * 40, h: (60 + rnd() * 130) * (0.55 + 0.45 * density) * height };
      if (reach(p)) out.push(p);
    }
  return out;
}

const lakeQ = (x: number, z: number): number =>
  Math.hypot(x / LAKE.rx, z / LAKE.rz) * (1 + 0.09 * noise2(x * 0.03 + 7, z * 0.03, WORLD_SEED + 2) + 0.02 * noise2(x * 0.11, z * 0.11, WORLD_SEED + 3));

function mesaHeight(x: number, z: number): number {
  const dx = x - MESA.x;
  const dz = z - MESA.z;
  const d = Math.hypot(dx, dz);
  if (d > MESA.base + 24) return 0;
  const facing = d > 1 ? (dx * FALL_DIR[0] + dz * FALL_DIR[1]) / d : 0;
  const cliff = smoothstep(0.55, 0.86, facing);
  const outer = lerp(MESA.base, MESA.top + 9, cliff);
  const crag = fbm(x * 0.06, z * 0.06, 3, WORLD_SEED + 31) * lerp(5, 2.5, cliff);
  return MESA.h * (1 - clamp((d + crag * smoothstep(MESA.top - 4, MESA.top + 8, d) - MESA.top) / (outer - MESA.top), 0, 1));
}

function massifHeight(x: number, z: number): number {
  let h = 0;
  for (const m of MASSIFS) {
    const d = Math.hypot(x - m.x, z - m.z) / m.r;
    if (d >= 1) continue;
    const ridge = ridged(x * 0.0042, z * 0.0042, 5, WORLD_SEED + 221);
    if (!m.crater) {
      h += m.h * (1 - smoothstep(0, 1, d)) * (0.35 + 0.8 * ridge);
      continue;
    }
    const cone = m.h * (1 - d) ** 1.35 * (0.86 + 0.2 * ridge);
    const lip = smoothstep(VOLCANO.lake, VOLCANO.lake + 60, d * m.r);
    h += lerp(m.h * 0.52, cone, lip);
  }
  return h;
}

/** Rolling plains, hills and lakes beyond the valley. */
function wildHeight(x: number, z: number, rr: number, land: Land, road: number, valley: number): number {
  const { biome } = land.island;
  const hills = smoothstep(-0.05, 0.5, fbm(x * 0.0019, z * 0.0019, 3, WORLD_SEED + 201));
  let h = 7 + fbm(x * 0.006, z * 0.006, 4, WORLD_SEED + 202) * 5 + hills * (20 + 14 * fbm(x * 0.009, z * 0.009, 3, WORLD_SEED + 203)) + fbm(x * 0.07, z * 0.07, 2, WORLD_SEED + 8) * 0.45;
  if (biome === 'desert') {
    // Wind-blown crests: long ridges across the prevailing wind, bent by slow noise.
    const phase = (x * 0.8 + z * 0.45) * 0.021 + fbm(x * 0.003, z * 0.003, 2, WORLD_SEED + 231) * 5;
    h = h * 0.6 + 5 * (1 - Math.abs(Math.sin(phase))) ** 1.6 * (0.6 + 0.6 * noise2(x * 0.004, z * 0.004, WORLD_SEED + 232)) + 2;
  }
  const { upland, range, cover } = HIGHLAND[biome];
  let rise = smoothstep(20, 420, land.inland) * smoothstep(560, 800, rr);
  for (const l of LAKES) rise *= smoothstep(1, 2, Math.hypot((x - l.x) / l.rx, (z - l.z) / l.rz));
  if (biome === 'ash') rise *= smoothstep(0.7, 1.15, Math.hypot(x - VOLCANO.x, z - VOLCANO.z) / VOLCANO.r);
  if (rise > 0) {
    const mask = smoothstep(-0.14, 0.26, fbm(x * 0.0014, z * 0.0014, 2, WORLD_SEED + 241) + cover);
    h += rise * upland * (0.8 + 0.35 * noise2(x * 0.0023, z * 0.0023, WORLD_SEED + 242));
    if (mask > 0) h += rise * mask * valley * range * ridged(x * 0.0036, z * 0.0036, 5, WORLD_SEED + 243) ** 1.7;
  }
  let lake = smoothstep(0.32, 0.46, fbm(x * 0.0016, z * 0.0016, 3, WORLD_SEED + 204)) * smoothstep(640, 900, rr) * smoothstep(240, 420, land.inland) * smoothstep(0.15, 0.8, valley);
  if (biome === 'ash' || biome === 'desert') lake = 0;
  for (const l of LAKES) {
    const q = Math.hypot((x - l.x) / l.rx, (z - l.z) / l.rz);
    if (q < 1.4) lake = Math.max(lake, 1 - smoothstep(0.72, 1.12, q + 0.1 * noise2(x * 0.02, z * 0.02, WORLD_SEED + 205)));
  }
  h += massifHeight(x, z) * lerp(road, valley, 0.6);
  return lake > 0 ? lerp(h, -6, lake) : h;
}

/** Ends the land in sheer bluffs, with sandy coves here and there, above a shelf and the open sea. */
function shoreline(h: number, x: number, z: number, land: Land, road: number, roadDistance: number): number {
  // Roads cross straits on natural sand bars.
  const s = land.inland < 26 ? lerp(26, land.inland, smoothstep(0.02, 1, road)) : land.inland;
  if (s > 420) return h;
  const open = smoothstep(-0.12, 0.12, noise2(x * 0.0024, z * 0.0024, WORLD_SEED + 304) + 0.35 * noise2(x * 0.007, z * 0.007, WORLD_SEED + 305) - 0.3 + HIGHLAND[land.island.biome].beach);
  const cove = Math.max(open, 1 - smoothstep(40, 130, roadDistance));
  const sandy = beach(h, x, z, s);
  if (cove >= 1 || s < -140) return sandy;
  const edge = s + fbm(x * 0.021, z * 0.021, 3, WORLD_SEED + 306) * 16;
  const bluff = (30 + 26 * noise2(x * 0.0041, z * 0.0041, WORLD_SEED + 307)) * (1 - smoothstep(60, 420, s));
  const face = lerp(-9, h + bluff, smoothstep(-6, 30, edge));
  // Broken ledges keep the bluffs from reading as one smooth ramp.
  const step = face / 11 + fbm(x * 0.017, z * 0.017, 2, WORLD_SEED + 308);
  const ledge = (Math.floor(step) + smoothstep(0.3, 0.85, step - Math.floor(step)) - step) * 11;
  const cliff = edge > -6 ? face + ledge * 0.7 * smoothstep(2, 9, face) * (1 - smoothstep(24, 60, edge)) : Math.min(-9, sandy);
  return lerp(cliff, sandy, cove);
}

function beach(h: number, x: number, z: number, s: number): number {
  if (s < 0) return -17 * (1 - Math.exp((-s * s) / 9000)) + Math.max(s, -40) * 0.045;
  const width = lerp(34, 170, smoothstep(-0.25, 0.35, noise2(x * 0.0037, z * 0.0037, WORLD_SEED + 303)));
  return lerp(Math.min(h, s * 0.055), h, smoothstep(0, width, s));
}

/** `gorge` opens the rim along the river, `road` along long-distance roads (both 0 = open, 1 = untouched). */
function naturalHeight(x: number, z: number, islands: readonly Island[], peaks: readonly Peak[], gorge: number, roadDistance: number): number {
  const road = smoothstep(7, ROAD_CLEAR, roadDistance);
  const rr = Math.hypot(x, z);
  const inner = 1 - smoothstep(430, 640, rr);
  let h = 0;
  if (inner > 0) h += inner * (4.2 + fbm(x * 0.011, z * 0.011, 4, WORLD_SEED) * 5.5 + smoothstep(120, 300, rr) * 9 + fbm(x * 0.07, z * 0.07, 2, WORLD_SEED + 8) * 0.45);
  if (inner < 1) {
    const land = landAt(x, z, islands);
    const wild = land.inland < -SEA_ONLY ? 0 : wildHeight(x, z, rr, land, road, smoothstep(14, ROAD_VALLEY, roadDistance));
    h += (1 - inner) * shoreline(wild, x, z, land, road, roadDistance);
  }

  if (rr > 220 && rr < 780) {
    const warp = fbm(x * 0.008, z * 0.008, 3, WORLD_SEED + 11) * 60;
    const rim = smoothstep(285, 500, rr + warp) * (1 - smoothstep(520, 700, rr + warp)) * gorge * road;
    if (rim > 0) h += rim * (46 + 120 * ridged(x * 0.0085, z * 0.0085, 5, WORLD_SEED + 21));
  }

  if (peaks.length > 0 && road > 0) {
    const wx = x + fbm(x * 0.045, z * 0.045, 3, WORLD_SEED + 41) * 13;
    const wz = z + fbm(x * 0.045 + 40, z * 0.045, 3, WORLD_SEED + 42) * 13;
    let ridge = -1;
    let bedding = 0;
    for (const p of peaks) {
      const dx = wx - p.x;
      const dz = wz - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > p.r * p.r) continue;
      if (ridge < 0) {
        ridge = 0.86 + 0.2 * ridged(x * 0.03, z * 0.03, 4, WORLD_SEED + 51);
        bedding = fbm(x * 0.021, z * 0.021, 2, WORLD_SEED + 61) * 0.9;
      }
      const t = Math.sqrt(d2) / p.r;
      const crag = p.h * (0.8 * (1 - smoothstep(0.42, 0.86, t)) + 0.2 * (1 - smoothstep(0.1, 1, t))) * ridge;
      // Eroded strata: ledges catch shrubs and break up the cliff faces.
      const strata = crag / 24 + bedding;
      const ledge = (Math.floor(strata) + smoothstep(0.28, 0.9, strata - Math.floor(strata)) - strata) * 24;
      h += (crag + ledge * 0.8 * smoothstep(12, 40, crag)) * (gorge * 0.5 + 0.5) * road;
    }
  }

  const mesa = mesaHeight(x, z);
  if (mesa > 0) h = Math.max(lerp(h, 4, clamp(mesa / 14, 0, 1)), mesa + Math.min(h, 5) * (1 - mesa / MESA.h));

  if (rr < 180) {
    const q = lakeQ(x, z);
    if (q < 1.3) h = lerp(-7, Math.min(h, lerp(1.1, h, smoothstep(1.04, 1.3, q))), smoothstep(0.62, 1.12, q));
  }
  return h;
}

const PADS_REACH = (x0: number, z0: number, x1: number, z1: number) =>
  PADS.filter((p) => p.x + p.r + p.falloff > x0 && p.x - p.r - p.falloff < x1 && p.z + p.r + p.falloff > z0 && p.z - p.r - p.falloff < z1);

function langyaHill(x: number, z: number): number {
  const { x: [wall, crest, brow, foot], profile } = LANGYA_HILL;
  if (x <= wall || x >= foot || z <= profile[0][0] || z >= profile[profile.length - 1]![0]) return 0;
  const i = profile.findIndex(([end]) => z < end);
  const [[z0, h0], [z1, h1]] = [profile[i - 1]!, profile[i]!];
  return lerp(h0, h1, smoothstep(z0, z1, z)) * smoothstep(wall, crest, x) * (1 - smoothstep(brow, foot, x));
}

/** Elevation before paths are graded in. */
function composeHeight(x: number, z: number, islands: readonly Island[], peaks: readonly Peak[], pads: typeof PADS, rivers: readonly number[], roadDistance: number): number {
  const main = RIVERS[1]!;
  let h = naturalHeight(x, z, islands, peaks, smoothstep(main.width, main.valley + main.width, rivers[1]!), roadDistance);
  for (const p of pads) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r + p.falloff) h = lerp(p.h, h, smoothstep(p.r, p.r + p.falloff, d));
  }
  h += langyaHill(x, z);
  for (let k = 0; k < RIVERS.length; k++) {
    const r = RIVERS[k]!;
    const d = rivers[k]!;
    if (d >= r.valley) continue;
    const half = r.width * (1 + 0.18 * noise2(x * 0.05, z * 0.05, WORLD_SEED + 61)) * 0.72;
    const bank = Math.min(h, lerp(1, h, smoothstep(half, r.valley, d)));
    h = lerp(Math.min(-r.depth, h), bank, smoothstep(half * 0.45, half * 1.25, d));
  }
  return h;
}

/** Evaluates a single point. Tiles are far cheaper for anything dense. */
export function baseHeight(x: number, z: number): number {
  const rivers = RIVERS.map((r, k) => nearest(RIVER_INDEX[k]!.collect(x, z, x, z, r.valley + r.width), x, z));
  return composeHeight(x, z, ISLANDS, peaksNear(x, z, x, z), PADS_REACH(x, z, x, z), rivers, nearest(ROAD_INDEX.collect(x, z, x, z, ROAD_VALLEY), x, z));
}

interface Track { points: readonly (readonly [number, number, number?])[]; x0: number; z0: number; x1: number; z1: number; index: CurveIndex | null }

const TRACKS: Track[] = [...PATHS, ...ROADS].map((points) => {
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  return { points, x0: Math.min(...xs) - 40, x1: Math.max(...xs) + 40, z0: Math.min(...zs) - 40, z1: Math.max(...zs) + 40, index: null };
});

/** Grading a road samples its whole length, so it happens once, on first contact. */
function trackIndex(track: Track): CurveIndex {
  if (track.index) return track.index;
  const s = samplePolyline(track.points, 1);
  const fixed = s.map((p) => !Number.isNaN(p.y));
  for (let i = 0; i < s.length; i++) {
    const p = s[i]!;
    // Long roads probe every 4 m and interpolate; the smoothing below hides the difference.
    if (fixed[i]) continue;
    if (s.length < 700 || i % 4 === 0 || i > s.length - 5) p.y = Math.max(1.5, baseHeight(p.x, p.z));
    else p.y = s[i - 1]!.y;
  }
  const passes = s.length < 700 ? 24 : 160;
  for (let pass = 0; pass < passes; pass++)
    for (let i = 1; i < s.length - 1; i++) if (!fixed[i]) s[i]!.y = (s[i - 1]!.y + s[i]!.y * 2 + s[i + 1]!.y) / 4;
  return (track.index = new CurveIndex([s]));
}

export interface TerrainTile {
  tx: number;
  tz: number;
  /** Cell stride the heights were evaluated at: 1 near the player, 2 in the distance. */
  detail: number;
  /** TILE_ROW x TILE_ROW elevations, shared edges included. */
  heights: Float32Array;
  /** TILE_CELLS x TILE_CELLS RGBA8: normal.x, normal.z, path mask, grass density. */
  surface: Uint8Array;
  /** Distance to the closest path centreline at TILE_ROW x TILE_ROW points, clamped. */
  pathDistance: Float32Array;
  low: number;
}

/** Synthesises one tile from nothing but its coordinates. Neighbours agree on shared edges. */
export function generateTile(tx: number, tz: number, detail: 1 | 2): TerrainTile {
  const step = GRID_STEP * detail;
  // One extra sample on each side gives seamless normals.
  const n = TILE_CELLS / detail + 3;
  const ox = tx * TILE_SIZE - step;
  const oz = tz * TILE_SIZE - step;
  const [x1, z1] = [ox + (n - 1) * step, oz + (n - 1) * step];
  const count = n * n;

  const stamp = (samples: readonly number[], radius: number, elevation?: Float32Array): Float32Array => {
    const dist = new Float32Array(count).fill(FAR);
    for (let s = 0; s < samples.length; s += 3) {
      const [sx, sz, sy] = [samples[s]!, samples[s + 1]!, samples[s + 2]!];
      const i0 = Math.max(0, Math.ceil((sx - radius - ox) / step));
      const i1 = Math.min(n - 1, Math.floor((sx + radius - ox) / step));
      const j0 = Math.max(0, Math.ceil((sz - radius - oz) / step));
      const j1 = Math.min(n - 1, Math.floor((sz + radius - oz) / step));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const dx = ox + i * step - sx;
          const dz = oz + j * step - sz;
          const d = dx * dx + dz * dz;
          const k = j * n + i;
          if (d < dist[k]!) {
            dist[k] = d;
            if (elevation) elevation[k] = sy;
          }
        }
    }
    for (let k = 0; k < count; k++) if (dist[k]! !== FAR) dist[k] = Math.sqrt(dist[k]!);
    return dist;
  };

  const rivers = RIVERS.map((r, k) => stamp(RIVER_INDEX[k]!.collect(ox, oz, x1, z1, r.valley + r.width), 31));
  const wide = RIVERS[1]!.valley + RIVERS[1]!.width;
  if (wide > 31) rivers[1] = stampWide(RIVER_INDEX[1]!.collect(ox, oz, x1, z1, wide));
  const roads = stampWide(ROAD_INDEX.collect(ox, oz, x1, z1, ROAD_VALLEY));

  function stampWide(samples: readonly number[]): Float32Array {
    const dist = new Float32Array(count).fill(FAR);
    if (samples.length === 0) return dist;
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) dist[k] = Math.min(FAR, nearest(samples, ox + i * step, oz + j * step));
    return dist;
  }

  const peaks = peaksNear(ox, oz, x1, z1);
  const pads = PADS_REACH(ox, oz, x1, z1);
  const islands = islandsNear((ox + x1) / 2, (oz + z1) / 2, TILE_SIZE);
  const grid = new Float32Array(count);
  const near = [FAR, FAR];
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k++) {
      near[0] = rivers[0]![k]!;
      near[1] = rivers[1]![k]!;
      grid[k] = composeHeight(ox + i * step, oz + j * step, islands, peaks, pads, near, roads[k]!);
    }

  const trackSamples: number[] = [];
  for (const t of TRACKS) if (t.x1 > ox && t.x0 < x1 && t.z1 > oz && t.z0 < z1) for (const v of trackIndex(t).collect(ox, oz, x1, z1, 14)) trackSamples.push(v);
  const trackY = new Float32Array(count);
  const track = stamp(trackSamples, 14, trackY);
  for (let k = 0; k < count; k++) if (track[k]! < 11) grid[k] = lerp(trackY[k]!, grid[k]!, smoothstep(2.4, 11, track[k]!));

  const heights = new Float32Array(TILE_ROW * TILE_ROW);
  const pathDistance = new Float32Array(TILE_ROW * TILE_ROW);
  const sample = (field: Float32Array, i: number, j: number): number => {
    if (detail === 1) return field[(j + 1) * n + i + 1]!;
    const [a, b] = [(i >> 1) + 1, (j >> 1) + 1];
    const [fx, fz] = [(i & 1) / 2, (j & 1) / 2];
    const k = b * n + a;
    return lerp(lerp(field[k]!, field[k + 1]!, fx), lerp(field[k + n]!, field[k + n + 1]!, fx), fz);
  };
  let low = Infinity;
  for (let j = 0, k = 0; j < TILE_ROW; j++)
    for (let i = 0; i < TILE_ROW; i++, k++) {
      heights[k] = sample(grid, i, j);
      pathDistance[k] = sample(track, i, j);
      low = Math.min(low, heights[k]!);
    }

  return { tx, tz, detail, heights, pathDistance, low, surface: buildSurface(tx, tz, GRASS[landAt((ox + x1) / 2, (oz + z1) / 2, islands).island.biome], (i, j) => sample(grid, i, j), pathDistance, pads, detail) };
}

/** Grass cover by biome. */
const GRASS: Record<Biome, number> = { meadow: 1, snow: 0.16, ash: 0.1, desert: 0.05, autumn: 0.95, blossom: 1, tropic: 1 };

function buildSurface(tx: number, tz: number, cover: number, height: (i: number, j: number) => number, pathDistance: Float32Array, pads: typeof PADS, detail: number): Uint8Array {
  const surface = new Uint8Array(TILE_CELLS * TILE_CELLS * 4);
  for (let j = 0, k = 0; j < TILE_CELLS; j++)
    for (let i = 0; i < TILE_CELLS; i++, k += 4) {
      const h = height(i, j);
      const nx = height(i - detail, j) - height(i + detail, j);
      const nz = height(i, j - detail) - height(i, j + detail);
      const run = 2 * GRID_STEP * detail;
      const len = Math.hypot(nx, run, nz);
      const x = tx * TILE_SIZE + i * GRID_STEP;
      const z = tz * TILE_SIZE + j * GRID_STEP;
      const d = pathDistance[j * TILE_ROW + i]!;
      const path = d > 6 ? 0 : 1 - smoothstep(1.5, 3.4, d + noise2(x * 0.35, z * 0.35, WORLD_SEED + 71) * 0.7);
      let grass = smoothstep(0.74, 0.86, run / len) * cover * smoothstep(0.9, 2.1, h) * (1 - path) * (1 - smoothstep(170, 250, h));
      if (grass > 0) {
        grass *= clamp(0.87 + 0.38 * fbm(x * 0.05, z * 0.05, 3, WORLD_SEED + 81), 0, 1);
        for (const p of pads) grass *= 0.25 + 0.75 * smoothstep(p.r * 0.75, p.r + 3, Math.hypot(x - p.x, z - p.z));
      }
      surface[k] = Math.round((nx / len) * 127 + 128);
      surface[k + 1] = Math.round((nz / len) * 127 + 128);
      surface[k + 2] = Math.round(path * 255);
      surface[k + 3] = Math.round(grass * 255);
    }
  return surface;
}

/** Height inside a tile's own square, matching the rendered LOD0 triangles exactly. */
export function tileHeight(tile: TerrainTile, x: number, z: number): number {
  const gx = clamp((x - tile.tx * TILE_SIZE) / GRID_STEP, 0, TILE_CELLS - 0.0001);
  const gz = clamp((z - tile.tz * TILE_SIZE) / GRID_STEP, 0, TILE_CELLS - 0.0001);
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const i = iz * TILE_ROW + ix;
  const h = tile.heights;
  const h10 = h[i + 1]!;
  const h01 = h[i + TILE_ROW]!;
  if (fx + fz <= 1) {
    const h00 = h[i]!;
    return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
  }
  const h11 = h[i + TILE_ROW + 1]!;
  return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
}
