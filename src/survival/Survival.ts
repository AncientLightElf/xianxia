import { Color, Group, Mesh, Vector3, type Material, type Object3D, type Scene, type Texture } from 'three';
import type { LocalPlayer } from '../player/LocalPlayer';
import { bodyOf } from '../player/bodies';
import type { FollowCamera } from '../player/FollowCamera';
import { isSteed } from '../player/mounts';
import type { PlayerView } from '../player/PlayerView';
import type { CollisionWorld } from '../shared/collision';
import { WATER_LEVEL } from '../shared/config';
import { cultivationOf } from '../shared/cultivation';
import { landAt } from '../shared/islands';
import { clamp, wrapAngle } from '../shared/math';
import { Button, qiRate, STRIKE_AT, TECHNIQUES, type Abilities, type CharacterState } from '../shared/motor';
import { MOUNTS, newMount, trainMount, type Mount, type MountId } from '../shared/survival/beasts';
import { addStack, broken, countOf, transfer, type Slots, type Stack } from '../shared/survival/inventory';
import { itemOf, type EquipSlot } from '../shared/survival/items';
import { nodeHealth, nodeOf, rollDrops, type Drop } from '../shared/survival/nodes';
import { CELL, pieceOf, type Placement } from '../shared/survival/pieces';
import { type Process, type Recipe } from '../shared/survival/recipes';
import { burn, burning, cancelJob, enqueue } from '../shared/survival/stations';
import {
  benchNear, build, comfortNear, craft, createSurvival, dismantle, enhance, equip, GOALS, heldStack, loadOf, markGone, mend, parseSurvival, repair, unequip, upgrade, wear, type Building, type Goal, type Loose, type Outcome, type SurvivalState,
} from '../shared/survival/state';
import { abilitiesOf, attributesOf, bestArrow, carryLimit, damageAfter, handOf, mightOf, type Hand } from '../shared/survival/stats';
import type { Attributes } from '../shared/survival/items';
import type { TextKey } from '../ui/i18n';
import type { InputFrame } from '../input/InputManager';
import type { Vegetation } from '../world/Vegetation';
import { Buildings, isReserved } from './Buildings';
import { Drops, PICKUP_REACH } from './Drops';
import { Flames } from './Flames';
import { itemGeometry } from './itemModels';
import { Particles } from './Particles';
import { chipColor, Resources, type Target } from './Resources';
import { ArmorView } from './ArmorView';
import { createItemMaterial } from './Sculptor';
import { Sounds, type Surface } from './Sounds';

export type Tone = 'info' | 'good' | 'bad';
/** What the systems tell the interface. */
export interface SurvivalEvents {
  loot(stack: Stack): void;
  tell(text: TextKey, tone: Tone, detail?: string): void;
  /** Bag, equipment, buildings or mounts changed. */
  changed(): void;
  open(building: Building): void;
  number(at: Vector3, amount: number, tone: 'hit' | 'crit' | 'hurt'): void;
}

/** A living thing that can be fought, fed and won over. */
export interface Quarry {
  readonly name: string; readonly level: number; readonly max: number;
  x: number; y: number; z: number; readonly radius: number; readonly height: number;
  health: number;
  hit(damage: number, from: { x: number; z: number }, stagger: number): void;
  /** Offers what is in hand; null when it would not care. */
  feed: (() => TextKey) | null;
}
export interface Hunt {
  near(x: number, z: number, reach: number, visit: (q: Quarry, distance: number) => void): void;
}

export type Focus =
  | { kind: 'node'; target: Target; name: string }
  | { kind: 'loose'; loose: Loose; name: string }
  | { kind: 'building'; building: Building; name: string }
  | { kind: 'beast'; quarry: Quarry; name: string }
  | { kind: 'water'; name: string };
export type Mode = { type: 'place'; kind: string; turn: number; single: boolean; at: Placement | null } | { type: 'edit'; target: Building | null };
export interface Plate { name: string; level: number | null; health: number; max: number; age: number; locked: string | null }

const HIT_CONE = 1.15;
const GATHER_REACH = 1.7;
const ARROW_SPEED = 46;
const BENCH_REACH = 12;
const TREE_FALL = 1.5;
const FREEZE_FLOOR = 0.25;
/** Drawing and using things from the hotbar. */
const USE_COOLDOWN = 0.7;

interface Arrow { mesh: Mesh; vx: number; vy: number; vz: number; damage: number; age: number; stuck: boolean; id: string }
interface Falling { object: Group; axis: Vector3; age: number; drops: { id: string; n: number }[]; target: Target; dir: readonly [number, number] }

/** Runs everything a character does beyond moving: gathering, crafting, building, eating and fighting. */
export class Survival {
  readonly group = new Group();
  readonly material: Material;
  readonly resources: Resources;
  readonly drops: Drops;
  readonly particles = new Particles();
  readonly flames: Flames;
  readonly sounds = new Sounds();
  readonly buildings: Buildings;
  private readonly armor: ArmorView;
  state: SurvivalState = createSurvival();
  hunt: Hunt | null = null;
  /** Taking over strikes and the hands while a line is out. */
  angler: { cast(): void; readonly active: boolean; cancel(): void } | null = null;
  focus: Focus | null = null;
  mode: Mode | null = null;
  plate: Plate | null = null;
  attributes: Attributes = attributesOf(this.state.equipment);
  abilities!: Abilities;
  hand: Hand = handOf(null, 1);
  level = 1;
  load = 0;
  limit = 1;
  bench = 0;
  cold = false;
  nearFire = false;
  comfort = 0;
  private readonly wounds = new Map<string, { health: number; at: number }>();
  private readonly arrows: Arrow[] = [];
  private readonly falling: Falling[] = [];
  private player!: LocalPlayer;
  private resolved = true;
  private lastAct = Infinity;
  private falls = 0;
  private sinceSlow = 0;
  private sinceFocus = 0;
  private useWait = 0;
  private held = 0;
  private stride = 0;
  private heldKey = '';
  private wasSwimming = false;
  private wasOver = false;
  private readonly eye = new Vector3();
  private readonly v = new Vector3();

  constructor(
    scene: Scene, private readonly world: CollisionWorld, private readonly vegetation: Vegetation, environment: Texture, architecture: Material, lights: boolean,
    private readonly events: SurvivalEvents,
  ) {
    this.material = createItemMaterial(environment);
    this.armor = new ArmorView(this.material);
    this.resources = new Resources(world, vegetation, this.material);
    this.drops = new Drops(world, this.material);
    this.flames = new Flames(lights);
    this.buildings = new Buildings(world, this.resources, architecture, this.material);
    this.group.add(this.resources.group, this.drops.group, this.particles.mesh, this.flames.group, this.buildings.group);
    scene.add(this.group);
  }

