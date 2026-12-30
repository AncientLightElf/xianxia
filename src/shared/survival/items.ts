/** Every item in the realms. Balance lives in the tables of this file and nowhere else. */

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'divine';
export type Category = 'material' | 'mineral' | 'spirit' | 'food' | 'tool' | 'weapon' | 'armor' | 'accessory' | 'structure';
export type GearKind = 'club' | 'axe' | 'pickaxe' | 'shovel' | 'sword' | 'spear' | 'bow' | 'staff' | 'rod' | 'torch';
export const EQUIP_SLOTS = ['helmet', 'shoulder', 'chest', 'arms', 'gloves', 'belt', 'legs', 'boots', 'offHand', 'necklace', 'ring1', 'ring2', 'artifact'] as const;
export type EquipSlot = (typeof EQUIP_SLOTS)[number];

/** What one swing does to a creature, a tree, stone and soft ground. */
export interface Gear {
  kind: GearKind;
  combat: number; wood: number; mining: number; dig: number;
  /** Seconds per swing. */
  swing: number;
  reach: number;
  /** Extra knock-back and interruption of the target. */
  stagger: number;
}

export interface Attributes {
  defense: number; spirit: number; health: number; stamina: number; /** Added share of ground speed. */ speed: number;
  fire: number; ice: number; lightning: number; /** Added share of gathering power. */ gather: number; /** Extra kilograms carried. */ carry: number; /** Extra backpack slots. */ slots: number;
}

export interface Food { health: number; stamina: number; qi?: number; /** Seconds of protection from cold. */ warm?: number }

export interface Item {
  id: string;
  name: string;
  category: Category;
  rarity: Rarity;
  stack: number;
  weight: number;
  note: string;
  /** Index into TIERS for anything made from a tier material. */
  tier?: number;
  /** Character level needed to wield or wear it. */
  level?: number;
  durability?: number;
  gear?: Gear;
  slot?: EquipSlot | 'ring';
  stats?: Partial<Attributes>;
  /** Share of a blow the shield absorbs while raised. */
  block?: number;
  food?: Food;
  /** Places this building piece. */
  places?: string;
  /** Item that repairs it, one unit per quarter of its durability. */
  repair?: string;
  /** Seconds of fire. */
  fuel?: number;
  /** Arrow damage, or bite chance bonus of bait. */
  ammo?: number;
  bait?: number;
  /** Feeds and calms mounts. */
  feed?: number;
  use?: 'chart';
}

export interface Tier {
  id: string; name: string; level: number; mastery: number; rarity: Rarity;
  /** Refined material that equipment of this tier is forged from. */
  bar: string;
  /** Workbench level that can forge it. */
  bench: number;
  durability: number;
  pick: readonly [combat: number, wood: number, mining: number];
  axe: readonly [combat: number, wood: number, mining: number];
  sword: number; club: number;
  /** Defence of a complete armour set. */
  armor: number;
  extra: Partial<Attributes>;
}

