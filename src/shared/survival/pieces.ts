import type { Collider } from '../collision';
import type { Cost } from './inventory';
import { registerKit } from './items';

/** Edge of a building cell and height of a storey, in metres. */
export const CELL = 3;
export const STOREY = 3;

export type Snap = /** fills a cell on the ground */ 'base' | /** fills a cell on a storey */ 'floor' | /** stands on a cell edge */ 'edge' | /** outside an edge, down to the ground */ 'steps' | 'corner' | 'beam' | /** covers a cell from above */ 'roof' | 'free';
export type PieceGroup = 'foundation' | 'wall' | 'roof' | 'furniture' | 'station' | 'storage';
export type StationKind = 'workbench' | 'furnace' | 'campfire' | 'forge' | 'alchemy' | 'cooking' | 'refinery';

export interface Piece {
  id: string;
  name: string;
  group: PieceGroup;
  snap: Snap;
  /** Footprint of free-standing pieces. */
  w: number; d: number; h: number;
  cost: Cost;
  /** Workbench level that must stand nearby; zero builds anywhere. */
  bench: number;
  health: number;
  note: string;
  look: 'wood' | 'stone' | 'brick';
  slots?: number;
  station?: StationKind;
  /** Highest upgrade and the price of each step. */
  upgrades?: readonly { cost: Cost; bench: number; name: string }[];

  /** Emits warmth and light. */
  light?: number;
  comfort?: number;
  door?: true;
  seat?: 'bed' | 'cushion' | 'altar';
}

const table = new Map<string, Piece>();
type Spec = Partial<Piece> & Pick<Piece, 'group' | 'snap' | 'cost'>;
const piece = (id: string, name: string, p: Spec): void => {
  table.set(id, { id, name, w: CELL, d: CELL, h: STOREY, bench: 0, health: 200, note: '', look: 'wood', ...p });
};

piece('woodFoundation', 'Wooden Foundation', { group: 'foundation', snap: 'base', cost: { wood: 8 }, health: 300, note: 'Every house starts here. Follows gentle slopes on posts.' });
piece('stoneFoundation', 'Stone Foundation', { group: 'foundation', snap: 'base', cost: { stoneBlock: 6, rock: 4 }, bench: 1, health: 900, look: 'stone' });
piece('reinforcedFoundation', 'Reinforced Foundation', { group: 'foundation', snap: 'base', cost: { stoneBlock: 10, ironIngot: 2 }, bench: 2, health: 1800, look: 'brick' });
piece('woodFloor', 'Floor', { group: 'foundation', snap: 'floor', cost: { wood: 6 }, note: 'Upper storey. Rests on walls or pillars.' });
piece('stairs', 'Stairs', { group: 'foundation', snap: 'floor', cost: { wood: 8, plank: 4 }, bench: 1, note: 'Climbs one storey.' });
piece('entrySteps', 'Entrance Steps', { group: 'foundation', snap: 'steps', cost: { wood: 5 }, note: 'From the ground up to a foundation.' });
piece('woodWall', 'Wooden Wall', { group: 'wall', snap: 'edge', cost: { wood: 6 } });
piece('stoneWall', 'Stone Wall', { group: 'wall', snap: 'edge', cost: { stoneBlock: 6 }, bench: 1, health: 700, look: 'stone' });
piece('brickWall', 'Brick Wall', { group: 'wall', snap: 'edge', cost: { brick: 10, clay: 2 }, bench: 1, health: 900, look: 'brick' });
piece('doorWall', 'Door', { group: 'wall', snap: 'edge', cost: { wood: 6, plank: 3 }, door: true, note: 'Opens and closes.' });
piece('gateWall', 'Moon Gate', { group: 'wall', snap: 'edge', cost: { brick: 8, stoneBlock: 3 }, bench: 1, look: 'brick', health: 700, note: 'A round opening, always welcoming.' });
piece('windowWall', 'Lattice Window', { group: 'wall', snap: 'edge', cost: { wood: 5, glass: 2 }, bench: 1 });
piece('fence', 'Railing', { group: 'wall', snap: 'edge', cost: { wood: 3 }, h: 1, note: 'For balconies and courtyards.' });
piece('balcony', 'Balcony', { group: 'foundation', snap: 'floor', cost: { wood: 8, plank: 2 }, bench: 1, note: 'A floor with railings that may hang free beside a storey.' });
piece('pillar', 'Pillar', { group: 'wall', snap: 'corner', cost: { wood: 3 } });
piece('beam', 'Beam', { group: 'wall', snap: 'beam', cost: { wood: 3 } });
piece('roof', 'Thatched Roof', { group: 'roof', snap: 'roof', cost: { wood: 5, fiber: 6 }, h: 1.2 });
piece('curvedRoof', 'Curved Tile Roof', { group: 'roof', snap: 'roof', cost: { wood: 5, clay: 8 }, bench: 1, h: 1.6, look: 'brick', note: 'Upturned eaves in the palace style.' });
piece('rampart', 'Defensive Wall', { group: 'wall', snap: 'free', w: 4, d: 1, h: 4, cost: { stoneBlock: 12, wood: 2 }, bench: 1, health: 2500, look: 'stone', note: 'Stands on open ground.' });