  /** Takes over the save of the selected character. Characters from before the survival age keep what they could already do. */
  adopt(saved: unknown, veteran: boolean, body: string, player: LocalPlayer): void {
    this.state = parseSurvival(saved, Date.now(), veteran);
    this.player = player;
    player.onTick = (s) => this.tick(s);
    this.falls = player.state.falls;
    this.wounds.clear();
    this.setMode(null);
    this.focus = this.plate = null;
    this.heldKey = '';
    if (this.state.veteran && this.state.mounts.length === 0) {
      const { ground, air } = bodyOf(body).travel;
      for (const id of new Set([ground, ...(isSteed(air) ? [air] : [])]) as Set<MountId>) this.state.mounts.push({ ...newMount(id), loyalty: 100, level: 5 });
      this.state.riding.ground = ground;
      if (isSteed(air)) this.state.riding.flying = air as MountId;
    }
    this.resources.adopt(this.state.gone);
    this.drops.adopt(this.state);
    this.buildings.adopt(this.state);
    this.refresh();
    const { state } = player;
    if (state.health > this.abilities.health) state.health = this.abilities.health;
  }

  mountOf(kind: 'ground' | 'flying' | 'aquatic'): Mount | null {
    return this.state.mounts.find((m) => m.kind === this.state.riding[kind]) ?? null;
  }

  /** Everything derived from equipment, level and load. */
  private refresh(): void {
    const { state: s } = this.player;
    this.level = cultivationOf(s.qi).level;
    this.attributes = attributesOf(this.state.equipment);
    const stack = heldStack(this.state);
    this.hand = handOf(stack, this.level);
    const [mount, flyer, swimmer] = [this.mountOf('ground'), this.mountOf('flying'), this.mountOf('aquatic')];
    this.limit = carryLimit(this.level, this.attributes, s.stance === 'mounted' ? mount : null);
    this.load = loadOf(this.state);
    const shield = this.state.equipment.offHand;
    this.abilities = abilitiesOf({
      level: this.level, attributes: this.attributes, hand: this.hand, load: this.load / this.limit, mount, flyer, swimmer, veteran: this.state.veteran, cold: this.cold,
      bow: this.hand.gear.kind === 'bow' && bestArrow(this.state.bag) !== null, shield: shield && !broken(shield) ? itemOf(shield.id).block ?? 0 : 0,
    });
    this.player.abilities = this.abilities;
  }

  /** The interface calls this after it moved things around, so the next frame already shows the result. */
  touch(): void {
    this.refresh();
    this.events.changed();
  }

  // ---- input ----------------------------------------------------------------------------------------------------------

  /** Lets items, building and fishing claim the attack button before it reaches the body. */
  filter(input: InputFrame): void {
    const pressed = input.buttons & ~this.held;
    this.held = input.buttons;
    const strike = (pressed & Button.Strike) !== 0;
    if (this.mode) {
      input.buttons &= ~(Button.Strike | Button.Block | Button.Gather | Button.Mount);
      if (strike) this.confirm();
      return;
    }
    const stack = heldStack(this.state);
    const item = stack && itemOf(stack.id);
    if (item?.gear?.kind === 'rod' && !broken(stack) && this.angler) {
      input.buttons &= ~Button.Strike;
      if (strike) this.angler.cast();
      return;
    }
    if (item && (item.food || item.places || item.use)) {
      input.buttons &= ~Button.Strike;
      if (strike) this.use(this.state.selected);
    }
  }

  select(index: number): void {
    if (index === this.state.selected) return;
    this.state.selected = index;
    this.angler?.cancel();
    if (this.mode?.type === 'place' && this.mode.single) this.setMode(null);
    const stack = heldStack(this.state);
    if (stack && (itemOf(stack.id).level ?? 1) > this.level) this.events.tell('needLevel', 'bad', `Lv.${itemOf(stack.id).level}`);
    this.sounds.play('click');
    this.touch();
  }

  interact(): 'gather' | null {
    const f = this.focus;
    if (!f || this.mode) return null;
    if (f.kind === 'node' || f.kind === 'loose') return 'gather';
    if (f.kind === 'beast') this.offer(f.quarry);
    else if (f.kind === 'building') this.useBuilding(f.building);
    return null;
  }

  private offer(q: Quarry): void {
    const said = q.feed?.();
    if (!said) return;
    this.sounds.play('eat');
    this.events.tell(said, 'good', q.name);
    this.touch();
  }

  private useBuilding(b: Building): void {
    const p = pieceOf(b.kind);
    if (p.door) {
      b.open = !b.open;
      this.sounds.play('door');
      this.buildings.refresh(b);
    } else if (p.seat === 'bed') {
      this.state.bed = b.id;
      this.events.tell('bedSet', 'good');
    } else if (p.seat) this.sit(b);
    else if (p.station || p.slots) this.events.open(b);
    this.events.changed();
  }

  private sit(b: Building): void {
    const { state: s } = this.player;
    if (s.stance !== 'foot') return;
    if (b.kind === 'cushion') Object.assign(s, { x: b.x, y: b.y + 0.18, z: b.z, vx: 0, vz: 0 });
    s.stance = 'meditating';
  }

  /** Eats, unrolls or places what is in a bag slot. */
  use(index: number): void {
    const stack = this.state.bag[index];
    const item = stack && itemOf(stack.id);
    if (!stack || !item || this.useWait > 0) return;
    if (item.places) {
      this.setMode({ type: 'place', kind: item.places, turn: 0, single: true, at: null });
      return;
    }
    const { state: s } = this.player;
    if (item.use === 'chart') this.events.tell('chartRead', 'good');
    else if (item.food) {
      const { health, stamina, qi = 0, warm = 0 } = item.food;
      s.health = Math.min(this.abilities.health, s.health + health);
      s.stamina = Math.min(this.abilities.stamina, s.stamina + stamina);
      s.spirit = Math.min(this.abilities.spirit, s.spirit + qi);
      this.state.warm = Math.max(this.state.warm, warm);
      this.sounds.play('eat');
      this.burst(s.x, s.y + 1.3, s.z, 5, new Color('#a8f0c0'), 'spark', { speed: 0.6, up: 0.9, size: 0.06, gravity: -0.5 });
    } else return;
    this.useWait = USE_COOLDOWN;
    if (--stack.n <= 0) this.state.bag[index] = null;
    this.touch();
  }

  // ---- one simulation tick ------------------------------------------------------------------------------------------------

