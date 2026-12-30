import type { Cost } from './inventory';
import { ARMOR_PIECES, COMMON_FISH, itemOf, pieceId, SPIRIT_FISH, TIERS } from './items';
import { pieceOf, type StationKind } from './pieces';

export type CraftGroup = 'tools' | 'weapons' | 'armor' | 'accessories' | 'structures' | 'supplies';
export interface Recipe {
  id: string;
  /** Item produced and how many. */
  out: string; n: number;
  cost: Cost;
  /** Workbench level required nearby; zero means bare hands. */
  bench: number;
  group: CraftGroup;
}

const list: Recipe[] = [];
const recipe = (group: CraftGroup, bench: number, out: string, cost: Cost, n = 1): void => {
  itemOf(out);
  for (const id of Object.keys(cost)) itemOf(id);
  list.push({ id: `${out}:${list.length}`, out, n, cost, bench, group });
};

recipe('supplies', 0, 'wood', { branch: 3 });
recipe('supplies', 0, 'fiber', { reed: 2 }, 3);
recipe('tools', 0, 'stoneAxe', { wood: 3, rock: 5, fiber: 2 });
recipe('tools', 0, 'stonePickaxe', { wood: 4, rock: 6, fiber: 3 });
recipe('tools', 0, 'stoneShovel', { wood: 3, rock: 3, fiber: 2 });
recipe('weapons', 0, 'woodenClub', { wood: 5, fiber: 2 });
recipe('tools', 0, 'torch', { wood: 2, fiber: 1, coal: 1 });
recipe('structures', 0, 'workbench', pieceOf('workbench').cost);
recipe('structures', 0, 'campfire', pieceOf('campfire').cost);
recipe('structures', 0, 'woodenChest', pieceOf('woodenChest').cost);
recipe('tools', 1, 'bambooRod', { bamboo: 4, fiber: 4, bone: 1 });
recipe('supplies', 1, 'plank', { wood: 2 });
recipe('weapons', 1, 'stoneArrow', { wood: 5, flint: 2, feather: 5 }, 10);
recipe('weapons', 1, 'stoneSword', { wood: 3, rock: 6, flint: 3, fiber: 3 });
recipe('weapons', 1, 'stoneSpear', { wood: 6, flint: 3, fiber: 3 });
recipe('weapons', 1, 'stoneBow', { wood: 5, bamboo: 3, fiber: 6 });
recipe('weapons', 1, 'stoneShield', { wood: 10, rock: 4, fiber: 4 });
recipe('accessories', 1, 'furMantle', { hide: 5, fiber: 4 });
recipe('accessories', 1, 'leatherGloves', { leather: 3, fiber: 2 });
recipe('accessories', 1, 'leatherBelt', { leather: 4, bone: 1 });
recipe('accessories', 1, 'fangNecklace', { wolfFang: 3, fiber: 3, bone: 2 });
recipe('supplies', 1, 'chart', { mapOre: 3, bamboo: 2 });

const WOODEN: Record<string, Cost> = { helmet: { wood: 5, fiber: 2 }, chest: { wood: 12, fiber: 6 }, arms: { wood: 4, fiber: 2 }, legs: { wood: 8, fiber: 4 }, boots: { wood: 4, fiber: 3 } };
const PLATES: Record<string, readonly [bars: number, leather: number, fiber: number]> = { helmet: [5, 2, 0], chest: [12, 5, 3], arms: [4, 2, 0], legs: [8, 4, 0], boots: [4, 4, 0] };
for (const { piece } of ARMOR_PIECES) recipe('armor', 1, `wooden${piece[0]!.toUpperCase()}${piece.slice(1)}`, WOODEN[piece]!);

/** Gems and trophies that set the higher tiers apart, per tier. */
const ACCENT: readonly Cost[] = [{}, {}, {}, { crystalOre: 1 }, { spiritCrystal: 1 }, { obsidianOre: 2, spiritWood: 2 }, { beastCore: 1, northernIce: 2 }, { divineCrystal: 1, beastCore: 1 }];
const filled = (cost: Record<string, number>): Cost => Object.fromEntries(Object.entries(cost).filter(([, n]) => n > 0));