piece('workbench', 'Workbench', {
  group: 'station', snap: 'free', w: 1.9, d: 0.95, h: 1, cost: { wood: 15, rock: 10, fiber: 5 }, station: 'workbench', note: 'Most things begin on this table.',
  upgrades: [
    { name: 'Wooden Workbench', cost: {}, bench: 0 },
    { name: 'Reinforced Workbench', cost: { ironIngot: 6, wood: 20, stoneBlock: 6 }, bench: 1 },
    { name: 'Advanced Workbench', cost: { silverIngot: 8, ironIngot: 10, glass: 4 }, bench: 2 },
    { name: 'Spirit Workbench', cost: { mithrilIngot: 6, spiritCrystal: 4, spiritWood: 8 }, bench: 3 },
    { name: 'Divine Workbench', cost: { orichalcumIngot: 10, boneIngot: 6, divineCrystal: 2, ancientJade: 6 }, bench: 4 },
  ],
});
piece('campfire', 'Campfire', { group: 'station', snap: 'free', w: 1.2, d: 1.2, h: 0.5, cost: { wood: 5, coal: 3 }, station: 'campfire', light: 9, note: 'Warmth, light and a hot meal.' });
piece('furnace', 'Furnace', { group: 'station', snap: 'free', w: 1.6, d: 1.6, h: 2.2, cost: { rock: 30, clay: 15, sand: 10, wood: 5 }, station: 'furnace', light: 5, health: 600, look: 'stone', note: 'Smelts ore while you are away.' });
piece('forge', 'Forge', { group: 'station', snap: 'free', w: 2, d: 1.2, h: 1.1, cost: { ironIngot: 8, stoneBlock: 10, coal: 5 }, bench: 2, station: 'forge', light: 4, look: 'stone', note: 'Strengthens equipment with beast cores.' });
piece('alchemyFurnace', 'Alchemy Furnace', { group: 'station', snap: 'free', w: 1.4, d: 1.4, h: 1.9, cost: { ironIngot: 6, silverIngot: 2, brick: 12 }, bench: 2, station: 'alchemy', light: 4, look: 'stone', note: 'Refines herbs into medicine.' });
piece('cookingStation', 'Cooking Station', { group: 'station', snap: 'free', w: 1.6, d: 0.9, h: 1.1, cost: { brick: 8, ironIngot: 2, wood: 6 }, bench: 2, station: 'cooking', light: 3, look: 'brick', note: 'Four dishes at once, half the fuel.' });
piece('spiritRefinery', 'Spirit Refinery', { group: 'station', snap: 'free', w: 1.6, d: 1.6, h: 2, cost: { goldIngot: 4, crystalOre: 8, stoneBlock: 12 }, bench: 3, station: 'refinery', light: 4, look: 'stone', note: 'Condenses spirit stones and jade.' });