  private tick(s: CharacterState): void {
    if (s.falls !== this.falls) {
      this.falls = s.falls;
      this.fallen(s);
      return;
    }
    if (s.act !== 'none' && s.actTime < this.lastAct) {
      this.resolved = false;
      if (s.act === 'strike') {
        this.sounds.play('swing', this.hand.stack ? 0.8 : 0.45);
        this.face(s);
      }
    }
    this.lastAct = s.act === 'none' ? Infinity : s.actTime;
    if (s.loosed > 0) {
      this.shoot(s, s.loosed);
      s.loosed = 0;
      this.resolved = true;
    }
    if (this.resolved) return;
    if (s.act === 'strike' && s.actTime >= STRIKE_AT * this.abilities.swing) {
      this.resolved = true;
      this.land(s);
    } else if (s.act === 'gather' && s.actTime >= TECHNIQUES.gather.duration * 0.42) {
      this.resolved = true;
      this.gather(s);
    } else if (s.act === 'wave' && s.actTime >= TECHNIQUES.wave.duration * 0.4) {
      this.resolved = true;
      this.sweep(s);
    }
  }

  /** Turns to what is about to be struck, so a thumb on glass aims as well as a mouse. */
  private face(s: CharacterState): void {
    const aim = this.aimed(s, this.hand.gear.reach + 0.8, 1.9);
    if (aim) s.yaw = Math.atan2(aim.x - s.x, aim.z - s.z);
  }

  private aimed(s: CharacterState, reach: number, cone: number): { x: number; z: number; quarry?: Quarry; node?: Target } | null {
    let best: { x: number; z: number; quarry?: Quarry; node?: Target } | null = null;
    let score = Infinity;
    const judge = (at: { x: number; z: number }, d: number, bias: number, found: { quarry?: Quarry; node?: Target }): void => {
      const off = Math.abs(wrapAngle(Math.atan2(at.x - s.x, at.z - s.z) - s.yaw));
      if (off > cone && d > 0.35) return;
      const rank = Math.max(0, d) + off * 0.9 + bias;
      if (rank < score) [best, score] = [{ x: at.x, z: at.z, ...found }, rank];
    };
    this.hunt?.near(s.x, s.z, reach, (q, d) => { if (Math.abs(q.y - s.y) < 2.6 + q.height * 0.5) judge(q, d, -1.5, { quarry: q }); });
    this.resources.near(s.x, s.z, reach, (t, d) => {
      if (nodeOf(t.kind).work === 'gather' || Math.abs(t.y - s.y) > 2.4 + t.radius) return;
      judge(t, d, this.powerOn(t) < nodeOf(t.kind).need ? 0.8 : nodeOf(t.kind).work === 'dig' && this.hand.gear.kind !== 'shovel' ? 0.6 : 0, { node: t });
    });
    return best;
  }

  private powerOn(t: Target): number {
    const { work } = nodeOf(t.kind);
    return work === 'gather' ? 1 : this.hand.gear[work] * this.hand.power;
  }

  private land(s: CharacterState): void {
    const aim = this.aimed(s, this.hand.gear.reach, HIT_CONE);
    if (!aim) return;
    if (aim.quarry) this.wound(aim.quarry, this.hand.gear.combat * this.hand.power * mightOf(this.level) * (1 + 0.12 * s.combo), s, this.hand.gear.stagger);
    else if (aim.node) this.work(aim.node, s);
    if (this.hand.stack && wear(this.hand.stack, 1)) {
      this.sounds.play('break', 0.6);
      this.events.tell('toolBroke', 'bad', itemOf(this.hand.stack.id).name);
    }
    this.events.changed();
  }

  private wound(q: Quarry, raw: number, s: { x: number; z: number }, stagger: number): void {
    const critical = Math.random() < 0.1;
    const damage = Math.max(1, Math.round(raw * (0.9 + 0.2 * Math.random()) * (critical ? 1.6 : 1)));
    q.hit(damage, s, stagger);
    this.sounds.play('flesh');
    this.burst(q.x, q.y + q.height * 0.6, q.z, 7, new Color('#e8d9b8'), 'puff', { speed: 1.4, up: 0.8, size: 0.16, life: 0.4, alpha: 0.5 });
    this.events.number(this.v.set(q.x, q.y + q.height, q.z), damage, critical ? 'crit' : 'hit');
    this.plate = { name: q.name, level: q.level, health: Math.max(0, q.health), max: q.max, age: 0, locked: null };
  }

  private work(t: Target, s: CharacterState): void {
    const kind = nodeOf(t.kind);
    const max = nodeHealth(t.kind, t.scale);
    const power = this.powerOn(t);
    const [dx, dz] = [s.x - t.x, s.z - t.z];
    const l = Math.hypot(dx, dz) || 1;
    const contact = this.v.set(t.x + (dx / l) * t.radius, Math.max(s.y + (kind.work === 'dig' ? 0.15 : 0.95), t.y + 0.1), t.z + (dz / l) * t.radius);
    if (power < kind.need || power <= 0) {
      this.sounds.play(kind.sound === 'wood' ? 'wood' : 'block', 0.6);
      this.burst(contact.x, contact.y, contact.z, 4, new Color('#ffd58a'), 'spark', { speed: 2, up: 1.6, size: 0.05, life: 0.3 });
      this.plate = { name: kind.name, level: null, health: this.wounds.get(t.key)?.health ?? max, max, age: 0, locked: kind.work === 'mining' ? needed('mining', kind.need) : needed('wood', kind.need) };
      return;
    }
    const wound = this.wounds.get(t.key) ?? { health: max, at: 0 };
    wound.health -= power * (1 + this.attributes.gather) * (0.94 + 0.12 * Math.random());
    wound.at = Date.now();
    this.wounds.set(t.key, wound);
    this.plate = { name: kind.name, level: null, health: Math.max(0, wound.health), max, age: 0, locked: null };
    this.sounds.play(kind.sound);
    this.resources.shake(t, 1);
    const color = t.species ? (kind.work === 'wood' ? chipColor(t.kind) : chipColor(t.kind).lerp(this.vegetation.tintAt(t.species, t.x, t.z), 0.3)) : chipColor(t.kind);
    this.burst(contact.x, contact.y, contact.z, 9, color, 'chip', { dir: [(dx / l) * 0.8, (dz / l) * 0.8] });
    if (kind.work === 'mining') this.burst(contact.x, contact.y, contact.z, 5, new Color('#ffcf86'), 'spark', { speed: 3.4, up: 2.2, size: 0.045, life: 0.35 });
    if (kind.work === 'dig') this.burst(contact.x, contact.y, contact.z, 4, color, 'puff', { size: 0.4, up: 0.7, life: 0.8 });
    if (t.species && kind.work === 'wood' && t.kind !== 'bamboo') this.burst(t.x, t.y + 3.4 * t.scale, t.z, 4, new Color('#7f9a4c'), 'chip', { spread: 1.6 * t.scale, up: 0.2, speed: 0.4, gravity: 1.1, life: 2.4, size: 0.09 });
    if (wound.health <= 0) this.harvest(t, [dx / l, dz / l]);
  }