/** Levels are inclusive; past `mastery` refining a material still works but teaches nothing new. */
export const TIERS: readonly Tier[] = [
  { id: 'stone', name: 'Stone', level: 1, mastery: 5, rarity: 'common', bar: 'rock', bench: 1, durability: 90, pick: [6, 2, 15], axe: [10, 15, 1], sword: 12, club: 14, armor: 20, extra: {} },
  { id: 'iron', name: 'Iron', level: 1, mastery: 10, rarity: 'common', bar: 'ironIngot', bench: 2, durability: 220, pick: [12, 3, 35], axe: [20, 35, 3], sword: 25, club: 21, armor: 45, extra: {} },
  { id: 'silver', name: 'Silver', level: 10, mastery: 20, rarity: 'uncommon', bar: 'silverIngot', bench: 2, durability: 320, pick: [18, 5, 55], axe: [30, 55, 4], sword: 38, club: 32, armor: 80, extra: { spirit: 4 } },
  { id: 'golden', name: 'Golden', level: 20, mastery: 30, rarity: 'rare', bar: 'goldIngot', bench: 3, durability: 420, pick: [22, 6, 80], axe: [38, 80, 5], sword: 54, club: 46, armor: 130, extra: { spirit: 8, health: 6 } },
  { id: 'mithril', name: 'Mithril', level: 30, mastery: 40, rarity: 'epic', bar: 'mithrilIngot', bench: 3, durability: 620, pick: [35, 8, 120], axe: [58, 120, 6], sword: 82, club: 70, armor: 200, extra: { spirit: 14, stamina: 5, speed: 0.01 } },
  { id: 'orichalcum', name: 'Orichalcum', level: 40, mastery: 50, rarity: 'epic', bar: 'orichalcumIngot', bench: 4, durability: 820, pick: [50, 10, 180], axe: [84, 180, 8], sword: 120, club: 104, armor: 320, extra: { spirit: 20, fire: 5, health: 12 } },
  { id: 'bone', name: 'Ancient Bone', level: 50, mastery: 60, rarity: 'legendary', bar: 'boneIngot', bench: 4, durability: 1000, pick: [70, 12, 240], axe: [112, 240, 10], sword: 165, club: 142, armor: 500, extra: { spirit: 28, ice: 6, health: 20 } },
  { id: 'adamantite', name: 'Adamantite', level: 60, mastery: 70, rarity: 'divine', bar: 'adamantiteIngot', bench: 5, durability: 1600, pick: [90, 15, 300], axe: [145, 300, 12], sword: 225, club: 195, armor: 800, extra: { spirit: 45, fire: 6, ice: 6, lightning: 6, health: 30, stamina: 8 } },
];

export const FIST: Gear = { kind: 'club', combat: 2, wood: 1, mining: 0, dig: 1.2, swing: 0.5, reach: 1.5, stagger: 0 };

const all = new Map<string, Item>();
const add = (item: Omit<Item, 'stack' | 'weight' | 'rarity' | 'note'> & Partial<Item>): void => {
  all.set(item.id, { stack: 99, weight: 0.3, rarity: 'common', note: '', ...item, ...(item.durability && { durability: Math.round(item.durability) }) });
};

const raw = (category: Category, rows: readonly (readonly [id: string, name: string, weight: number, rarity: Rarity, note: string, more?: Partial<Item>])[]): void => {
  for (const [id, name, weight, rarity, note, more] of rows) add({ id, name, category, weight, rarity, note, ...more });
};

