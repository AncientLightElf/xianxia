import { Color, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Quaternion, Vector3, type Material } from 'three';
import type { CollisionWorld } from '../shared/collision';
import { tileKey, tileOf } from '../shared/config';
import { nodeKey, SCATTER_STRIDE, SPECIES, TRUNK_RADIUS, type Species } from '../shared/scatter';
import { generateNodes, nodeOf, scatterKind, type NodeId, type ResourceNode } from '../shared/survival/nodes';
import type { StreamedTile, TileLayer } from '../world/TileStreamer';
import type { Vegetation } from '../world/Vegetation';
import { drawnNodes, nodeGeometry, remainsOf, type RemainsId } from './nodeModels';

/** Anything that can be worked: a generated node, or a tree or boulder of the scenery. */
export interface Target extends ResourceNode { radius: number; species: Species | null }

const PLANT_RANGE = 62;
const VEIN_RANGE = 150;
const REMAINS_RANGE = 80;
const REFRESH = 7;
const CAPACITY = 160;
const UP = new Vector3(0, 1, 0);

interface Field { nodes: ResourceNode[] | null; remains: { kind: RemainsId; node: ResourceNode }[] }

/** Harvestable things around the player. Nodes are generated per tile when it comes near and drawn as instances. */
export class Resources implements TileLayer {
  readonly group = new Group();
  private readonly fields = new Map<number, Field>();
  private readonly meshes = new Map<NodeId | RemainsId, InstancedMesh>();
  private readonly seen = new Vector3(Infinity, 0, 0);
  private dirty = true;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly at = new Vector3();
  private readonly s = new Vector3();
  /** Nodes trembling from a blow, by key. */
  private readonly shaking = new Map<string, { node: ResourceNode; age: number; force: number }>();
  gone: Record<string, number> = {};

  constructor(private readonly world: CollisionWorld, private readonly vegetation: Vegetation, private readonly material: Material) {}

  addTile(tile: StreamedTile): void {
    const key = tileKey(tile.tx, tile.tz);
    const old = this.fields.get(key);
    this.fields.set(key, { nodes: null, remains: old?.remains ?? [] });
    this.dirty = true;
    const [ox, oz] = [tile.tx, tile.tz];
    for (const name of Object.keys(this.gone)) {
      const [x, z] = name.split(',').map((v) => Number(v) / 10) as [number, number];
      if (tileOf(x) !== ox || tileOf(z) !== oz) continue;
      this.vegetation.hide(name, true);
      const t = this.scenery(name, x, z);
      if (t) this.leave(t);
    }
  }

  removeTile(key: number): void {
    for (const n of this.fields.get(key)?.nodes ?? []) this.world.removeObject(n.key);
    this.fields.delete(key);
    this.dirty = true;
  }

  /** Forgets one character's harvest before another one takes over. */
  adopt(gone: Record<string, number>): void {
    for (const key of Object.keys(this.gone)) {
      this.vegetation.hide(key, false);
      this.world.setGone(key, false);
    }
    this.gone = gone;
    this.world.isGone = (key) => key in this.gone;
    for (const [key, f] of this.fields) {
      f.remains.length = 0;
      for (const n of f.nodes ?? []) this.world.removeObject(n.key);
      f.nodes = null;
      void key;
    }
    for (const name of Object.keys(gone)) {
      this.vegetation.hide(name, true);
      this.world.setGone(name, true);
      const [x, z] = name.split(',').map((v) => Number(v) / 10) as [number, number];
      const t = this.scenery(name, x, z);
      if (t) this.leave(t);
    }
    this.dirty = true;
  }

  private generate(key: number, f: Field): void {
    const tile = this.world.tiles.get(key);
    if (!tile || tile.detail !== 1) return;
    f.nodes = generateNodes(tile);
    for (const n of f.nodes) {
      if (n.key in this.gone) this.leave({ ...n, radius: 0, species: null });
      else this.solid(n);
    }
    this.dirty = true;
  }

