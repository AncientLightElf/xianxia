// Flat positions, indices and part names of a GLB, in the height-1 space the joints are placed in.
import fs from 'node:fs/promises'; import path from 'node:path';
import { io } from '../lib.mjs';
for (const f of process.argv.slice(2)) {
  const doc = await io.read(f); const P=[],F=[],parts=[]; let c=0;
  const v=[0,0,0];
  for (const node of doc.getRoot().listNodes()) { const mesh=node.getMesh(); if(!mesh) continue; const m=node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) { const a=p.getAttribute('POSITION'), n=a.getCount(); parts.push([node.getName(),c,n]);
      for(let i=0;i<n;i++){a.getElement(i,v);for(let r=0;r<3;r++)P.push(m[r]*v[0]+m[4+r]*v[1]+m[8+r]*v[2]+m[12+r]);}
      for(const i of p.getIndices().getArray())F.push(i+c); c+=n; } }
  const name=path.basename(f,'.glb'); await fs.writeFile(`raw/${name}.p`,new Float32Array(P)); await fs.writeFile(`raw/${name}.f`,new Uint32Array(F)); await fs.writeFile(`raw/${name}.json`,JSON.stringify(parts)); }
