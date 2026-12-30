import sharp from 'sharp';
import { runnerImport } from 'vite';
import { out } from './lib.mjs';

/** Pre-renders the 10 km world map from the same terrain code the game streams. */
const load = async (path) => (await runnerImport(new URL(`../src/shared/${path}`, import.meta.url).pathname)).module;
const { HALF_WORLD, TILE_CELLS, TILE_ROW, TILE_SIZE } = await load('config.ts');
const { generateTile } = await load('terrain.ts');

const TILES = (HALF_WORLD * 2) / TILE_SIZE;
const PER_TILE = 16;
const SKIP = TILE_CELLS / PER_TILE;
const W = TILES * PER_TILE;
const px = Buffer.alloc(W * W * 3);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

for (let tz = 0; tz < TILES; tz++)
  for (let tx = 0; tx < TILES; tx++) {
    const t = generateTile(tx - TILES / 2, tz - TILES / 2, 2);
    for (let j = 0; j < PER_TILE; j++)
      for (let i = 0; i < PER_TILE; i++) {
        const [gi, gj] = [i * SKIP, j * SKIP];
        const h = t.heights[gj * TILE_ROW + gi];
        const s = (gj * TILE_CELLS + gi) * 4;
        const light = Math.min(1.4, Math.max(0.42, 0.98 - (t.surface[s] - 128 + (t.surface[s + 1] - 128)) / 210));
        let c = mix([150, 138, 112], [104, 128, 74], t.surface[s + 3] / 255);
        c = mix(c, [196, 186, 166], Math.min(1, Math.max(0, (h - 40) / 120))).map((v) => v * light);
        if (h < 0) c = mix([104, 152, 158], [58, 104, 128], Math.min(1, -h / 5));
        if (t.pathDistance[gj * TILE_ROW + gi] < 5.5) c = [240, 214, 158];
        px.set(c.map((v) => Math.min(255, Math.max(0, Math.round(v)))), ((tz * PER_TILE + j) * W + tx * PER_TILE + i) * 3);
      }
  }
const info = await sharp(px, { raw: { width: W, height: W, channels: 3 } }).webp({ quality: 74, effort: 6 }).toFile(out('world-map.webp'));
console.log('world-map.webp', `${(info.size / 1024).toFixed(0)} KB`);
