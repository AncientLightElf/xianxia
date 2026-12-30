import { WORLD_SEED } from './config';
import { clamp, fbm, lerp } from './math';

export const BIOMES = ['meadow', 'snow', 'ash', 'desert', 'autumn', 'blossom', 'tropic'] as const;
export type Biome = (typeof BIOMES)[number];

/** Tapered capsule: x, z, radius at both ends. A single point repeats itself. */
type Lobe = readonly [x0: number, z0: number, r0: number, x1: number, z1: number, r1: number];
export interface Island { id: string; biome: Biome; label: readonly [x: number, z: number] | null; lobes: readonly Lobe[] }

const dot = (x: number, z: number, r: number): Lobe => [x, z, r, x, z, r];
const islet = (biome: Biome, ...lobes: Lobe[]): Island => ({ id: 'islets', biome, label: null, lobes });

export const ISLANDS: readonly Island[] = [
  {
    id: 'heartland', biome: 'meadow', label: [620, 420],
    lobes: [[-350, -50, 800, 900, 700, 760], [900, 700, 760, 1750, 1230, 620], [600, 1250, 330, 330, 1820, 120], [-400, -100, 700, -1130, -290, 270], [100, -500, 560, 90, -1230, 210], [1250, 420, 420, 1950, 150, 190]],
  },
  {
    id: 'frost', biome: 'snow', label: [-300, -3300],
    lobes: [[-900, -3520, 700, 500, -3100, 760], [300, -2600, 480, 130, -2020, 190], [500, -3100, 760, 1550, -2650, 430], [-900, -3520, 640, -1420, -2820, 230]],
  },
  {
    id: 'cinder', biome: 'ash', label: [-2650, -1850],
    lobes: [[-2100, -1400, 640, -2800, -1950, 760], [-1980, -1150, 420, -1640, -760, 170], [-2800, -1950, 700, -3550, -1500, 260], [-2700, -2300, 480, -2500, -2900, 170]],
  },
  {
    id: 'maple', biome: 'autumn', label: [-3150, 1250],
    lobes: [[-2800, 900, 600, -3450, 1550, 560], [-2800, 900, 560, -2120, 500, 240], [-2850, 700, 420, -2650, 150, 150], [-3450, 1550, 520, -3100, 2250, 200]],
  },
  {
    id: 'jungle', biome: 'tropic', label: [-750, 3250],
    lobes: [[-600, 3000, 600, -1300, 3650, 480], [-600, 3000, 560, 300, 3500, 360], [-560, 2900, 480, -320, 2380, 170], [-1300, 3650, 460, -1750, 3150, 190]],
  },
  {
    id: 'dunes', biome: 'desert', label: [3700, 1300],
    lobes: [[3900, 616, 520, 3560, 1700, 560], [3900, 616, 480, 3000, 900, 280], [3560, 1700, 520, 2800, 2450, 260], [3700, 1900, 430, 4350, 2250, 190], [3900, 500, 380, 4200, -20, 130]],
  },
  {
    id: 'petals', biome: 'blossom', label: [3300, -2150],
    lobes: [[3400, -1900, 740, 3900, -2650, 400], [3400, -1900, 700, 2560, -2060, 330], [3450, -1700, 560, 3700, -950, 220]],
  },
  islet('snow', [2350, -3900, 330, 2700, -3650, 160], dot(-2600, -3950, 210)),
  islet('snow', [-3900, -3700, 380, -3500, -4050, 180]),
  islet('blossom', [3650, -4050, 250, 4050, -3800, 170]),
  islet('meadow', dot(-1000, -1900, 170), dot(1320, 2650, 230), dot(1700, -800, 200)),
  islet('ash', [-4250, -350, 280, -4000, 0, 130]),
  islet('autumn', [-4250, 2950, 330, -3850, 3400, 150]),
  islet('tropic', [2250, 3650, 440, 2900, 3950, 220], dot(1050, 4250, 270), dot(-2600, 3300, 240), dot(-2050, 4300, 170)),
  islet('tropic', dot(4450, 3200, 230)),
  islet('desert', dot(4500, -250, 190)),
];

/** Broad mountains that give each island its own skyline. */
export interface Massif { x: number; z: number; r: number; h: number; crater?: true }
export const VOLCANO = { x: -2860, z: -1960, r: 760, h: 340, crater: true, lake: 95 } as const;
export const MASSIFS: readonly Massif[] = [
  VOLCANO,
  { x: -620, z: -3440, r: 760, h: 290 }, { x: 760, z: -3180, r: 520, h: 170 },
  { x: -3420, z: 1540, r: 460, h: 135 }, { x: -1290, z: 3640, r: 430, h: 150 },
  { x: 3820, z: -2520, r: 340, h: 105 }, { x: 2350, z: 3680, r: 360, h: 120 }, { x: -3850, z: -3720, r: 320, h: 130 },
];

const SMOOTH = 170;
const COAST_NOISE = 290;
const BAY_NOISE = 260;
/** Beyond this distance from the outline coastal noise cannot change anything. */
const SETTLED = 600;

/** Metres inside the lobe, negative outside. */
function lobeDepth(l: Lobe, x: number, z: number): number {
  const [dx, dz] = [l[3] - l[0], l[4] - l[1]];
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? clamp(((x - l[0]) * dx + (z - l[1]) * dz) / len2, 0, 1) : 0;
  return lerp(l[2], l[5], t) - Math.sqrt((x - l[0] - dx * t) ** 2 + (z - l[1] - dz * t) ** 2);
}

/** Islands that can matter within `reach` metres of a point; keeps per-vertex work small. */
export function islandsNear(x: number, z: number, reach: number): Island[] {
  const depth = ISLANDS.map((i) => Math.max(...i.lobes.map((l) => lobeDepth(l, x, z))));
  const cut = Math.max(...depth) - reach * 4;
  return ISLANDS.filter((_, k) => depth[k]! >= cut);
}

export interface Land { /** Metres from the coastline, positive on land. */ inland: number; island: Island }

export function landAt(x: number, z: number, islands: readonly Island[] = ISLANDS): Land {
  let inland = -Infinity;
  let island = islands[0]!;
  for (const i of islands) {
    let d = -Infinity;
    for (const l of i.lobes) {
      const e = lobeDepth(l, x, z);
      const blend = clamp(0.5 + (d - e) / (2 * SMOOTH), 0, 1);
      d = d === -Infinity ? e : lerp(e, d, blend) + SMOOTH * blend * (1 - blend);
    }
    if (d > inland) {
      inland = d;
      island = i;
    }
  }
  if (Math.abs(inland) < SETTLED) inland += fbm(x * 0.0026, z * 0.0026, 5, WORLD_SEED + 301) * COAST_NOISE + fbm(x * 0.0011, z * 0.0011, 2, WORLD_SEED + 302) * BAY_NOISE;
  return { inland, island };
}
