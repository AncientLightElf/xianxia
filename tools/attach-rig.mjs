/**
 * Puts the skeletons from tools/clay/autorig.py into the models that shipped without one. Shape, colours and vertex order stay as they were.
 * usage: RIGS=<folder with rig/> node tools/attach-rig.mjs [asset name…]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, dequantize, join, prune, quantize, reorder } from '@gltf-transform/functions';
import { MeshoptEncoder, io, out } from './lib.mjs';

const gallery = (f) => out(`../gallery/${f}`);
const NPC = ['qinglan', 'merchant', 'ascetic', 'raider', 'binder', 'trapper', 'bandit', 'twin', 'reaver', 'scribe', 'fiend'];
const SCULPTS = ['thunder-saint', 'celestial-arbiter', 'tomb-king', 'furnace-warden', 'oath-guardian', 'crimson-construct', 'briar-matriarch', 'kiln-titan', 'mountain-ape', 'lava-golem',
  'storm-dragon', 'flame-dragon', 'stele-tortoise', 'jade-monitor', 'root-fiend', 'frost-pup', 'spirit-crane', 'flame-lizard', 'talisman-golem'];
/** The game flies and spawns these unrigged, so the rigged ones are copies. */
const COPIES = { crane: 'crane', golem: 'golem', dragon: 'wraith' };
const JOBS = [...NPC.map((n) => [n, gallery(`${n}.glb`), gallery(`${n}.glb`)]), ...SCULPTS.map((n) => [n, out(`${n}.glb`), out(`${n}.glb`)]), ...Object.entries(COPIES).map(([n, to]) => [n, out(`${n}.glb`), gallery(`${to}.glb`)])];

export async function attach(doc, name) {
  const read = (ext) => fs.readFile(path.join(process.env.RIGS, 'rig', name + ext));
  const rig = JSON.parse(await read('.json'));
  const blob = await read('.w');
  const table = new Float32Array(blob.buffer, blob.byteOffset, blob.length / 4);
  await doc.transform(dequantize());
  const root = doc.getRoot();
  const buffer = root.listBuffers()[0];
  const scene = root.listScenes()[0];
  const attribute = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);

  let at = 0;
  const meshes = root.listNodes().filter((n) => n.getMesh());
  const [v, n] = [[0, 0, 0], [0, 0, 0]];
  for (const node of meshes) {
    const m = node.getWorldMatrix();
    for (const prim of node.getMesh().listPrimitives()) {
      const [position, normal] = [prim.getAttribute('POSITION').clone(), prim.getAttribute('NORMAL').clone()];
      const count = position.getCount();
      const [joints, weights] = [new Uint8Array(count * 4), new Float32Array(count * 4)];
      for (let i = 0; i < count; i++, at++) {
        position.getElement(i, v);
        position.setElement(i, [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] - rig.origin[r]));
        normal.getElement(i, n);
        const turned = [0, 1, 2].map((r) => m[r] * n[0] + m[4 + r] * n[1] + m[8 + r] * n[2]);
        const size = Math.hypot(...turned) || 1;
        normal.setElement(i, turned.map((x) => x / size));
        joints.set(table.subarray(at * 8, at * 8 + 4), i * 4);
        weights.set(table.subarray(at * 8 + 4, at * 8 + 8), i * 4);
      }
      prim.setAttribute('POSITION', position).setAttribute('NORMAL', normal).setAttribute('JOINTS_0', attribute('VEC4', joints)).setAttribute('WEIGHTS_0', attribute('VEC4', weights));
    }
  }
  if (at * 8 !== table.length) throw new Error(`${name}: ${at} vertices, ${table.length / 8} rigged`);

  const bones = new Map();
  const skin = doc.createSkin(name).setInverseBindMatrices(attribute('MAT4', new Float32Array(rig.joints.flatMap((_, b) => {
    // Rotation is stored column by column, so its rows here are the bind axes.
    const [r, p] = [rig.bind[b], rig.at[b]];
    const turned = [0, 1, 2].map((i) => -(r[i] * p[0] + r[3 + i] * p[1] + r[6 + i] * p[2]));
    return [r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, ...turned, 1];
  }))));
  for (const { name: bone, parent, t } of rig.joints) {
    const joint = doc.createNode(bone).setTranslation(t);
    (bones.get(parent) ?? scene).addChild(joint);
    bones.set(bone, joint);
    skin.addJoint(joint);
  }
  skin.setSkeleton(bones.get(rig.joints[0].name));
  for (const node of meshes) {
    scene.addChild(node);
    node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]).setSkin(skin);
  }
  await doc.transform(prune({ keepAttributes: true, keepLeaves: true }));
  return doc;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const only = process.argv.slice(2);
  for (const [name, from, to] of JOBS.filter(([n]) => !only.length || only.includes(n))) {
    const doc = await io.read(process.env.FROM ? path.join(process.env.FROM, path.basename(from)) : from);
    if (doc.getRoot().listSkins().length) { console.log(name, 'already rigged'); continue; }
    await attach(doc, name);
    doc.createExtension(KHRMeshQuantization).setRequired(true);
    doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
    await doc.transform(dedup(), join({ keepNamed: false }), reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ quantizePosition: 14, quantizeTexcoord: 12, quantizeNormal: 8, quantizeWeight: 8 }), prune({ keepLeaves: true }));
    await io.write(to, doc);
    console.log(name, ((await fs.stat(to)).size / 1024).toFixed(0), 'KB', doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).length, 'parts');
  }
}
