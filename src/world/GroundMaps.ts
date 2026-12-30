import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat, RepeatWrapping, RGBAFormat, UnsignedByteType, Vector2, type PixelFormat, type TextureDataType, type WebGLRenderer } from 'three';
import { GRID_STEP, TILE_CELLS, TILE_ROW, TILE_SIZE } from '../shared/config';
import { FLOW_CELLS } from './flow';
import type { StreamedTile, TileLayer } from './TileStreamer';

const TILES = 16;
/** Metres covered before the maps wrap around; must exceed twice the largest view radius. */
export const WINDOW = TILES * TILE_SIZE;
const SIZE = TILES * TILE_CELLS;
const FLOW_SIZE = TILES * FLOW_CELLS;

/** World XZ to window UV, sampling exactly at texel centres. */
export const TERRAIN_UV_GLSL = /* glsl */ `
vec2 terrainUv( vec2 xz ) { return ( xz / ${GRID_STEP.toFixed(1)} + 0.5 ) / ${SIZE.toFixed(1)}; }
vec2 biomeOf( vec4 flow ) { return flow.ba * 2.00787 - 1.0; }
vec2 flowUv( vec2 xz ) { return ( xz / ${(TILE_SIZE / FLOW_CELLS).toFixed(1)} + 0.5 ) / ${FLOW_SIZE.toFixed(1)}; }`;

type Texels = Uint16Array<ArrayBuffer> | Uint8Array<ArrayBuffer>;

function texture(data: Texels, size: number, format: PixelFormat, type: TextureDataType): DataTexture {
  const t = new DataTexture(data, size, size, format, type);
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

const slot = (t: number): number => ((t % TILES) + TILES) % TILES;

/**
 * Elevation, surface and flow around the player in fixed-size textures addressed modulo the window. A new tile overwrites the
 * texels of the one that scrolled out on the far side, so streaming never reallocates GPU memory.
 */
export class GroundMaps implements TileLayer {
  readonly height = texture(new Uint16Array(SIZE * SIZE).fill(DataUtils.toHalfFloat(12)), SIZE, RedFormat, HalfFloatType);
  readonly surface = texture(new Uint8Array(SIZE * SIZE * 4).fill(128), SIZE, RGBAFormat, UnsignedByteType);
  readonly flow = texture(new Uint8Array(FLOW_SIZE * FLOW_SIZE * 4).fill(127), FLOW_SIZE, RGBAFormat, UnsignedByteType);
  private readonly heightPatch = texture(new Uint16Array(TILE_CELLS * TILE_CELLS), TILE_CELLS, RedFormat, HalfFloatType);
  private readonly surfacePatch = texture(new Uint8Array(TILE_CELLS * TILE_CELLS * 4), TILE_CELLS, RGBAFormat, UnsignedByteType);
  private readonly flowPatch = texture(new Uint8Array(FLOW_CELLS * FLOW_CELLS * 4), FLOW_CELLS, RGBAFormat, UnsignedByteType);
  private readonly at = new Vector2();

  constructor(private readonly renderer: WebGLRenderer) {
    for (const t of [this.height, this.surface, this.flow]) {
      renderer.initTexture(t);
      // The CPU copy only exists to size the first upload.
      t.image.data = null as unknown as Uint8Array<ArrayBuffer>;
    }
  }

  addTile(tile: StreamedTile): void {
    const half = this.heightPatch.image.data as Uint16Array;
    for (let j = 0; j < TILE_CELLS; j++) for (let i = 0; i < TILE_CELLS; i++) half[j * TILE_CELLS + i] = DataUtils.toHalfFloat(tile.heights[j * TILE_ROW + i]!);
    this.surfacePatch.image.data = tile.surface as Uint8Array<ArrayBuffer>;
    this.flowPatch.image.data = tile.flow as Uint8Array<ArrayBuffer>;
    const [i, j] = [slot(tile.tx), slot(tile.tz)];
    this.renderer.copyTextureToTexture(this.heightPatch, this.height, null, this.at.set(i * TILE_CELLS, j * TILE_CELLS));
    this.renderer.copyTextureToTexture(this.surfacePatch, this.surface, null, this.at);
    this.renderer.copyTextureToTexture(this.flowPatch, this.flow, null, this.at.set(i * FLOW_CELLS, j * FLOW_CELLS));
  }

  removeTile(): void {}
}
