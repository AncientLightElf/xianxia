// Packs the models shown only on characters.html.  usage: node tools/build-gallery.mjs <output> <input.glb> [triangles] [texture size]
import fs from 'node:fs/promises';
import sharp from 'sharp';
import { dedup, meshopt, prune, simplify, unpartition, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier, io, triangles } from './lib.mjs';

const [output, input, budget = 0, size = 1024] = process.argv.slice(2);
const doc = await io.read(input);

const ratio = Number(budget) / triangles(doc);
if (budget && ratio < 1) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.01 }));
for (const tex of doc.getRoot().listTextures()) {
  const image = sharp(Buffer.from(tex.getImage())).resize(Number(size), Number(size), { fit: 'inside', withoutEnlargement: true });
  tex.setImage(await image.webp({ quality: 82, alphaQuality: 90, effort: 5 }).toBuffer()).setMimeType('image/webp');
}
await doc.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }), unpartition());
const bin = await io.writeBinary(doc);
await fs.writeFile(output, bin);
console.log(output, `${(bin.length / 1024).toFixed(0)} KB`, `${triangles(doc)} tris`);
