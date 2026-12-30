/**
 * Writes every character, mount and creature as plain glTF 2.0 for other engines: metres, no compression extensions, JPEG textures, clips included.
 * usage: CLIPS=<from bake-clips.cjs> CLAY_OUT=<baked textures> RIGS=<autorig output> FROM=<unrigged originals> node tools/export-models.mjs <output folder> [name…]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { dequantize, prune, unpartition } from '@gltf-transform/functions';
import { attach } from './attach-rig.mjs';
import { bakeFactor, bakeTint } from './bake-tint.mjs';
import { io, out, triangles } from './lib.mjs';

const { CLIPS, CLAY_OUT, FROM } = process.env;
const [folder, ...only] = process.argv.slice(2);
const own = (file) => ({ from: out(file) });
const raw = (file) => ({ from: path.join(FROM, `${file}.glb`), rig: file });
const clay = (id, label, tall) => [label, { ...raw(id), clips: id, ...(tall && { tall }) }];
/** folder -> [file name, source; `tall` scales height-1 sculpts to metres, `clay` names their full-size textures] */
const MODELS = {
  '1-Characters': [
    ['Renegade_Immortal', { ...own('player-hd.glb'), clips: 'player-hd', tinted: (u, v) => u > 0.375 && v > 0.625 }], ['Azure_Disciple', { ...own('hero-azure.glb'), clips: 'hero-azure', clay: 'qinglan_concept' }], ['Midnight_Blade', { ...own('hero-crimson.glb'), clips: 'hero-crimson', clay: 'oath_4' }],
    ['Shadow_Sword_Lord', { ...own('hero-shadow.glb'), clips: 'hero-shadow', clay: 'wb_shadow_sword_lord' }], ['Wandering_Swordsaint', { ...own('hero-wanderer.glb'), clips: 'hero-wanderer', clay: 'wb_rogue_swordmaster' }],
    ['Mirror_Sage', { ...own('hero-mirror.glb'), clips: 'hero-mirror', clay: 'myth_mirror' }],
  ],
  '2-NPC': [
    clay('qinglan', 'Qinglan_Traveler'), clay('merchant', 'Wandering_Merchant'), clay('ascetic', 'Stele_Ascetic'), clay('raider', 'Tomb_Raider'), clay('binder', 'Array_Binder'), clay('trapper', 'Talisman_Trapper'),
    clay('bandit', 'Bamboo_Bandit'), clay('twin', 'Twin_Raider'), clay('reaver', 'Mine_Reaver'), clay('scribe', 'Mirror_Scribe'), clay('fiend', 'Wood_Fiend'),
  ],
  '3-Mounts': [
    ['Spirit_Horse', { ...own('horse.glb'), nested: true, tall: 0.0112 }], ['Sacred_Stag', { ...own('valley-spirit.glb'), clips: 'valley-spirit', clay: 'valley_spirit', tall: 2.3 }], ['Frost_Wolf_King', { ...own('frost-wolf.glb'), clips: 'frost-wolf', clay: 'wb_frost_wolf_king', tall: 1.85 }],
    ['Celestial_Winged_Lion', { ...own('cloud-lion.glb'), clips: 'cloud-lion', clay: 'cloud_boss', tall: 2.5 }], ['Auspicious_Sky_Beast', { ...own('sky-beast.glb'), clips: 'sky-beast', clay: 'sky_beast', tall: 2.1 }],
    ['Void_Roc', { ...own('void-roc.glb'), clips: 'void-roc', clay: 'wb_void_roc_lord', tall: 3.6 }], ['Wraith_Dragon', { ...raw('dragon'), clips: 'wraith', tall: 0.95 }],
  ],
  '4-Guardians': [
    ['thunder-saint', 'Thunder_Saint', 'wb_thunder_dragon_saint', 4.5], ['celestial-arbiter', 'Celestial_Arbiter', 'wb_celestial_arbiter', 3.4], ['tomb-king', 'Tomb_King', 'wb_tomb_corpse_king', 3.4], ['furnace-warden', 'Furnace_Warden', 'wb_furnace_warden', 3.2],
    ['oath-guardian', 'Oath_Guardian', 'oath_5', 2.9], ['crimson-construct', 'Crimson_Construct', 'wb_crimson_construct', 3], ['briar-matriarch', 'Briar_Matriarch', 'wb_briar_matriarch', 3.4], ['kiln-titan', 'Kiln_Titan', 'myth_kiln', 3.6],
    ['mountain-ape', 'Mountain_Ape', 'myth_ape', 3.2], ['lava-golem', 'Lava_Golem', 'lava_golem', 3.6],
  ].map(([id, label, texture, tall]) => [label, { ...raw(id), clips: id, clay: texture, tall }]),
  '5-Creatures': [
    ...[['storm-dragon', 'Storm_Dragon', 'myth_storm', 7], ['flame-dragon', 'Flame_Dragon', 'wb_magma_drake_lord', 7], ['stele-tortoise', 'Stele_Tortoise', 'phantom_guardian', 2.4], ['jade-monitor', 'Jade_Monitor', 'jade_monitor', 1.7],
      ['root-fiend', 'Root_Fiend', 'root_fiend', 2.4], ['frost-pup', 'Frost_Pup', 'pet_frost_wolf', 0.8], ['spirit-crane', 'Spirit_Crane', 'pet_spirit_crane', 0.7], ['flame-lizard', 'Flame_Lizard', 'pet_flame_lizard', 0.9], ['talisman-golem', 'Talisman_Golem', 'pet_talisman_golem', 2],
    ].map(([id, label, texture, tall]) => [label, { ...raw(id), clips: id, clay: texture, tall }]),
    clay('golem', 'Stone_Golem_LowPoly', 2.4), clay('crane', 'Crane_LowPoly', 1.3),
  ],
};

