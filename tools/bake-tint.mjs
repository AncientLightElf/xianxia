import sharp from 'sharp';

const SIZE = 4096;
const LUT = 128;
const PAD = 8;
const encode = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const decode = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Multiplies raw sRGB pixels by a linear colour. */
function tint(pixels, channels, colour) {
  const curve = colour.map((t) => Array.from({ length: 256 }, (_, v) => Math.round(encode(decode(v) * t))));
  for (let i = 0; i < pixels.length; i++) if (i % channels < 3) pixels[i] = curve[i % channels][pixels[i]];
}

/** Paints a material's colour factor into its texture; FBX can hold only one of the two. */
export async function bakeFactor(material) {
  const texture = material.getBaseColorTexture();
  const [r, g, b, a] = material.getBaseColorFactor();
  if (!texture || Math.min(r, g, b) === 1) return;
  const { data, info } = await sharp(texture.getImage()).raw().toBuffer({ resolveWithObject: true });
  tint(data, info.channels, [r, g, b]);
  const image = sharp(data, { raw: info });
  texture.setImage(await (info.channels === 4 ? image.png() : image.jpeg({ quality: 92 })).toBuffer()).setMimeType(info.channels === 4 ? 'image/png' : 'image/jpeg');
  material.setBaseColorFactor([1, 1, 1, a]);
}

/** The two directions along which the colours vary most (power iteration on their covariance). */
function axes(colours, mean) {
  const cov = [0, 1, 2].map((a) => [0, 1, 2].map((b) => colours.reduce((s, c) => s + (c[a] - mean[a]) * (c[b] - mean[b]), 0)));
  const found = [];
  for (let n = 0; n < 2; n++) {
    let v = [1, 0.3 - n, 0.7 * n + 0.1];
    for (let k = 0; k < 200; k++) {
      for (const f of found) { const d = v.reduce((s, x, i) => s + x * f[i], 0); v = v.map((x, i) => x - d * f[i]); }
      v = cov.map((row) => row.reduce((s, x, i) => s + x * v[i], 0));
      const length = Math.hypot(...v) || 1;
      v = v.map((x) => x / length);
    }
    found.push(v);
  }
  return found;
}

/** A colour plane through the colours of `list`, and where each of them lies on it (0–1). */
function spread(list) {
  const mean = [0, 1, 2].map((k) => list.reduce((s, a) => s + a.c[k], 0) / list.length);
  const plane = axes(list.map((a) => a.c), mean);
  const spot = list.map((a) => plane.map((v) => v.reduce((s, q, k) => s + q * (a.c[k] - mean[k]), 0)));
  const from = [0, 1].map((k) => Math.min(...spot.map((s) => s[k])));
  const span = [0, 1].map((k) => Math.max(...spot.map((s) => s[k])) - from[k] || 1);
  const pixels = Buffer.alloc(LUT * LUT * 3);
  for (let j = 0; j < LUT; j++) for (let i = 0; i < LUT; i++) {
    const [s, t] = [i, j].map((q, k) => from[k] + ((q + 0.5 - PAD) / (LUT - 2 * PAD)) * span[k]);
    for (let k = 0; k < 3; k++) pixels[(j * LUT + i) * 3 + k] = Math.round(encode(clamp(mean[k] + plane[0][k] * s + plane[1][k] * t, 0, 1)));
  }
  return { pixels, at: spot.map((s) => s.map((v, k) => (v - from[k]) / span[k])) };
}

/**
 * Moves vertex colours into the textures, for engines that ignore them. Every flat tint gets its own tinted copy of the piece of texture it covers;
 * painted vertices (`painted(u, v)`: every part sits on one spot of a blank white patch) are laid on a small colour plane per part, where straight interpolation gives the same result.
 */
export async function bakeTint(doc, painted) {
  const prims = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives());
  const groups = new Map();
  const free = [];
  for (const prim of prims) {
    const [uv, colour] = [prim.getAttribute('TEXCOORD_0'), prim.getAttribute('COLOR_0')];
    for (let i = 0; i < uv.getCount(); i++) {
      const at = { uv, i, p: uv.getElement(i, []), c: colour.getElement(i, []).slice(0, 3) };
      if (painted(...at.p)) { free.push(at); continue; }
      const key = at.c.map((v) => v.toFixed(3)).join();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(at);
    }
  }
  const [material] = doc.getRoot().listMaterials();
  const base = material.getBaseColorTexture();
  const [width] = base.getSize();
  const boxes = [...groups.values()].map((list) => {
    const lo = [0, 1].map((k) => clamp(Math.floor(Math.min(...list.map((a) => a.p[k])) * width) - PAD, 0, width));
    const hi = [0, 1].map((k) => clamp(Math.ceil(Math.max(...list.map((a) => a.p[k])) * width) + PAD, 0, width));
    return { list, lo, w: hi[0] - lo[0], h: hi[1] - lo[1], tint: list[0].c };
  });
  const spots = new Map();
  for (const a of free) { const key = a.p.map((v) => v.toFixed(4)).join(); if (!spots.has(key)) spots.set(key, []); spots.get(key).push(a); }
  for (const list of spots.values()) boxes.push({ ...spread(list), paint: list, w: LUT, h: LUT });
  boxes.sort((a, b) => b.h - a.h);
  let [x, y, row] = [0, 0, 0];
  for (const b of boxes) {
    if (x + b.w > SIZE) { x = 0; y += row; row = 0; }
    Object.assign(b, { x, y });
    x += b.w; row = Math.max(row, b.h);
  }
  if (y + row > SIZE) throw new Error(`tinted pieces need ${y + row} px`);

  const blank = free[0].p;
  for (const texture of new Set([base, material.getNormalTexture(), material.getMetallicRoughnessTexture(), material.getOcclusionTexture()].filter(Boolean))) {
    const { data } = await sharp(texture.getImage()).removeAlpha().resize(width, width, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
    const pixels = { raw: { width, height: width, channels: 3 } };
    const at = (Math.floor(blank[1] * width) * width + Math.floor(blank[0] * width)) * 3;
    const [r, g, b] = data.subarray(at, at + 3);
    const layers = await Promise.all(boxes.map(async (box) => {
      if (box.paint) return texture === base ? { input: box.pixels, raw: { width: LUT, height: LUT, channels: 3 }, left: box.x, top: box.y } : null;
      const input = await sharp(data, pixels).extract({ left: box.lo[0], top: box.lo[1], width: box.w, height: box.h }).raw().toBuffer();
      if (texture === base) tint(input, 3, box.tint);
      return { input, raw: { width: box.w, height: box.h, channels: 3 }, left: box.x, top: box.y };
    }));
    const sheet = await sharp({ create: { width: SIZE, height: SIZE, channels: 3, background: { r, g, b } } }).composite(layers.filter(Boolean)).png().toBuffer();
    texture.setImage(await sharp(sheet).resize(texture === base || texture === material.getNormalTexture() ? SIZE : 1024).jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toBuffer()).setMimeType('image/jpeg');
  }
  for (const box of boxes) for (const a of box.list ?? []) a.uv.setElement(a.i, [0, 1].map((k) => (a.p[k] * width - box.lo[k] + [box.x, box.y][k]) / SIZE));
  for (const box of boxes) box.paint?.forEach((a, n) => a.uv.setElement(a.i, [0, 1].map((k) => ([box.x, box.y][k] + PAD + box.at[n][k] * (LUT - 2 * PAD)) / SIZE)));
  for (const prim of prims) prim.setAttribute('COLOR_0', null);
}