piece('woodenChest', 'Storage Chest', { group: 'storage', snap: 'free', w: 1.1, d: 0.7, h: 0.8, cost: { wood: 12, fiber: 4 }, slots: 20 });
piece('storageCabinet', 'Storage Cabinet', { group: 'storage', snap: 'free', w: 1.5, d: 0.65, h: 2, cost: { plank: 14, wood: 8, fiber: 4 }, bench: 1, slots: 40 });
piece('ironStorage', 'Iron Storage', { group: 'storage', snap: 'free', w: 1.6, d: 0.8, h: 1.2, cost: { ironIngot: 10, plank: 8 }, bench: 2, slots: 60, health: 900 });
piece('spiritStorage', 'Spiritual Storage', { group: 'storage', snap: 'free', w: 1.4, d: 0.8, h: 1.7, cost: { mithrilIngot: 4, spiritCrystal: 4, spiritWood: 8 }, bench: 3, slots: 100, light: 2 });
piece('warehouse', 'Warehouse Rack', { group: 'storage', snap: 'free', w: 3, d: 1, h: 2.4, cost: { wood: 30, plank: 20, ironIngot: 4 }, bench: 2, slots: 60 });
piece('weaponRack', 'Weapon Rack', { group: 'storage', snap: 'free', w: 1.6, d: 0.5, h: 1.6, cost: { wood: 6, plank: 4 }, bench: 1, slots: 6, note: 'Shows the weapons stored on it.' });
piece('armorStand', 'Armor Stand', { group: 'storage', snap: 'free', w: 0.8, d: 0.6, h: 1.8, cost: { wood: 8, leather: 2 }, bench: 1, slots: 6 });

piece('table', 'Table', { group: 'furniture', snap: 'free', w: 1.6, d: 0.9, h: 0.75, cost: { plank: 6 }, bench: 1, comfort: 1 });
piece('chair', 'Chair', { group: 'furniture', snap: 'free', w: 0.6, d: 0.6, h: 1.1, cost: { plank: 4 }, bench: 1, comfort: 1 });
piece('bed', 'Canopy Bed', { group: 'furniture', snap: 'free', w: 2.1, d: 1.4, h: 2.1, cost: { plank: 10, fiber: 12, leather: 2 }, bench: 1, comfort: 3, seat: 'bed', note: 'Sets the place you wake up after a defeat.' });
piece('wardrobe', 'Wardrobe', { group: 'furniture', snap: 'free', w: 1.3, d: 0.6, h: 2, cost: { plank: 12 }, bench: 1, slots: 12, comfort: 1 });
piece('bookshelf', 'Bookshelf', { group: 'furniture', snap: 'free', w: 1.4, d: 0.45, h: 2.1, cost: { plank: 10, fiber: 6 }, bench: 1, comfort: 2 });
piece('standingLantern', 'Standing Lantern', { group: 'furniture', snap: 'free', w: 0.5, d: 0.5, h: 1.7, cost: { wood: 3, fiber: 2, coal: 1 }, bench: 1, light: 6, comfort: 1 });
piece('cushion', 'Meditation Cushion', { group: 'furniture', snap: 'free', w: 0.8, d: 0.8, h: 0.2, cost: { fiber: 10, leather: 1 }, bench: 1, seat: 'cushion', comfort: 1, note: 'Meditating beside it gathers a fifth more qi.' });
piece('screen', 'Folding Screen', { group: 'furniture', snap: 'free', w: 2, d: 0.4, h: 1.8, cost: { plank: 6, fiber: 6 }, bench: 1, comfort: 2 });
piece('altar', 'Cultivation Altar', { group: 'furniture', snap: 'free', w: 2.2, d: 2.2, h: 1.4, cost: { stoneBlock: 16, spiritStone: 6, crystalOre: 4 }, bench: 3, seat: 'altar', light: 4, look: 'stone', note: 'Meditating beside it doubles the qi gathered.' });

export const PIECES: ReadonlyMap<string, Piece> = table;
export const pieceOf = (id: string): Piece => {
  const p = table.get(id);
  if (!p) throw new Error(`Unknown building piece "${id}"`);
  return p;
};
/** Share of the materials returned when something is dismantled. */
export const REFUND = 0.6;
/** Portable pieces: crafted into the bag first, then placed, and picked up whole. */
export const KITS = ['workbench', 'campfire', 'woodenChest'] as const;
for (const id of KITS) {
  const p = pieceOf(id);
  registerKit(id, p.name, `${p.note} Use it to place it.`.trim(), id === 'campfire' ? 4 : 12);
}

export interface Placed {
  id: number;
  kind: string;
  x: number; y: number; z: number;
  rot: number;
  /** Storey above the foundation; zero for the ground. */
  level: number;
  health: number;
  /** Upgrade level, from 1. */
  grade: number;
  open?: boolean;
}