const times = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i % 4)] * b[(i >> 2) * 4 + k], 0));
/** Inverse of a matrix made of a rotation, one scale and a move. */
function inverse(m) {
  const s = m[0] ** 2 + m[1] ** 2 + m[2] ** 2;
  const r = [0, 1, 2].map((c) => [0, 1, 2].map((k) => m[c * 4 + k] / s));
  const t = [0, 1, 2].map((c) => -(r[c][0] * m[12] + r[c][1] * m[13] + r[c][2] * m[14]));
  return [r[0][0], r[1][0], r[2][0], 0, r[0][1], r[1][1], r[2][1], 0, r[0][2], r[1][2], r[2][2], 0, ...t, 1];
}

/** Packed skins keep their unpacking step in the bind matrices; this moves it back into the vertices. */
async function settle(doc, clayName) {
  const [skin] = doc.getRoot().listSkins();
  const binds = skin.getInverseBindMatrices();
  const packed = skin.listJoints().map((_, i) => binds.getElement(i, []));
  const plain = clayName ? JSON.parse(await fs.readFile(path.join(CLAY_OUT, `${clayName}.json`))).ibm.flat() : null;
  const unpack = packed.map((m, i) => times(plain ? inverse(plain.slice(i * 16, i * 16 + 16)) : skin.listJoints()[i].getWorldMatrix(), m));
  const drift = Math.max(...unpack.flatMap((m) => m.map((v, k) => Math.abs(v - unpack[0][k]))));
  if (drift > 0.01) throw new Error(`rest and bind pose differ by ${drift}`);
  const u = unpack[0];
  const back = inverse(u);
  const p = [];
  for (const position of new Set(doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).map((q) => q.getAttribute('POSITION')))) for (let i = 0; i < position.getCount(); i++) {
    position.getElement(i, p);
    position.setElement(i, [0, 1, 2].map((r) => u[r] * p[0] + u[4 + r] * p[1] + u[8 + r] * p[2] + u[12 + r]));
  }
  packed.forEach((m, i) => binds.setElement(i, times(m, back)));
}