  /** Finishes a node: recorded first, rewarded second, so nothing can ever pay out twice. */
  private harvest(t: Target, dir: readonly [number, number]): void {
    if (t.key in this.state.gone) return;
    const kind = nodeOf(t.kind);
    markGone(this.state, t.key, kind.regrow, Date.now());
    this.wounds.delete(t.key);
    const luck = 1 + this.attributes.gather * 0.5 + (this.player.state.stance !== 'mounted' && this.state.riding.ground === 'stag' && kind.sound === 'leaf' ? 0.25 : 0);
    const drops = rollDrops(kind.drops, Math.random, luck);
    this.player.state.qi += kind.xp;
    this.state.tally[t.kind] = (this.state.tally[t.kind] ?? 0) + 1;
    if (t.species && kind.work === 'wood') this.fell(t, dir, drops);
    else {
      this.resources.remove(t);
      if (kind.work !== 'gather') this.sounds.play('break', 0.8);
      this.burst(t.x, t.y + t.radius * 0.5, t.z, kind.work === 'gather' ? 6 : 18, chipColor(t.kind), 'chip', { speed: 3.2, up: 3, size: 0.12, spread: t.radius * 0.8 });
      if (kind.work === 'mining') this.burst(t.x, t.y + 0.4, t.z, 8, new Color('#a8a29a'), 'puff', { size: 0.9, spread: t.radius, life: 1.3 });
      this.scatter(drops, t.x, t.y + t.radius * 0.6 + 0.3, t.z);
    }
  }

  private scatter(drops: readonly { id: string; n: number }[], x: number, y: number, z: number, force = 2.2): void {
    for (const d of drops) this.drops.spill({ ...d }, x, y, z, force);
  }

  /** The tree tips away from the axe, crashes and only then gives up its timber. */
  private fell(t: Target, dir: readonly [number, number], drops: { id: string; n: number }[]): void {
    const tint = this.vegetation.tintAt(t.species!, t.x, t.z);
    this.resources.remove(t);
    this.sounds.play('fall');
    const object = this.vegetation.detach(t.species!, t.scale, t.yaw, tint);
    if (!object) {
      this.scatter(drops, t.x, t.y + 1, t.z);
      return;
    }
    object.position.set(t.x, t.y + (t.kind === 'bamboo' ? 0 : 0.3 * t.scale), t.z);
    this.group.add(object);
    this.falling.push({ object, axis: new Vector3(-dir[1], 0, dir[0]), age: 0, drops, target: t, dir: [-dir[0], -dir[1]] });
  }

  private stepFalling(dt: number): void {
    for (const f of [...this.falling]) {
      const before = f.age;
      f.age += dt;
      const k = Math.min(1, f.age / TREE_FALL);
      f.object.quaternion.setFromAxisAngle(f.axis, 1.5 * k * k * k);
      const { target: t, dir } = f;
      if (before < TREE_FALL && f.age >= TREE_FALL) {
        this.sounds.play('break', clamp(1.4 - Math.hypot(t.x - this.eye.x, t.z - this.eye.z) / 40, 0, 1));
        for (let i = 1; i <= 4; i++) {
          const [x, z] = [t.x + dir[0] * i * 1.4 * t.scale, t.z + dir[1] * i * 1.4 * t.scale];
          const y = this.world.heightAt(x, z) + 0.2;
          this.burst(x, y, z, 5, new Color('#a59a86'), 'puff', { size: 0.9, spread: 0.8, life: 1.2, up: 0.8 });
          this.burst(x, y + 0.4, z, 6, new Color('#7f9a4c'), 'chip', { spread: 0.9, up: 2, speed: 2 });
        }
        const [x, z] = [t.x + dir[0] * 2.2 * t.scale, t.z + dir[1] * 2.2 * t.scale];
        this.scatter(f.drops, x, Math.max(this.world.heightAt(x, z), WATER_LEVEL) + 0.9, z, 2.4);
      }
      if (f.age < TREE_FALL + 0.9) continue;
      // The trunk sinks away once its timber lies around it.
      const gone = (f.age - TREE_FALL - 0.9) / 0.8;
      f.object.position.y -= dt * 1.1;
      if (gone < 1) continue;
      this.group.remove(f.object);
      this.falling.splice(this.falling.indexOf(f), 1);
    }
  }

  private gather(s: CharacterState): void {
    const taken = this.drops.collect(this.state.bag, s.x, s.y, s.z, PICKUP_REACH);
    for (const stack of taken) this.gained(stack);
    if (taken.length > 0) {
      this.sounds.play('pickup');
      this.touch();
      return;
    }
    if (this.drops.nearest(s.x, s.y, s.z, PICKUP_REACH)) {
      this.events.tell('bagFull', 'bad');
      this.sounds.play('deny');
      return;
    }
    const t = this.plant(s);
    if (!t) return;
    const kind = nodeOf(t.kind);
    this.sounds.play(kind.sound);
    if (t.key in this.state.gone) return;
    markGone(this.state, t.key, kind.regrow, Date.now());
    this.resources.remove(t);
    this.player.state.qi += kind.xp;
    this.state.tally[t.kind] = (this.state.tally[t.kind] ?? 0) + 1;
    this.burst(t.x, t.y + 0.3, t.z, 7, chipColor(t.kind), 'chip', { up: 2, speed: 1.4 });
    // Picked by hand goes straight into the bag; what does not fit falls to the ground.
    for (const d of rollDrops(kind.drops, Math.random, 1 + this.attributes.gather * 0.5)) this.give({ ...d }, t.x, t.y + 0.4, t.z);
    this.touch();
  }

  private plant(s: CharacterState): Target | null {
    let best: Target | null = null;
    let distance = Infinity;
    this.resources.near(s.x, s.z, GATHER_REACH, (t, d) => {
      if (nodeOf(t.kind).work !== 'gather' || Math.abs(Math.max(t.y, WATER_LEVEL - 1.2) - s.y) > 1.9) return;
      const rank = d + 0.5 * Math.abs(wrapAngle(Math.atan2(t.x - s.x, t.z - s.z) - s.yaw));
      if (rank < distance) [best, distance] = [t, rank];
    });
    return best;
  }

  /** Into the bag, or onto the ground beside it. */
  give(stack: Stack, x: number, y: number, z: number): void {
    const rest = addStack(this.state.bag, stack);
    const n = stack.n - (rest?.n ?? 0);
    if (n > 0) this.gained({ ...stack, n });
    if (rest) {
      this.drops.spill(rest, x, y, z, 1.4);
      this.events.tell('bagFull', 'bad');
    }
  }

  private gained(stack: Stack): void {
    this.events.loot(stack);
  }

  /** Loot of something that was defeated. */
  reward(drops: readonly Drop[], xp: number, x: number, y: number, z: number): void {
    this.scatter(rollDrops(drops, Math.random), x, y, z, 2);
    this.player.state.qi += xp;
    this.state.tally.kills = (this.state.tally.kills ?? 0) + 1;
    this.events.changed();
  }