/** Obstacles of a placed piece. `drop` is how far a foundation or its steps reach down to the ground. */
export function pieceColliders(b: Placed): Collider[] {
  const p = pieceOf(b.kind);
  const [cos, sin] = [Math.cos(b.rot), Math.sin(b.rot)];
  const out: Collider[] = [];
  const box = (lx: number, lz: number, hx: number, hz: number, bottom: number, topA: number, topB = topA, blocksCamera = true, turn = 0): void => {
    const [c, s] = turn ? [Math.cos(b.rot + turn), Math.sin(b.rot + turn)] : [cos, sin];
    out.push({ kind: 'box', x: b.x + lx * cos + lz * sin, z: b.z - lx * sin + lz * cos, cos: c, sin: s, hx, hz, bottom: b.y + bottom, topA: b.y + topA, topB: b.y + topB, blocksCamera });
  };
  const half = CELL / 2;
  switch (b.kind) {
    case 'woodFoundation': case 'stoneFoundation': case 'reinforcedFoundation': box(0, 0, half, half, -3, 0, 0, false); break;
    case 'woodFloor': box(0, 0, half, half, -0.2, 0); break;
    case 'balcony': box(0, 0, half, half, -0.2, 0); break;
    // Ramps climb toward local +X; the piece itself climbs toward -Z.
    case 'stairs': box(0, 0, half, half * 0.8, -0.1, 0, STOREY, true, Math.PI / 2); break;
    case 'entrySteps': box(0, 0.9, 0.95, 1, -3, -1.4, 0, false, Math.PI / 2); break;
    case 'doorWall':
      for (const side of [-1, 1]) box(side * 1.05, 0, 0.45, 0.1, 0, STOREY);
      box(0, 0, 0.6, 0.1, 2.25, STOREY);
      if (!b.open) box(0, 0, 0.6, 0.06, 0, 2.25);
      break;
    case 'gateWall':
      for (const side of [-1, 1]) box(side * 1.24, 0, 0.26, 0.14, 0, STOREY);
      box(0, 0, 1, 0.14, 2.5, STOREY);
      break;
    case 'fence': box(0, 0, half, 0.07, 0, 0.95, 0.95, false); break;
    case 'pillar': out.push({ kind: 'cylinder', x: b.x, z: b.z, r: 0.16, bottom: b.y, top: b.y + STOREY, blocksCamera: false }); break;
    case 'beam': box(0, 0, half, 0.1, STOREY - 0.3, STOREY, STOREY, false); break;
    case 'roof': case 'curvedRoof': box(0, 0, half, half, -0.05, 0.5); break;
    default:
      if (p.snap === 'edge') box(0, 0, half, 0.1, 0, STOREY);
      else if (p.seat !== 'cushion') box(0, 0, p.w / 2, p.d / 2, -0.2, p.h, p.h, p.h > 1.5 && p.w > 2);
  }
  return out;
}

export interface Ground { heightAt(x: number, z: number): number; /** Solid thing (rock, trunk, world building) overlapping the circle. */ occupied(x: number, z: number, r: number, y: number, h: number): boolean }
export type Refusal = 'water' | 'slope' | 'blocked' | 'support' | 'reserved' | 'taken';
export interface Placement { x: number; y: number; z: number; rot: number; level: number; refusal: Refusal | null }
export interface Aim { x: number; y: number; z: number; /** Rotation chosen by the player. */ rot: number }

const isBase = (b: Placed): boolean => pieceOf(b.kind).snap === 'base';
const isStorey = (b: Placed): boolean => b.kind === 'woodFloor' || b.kind === 'balcony';
const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.2;
const spot = (b: { x: number; y: number; z: number }, x: number, y: number, z: number): boolean => near(b.x, x) && near(b.y, y) && near(b.z, z);

/** Nearest cell of an existing building the aim falls on. */
function anchorFor(placed: readonly Placed[], aim: Aim, reach: number): Placed | null {
  let best: Placed | null = null;
  let distance = reach;
  for (const b of placed) {
    if (!isBase(b) && !isStorey(b)) continue;
    const d = Math.hypot(b.x - aim.x, b.z - aim.z) + Math.abs(b.y - aim.y) * 0.6;
    if (d < distance) [best, distance] = [b, d];
  }
  return best;
}

