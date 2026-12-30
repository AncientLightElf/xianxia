import {
  CanvasTexture, Float32BufferAttribute, Group, LinearFilter, Mesh, MeshStandardMaterial, SkinnedMesh, Sprite, SpriteMaterial, SRGBColorSpace, Vector3, type BufferGeometry, type Object3D, type Texture,
} from 'three';
import type { AssetName } from '../assets/AssetManager';
import type { PlacedStructure } from '../shared/collision';
import { tileKey } from '../shared/config';
import { CREATURES, type CreatureId } from '../shared/layout';
import type { Architecture } from './architecture/Architecture';
import { sharedUniforms } from './atmosphere';
import type { StreamedTile, TileLayer } from './TileStreamer';

type Motion = 'still' | 'breathe' | 'serpent' | 'wings';
interface Model { asset: AssetName; motion: Motion; /** Distance in metres at which the model appears. */ range: number; name?: string; /** Evens out scans that were photographed in full sun. */ exposure?: number }

const CREATURE_MODELS: Record<CreatureId, Model> = {
  frostWolf: { asset: 'frost-wolf.glb', motion: 'breathe', range: 260, name: 'Frost Wolf King' },
  cloudLion: { asset: 'cloud-lion.glb', motion: 'breathe', range: 260, name: 'Celestial Winged Lion' },
  valleySpirit: { asset: 'valley-spirit.glb', motion: 'breathe', range: 260, name: 'Sacred Stag' },
  steleTortoise: { asset: 'stele-tortoise.glb', motion: 'breathe', range: 260, name: 'Jade Tortoise' },
  lavaGolem: { asset: 'lava-golem.glb', motion: 'breathe', range: 320, name: 'Lava Golem' },
  mountainApe: { asset: 'mountain-ape.glb', motion: 'breathe', range: 260, name: 'Silverback Titan Ape' },
  kilnTitan: { asset: 'kiln-titan.glb', motion: 'breathe', range: 300, name: 'Bronze Kiln Titan' },
  furnaceWarden: { asset: 'furnace-warden.glb', motion: 'breathe', range: 280, name: 'Furnace Warden' },
  oathGuardian: { asset: 'oath-guardian.glb', motion: 'breathe', range: 220, name: 'Oathbound Guardian' },
  jadeMonitor: { asset: 'jade-monitor.glb', motion: 'breathe', range: 220, name: 'Jade Monitor' },
  rootFiend: { asset: 'root-fiend.glb', motion: 'breathe', range: 260, name: 'Root Fiend' },
  briarMatriarch: { asset: 'briar-matriarch.glb', motion: 'breathe', range: 300, name: 'Briar Matriarch' },
  crimsonConstruct: { asset: 'crimson-construct.glb', motion: 'breathe', range: 260, name: 'Crimson Construct' },
  skyBeast: { asset: 'sky-beast.glb', motion: 'breathe', range: 220, name: 'Auspicious Sky Beast' },
  thunderSaint: { asset: 'thunder-saint.glb', motion: 'breathe', range: 300, name: 'Thunder Dragon Saint' },
  frostPup: { asset: 'frost-pup.glb', motion: 'breathe', range: 90, name: 'Frost Spirit Wolf' },
  spiritCrane: { asset: 'spirit-crane.glb', motion: 'breathe', range: 90, name: 'Celestial Crane' },
  flameLizard: { asset: 'flame-lizard.glb', motion: 'breathe', range: 90, name: 'Volcanic Lizard' },
  talismanGolem: { asset: 'talisman-golem.glb', motion: 'breathe', range: 110, name: 'Talisman Golem' },
  tombKing: { asset: 'tomb-king.glb', motion: 'breathe', range: 260, name: 'Tomb Emperor' },
  celestialArbiter: { asset: 'celestial-arbiter.glb', motion: 'breathe', range: 260, name: 'Celestial Arbiter' },
  flameDragon: { asset: 'flame-dragon.glb', motion: 'serpent', range: 620, name: 'Magma Drake Lord' },
  stormDragon: { asset: 'storm-dragon.glb', motion: 'serpent', range: 620, name: 'Storm Dragon' },
  voidRoc: { asset: 'void-roc.glb', motion: 'wings', range: 520, name: 'Void Roc' },
};
const HALL: Model = { asset: 'hall.glb', motion: 'still', range: 250 };
const LANGYA: Model = { asset: 'langya.glb', motion: 'still', range: 900, exposure: 0.62 };
const LABEL_RANGE = 46;

