import os from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import sharp from 'sharp';
import { runnerImport } from 'vite';

/** Pre-renders the world map from the same terrain code the game streams, one band of tiles per CPU core. */
const load = async (path) => (await runnerImport(new URL(`../src/shared/${path}`, import.meta.url).pathname)).module;
const { HALF_WORLD, TILE_CELLS, TILE_ROW, TILE_SIZE } = await load('config.ts');
const TILES = (HALF_WORLD * 2) / TILE_SIZE;
const PER_TILE = 32;
const W = TILES * PER_TILE;

if (isMainThread) {
  const { out } = await import('./lib.mjs');
  const count = Math.max(1, os.availableParallelism());
  const px = Buffer.alloc(W * W * 3);
  await Promise.all(Array.from({ length: count }, (_, k) => new Promise((resolve, reject) => {
    new Worker(new URL(import.meta.url), { workerData: { offset: k, count } })
      .on('message', ({ tz, row }) => px.set(row, tz * PER_TILE * W * 3))
      .on('error', reject)
      .on('exit', (code) => (code ? reject(new Error(`Map worker exited with ${code}`)) : resolve()));
  })));
  const info = await sharp(px, { raw: { width: W, height: W, channels: 3 } }).resize(2048).webp({ quality: 76, effort: 6 }).toFile(out('world-map.webp'));
  console.log('world-map.webp', `${(info.size / 1024).toFixed(0)} KB`);
} else {
  const { generateTile } = await load('terrain.ts');
  const { landAt } = await load('islands.ts');
  const { mapColor } = await load('mapPaint.ts');
  const skip = TILE_CELLS / PER_TILE;
  for (let tz = workerData.offset; tz < TILES; tz += workerData.count) {
    const row = new Uint8Array(PER_TILE * W * 3);
    for (let tx = 0; tx < TILES; tx++) {
      const t = generateTile(tx - TILES / 2, tz - TILES / 2, 2);
      const { biome } = landAt((tx - TILES / 2 + 0.5) * TILE_SIZE, (tz - TILES / 2 + 0.5) * TILE_SIZE).island;
      for (let j = 0; j < PER_TILE; j++)
        for (let i = 0; i < PER_TILE; i++) {
          const [gi, gj] = [i * skip, j * skip];
          const s = (gj * TILE_CELLS + gi) * 4;
          const road = t.pathDistance[gj * TILE_ROW + gi] < 5 ? 1 : 0;
          const c = mapColor(biome, t.heights[gj * TILE_ROW + gi], t.surface[s + 3] / 255, road, t.surface[s] + t.surface[s + 1] - 256);
          row.set(c.map((v) => Math.min(255, Math.max(0, Math.round(v)))), (j * W + tx * PER_TILE + i) * 3);
        }
    }
    parentPort.postMessage({ tz, row });
  }
}
