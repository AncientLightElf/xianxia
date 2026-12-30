import fs from 'node:fs/promises';
import sharp from 'sharp';
import { out, src } from './lib.mjs';

const hash = (x, y, s) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const mod = (a, n) => ((a % n) + n) % n;
const fade = (t) => t * t * (3 - 2 * t);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => fade(clamp((v - a) / (b - a)));

/** Value noise that tiles over [0,1) with `freq` cells. */
function noise(u, v, freq, seed, fv = freq) {
  const x = u * freq;
  const y = v * fv;
  const [xi, yi] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [fade(x - xi), fade(y - yi)];
  const g = (i, j) => hash(mod(xi + i, freq), mod(yi + j, fv), seed);
  return (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fy) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fy;
}
function fbm(u, v, freq, oct, seed) {
  let a = 0.5;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < oct; o++) {
    sum += a * noise(u, v, freq << o, seed + o);
    norm += a;
    a *= 0.5;
  }
  return sum / norm;
}
function worley(u, v, freq, seed) {
  const [x, y] = [u * freq, v * freq];
  const [xi, yi] = [Math.floor(x), Math.floor(y)];
  let [d1, d2] = [9, 9];
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const [cx, cy] = [mod(xi + i, freq), mod(yi + j, freq)];
      const d = Math.hypot(xi + i + hash(cx, cy, seed) - x, yi + j + hash(cx, cy, seed + 9) - y);
      if (d < d1) [d1, d2] = [d, d1];
      else if (d < d2) d2 = d;
    }
  return [d1, d2];
}

async function write(name, size, channels, fn, options = { quality: 82 }) {
  const [w, h] = Array.isArray(size) ? size : [size, size];
  const data = Buffer.alloc(w * h * channels);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = fn((x + 0.5) / w, (y + 0.5) / h, x, y);
      for (let k = 0; k < channels; k++) data[(y * w + x) * channels + k] = Math.round(clamp(c[k]) * 255);
    }
  const buf = await sharp(data, { raw: { width: w, height: h, channels } }).webp({ effort: 6, ...options }).toBuffer();
  await fs.writeFile(out(name), buf);
  console.log(name.padEnd(20), `${(buf.length / 1024).toFixed(0)} KB`);
}

async function luminance(file, size) {
  const { data } = await sharp(src(`textures/${file}`)).resize(size, size).greyscale().normalise({ lower: 1, upper: 99 }).raw().toBuffer({ resolveWithObject: true });
  return data;
}

/* R grass, G soil, B rock: luminance only, tinted per material in the terrain shader. */
{
  const S = 512;
  const grass = await luminance('grass.jpg', S);
  const dirt = await luminance('dirt_color.jpg', S);
  await write('terrain-detail.webp', S, 3, (u, v, x, y) => {
    const warp = fbm(u, v, 4, 4, 11) * 0.16;
    const [d1, d2] = worley(u + warp, v + warp * 0.6, 5, 21);
    const [e1, e2] = worley(u - warp * 0.5, v + warp, 13, 31);
    const cracks = smooth(0.0, 0.16, d2 - d1) * 0.65 + smooth(0.0, 0.2, e2 - e1) * 0.35;
    const strata = noise(u, v + warp * 0.5, 3, 41, 28);
    const grain = fbm(u, v, 24, 4, 51);
    const rock = (0.22 + 0.42 * fbm(u, v, 6, 5, 61) + 0.2 * strata + 0.3 * (grain - 0.5)) * (0.45 + 0.55 * cracks) * 1.5;
    return [grass[y * S + x] / 255, dirt[y * S + x] / 255, rock];
  }, { quality: 78, smartSubsample: true });
}

/* Three decorrelated tileable noises: clouds / mist / breakup. */
await write('noise.webp', 256, 3, (u, v) => {
  const w = fbm(u, v, 4, 3, 5) * 0.12;
  return [
    smooth(0.25, 0.78, fbm(u + w, v + w, 4, 6, 71)),
    smooth(0.2, 0.8, fbm(u, v, 8, 5, 81)),
    smooth(0.2, 0.8, fbm(u, v, 16, 4, 91)),
  ];
}, { quality: 84 });

