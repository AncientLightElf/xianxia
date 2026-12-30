import fs from 'node:fs/promises';
import sharp from 'sharp';
import { dedup, dequantize, flatten, join, joinPrimitives, meshopt, prune, resample, simplifyPrimitive, unweld, weld, weldPrimitive } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier, io, out, src, triangles } from './lib.mjs';

const webp = (img, quality = 80) => img.webp({ quality, alphaQuality: 90, effort: 6 }).toBuffer();

async function save(doc, name, quantize = {}) {
  await doc.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium', ...quantize }));
  const bin = await io.writeBinary(doc);
  await fs.writeFile(out(name), bin);
  console.log(name.padEnd(20), `${(bin.length / 1024).toFixed(0)} KB`, `${triangles(doc)} tris`);
}

function simplifyAll(doc, ratioFor, error = 0.01) {
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives()) {
      weldPrimitive(prim);
      simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: ratioFor(prim), error });
    }
}

/** `detail` scales the triangle budget. Bakes 19 materials into one atlas so the hero renders in a single draw call. */
async function buildPlayer(name, detail, SIZE) {
  const doc = await io.read(src('wanglin.glb'));
  const root = doc.getRoot();
  const K = SIZE / 1024;
  const FABRIC = { x: 0, y: 0, w: 1024 * K, h: 640 * K, u0: 0, u1: 0.72, v0: 0.1, v1: 1 };
  const FACE = { x: 0, y: 640 * K, w: 384 * K, h: 384 * K, u0: 0.18, u1: 0.82, v0: 0, v1: 1 };
  const SWATCH = { x: 400 * K, y: 656 * K, size: 56 * K, cols: 10 };

  const RATIO = {
    Porcelain: 0.16, Neck: 0.3, Skin: 0.28, Nail: 0.2, Mouth: 0.4, Silhouette: 0.3, Locks: 0.22,
    Brocade: 0.13, Silk: 0.16, Satin: 0.2, Silver: 0.13, Steel: 0.13, Pewter: 0.2, Moon: 0.25, Ink: 0.4, Onyx: 0.4,
  };
  simplifyAll(doc, (p) => Math.min(0.75, (RATIO[p.getMaterial().getName()] ?? 0.3) * detail), 0.004 / detail);

  const crop = async (tex, r) => {
    const img = sharp(Buffer.from(tex.getImage()));
    const { width, height } = await img.metadata();
    const left = Math.round(r.u0 * width);
    const top = Math.round(r.v0 * height);
    return img
      .extract({ left, top, width: Math.round(r.u1 * width) - left, height: Math.round(r.v1 * height) - top })
      .resize(r.w, r.h, { fit: 'fill' })
      .toBuffer();
  };

  const layers = new Map();
  const orm = Buffer.alloc(SIZE * SIZE * 3);
  const fillOrm = (x, y, w, h, rough, metal) => {
    for (let j = y; j < Math.min(SIZE, y + h); j++)
      for (let i = x; i < Math.min(SIZE, x + w); i++) {
        const o = (j * SIZE + i) * 3;
        orm[o] = 255;
        orm[o + 1] = Math.round(rough * 255);
        orm[o + 2] = Math.round(metal * 255);
      }
  };
  fillOrm(0, 0, SIZE, SIZE, 0.6, 0);
  fillOrm(FABRIC.x, FABRIC.y, FABRIC.w, FABRIC.h, 0.55, 0.08);
  fillOrm(FACE.x, FACE.y, FACE.w, FACE.h, 0.72, 0);

  const material = doc.createMaterial('Player').setDoubleSided(true).setRoughnessFactor(1).setMetallicFactor(1);
  const swatches = new Map();
  const buffer = root.listBuffers()[0];

  for (const mesh of root.listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      const tex = mat.getBaseColorTexture();
      const count = prim.getAttribute('POSITION').getCount();
      const uvSrc = prim.getAttribute('TEXCOORD_0');
      const uv = new Float32Array(count * 2);

      if (tex) {
        const rect = /Porcelain|Neck/.test(mat.getName()) ? FACE : FABRIC;
        if (!layers.has(rect)) layers.set(rect, await crop(tex, rect));
        const e = [];
        for (let i = 0; i < count; i++) {
          uvSrc.getElement(i, e);
          uv[i * 2] = (rect.x + ((e[0] - rect.u0) / (rect.u1 - rect.u0)) * rect.w) / SIZE;
          uv[i * 2 + 1] = (rect.y + ((e[1] - rect.v0) / (rect.v1 - rect.v0)) * rect.h) / SIZE;
        }
      } else {
        if (!swatches.has(mat.getName())) {
          const n = swatches.size;
          const x = SWATCH.x + (n % SWATCH.cols) * SWATCH.size;
          const y = SWATCH.y + Math.floor(n / SWATCH.cols) * SWATCH.size;
          fillOrm(x, y, SWATCH.size, SWATCH.size, mat.getRoughnessFactor(), mat.getMetallicFactor());
          swatches.set(mat.getName(), [(x + SWATCH.size / 2) / SIZE, (y + SWATCH.size / 2) / SIZE]);
        }
        const [u, v] = swatches.get(mat.getName());
        for (let i = 0; i < count; i++) uv.set([u, v], i * 2);
      }

      const color = new Float32Array(count * 4);
      const base = mat.getBaseColorFactor();
      for (let i = 0; i < count; i++) color.set(base, i * 4);
      prim
        .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uv).setBuffer(buffer))
        .setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(color).setBuffer(buffer))
        .setMaterial(material);
    }

  const atlas = sharp({ create: { width: SIZE, height: SIZE, channels: 3, background: '#ffffff' } }).composite(
    [...layers].map(([r, input]) => ({ input, left: r.x, top: r.y })),
  );
  material.setBaseColorTexture(
    doc.createTexture('atlas').setMimeType('image/webp').setImage(await webp(sharp(await atlas.png().toBuffer()), 86)),
  );
  material.setMetallicRoughnessTexture(
    doc.createTexture('orm').setMimeType('image/webp').setImage(
      await sharp(orm, { raw: { width: SIZE, height: SIZE, channels: 3 } }).resize(256, 256).webp({ lossless: true }).toBuffer(),
    ),
  );

  if (K > 1) {
    // Embroidery relief: slopes of the fabric luminance; skin keeps only a whisper of it.
    const lum = await sharp(await atlas.png().toBuffer()).resize(1024, 1024).greyscale().blur(0.6).raw().toBuffer();
    const normal = Buffer.alloc(1024 * 1024 * 3);
    for (let y = 0; y < 1024; y++)
      for (let x = 0; x < 1024; x++) {
        const at = (i, j) => lum[Math.min(1023, Math.max(0, j)) * 1024 + Math.min(1023, Math.max(0, i))] / 255;
        const k = y < 640 ? 2.6 : x < 384 ? 0.5 : 0;
        const [nx, ny] = [(at(x - 1, y) - at(x + 1, y)) * k, (at(x, y + 1) - at(x, y - 1)) * k];
        const l = Math.hypot(nx, ny, 1);
        normal.set([nx / l, ny / l, 1 / l].map((v) => Math.round((v * 0.5 + 0.5) * 255)), (y * 1024 + x) * 3);
      }
    material.setNormalTexture(
      doc.createTexture('normal').setMimeType('image/webp').setImage(await sharp(normal, { raw: { width: 1024, height: 1024, channels: 3 } }).webp({ quality: 82 }).toBuffer()),
    );
  }

  const nodes = root.listNodes().filter((n) => n.getMesh());
  const prims = nodes.flatMap((n) => n.getMesh().listPrimitives());
  for (const p of prims) {
    const joints = p.getAttribute('JOINTS_0').clone();
    p.setAttribute('JOINTS_0', joints.setArray(new Uint8Array(joints.getArray())));
    for (const name of p.listSemantics())
      if (!/^(POSITION|NORMAL|TEXCOORD_0|COLOR_0|JOINTS_0|WEIGHTS_0)$/.test(name)) p.setAttribute(name, null);
  }
  nodes[0].setName('Player').getMesh().copy(doc.createMesh('Player').addPrimitive(joinPrimitives(prims, { skipValidation: true })));
  for (const n of nodes.slice(1)) n.dispose();
  await save(doc, name);
}