/** The horse hangs below empty nodes that cancel out; only its skeleton is kept, and its gaits get the names the others use. */
async function flatten(doc) {
  await doc.transform(dequantize());
  const root = doc.getRoot();
  const joints = new Set(root.listSkins()[0].listJoints());
  const top = [...joints].find((j) => !joints.has(j.getParentNode()));
  const [scene] = root.listScenes();
  const meshes = root.listNodes().filter((n) => n.getMesh());
  for (const clip of root.listAnimations()) {
    clip.setName({ idle: 'Idle', walk: 'Walk', gallop: 'Run' }[clip.getName()]);
    for (const c of clip.listChannels()) if (!joints.has(c.getTargetNode())) c.dispose();
  }
  for (const n of [top, ...meshes]) scene.addChild(n);
  for (const n of root.listNodes()) if (!joints.has(n) && !n.getMesh()) n.dispose();
  for (const node of meshes) unscale(node);
}

/** The packed file keeps its unpacking step in the bind matrices; this moves it into the vertices, where importers look for it. The first joint sits at the origin. */
function unscale(node) {
  const skin = node.getSkin();
  const binds = skin.getInverseBindMatrices();
  const m = binds.getElement(0, []);
  const k = Math.hypot(m[0], m[1], m[2]);
  for (const prim of node.getMesh().listPrimitives()) {
    const at = prim.getAttribute('POSITION');
    for (let i = 0; i < at.getCount(); i++) at.setElement(i, at.getElement(i, []).map((v, c) => v * k + m[12 + c]));
  }
  for (let i = 0; i < binds.getCount(); i++) {
    const b = binds.getElement(i, []).map((v, c) => (c < 12 ? v / k : v));
    for (let r = 0; r < 3; r++) b[12 + r] -= b[r] * m[12] + b[4 + r] * m[13] + b[8 + r] * m[14];
    binds.setElement(i, b);
  }
}

function resize(doc, k) {
  const root = doc.getRoot();
  const grow = (accessor, from = 0) => { const v = []; for (let i = 0; i < accessor.getCount(); i++) { accessor.getElement(i, v); for (let c = from; c < from + 3; c++) v[c] *= k; accessor.setElement(i, v); } };
  for (const a of new Set(root.listMeshes().flatMap((m) => m.listPrimitives()).map((p) => p.getAttribute('POSITION')))) grow(a);
  for (const s of root.listSkins()) grow(s.getInverseBindMatrices(), 12);
  for (const j of new Set(root.listSkins().flatMap((s) => s.listJoints()))) j.setTranslation(j.getTranslation().map((v) => v * k));
  const moves = root.listAnimations().flatMap((a) => a.listChannels()).filter((c) => c.getTargetPath() === 'translation').map((c) => c.getSampler().getOutput());
  for (const a of new Set(moves)) grow(a);
}

async function textures(doc, clayName) {
  const material = doc.getRoot().listMaterials()[0];
  const full = clayName && {
    c: [material.getBaseColorTexture(), 2048, (s) => s.modulate({ brightness: 0.83 })], n: [material.getNormalTexture(), 2048], m: [material.getMetallicRoughnessTexture(), 1024], e: [material.getEmissiveTexture(), 1024],
  };
  if (full) for (const [suffix, [texture, size, grade = (s) => s]] of Object.entries(full)) {
    if (!texture) continue;
    const image = grade(sharp(path.join(CLAY_OUT, `${clayName}_${suffix}.png`)).removeAlpha().resize(size, size, { fit: 'inside', withoutEnlargement: true }));
    texture.setImage(await image.jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toBuffer()).setMimeType('image/jpeg');
  }
  for (const texture of doc.getRoot().listTextures()) if (texture.getMimeType() === 'image/webp') {
    const image = sharp(Buffer.from(texture.getImage()));
    const { isOpaque } = await image.stats();
    texture.setImage(await (isOpaque ? image.removeAlpha().jpeg({ quality: 92, chromaSubsampling: '4:4:4' }) : image.png({ palette: false })).toBuffer()).setMimeType(isOpaque ? 'image/jpeg' : 'image/png');
  }
}

