import { TILE_SIZE, WORLD_SEED } from '../config';
import { landAt, VOLCANO, type Biome } from '../islands';
import { LANDMARKS, SPAWN, STRUCTURES } from '../layout';
import { fbm, mulberry32, smoothstep } from '../math';
import { nodeKey, type Species } from '../scatter';
import { tileHeight, type TerrainTile } from '../terrain';

export type Work = 'wood' | 'mining' | 'dig' | 'gather';
export interface Drop { id: string; min: number; max: number; chance?: number }
export interface NodeKind {
  name: string;
  work: Work;
  health: number;
  /** Tool power below which the node does not even chip. */
  need: number;
  drops: readonly Drop[];
  /** Minutes until it grows or settles back. */
  regrow: number;
  /** Qi earned by whoever finishes it. */
  xp: number;
  /** Solid radius at scale one; zero for anything one can walk through. */
  r: number;
  sound: 'wood' | 'stone' | 'metal' | 'crystal' | 'soft' | 'leaf';
}

const d = (id: string, min: number, max = min, chance?: number): Drop => ({ id, min, max, ...(chance !== undefined && { chance }) });
const node = (name: string, work: Work, health: number, need: number, regrow: number, xp: number, r: number, sound: NodeKind['sound'], ...drops: Drop[]): NodeKind => ({ name, work, health, need, drops, regrow, xp, r, sound });

export const NODES = {
  smallTree: node('Small Tree', 'wood', 50, 0, 12, 4, 0, 'wood', d('wood', 3, 6), d('branch', 1, 3), d('fiber', 1, 2)),
  tree: node('Tree', 'wood', 150, 0, 20, 9, 0, 'wood', d('wood', 10, 20), d('branch', 3, 6), d('fiber', 1, 3), d('seed', 1, 3)),
  ancientTree: node('Ancient Tree', 'wood', 500, 15, 45, 28, 0, 'wood', d('wood', 24, 36), d('branch', 5, 9), d('seed', 2, 4), d('spiritWood', 1, 3, 0.6)),
  bamboo: node('Bamboo', 'wood', 24, 0, 10, 3, 0, 'wood', d('bamboo', 2, 4), d('fiber', 1, 2, 0.4)),
  smallRock: node('Small Rock', 'mining', 80, 6, 15, 5, 0, 'stone', d('rock', 3, 5), d('flint', 1, 2), d('coal', 1, 1, 0.15)),
  largeRock: node('Large Rock', 'mining', 250, 6, 25, 12, 0, 'stone', d('rock', 6, 10), d('flint', 1, 3), d('coal', 1, 3, 0.35), d('mapOre', 1, 1, 0.06)),

  branch: node('Fallen Branch', 'gather', 1, 0, 5, 0.6, 0, 'wood', d('branch', 1, 3)),
  driftwood: node('Driftwood', 'gather', 1, 0, 8, 1, 0, 'wood', d('wood', 1, 3), d('branch', 1, 2)),
  pebbles: node('Loose Stones', 'gather', 1, 0, 6, 0.6, 0, 'stone', d('rock', 1, 3), d('flint', 1, 1, 0.3)),
  fiber: node('Fiber Plant', 'gather', 1, 0, 6, 0.6, 0, 'leaf', d('fiber', 2, 4)),
  reeds: node('Reeds', 'gather', 1, 0, 6, 0.6, 0, 'leaf', d('reed', 2, 4)),
  herb: node('Medicinal Herb', 'gather', 1, 0, 10, 2, 0, 'leaf', d('herb', 1, 3)),
  mushroom: node('Mushrooms', 'gather', 1, 0, 10, 1.2, 0, 'soft', d('mushroom', 1, 3)),
  berry: node('Berry Bush', 'gather', 1, 0, 8, 1, 0, 'leaf', d('berry', 2, 5)),
  lotus: node('Lotus', 'gather', 1, 0, 20, 4, 0, 'leaf', d('lotusFlower', 1, 2)),
  aquaticHerb: node('Aquatic Herb', 'gather', 1, 0, 12, 2.4, 0, 'leaf', d('aquaticHerb', 1, 2)),
  shell: node('Shells', 'gather', 1, 0, 10, 0.6, 0, 'stone', d('shell', 1, 3)),
  sand: node('Sand', 'dig', 24, 0, 6, 1.4, 0, 'soft', d('sand', 3, 6)),
  clay: node('Clay Bank', 'dig', 24, 0, 6, 1.6, 0, 'soft', d('clay', 3, 6)),

  coal: node('Coal Seam', 'mining', 140, 6, 25, 9, 0.75, 'stone', d('coal', 3, 7), d('rock', 1, 3)),
  iron: node('Iron Vein', 'mining', 300, 15, 30, 16, 0.85, 'metal', d('ironOre', 3, 7), d('rock', 2, 5), d('coal', 1, 2, 0.3)),
  mapOre: node('Map Ore', 'mining', 220, 15, 40, 18, 0.7, 'crystal', d('mapOre', 1, 3), d('rock', 2, 4)),
  silver: node('Silver Vein', 'mining', 450, 35, 40, 34, 0.85, 'metal', d('silverOre', 3, 6), d('rock', 2, 4)),
  gold: node('Golden Vein', 'mining', 600, 55, 50, 60, 0.85, 'metal', d('goldOre', 2, 5), d('rock', 2, 4), d('crystalOre', 1, 1, 0.25)),
  crystal: node('Crystal Cluster', 'mining', 350, 35, 40, 40, 0.7, 'crystal', d('crystalOre', 2, 4)),
  mithril: node('Mithril Vein', 'mining', 900, 80, 60, 110, 0.9, 'metal', d('mithrilOre', 2, 5), d('crystalOre', 1, 2, 0.3)),
  obsidian: node('Obsidian', 'mining', 500, 55, 45, 60, 0.85, 'crystal', d('obsidianOre', 2, 5)),
  orichalcum: node('Orichalcum Vein', 'mining', 1400, 120, 70, 170, 0.95, 'metal', d('orichalcumOre', 3, 6), d('rock', 2, 4)),
  ancientBone: node('Ancient Bones', 'mining', 1800, 180, 80, 240, 1, 'stone', d('boneShard', 2, 5), d('bone', 2, 5)),
  northernIce: node('Northern Ice', 'mining', 350, 35, 40, 45, 0.75, 'crystal', d('northernIce', 2, 4)),
  adamantite: node('Adamantite Vein', 'mining', 2500, 240, 120, 420, 1, 'metal', d('adamantiteOre', 3, 6)),
  spiritStone: node('Spirit Stones', 'mining', 160, 15, 45, 26, 0.55, 'crystal', d('spiritStone', 1, 3), d('spiritCrystal', 1, 1, 0.12)),
  jade: node('Ancient Jade', 'mining', 600, 80, 60, 90, 0.7, 'crystal', d('ancientJade', 1, 3)),
  fireCrystal: node('Fire Crystal', 'mining', 400, 55, 50, 70, 0.65, 'crystal', d('fireCrystal', 1, 3)),
  divineCrystal: node('Divine Crystal', 'mining', 1200, 120, 120, 320, 0.6, 'crystal', d('divineCrystal', 1, 2), d('heavenlyEssence', 1, 1, 0.35)),
} as const satisfies Record<string, NodeKind>;
export type NodeId = keyof typeof NODES;
export const nodeOf = (id: NodeId): NodeKind => NODES[id];