raw('material', [
  ['wood', 'Wood', 0.8, 'common', 'Felled timber. Burns, builds and shapes every handle.', { fuel: 14 }],
  ['branch', 'Branch', 0.3, 'common', 'Fallen branch. Three make a piece of usable wood.', { fuel: 5 }],
  ['bamboo', 'Bamboo', 0.4, 'common', 'Light, straight and springy.', { fuel: 6 }],
  ['fiber', 'Fiber', 0.1, 'common', 'Twisted into cord and bindings.'],
  ['rock', 'Rock', 1, 'common', 'Rough stone from boulders and river banks.'],
  ['sand', 'Sand', 0.6, 'common', 'Melts into glass.'],
  ['clay', 'Clay', 0.7, 'common', 'Wet river clay for bricks and furnaces.'],
  ['flint', 'Flint', 0.3, 'common', 'Holds a sharp edge.'],
  ['seed', 'Tree Seed', 0.05, 'common', 'Proof that an old tree stood here.', { feed: 2 }],
  ['reed', 'Reed', 0.1, 'common', 'Water grass, woven like fiber.'],
  ['shell', 'Shell', 0.1, 'common', 'Washed up by the tide.'],
  ['leather', 'Leather', 0.4, 'common', 'Tanned hide.'],
  ['hide', 'Animal Hide', 0.6, 'common', 'Raw hide. Dry it over a fire to make leather.'],
  ['bone', 'Bone', 0.4, 'common', 'Hard and light.'],
  ['feather', 'Feather', 0.02, 'common', 'Steadies an arrow.'],
  ['wolfFang', 'Wolf Fang', 0.1, 'uncommon', 'Trophy of a dangerous hunt.'],
  ['antler', 'Antler', 0.8, 'uncommon', 'Shed by a sacred deer.'],
  ['frostFur', 'Frost Fur', 0.5, 'rare', 'Never warms, never wets.'],
  ['shellPlate', 'Ancient Shell', 2, 'epic', 'Plate of a guardian tortoise.'],
  ['dragonScale', 'Dragon Scale', 1, 'epic', 'Turns blades and flame.'],
  ['dragonHorn', 'Dragon Horn', 2, 'legendary', 'Hums before a storm.'],
  ['phoenixFeather', 'Phoenix Feather', 0.05, 'legendary', 'Warm to the touch forever.'],
  ['plank', 'Wooden Plank', 0.7, 'common', 'Sawn board for floors and furniture.', { fuel: 10 }],
  ['stoneBlock', 'Stone Block', 2, 'common', 'Dressed stone for foundations and walls.'],
  ['brick', 'Brick', 1, 'common', 'Fired clay.'],
  ['glass', 'Glass', 0.5, 'common', 'Clear pane.'],
  ['charcoal', 'Charcoal', 0.3, 'common', 'Burns hotter than wood.', { fuel: 40 }],
]);
raw('mineral', [
  ['coal', 'Coal', 0.5, 'common', 'Reliable fuel.', { fuel: 45 }],
  ['mapOre', 'Map Ore', 1, 'uncommon', 'Its veins trace the land around it. Charts are ground from it.'],
  ['ironOre', 'Iron Ore', 1.2, 'common', 'Smelts into iron.'],
  ['silverOre', 'Silver Ore', 1.2, 'uncommon', 'Smelts into silver. Needs an iron pickaxe.'],
  ['goldOre', 'Golden Ore', 1.4, 'rare', 'Smelts into gold. Needs a silver pickaxe.'],
  ['crystalOre', 'Crystal Ore', 0.8, 'rare', 'Focuses spiritual power.'],
  ['mithrilOre', 'Mithril Ore', 0.9, 'epic', 'Light as frost. Needs a golden pickaxe.'],
  ['obsidianOre', 'Obsidian Ore', 1.2, 'rare', 'Volcanic glass that drinks heat.'],
  ['orichalcumOre', 'Orichalcum Ore', 1.4, 'epic', 'Copper-red metal of the old empire. Needs a mithril pickaxe.'],
  ['boneShard', 'Ancient Bone Shard', 1, 'legendary', 'Remains of things that walked before men. Needs an orichalcum pickaxe.'],
  ['northernIce', 'Northern Ice', 0.8, 'rare', 'Ice that has never thawed.'],
  ['adamantiteOre', 'Adamantite Ore', 1.8, 'divine', 'Heaven-fallen metal. Needs an ancient bone pickaxe.'],
  ['ironIngot', 'Iron Ingot', 1.5, 'common', 'Forged iron.'],
  ['silverIngot', 'Silver Ingot', 1.5, 'uncommon', 'Refined silver.'],
  ['goldIngot', 'Gold Ingot', 1.8, 'rare', 'Refined gold.'],
  ['mithrilIngot', 'Mithril Ingot', 1, 'epic', 'Refined mithril.'],
  ['orichalcumIngot', 'Orichalcum Ingot', 1.6, 'epic', 'Refined orichalcum.'],
  ['boneIngot', 'Refined Ancient Bone', 1.2, 'legendary', 'Bone fused in spirit fire.'],
  ['adamantiteIngot', 'Adamantite Ingot', 2, 'divine', 'Refined adamantite.'],
]);
raw('spirit', [
  ['spiritStone', 'Spirit Stone', 0.2, 'uncommon', 'Holds a breath of heaven and earth.'],
  ['spiritCrystal', 'Spirit Crystal', 0.2, 'rare', 'Condensed from spirit stones.'],
  ['beastCore', 'Beast Core', 0.2, 'rare', 'The seat of a spirit beast\'s power. Strengthens equipment.'],
  ['spiritWood', 'Spirit Wood', 0.8, 'rare', 'Heartwood of an ancient tree.', { fuel: 60 }],
  ['essence', 'Spirit Essence', 0.1, 'uncommon', 'Gathered from sacred creatures.'],
  ['heavenlyEssence', 'Heavenly Essence', 0.1, 'legendary', 'A drop of the sky.'],
  ['ancientJade', 'Ancient Jade', 0.5, 'epic', 'Wards the spirit of its bearer.'],
  ['divineCrystal', 'Divine Crystal', 0.3, 'divine', 'Shines without light.'],
  ['fireCrystal', 'Spirit Fire Crystal', 0.3, 'rare', 'Burns for hours in a furnace.', { fuel: 600 }],
  ['dragonEssence', 'Dragon Essence', 0.1, 'legendary', 'Liquid thunder.'],
  ['dragonCore', 'Dragon Core', 0.5, 'divine', 'Heart of a dragon.'],
  ['phoenixEssence', 'Phoenix Essence', 0.1, 'divine', 'Flame that remembers.'],
  ['lotusFlower', 'Lotus Flower', 0.1, 'uncommon', 'Opens where qi is calm.', { food: { health: 6, stamina: 10, qi: 6 } }],
]);
const COOKED = 'Cooked over a fire.';
raw('food', [
  ['herb', 'Medicinal Herb', 0.05, 'common', 'Bitter and healing.', { food: { health: 8, stamina: 0 }, feed: 4 }],
  ['aquaticHerb', 'Aquatic Herb', 0.05, 'common', 'Grows in still water.', { food: { health: 10, stamina: 4 }, feed: 4 }],
  ['mushroom', 'Mushroom', 0.1, 'common', 'Earthy.', { food: { health: 4, stamina: 8 }, bait: 0.1, feed: 3 }],
  ['berry', 'Wild Berry', 0.05, 'common', 'Sweet.', { food: { health: 3, stamina: 8 }, bait: 0.15, feed: 6 }],
  ['rawMeat', 'Raw Meat', 0.6, 'common', 'Better cooked.', { food: { health: 2, stamina: 4 }, bait: 0.25, feed: 14 }],
  ['cookedMeat', 'Cooked Meat', 0.5, 'common', COOKED, { food: { health: 30, stamina: 35 } }],
  ['grilledFish', 'Grilled Fish', 0.4, 'common', COOKED, { food: { health: 24, stamina: 28 } }],
  ['spiritFish', 'Steamed Spirit Fish', 0.4, 'rare', 'Its warmth settles in the dantian.', { food: { health: 45, stamina: 45, qi: 25 } }],
  ['herbSoup', 'Herbal Broth', 0.4, 'uncommon', 'Keeps the cold out for five minutes.', { food: { health: 40, stamina: 20, warm: 300 } }],
  ['qiPill', 'Qi Gathering Pill', 0.05, 'rare', 'Refills spiritual energy.', { food: { health: 10, stamina: 10, qi: 60 } }],
]);