  private sweep(s: CharacterState): void {
    const power = (14 + 1.4 * this.level + this.attributes.spirit * 0.5) * mightOf(this.level) * (this.hand.gear.kind === 'staff' ? 1.5 : 1) + this.hand.gear.combat * this.hand.power * 0.5;
    this.hunt?.near(s.x, s.z, 16, (q) => {
      const [dx, dz] = [q.x - s.x, q.z - s.z];
      const along = dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw);
      if (along > 0 && Math.abs(dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw)) < 1.6 + q.radius + along * 0.12) this.wound(q, power, s, 0.6);
    });
  }

  // ---- arrows ---------------------------------------------------------------------------------------------------------

  private shoot(s: CharacterState, draw: number): void {
    const id = bestArrow(this.state.bag);
    if (!id || draw < 0.25) return;
    this.take(id, 1);
    this.sounds.play('bow', 0.6 + 0.4 * draw);
    const speed = ARROW_SPEED * (0.45 + 0.55 * draw);
    const target = this.hunt ? this.aimed(s, 34, 0.35) : null;
    const pitch = this.aimPitch;
    let [dx, dy, dz] = [Math.sin(this.aimYaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(this.aimYaw) * Math.cos(pitch)];
    if (target?.quarry) {
      const q = target.quarry;
      const d = Math.hypot(q.x - s.x, q.z - s.z);
      [dx, dy, dz] = [(q.x - s.x) / d, (q.y + q.height * 0.55 - s.y - 1.4 + (6 * (d / speed) ** 2) / 1) / d, (q.z - s.z) / d];
    }
    s.yaw = Math.atan2(dx, dz);
    const mesh = new Mesh(itemGeometry(id), this.material);
    mesh.position.set(s.x + dx * 0.7, s.y + 1.42, s.z + dz * 0.7);
    mesh.scale.setScalar(1.15);
    this.group.add(mesh);
    this.arrows.push({ mesh, vx: dx * speed, vy: dy * speed, vz: dz * speed, damage: (this.hand.gear.combat * this.hand.power + (itemOf(id).ammo ?? 0)) * draw * mightOf(this.level), age: 0, stuck: false, id });
    if (this.hand.stack) wear(this.hand.stack, 1);
    this.touch();
  }

  /** Direction the bow points, kept by the camera. */
  private aimYaw = 0;
  private aimPitch = 0;

  private stepArrows(dt: number): void {
    for (const a of [...this.arrows]) {
      a.age += dt;
      const p = a.mesh.position;
      if (!a.stuck) {
        a.vy -= 12 * dt;
        const [nx, ny, nz] = [a.vx * dt, a.vy * dt, a.vz * dt];
        let victim: Quarry | null = null;
        this.hunt?.near(p.x, p.z, 1.6, (q, d) => { if (d < 0.45 && p.y > q.y - 0.4 && p.y < q.y + q.height + 0.5) victim = q; });
        if (victim) {
          this.wound(victim, a.damage, { x: p.x - nx * 9, z: p.z - nz * 9 }, 0.3);
          this.lose(a);
          continue;
        }
        const l = Math.hypot(nx, ny, nz) || 1;
        const free = this.world.raycast(p.x, p.y, p.z, nx / l, ny / l, nz / l, l, 0);
        p.addScaledVector(this.v.set(nx, ny, nz), Math.min(1, free / l));
        a.mesh.lookAt(p.x + a.vx, p.y + a.vy, p.z + a.vz);
        if (free < l || p.y < this.world.heightAt(p.x, p.z)) {
          a.stuck = true;
          a.age = 0;
          this.sounds.play('wood', 0.35);
        }
      } else if (a.age > 1.2) {
        // Most arrows survive the shot and can be picked up again.
        if (Math.random() < 0.7) this.drops.spill({ id: a.id, n: 1 }, p.x, p.y + 0.2, p.z, 0.2);
        this.lose(a);
        continue;
      }
      if (a.age > 5) this.lose(a);
    }
  }

  private lose(a: Arrow): void {
    this.group.remove(a.mesh);
    this.arrows.splice(this.arrows.indexOf(a), 1);
  }

  // ---- harm -----------------------------------------------------------------------------------------------------------

  /** A blow from something hostile. */
  hurt(raw: number, attackerLevel: number, from: { x: number; z: number }): void {
    const { state: s } = this.player;
    if (s.health <= 0 || s.act === 'dash') return;
    const facing = Math.cos(Math.atan2(from.x - s.x, from.z - s.z) - s.yaw);
    const shield = this.state.equipment.offHand;
    const blocked = s.blocking && facing > 0.2 && shield ? itemOf(shield.id).block ?? 0 : 0;
    const damage = damageAfter(raw, this.attributes.defense, attackerLevel) * (1 - blocked);
    s.health -= damage;
    if (blocked) wear(shield, 1);
    for (const slot of Object.keys(this.state.equipment) as EquipSlot[]) if (Math.random() < 0.35 && slot !== 'offHand') wear(this.state.equipment[slot], 1);
    this.sounds.play(blocked ? 'block' : 'hurt');
    this.events.number(this.v.set(s.x, s.y + 1.9, s.z), Math.round(damage), 'hurt');
    this.touch();
  }

  private fallen(s: CharacterState): void {
    const bed = this.state.buildings.find((b) => b.id === this.state.bed);
    if (bed && this.world.tiles.size > 0) {
      const [c, k] = [Math.cos(bed.rot), Math.sin(bed.rot)];
      Object.assign(s, { x: bed.x + 1.2 * k, y: bed.y + 0.05, z: bed.z + 1.2 * c });
    }
    s.health = this.abilities.health * 0.5;
    s.stamina = this.abilities.stamina;
    for (const slot of Object.keys(this.state.equipment) as EquipSlot[]) {
      const worn = this.state.equipment[slot];
      if (worn?.d !== undefined) wear(worn, (itemOf(worn.id).durability ?? 0) * 0.1);
    }
    this.angler?.cancel();
    this.setMode(null);
    this.events.tell('defeated', 'bad');
    this.touch();
  }

  // ---- construction -----------------------------------------------------------------------------------------------------

  setMode(mode: Mode | null): void {
    this.mode = mode;
    if (!mode) this.buildings.preview(null, null);
    this.events.changed();
  }

  rotate(): void {
    if (this.mode?.type !== 'place') return;
    this.mode.turn += pieceOf(this.mode.kind).snap === 'free' ? Math.PI / 12 : Math.PI / 2;
    this.sounds.play('click');
  }

  confirm(): void {
    const m = this.mode;
    if (m?.type !== 'place' || !m.at) return;
    if (m.at.refusal) {
      this.events.tell(`refuse_${m.at.refusal}` as TextKey, 'bad');
      this.sounds.play('deny');
      return;
    }
    const done = build(this.state, m.kind, m.at, this.bench, Date.now());
    if (typeof done === 'string') {
      this.report(done);
      return;
    }
    this.buildings.refresh(done);
    this.sounds.play('place');
    this.burst(done.x, done.y + 0.2, done.z, 10, new Color('#b8a88c'), 'puff', { size: 0.7, spread: 1.3, life: 0.9 });
    this.player.state.qi += 2;
    if (m.single) this.setMode(null);
    this.touch();
  }

  /** Works on the highlighted piece, or on an opened station. */
  alter(b: Building, how: 'dismantle' | 'mend' | 'upgrade'): boolean {
    const outcome = how === 'dismantle' ? dismantle(this.state, b) : how === 'mend' ? mend(this.state, b) : upgrade(this.state, b, this.bench);
    if (outcome !== 'ok') {
      this.report(outcome);
      return false;
    }
    this.buildings.refresh(b, how === 'dismantle');
    if (this.mode?.type === 'edit') this.mode.target = null;
    this.sounds.play(how === 'dismantle' ? 'remove' : how === 'upgrade' ? 'levelup' : 'craft');
    this.burst(b.x, b.y + 0.6, b.z, 16, new Color(how === 'upgrade' ? '#ffd98a' : '#b8a88c'), how === 'upgrade' ? 'spark' : 'puff', { size: how === 'upgrade' ? 0.12 : 0.7, spread: 1.2, up: 2 });
    this.touch();
    return true;
  }

  private report(outcome: Outcome): void {
    this.events.tell(`out_${outcome}` as TextKey, 'bad');
    this.sounds.play('deny');
  }

  // ---- things the panels ask for ---------------------------------------------------------------------------------------------

  craft(r: Recipe, times: number): void {
    const { made, outcome } = craft(this.state, r, this.bench, times);
    if (made === 0) {
      this.report(outcome);
      return;
    }
    this.gained({ id: r.out, n: made * r.n });
    this.player.state.qi += Math.min(12, (1 + (itemOf(r.out).tier ?? 0)) * 1.5 * made);
    this.sounds.play('craft');
    this.touch();
  }

  smelt(b: Building, p: Process, n: number): void {
    if (p.level > this.level) {
      this.events.tell('needLevel', 'bad', `Lv.${p.level}`);
      this.sounds.play('deny');
      return;
    }
    burn(b.fire!, pieceOf(b.kind).station!, Date.now());
    if (enqueue(b.fire!, this.state.bag, p, n) === 0) this.report(b.fire!.queue.length >= 6 ? 'full' : 'materials');
    else this.sounds.play('place', 0.6);
    this.touch();
  }

  cancelSmelt(b: Building, index: number): void {
    if (!cancelJob(b.fire!, index, this.state.bag)) this.report('space');
    this.touch();
  }

  /** Feeds one bag slot to the fire. */
  fuel(b: Building, index: number): void {
    const stack = this.state.bag[index];
    const f = b.fire;
    if (!stack || !f || !itemOf(stack.id).fuel) return;
    burn(f, pieceOf(b.kind).station!, Date.now());
    if (f.fuel && f.fuel.id !== stack.id) {
      const old = f.fuel;
      f.fuel = { ...stack };
      this.state.bag[index] = old;
    } else {
      const limit = itemOf(stack.id).stack;
      const moved = Math.min(stack.n, limit - (f.fuel?.n ?? 0));
      f.fuel = { ...stack, n: (f.fuel?.n ?? 0) + moved };
      if ((stack.n -= moved) <= 0) this.state.bag[index] = null;
    }
    this.sounds.play('place', 0.5);
    this.touch();
  }

  unfuel(b: Building): void {
    const f = b.fire!;
    if (!f.fuel) return;
    f.fuel = addStack(this.state.bag, f.fuel);
    this.touch();
  }

  /** Empties the finished slots of a station; refining teaches a little until the tier is mastered. */
  collect(b: Building): void {
    const f = b.fire!;
    f.out.forEach((s, i) => {
      if (!s) return;
      const before = s.n;
      transfer(f.out, i, this.state.bag);
      const n = before - (f.out[i]?.n ?? 0);
      if (n === 0) return;
      this.gained({ id: s.id, n });
      if (itemOf(s.id).id.endsWith('Ingot')) this.state.tally.smelted = (this.state.tally.smelted ?? 0) + n;
      this.player.state.qi += 0.8 * n * (1 + (['ironIngot', 'silverIngot', 'goldIngot', 'mithrilIngot', 'orichalcumIngot', 'boneIngot', 'adamantiteIngot'].indexOf(s.id) + 1));
    });
    this.sounds.play('pickup');
    this.touch();
  }

  equip(index: number, to?: EquipSlot): void {
    const outcome = equip(this.state, index, this.level, to);
    if (outcome === 'ok') this.sounds.play('metal', 0.5);
    else if (outcome === 'level') this.events.tell('needLevel', 'bad', `Lv.${itemOf(this.state.bag[index]!.id).level}`);
    else this.report(outcome);
    this.touch();
  }

  unequip(slot: EquipSlot, index?: number): void {
    const outcome = unequip(this.state, slot, index);
    if (outcome !== 'ok') this.report(outcome);
    else this.sounds.play('leaf', 0.6);
    this.touch();
  }

  mendItem(stack: Stack): void {
    const outcome = repair(this.state, stack, this.bench);
    if (outcome === 'ok') this.sounds.play('craft');
    else this.report(outcome);
    this.touch();
  }

  enhanceItem(stack: Stack): void {
    const outcome = enhance(this.state, stack);
    if (outcome === 'ok') this.sounds.play('levelup');
    else this.report(outcome);
    this.touch();
  }

  discard(slots: Slots, index: number, n: number): void {
    const stack = slots[index];
    if (!stack) return;
    const moved = Math.min(n, stack.n);
    if ((stack.n -= moved) <= 0) slots[index] = null;
    const { x, y, z, yaw } = this.player.state;
    const dir = [Math.sin(yaw), Math.cos(yaw)] as const;
    this.drops.spill({ ...stack, n: moved }, x + dir[0] * 0.8, y + 1.1, z + dir[1] * 0.8, 3.4, dir);
    this.sounds.play('leaf', 0.6);
    this.touch();
  }

  feedMount(kind: MountId, id: string): void {
    const m = this.state.mounts.find((o) => o.kind === kind);
    if (!m || !this.take(id, 1)) return;
    const value = itemOf(id).feed ?? 0;
    m.hunger = Math.max(0, m.hunger - value * 3);
    m.loyalty = Math.min(100, m.loyalty + value * 0.4);
    m.health = Math.min(MOUNTS[kind].health, m.health + value * 5);
    m.stamina = Math.min(MOUNTS[kind].stamina, m.stamina + value * 5);
    trainMount(m, value * 0.8);
    this.sounds.play('eat');
    this.touch();
  }

  take(id: string, n: number): boolean {
    if (countOf(this.state.bag, id) < n) return false;
    for (let i = this.state.bag.length - 1; i >= 0 && n > 0; i--) {
      const s = this.state.bag[i];
      if (s?.id !== id) continue;
      const used = Math.min(n, s.n);
      n -= used;
      if ((s.n -= used) <= 0) this.state.bag[i] = null;
    }
    return true;
  }

  get goal(): Goal | null {
    return GOALS.find((g) => !this.state.goals.includes(g.id)) ?? null;
  }

  // ---- one rendered frame -----------------------------------------------------------------------------------------------

  update(dt: number, time: number, temperature: number, camera: FollowCamera, view: PlayerView): void {
    const s = this.player.state;
    const now = Date.now();
    this.eye.copy(camera.camera.position);
    [this.aimYaw, this.aimPitch] = [camera.yaw + Math.PI, 0.13 - camera.pitch * 0.55];
    this.useWait = Math.max(0, this.useWait - dt);
    this.refresh();
    this.dress(view);
    this.armor.dress(view, this.state.equipment);
    this.armor.update(time);
    this.resources.update(this.eye, dt);
    this.stepFalling(dt);
    this.stepArrows(dt);
    this.drops.update(dt, s, this.eye, this.state.autoLoot && s.health > 0, now);
    this.particles.update(dt);
    this.buildings.update(this.eye, dt, this.particles);
    this.flames.update(this.buildings.fires, this.eye, time);
    if (this.plate && (this.plate.age += dt) > 4) this.plate = null;

    if (this.state.autoLoot) this.autoLoot(s);
    if (s.stance === 'meditating') s.qi += qiRate(s.y) * this.meditationBonus(s) * dt;
    if (this.nearFire) s.stamina = Math.min(this.abilities.stamina, s.stamina + 9 * dt);
    if (this.comfort > 0) s.health = Math.min(this.abilities.health, s.health + 0.25 * this.comfort * dt);
    this.chill(s, temperature, dt);
    this.travel(s, dt);
    this.walk(s, dt);

    if ((this.sinceFocus += dt) > 0.1) {
      this.sinceFocus = 0;
      this.look(s);
      this.aimMode(s, camera);
    }
    if ((this.sinceSlow += dt) > 0.5) {
      this.sinceSlow = 0;
      this.slow(s, now, time);
    }
  }

  /** Puts the selected tool and the shield into the hands of whoever is on screen. */
  private dress(view: PlayerView): void {
    const stack = heldStack(this.state);
    const shield = this.state.equipment.offHand;
    const shown = stack && (itemOf(stack.id).gear || itemOf(stack.id).fuel !== undefined || itemOf(stack.id).food || itemOf(stack.id).category !== 'structure') ? stack.id : '';
    const key = `${shown}|${stack?.plus ?? 0}|${shield?.id ?? ''}|${view.root.uuid}`;
    view.swing = this.abilities.swing;
    view.angling = this.angler?.active ?? false;
    if (key === this.heldKey) return;
    this.heldKey = key;
    view.hold(this.model(shown), this.hand.stack ? this.hand.gear.kind : null, this.model(shield?.id ?? ''));
  }

  private model(id: string): Object3D | null {
    if (!id) return null;
    const item = itemOf(id);
    const mesh = new Mesh(itemGeometry(id), this.material);
    mesh.castShadow = true;
    if (item.gear || item.slot === 'offHand') return mesh;
    // Materials and food are carried in the palm.
    const holder = new Group();
    mesh.scale.setScalar(0.2 / Math.max(0.12, itemGeometry(id).boundingSphere!.radius));
    mesh.position.set(0.05, 0, 0.05);
    holder.add(mesh);
    return holder;
  }

  /** Whether strokes leave a trace of light in the air. */
  get trace(): number {
    return ['sword', 'spear', 'staff'].includes(this.hand.gear.kind) && this.hand.stack ? this.abilities.swing : 0;
  }

  private autoLoot(s: CharacterState): void {
    if (s.health <= 0) return;
    const taken = this.drops.collect(this.state.bag, s.x, s.y, s.z, 0.95);
    if (taken.length === 0) return;
    for (const stack of taken) this.gained(stack);
    this.sounds.play('pickup', 0.8);
    this.touch();
  }

  private meditationBonus(s: CharacterState): number {
    return this.state.buildings.reduce((best, b) => (Math.hypot(b.x - s.x, b.z - s.z) < 3.4 && Math.abs(b.y - s.y) < 1.5 ? Math.max(best, b.kind === 'altar' ? 1 : b.kind === 'cushion' ? 0.2 : 0) : best), this.state.riding.ground === 'skyBeast' ? 0.15 : 0);
  }

  /** Cold wears the traveller down but never kills: it is a reason to light a fire, not a trap. */
  private chill(s: CharacterState, temperature: number, dt: number): void {
    this.state.warm = Math.max(0, this.state.warm - dt);
    const cover = this.attributes.ice + this.attributes.defense * 0.04 + (this.hand.gear.kind === 'torch' && this.hand.stack ? 12 : 0) + (s.stance === 'mounted' && this.state.riding.ground === 'wolf' ? 40 : 0) + this.level * 0.4;
    this.cold = temperature < 0 && !this.nearFire && this.state.warm === 0 && cover < -temperature * 1.6 && !this.state.veteran;
    if (this.cold && s.health > this.abilities.health * FREEZE_FLOOR) s.health -= 0.9 * dt;
    if (this.hand.gear.kind === 'torch' && this.hand.stack?.d !== undefined) this.hand.stack.d = Math.max(0, this.hand.stack.d - dt * 0.25);
  }

  /** Mounts learn on the road and grow hungry. */
  private travel(s: CharacterState, dt: number): void {
    const mount = s.stance === 'mounted' ? this.mountOf(s.swimming ? 'aquatic' : 'ground') : s.stance === 'flying' ? this.mountOf('flying') : null;
    if (!mount) return;
    const speed = Math.hypot(s.vx, s.vz);
    mount.hunger = Math.min(100, mount.hunger + dt * (0.05 + speed * 0.004));
    if (trainMount(mount, speed * dt * 0.05)) this.events.tell('mountGrew', 'good', `${MOUNTS[mount.kind].name} Lv.${mount.level}`);
  }

  private walk(s: CharacterState, dt: number): void {
    if (s.swimming !== this.wasSwimming) {
      this.wasSwimming = s.swimming;
      if (s.swimming) {
        this.sounds.play('splash', Math.min(1, 0.4 + Math.abs(s.vy) * 0.1));
        this.burst(s.x, WATER_LEVEL + 0.1, s.z, 16, new Color('#dff1f5'), 'chip', { up: 3, speed: 2, size: 0.08, spread: 0.4 });
      }
    }
    const speed = Math.hypot(s.vx, s.vz);
    if (!s.grounded || speed < 0.8) return;
    this.stride += speed * dt;
    const mounted = s.stance === 'mounted';
    if (this.stride < (mounted ? 2.4 : 0.75 + speed * 0.13)) return;
    this.stride = 0;
    const surface = this.surface(s);
    this.sounds.step(surface, (mounted ? 1.4 : 0.55) + speed * 0.05);
    if (speed > 4.5 && surface !== 'stone' && surface !== 'wood') this.burst(s.x, s.y + 0.08, s.z, surface === 'water' ? 6 : 2, new Color(surface === 'snow' ? '#f2f7fb' : surface === 'water' ? '#dff1f5' : surface === 'sand' ? '#dcc79a' : '#a89a7c'), surface === 'water' ? 'chip' : 'puff', { size: surface === 'water' ? 0.06 : 0.35, up: surface === 'water' ? 2 : 0.5, life: 0.7, alpha: 0.3, speed: 0.6 });
  }

  private surface(s: CharacterState): Surface {
    if (s.y < WATER_LEVEL - 0.05) return 'water';
    const bare = this.world.heightAt(s.x, s.z);
    if (s.y > bare + 0.06) return this.state.buildings.some((b) => Math.hypot(b.x - s.x, b.z - s.z) < CELL * 0.75 && Math.abs(b.y - s.y) < 0.3 && pieceOf(b.kind).look === 'wood') ? 'wood' : 'stone';
    const { biome } = landAt(s.x, s.z).island;
    return s.y < 1.5 || biome === 'desert' ? 'sand' : biome === 'snow' ? 'snow' : biome === 'ash' ? 'stone' : 'grass';
  }

  /** Finds what the interact key would act on. */
  private look(s: CharacterState): void {
    this.focus = null;
    if (s.stance === 'flying' || this.mode || this.angler?.active) return;
    const loose = this.drops.nearest(s.x, s.y, s.z, PICKUP_REACH);
    const usable = this.buildings.near(s.x, s.y, s.z, s.yaw, (b) => { const p = pieceOf(b.kind); return Boolean(p.door || p.station || p.slots || p.seat); });
    let beast: { q: Quarry; d: number } | null = null;
    this.hunt?.near(s.x, s.z, 2.4, (q, d) => { if (q.feed && (!beast || d < beast.d)) beast = { q, d }; });
    const plant = s.grounded ? this.plant(s) : null;
    const found = beast as { q: Quarry; d: number } | null;
    if (found) this.focus = { kind: 'beast', quarry: found.q, name: found.q.name };
    else if (usable) this.focus = { kind: 'building', building: usable.building, name: pieceOf(usable.building.kind).upgrades?.[usable.building.grade - 1]?.name ?? pieceOf(usable.building.kind).name };
    else if (loose) this.focus = { kind: 'loose', loose, name: itemOf(loose.stack.id).name };
    else if (plant) this.focus = { kind: 'node', target: plant, name: nodeOf(plant.kind).name };
  }

  private aimMode(s: CharacterState, camera: FollowCamera): void {
    const m = this.mode;
    if (!m) return;
    if (m.type === 'edit') {
      const target = this.buildings.pointed(s, camera.yaw, camera.pitch);
      if (target !== m.target) {
        m.target = target;
        this.events.changed();
      }
      this.buildings.highlight(target);
      return;
    }
    m.at = this.buildings.aim(m.kind, s, camera.yaw, camera.pitch, camera.yaw + m.turn);
    this.buildings.preview(m.kind, m.at);
  }

  private slow(s: CharacterState, now: number, time: number): void {
    for (const b of this.state.buildings) if (b.fire) burn(b.fire, pieceOf(b.kind).station!, now);
    this.bench = benchNear(this.state, s.x, s.z, BENCH_REACH);
    this.comfort = comfortNear(this.state, s.x, s.y, s.z);
    this.nearFire = this.state.buildings.some((b) => b.fire && burning(b.fire, pieceOf(b.kind).station!) && Math.hypot(b.x - s.x, b.z - s.z) < 6 && Math.abs(b.y - s.y) < 3);
    for (const [key, until] of Object.entries(this.state.gone)) {
      if (until > now) continue;
      const [x, z] = key.split(',').map((v) => Number(v) / 10) as [number, number];
      // Nothing grows back under somebody's feet or through a floor.
      if (Math.hypot(x - s.x, z - s.z) < 5) continue;
      if (this.state.buildings.some((b) => Math.hypot(b.x - x, b.z - z) < CELL)) continue;
      this.resources.restore(key);
    }
    for (const [key, w] of this.wounds) if (now - w.at > 60_000) this.wounds.delete(key);
    const over = this.load > this.limit;
    if (over && !this.wasOver) this.events.tell('tooHeavy', 'bad');
    this.wasOver = over;
    const goal = this.goal;
    if (goal?.done(this.state)) {
      this.state.goals.push(goal.id);
      s.qi += 12;
      this.events.tell('goalDone', 'good', '+12 Qi');
      this.sounds.play('levelup', 0.7);
      this.events.changed();
    }
    const fire = this.buildings.fires.reduce((best, f) => Math.max(best, 1 - f.at.distanceTo(this.eye) / 14), 0);
    const { biome } = landAt(s.x, s.z).island;
    this.sounds.ambient(0.5, clamp(0.3 + s.y / 160 + (s.stance === 'flying' ? 0.6 : 0), 0, 1.4), clamp(1 - Math.abs(s.y) / 5, 0, 1), Math.max(0, fire), biome !== 'ash' && biome !== 'snow' && biome !== 'desert' && s.y > 0);
    void time;
  }

  private burst(x: number, y: number, z: number, n: number, color: Color, look: 'chip' | 'puff' | 'spark', more: Partial<Parameters<Particles['emit']>[0]> = {}): void {
    if (Math.hypot(x - this.eye.x, z - this.eye.z) < 60) this.particles.emit({ x, y, z, n, color, look, ...more });
  }

  /** Whether the spot in front of the player belongs to the realms. */
  get reserved(): boolean {
    return isReserved(this.player.state.x, this.player.state.z);
  }

}

/** Lowest tool that reaches a power, in the words of the player. */
function needed(work: 'mining' | 'wood', need: number): string {
  const tool = work === 'mining' ? 'Pickaxe' : 'Axe';
  for (const id of ['stone', 'iron', 'silver', 'golden', 'mithril', 'orichalcum', 'bone', 'adamantite']) if (itemOf(id + tool).gear![work] >= need) return itemOf(id + tool).name;
  return '';
}
