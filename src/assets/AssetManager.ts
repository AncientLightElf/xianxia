import { LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, Texture } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/** Approximate transfer sizes in KB, used to weight the loading bar. */
const MANIFEST = {
  'player.glb': 516, 'player-hd.glb': 1318, 'terrain-detail.webp': 93, 'noise.webp': 12, 'water-normal.webp': 15, 'architecture.webp': 74,
  'trees.glb': 418, 'horse.glb': 334, 'golem.glb': 33, 'crane.glb': 38, 'dragon.glb': 104,
  'hero-azure.glb': 1014, 'hero-crimson.glb': 1400, 'hero-shadow.glb': 1603, 'hero-wanderer.glb': 1713, 'hall.glb': 1306, 'langya.glb': 1238,
  'frost-wolf.glb': 617, 'cloud-lion.glb': 473, 'valley-spirit.glb': 502, 'stele-tortoise.glb': 483, 'lava-golem.glb': 362, 'tomb-king.glb': 453,
  'celestial-arbiter.glb': 500, 'flame-dragon.glb': 557, 'storm-dragon.glb': 516, 'void-roc.glb': 537,
} as const;
export type AssetName = keyof typeof MANIFEST;

const MAX_PARALLEL = 4;

/** Prioritised, deduplicated asset loading with byte-level progress and bounded concurrency. */
export class AssetManager {
  private readonly cache = new Map<AssetName, Promise<ArrayBuffer>>();
  private readonly queue: { priority: number; run: () => void }[] = [];
  private readonly received = new Map<AssetName, number>();
  private readonly gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  private active = 0;
  onProgress: (() => void) | null = null;

  constructor(private readonly base: string) {}

  url(name: string): string {
    return `${this.base}assets/${name}?v=${__ASSET_VERSION__}`;
  }

  /** Completed fraction of the given assets, weighted by size. */
  progress(names: readonly AssetName[]): number {
    let done = 0;
    let total = 0;
    for (const n of names) {
      total += MANIFEST[n];
      done += Math.min(this.received.get(n) ?? 0, MANIFEST[n]);
    }
    return total ? done / total : 1;
  }

  async model(name: AssetName, priority = 0): Promise<GLTF> {
    return this.gltf.parseAsync(await this.bytes(name, priority), '');
  }

  async image(name: AssetName, priority = 0, flipY = true): Promise<ImageBitmap> {
    const blob = new Blob([await this.bytes(name, priority)], { type: 'image/webp' });
    return createImageBitmap(blob, { imageOrientation: flipY ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  }

  /** Tiling data texture (linear, mipmapped). */
  async texture(name: AssetName, priority = 0, anisotropy = 4): Promise<Texture> {
    const t = new Texture(await this.image(name, priority));
    t.flipY = false;
    t.colorSpace = NoColorSpace;
    t.wrapS = t.wrapT = RepeatWrapping;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = anisotropy;
    t.needsUpdate = true;
    return t;
  }

  private bytes(name: AssetName, priority: number): Promise<ArrayBuffer> {
    let entry = this.cache.get(name);
    if (!entry) {
      entry = this.schedule(priority, () => this.download(name));
      this.cache.set(name, entry);
      // Decoded results live on the GPU; drop the raw bytes, and allow a retry after failure.
      entry.then(() => this.cache.delete(name), () => this.cache.delete(name));
    }
    return entry;
  }

  private schedule<T>(priority: number, task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        priority,
        run: () => {
          this.active++;
          task().then(resolve, reject).finally(() => {
            this.active--;
            this.pump();
          });
        },
      });
      this.queue.sort((a, b) => b.priority - a.priority);
      this.pump();
    });
  }

  private pump(): void {
    while (this.active < MAX_PARALLEL && this.queue.length) this.queue.shift()!.run();
  }

  private async download(name: AssetName, attempt = 0): Promise<ArrayBuffer> {
    try {
      const response = await fetch(this.url(name));
      if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
      if (!response.body) return await response.arrayBuffer();
      const reader = response.body.getReader();
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
        this.received.set(name, size / 1024);
        this.onProgress?.();
      }
      this.received.set(name, Infinity);
      this.onProgress?.();
      return await new Blob(chunks).arrayBuffer();
    } catch (error) {
      if (attempt >= 2) throw error;
      await new Promise((r) => setTimeout(r, 600 * 2 ** attempt));
      return this.download(name, attempt + 1);
    }
  }
}