const quarter = (rot: number, frame: number): number => frame + Math.round((rot - frame) / (Math.PI / 2)) * (Math.PI / 2);

/** Works out where a piece would go and whether it may. Pure, so a server can repeat the check. */
export function placePiece(kind: string, aim: Aim, placed: readonly Placed[], ground: Ground, reserved: (x: number, z: number) => boolean): Placement {
  const p = pieceOf(kind);
  const refuse = (at: Omit<Placement, 'refusal'>, refusal: Refusal | null): Placement => ({ ...at, refusal: refusal ?? (reserved(at.x, at.z) ? 'reserved' : null) });

  if (p.snap === 'free') {
    const y = surfaceAt(placed, aim.x, aim.z, aim.y + 0.9) ?? ground.heightAt(aim.x, aim.z);
    const onFloor = y > ground.heightAt(aim.x, aim.z) + 0.02;
    const at = { x: aim.x, y, z: aim.z, rot: aim.rot, level: 0 };
    const [c, s] = [Math.cos(aim.rot), Math.sin(aim.rot)];
    let [low, high] = [Infinity, -Infinity];
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]] as const) {
      const [lx, lz] = [(u * p.w) / 2, (v * p.d) / 2];
      const h = ground.heightAt(aim.x + lx * c + lz * s, aim.z - lx * s + lz * c);
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
    if (!onFloor && low < 0.05) return refuse(at, 'water');
    if (!onFloor && high - low > Math.max(0.5, p.w * 0.35)) return refuse(at, 'slope');
    const r = Math.min(p.w, p.d) / 2;
    if (ground.occupied(at.x, at.z, r, y, p.h)) return refuse(at, 'blocked');
    return refuse(at, placed.some((b) => overlapsFree(b, at, p)) ? 'taken' : null);
  }

  const anchor = anchorFor(placed, aim, p.snap === 'base' ? 5.2 : 4.6);
  if (!anchor) {
    const at = { x: aim.x, y: aim.y, z: aim.z, rot: aim.rot, level: 0 };
    if (p.snap !== 'base') return refuse(at, 'support');
    return { ...at, ...foundation(at, null, placed, ground, reserved) };
  }
  // Cell coordinates in the frame of the building.
  const [c, s] = [Math.cos(anchor.rot), Math.sin(anchor.rot)];
  const [dx, dz] = [aim.x - anchor.x, aim.z - anchor.z];
  const [lx, lz] = [dx * c - dz * s, dx * s + dz * c];
  const at = (x: number, z: number, y: number, rot: number, level = anchor.level): Omit<Placement, 'refusal'> => ({ x: anchor.x + x * c + z * s, y, z: anchor.z - x * s + z * c, rot, level });
  const [i, j] = [Math.round(lx / CELL), Math.round(lz / CELL)];
  const facing = quarter(aim.rot, anchor.rot);

  if (p.snap === 'base') {
    // The aim usually rests on the existing cell; step out toward its nearest side.
    const [ci, cj] = i === 0 && j === 0 ? (Math.abs(lx) > Math.abs(lz) ? [Math.sign(lx) || 1, 0] : [0, Math.sign(lz) || 1]) : [Math.sign(i) * Number(Math.abs(lx) >= Math.abs(lz)), Math.sign(j) * Number(Math.abs(lz) > Math.abs(lx))];
    const next = at(ci * CELL, cj * CELL, anchor.level === 0 ? anchor.y : anchor.y - anchor.level * STOREY, anchor.rot, 0);
    return { ...next, ...foundation(next, next.y, placed, ground, reserved) };
  }

  if (p.snap === 'edge' || p.snap === 'steps' || p.snap === 'beam') {
    const alongX = Math.abs(lz) >= Math.abs(lx);
    const [ex, ez] = alongX ? [0, (Math.sign(lz) || 1) * (CELL / 2)] : [(Math.sign(lx) || 1) * (CELL / 2), 0];
    const rot = anchor.rot + (alongX ? (lz > 0 ? 0 : Math.PI) : lx > 0 ? Math.PI / 2 : -Math.PI / 2);
    const to = at(ex, ez, anchor.y, rot);
    if (p.snap === 'steps') {
      if (!isBase(anchor)) return refuse(to, 'support');
      const foot = ground.heightAt(to.x + Math.sin(rot) * 1.9, to.z + Math.cos(rot) * 1.9);
      if (anchor.y - foot > 1.8 || foot > anchor.y + 0.3) return refuse(to, 'slope');
      if (foot < 0) return refuse(to, 'water');
      return refuse(to, placed.some((b) => b.kind === kind && spot(b, to.x, to.y, to.z)) || placed.some((b) => isBase(b) && Math.hypot(b.x - to.x - Math.sin(rot) * 1.5, b.z - to.z - Math.cos(rot) * 1.5) < 0.4) ? 'taken' : null);
    }
    const taken = placed.some((b) => pieceOf(b.kind).snap === p.snap && spot(b, to.x, to.y, to.z));
    if (p.snap === 'beam' && !holds(placed, to.x, to.z, to.y)) return refuse(to, 'support');
    return refuse(to, taken ? 'taken' : null);
  }

  if (p.snap === 'corner') {
    const to = at((Math.sign(lx) || 1) * (CELL / 2), (Math.sign(lz) || 1) * (CELL / 2), anchor.y, anchor.rot);
    return refuse(to, placed.some((b) => b.kind === kind && spot(b, to.x, to.y, to.z)) ? 'taken' : null);
  }

  if (kind === 'stairs') {
    const to = at(0, 0, anchor.y, facing);
    return refuse(to, placed.some((b) => b.kind === 'stairs' && spot(b, to.x, to.y, to.z)) ? 'taken' : null);
  }
  // Storeys and roofs go one level above the cell they cover; aiming past the edge of a storey extends it.
  const level = anchor.level + 1;
  const out = i !== 0 || j !== 0;
  const to = out && isStorey(anchor) && p.snap === 'floor' ? at(i * CELL, j * CELL, anchor.y, facing, anchor.level) : at(0, 0, anchor.y + STOREY, p.snap === 'roof' ? anchor.rot : facing, level);
  if (kind === 'balcony' && !out) {
    const [bx, bz] = Math.abs(lx) > Math.abs(lz) ? [Math.sign(lx) || 1, 0] : [0, Math.sign(lz) || 1];
    Object.assign(to, isStorey(anchor) ? at(bx * CELL, bz * CELL, anchor.y, anchor.rot + (bz ? (bz > 0 ? 0 : Math.PI) : bx > 0 ? Math.PI / 2 : -Math.PI / 2), anchor.level) : {});
  }
  if (placed.some((b) => (pieceOf(b.kind).snap === 'floor' || pieceOf(b.kind).snap === 'roof') && b.kind !== 'stairs' && spot(b, to.x, to.y, to.z))) return refuse(to, 'taken');
  return refuse(to, carried({ ...to, kind }, placed) ? null : 'support');
}

