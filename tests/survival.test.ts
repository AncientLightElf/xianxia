import { describe, expect, it } from 'vitest';
import { CollisionWorld, generateWorldTile } from '../src/shared/collision';
import { TICK_DT, tileOf } from '../src/shared/config';
import { SPAWN } from '../src/shared/layout';
import { Button, createCharacter, stepCharacter, UNBOUND } from '../src/shared/motor';
import { addStack, affords, BAG_SLOTS, countOf, emptySlots, moveStack, newStack, sortSlots, transact, transfer, type Slots } from '../src/shared/survival/inventory';
import { FISH, ITEMS, itemOf, TIERS } from '../src/shared/survival/items';
import { generateNodes, NODES, nodeOf, type NodeId, type ResourceNode } from '../src/shared/survival/nodes';
import { dependents, pieceColliders, PIECES, placePiece, STOREY, type Ground } from '../src/shared/survival/pieces';
import { PROCESSES, RECIPES } from '../src/shared/survival/recipes';
import { build, craft, createSurvival, dismantle, equip, parseSurvival, repair, unequip, type Building, type SurvivalState } from '../src/shared/survival/state';
import { burn, enqueue, newFire } from '../src/shared/survival/stations';
import { abilitiesOf, attributesOf, damageAfter, handOf } from '../src/shared/survival/stats';
import { GUARDIANS, WILD } from '../src/shared/survival/beasts';

const give = (slots: Slots, items: Record<string, number>): void => { for (const [id, n] of Object.entries(items)) expect(addStack(slots, { id, n }), id).toBeNull(); };
const total = (slots: Slots, id: string): number => countOf(slots, id);

describe('inventory', () => {
  it('stacks, splits, swaps and never creates or loses anything', () => {
    const a = emptySlots(6);
    const b = emptySlots(4);
    give(a, { wood: 150, rock: 20 });
    expect(a.filter(Boolean)).toHaveLength(3);
    expect(moveStack(a, 1, b, 0, 21)).toBe(true);
    expect(moveStack(a, 2, b, 0)).toBe(true);
    expect(b[0]).toEqual({ id: 'rock', n: 20 });
    expect(transfer(b, 0, a)).toBe(true);
    sortSlots(a);
    expect(total(a, 'wood') + total(b, 'wood')).toBe(150);
    expect(total(a, 'rock') + total(b, 'rock')).toBe(20);
  });

  it('refuses a transaction whole when anything is missing or does not fit', () => {
    const bag = emptySlots(2);
    give(bag, { wood: 99, rock: 99 });
    const before = structuredClone(bag);
    expect(transact(bag, { wood: 100 })).toBe(false);
    expect(transact(bag, { wood: 1 }, [newStack('stoneAxe')])).toBe(false);
    expect(bag).toEqual(before);
    expect(transact(bag, { wood: 99 }, [newStack('stoneAxe')])).toBe(true);
    expect(bag[0]).toMatchObject({ id: 'stoneAxe', d: 90 });
  });
});

describe('content tables', () => {
  it('only refer to things that exist', () => {
    for (const { drops } of Object.values(NODES)) for (const d of drops) itemOf(d.id);
    for (const { drops } of [...Object.values(WILD), ...Object.values(GUARDIANS)]) for (const d of drops) itemOf(d.id);
    for (const p of PROCESSES) for (const id of [p.out, ...Object.keys(p.cost)]) itemOf(id);
    for (const p of PIECES.values()) for (const cost of [p.cost, ...(p.upgrades ?? []).map((u) => u.cost)]) for (const id of Object.keys(cost)) itemOf(id);
    for (const i of ITEMS.values()) if (i.repair) itemOf(i.repair);
  });

  it('gives every tier a complete set of equipment that can be crafted and repaired', () => {
    const craftable = new Set(RECIPES.map((r) => r.out));
    for (const { id } of TIERS) for (const piece of ['Sword', 'Pickaxe', 'Axe', 'Bow', 'Spear', 'Shield', 'Helmet', 'Chest', 'Arms', 'Legs', 'Boots']) expect(craftable.has(id + piece), id + piece).toBe(true);
    for (const i of ITEMS.values()) if (i.durability) expect(craftable.has(i.id) && i.repair, i.id).toBeTruthy();
  });

  it('can reach every material from bare hands', () => {
    const have = new Set<string>();
    const power: Record<string, number> = { wood: 1, mining: 0, dig: 1, gather: 1 };
    let bench = 0;
    const wild = [...Object.values(WILD), ...Object.values(GUARDIANS)].flatMap((w) => w.drops.map((d) => d.id));
    for (const id of [...wild, ...FISH.map((f) => f.id)]) have.add(id);
    const lacksHunting = new Set<string>();
    for (let size = -1; size !== have.size + bench; ) {
      size = have.size + bench;
      for (const n of Object.values(NODES)) if (power[n.work]! >= n.need && power[n.work]! > 0) for (const d of n.drops) have.add(d.id);
      for (const r of RECIPES) if (r.bench <= bench && Object.keys(r.cost).every((c) => have.has(c))) {
        have.add(r.out);
        const { gear } = itemOf(r.out);
        if (gear) for (const [k, v] of [['wood', gear.wood], ['mining', gear.mining], ['dig', gear.dig]] as const) power[k] = Math.max(power[k]!, v);
      }
      for (const p of PROCESSES) if (Object.keys(p.cost).every((c) => have.has(c)) && [...PIECES.values()].some((q) => p.stations.includes(q.station!) && Object.keys(q.cost).every((c) => have.has(c)) && q.bench <= bench)) have.add(p.out);
      const up = PIECES.get('workbench')!.upgrades!;
      if (have.has('workbench')) while (bench < 5 && Object.keys(up[bench]!.cost).every((c) => have.has(c)) && up[bench]!.bench <= bench) bench++;
    }
    for (const i of ITEMS.values()) if (!have.has(i.id) && i.category !== 'structure') lacksHunting.add(i.id);
    expect([...lacksHunting]).toEqual([]);
    expect(bench).toBe(5);
  });
});

