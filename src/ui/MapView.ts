import { GRID_STEP, HALF_WORLD, TILE_CELLS, TILE_ROW, TILE_SIZE, tileKey, tileOf, WORLD_SIZE } from '../shared/config';
import { ISLANDS, landAt } from '../shared/islands';
import { LANDMARKS, STRUCTURES } from '../shared/layout';
import { mapColor, SEA } from '../shared/mapPaint';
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
  const { biome } = landAt((tile.tx + 0.5) * TILE_SIZE, (tile.tz + 0.5) * TILE_SIZE).island;
  const image = ctx.createImageData(TILE_CELLS, TILE_CELLS);
  for (let j = 0, o = 0; j < TILE_CELLS; j++)
    for (let i = 0; i < TILE_CELLS; i++, o += 4) {
      const s = tile.surface;
      const [r, g, b] = mapColor(biome, tile.heights[j * TILE_ROW + i]!, s[o + 3]! / 255, s[o + 2]! / 255, s[o]! + s[o + 1]! - 256);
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
    if (s.kind === 'stoneLantern' || s.kind === 'golem' || s.kind === 'boat' || s.kind === 'creature') continue;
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

const ARROW = '<svg class="me" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2 16 17l-6-3.500L4 17Z"/></svg>';
/** Closest zoom, in CSS pixels per metre. */
const MAX_SCALE = 0.62;

export class MapView {
  private readonly mini = document.querySelector<HTMLElement>('#mini-world')!;
  private readonly arrow = document.querySelector<HTMLElement>('#mini-arrow')!;
  private readonly guide = document.querySelector<HTMLElement>('#mini-guide')!;
  private readonly frame = document.querySelector<HTMLElement>('#big-map')!;
  private readonly sheet = document.createElement('div');
  private readonly marker: HTMLElement;
  private readonly pins = new Map<string, HTMLElement>();
  private readonly isles = new Map<string, HTMLElement>();
  private readonly patches = new Map<number, HTMLCanvasElement>();
  private readonly miniScale: number;
  /** World point at the centre of the open map, and its zoom. */
  private readonly centre = { x: 0, z: 0 };
  private scale = 0.1;
  private readonly me = { x: 0, z: 0 };
  private readonly touches = new Map<number, { x: number; y: number }>();

  constructor(private readonly tiles: ReadonlyMap<number, TerrainTile>, image: string) {
    this.miniScale = (document.querySelector<HTMLElement>('#minimap')!.clientWidth || 104) / MINI_SPAN;
    document.querySelector<HTMLElement>('#panel-map')!.style.setProperty('--sea', SEA.join(' '));
    this.sheet.append(Object.assign(new Image(), { src: image, alt: '', loading: 'lazy', decoding: 'async' }));
    for (const i of ISLANDS) if (i.label) this.isles.set(i.id, this.mark('isle', ...i.label));
    for (const l of LANDMARKS) this.pins.set(l.id, this.mark(Math.hypot(l.x, l.z) < 600 ? 'pin minor' : 'pin', l.x, l.z));
    this.sheet.insertAdjacentHTML('beforeend', ARROW);
    this.marker = this.sheet.lastElementChild as HTMLElement;
    this.frame.append(this.sheet);
    this.bindGestures();
    document.querySelector('#map-locate')!.addEventListener('click', () => {
      this.scale = Math.max(this.scale, 0.3);
      Object.assign(this.centre, this.me);
      this.layout();
    });
  }

  private mark(className: string, x: number, z: number): HTMLElement {
    const el = Object.assign(document.createElement('span'), { className });
    this.place(el, x, z);
    this.sheet.append(el);
    return el;
  }

  private place(el: HTMLElement, x: number, z: number): void {
    el.style.left = `${((x + HALF_WORLD) / WORLD_SIZE) * 100}%`;
    el.style.top = `${((z + HALF_WORLD) / WORLD_SIZE) * 100}%`;
  }

  setDiscovered(found: ReadonlySet<string>): void {
    for (const [id, pin] of this.pins) {
      const known = found.has(id);
      pin.classList.toggle('found', known);
      pin.textContent = known || pin.classList.contains('minor') ? '' : '?';
      if (known) pin.append(Object.assign(document.createElement('b'), { textContent: t(id as TextKey) }));
    }
    for (const [id, label] of this.isles) label.textContent = t(id as TextKey);
  }

  /** Fits the archipelago to the longer screen edge, looking at the player. */
  open(s: { x: number; z: number }): void {
    const { clientWidth: w, clientHeight: h } = this.frame;
    this.scale = Math.max(w, h) / WORLD_SIZE;
    this.centre.x = s.x;
    this.centre.z = s.z;
    this.layout();
  }

  private layout(): void {
    const { clientWidth: w, clientHeight: h } = this.frame;
    this.scale = clamp(this.scale, Math.min(w, h) / WORLD_SIZE, MAX_SCALE);
    const keep = (v: number, view: number): number => {
      const room = Math.max(0, HALF_WORLD - view / this.scale / 2);
      return clamp(v, -room, room);
    };
    this.centre.x = keep(this.centre.x, w);
    this.centre.z = keep(this.centre.z, h);
    const size = WORLD_SIZE * this.scale;
    this.sheet.style.cssText = `width:${size}px;height:${size}px;left:${w / 2 - (this.centre.x + HALF_WORLD) * this.scale}px;top:${h / 2 - (this.centre.z + HALF_WORLD) * this.scale}px`;
    this.sheet.classList.toggle('far', this.scale < 0.16);
  }

  private zoom(factor: number, clientX: number, clientY: number): void {
    const r = this.frame.getBoundingClientRect();
    const [dx, dy] = [clientX - r.left - r.width / 2, clientY - r.top - r.height / 2];
    const before = this.scale;
    this.scale = clamp(before * factor, Math.min(r.width, r.height) / WORLD_SIZE, MAX_SCALE);
    this.centre.x += dx / before - dx / this.scale;
    this.centre.z += dy / before - dy / this.scale;
    this.layout();
  }

  private bindGestures(): void {
    const el = this.frame;
    el.addEventListener('pointerdown', (e) => {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // The pointer is already gone; its end event clears it.
      }
    });
    el.addEventListener('pointermove', (e) => {
      const last = this.touches.get(e.pointerId);
      if (!last) return;
      const other = [...this.touches].find(([id]) => id !== e.pointerId)?.[1];
      const share = this.touches.size;
      this.centre.x -= (e.clientX - last.x) / this.scale / share;
      this.centre.z -= (e.clientY - last.y) / this.scale / share;
      if (other) {
        const span = (p: { x: number; y: number }): number => Math.max(20, Math.hypot(p.x - other.x, p.y - other.y));
        this.zoom(span({ x: e.clientX, y: e.clientY }) / span(last), (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
      } else this.layout();
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(type, (e) => this.touches.delete(e.pointerId));
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(Math.exp(-e.deltaY * 0.0016), e.clientX, e.clientY);
    }, { passive: false });
    new ResizeObserver(() => el.clientWidth > 0 && this.layout()).observe(el);
  }

  update(s: CharacterState, target: { x: number; z: number } | null, bigVisible: boolean): void {
    const k = this.miniScale;
    this.me.x = s.x;
    this.me.z = s.z;
    this.refresh(tileOf(s.x), tileOf(s.z));
    this.mini.style.transform = `translate(${-s.x * k}px, ${-s.z * k}px)`;
    const heading = Math.PI - s.yaw;
    this.arrow.style.transform = `rotate(${heading}rad)`;
    this.guide.hidden = !target;
    if (target) this.guide.style.transform = `rotate(${wrapAngle(Math.atan2(target.x - s.x, -(target.z - s.z)))}rad)`;
    if (!bigVisible) return;
    this.place(this.marker, s.x, s.z);
    this.marker.style.transform = `rotate(${heading}rad)`;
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
      const size = TILE_SIZE * this.miniScale;
      canvas.style.cssText = `left:${tile.tx * size}px;top:${tile.tz * size}px;width:${size + 0.5}px;height:${size + 0.5}px`;
      this.mini.append(canvas);
      this.patches.set(key, canvas);
      return;
    }
  }
}