/** The source ships a single 31 s take; cut the loopable gaits out of it. */
async function buildHorse() {
  const doc = await io.read(src('horse.glb'));
  const root = doc.getRoot();
  const buffer = root.listBuffers()[0];
  const [take] = root.listAnimations();
  const CLIPS = { gallop: [31, 21], walk: [95, 40], idle: [440, 77] };

  for (const [name, [start, length]] of Object.entries(CLIPS)) {
    const anim = doc.createAnimation(name);
    const times = doc.createAccessor().setType('SCALAR').setBuffer(buffer)
      .setArray(Float32Array.from({ length: length + 1 }, (_, i) => i / 30));
    for (const ch of take.listChannels()) {
      const s = ch.getSampler();
      const t = s.getInput().getArray();
      const size = s.getOutput().getElementSize();
      const data = new Float32Array((length + 1) * size);
      const a = [];
      const b = [];
      for (let i = 0; i <= length; i++) {
        const at = (start + (i === length ? 0 : i)) / 30;
        let k = t.findIndex((v) => v > at);
        if (k < 0) k = t.length - 1;
        const k0 = Math.max(0, k - 1);
        const f = k === k0 ? 0 : (at - t[k0]) / (t[k] - t[k0]);
        s.getOutput().getElement(k0, a);
        s.getOutput().getElement(k, b);
        const sign = size === 4 && a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
        for (let c = 0; c < size; c++) data[i * size + c] = a[c] + (b[c] * sign - a[c]) * f;
      }
      const sampler = doc.createAnimationSampler().setInput(times)
        .setOutput(doc.createAccessor().setType(s.getOutput().getType()).setArray(data).setBuffer(buffer));
      anim.addSampler(sampler).addChannel(
        doc.createAnimationChannel().setSampler(sampler).setTargetNode(ch.getTargetNode()).setTargetPath(ch.getTargetPath()),
      );
    }
  }
  for (const c of take.listChannels()) c.dispose();
  for (const s of take.listSamplers()) s.dispose();
  take.dispose();

  simplifyAll(doc, () => 0.62, 0.01);
  for (const mat of root.listMaterials()) {
    const hair = /Hair/.test(mat.getName());
    mat.setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null)
      .setRoughnessFactor(hair ? 0.7 : 0.55).setMetallicFactor(0);
    if (hair) mat.setBaseColorFactor([0.1, 0.07, 0.06, 1]).setAlphaMode('MASK').setAlphaCutoff(0.4);
    const tex = mat.getBaseColorTexture();
    tex.setImage(await webp(sharp(Buffer.from(tex.getImage())).resize(hair ? 256 : 512))).setMimeType('image/webp');
  }
  for (const mesh of root.listMeshes())
    for (const p of mesh.listPrimitives()) for (const s of ['COLOR_0', 'TANGENT']) p.setAttribute(s, null);
  for (const e of root.listExtensionsUsed()) e.dispose();
  await doc.transform(resample({ tolerance: 1e-3 }));
  await save(doc, 'horse.glb');
}

async function buildDragon() {
  const doc = await io.read(src('sand_wraith.glb'));
  const root = doc.getRoot();
  simplifyAll(doc, () => 0.7, 0.01);
  const [body] = root.listMaterials();
  const tex = body.getBaseColorTexture();
  tex.setImage(await webp(sharp(Buffer.from(tex.getImage())).resize(512))).setMimeType('image/webp');
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) p.setMaterial(body);
  await doc.transform(flatten(), join({ keepNamed: false }));
  await save(doc, 'dragon.glb');
}

async function buildClay(file, name, ratio) {
  const doc = await io.read(src(file));
  await doc.transform(dequantize(), unweld(), weld());
  simplifyAll(doc, () => ratio, 0.02);
  await doc.transform(flatten());
  await save(doc, name);
}

await fs.mkdir(out(''), { recursive: true });
await buildPlayer('player.glb', 1, 1024);
await buildPlayer('player-hd.glb', 2.7, 2048);
await buildHorse();
await buildDragon();
await buildClay('spirit_crane.glb', 'crane.glb', 0.12);
await buildClay('talisman_golem.glb', 'golem.glb', 0.22);