  private solid(n: ResourceNode): void {
    const { r } = nodeOf(n.kind);
    if (r > 0) this.world.addObject(n.key, [{ kind: 'cylinder', x: n.x, z: n.z, r: r * n.scale, bottom: n.y - 1, top: n.y + r * n.scale, blocksCamera: false }]);
  }

  private leave(n: Target): void {
    const kind = remainsOf(n.kind);
    const f = this.fields.get(tileKey(tileOf(n.x), tileOf(n.z)));
    if (!kind || !f || f.remains.some((r) => r.node.key === n.key)) return;
    f.remains.push({ kind, node: n });
    this.dirty = true;
  }

  /** The tree or boulder standing at a node key, whether felled or not. */
  private scenery(name: string, x: number, z: number): Target | null {
    const tile = this.world.tiles.get(tileKey(tileOf(x), tileOf(z)));
    if (!tile) return null;
    for (const species of SPECIES) {
      const d = tile.scatter[species];
      for (let i = 0; i < d.length; i += SCATTER_STRIDE) if (Math.abs(d[i]! - x) < 0.06 && Math.abs(d[i + 2]! - z) < 0.06) return target(name, species, d, i);
    }
    return null;
  }

  /** Marks a node as harvested; the caller has already recorded it. */
  remove(t: Target): void {
    this.world.setGone(t.key, true);
    this.world.removeObject(t.key);
    this.vegetation.hide(t.key, true);
    this.shaking.delete(t.key);
    this.leave(t);
    this.dirty = true;
  }

  restore(key: string): void {
    delete this.gone[key];
    this.world.setGone(key, false);
    this.vegetation.hide(key, false);
    for (const f of this.fields.values()) {
      f.remains = f.remains.filter((r) => r.node.key !== key);
      const node = f.nodes?.find((n) => n.key === key);
      if (node) this.solid(node);
    }
    this.dirty = true;
  }

  shake(t: Target, force: number): void {
    if (!t.species) this.shaking.set(t.key, { node: t, age: 0, force });
  }

  /** Everything standing within `reach` metres of its own surface, measured from (x, z). */
  near(x: number, z: number, reach: number, visit: (t: Target, distance: number) => void): void {
    const pad = reach + 3;
    for (let tz = tileOf(z - pad); tz <= tileOf(z + pad); tz++) for (let tx = tileOf(x - pad); tx <= tileOf(x + pad); tx++) {
      const key = tileKey(tx, tz);
      for (const n of this.fields.get(key)?.nodes ?? []) {
        if (n.key in this.gone) continue;
        const radius = (nodeOf(n.kind).r || 0.35) * n.scale;
        const d = Math.hypot(n.x - x, n.z - z) - radius;
        if (d <= reach) visit({ ...n, radius, species: null }, d);
      }
      const scatter = this.world.tiles.get(key)?.scatter;
      if (!scatter) continue;
      for (const species of SPECIES) {
        const data = scatter[species];
        for (let i = 0; i < data.length; i += SCATTER_STRIDE) {
          const [dx, dz] = [data[i]! - x, data[i + 2]! - z];
          if (dx > pad || dx < -pad || dz > pad || dz < -pad) continue;
          const radius = rootRadius(species, data[i + 3]!);
          const d = Math.hypot(dx, dz) - radius;
          if (d > reach) continue;
          const name = nodeKey(data[i]!, data[i + 2]!);
          if (!(name in this.gone)) visit(target(name, species, data, i), d);
        }
      }
    }
  }

  /** Clear ground for a building: true when nothing harvestable stands there. */
  clear(x: number, z: number, r: number): boolean {
    let free = true;
    this.near(x, z, r, (t) => { if (nodeOf(t.kind).work !== 'gather' && nodeOf(t.kind).work !== 'dig') free = false; });
    return free;
  }

