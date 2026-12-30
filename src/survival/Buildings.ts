import { DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3, type Material } from 'three';
import type { CollisionWorld } from '../shared/collision';
import { SPAWN, STRUCTURES } from '../shared/layout';
import { clamp, lerp } from '../shared/math';
import { pieceColliders, pieceOf, placePiece, type Aim, type Placement } from '../shared/survival/pieces';
import { burning } from '../shared/survival/stations';
import type { Building, SurvivalState } from '../shared/survival/state';
import type { Fireplace } from './Flames';
import { itemGeometry } from './itemModels';
import { FIRE_AT, FLUE_AT, pieceModel } from './pieceModels';
import type { Particles } from './Particles';
import type { Resources } from './Resources';

const FINE = 46;
const RANGE = 280;
const REFRESH = 9;
const UP = new Vector3(0, 1, 0);

const KEEP_OUT = STRUCTURES.map((s) => ({ x: s.x, z: s.z, r: Math.max(s.w, s.d) * 0.6 + 5, high: s.kind === 'isle' }));
/** Ground that belongs to the realms: sect halls, shrines, lairs and the pier. */
export const isReserved = (x: number, z: number): boolean => Math.hypot(SPAWN.x - x, SPAWN.z - z) < 12 || KEEP_OUT.some((k) => !k.high && Math.hypot(k.x - x, k.z - z) < k.r);

/** The player's constructions: instanced by model, so a whole house costs a handful of draw calls. */
export class Buildings {
  readonly group = new Group();
  private readonly shelves = new Group();
  private readonly meshes = new Map<string, InstancedMesh>();
  private readonly ghost: Mesh;
  private readonly seen = new Vector3(Infinity, 0, 0);
  private dirty = true;
  private sinceSmoke = 0;
  private state!: SurvivalState;
  readonly fires: Fireplace[] = [];
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly at = new Vector3();
  private readonly one = new Vector3(1, 1, 1);

  constructor(private readonly world: CollisionWorld, private readonly resources: Resources, private readonly material: Material, private readonly items: Material) {
    this.ghost = new Mesh(pieceModel('woodFoundation', 1, false, true).geometry, new MeshBasicMaterial({ color: '#5dff9a', transparent: true, opacity: 0.42, depthWrite: false, fog: false }));
    this.ghost.visible = false;
    this.ghost.frustumCulled = false;
    this.ghost.renderOrder = 40;
    this.group.add(this.ghost, this.shelves);
  }

  adopt(state: SurvivalState): void {
    for (const b of this.state?.buildings ?? []) this.world.removeObject(`b${b.id}`);
    this.state = state;
    for (const b of state.buildings) this.world.addObject(`b${b.id}`, pieceColliders(b));
    this.dirty = true;
  }

  /** Call after anything about a building changed. */
  refresh(b: Building, removed = false): void {
    if (removed) this.world.removeObject(`b${b.id}`);
    else this.world.addObject(`b${b.id}`, pieceColliders(b));
    this.dirty = true;
  }

  /** Where a piece would land for a player at `s` looking along the camera. */
  aim(kind: string, s: { x: number; y: number; z: number }, yaw: number, pitch: number, rot: number): Placement {
    const reach = lerp(7, 2.3, clamp((pitch + 0.1) / 0.85, 0, 1)) + (pieceOf(kind).snap === 'free' ? Math.max(pieceOf(kind).w, pieceOf(kind).d) * 0.3 : 0.6);
    const aim: Aim = { x: s.x - Math.sin(yaw) * reach, y: s.y, z: s.z - Math.cos(yaw) * reach, rot };
    const ground = {
      heightAt: (x: number, z: number) => this.world.heightAt(x, z),
      occupied: (x: number, z: number, r: number, y: number, h: number) => !this.resources.clear(x, z, r * 0.8) || (pieceOf(kind).snap !== 'free' && this.world.occupied(x, z, r, y, h)) || (pieceOf(kind).snap === 'free' && Math.hypot(s.x - x, s.z - z) < r + 0.4),
    };
    return placePiece(kind, aim, this.state.buildings, ground, isReserved);
  }

  preview(kind: string | null, at: Placement | null): void {
    this.ghost.visible = kind !== null && at !== null;
    if (!kind || !at) return;
    this.ghost.geometry = pieceModel(kind, 1, false, true).geometry;
    this.ghost.position.set(at.x, at.y, at.z);
    this.ghost.rotation.y = at.rot;
    this.ghost.scale.setScalar(1.002);
    (this.ghost.material as MeshBasicMaterial).color.set(at.refusal ? '#ff5a4a' : '#5dff9a');
  }

  highlight(b: Building | null): void {
    this.ghost.visible = b !== null;
    if (!b) return;
    this.ghost.geometry = pieceModel(b.kind, b.grade, b.open === true, true).geometry;
    this.ghost.position.set(b.x, b.y, b.z);
    this.ghost.rotation.y = b.rot;
    this.ghost.scale.setScalar(1.012);
    (this.ghost.material as MeshBasicMaterial).color.set('#ffd27a');
  }

