import { BufferGeometry, Float32BufferAttribute, Mesh, Object3D, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3, Vector4, type Bone, type Material } from 'three';
import type { PlayerView } from '../player/PlayerView';
import { clamp, lerp } from '../shared/math';
import { itemOf, type EquipSlot } from '../shared/survival/items';
import type { Equipment } from '../shared/survival/stats';
import { itemGeometry, TIER_LOOK, WOODEN_LOOK } from './itemModels';
import { tone, type Tone } from './Sculptor';

const TAU = Math.PI * 2;
type Vec = readonly [x: number, y: number, z: number];
/** A point of the robe in bind pose, with the bones that move it. */
interface Point { p: Vector3; bones: Vector4; weights: Vector4; main: string }
interface Shell {
  /** Bones whose cloth is measured, and the axis the plate is wrapped around. */
  bones: readonly string[]; from: Vec; to: Vec;
  /** Stretch of the axis and of the circle that is covered; angle zero faces forward. */
  rows: readonly [number, number]; arc: readonly [number, number];
  lift: number; max: number; min: number;
  /** Overlapping lames along the axis; `flare` widens the last of them. */
  lames: number; flare?: number; gaps?: number;
  metal: Tone; trim: Tone; seam: Tone;
}

/** Everything worn, wrapped around whichever body wears it: plates are measured on the robe itself, so they fit every hero. */
export class ArmorView {
  private key = '';
  private readonly parts: Object3D[] = [];
  private points: Point[] = [];
  private rest = new Map<string, Vector3>();
  private skeleton: Skeleton | null = null;
  private body: Object3D | null = null;
  private charm: Object3D | null = null;

  constructor(private readonly material: Material) {}

  dress(view: PlayerView, equipment: Equipment): void {
    const ids = (['helmet', 'shoulder', 'chest', 'arms', 'gloves', 'belt', 'legs', 'boots', 'necklace', 'artifact'] as const).map((slot) => equipment[slot]?.id ?? '');
    const key = `${view.root.uuid}|${ids.join()}`;
    if (key === this.key) return;
    this.key = key;
    this.strip();
    if (ids.every((id) => !id)) return;
    if (this.body !== view.skinned) this.measure(view.skinned);
    if (!this.skeleton) return;
    for (const slot of ['helmet', 'shoulder', 'chest', 'arms', 'gloves', 'belt', 'legs', 'boots', 'necklace', 'artifact'] as const) {
      const worn = equipment[slot];
      if (worn) this.wear(view, slot, worn.id);
      // A cuirass comes with plain pauldrons until a mantle takes their place.
      if (worn && slot === 'chest' && !equipment.shoulder) this.wear(view, 'shoulder', worn.id);
    }
  }

  /** Floating treasures drift beside the shoulder. */
  update(time: number): void {
    this.charm?.position.set(0.62, 1.62 + Math.sin(time * 1.7) * 0.05, -0.28);
    this.charm?.rotation.set(0, time * 0.7, 0);
  }

  private strip(): void {
    for (const p of this.parts) {
      p.removeFromParent();
      if (p instanceof SkinnedMesh) p.geometry.dispose();
    }
    this.parts.length = 0;
    this.charm = null;
  }