const world = new CollisionWorld((tx, tz) => generateWorldTile(tx, tz, 1));
const nodesAround = (x: number, z: number, r: number): ResourceNode[] => {
  const out: ResourceNode[] = [];
  for (let tz = tileOf(z - r); tz <= tileOf(z + r); tz++) for (let tx = tileOf(x - r); tx <= tileOf(x + r); tx++) out.push(...generateNodes(generateWorldTile(tx, tz, 1)));
  return out.filter((n) => Math.hypot(n.x - x, n.z - z) < r);
};

describe('resources in the world', () => {
  const near = nodesAround(SPAWN.x, SPAWN.z + 40, 150);
  const count = (list: ResourceNode[], kind: NodeId): number => list.filter((n) => n.kind === kind).length;

  it('offers a beginner everything needed within a short walk', () => {
    for (const [kind, n] of [['branch', 8], ['pebbles', 8], ['fiber', 7], ['coal', 3], ['iron', 3], ['clay', 4], ['sand', 3]] as const) expect(count(near, kind), kind).toBeGreaterThanOrEqual(n);
    for (const n of near) expect(Math.abs(world.heightAt(n.x, n.z) - n.y), n.key).toBeLessThan(0.3);
    expect(near.filter((n) => n.y < -1.8)).toEqual([]);
  });

  it('places rare minerals only where they belong', () => {
    const cinder = nodesAround(-2650, -1850, 420);
    const frost = nodesAround(-500, -3350, 420);
    expect(count(cinder, 'obsidian')).toBeGreaterThan(5);
    expect(count(cinder, 'orichalcum')).toBeGreaterThan(1);
    expect(count(frost, 'northernIce')).toBeGreaterThan(5);
    for (const kind of ['obsidian', 'orichalcum', 'adamantite', 'northernIce', 'ancientBone', 'mithril'] as const) expect(count(near, kind), kind).toBe(0);
    expect(count(cinder, 'adamantite') + count(frost, 'adamantite')).toBeGreaterThan(0);
    expect(new Set(near.map((n) => n.key)).size).toBe(near.length);
  });
});

/** Swings of a tool until a node gives in. */
const swings = (kind: NodeId, tool: string | null): number => {
  const { gear } = handOf(tool ? newStack(tool) : null, 70);
  const n = nodeOf(kind);
  const power = n.work === 'gather' ? 1 : gear[n.work];
  return power < n.need || power <= 0 ? Infinity : Math.ceil(n.health / power);
};