/** Fish: biome and hours are matched when a line is cast. */
export interface FishKind { id: string; name: string; rarity: Rarity; strength: number; weight: number; color: string; length: number }
export const FISH: readonly FishKind[] = [
  { id: 'commonCarp', name: 'Common Carp', rarity: 'common', strength: 0.3, weight: 1.2, color: '#8a7440', length: 0.5 },
  { id: 'silverCarp', name: 'Silver Carp', rarity: 'common', strength: 0.36, weight: 1.6, color: '#aeb8bd', length: 0.55 },
  { id: 'riverCatfish', name: 'River Catfish', rarity: 'common', strength: 0.45, weight: 2.2, color: '#4d4a44', length: 0.65 },
  { id: 'rainbowTrout', name: 'Rainbow Trout', rarity: 'uncommon', strength: 0.5, weight: 1.4, color: '#9a8f86', length: 0.5 },
  { id: 'blackFish', name: 'Black Fish', rarity: 'uncommon', strength: 0.55, weight: 2.4, color: '#2b2f33', length: 0.7 },
  { id: 'goldenCarp', name: 'Golden Carp', rarity: 'rare', strength: 0.55, weight: 1.8, color: '#c8882a', length: 0.6 },
  { id: 'spiritKoi', name: 'Spirit Koi', rarity: 'rare', strength: 0.6, weight: 1.5, color: '#d9643a', length: 0.6 },
  { id: 'jadeFish', name: 'Jade Spirit Fish', rarity: 'epic', strength: 0.7, weight: 1.6, color: '#4fa585', length: 0.65 },
  { id: 'dragonFish', name: 'Ancient Dragon Fish', rarity: 'legendary', strength: 0.85, weight: 6, color: '#8c3b2b', length: 1.2 },
  { id: 'divineKoi', name: 'Divine Golden Koi', rarity: 'divine', strength: 0.92, weight: 3, color: '#e8b84a', length: 0.9 },
];
for (const f of FISH) add({
  id: f.id, name: f.name, category: 'food', rarity: f.rarity, stack: 20, weight: f.weight, note: 'Grill it, feed it to a mount, or keep it for alchemy.',
  food: { health: 3, stamina: 5 }, feed: 12 + 20 * f.strength,
});