  private measure(body: Object3D): void {
    this.body = body;
    this.points = [];
    this.rest.clear();
    let mesh: SkinnedMesh | null = null;
    body.traverse((o) => { if (!mesh && o instanceof SkinnedMesh) mesh = o; });
    const m = mesh as SkinnedMesh | null;
    this.skeleton = m && m.skeleton;
    if (!m) return;
    m.skeleton.bones.forEach((b, i) => this.rest.set(b.name, new Vector3().setFromMatrixPosition(m.skeleton.boneInverses[i]!.clone().invert())));
    const { position, skinIndex, skinWeight } = m.geometry.attributes;
    const all: Point[] = [];
    for (let i = 0; i < position!.count; i++) {
      const [bones, weights] = [new Vector4().fromBufferAttribute(skinIndex as never, i), new Vector4().fromBufferAttribute(skinWeight as never, i)];
      const best = [0, 1, 2, 3].reduce((a, k) => (weights.getComponent(k) > weights.getComponent(a) ? k : a), 0);
      all.push({ p: new Vector3().fromBufferAttribute(position as never, i).applyMatrix4(m.bindMatrix), bones, weights, main: m.skeleton.bones[bones.getComponent(best)]!.name });
    }
    this.points = all;
    // Sparse meshes leave holes between vertices, so the triangles are sampled as well.
    const { index } = m.geometry;
    const count = index ? index.count : position!.count;
    const at = (k: number): Point => all[index ? index.getX(k) : k]!;
    const extra: Point[] = [];
    for (let i = 0; i + 2 < count; i += 3) {
      const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
      extra.push({ ...a, p: a.p.clone().add(b.p).add(c.p).divideScalar(3) }, { ...b, p: a.p.clone().add(b.p).multiplyScalar(0.5) }, { ...c, p: b.p.clone().add(c.p).multiplyScalar(0.5) });
    }
    this.points = all.concat(extra);
  }

  private at(name: string, up = 0, forward = 0): Vec {
    const v = this.rest.get(name) ?? new Vector3();
    return [v.x, v.y + up, v.z + forward];
  }

  private wear(view: PlayerView, slot: EquipSlot, id: string): void {
    const item = itemOf(id);
    const look = id.startsWith('wooden') ? WOODEN_LOOK : TIER_LOOK[item.tier ?? 0]!;
    const leather = tone(id.includes('jade') ? '#3f7a63' : id.includes('crystal') ? '#7fa8c0' : id.includes('frost') ? '#c3d2dc' : id.includes('dragon') ? '#5a2430' : id.includes('fur') ? '#7d6750' : '#5b3b26', id.includes('dragon') ? 0.4 : 0, 0.8, 0.3);
    const armored = item.category === 'armor';
    const [metal, trim, seam] = armored ? [look.metal, look.trim, tone(look.cloth, 0, 0.9, 0.3)] : [leather, tone('#b08a4a', 0.8, 0.35, 0.1), tone('#3a271b', 0, 0.9, 0.2)];
    const paint = { metal, trim, seam };
    const both = (make: (side: 'left' | 'right', k: 1 | -1) => Shell): void => { for (const [side, k] of [['left', 1], ['right', -1]] as const) this.shell(view, make(side, k)); };
    const arm = (side: 'left' | 'right'): { shoulder: Vec; elbow: Vec; wrist: Vec } => ({ shoulder: this.at(`${side}UpperArm`), elbow: this.at(`${side}LowerArm`), wrist: this.at(`${side}Hand`) });
    const TORSO = ['chest', 'upperChest', 'spine', 'leftShoulder', 'rightShoulder', 'hips'];
    const SKIRT = ['hips', 'leftUpperLeg', 'rightUpperLeg', 'spine'];
    if (slot === 'chest') {
      this.shell(view, { bones: TORSO, from: this.at('spine', -0.02), to: this.at('neck', -0.055), rows: [0.06, 0.98], arc: [-2.15, 2.15], lift: 0.014, max: 0.235, min: 0.1, lames: 6, ...paint });
    } else if (slot === 'belt') {
      this.shell(view, { bones: TORSO, from: this.at('hips', 0.02), to: this.at('spine', 0.075), rows: [0.15, 0.95], arc: [-Math.PI, Math.PI], lift: 0.028, max: 0.25, min: 0.1, lames: 1, ...paint });
    } else if (slot === 'legs') {
      const knee = this.at('leftLowerLeg');
      const hips = this.at('hips');
      this.shell(view, { bones: SKIRT, from: hips, to: [hips[0], knee[1], hips[2]], rows: [0.02, 0.82], arc: [-2.5, 2.5], lift: 0.02, max: 0.36, min: 0.12, lames: 6, flare: 0.025, gaps: 4, ...paint });
    } else if (slot === 'arms') both((side) => { const a = arm(side); return { bones: [`${side}LowerArm`], from: a.elbow, to: a.wrist, rows: [0.12, 0.93], arc: [-Math.PI, Math.PI], lift: 0.01, max: 0.075, min: 0.038, lames: 3, ...paint }; });
    else if (slot === 'gloves') both((side) => ({ bones: [`${side}Hand`], from: this.at(`${side}Hand`, 0.03), to: this.at(`${side}MiddleProximal`), rows: [0, 0.85], arc: [-Math.PI, Math.PI], lift: 0.005, max: 0.05, min: 0.03, lames: 1, ...paint }));
    else if (slot === 'shoulder') both((side, k) => { const a = arm(side); const top: Vec = [a.shoulder[0] - 0.02 * k, a.shoulder[1] + 0.075, a.shoulder[2]]; return { bones: [`${side}UpperArm`, `${side}Shoulder`], from: top, to: a.elbow, rows: [0, 0.52], arc: [k * 1.57 - 1.75, k * 1.57 + 1.75], lift: 0.022, max: 0.105, min: 0.07, lames: 3, flare: 0.018, ...paint }; });
    else if (slot === 'boots') both((side) => { const [a, b] = [this.at(`${side}LowerLeg`), this.at(`${side}Foot`)]; return { bones: [`${side}LowerLeg`], from: a, to: b, rows: [0.18, 1], arc: [-Math.PI, Math.PI], lift: 0.01, max: 0.085, min: 0.05, lames: 4, ...paint }; });
    else if (slot === 'helmet') {
      const [head, crown] = [this.at('head', 0.1), this.at('head', 0.25)];
      this.shell(view, { bones: ['head'], from: head, to: crown, rows: [0.16, 0.62], arc: [-2.5, 2.5], lift: 0.008, max: 0.125, min: 0.085, lames: 1, ...paint });
    } else {
      const mesh = new Mesh(itemGeometry(id), this.material);
      mesh.castShadow = true;
      if (slot === 'artifact') {
        mesh.scale.setScalar(0.3 / itemGeometry(id).boundingSphere!.radius);
        view.root.add((this.charm = mesh));
      } else this.pendant(view, mesh, id);
      this.parts.push(mesh);
    }
  }