const modelOf = (s: PlacedStructure): Model | null =>
  s.creature ? CREATURE_MODELS[s.creature] : s.kind === 'langya' ? LANGYA : s.kind === 'hall' && s.n === 2 ? HALL : null;

interface Loaded { parts: { geometry: BufferGeometry; material: MeshStandardMaterial }[]; users: number }
interface Placement { s: PlacedStructure; model: Model; object: Group | null; label: Sprite | null; wanted: boolean }

/** Detailed sculpts and scanned buildings. Each model downloads when the player first comes near and is freed after leaving. */
export class Monuments implements TileLayer {
  readonly group = new Group();
  private readonly tiles = new Map<number, Placement[]>();
  private readonly loaded = new Map<AssetName, Promise<Loaded>>();

  constructor(
    private readonly environment: Texture,
    private readonly architecture: Architecture,
    private readonly load: (name: AssetName) => Promise<Object3D>,
    private readonly compile: (object: Object3D) => Promise<unknown>,
  ) {}

  addTile(tile: StreamedTile): void {
    const key = tileKey(tile.tx, tile.tz);
    if (this.tiles.has(key)) return;
    const placements = tile.structures.flatMap((s): Placement[] => {
      const model = modelOf(s);
      return model ? [{ s, model, object: null, label: null, wanted: false }] : [];
    });
    if (placements.length > 0) this.tiles.set(key, placements);
  }

  removeTile(key: number): void {
    for (const p of this.tiles.get(key) ?? []) this.drop(p);
    this.tiles.delete(key);
  }

  update(time: number, eye: Vector3): void {
    for (const placements of this.tiles.values())
      for (const p of placements) {
        const d = Math.hypot(p.s.x - eye.x, p.s.z - eye.z);
        if (!p.wanted && d < p.model.range) void this.show(p);
        else if (p.wanted && d > p.model.range * 1.2) this.drop(p);
        if (!p.object) continue;
        if (p.label) p.label.visible = d < LABEL_RANGE;
        if (p.model.motion !== 'serpent' && p.model.motion !== 'wings') continue;
        const a = time * 0.11 + p.s.x;
        p.object.position.set(p.s.x + Math.cos(a) * 16, p.s.y + Math.sin(time * 0.4) * 2.4, p.s.z + Math.sin(a) * 16);
        p.object.rotation.set(0, p.s.rot + Math.sin(time * 0.17) * 0.7, Math.sin(time * 0.23) * 0.06);
      }
  }

  private async show(p: Placement): Promise<void> {
    p.wanted = true;
    let model: Loaded;
    try {
      model = await this.acquire(p.model);
    } catch (error) {
      console.error('Monument failed to load', p.model.asset, error);
      return;
    }
    if (!p.wanted || p.object) {
      this.release(p.model.asset, model);
      return;
    }
    const { s } = p;
    const object = new Group();
    for (const { geometry, material } of model.parts) {
      const mesh = new Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      object.add(mesh);
    }
    if (s.creature) object.scale.setScalar(s.n);
    object.position.set(s.x, s.y, s.z);
    object.rotation.y = s.rot;
    if (p.model.name && !CREATURES[s.creature!].flying) {
      p.label = createLabel(p.model.name, `Lv.${CREATURES[s.creature!].level}`);
      p.label.position.y = 1 + 0.55 / s.n;
      p.label.scale.divideScalar(s.n);
      p.label.visible = false;
      object.add(p.label);
    }
    p.object = object;
    this.group.add(object);
    this.architecture.setStandIn(s, false);
  }

  private drop(p: Placement): void {
    p.wanted = false;
    if (!p.object) return;
    this.group.remove(p.object);
    p.label?.material.map?.dispose();
    p.label?.material.dispose();
    p.object = p.label = null;
    this.architecture.setStandIn(p.s, true);
    void this.loaded.get(p.model.asset)?.then((m) => this.release(p.model.asset, m));
  }

  private async acquire(model: Model): Promise<Loaded> {
    let entry = this.loaded.get(model.asset);
    if (!entry) {
      entry = this.prepare(model);
      this.loaded.set(model.asset, entry);
      entry.catch(() => this.loaded.delete(model.asset));
    }
    const loaded = await entry;
    loaded.users++;
    return loaded;
  }

