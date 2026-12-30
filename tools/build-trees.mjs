import fs from 'node:fs/promises';
import sharp from 'sharp';
import { Document } from '@gltf-transform/core';
import { dedup, meshopt, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, io, out, src, triangles } from './lib.mjs';

// ez-tree instantiates textures through the DOM; geometry generation itself does not need it.
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_) {} }) };
const { Tree } = await import('@dgreenheck/ez-tree');

const SPECIES = {
  pine: {
    preset: 'Pine Medium', seed: 1207, height: 15, leaf: 'pine.png', bark: 'Bark001_1K-JPG_Color.jpg', barkTile: [1, 6],
    tweak: (o) => {
      o.branch.children[0] = 78; o.branch.start[1] = 0.16; o.branch.radius[0] *= 0.8; o.branch.sections[0] = 6; o.branch.sections[1] = 2; o.branch.segments[0] = 6; o.branch.segments[1] = 3;
      o.leaves.count = 7; o.leaves.size *= 2.3; o.leaves.start = 0.12;
    },
  },
  oak: {
    preset: 'Oak Medium', seed: 35729, height: 10, leaf: 'oak.png', bark: 'Bark001_1K-JPG_Color.jpg', barkTile: [1, 4],
    tweak: (o) => {
      o.branch.levels = 2; o.branch.children[0] = 8; o.branch.children[1] = 5;
      o.branch.sections = { 0: 5, 1: 4, 2: 2, 3: 1 }; o.branch.segments = { 0: 6, 1: 4, 2: 3, 3: 3 };
      o.leaves.count = 13; o.leaves.size = 5.2; o.leaves.start = 0.1;
    },
  },
  sakura: {
    preset: 'Oak Medium', seed: 9021, height: 7.5, leaf: 'blossom', bark: 'Bark012_1K-JPG_Color.jpg', barkTile: [1, 3],
    tweak: (o) => {
      o.branch.levels = 2; o.branch.children[0] = 7; o.branch.children[1] = 6; o.branch.angle[1] = 66; o.branch.angle[2] = 48;
      o.branch.length[0] = 24; o.branch.length[1] = 21; o.branch.length[2] = 15; o.branch.start[1] = 0.42;
      o.branch.gnarliness[0] = 0.08; o.branch.gnarliness[1] = 0.12; o.branch.force.strength = 0.006;
      o.branch.sections = { 0: 5, 1: 5, 2: 2, 3: 1 }; o.branch.segments = { 0: 6, 1: 4, 2: 3, 3: 3 };
      o.leaves.count = 13; o.leaves.size = 4.6; o.leaves.start = 0.05; o.leaves.angle = 60;
    },
  },
};

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function blossomSvg() {
  const r = rng(77);
  let s = '<path d="M256 505 C250 380 270 270 250 60" stroke="#4a332c" stroke-width="7" fill="none"/>';
  const twigs = [[258, 400, 120, 300], [260, 360, 400, 250], [262, 280, 130, 170], [260, 240, 380, 120]];
  for (const [a, b, c, d] of twigs) s += `<path d="M${a} ${b} L${c} ${d}" stroke="#4a332c" stroke-width="5"/>`;
  for (let i = 0; i < 74; i++) {
    const a = r() * Math.PI * 2;
    const q = Math.sqrt(r()) * 205;
    const x = 256 + Math.cos(a) * q;
    const y = 232 + Math.sin(a) * q * 0.98;
    const R = 19 + r() * 13;
    const tone = ['#f7c3d4', '#f2a5c0', '#fbdbe5', '#ea8bb0', '#f5b3ca'][Math.floor(r() * 5)];
    const spin = r() * 72;
    let petals = '';
    for (let k = 0; k < 5; k++)
      petals += `<ellipse cx="0" cy="${-R * 0.62}" rx="${R * 0.44}" ry="${R * 0.6}" fill="${tone}" stroke="#d8759a" stroke-opacity=".35" transform="rotate(${spin + k * 72})"/>`;
    s += `<g transform="translate(${x} ${y}) scale(1 ${0.65 + r() * 0.35})">${petals}<circle r="${R * 0.2}" fill="#b8375f"/><circle r="${R * 0.09}" fill="#ffe39a"/></g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">${s}</svg>`;
}

function bambooSvg() {
  const r = rng(5);
  let s = '<path d="M256 508 Q250 300 262 70" stroke="#6f8a3a" stroke-width="5" fill="none"/>';
  for (let i = 0; i < 30; i++) {
    const t = i / 30;
    const y = 440 - t * 370;
    const side = i % 2 ? 1 : -1;
    const ang = side * (38 + r() * 58) + (r() - 0.5) * 16;
    const len = 120 + r() * 105;
    const w = 12 + r() * 8;
    const c = ['#5f8a34', '#7aa445', '#8fb556', '#4c752c', '#a0bf62'][Math.floor(r() * 5)];
    s += `<g transform="translate(256 ${y}) rotate(${ang})"><path d="M0 0 C${w} ${-len * 0.25} ${w * 0.8} ${-len * 0.6} 0 ${-len} C${-w * 0.8} ${-len * 0.6} ${-w} ${-len * 0.25} 0 0Z" fill="${c}"/><path d="M0 0 L0 ${-len}" stroke="#d6e4a0" stroke-opacity=".45" stroke-width="1.6"/></g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">${s}</svg>`;
}

/** Spreads leaf colour into transparent texels so mipmaps do not produce dark fringes. */
async function leafTexture(input, size = 256) {
  const { data, info } = await sharp(input).ensureAlpha().resize(size, size).raw().toBuffer({ resolveWithObject: true });
  const sum = [0, 0, 0, 0];
  for (let i = 0; i < data.length; i += 4)
    if (data[i + 3] > 128) { for (let c = 0; c < 3; c++) sum[c] += data[i + c]; sum[3]++; }
  const avg = sum.slice(0, 3).map((v) => v / sum[3]);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    for (let c = 0; c < 3; c++) data[i + c] = data[i + c] * a + avg[c] * (1 - a);
    data[i + 3] = Math.min(255, data[i + 3] * 1.25);
  }
  return sharp(data, { raw: info }).webp({ quality: 82, alphaQuality: 90, exact: true, effort: 6 }).toBuffer();
}

const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene();
const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
const barkCache = new Map();

async function bark(file) {
  if (!barkCache.has(file)) {
    const image = await sharp(src(`textures/${file}`)).resize(256, 256, { fit: 'fill' }).webp({ quality: 76 }).toBuffer();
    barkCache.set(file, doc.createMaterial(`bark_${file}`).setMetallicFactor(0).setBaseColorTexture(doc.createTexture(file).setImage(image).setMimeType('image/webp')));
  }
  return barkCache.get(file);
}

const leafMaterial = (name, image) =>
  doc.createMaterial(`leaf_${name}`).setMetallicFactor(0).setAlphaMode('MASK').setAlphaCutoff(0.5).setDoubleSided(true)
    .setBaseColorTexture(doc.createTexture(`leaf_${name}`).setImage(image).setMimeType('image/webp'));

function primitive(g, material) {
  return doc.createPrimitive().setMaterial(material).setIndices(accessor('SCALAR', g.index))
    .setAttribute('POSITION', accessor('VEC3', g.position)).setAttribute('NORMAL', accessor('VEC3', g.normal))
    .setAttribute('TEXCOORD_0', accessor('VEC2', g.uv));
}

const typed = (g) => ({ position: Float32Array.from(g.position), normal: Float32Array.from(g.normal), uv: Float32Array.from(g.uv), index: Uint16Array.from(g.index) });

function addTree(name, parts) {
  const mesh = doc.createMesh(name);
  parts.forEach((p) => mesh.addPrimitive(p));
  scene.addChild(doc.createNode(name).setMesh(mesh));
  const tris = parts.map((p) => p.getIndices().getCount() / 3);
  console.log(name.padEnd(8), tris.join(' + '), 'tris');
}

/** Leaf normals point away from the crown centre, which reads as a soft volume instead of noisy cards. */
function crownNormals(position, normal) {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 1; i < position.length; i += 3) { y0 = Math.min(y0, position[i]); y1 = Math.max(y1, position[i]); }
  const cy = y0 + (y1 - y0) * 0.35;
  for (let i = 0; i < position.length; i += 3) {
    const n = [position[i], (position[i + 1] - cy) * 0.8 + 0.6, position[i + 2]];
    const l = Math.hypot(...n) || 1;
    normal.set(n.map((v) => v / l), i);
  }
}