  update(eye: Vector3, dt: number): void {
    // One tile of nodes per frame is plenty: a tile takes seconds to cross.
    for (const [key, f] of this.fields) {
      if (f.nodes) continue;
      const tile = this.world.tiles.get(key);
      if (!tile || tile.detail !== 1 || Math.hypot((tile.tx + 0.5) * 128 - eye.x, (tile.tz + 0.5) * 128 - eye.z) > VEIN_RANGE + 95) continue;
      this.generate(key, f);
      break;
    }
    for (const [key, k] of this.shaking) if ((k.age += dt) > 0.35) this.shaking.delete(key);
    if (this.shaking.size === 0 && !this.dirty && this.seen.distanceToSquared(eye) < REFRESH * REFRESH) return;
    this.dirty = this.shaking.size > 0;
    this.seen.copy(eye);
    const counts = new Map<NodeId | RemainsId, number>();
    for (const [key, f] of this.fields) {
      const [tx, tz] = this.corner(key);
      if (Math.hypot(tx * 128 + 64 - eye.x, tz * 128 + 64 - eye.z) > VEIN_RANGE + 95) continue;
      for (const n of f.nodes ?? []) if (!(n.key in this.gone)) this.place(counts, n.kind, n, nodeOf(n.kind).r > 0 ? VEIN_RANGE : PLANT_RANGE, eye);
      for (const { kind, node } of f.remains) this.place(counts, kind, node, REMAINS_RANGE, eye);
    }
    for (const [kind, mesh] of this.meshes) {
      mesh.count = counts.get(kind) ?? 0;
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private corner(key: number): readonly [number, number] {
    const t = this.world.tiles.get(key);
    return t ? [t.tx, t.tz] : [1e6, 1e6];
  }

  private place(counts: Map<NodeId | RemainsId, number>, kind: NodeId | RemainsId, n: ResourceNode, range: number, eye: Vector3): void {
    if (Math.hypot(n.x - eye.x, n.z - eye.z) > range) return;
    const at = counts.get(kind) ?? 0;
    if (at >= CAPACITY) return;
    counts.set(kind, at + 1);
    const shake = this.shaking.get(n.key);
    const wobble = shake ? Math.sin(shake.age * 60) * Math.exp(-shake.age * 14) * 0.05 * shake.force : 0;
    const scale = kind === 'stump' ? (TRUNK_RADIUS.oak / 0.36) * n.scale : kind === 'rubble' ? Math.min(2.2, Math.max(0.7, n.scale)) : n.scale;
    this.q.setFromAxisAngle(UP, n.yaw + wobble);
    this.m.compose(this.at.set(n.x + wobble, n.kind === 'lotus' ? 0.02 : n.y, n.z), this.q, this.s.setScalar(scale));
    this.mesh(kind).setMatrixAt(at, this.m);
  }

  private mesh(kind: NodeId | RemainsId): InstancedMesh {
    let mesh = this.meshes.get(kind);
    if (!mesh) {
      mesh = new InstancedMesh(nodeGeometry(kind), this.material, CAPACITY);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      this.meshes.set(kind, mesh);
      this.group.add(mesh);
    }
    return mesh;
  }

  /** Sculpts one model per call, so none of them costs a frame when it first appears. */
  prepare(): boolean {
    const next = drawnNodes.find((k) => !this.meshes.has(k));
    if (next) this.mesh(next).count = 0;
    return next !== undefined;
  }
}

const rootRadius = (species: Species, scale: number): number => (species === 'rock' ? scale * 0.82 : (TRUNK_RADIUS[species] || 0.12) * scale);
const target = (key: string, species: Species, d: Float32Array, i: number): Target => ({
  key, species, kind: scatterKind(species, d[i + 3]!), x: d[i]!, y: d[i + 1]!, z: d[i + 2]!, scale: d[i + 3]!, yaw: d[i + 4]!, radius: rootRadius(species, d[i + 3]!),
});
/** Chips and splinters take the colour of what is being worked. */
export const chipColor = (kind: NodeId): Color => new Color({ wood: '#a07a4c', mining: '#8d8880', dig: '#b39a6a', gather: '#7d9148' }[nodeOf(kind).work]);