const gear = (id: string, name: string, tier: number, g: Gear, category: 'tool' | 'weapon', durability: number, more: Partial<Item> = {}): void => {
  const t = TIERS[tier]!;
  add({ id, name, category, rarity: t.rarity, stack: 1, weight: 2 + g.reach * 0.5, note: '', tier, level: t.level, durability, gear: g, repair: t.bar, ...more });
};
/** Item id of a tier piece, e.g. `ironSword`. */
export const pieceId = (tier: number, piece: string): string => TIERS[tier]!.id + piece[0]!.toUpperCase() + piece.slice(1);

export const ARMOR_PIECES = [
  { piece: 'helmet', name: 'Helmet', slot: 'helmet', share: 0.15, weight: 2 }, { piece: 'chest', name: 'Chest Armor', slot: 'chest', share: 0.35, weight: 6 },
  { piece: 'arms', name: 'Arm Guards', slot: 'arms', share: 0.13, weight: 2 }, { piece: 'legs', name: 'Leg Armor', slot: 'legs', share: 0.24, weight: 4 }, { piece: 'boots', name: 'Boots', slot: 'boots', share: 0.13, weight: 2 },
] as const;

TIERS.forEach((t, i) => {
  const make = (piece: string, name: string, g: Gear, category: 'tool' | 'weapon', durability = t.durability): void => gear(pieceId(i, piece), `${t.name} ${name}`, i, g, category, durability);
  make('pickaxe', 'Pickaxe', { kind: 'pickaxe', combat: t.pick[0], wood: t.pick[1], mining: t.pick[2], dig: t.pick[2] * 0.25, swing: 0.66, reach: 1.9, stagger: 0.4 }, 'tool');
  make('axe', 'Axe', { kind: 'axe', combat: t.axe[0], wood: t.axe[1], mining: t.axe[2], dig: 1.5, swing: 0.62, reach: 1.9, stagger: 0.5 }, 'tool');
  make('shovel', 'Shovel', { kind: 'shovel', combat: t.pick[0] * 0.8, wood: 1, mining: 0, dig: t.pick[2], swing: 0.66, reach: 1.9, stagger: 0.2 }, 'tool');
  make('sword', 'Sword', { kind: 'sword', combat: t.sword, wood: Math.round(t.axe[1] * 0.12), mining: i === 0 ? 0 : 1, dig: 1, swing: 0.44, reach: 2.2, stagger: 0.25 }, 'weapon', t.durability * 1.1);
  if (i > 0) make('club', 'Club', { kind: 'club', combat: t.club, wood: 2, mining: 0, dig: 1, swing: 0.7, reach: 2, stagger: 1 }, 'weapon', t.durability * 1.2);
  make('spear', 'Spear', { kind: 'spear', combat: Math.round(t.sword * 0.92), wood: 1, mining: 0, dig: 1, swing: 0.56, reach: 3.2, stagger: 0.35 }, 'weapon');
  make('bow', 'Bow', { kind: 'bow', combat: Math.round(t.sword * 0.85), wood: 1, mining: 0, dig: 0, swing: 0.6, reach: 1.6, stagger: 0.3 }, 'weapon', t.durability * 0.9);
  add({
    id: pieceId(i, 'shield'), name: `${t.name} Shield`, category: 'weapon', rarity: t.rarity, stack: 1, weight: 4, note: 'Hold the secondary action to block.', tier: i, level: t.level,
    durability: t.durability * 1.3, slot: 'offHand', stats: { defense: Math.round(t.armor * 0.18) }, block: 0.5 + i * 0.05, repair: t.bar,
  });
  for (const a of ARMOR_PIECES) add({
    id: pieceId(i, a.piece), name: `${t.name} ${a.name}`, category: 'armor', rarity: t.rarity, stack: 1, weight: a.weight * (i === 4 ? 0.7 : 1), note: '', tier: i, level: t.level,
    durability: t.durability * 1.2, slot: a.slot, stats: { ...t.extra, defense: Math.round(t.armor * a.share) }, repair: t.bar,
  });
  add({ id: pieceId(i, 'arrow'), name: `${t.name} Arrow`, category: 'weapon', rarity: t.rarity, weight: 0.05, note: 'Loosed from a bow.', tier: i, ammo: Math.round(t.sword * 0.35) });
});