function foundation(at: { x: number; z: number; rot: number }, level: number | null, placed: readonly Placed[], ground: Ground, reserved: (x: number, z: number) => boolean): { y: number; refusal: Refusal | null } {
  const [c, s] = [Math.cos(at.rot), Math.sin(at.rot)];
  let [low, high] = [Infinity, -Infinity];
  for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) {
    const [lx, lz] = [(u * CELL) / 2, (v * CELL) / 2];
    const h = ground.heightAt(at.x + lx * c + lz * s, at.z - lx * s + lz * c);
    low = Math.min(low, h);
    high = Math.max(high, h);
  }
  const y = level ?? high + 0.18;
  const refusal: Refusal | null =
    low < 0 ? 'water'
    : y < high + 0.03 || y - low > 2.4 ? 'slope'
    : placed.some((b) => isBase(b) && Math.hypot(b.x - at.x, b.z - at.z) < CELL * 0.9) ? 'taken'
    : ground.occupied(at.x, at.z, CELL * 0.62, y - 0.5, 1.6) ? 'blocked'
    : reserved(at.x, at.z) ? 'reserved' : null;
  return { y, refusal };
}

/** Walls and pillars carry what is above them. */
const bears = (b: Placed): boolean => b.kind === 'pillar' || (pieceOf(b.kind).snap === 'edge' && b.kind !== 'fence');
const holds = (placed: readonly Placed[], x: number, z: number, y: number): boolean => placed.some((b) => bears(b) && near(b.y, y) && Math.hypot(b.x - x, b.z - z) < CELL * 0.6);