describe('early progression', () => {
  it('leads from bare hands to an iron sword without ever needing something out of reach', () => {
    const s = createSurvival();
    expect(s.bag.every((b) => b === null)).toBe(true);
    expect(swings('largeRock', null)).toBe(Infinity);
    expect(swings('smallTree', null)).toBeLessThan(80);
    const make = (out: string, bench = 0): void => expect(craft(s, RECIPES.find((r) => r.out === out)!, bench).outcome, out).toBe('ok');
    give(s.bag, { branch: 9, rock: 5, fiber: 5 });
    for (let i = 0; i < 3; i++) make('wood');
    make('stoneAxe');
    expect(swings('smallTree', 'stoneAxe')).toBe(4);
    give(s.bag, { wood: 40, rock: 6 });
    make('stonePickaxe');
    expect(swings('iron', 'stonePickaxe')).toBeLessThan(25);
    expect(swings('silver', 'stonePickaxe')).toBe(Infinity);
    give(s.bag, { rock: 50, coal: 12, clay: 20, sand: 12, fiber: 20, wood: 40, ironOre: 60, leather: 20 });
    make('stoneShovel');
    make('workbench');
    make('campfire');

    const f = newFire(0);
    f.fuel = { id: 'coal', n: 8 };
    const iron = PROCESSES.find((p) => p.out === 'ironIngot')!;
    expect(enqueue(f, s.bag, iron, 20)).toBe(20);
    burn(f, 'furnace', 12_000 * 5 + 500);
    expect(f.out[0]).toEqual({ id: 'ironIngot', n: 5 });
    burn(f, 'furnace', 12_000 * 400);
    expect(f.out[0]!.n).toBe(20);
    expect(f.queue).toEqual([]);
    transfer(f.out, 0, s.bag);
    expect(craft(s, RECIPES.find((r) => r.out === 'ironSword')!, 1).outcome).toBe('bench');
    make('ironSword', 2);
    expect(handOf(s.bag.find((b) => b?.id === 'ironSword')!, 1).gear.combat).toBe(25);
  });

  it('stops a furnace safely when fuel or space runs out', () => {
    const bag = emptySlots(30);
    give(bag, { rock: 90 });
    const f = newFire(0);
    f.fuel = { id: 'wood', n: 1 };
    const blocks = PROCESSES.find((p) => p.out === 'stoneBlock')!;
    enqueue(f, bag, blocks, 10);
    burn(f, 'furnace', 1e9);
    expect(f.out[0]!.n).toBe(2);
    expect(f.queue[0]!.left).toBe(8);
    f.out = f.out.map(() => ({ id: 'glass', n: 99 }));
    f.fuel = { id: 'coal', n: 5 };
    burn(f, 'furnace', 2e9);
    expect(f.fuel!.n).toBe(5);
    // Many short visits come to the same as one long absence.
    const [x, y] = [newFire(0), newFire(0)];
    for (const q of [x, y]) {
      q.fuel = { id: 'coal', n: 3 };
      q.queue.push({ key: `${blocks.id}${blocks.stations.join()}`, left: 12 });
    }
    burn(x, 'furnace', 50_000);
    for (let t = 0; t <= 50_000; t += 137) burn(y, 'furnace', t);
    burn(y, 'furnace', 50_000);
    expect(y.out).toEqual(x.out);
    expect(y.progress).toBeCloseTo(x.progress, 5);
  });
});

describe('equipment', () => {
  it('protects by diminishing returns and rewards a full set', () => {
    const s = createSurvival();
    for (const piece of ['Helmet', 'Chest', 'Arms', 'Legs', 'Boots']) {
      s.bag[0] = newStack(`iron${piece}`);
      expect(equip(s, 0, 1)).toBe('ok');
      expect(s.bag[0]).toBeNull();
    }
    expect(attributesOf(s.equipment).defense).toBeGreaterThanOrEqual(45);
    expect(damageAfter(100, 45, 5)).toBeLessThan(90);
    expect(damageAfter(100, 1e6, 1)).toBeCloseTo(20);
    s.bag[0] = newStack('adamantiteHelmet');
    expect(equip(s, 0, 10)).toBe('level');
  });

  it('never drops what a storage ring still holds', () => {
    const s = createSurvival();
    s.bag[0] = newStack('spatialRing');
    expect(equip(s, 0, 40)).toBe('ok');
    expect(s.bag).toHaveLength(BAG_SLOTS + 20);
    for (let i = 0; i < 45; i++) s.bag[i] = { id: 'wood', n: 99 };
    expect(unequip(s, 'ring1')).toBe('space');
    expect(total(s.bag, 'wood')).toBe(45 * 99);
    for (let i = 0; i < 20; i++) s.bag[i] = null;
    expect(unequip(s, 'ring1')).toBe('ok');
    expect(s.bag).toHaveLength(BAG_SLOTS);
    expect(total(s.bag, 'wood')).toBe(25 * 99);
  });

  it('breaks, stops working and can be repaired', () => {
    const s = createSurvival();
    s.bag[0] = { ...newStack('stoneAxe'), d: 0 };
    expect(handOf(s.bag[0], 1).gear.wood).toBe(1);
    give(s.bag, { rock: 10 });
    expect(repair(s, s.bag[0]!, 1)).toBe('ok');
    expect(s.bag[0]!.d).toBe(90);
    expect(total(s.bag, 'rock')).toBe(6);
  });
});