for (const [name, spec] of Object.entries(SPECIES)) {
  const tree = new Tree();
  tree.loadPreset(spec.preset);
  tree.options.seed = spec.seed;
  spec.tweak(tree.options);
  tree.generate();
  const [branches, leaves] = [tree.branchesMesh.geometry, tree.leavesMesh.geometry];
  branches.computeBoundingBox();
  leaves.computeBoundingBox();
  const scale = spec.height / Math.max(branches.boundingBox.max.y, leaves.boundingBox.max.y);
  const grab = (g) => ({
    position: Float32Array.from(g.attributes.position.array, (v) => v * scale),
    normal: Float32Array.from(g.attributes.normal.array),
    uv: Float32Array.from(g.attributes.uv.array),
    index: Uint16Array.from(g.index.array),
  });
  const b = grab(branches);
  for (let i = 0; i < b.uv.length; i += 2) { b.uv[i] *= spec.barkTile[0]; b.uv[i + 1] *= spec.barkTile[1]; }
  const l = grab(leaves);
  for (let i = 1; i < l.uv.length; i += 2) l.uv[i] = 1 - l.uv[i];
  crownNormals(l.position, l.normal);
  const image = spec.leaf === 'blossom' ? Buffer.from(blossomSvg()) : src(`textures/${spec.leaf}`);
  addTree(name, [primitive(b, await bark(spec.bark)), primitive(l, leafMaterial(name, await leafTexture(image)))]);
}