TIERS.forEach((t, i) => {
  // Stone armour is bulky block work; everything above follows the iron patterns.
  for (const { piece } of ARMOR_PIECES) {
    const [bars, leather, fiber] = PLATES[piece]!;
    if (i === 0) recipe('armor', 1, pieceId(0, piece), { rock: bars * 3, fiber: 3 + fiber, hide: Math.ceil(leather / 2) });
    else recipe('armor', t.bench, pieceId(i, piece), filled({ [t.bar]: bars, leather, fiber, ...(piece === 'chest' || piece === 'helmet' ? ACCENT[i] : {}) }));
  }
  if (i === 0) return;
  const wood = i >= 5 ? 'spiritWood' : 'wood';
  const forge = (group: CraftGroup, piece: string, cost: Record<string, number>, n = 1): void => recipe(group, t.bench, pieceId(i, piece), filled({ ...cost, ...(n === 1 ? ACCENT[i] : {}) }), n);
  forge('weapons', 'sword', { [t.bar]: 5, [wood]: 2, leather: 2 });
  forge('tools', 'pickaxe', { [t.bar]: 4, [wood]: 3, fiber: 2 });
  forge('tools', 'axe', { [t.bar]: 4, [wood]: 3, leather: 2 });
  forge('tools', 'shovel', { [t.bar]: 3, [wood]: 3, fiber: 2 });
  forge('weapons', 'club', { [t.bar]: 5, [wood]: 4, leather: 2 });
  forge('weapons', 'spear', { [t.bar]: 3, [wood]: 5, leather: 1 });
  forge('weapons', 'bow', { [t.bar]: 3, [wood]: 5, fiber: 4, leather: 2 });
  forge('weapons', 'shield', { [t.bar]: 6, [wood]: 4, leather: 3 });
  forge('weapons', 'arrow', { [t.bar]: 1, wood: 5, feather: 5 }, 10);
});
recipe('tools', 2, 'silverRod', { silverIngot: 3, bamboo: 4, fiber: 8 });
recipe('weapons', 2, 'spiritStaff', { spiritWood: 6, silverIngot: 3, spiritCrystal: 1 });
recipe('weapons', 4, 'divineStaff', { spiritWood: 14, orichalcumIngot: 5, spiritCrystal: 6, dragonHorn: 1 });
recipe('accessories', 2, 'crystalRing', { silverIngot: 2, crystalOre: 3 });
recipe('accessories', 3, 'frostMantle', { frostFur: 5, leather: 4, silverIngot: 2 });
recipe('accessories', 3, 'crystalGloves', { leather: 4, goldIngot: 2, crystalOre: 4 });
recipe('accessories', 3, 'obsidianRing', { goldIngot: 2, obsidianOre: 5 });
recipe('accessories', 3, 'iceRing', { silverIngot: 2, northernIce: 5 });
recipe('accessories', 3, 'jadeNecklace', { goldIngot: 2, ancientJade: 4 });
recipe('accessories', 3, 'jadeBelt', { leather: 6, ancientJade: 3, mithrilIngot: 1 });
recipe('accessories', 3, 'spatialRing', { mithrilIngot: 2, spiritCrystal: 5, beastCore: 2 });
recipe('accessories', 3, 'spiritBell', { goldIngot: 4, spiritCrystal: 3, essence: 4 });
recipe('accessories', 4, 'dragonMantle', { dragonScale: 6, leather: 6, orichalcumIngot: 3 });
recipe('accessories', 5, 'voidRing', { adamantiteIngot: 2, divineCrystal: 3, dragonCore: 1 });
recipe('accessories', 5, 'phoenixCenser', { orichalcumIngot: 4, phoenixFeather: 2, phoenixEssence: 1, heavenlyEssence: 2 });

export const RECIPES: readonly Recipe[] = list;

/** Something a fire turns into something else, one batch at a time. */
export interface Process {
  id: string;
  stations: readonly StationKind[];
  cost: Cost;
  out: string; n: number;
  /** Seconds per batch. */
  time: number;
  /** Character level needed to refine this material. */
  level: number;
}
const smelt = (out: string, cost: Cost, time: number, level = 1, n = 1, stations: readonly StationKind[] = ['furnace']): Process => ({ id: `${Object.keys(cost)[0]}>${out}`, stations, cost, out, n, time, level });
const FIRE = ['campfire', 'cooking'] as const;

export const PROCESSES: readonly Process[] = [
  smelt('ironIngot', { ironOre: 3 }, 12), smelt('silverIngot', { silverOre: 3 }, 16, TIERS[2]!.level), smelt('goldIngot', { goldOre: 4 }, 20, TIERS[3]!.level),
  smelt('mithrilIngot', { mithrilOre: 4 }, 28, TIERS[4]!.level), smelt('orichalcumIngot', { orichalcumOre: 5 }, 36, TIERS[5]!.level), smelt('boneIngot', { boneShard: 5 }, 42, TIERS[6]!.level),
  smelt('adamantiteIngot', { adamantiteOre: 6 }, 60, TIERS[7]!.level),
  smelt('glass', { sand: 3 }, 8), smelt('brick', { clay: 3 }, 8), smelt('charcoal', { wood: 5 }, 10, 1, 2, ['furnace', 'campfire']), smelt('stoneBlock', { rock: 3 }, 6), smelt('plank', { wood: 2 }, 3),
  smelt('cookedMeat', { rawMeat: 1 }, 8, 1, 1, FIRE), ...COMMON_FISH.map((f) => smelt('grilledFish', { [f]: 1 }, 8, 1, 1, FIRE)), ...SPIRIT_FISH.map((f) => smelt('spiritFish', { [f]: 1, herb: 1 }, 14, 1, 1, FIRE)),
  smelt('leather', { hide: 1 }, 10, 1, 1, FIRE), smelt('herbSoup', { herb: 3, mushroom: 1 }, 12, 1, 1, FIRE),
  smelt('qiPill', { lotusFlower: 2, aquaticHerb: 2, spiritStone: 1 }, 24, 10, 2, ['alchemy']), smelt('herbSoup', { herb: 2 }, 6, 1, 1, ['alchemy']),
  smelt('beastCore', { essence: 6, spiritCrystal: 1 }, 40, 20, 1, ['alchemy']), smelt('fireCrystal', { coal: 12, spiritStone: 2 }, 30, 20, 1, ['refinery', 'alchemy']),
  smelt('spiritCrystal', { spiritStone: 5 }, 24, 10, 1, ['refinery']), smelt('divineCrystal', { spiritCrystal: 6, heavenlyEssence: 1 }, 60, 50, 1, ['refinery']),
  smelt('heavenlyEssence', { essence: 12, lotusFlower: 4 }, 60, 40, 1, ['refinery']),
];
export const PROCESS_BY_ID: ReadonlyMap<string, Process> = new Map(PROCESSES.map((p) => [p.id + p.stations.join(), p]));
export const processKey = (p: Process): string => p.id + p.stations.join();
