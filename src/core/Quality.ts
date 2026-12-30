export type Tier = 'low' | 'medium' | 'high' | 'ultra';
export type QualityMode = 'auto' | Tier;
export const TIERS: readonly Tier[] = ['low', 'medium', 'high', 'ultra'];

export interface QualityPreset {
  /** Radius of world kept in memory and drawn. */
  viewDistance: number;
  maxPixelRatio: number;
  /** Shadow map size; 0 replaces the map with a blob shadow. */
  shadowMap: number;
  shadowRange: number;
  grass: number;
  grassExtent: number;
  treeMesh: number;
  treeFar: number;
  rocks: number;
  reflection: number;
  /** Frames between mirror updates. */
  reflectionInterval: number;
  petals: number;
  terrainDetail: number;
  triplanar: boolean;
  /** Streams in the high-detail hero once the player is in the world. */
  heroHd: boolean;
}

export const PRESETS: Record<Tier, QualityPreset> = {
  low: { viewDistance: 420, maxPixelRatio: 1, shadowMap: 0, shadowRange: 0, grass: 2600, grassExtent: 26, treeMesh: 34, treeFar: 320, rocks: 110, reflection: 0, reflectionInterval: 1, petals: 40, terrainDetail: 0.8, triplanar: false, heroHd: false },
  medium: { viewDistance: 560, maxPixelRatio: 1.6, shadowMap: 1024, shadowRange: 26, grass: 7000, grassExtent: 40, treeMesh: 52, treeFar: 430, rocks: 160, reflection: 384, reflectionInterval: 2, petals: 90, terrainDetail: 1, triplanar: true, heroHd: true },
  high: { viewDistance: 720, maxPixelRatio: 2, shadowMap: 2048, shadowRange: 36, grass: 17000, grassExtent: 52, treeMesh: 78, treeFar: 560, rocks: 220, reflection: 512, reflectionInterval: 1, petals: 160, terrainDetail: 1.15, triplanar: true, heroHd: true },
  ultra: { viewDistance: 900, maxPixelRatio: 2, shadowMap: 2048, shadowRange: 42, grass: 26000, grassExtent: 60, treeMesh: 105, treeFar: 720, rocks: 300, reflection: 1024, reflectionInterval: 1, petals: 240, terrainDetail: 1.3, triplanar: true, heroHd: true },
};

export function detectTier(gl: WebGL2RenderingContext): Tier {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).toLowerCase();
  const mobile = matchMedia('(pointer: coarse)').matches || /android|iphone|ipad/i.test(navigator.userAgent);
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 4;
  const cores = navigator.hardwareConcurrency || 4;
  if (/swiftshader|llvmpipe|software|basic render/.test(gpu)) return 'low';
  if (mobile) {
    if (/adreno \(tm\) (7[3-9]|8)\d|apple|mali-g7[1-9]\d|mali-g(72|92)\d|immortalis|xclipse/.test(gpu) && cores >= 6) return 'high';
    return memory <= 3 || /adreno \(tm\) [2-5]\d\d|mali-(t|g3|g5[12]\b)|powervr/.test(gpu) ? 'low' : 'medium';
  }
  if (/rtx|radeon rx|radeon pro|apple m\d|arc\b/.test(gpu)) return 'ultra';
  return /intel|uhd|iris|vega/.test(gpu) || cores <= 4 ? 'medium' : 'high';
}

const MIN_SCALE = 0.6;
const WINDOW = 1000;

/**
 * Holds the frame-rate target by trading resolution first and scene tier second. It recovers resolution when there is
 * sustained headroom but never climbs tiers by itself, which would oscillate.
 */
export class AdaptiveQuality {
  mode: QualityMode;
  tier: Tier;
  scale = 1;
  targetFps = 60;
  onChange: (() => void) | null = null;
  private elapsed = 0;
  private frames = 0;
  private slow = 0;
  private fast = 0;
  private grace = 3;

  constructor(private readonly detected: Tier, mode: QualityMode) {
    this.mode = mode;
    this.tier = mode === 'auto' ? detected : mode;
  }

  get preset(): QualityPreset {
    return PRESETS[this.tier];
  }

  setMode(mode: QualityMode): void {
    this.mode = mode;
    this.tier = mode === 'auto' ? this.detected : mode;
    this.scale = 1;
    this.settle();
    this.onChange?.();
  }

  /** Ignores measurements for a few windows, e.g. while shaders compile or assets upload. */
  settle(windows = 3): void {
    this.grace = windows;
    this.elapsed = this.frames = this.slow = this.fast = 0;
  }

  sample(frameMs: number): void {
    if (frameMs > 400) return this.settle(1);
    this.elapsed += frameMs;
    this.frames++;
    if (this.elapsed < WINDOW) return;
    const fps = (this.frames * 1000) / this.elapsed;
    this.elapsed = this.frames = 0;
    if (this.grace > 0) {
      this.grace--;
      return;
    }
    this.slow = fps < this.targetFps * 0.84 ? this.slow + 1 : 0;
    this.fast = fps > this.targetFps * 0.96 ? this.fast + 1 : 0;

    if (this.slow >= 2) {
      this.slow = 0;
      const index = TIERS.indexOf(this.tier);
      if (this.scale > MIN_SCALE + 0.01) this.scale = Math.max(MIN_SCALE, this.scale - 0.12);
      else if (this.mode === 'auto' && index > 0) {
        this.tier = TIERS[index - 1]!;
        this.scale = 0.85;
        this.grace = 2;
      } else return;
      this.onChange?.();
    } else if (this.fast >= 8 && this.scale < 1) {
      this.fast = 0;
      this.scale = Math.min(1, this.scale + 0.08);
      this.onChange?.();
    }
  }
}