{
  const r = rng(404);
  const stem = { position: [], normal: [], uv: [], index: [] };
  const leaf = { position: [], normal: [], uv: [], index: [] };
  for (let c = 0; c < 6; c++) {
    const a = r() * 6.28;
    const d = 0.25 + r() * 0.95;
    const [x0, z0] = [Math.cos(a) * d, Math.sin(a) * d];
    const h = 8 + r() * 3.4;
    const lean = 0.5 + r() * 1.3;
    const la = a + (r() - 0.5);
    const at = (t) => [x0 + Math.cos(la) * lean * t ** 2.4, h * t - lean * 0.3 * t ** 3, z0 + Math.sin(la) * lean * t ** 2.4];
    const SEG = 5;
    const SIDES = 5;
    const base = stem.position.length / 3;
    for (let i = 0; i <= SEG; i++) {
      const p = at(i / SEG);
      const rad = 0.062 * (1 - (i / SEG) * 0.82);
      for (let s = 0; s <= SIDES; s++) {
        const q = (s / SIDES) * Math.PI * 2;
        stem.position.push(p[0] + Math.cos(q) * rad, p[1], p[2] + Math.sin(q) * rad);
        stem.normal.push(Math.cos(q), 0, Math.sin(q));
        stem.uv.push(s / SIDES, (h * i) / SEG / 2.6);
        if (i < SEG && s < SIDES) {
          const k = base + i * (SIDES + 1) + s;
          stem.index.push(k, k + SIDES + 1, k + 1, k + 1, k + SIDES + 1, k + SIDES + 2);
        }
      }
    }
    for (let i = 0; i < 22; i++) {
      const t = 0.34 + (i / 22) * 0.66;
      const p = at(t);
      const ya = i * 2.4 + r();
      const size = 1.9 + r() * 0.8;
      const tilt = (r() - 0.5) * 2.4;
      const dir = [Math.cos(ya) * 0.8, 0.1 - r() * 0.9, Math.sin(ya) * 0.8];
      const side = [-Math.sin(ya) * Math.cos(tilt), Math.sin(tilt), Math.cos(ya) * Math.cos(tilt)];
      const k = leaf.position.length / 3;
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const w = (u - 0.5) * size;
        leaf.position.push(...[0, 1, 2].map((j) => p[j] + dir[j] * v * size + side[j] * w));
        const n = [dir[0] * 0.6, 0.85, dir[2] * 0.6];
        const m = Math.hypot(...n);
        leaf.normal.push(...n.map((q) => q / m));
        leaf.uv.push(u, 1 - v);
      }
      leaf.index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  const nodes = Array.from({ length: 6 }, (_, i) => `<rect y="${i * 43}" width="128" height="4" fill="#cfd8a0"/><rect y="${i * 43 + 4}" width="128" height="4" fill="#4d6428"/>`).join('');
  const stemImage = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="256"><defs><linearGradient id="g"><stop offset="0" stop-color="#6d8b3a"/><stop offset=".5" stop-color="#86a34a"/><stop offset="1" stop-color="#6d8b3a"/></linearGradient></defs><rect width="128" height="256" fill="url(#g)"/>${nodes}</svg>`)).webp({ quality: 80 }).toBuffer();
  const stemMat = doc.createMaterial('bark_bamboo').setMetallicFactor(0).setBaseColorTexture(doc.createTexture('bark_bamboo').setImage(stemImage).setMimeType('image/webp'));
  addTree('bamboo', [primitive(typed(stem), stemMat), primitive(typed(leaf), leafMaterial('bamboo', await leafTexture(Buffer.from(bambooSvg()))))]);
}

function palmSvg() {
  const r = rng(31);
  let s = '<path d="M128 508 L128 12" stroke="#9aa65a" stroke-width="7"/>';
  for (let i = 0; i < 30; i++) {
    const t = i / 30;
    const y = 470 - t * 440;
    const len = 118 * Math.sin(Math.min(1, 0.22 + t * 1.5) * Math.PI * 0.5) * (1 - t * 0.42);
    for (const side of [-1, 1]) {
      const c = ['#5f8f35', '#78a842', '#8fbb52', '#4d7a2c'][Math.floor(r() * 4)];
      const [x1, y1] = [128 + side * len, y - 46 - r() * 16];
      s += `<path d="M128 ${y} Q${128 + side * len * 0.5} ${y - 34} ${x1} ${y1} Q${128 + side * len * 0.45} ${y - 22} 128 ${y + 5}Z" fill="${c}"/>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="512">${s}</svg>`;
}

{
  const r = rng(812);
  const trunk = { position: [], normal: [], uv: [], index: [] };
  const crown = { position: [], normal: [], uv: [], index: [] };
  const HEIGHT = 7.6;
  const at = (t) => [1.5 * t ** 1.8, HEIGHT * t, 0.25 * Math.sin(t * 3)];
  const [SEG, SIDES] = [8, 7];
  for (let i = 0; i <= SEG; i++) {
    const p = at(i / SEG);
    const rad = 0.13 + 0.12 * (1 - i / SEG) ** 2.2;
    for (let s = 0; s <= SIDES; s++) {
      const q = (s / SIDES) * Math.PI * 2;
      trunk.position.push(p[0] + Math.cos(q) * rad, p[1], p[2] + Math.sin(q) * rad);
      trunk.normal.push(Math.cos(q), 0, Math.sin(q));
      trunk.uv.push(s / SIDES, (i / SEG) * 5);
      if (i < SEG && s < SIDES) {
        const k = i * (SIDES + 1) + s;
        trunk.index.push(k, k + SIDES + 1, k + 1, k + 1, k + SIDES + 1, k + SIDES + 2);
      }
    }
  }
  const top = at(1);
  const FRONDS = 17;
  const JOINTS = 5;
  for (let f = 0; f < FRONDS; f++) {
    const a = f * 2.4 + r() * 0.3;
    const age = f / FRONDS;
    const lift = 1.15 - age * 1.25;
    const len = 3.3 + r() * 0.8;
    const width = 0.72;
    const k = crown.position.length / 3;
    let [out, y] = [0.05, 0];
    for (let i = 0; i <= JOINTS; i++) {
      const t = i / JOINTS;
      const angle = lift - t * (1.35 + age * 0.5);
      const c = [top[0] + Math.cos(a) * out, top[1] + y, top[2] + Math.sin(a) * out];
      // Leaflets droop on both sides of the midrib, so each frond is a shallow roof of two strips.
      for (const side of [-1, 0, 1]) {
        crown.position.push(c[0] - Math.sin(a) * width * side, c[1] - Math.abs(side) * width * 0.42, c[2] + Math.cos(a) * width * side);
        const n = [Math.cos(a) * 0.35 - Math.sin(a) * side * 0.4, 0.9, Math.sin(a) * 0.35 + Math.cos(a) * side * 0.4];
        const m = Math.hypot(...n);
        crown.normal.push(...n.map((q) => q / m));
        crown.uv.push(0.5 + side * 0.5, 1 - t);
      }
      if (i < JOINTS) for (const s of [0, 1]) {
        const v = k + i * 3 + s;
        crown.index.push(v, v + 1, v + 3, v + 3, v + 1, v + 4);
      }
      out += (Math.cos(angle) * len) / JOINTS;
      y += (Math.sin(angle) * len) / JOINTS;
    }
  }
  const rings = Array.from({ length: 8 }, (_, i) => `<rect y="${i * 32}" width="128" height="9" fill="#5b4a38"/><rect y="${i * 32 + 9}" width="128" height="4" fill="#b39d7c"/>`).join('');
  const image = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="256"><rect width="128" height="256" fill="#8a745a"/>${rings}</svg>`)).webp({ quality: 78 }).toBuffer();
  const material = doc.createMaterial('bark_palm').setMetallicFactor(0).setBaseColorTexture(doc.createTexture('bark_palm').setImage(image).setMimeType('image/webp'));
  addTree('palm', [primitive(typed(trunk), material), primitive(typed(crown), leafMaterial('palm', await leafTexture(Buffer.from(palmSvg()))))]);
}

await doc.transform(dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
const bin = await io.writeBinary(doc);
await fs.writeFile(out('trees.glb'), bin);
console.log('trees.glb', `${(bin.length / 1024).toFixed(0)} KB`, triangles(doc), 'tris');
