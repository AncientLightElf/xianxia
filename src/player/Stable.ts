import type { Object3D, Texture } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AssetName } from '../assets/AssetManager';
import type { CharacterState, Stance } from '../shared/motor';
import { BeastView } from './BeastView';
import { HorseView } from './HorseView';
import { isSteed, STEEDS, type SteedId, type Travel } from './mounts';
import { RigidSteed } from './RigidSteed';
import type { Footing, Steed } from './Steed';
import { WyvernView } from './WyvernView';

/** Loads and drives the steeds of the current cultivator, and frees the ones left behind. */
export class Stable {
  private readonly steeds = new Map<SteedId, Steed>();
  private travel: Travel | null = null;

  constructor(
    private readonly environment: Texture,
    private readonly load: (name: AssetName) => Promise<GLTF>,
    private readonly compile: (object: Object3D) => Promise<unknown>,
    private readonly arrived: (steed: Steed) => void,
  ) {}

  get ground(): Steed | null {
    return this.steeds.get(this.travel?.ground as SteedId) ?? null;
  }

  /** Null while loading, or for good when the cultivator flies on a vessel. */
  get air(): Steed | null {
    return this.travel && isSteed(this.travel.air) ? this.steeds.get(this.travel.air) ?? null : null;
  }

  get water(): Steed | null {
    return this.steeds.get(this.travel?.water as SteedId) ?? null;
  }

  of(id: SteedId): Steed | null {
    return this.steeds.get(id) ?? null;
  }

  get all(): Steed[] {
    return [...this.steeds.values()];
  }

  carrying(stance: Stance, swimming = false): Steed | null {
    return stance === 'mounted' ? (swimming ? this.water : this.ground) : stance === 'flying' ? this.air : null;
  }

  async outfit(travel: Travel): Promise<void> {
    const same = (a: Travel, b: Travel): boolean => a.ground === b.ground && a.air === b.air && (a.water ?? null) === (b.water ?? null);
    if (this.travel && same(travel, this.travel)) return;
    this.travel = travel;
    const wanted = new Set<SteedId>([travel.ground, travel.water, isSteed(travel.air) ? travel.air : null].filter((id) => id !== null && id !== undefined));
    for (const [id, steed] of this.steeds) if (!wanted.has(id)) {
      steed.dispose();
      this.steeds.delete(id);
    }
    await Promise.all([...wanted].filter((id) => !this.steeds.has(id)).map(async (id) => {
      const steed = this.build(id, await this.load(STEEDS[id].asset));
      await this.compile(steed.root);
      if (this.travel !== travel || this.steeds.has(id)) {
        steed.dispose();
        return;
      }
      this.steeds.set(id, steed);
      this.arrived(steed);
    }));
  }

  update(s: CharacterState, dt: number, footing: Footing): void {
    const carrier = this.carrying(s.stance, s.swimming);
    for (const steed of this.steeds.values()) steed.update(s, dt, footing, steed !== carrier ? 'none' : s.stance === 'flying' ? 'air' : 'ground');
  }

  hide(): void {
    for (const steed of this.steeds.values()) steed.root.visible = false;
  }

  private build(id: SteedId, gltf: GLTF): Steed {
    if (id === 'horse') return new HorseView(gltf);
    if (id === 'wraith') return new WyvernView(gltf);
    if (STEEDS[id].motion) return new RigidSteed(gltf, STEEDS[id], this.environment);
    return new BeastView(gltf, STEEDS[id], this.environment);
  }
}