const plain: Ground = { heightAt: () => 5, occupied: () => false };
const free = (): boolean => false;
describe('building', () => {
  const rich = (): SurvivalState => {
    const s = createSurvival();
    give(s.bag, { wood: 900, plank: 99, fiber: 200, glass: 20, clay: 60 });
    return s;
  };
  const put = (s: SurvivalState, kind: string, x: number, z: number, rot = 0, y = 5): Building => {
    const at = placePiece(kind, { x, y, z, rot }, s.buildings, plain, free);
    expect(at.refusal, `${kind} at ${x},${z}`).toBeNull();
    const b = build(s, kind, at, 3, 0);
    expect(typeof b, kind).toBe('object');
    return b as Building;
  };

  it('raises a house that stands, holds and comes down in order', () => {
    const s = rich();
    const base = put(s, 'woodFoundation', 0, 0, 0.3);
    const next = put(s, 'woodFoundation', 3.1 * Math.cos(0.3), -3.1 * Math.sin(0.3), 1);
    expect(Math.hypot(next.x - base.x, next.z - base.z)).toBeCloseTo(3);
    expect(placePiece('woodFloor', { x: 0, y: 5, z: 0, rot: 0 }, s.buildings, plain, free).refusal).toBe('support');
    const walls = [[0, 1.2], [0, -1.2], [-1.2, 0]].map(([u, v]) => put(s, 'woodWall', u! * Math.cos(0.3) + v! * Math.sin(0.3), -u! * Math.sin(0.3) + v! * Math.cos(0.3)));
    expect(new Set(walls.map((w) => `${w.x.toFixed(2)},${w.z.toFixed(2)}`)).size).toBe(3);
    const roof = put(s, 'curvedRoof', 0, 0);
    expect(roof.y).toBeCloseTo(base.y + STOREY);
    expect(placePiece('roof', { x: 0, y: 5, z: 0, rot: 0 }, s.buildings, plain, free).refusal).toBe('taken');
    const chest = put(s, 'storageCabinet', 0, 0);
    expect(chest.y).toBeCloseTo(base.y);
    expect(placePiece('table', { x: 0.2, y: 5, z: 0, rot: 0 }, s.buildings, plain, free).refusal).toBe('taken');
    expect(dependents(base, s.buildings).length).toBeGreaterThan(3);
    expect(dismantle(s, base)).toBe('support');
    chest.slots![0] = { id: 'wood', n: 1 };
    expect(dismantle(s, chest)).toBe('occupied');
    chest.slots![0] = null;
    const wood = total(s.bag, 'wood');
    for (const b of [chest, roof, ...walls, next, base]) expect(dismantle(s, b), b.kind).toBe('ok');
    expect(total(s.bag, 'wood')).toBeGreaterThan(wood);
    expect(total(s.bag, 'wood')).toBeLessThan(900);
    expect(s.buildings).toEqual([]);
  });

  it('refuses water, cliffs, solid things and reserved ground', () => {
    const at = (g: Partial<Ground>, r = free): unknown => placePiece('woodFoundation', { x: 0, y: 0, z: 0, rot: 0 }, [], { ...plain, ...g }, r).refusal;
    expect(at({ heightAt: () => -1 })).toBe('water');
    expect(at({ heightAt: (x) => 10 + x * 2 })).toBe('slope');
    expect(at({ occupied: () => true })).toBe('blocked');
    expect(at({}, () => true)).toBe('reserved');
    expect(at({ heightAt: (x) => 10 + x * 0.2 })).toBeNull();
  });

  it('is solid to walk on: up the steps, through an open door, up the stairs', () => {
    const w = new CollisionWorld((tx, tz) => generateWorldTile(tx, tz, 1));
    const [cx, cz] = [15, -118];
    const g: Ground = { heightAt: (x, z) => w.heightAt(x, z), occupied: () => false };
    const s = rich();
    const add = (kind: string, x: number, z: number, rot = 0, lift = 0): Building => {
      const at = placePiece(kind, { x: cx + x, y: w.heightAt(cx, cz) + lift, z: cz + z, rot }, s.buildings, g, free);
      expect(at.refusal, kind).toBeNull();
      const b = build(s, kind, at, 3, 0) as Building;
      w.addObject(`b${b.id}`, pieceColliders(b));
      return b;
    };
    add('woodFoundation', 0, 0);
    add('woodFoundation', 0, -3);
    add('entrySteps', 0, 1.3);
    const door = add('doorWall', 0, 1.3);
    add('woodWall', 0, -4.4);
    add('woodWall', -1.4, 0);
    const s1 = createCharacter();
    Object.assign(s1, { x: cx, z: cz + 6, y: w.heightAt(cx, cz + 6) });
    const walk = (n: number): void => { for (let i = 0; i < n; i++) stepCharacter(s1, { seq: i, moveX: 0, moveZ: -1, buttons: 0 }, w, TICK_DT); };
    walk(240);
    expect(s1.z).toBeGreaterThan(cz + 1.5);
    door.open = true;
    w.addObject(`b${door.id}`, pieceColliders(door));
    walk(45);
    expect(s1.z).toBeLessThan(cz + 1.2);
    expect(s1.y).toBeGreaterThan(w.heightAt(cx, cz) + 0.1);
    add('stairs', 0, -3);
    walk(130);
    expect(s1.y).toBeGreaterThan(door.y + 2);
  });
});