gear('woodenClub', 'Wooden Club', 0, { kind: 'club', combat: 8, wood: 2, mining: 0, dig: 1, swing: 0.62, reach: 1.9, stagger: 0.9 }, 'weapon', 70, { repair: 'wood' });
gear('torch', 'Wooden Torch', 0, { kind: 'torch', combat: 4, wood: 1, mining: 0, dig: 1, swing: 0.6, reach: 1.7, stagger: 0.1 }, 'tool', 240, { repair: 'coal', note: 'Lights the way and keeps the cold at bay while held.' });
gear('bambooRod', 'Bamboo Fishing Rod', 0, { kind: 'rod', combat: 1, wood: 0, mining: 0, dig: 0, swing: 0.8, reach: 1.2, stagger: 0 }, 'tool', 60, { repair: 'bamboo', note: 'Use it facing water. Bait in the backpack is used automatically.' });
gear('silverRod', 'Silver Fishing Rod', 2, { kind: 'rod', combat: 1, wood: 0, mining: 0, dig: 0, swing: 0.8, reach: 1.2, stagger: 0 }, 'tool', 240, { level: 10, note: 'Its line rarely snaps.' });
gear('spiritStaff', 'Spirit Staff', 2, { kind: 'staff', combat: 34, wood: 1, mining: 0, dig: 1, swing: 0.6, reach: 2.4, stagger: 0.5 }, 'weapon', 300, { repair: 'spiritWood', note: 'Qi Slash deals half again as much damage.' });
gear('divineStaff', 'Celestial Staff', 5, { kind: 'staff', combat: 128, wood: 1, mining: 0, dig: 1, swing: 0.56, reach: 2.6, stagger: 0.7 }, 'weapon', 900, { repair: 'spiritCrystal', note: 'Qi Slash deals half again as much damage.' });

for (const a of ARMOR_PIECES) add({
  id: `wooden${a.piece[0]!.toUpperCase()}${a.piece.slice(1)}`, name: `Wooden ${a.name}`, category: 'armor', stack: 1, weight: a.weight * 0.6, note: '', tier: 0, level: 1, durability: 70, slot: a.slot,
  stats: { defense: Math.max(1, Math.round(10 * a.share)) }, repair: 'wood',
});
const wear = (id: string, name: string, slot: Item['slot'], rarity: Rarity, level: number, repair: string, stats: Partial<Attributes>, note: string): void =>
  add({ id, name, category: slot === 'necklace' || slot === 'ring' || slot === 'artifact' ? 'accessory' : 'armor', rarity, stack: 1, weight: 0.6, note, level, durability: 300 + level * 10, slot, stats, repair });
