/**
 * Packs the coloured clay sculpts into compressed glTF.
 * tools/clay/*.py paints, bakes and rigs them first: `CLAY_OUT=<folder of baked files> node tools/build-clay.mjs`.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { Document } from '@gltf-transform/core';
import sharp from 'sharp';
import { io, out, MeshoptEncoder } from './lib.mjs';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, quantize, reorder } from '@gltf-transform/functions';

const DIR = process.env.CLAY_OUT;
/** baked file -> [asset name, colour map size, normal map size] */
const MODELS = {
  qinglan_concept: ['hero-azure', 2048, 1024], oath_4: ['hero-crimson', 2048, 1024], wb_shadow_sword_lord: ['hero-shadow', 2048, 1024], wb_rogue_swordmaster: ['hero-wanderer', 2048, 1024],
  wb_frost_wolf_king: ['frost-wolf', 1024, 512], cloud_boss: ['cloud-lion', 1024, 512], valley_spirit: ['valley-spirit', 1024, 512], phantom_guardian: ['stele-tortoise', 1024, 512],
  myth_mirror: ['hero-mirror', 2048, 1024], sky_beast: ['sky-beast', 1024, 512],
  myth_ape: ['mountain-ape', 1024, 512], myth_kiln: ['kiln-titan', 1024, 512], wb_furnace_warden: ['furnace-warden', 1024, 512], oath_5: ['oath-guardian', 1024, 512],
  jade_monitor: ['jade-monitor', 1024, 512], root_fiend: ['root-fiend', 1024, 512], wb_briar_matriarch: ['briar-matriarch', 1024, 512], wb_crimson_construct: ['crimson-construct', 1024, 512],
  wb_thunder_dragon_saint: ['thunder-saint', 1024, 512], pet_frost_wolf: ['frost-pup', 1024, 512], pet_spirit_crane: ['spirit-crane', 1024, 512],
  pet_flame_lizard: ['flame-lizard', 1024, 512], pet_talisman_golem: ['talisman-golem', 1024, 512],
  wb_magma_drake_lord: ['flame-dragon', 1024, 512], myth_storm: ['storm-dragon', 1024, 512], wb_void_roc_lord: ['void-roc', 1024, 512], lava_golem: ['lava-golem', 1024, 512],
  wb_tomb_corpse_king: ['tomb-king', 1024, 512], wb_celestial_arbiter: ['celestial-arbiter', 1024, 512],
};

async function pack(file, [name, colourSize, normalSize]) {
  const read = (f) => fs.readFile(path.join(DIR, f));
  const blob = await read(`${file}.bin`);
  const part = Object.fromEntries(JSON.parse(await read(`${file}.head.json`)).map(([k, at, size]) => [k, blob.buffer.slice(blob.byteOffset + at, blob.byteOffset + at + size)]));
  const doc = new Document();
  const buffer = doc.createBuffer();
  const attribute = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const texture = async (suffix, size, options, grade = (image) => image) =>
    doc.createTexture(suffix).setMimeType('image/webp').setImage(await grade(sharp(await read(`${file}_${suffix}.png`)).removeAlpha().resize(size, size)).webp(options).toBuffer());

  // One packed map: ambient occlusion in red, roughness in green, metalness in blue.
  const surface = await texture('m', 512, { quality: 66, effort: 6 });
  const material = doc.createMaterial(name).setDoubleSided(true).setRoughnessFactor(1).setMetallicFactor(1)
    .setBaseColorTexture(await texture('c', colourSize, { quality: colourSize > 1024 ? 80 : 60, effort: 6 }, (image) => image.modulate({ brightness: 0.83 })))
    .setNormalTexture(await texture('n', normalSize, { quality: 62, effort: 6 }))
    .setMetallicRoughnessTexture(surface).setOcclusionTexture(surface);
  if (await read(`${file}_e.png`).then(() => true, () => false)) material.setEmissiveTexture(await texture('e', normalSize, { quality: 70, effort: 6 })).setEmissiveFactor([1, 1, 1]);
  const prim = doc.createPrimitive().setMaterial(material)
    .setIndices(attribute('SCALAR', new Uint32Array(part.f)))
    .setAttribute('POSITION', attribute('VEC3', new Float32Array(part.p)))
    .setAttribute('NORMAL', attribute('VEC3', new Float32Array(part.n)))
    .setAttribute('TEXCOORD_0', attribute('VEC2', new Float32Array(part.uv)));
  const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim));
  const scene = doc.createScene().addChild(node);

  if (part.j) {
    const rig = JSON.parse(await read(`${file}.json`));
    prim.setAttribute('JOINTS_0', attribute('VEC4', new Uint8Array(part.j))).setAttribute('WEIGHTS_0', attribute('VEC4', new Float32Array(part.w)));
    const bones = new Map();
    const skin = doc.createSkin().setInverseBindMatrices(attribute('MAT4', new Float32Array(rig.ibm.flat())));
    for (const { name: bone, parent, t } of rig.joints) {
      const joint = doc.createNode(bone).setTranslation(t);
      (bones.get(parent) ?? scene).addChild(joint);
      bones.set(bone, joint);
      skin.addJoint(joint);
    }
    node.setSkin(skin);
  }

  await compress(doc, name, colourSize > 1024 ? 14 : 12);
}