export interface ResourceNode { key: string; kind: NodeId; x: number; y: number; z: number; scale: number; yaw: number }

export const scatterKind = (species: Species, scale: number): NodeId =>
  species === 'rock' ? (scale > 0.9 ? 'largeRock' : 'smallRock') : species === 'bamboo' ? 'bamboo' : scale < 0.78 ? 'smallTree' : scale > 1.22 ? 'ancientTree' : 'tree';
/** Thick trees and big boulders take proportionally longer. */
export const nodeHealth = (kind: NodeId, scale: number): number => NODES[kind].health * (kind === 'largeRock' ? Math.min(1.6, 0.7 + scale * 0.3) : 1);

/** Everything that decides which resources a patch of ground can hold. */
interface Site { y: number; ny: number; biome: Biome; inland: number; valley: boolean; wood: number; rim: number; ruin: number; volcano: number }
type Rule = (s: Site) => number;

const flat = (s: Site): boolean => s.ny > 0.86 && s.y > 1.4;
const high = (s: Site, from: number, to: number): number => smoothstep(from, to, s.y);
/** Ground at the foot of cliffs and on walkable mountain slopes, where veins surface. */
const rocky = (s: Site): number => (s.y < 2 ? 0 : 0.18 + 0.82 * Math.max(s.rim, smoothstep(0.93, 0.8, s.ny)));
const green: Record<Biome, number> = { meadow: 1, snow: 0.25, ash: 0.06, desert: 0.14, autumn: 0.9, blossom: 1, tropic: 1.2 };
const ruins = (s: Site): number => s.ruin;