wear('furMantle', 'Fur Mantle', 'shoulder', 'common', 1, 'hide', { defense: 4, ice: 12 }, 'Warm enough for a snowfield.');
wear('frostMantle', 'Frost Fur Mantle', 'shoulder', 'rare', 25, 'frostFur', { defense: 26, ice: 30, spirit: 8 }, 'Cold cannot find you.');
wear('dragonMantle', 'Dragonscale Mantle', 'shoulder', 'legendary', 55, 'dragonScale', { defense: 90, fire: 30, ice: 14, lightning: 20 }, 'Worn by those who came back.');
wear('leatherGloves', 'Leather Gloves', 'gloves', 'common', 1, 'leather', { defense: 3, gather: 0.08 }, 'A better grip gathers faster.');
wear('crystalGloves', 'Crystal-Set Gloves', 'gloves', 'rare', 22, 'crystalOre', { defense: 16, gather: 0.18, spirit: 6 }, 'Finds the grain of any stone.');
wear('leatherBelt', 'Porter\'s Belt', 'belt', 'common', 1, 'leather', { defense: 2, carry: 40 }, 'Carries more weight.');
wear('jadeBelt', 'Jade Belt', 'belt', 'epic', 32, 'ancientJade', { defense: 18, carry: 90, spirit: 16 }, 'Weight is a habit of the mind.');
wear('fangNecklace', 'Wolf Fang Necklace', 'necklace', 'uncommon', 5, 'bone', { health: 20 }, 'Courage on a cord.');
wear('jadeNecklace', 'Ancient Jade Pendant', 'necklace', 'epic', 30, 'ancientJade', { health: 45, spirit: 30 }, 'Guards the spirit.');
wear('crystalRing', 'Crystal Ring', 'ring', 'rare', 15, 'crystalOre', { spirit: 12, stamina: 12 }, 'Steadies the breath.');
wear('obsidianRing', 'Obsidian Ring', 'ring', 'rare', 25, 'obsidianOre', { fire: 25 }, 'Drinks heat.');
wear('iceRing', 'Northern Ice Ring', 'ring', 'rare', 25, 'northernIce', { ice: 25 }, 'Older than winter.');
wear('spatialRing', 'Spatial Ring', 'ring', 'epic', 30, 'spiritCrystal', { slots: 20, carry: 120 }, 'Twenty more slots, somewhere else.');
wear('voidRing', 'Void Spatial Ring', 'ring', 'legendary', 50, 'divineCrystal', { slots: 40, carry: 300 }, 'Forty more slots, nowhere at all.');
wear('spiritBell', 'Spirit Bell', 'artifact', 'rare', 20, 'spiritCrystal', { spirit: 24, gather: 0.05 }, 'Rings when treasure is near.');
wear('phoenixCenser', 'Phoenix Censer', 'artifact', 'divine', 60, 'phoenixFeather', { spirit: 80, health: 80, stamina: 30, fire: 25 }, 'An ember of rebirth.');

add({ id: 'chart', name: 'Prospector\'s Chart', category: 'spirit', rarity: 'uncommon', stack: 10, weight: 0.1, note: 'Marks the nearest undiscovered place on the map.', use: 'chart' });

export const ITEMS: ReadonlyMap<string, Item> = all;
/** Building pieces register their kits here once the piece table is known. */
export const registerKit = (id: string, name: string, note: string, weight = 4): void => add({ id, name, category: 'structure', stack: 10, weight, note, places: id });

export const itemOf = (id: string): Item => {
  const item = all.get(id);
  if (!item) throw new Error(`Unknown item "${id}"`);
  return item;
};
/** Fish that feed the body only; rarer ones are kept for the spirit. */
export const COMMON_FISH = FISH.filter((f) => f.rarity === 'common' || f.rarity === 'uncommon').map((f) => f.id);
export const SPIRIT_FISH = FISH.filter((f) => !COMMON_FISH.includes(f.id)).map((f) => f.id);