/** Scanned buildings: each part keeps its own texture; `turn` maps the source axes to the game's (+Z is the front). */
const BUILDINGS = {
  hall: { parts: ['hall'], size: 2048, quality: 74, turn: ([x, y, z]) => [-z * 1.6, (y + 1.5) * 1.6, (x + 3.5) * 1.6], turnNormal: ([x, y, z]) => [-z, y, x] },
  langya: { parts: ['langya-tower', 'langya-court'], size: 2048, quality: 76, turn: (v) => v, turnNormal: (v) => v },
};

async function packBuilding(name, { parts, size, quality, turn, turnNormal }) {
  const read = (f) => fs.readFile(path.join(process.env.BUILDING_OUT, f));
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene();
  const map = (raw, fn) => {
    const a = new Float32Array(raw);
    for (let i = 0; i < a.length; i += 3) a.set(fn(a.slice(i, i + 3)), i);
    return a;
  };
  for (const file of parts) {
    const blob = await read(`${file}.bin`);
    const part = Object.fromEntries(JSON.parse(await read(`${file}.head.json`)).map(([k, at, length]) => [k, blob.buffer.slice(blob.byteOffset + at, blob.byteOffset + at + length)]));
    const attribute = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    const has = (f) => read(f).then(() => true, () => false);
    let colour = sharp(await read(`${file}_c.png`)).removeAlpha();
    const material = doc.createMaterial(file).setDoubleSided(true).setRoughnessFactor(0.86).setMetallicFactor(0);
    if (await has(`${file}_a.png`)) {
      const shade = await sharp(await read(`${file}_a.png`)).removeAlpha().resize(size, size).linear(0.7, 76).toBuffer();
      colour = sharp(await colour.composite([{ input: shade, blend: 'multiply' }]).png().toBuffer());
      material.setNormalTexture(doc.createTexture('n').setMimeType('image/webp').setImage(await sharp(await read(`${file}_n.png`)).removeAlpha().webp({ quality: 62 }).toBuffer()));
    }
    material.setBaseColorTexture(doc.createTexture(`${file}-c`).setMimeType('image/webp').setImage(await colour.resize(size, size).webp({ quality, effort: 6 }).toBuffer()));
    const prim = doc.createPrimitive().setMaterial(material).setIndices(attribute('SCALAR', new Uint32Array(part.f)))
      .setAttribute('POSITION', attribute('VEC3', map(part.p, turn))).setAttribute('NORMAL', attribute('VEC3', map(part.n, turnNormal))).setAttribute('TEXCOORD_0', attribute('VEC2', new Float32Array(part.uv)));
    scene.addChild(doc.createNode(file).setMesh(doc.createMesh(file).addPrimitive(prim)));
  }
  await compress(doc, name, 14);
}

async function compress(doc, name, bits) {
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  doc.createExtension(EXTTextureWebP).setRequired(true);
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  await doc.transform(dedup(), reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ quantizePosition: bits, quantizeTexcoord: 12, quantizeNormal: 8, quantizeWeight: 8 }));
  await io.write(out(`${name}.glb`), doc);
  console.log(name, ...doc.getRoot().listTextures().map((x) => `${x.getName()}:${(x.getImage().length / 1024).toFixed(0)}`), ((await fs.stat(out(`${name}.glb`))).size / 1024).toFixed(0), 'KB');
}

const only = process.argv.slice(2);
const chosen = (name) => !only.length || only.includes(name);
await Promise.all([
  ...Object.entries(MODELS).filter(([, [name]]) => process.env.CLAY_OUT && chosen(name)).map(([file, spec]) => pack(file, spec)),
  ...Object.entries(BUILDINGS).filter(([name]) => process.env.BUILDING_OUT && chosen(name)).map(([name, spec]) => packBuilding(name, spec)),
]);
