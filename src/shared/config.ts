/** Constants shared by the renderer, the simulation and (later) the Colyseus server. */
export const WORLD_SEED = 20461;
/** Edge length of one map in metres. */
export const WORLD_SIZE = 10240;
export const HALF_WORLD = WORLD_SIZE / 2;
export const GRID_STEP = 2;
/** Streaming unit: the world is generated, simulated and drawn in square tiles of this many cells. */
export const TILE_CELLS = 64;
export const TILE_SIZE = TILE_CELLS * GRID_STEP;
export const TILE_ROW = TILE_CELLS + 1;
export const WATER_LEVEL = 0;
export const PLAY_HALF = 5000;

export const TICK_RATE = 60;
export const TICK_DT = 1 / TICK_RATE;

export const tileOf = (v: number): number => Math.floor(v / TILE_SIZE);
export const tileKey = (tx: number, tz: number): number => (tz + 512) * 1024 + tx + 512;