/** Chance weights out of one per candidate spot; the remainder stays bare ground. */
const RULES: readonly (readonly [NodeId, Rule])[] = [
  ['branch', (s) => (flat(s) ? 0.1 * green[s.biome] * (0.35 + s.wood) : 0)],
  ['pebbles', (s) => (s.y > 0.3 && s.ny > 0.75 ? 0.055 + 0.05 * s.rim : 0)],
  ['fiber', (s) => (flat(s) ? 0.1 * green[s.biome] : 0)],
  ['herb', (s) => (flat(s) ? 0.03 * green[s.biome] : 0)],
  ['mushroom', (s) => (flat(s) ? 0.035 * green[s.biome] * s.wood : 0)],
  ['berry', (s) => (flat(s) ? 0.028 * green[s.biome] : 0)],
  ['sand', (s) => (s.y > 0.12 && s.y < 1.5 && s.ny > 0.86 ? 0.16 : s.biome === 'desert' && flat(s) ? 0.06 : 0)],
  ['clay', (s) => (s.inland > 90 && s.y > 0.1 && s.y < 1.7 ? 0.18 : 0)],
  ['reeds', (s) => (s.inland > 90 && s.y > -0.55 && s.y < 0.35 ? 0.2 : 0)],
  ['lotus', (s) => (s.inland > 90 && s.y > -1.7 && s.y < -0.6 ? 0.1 : 0)],
  ['aquaticHerb', (s) => (s.inland > 90 && s.y > -1.3 && s.y < -0.35 ? 0.08 : 0)],
  ['shell', (s) => (s.inland < 90 && s.y > 0.05 && s.y < 1.2 ? 0.1 : 0)],
  ['driftwood', (s) => (s.y > 0.2 && s.y < 1.7 ? (s.inland < 90 ? 0.09 : 0.03) : 0)],
  ['coal', (s) => 0.034 * rocky(s)],
  ['iron', (s) => 0.034 * rocky(s)],
  ['mapOre', (s) => 0.006 * rocky(s)],
  ['silver', (s) => 0.03 * rocky(s) * Math.max(high(s, 28, 70), s.valley ? 0 : 0.35)],
  ['gold', (s) => 0.022 * rocky(s) * (high(s, 60, 120) + (s.biome === 'desert' ? 0.6 : 0))],
  ['crystal', (s) => 0.018 * rocky(s) * (high(s, 45, 110) + (s.biome === 'snow' ? 0.7 : 0))],
  ['mithril', (s) => 0.02 * rocky(s) * high(s, 95, 170) * (s.valley ? 0.25 : 1)],
  ['obsidian', (s) => (s.biome === 'ash' ? 0.05 * rocky(s) : 0)],
  ['orichalcum', (s) => (s.biome === 'ash' ? 0.03 * rocky(s) * (0.25 + s.volcano) : 0)],
  ['fireCrystal', (s) => (s.biome === 'ash' ? 0.03 * rocky(s) * (0.2 + s.volcano) : 0)],
  ['northernIce', (s) => (s.biome === 'snow' ? 0.05 * rocky(s) : 0)],
  ['ancientBone', (s) => (s.biome === 'snow' || s.biome === 'desert' ? 0.012 * (0.4 + rocky(s)) * (s.y > 4 ? 1 : 0) : 0)],
  ['adamantite', (s) => (s.biome === 'ash' ? 0.02 * rocky(s) * high(s, 90, 190) : s.biome === 'snow' ? 0.016 * rocky(s) * high(s, 130, 220) : 0)],
  ['spiritStone', (s) => (s.y > 2 ? 0.004 * rocky(s) + 0.1 * ruins(s) : 0)],
  ['jade', (s) => (s.y > 2 ? 0.035 * ruins(s) * (s.valley ? 0.2 : 1) + (s.biome === 'blossom' ? 0.012 * rocky(s) : 0) : 0)],
];

const SPOTS = 13;
const SPOT = TILE_SIZE / SPOTS;
const RUINS = [...STRUCTURES.filter((s) => s.kind === 'creature' || s.kind === 'golem' || s.kind === 'pagoda' || s.kind === 'gate'), ...LANDMARKS.filter((l) => !['dock'].includes(l.id))].map(({ x, z }) => ({ x, z }));
const BUILT = STRUCTURES.filter((s) => s.kind !== 'isle').map((s) => ({ x: s.x, z: s.z, r: Math.max(s.w, s.d) * 0.6 + 1.6 }));

/** Hand-placed deposits that make sure the first tools never depend on luck: offsets east and south of the pier. */
const STARTERS: readonly (readonly [NodeId, number, number])[] = [
  ['branch', -44, 104], ['branch', -26, 107], ['branch', -52, 116], ['branch', -20, 118], ['branch', -40, 122], ['branch', -12, 122], ['branch', -60, 122], ['pebbles', -46, 109], ['pebbles', -22, 104], ['pebbles', -30, 118], ['pebbles', -56, 108],
  ['pebbles', -8, 113], ['pebbles', -50, 125], ['pebbles', -16, 128], ['fiber', -42, 113], ['fiber', -24, 113], ['fiber', -48, 119], ['fiber', -14, 108], ['fiber', -34, 125], ['berry', -56, 118], ['herb', -20, 124], ['mushroom', -44, 128],
  ['coal', -72, 134], ['coal', -8, 140], ['coal', -88, 122], ['iron', -78, 140], ['iron', 6, 142], ['iron', -96, 128], ['iron', -30, 150], ['coal', -48, 146],
];