/** Whether a storey or roof has something underneath, or a neighbour of the same height to lean on. */
export function carried(at: { x: number; y: number; z: number; kind: string }, placed: readonly Placed[]): boolean {
  const walls = (x: number, z: number, y: number): boolean => placed.some((b) => bears(b) && near(b.y, y - STOREY) && Math.hypot(b.x - x, b.z - z) < CELL * 0.75);
  if (walls(at.x, at.z, at.y)) return true;
  const { snap } = pieceOf(at.kind);
  return placed.some((b) => pieceOf(b.kind).snap === snap && b.kind !== 'stairs' && b.kind !== 'balcony' && near(b.y, at.y) && !spot(b, at.x, at.y, at.z) && Math.hypot(b.x - at.x, b.z - at.z) < CELL * 1.1 && walls(b.x, b.z, b.y));
}

const resting = (b: Placed, placed: readonly Placed[]): boolean => {
  const { snap } = pieceOf(b.kind);
  if (snap === 'base') return true;
  if (snap === 'floor' && b.kind !== 'stairs' || snap === 'roof') return carried(b, placed);
  if (snap === 'free') return true;
  if (snap === 'beam') return holds(placed, b.x, b.z, b.y);
  return placed.some((o) => (isBase(o) || isStorey(o)) && near(o.y, b.y) && Math.hypot(o.x - b.x, o.z - b.z) < CELL * 0.75);
};

/** Pieces that would be left hanging if `gone` were taken away. */
export function dependents(gone: Placed, placed: readonly Placed[]): Placed[] {
  const rest = placed.filter((b) => b !== gone);
  const carries = isBase(gone) || isStorey(gone) ? rest.filter((b) => pieceOf(b.kind).snap === 'free' && near(b.y, gone.y) && Math.hypot(b.x - gone.x, b.z - gone.z) < CELL * 0.6) : [];
  return [...carries, ...rest.filter((b) => !resting(b, rest))];
}

/** Top of the highest floor below `limit` at a point. */
export function surfaceAt(placed: readonly Placed[], x: number, z: number, limit: number): number | null {
  let top: number | null = null;
  for (const b of placed) {
    if (!isBase(b) && !isStorey(b)) continue;
    const [dx, dz] = [x - b.x, z - b.z];
    const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
    if (Math.abs(dx * c - dz * s) > CELL / 2 || Math.abs(dx * s + dz * c) > CELL / 2 || b.y > limit) continue;
    if (top === null || b.y > top) top = b.y;
  }
  return top;
}

function overlapsFree(b: Placed, at: { x: number; y: number; z: number; rot: number }, p: Piece): boolean {
  const q = pieceOf(b.kind);
  if (isBase(b) || isStorey(b) || q.snap === 'roof' || q.snap === 'beam' || Math.abs(b.y - at.y) > 1.5) return false;
  const size = q.snap === 'free' ? q : q.snap === 'corner' ? { w: 0.3, d: 0.3 } : { w: CELL, d: q.snap === 'edge' ? 0.2 : CELL };
  return boxesMeet({ ...at, w: p.w - 0.06, d: p.d - 0.06 }, { x: b.x, z: b.z, rot: b.rot, w: size.w - 0.06, d: size.d - 0.06 });
}

interface Rect { x: number; z: number; rot: number; w: number; d: number }
/** Separating-axis test for two rectangles on the ground. */
function boxesMeet(a: Rect, b: Rect): boolean {
  for (const r of [a, b]) for (const turn of [0, Math.PI / 2]) {
    const [ax, az] = [Math.cos(r.rot + turn), -Math.sin(r.rot + turn)];
    const reach = (q: Rect): number => (Math.abs(Math.cos(q.rot) * ax - Math.sin(q.rot) * az) * q.w + Math.abs(Math.sin(q.rot) * ax + Math.cos(q.rot) * az) * q.d) / 2;
    if (Math.abs((b.x - a.x) * ax + (b.z - a.z) * az) > reach(a) + reach(b)) return false;
  }
  return true;
}
