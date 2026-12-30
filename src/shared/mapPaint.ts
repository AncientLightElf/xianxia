import type { Biome } from './islands';
import { clamp, lerp } from './math';

type Rgb = readonly [number, number, number];
const LAND: Record<Biome, readonly [bare: Rgb, lush: Rgb]> = {
  meadow: [[150, 146, 100], [98, 122, 62]],
  snow: [[214, 222, 226], [186, 200, 198]],
  ash: [[92, 80, 80], [104, 92, 78]],
  desert: [[214, 178, 112], [190, 164, 100]],
  autumn: [[168, 128, 78], [176, 122, 56]],
  blossom: [[196, 160, 150], [192, 142, 142]],
  tropic: [[142, 146, 84], [72, 116, 58]],
};
const HIGH: Record<Biome, Rgb> = {
  meadow: [186, 176, 152], snow: [250, 252, 255], ash: [58, 50, 54], desert: [168, 98, 60], autumn: [178, 152, 122], blossom: [198, 178, 170], tropic: [160, 158, 124],
};
const BEACH: Rgb = [232, 214, 162];
const SHELF: Rgb = [122, 182, 174];
/** Open water; the map panel uses the same colour so the picture has no visible edge. */
export const SEA: Rgb = [54, 112, 122];

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Cartographic colour of one ground sample, shared by the world map and the minimap. */
export function mapColor(biome: Biome, height: number, grass: number, path: number, slopeSum: number): Rgb {
  if (height < 0) return mix(SHELF, SEA, clamp(-height / 15, 0, 1) ** 0.6);
  if (path > 0.35) return [244, 224, 176];
  const light = clamp(0.98 - slopeSum / 210, 0.42, 1.36);
  const [bare, lush] = LAND[biome];
  let c = mix(bare, lush, grass);
  c = mix(c, HIGH[biome], clamp((height - 34) / 110, 0, 1));
  if (biome !== 'snow' && biome !== 'ash') c = mix(BEACH, c, clamp((height - 0.8) / 1.6, 0, 1));
  return [c[0] * light, c[1] * light, c[2] * light];
}