  /** Hangs a necklace on the chest, right on the cloth. */
  private pendant(view: PlayerView, mesh: Mesh, id: string): void {
    const chest = this.rest.get('upperChest') ?? this.rest.get('chest') ?? new Vector3();
    const y = chest.y + 0.02;
    const front = this.points.reduce((z, { p, main }) => (Math.abs(p.x - chest.x) < 0.05 && Math.abs(p.y - y) < 0.05 && /chest|spine|neck/i.test(main) ? Math.max(z, p.z) : z), chest.z + 0.08);
    const bone = view.bone(this.rest.has('upperChest') ? 'upperChest' : 'chest');
    const index = this.skeleton!.bones.indexOf(bone as Bone);
    mesh.scale.setScalar(0.13 / itemGeometry(id).boundingSphere!.radius);
    mesh.position.set(chest.x, y, front + 0.012);
    mesh.updateMatrix();
    mesh.matrix.premultiply(this.skeleton!.boneInverses[index]!).decompose(mesh.position, mesh.quaternion, mesh.scale);
    bone.add(mesh);
  }

  /** Lays lames around a limb: the cloth is measured in a grid of heights and angles, evened out and lifted a little. */
  private shell(view: PlayerView, s: Shell): void {
    const [from, to] = [new Vector3(...s.from), new Vector3(...s.to)];
    const axis = to.clone().sub(from);
    const length = axis.length();
    axis.divideScalar(length);
    const front = new Vector3(0, 0, 1).addScaledVector(axis, -axis.z).normalize();
    const side = new Vector3().crossVectors(front, axis).multiplyScalar(axis.y > 0 ? -1 : 1).normalize();
    const PER_LAME = 5;
    const [rows, cols] = [s.lames * PER_LAME, Math.max(18, Math.round((Math.abs(s.arc[1] - s.arc[0]) / TAU) * 44))];
    const [cellRows, cellCols] = [Math.max(4, Math.round(s.lames * 2)), 20];
    const reach = new Float32Array(cellRows * cellCols);
    const owner: (Point | null)[] = new Array<Point | null>(cellRows * cellCols).fill(null);
    const v = new Vector3();
    const wanted = new Set(s.bones);
    for (const point of this.points) {
      if (!wanted.has(point.main)) continue;
      v.copy(point.p).sub(from);
      const t = (v.dot(axis) / length - s.rows[0]) / (s.rows[1] - s.rows[0]);
      if (t < -0.08 || t > 1.08) continue;
      const [x, z] = [v.dot(side), v.dot(front)];
      const r = Math.hypot(x, z);
      if (r > s.max * 1.6) continue;
      const cell = clamp(Math.floor(t * cellRows), 0, cellRows - 1) * cellCols + (Math.floor(((Math.atan2(x, z) / TAU + 1) % 1) * cellCols) % cellCols);
      if (r > reach[cell]!) [reach[cell], owner[cell]] = [Math.min(r, s.max), point];
    }
    const smooth = Float32Array.from(reach);
    for (let pass = 0; pass < 3; pass++) for (let i = 0; i < cellRows; i++) for (let j = 0; j < cellCols; j++) {
      let [sum, n] = [0, 0];
      for (const [di, dj, w] of [[0, 0, 2], [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1]] as const) {
        const other = smooth[clamp(i + di, 0, cellRows - 1) * cellCols + ((j + dj + cellCols) % cellCols)]!;
        if (other > 0) [sum, n] = [sum + other * w, n + w];
      }
      if (n > 0) smooth[i * cellCols + j] = Math.max(sum / n, pass < 2 ? reach[i * cellCols + j]! : 0);
    }
    const sample = (t: number, a: number): number => {
      const [y, x] = [clamp(t * cellRows - 0.5, 0, cellRows - 1), ((((a / TAU) % 1) + 1) % 1) * cellCols - 0.5];
      const [i, j] = [Math.floor(y), Math.floor(x)];
      const cell = (di: number, dj: number): number => smooth[Math.min(cellRows - 1, i + di) * cellCols + ((j + dj + cellCols * 2) % cellCols)] || s.min;
      return Math.max(s.min, lerp(lerp(cell(0, 0), cell(0, 1), x - j), lerp(cell(1, 0), cell(1, 1), x - j), y - i));
    };
    const nearest = (t: number, a: number): Point | null => {
      const [i, j] = [clamp(Math.floor(t * cellRows), 0, cellRows - 1), Math.floor(((((a / TAU) % 1) + 1) % 1) * cellCols) % cellCols];
      for (let d = 0; d < 6; d++) for (const [di, dj] of [[0, d], [0, -d], [d, 0], [-d, 0]] as const) {
        const found = owner[clamp(i + di, 0, cellRows - 1) * cellCols + ((j + dj + cellCols) % cellCols)];
        if (found) return found;
      }
      return null;
    };
    const [position, color, surface, skinIndex, skinWeight, index] = [[], [], [], [], [], []] as [number[], number[], number[], number[], number[], number[]];
    const full = Math.abs(s.arc[1] - s.arc[0]) > TAU - 0.01;
    for (let i = 0; i <= rows + 1; i++) for (let j = 0; j <= cols; j++) {
      // The outermost row and columns fold back onto the cloth and close the edge.
      const fold = i > rows || (!full && (j === 0 || j === cols));
      const row = Math.min(i, rows);
      const [t, a] = [row / rows, lerp(s.arc[0], s.arc[1], clamp(j, full ? 0 : 0.35, full ? cols : cols - 0.35) / cols)];
      const inLame = (row % PER_LAME) / PER_LAME;
      const lip = s.lames > 1 ? 0.009 * (row > 0 && row % PER_LAME === 0 ? 1 : inLame) : 0;
      const slit = s.gaps ? Math.abs(((((j / cols) * s.gaps) % 1) + 1) % 1 - 0.5) * 2 : 0;
      const open = slit > 0.93 && t > 0.12;
      const r = sample(t, a) + s.lift + lip + (s.flare ?? 0) * t * t - (fold ? 0.03 : 0) - (open ? 0.026 : 0);
      v.copy(from).addScaledVector(axis, (s.rows[0] + (s.rows[1] - s.rows[0]) * t) * length).addScaledVector(side, Math.sin(a) * r).addScaledVector(front, Math.cos(a) * r);
      position.push(v.x, v.y, v.z);
      const edge = row === 0 || row >= rows - 1 || (!full && (j <= 1 || j >= cols - 1)) || (slit > 0.85 && slit <= 0.93);
      const rib = row % PER_LAME === 0;
      const paint = open || fold ? s.seam : edge ? s.trim : rib && s.lames > 1 ? s.seam : s.metal;
      // Plates of a lame alternate a little, which reads as many small scales.
      const shade = edge ? 1 : 0.88 + 0.16 * ((Math.floor(j / 2) + Math.floor(row / PER_LAME)) % 2) + 0.12 * inLame;
      color.push(paint.color.r * shade, paint.color.g * shade, paint.color.b * shade);
      surface.push(paint.metal, paint.rough, paint.glow);
      const own = nearest(t, a);
      skinIndex.push(...(own ? own.bones.toArray() : [0, 0, 0, 0]));
      skinWeight.push(...(own ? own.weights.toArray() : [1, 0, 0, 0]));
      if (i > rows || j === cols) continue;
      const k = i * (cols + 1) + j;
      if (axis.y > 0) index.push(k, k + 1, k + cols + 1, k + 1, k + cols + 2, k + cols + 1);
      else index.push(k, k + cols + 1, k + 1, k + 1, k + cols + 1, k + cols + 2);
    }
    smoothWeights(skinIndex, skinWeight, rows + 2, cols + 1);
    const g = new BufferGeometry();
    g.setIndex(index);
    g.setAttribute('position', new Float32BufferAttribute(position, 3));
    g.setAttribute('color', new Float32BufferAttribute(color, 3));
    g.setAttribute('surface', new Float32BufferAttribute(surface, 3));
    g.setAttribute('skinIndex', new Uint16BufferAttribute(skinIndex, 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute(skinWeight, 4));
    g.computeVertexNormals();
    const mesh = new SkinnedMesh(g, this.material);
    mesh.bind(this.skeleton!, mesh.matrixWorld.identity());
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    // Attached bind mode follows the world matrix; a sibling of the body shares its transform.
    this.anchor(view).add(mesh);
    this.parts.push(mesh);
  }

  private anchor(view: PlayerView): Object3D {
    let parent: Object3D = view.skinned;
    view.skinned.traverse((o) => { if (o instanceof SkinnedMesh && !this.parts.includes(o) && parent === view.skinned) parent = o.parent!; });
    return parent;
  }
}

/** Averages bone weights between neighbours; a plate bends, it does not tear. */
function smoothWeights(bones: number[], weights: number[], rows: number, cols: number): void {
  const source = Array.from({ length: rows * cols }, (_, i) => {
    const m = new Map<number, number>();
    for (let k = 0; k < 4; k++) if (weights[i * 4 + k]! > 0) m.set(bones[i * 4 + k]!, (m.get(bones[i * 4 + k]!) ?? 0) + weights[i * 4 + k]!);
    return m;
  });
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const sum = new Map<number, number>();
    for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) for (const [b, w] of source[clamp(i + di, 0, rows - 1) * cols + clamp(j + dj, 0, cols - 1)]!) sum.set(b, (sum.get(b) ?? 0) + w);
    const best = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = best.reduce((t, [, w]) => t + w, 0) || 1;
    for (let k = 0; k < 4; k++) {
      bones[(i * cols + j) * 4 + k] = best[k]?.[0] ?? 0;
      weights[(i * cols + j) * 4 + k] = (best[k]?.[1] ?? 0) / total;
    }
  }
}