/** Resource nodes of one tile beyond its trees and boulders. Pure and deterministic, like the scatter it complements. */
export function generateNodes(tile: TerrainTile): ResourceNode[] {
  const rnd = mulberry32((Math.imul(tile.tx, 73856093) ^ Math.imul(tile.tz, 19349663) ^ (WORLD_SEED + 700)) >>> 0);
  const [ox, oz] = [tile.tx * TILE_SIZE, tile.tz * TILE_SIZE];
  const out: ResourceNode[] = [];
  const inTile = (x: number, z: number, pad: number): boolean => x > ox - pad && x < ox + TILE_SIZE + pad && z > oz - pad && z < oz + TILE_SIZE + pad;
  const ruins = RUINS.filter((r) => inTile(r.x, r.z, 60));
  const built = BUILT.filter((b) => inTile(b.x, b.z, b.r));
  const blocked = (x: number, z: number): boolean => built.some((b) => Math.hypot(b.x - x, b.z - z) < b.r) || (Math.abs(SPAWN.x - x) < 5 && Math.abs(SPAWN.z + 10 - z) < 18);
  const slope = (x: number, z: number, e: number): number => 1 / Math.hypot(1, (tileHeight(tile, x + e, z) - tileHeight(tile, x - e, z)) / (2 * e), (tileHeight(tile, x, z + e) - tileHeight(tile, x, z - e)) / (2 * e));
  const put = (kind: NodeId, x: number, y: number, z: number, scale: number, yaw: number): void => { out.push({ key: nodeKey(x, z), kind, x, y, z, scale, yaw }); };

  for (const [kind, x, z] of STARTERS) if (inTile(x, z, 0) && x >= ox && z >= oz && x < ox + TILE_SIZE && z < oz + TILE_SIZE) put(kind, x, tileHeight(tile, x, z), z, 1, x * 1.7 + z);

  for (let j = 0; j < SPOTS; j++) for (let i = 0; i < SPOTS; i++) {
    const [x, z, pick, size, yaw] = [ox + (i + rnd()) * SPOT, oz + (j + rnd()) * SPOT, rnd(), rnd(), rnd() * Math.PI * 2];
    const y = tileHeight(tile, x, z);
    if (y < -1.8 || y > 420) continue;
    const ny = slope(x, z, 1.2);
    if (ny < 0.7 || blocked(x, z)) continue;
    const { inland, island } = landAt(x, z);
    if (inland < -40) continue;
    const range = Math.hypot(x, z);
    const near = ruins.reduce((best, r) => Math.min(best, Math.hypot(r.x - x, r.z - z)), 99);
    const site: Site = {
      y, ny, biome: island.biome, inland, valley: range < 640,
      wood: smoothstep(-0.12, 0.3, fbm(x * 0.013, z * 0.013, 3, WORLD_SEED + 111)), rim: smoothstep(0.75, 0.45, slope(x, z, 7)),
      ruin: 1 - smoothstep(12, 44, near), volcano: 1 - smoothstep(250, 760, Math.hypot(x - VOLCANO.x, z - VOLCANO.z)),
    };
    let at = pick;
    for (const [kind, rule] of RULES) {
      const w = rule(site);
      if (at < w) {
        put(kind, x, y, z, 0.8 + size * 0.5, yaw);
        break;
      }
      at -= w;
    }
  }

  // Heavenly minerals grow only where a sword can carry someone.
  for (const isle of STRUCTURES) {
    if (isle.kind !== 'isle' || isle.x < ox || isle.z < oz || isle.x >= ox + TILE_SIZE || isle.z >= oz + TILE_SIZE) continue;
    const seed = mulberry32(isle.n * 4391);
    for (let k = 0; k < 7; k++) {
      const [a, r] = [seed() * Math.PI * 2, (0.35 + 0.45 * seed()) * (isle.w / 2)];
      put(k < 2 ? 'divineCrystal' : k < 5 ? 'spiritStone' : 'herb', isle.x + Math.cos(a) * r, isle.y!, isle.z + Math.sin(a) * r, 0.8 + seed() * 0.4, a);
    }
  }
  return out;
}

export function rollDrops(drops: readonly Drop[], rnd: () => number, bonus = 1): { id: string; n: number }[] {
  return drops.flatMap(({ id, min, max, chance = 1 }) => (rnd() < Math.min(1, chance * bonus) ? [{ id, n: min + Math.floor(rnd() * (max - min + 1)) }] : []));
}
