import { GRID_STEP, HALF_WORLD, TILE_CELLS, TILE_ROW, TILE_SIZE, tileKey, tileOf, WORLD_SIZE } from '../shared/config';
import { LANDMARKS, STRUCTURES } from '../shared/layout';
import { clamp, wrapAngle } from '../shared/math';
import type { CharacterState } from '../shared/motor';
import type { TerrainTile } from '../shared/terrain';
import { t, type TextKey } from './i18n';

const MINI_SPAN = 210;
const REACH = 1;

/** Relief of one tile at 2 m per pixel, painted from the same data the ground is built from. */
function paint(tile: TerrainTile): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE_CELLS;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(TILE_CELLS, TILE_CELLS);
  for (let j = 0, o = 0; j < TILE_CELLS; j++)
    for (let i = 0; i < TILE_CELLS; i++, o += 4) {
      const h = tile.heights[j * TILE_ROW + i]!;
      const s = tile.surface;
      const light = clamp(0.95 - (s[o]! + s[o + 1]! - 256) / 230, 0.35, 1.4);
      const grass = s[o + 3]! / 255;
      let r = (112 + h * 0.35 - grass * 30) * light;
      let g = (110 + h * 0.3 + grass * 4) * light;
      let b = (94 + h * 0.42 - grass * 40) * light;
      if (h < 0) [r, g, b] = [64 + h * 3, 112 + h * 4, 134 + h * 4];
      else if (s[o + 2]! > 90) [r, g, b] = [220, 192, 140];
      image.data[o] = r;
      image.data[o + 1] = g;
      image.data[o + 2] = b;
      image.data[o + 3] = 255;
    }
  ctx.putImageData(image, 0, 0);
  ctx.fillStyle = '#7d2f26';
  ctx.strokeStyle = '#f3dfb6';
  ctx.lineWidth = 0.7;
  ctx.scale(1 / GRID_STEP, 1 / GRID_STEP);
  for (const s of STRUCTURES) {
    if (s.kind === 'stoneLantern' || s.kind === 'golem' || s.kind === 'boat') continue;
    const [x, z] = [s.x - tile.tx * TILE_SIZE, s.z - tile.tz * TILE_SIZE];
    if (Math.min(x, z) < -30 || Math.max(x, z) > TILE_SIZE + 30) continue;
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(-s.rot);
    ctx.fillRect(-s.w / 2, -s.d / 2, s.w, s.d);
    ctx.strokeRect(-s.w / 2, -s.d / 2, s.w, s.d);
    ctx.restore();
  }
  return canvas;
}

export class MapView {
  private readonly mini = document.querySelector<HTMLElement>('#mini-world')!;
  private readonly arrow = document.querySelector<HTMLElement>('#mini-arrow')!;
  private readonly guide = document.querySelector<HTMLElement>('#mini-guide')!;
  private readonly large = document.querySelector<HTMLElement>('#big-map')!;
  private readonly marker = document.createElement('i');
  private readonly pins = new Map<string, HTMLElement>();
  private readonly patches = new Map<number, HTMLCanvasElement>();
  private readonly scale: number;

  constructor(private readonly tiles: ReadonlyMap<number, TerrainTile>, image: string) {
    this.scale = (document.querySelector<HTMLElement>('#minimap')!.clientWidth || 110) / MINI_SPAN;
    const picture = Object.assign(new Image(), { src: image, alt: '', loading: 'lazy', decoding: 'async' });
    this.large.append(picture);
    for (const l of LANDMARKS) {
      const pin = document.createElement('span');
      pin.className = Math.hypot(l.x, l.z) < 600 ? 'pin small' : 'pin';
      this.place(pin, l.x, l.z);
      this.large.append(pin);
      this.pins.set(l.id, pin);
    }
    this.marker.className = 'me';
    this.large.append(this.marker);
  }

  private place(el: HTMLElement, x: number, z: number): void {
    el.style.left = `${((x + HALF_WORLD) / WORLD_SIZE) * 100}%`;
    el.style.top = `${((z + HALF_WORLD) / WORLD_SIZE) * 100}%`;
  }

  setDiscovered(found: ReadonlySet<string>): void {
    for (const [id, pin] of this.pins) {
      const known = found.has(id);
      pin.classList.toggle('found', known);
      pin.title = known ? t(id as TextKey) : t('unknown');
      pin.textContent = pin.classList.contains('small') ? '' : known ? t(id as TextKey) : '?';
    }
  }

  update(s: CharacterState, target: { x: number; z: number } | null, bigVisible: boolean): void {
    const k = this.scale;
    this.refresh(tileOf(s.x), tileOf(s.z));
    this.mini.style.transform = `translate(${-s.x * k}px, ${-s.z * k}px)`;
    const heading = Math.PI - s.yaw;
    this.arrow.style.transform = `rotate(${heading}rad)`;
    this.guide.hidden = !target;
    if (target) this.guide.style.transform = `rotate(${wrapAngle(Math.atan2(target.x - s.x, -(target.z - s.z)))}rad)`;
    if (!bigVisible) return;
    this.place(this.marker, s.x, s.z);
    this.marker.style.transform = `translate(-50%, -50%) rotate(${heading}rad)`;
  }

  /** Keeps a 3x3 block of painted tiles under the minimap, adding at most one per frame. */
  private refresh(cx: number, cz: number): void {
    const keep = new Set<number>();
    for (let z = cz - REACH; z <= cz + REACH; z++) for (let x = cx - REACH; x <= cx + REACH; x++) keep.add(tileKey(x, z));
    for (const [key, canvas] of this.patches) if (!keep.has(key)) {
      canvas.remove();
      this.patches.delete(key);
    }
    if (this.patches.size === keep.size) return;
    for (const key of keep) {
      const tile = this.tiles.get(key);
      if (!tile || this.patches.has(key)) continue;
      const canvas = paint(tile);
      const size = TILE_SIZE * this.scale;
      canvas.style.cssText = `left:${tile.tx * size}px;top:${tile.tz * size}px;width:${size + 0.5}px;height:${size + 0.5}px`;
      this.mini.append(canvas);
      this.patches.set(key, canvas);
      return;
    }
  }
}
