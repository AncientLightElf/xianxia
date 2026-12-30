import { generateWorldTile } from '../shared/collision';
import type { TileRequest } from './TileStreamer';
import { riverFlow } from './flow';

self.onmessage = (e: MessageEvent<TileRequest>) => {
  const { tx, tz, detail } = e.data;
  const tile = { ...generateWorldTile(tx, tz, detail), flow: riverFlow(tx, tz) };
  const transfer = [tile.heights.buffer, tile.surface.buffer, tile.pathDistance.buffer, ...Object.values(tile.scatter).map((a) => a.buffer)];
  self.postMessage(tile, { transfer: transfer as ArrayBuffer[] });
};