async function animate(doc, file, k) {
  const root = doc.getRoot();
  const buffer = root.listBuffers()[0];
  const joints = new Map(root.listSkins()[0].listJoints().map((j) => [j.getName(), j]));
  const accessor = (type, values, scale = 1) => doc.createAccessor().setType(type).setArray(Float32Array.from(values, (v) => v * scale)).setBuffer(buffer);
  for (const { name, tracks } of JSON.parse(await fs.readFile(file))) {
    const clip = doc.createAnimation(name);
    const clocks = new Map();
    for (const t of tracks) {
      const joint = joints.get(t.bone);
      if (!joint) throw new Error(`${file}: no bone ${t.bone}`);
      const id = t.times.join();
      if (!clocks.has(id)) clocks.set(id, accessor('SCALAR', t.times));
      const move = t.path === 'position';
      const sampler = doc.createAnimationSampler().setInput(clocks.get(id)).setOutput(accessor(move ? 'VEC3' : 'VEC4', t.values, move ? k : 1)).setInterpolation('LINEAR');
      clip.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(joint).setTargetPath(move ? 'translation' : 'rotation').setSampler(sampler));
    }
  }
}

const listed = await fs.readdir(CLIPS);
const report = [];
for (const [group, models] of Object.entries(MODELS)) {
  await fs.mkdir(path.join(folder, group), { recursive: true });
  for (const [label, m] of models) {
    if (only.length && !only.includes(label)) continue;
    const doc = await io.read(m.from);
    const root = doc.getRoot();
    if (m.rig) await attach(doc, m.rig);
    else if (m.nested) await flatten(doc);
    else { await doc.transform(dequantize()); await settle(doc, group.startsWith('1') ? m.clay : undefined); }
    const k = m.tall ?? 1;
    if (k !== 1) resize(doc, k);
    if (m.clips) await animate(doc, path.join(CLIPS, listed.find((f) => f.endsWith(`.${m.clips}.json`))), k);
    await textures(doc, m.clay);
    if (m.tinted) await bakeTint(doc, m.tinted);
    for (const mat of root.listMaterials()) await bakeFactor(mat);
    const materials = root.listMaterials();
    materials.forEach((mat, i) => {
      const own = materials.length > 1 ? `${label}_${i + 1}` : label;
      mat.setName(own);
      for (const [role, t] of [['Emissive', mat.getEmissiveTexture()], ['ORM', mat.getOcclusionTexture()], ['ORM', mat.getMetallicRoughnessTexture()], ['Normal', mat.getNormalTexture()], ['BaseColor', mat.getBaseColorTexture()]]) t?.setName(`${own}_${role}`);
    });
    const scene = root.listScenes()[0].setName(label);
    const top = doc.createNode(label);
    for (const child of scene.listChildren()) top.addChild(child);
    scene.addChild(top);
    // A skinned mesh ignores the nodes above it, so it stands beside its skeleton.
    for (const node of root.listNodes()) if (node.getMesh() && node.getSkin()) scene.addChild(node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
    for (const mesh of root.listMeshes()) if (!m.rig || root.listMeshes().length === 1) mesh.setName(`${label}_Mesh`);
    for (const e of root.listExtensionsUsed()) if (/quantization|meshopt|webp/i.test(e.extensionName)) e.dispose();
    root.getAsset().generator = 'Immortal Realms export';
    await doc.transform(prune({ keepLeaves: true }), unpartition());
    const bin = await io.writeBinary(doc);
    await fs.writeFile(path.join(folder, group, `${label}.glb`), bin);
    report.push({ group, label, triangles: Math.round(triangles(doc)), bones: root.listSkins()[0].listJoints().length, clips: root.listAnimations().map((a) => a.getName()), mb: +(bin.length / 1048576).toFixed(1), extensions: root.listExtensionsUsed().map((e) => e.extensionName) });
    console.log(label, JSON.stringify({ ...report.at(-1), clips: report.at(-1).clips.length }));
  }
}
if (!only.length) await fs.writeFile(path.join(folder, 'report.json'), JSON.stringify(report));