/* Tileable water normals from a sum of directional waves plus noise. */
{
  const waves = Array.from({ length: 34 }, (_, i) => {
    const k = 2 + Math.floor(hash(i, 1, 3) * 15);
    const a = (hash(i, 2, 3) - 0.5) * 2.6;
    return [Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k), hash(i, 3, 3) * 6.283, 1 / (k ** 1.15)];
  });
  const height = (u, v) => {
    let h = 0;
    for (const [kx, ky, p, amp] of waves) h += amp * (1 - Math.abs(Math.sin(Math.PI * (kx * u + ky * v) + p))) ** 1.6;
    return h * 0.05 + fbm(u, v, 16, 3, 101) * 0.02;
  };
  const e = 1 / 256;
  await write('water-normal.webp', 256, 3, (u, v) => {
    const dx = (height(u - e, v) - height(u + e, v)) / (2 * e) * 0.35;
    const dy = (height(u, v - e) - height(u, v + e)) / (2 * e) * 0.35;
    const l = Math.hypot(dx, dy, 1);
    return [dx / l * 0.5 + 0.5, dy / l * 0.5 + 0.5, 1 / l * 0.5 + 0.5];
  }, { quality: 90, smartSubsample: true });
}

/* Architecture layers stacked vertically: plaster, roof tile, timber, ashlar, lattice window. Alpha-free; RGB. */
{
  const S = 512;
  const LAYERS = [
    (u, v) => {
      const n = 0.86 + 0.2 * (fbm(u, v, 6, 5, 7) - 0.5) + 0.06 * (hash(u * 997 | 0, v * 991 | 0, 1) - 0.5);
      return [n, n, n];
    },
    (u, v) => {
      const COLS = 6;
      const ROWS = 6;
      const cx = (u * COLS) % 1;
      const barrel = cx < 0.5;
      const t = barrel ? cx / 0.5 : (cx - 0.5) / 0.5;
      const curve = Math.sqrt(Math.max(0, 1 - (t * 2 - 1) ** 2));
      const row = (v * ROWS + (barrel ? 0 : 0.5)) % 1;
      const id = hash(Math.floor(u * COLS), Math.floor(v * ROWS + (barrel ? 0 : 0.5)) % ROWS, barrel ? 3 : 4);
      const lip = smooth(0.0, 0.1, row) * (1 - 0.3 * smooth(0.88, 1, row));
      let s = barrel ? 0.32 + 0.6 * curve : 0.14 + 0.2 * (1 - curve);
      s *= (0.35 + 0.65 * lip) * (0.8 + 0.35 * id) * (0.85 + 0.3 * fbm(u, v, 12, 3, 17));
      return [s * 0.98, s, s * 1.06];
    },
    (u, v) => {
      const plank = Math.floor(u * 4);
      const edge = smooth(0, 0.05, (u * 4) % 1) * smooth(0, 0.05, 1 - ((u * 4) % 1));
      const grain = noise(u, v, 96, 23 + plank, 6) * 0.45 + noise(u, v, 128, 37, 40) * 0.3 + noise(u, v, 24, 29, 5) * 0.25;
      const s = (0.58 + 0.42 * grain) * (0.45 + 0.55 * edge) * (0.86 + 0.2 * hash(plank, 1, 2));
      return [s, s, s];
    },
    (u, v) => {
      const ROWS = 6;
      const r = Math.floor(v * ROWS);
      const x = (u * 3 + (r % 2) * 0.5) % 3;
      const b = hash(Math.floor(x), r, 5);
      const [ex, ey] = [Math.min(x % 1, 1 - (x % 1)) / 3, Math.min((v * ROWS) % 1, 1 - ((v * ROWS) % 1)) / ROWS];
      const mortar = smooth(0.002, 0.016, Math.min(ex, ey) + (fbm(u, v, 16, 2, 3) - 0.5) * 0.008);
      const s = (0.72 + 0.26 * b + 0.35 * (fbm(u, v, 12, 4, 13) - 0.5)) * (0.42 + 0.58 * mortar);
      return [s, s, s];
    },
    (u, v) => {
      const bar = (a, n, w) => { const q = (a * n) % 1; return Math.min(q, 1 - q) < w; };
      const frame = u < 0.05 || u > 0.95 || v < 0.05 || v > 0.95;
      const inner = v < 0.68 && (bar(u, 6, 0.09) || bar(v, 9, 0.09));
      const panel = v >= 0.68;
      if (frame || inner || panel) {
        const s = (frame ? 0.24 : panel ? 0.17 : 0.2) * (0.8 + 0.4 * noise(u, v, 32, 3, 8)) * (panel && (bar(u, 2, 0.05) || (v > 0.68 && v < 0.71)) ? 0.5 : 1);
        return [s * 1.35, s * 0.72, s * 0.45];
      }
      const g = 0.75 + 0.25 * (1 - Math.hypot(u - 0.5, v - 0.35));
      return [1 * g, 0.72 * g, 0.34 * g];
    },
  ];
  await write('architecture.webp', [S, S * LAYERS.length], 3, (u, v) => {
    const t = v * LAYERS.length;
    const i = Math.min(LAYERS.length - 1, Math.floor(t));
    return LAYERS[i](u, t - i);
  }, { quality: 84, smartSubsample: true });
}