describe('growing powers', () => {
  const plainly = { attributes: attributesOf(createSurvival().equipment), hand: handOf(null, 1), load: 0, mount: null, flyer: null, swimmer: null, veteran: false, bow: false, shield: 0, cold: false };
  it('keeps mortals on the ground and lets the Foundation realm fly while qi lasts', () => {
    const fly = (level: number): ReturnType<typeof createCharacter> => {
      const s = createCharacter();
      const can = abilitiesOf({ ...plainly, level });
      s.spirit = can.spirit;
      for (let i = 0; i < 60 * 300; i++) stepCharacter(s, { seq: i, moveX: 0, moveZ: 0, buttons: i < 600 ? Button.Fly | Button.Jump : 0 }, world, TICK_DT, can);
      return s;
    };
    expect(abilitiesOf({ ...plainly, level: 1 }).flight).toBeNull();
    expect(fly(1).stance).toBe('foot');
    expect(fly(19).stance).toBe('foot');
    expect(fly(60).stance).toBe('flying');
  });

  it('draws and looses a bow, and swings on while the button is held', () => {
    const s = createCharacter();
    for (let i = 0; i < 60; i++) stepCharacter(s, { seq: i, moveX: 0, moveZ: 0, buttons: Button.Strike }, world, TICK_DT, { ...UNBOUND, bow: true });
    expect(s.draw).toBe(1);
    stepCharacter(s, { seq: 61, moveX: 0, moveZ: 0, buttons: 0 }, world, TICK_DT, { ...UNBOUND, bow: true });
    expect([s.act, s.loosed, s.draw]).toEqual(['strike', 1, 0]);
    const w = createCharacter();
    let hits = 0;
    let last = 1;
    for (let i = 0; i < 240; i++) {
      stepCharacter(w, { seq: i, moveX: 0, moveZ: 0, buttons: Button.Strike }, world, TICK_DT);
      if (w.act === 'strike' && w.actTime < last) hits++;
      last = w.act === 'strike' ? w.actTime : 1;
    }
    expect(hits).toBeGreaterThan(6);
  });
});

describe('saving', () => {
  it('restores everything and shrugs off damage', () => {
    const s = createSurvival();
    give(s.bag, { wood: 60, rock: 30, fiber: 20, plank: 30 });
    s.bag[8] = { id: 'ironSword', n: 1, d: 12.5, plus: 2 };
    s.gone['1,2'] = 5000;
    s.gone['3,4'] = 50;
    const b = build(s, 'storageCabinet', { x: 1, y: 2, z: 3, rot: 0, level: 0, refusal: null }, 1, 100) as Building;
    b.slots![3] = { id: 'gold', n: 5 } as never;
    b.slots![4] = { id: 'goldIngot', n: 5 };
    s.mounts.push({ kind: 'horse', level: 3, xp: 4, loyalty: 60, health: 100, stamina: 50, hunger: 10 });
    s.riding.ground = 'horse';
    const back = parseSurvival(JSON.parse(JSON.stringify(s)), 1000, false);
    b.slots![3] = null;
    delete s.gone['3,4'];
    expect(back).toEqual(s);
    for (const bad of [null, 4, {}, { version: 1, bag: 'x', buildings: [{ kind: 'castle' }, null], mounts: [{ kind: 'unicorn' }], equipment: { helmet: { id: 'wood', n: 1 } } }]) expect(parseSurvival(bad, 0, false)).toEqual(createSurvival());
    expect(affords(back.bag, { wood: 1 })).toBe(true);
  });
});