  private release(asset: AssetName, model: Loaded): void {
    if (--model.users > 0) return;
    this.loaded.delete(asset);
    for (const { geometry, material } of model.parts) {
      geometry.dispose();
      for (const map of [material.map, material.normalMap, material.roughnessMap, material.metalnessMap, material.aoMap, material.emissiveMap]) map?.dispose();
      material.dispose();
    }
  }

  private async prepare({ asset, motion, exposure = 1 }: Model): Promise<Loaded> {
    const scene = await this.load(asset);
    scene.updateMatrixWorld(true);
    const parts: Loaded['parts'] = [];
    scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const material = o.material as MeshStandardMaterial;
      material.envMap = this.environment;
      material.envMapIntensity = 0.8;
      material.color.multiplyScalar(exposure);
      if (material.map) material.map.anisotropy = 4;
      if (motion !== 'still') animateSculpt(material, motion);
      const geometry = (o.geometry as BufferGeometry).clone();
      // Quantised positions cannot hold values beyond one unit, so they are widened before the node scale is baked in.
      const { position } = geometry.attributes;
      const wide = new Float32BufferAttribute(position!.count * 3, 3);
      for (let i = 0; i < position!.count; i++) wide.setXYZ(i, position!.getX(i), position!.getY(i), position!.getZ(i));
      geometry.setAttribute('position', wide);
      if (o instanceof SkinnedMesh) {
        // Beasts that can also be ridden carry their node transform in the skin; at rest every bone holds the same one.
        geometry.applyMatrix4(o.skeleton.boneInverses[0]!.clone().premultiply(o.skeleton.bones[0]!.matrixWorld));
        geometry.deleteAttribute('skinIndex').deleteAttribute('skinWeight');
      } else geometry.applyMatrix4(o.matrixWorld);
      geometry.computeBoundingSphere();
      if (motion !== 'still') geometry.boundingSphere!.radius *= 1.25;
      parts.push({ geometry, material });
    });
    const probe = new Group();
    for (const { geometry, material } of parts) probe.add(new Mesh(geometry, material));
    await this.compile(probe);
    return { parts, users: 0 };
  }
}

/** Idle life in the vertex shader; the sculpts have no skeleton and are one unit tall. */
export function animateSculpt(material: MeshStandardMaterial, motion: Exclude<Motion, 'still'>): void {
  const code = {
    breathe: `
      float breath = sin( uTime * 1.5 );
      transformed.xz *= 1.0 + 0.008 * breath * smoothstep( 0.2, 0.55, transformed.y );
      transformed.y *= 1.0 + 0.005 * breath;
      transformed.x += sin( uTime * 0.7 ) * 0.008 * transformed.y * transformed.y;`,
    serpent: `
      transformed.z += sin( uTime * 1.6 - transformed.y * 7.0 ) * 0.045;
      transformed.x += sin( uTime * 1.1 - transformed.y * 5.0 ) * 0.022;`,
    wings: `
      float span = max( abs( transformed.x ) - 0.12, 0.0 );
      transformed.y += sin( uTime * 2.6 - span * 1.6 ) * span * 0.42;`,
  }[motion];
  material.onBeforeCompile = (s) => {
    s.uniforms.uTime = sharedUniforms.uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>${code}`);
  };
  material.customProgramCacheKey = () => motion;
}

function createLabel(name: string, level: string): Sprite {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = '600 44px "Segoe UI", Roboto, sans-serif';
  const gap = 16;
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(level).width + gap + ctx.measureText(name).width) + 2 * gap;
  canvas.height = 96;
  // Resizing a canvas resets its context.
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgb(20 12 8 / 0.85)';
  ctx.lineJoin = 'round';
  let x = gap;
  for (const [text, colour] of [[level, '#ffd76a'], [name, '#ffb09a']] as const) {
    ctx.strokeText(text, x, 48);
    ctx.fillStyle = colour;
    ctx.fillText(text, x, 48);
    x += ctx.measureText(text).width + gap;
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.minFilter = LinearFilter;
  map.generateMipmaps = false;
  const label = new Sprite(new SpriteMaterial({ map, depthWrite: false, fog: false, toneMapped: false }));
  label.scale.set(canvas.width / 150, canvas.height / 150, 1);
  label.renderOrder = 70;
  return label;
}