  /** Piece the player is pointing at, judged by a short sweep along the view. */
  pointed(s: { x: number; y: number; z: number }, yaw: number, pitch: number): Building | null {
    let best: Building | null = null;
    let score = Infinity;
    const [dx, dy, dz] = [-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    for (const b of this.state.buildings) {
      const p = pieceOf(b.kind);
      const middle = p.snap === 'base' || p.snap === 'floor' ? 0 : p.h / 2;
      const [x, y, z] = [b.x - s.x, b.y + middle - s.y - 1.4, b.z - s.z];
      const along = x * dx + y * dy + z * dz;
      if (along < -0.5 || along > 9) continue;
      const off = Math.hypot(x - dx * along, y - dy * along, z - dz * along) + along * 0.22;
      if (off < score && off < 3.4) [best, score] = [b, off];
    }
    return best;
  }

  /** Usable building in reach, preferring what lies ahead. */
  near(x: number, y: number, z: number, yaw: number, usable: (b: Building) => boolean): { building: Building; distance: number } | null {
    let best: { building: Building; distance: number } | null = null;
    for (const b of this.state.buildings) {
      if (!usable(b) || Math.abs(b.y - y) > 1.8) continue;
      const p = pieceOf(b.kind);
      const d = Math.hypot(b.x - x, b.z - z) - (p.snap === 'free' ? Math.min(p.w, p.d) / 2 : 0);
      if (d > 1.9) continue;
      const facing = Math.cos(Math.atan2(b.x - x, b.z - z) - yaw);
      const distance = d + (1 - facing) * 0.7;
      if (!best || distance < best.distance) best = { building: b, distance };
    }
    return best;
  }

  update(eye: Vector3, dt: number, particles: Particles): void {
    this.fires.length = 0;
    this.sinceSmoke += dt;
    const puff = this.sinceSmoke > 0.22;
    if (puff) this.sinceSmoke = 0;
    for (const b of this.state.buildings) {
      const p = pieceOf(b.kind);
      if (!p.light || Math.hypot(b.x - eye.x, b.z - eye.z) > 95) continue;
      const lit = b.fire ? burning(b.fire, p.station!) : p.station === undefined || p.station === 'forge' || p.station === 'refinery';
      if (!lit) continue;
      const fire = FIRE_AT[b.kind];
      const local = fire ?? [0, p.h * 0.75, 0, 0];
      this.fires.push({ at: this.outside(b, local), size: local[3], light: p.light });
      const flue = FLUE_AT[b.kind];
      if (puff && flue && b.kind !== 'forge' && Math.hypot(b.x - eye.x, b.z - eye.z) < 40) particles.smoke(this.outside(b, flue), b.kind === 'campfire' ? 0.8 : 1);
    }
    if (!this.dirty && this.seen.distanceToSquared(eye) < REFRESH * REFRESH) return;
    this.rebuild(eye);
  }

  private outside(b: Building, [x, y, z]: readonly [number, number, number, ...number[]]): Vector3 {
    const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
    return new Vector3(b.x + x * c + z * s, b.y + y, b.z - x * s + z * c);
  }

  private rebuild(eye: Vector3): void {
    this.dirty = false;
    this.seen.copy(eye);
    const groups = new Map<string, Building[]>();
    this.shelves.clear();
    for (const b of this.state.buildings) {
      const d = Math.hypot(b.x - eye.x, b.y - eye.y, b.z - eye.z);
      if (d > RANGE) continue;
      const key = `${b.kind}|${b.grade}|${b.open === true}|${d < FINE}`;
      const list = groups.get(key);
      if (list) list.push(b);
      else groups.set(key, [b]);
      if (d < FINE && (b.kind === 'weaponRack' || b.kind === 'armorStand')) this.exhibit(b);
    }
    for (const [key, mesh] of this.meshes) if (!groups.has(key)) mesh.visible = false;
    for (const [key, list] of groups) {
      let mesh = this.meshes.get(key);
      if (!mesh || mesh.instanceMatrix.count < list.length) {
        mesh?.removeFromParent();
        mesh?.dispose();
        const [kind, grade, open, fine] = key.split('|') as [string, string, string, string];
        mesh = new InstancedMesh(pieceModel(kind, Number(grade), open === 'true', fine === 'true').geometry, this.material, Math.max(8, list.length * 2));
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.frustumCulled = false;
        mesh.castShadow = mesh.receiveShadow = true;
        this.meshes.set(key, mesh);
        this.group.add(mesh);
      }
      mesh.visible = true;
      mesh.count = list.length;
      list.forEach((b, i) => mesh.setMatrixAt(i, this.m.compose(this.at.set(b.x, b.y, b.z), this.q.setFromAxisAngle(UP, b.rot), this.one)));
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Racks and stands show what is stored on them. */
  private exhibit(b: Building): void {
    b.slots?.forEach((s, i) => {
      if (!s) return;
      const g = itemGeometry(s.id);
      const mesh = new Mesh(g, this.items);
      const size = 1.15 / Math.max(0.6, g.boundingSphere!.radius * 2);
      const rack = b.kind === 'weaponRack';
      mesh.position.copy(this.outside(b, rack ? [-0.6 + i * 0.24, 0.42, 0.1] : [[0, 1.12, 0], [0, 1.62, 0], [0.32, 1.2, 0], [0, 0.7, 0], [0, 0.1, 0.1], [-0.32, 1.2, 0]][i] as [number, number, number]));
      mesh.rotation.set(rack ? -Math.PI / 2 + 0.12 : 0, b.rot, 0, 'YXZ');
      mesh.scale.setScalar(rack ? size : 1);
      mesh.castShadow = true;
      this.shelves.add(mesh);
    });
  }

  /** Builds one coarse or fine model ahead of time; returns false when nothing is left. */
  get count(): number {
    return this.state.buildings.length;
  }
}
