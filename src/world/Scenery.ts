import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh,
  MeshLambertMaterial, ShaderMaterial, UniformsLib, UniformsUtils, Vector3, type Material, type Object3D, type Texture,
} from 'three';
import { FALL_DIR, LAKE, MESA } from '../shared/layout';
import { fbm, lerp, mulberry32 } from '../shared/math';
import { baseHeight } from '../shared/terrain';
import { glslColor, mood, sharedUniforms } from './atmosphere';
import { Builder, MAT } from './architecture/Builder';
import { hipRoof } from './architecture/parts';
import { bakeGeometry } from './Vegetation';
import { NO_REFLECT_LAYER } from './Water';

const FOG_VERTEX = /* glsl */ `#include <common>\n#include <fog_pars_vertex>`;
const FOG_FRAGMENT = /* glsl */ `#include <common>\n#include <fog_pars_fragment>`;
const OUTPUT = /* glsl */ `
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

function effectMaterial(noise: Texture, vertexShader: string, fragmentShader: string, extra: Partial<ShaderMaterial> = {}): ShaderMaterial {
  const m = new ShaderMaterial({ transparent: true, depthWrite: false, fog: true, uniforms: UniformsUtils.merge([UniformsLib.fog]), vertexShader, fragmentShader });
  m.uniforms.uTime = sharedUniforms.uTime;
  m.uniforms.uNoise = { value: noise };
  return Object.assign(m, extra);
}

/** Set dressing that is visual only: falls, mist, lotus, floating isles, petals and wildlife. */
export class Scenery {
  readonly group = new Group();
  /** Set pieces that only exist around the starting lake. */
  private readonly valley = new Group();
  private readonly flyers: { object: Object3D; centre: Vector3; radius: number; speed: number; phase: number; bank: number }[] = [];
  private readonly petals: Mesh<InstancedBufferGeometry, ShaderMaterial>;

  constructor(noise: Texture, architecture: Material) {
    this.valley.add(createWaterfall(noise), createMist(noise), createLotus(), createIsles(architecture));
    this.group.add(this.valley);
    this.petals = createPetals(noise);
    this.group.add(this.petals);
  }

  setPetals(count: number): void {
    this.petals.geometry.instanceCount = count;
    this.petals.visible = count > 0;
  }

  addDragon(source: Object3D): void {
    this.addFlyer(source, { scale: 1.7, centre: new Vector3(70, 92, -110), radius: 150, speed: 0.075, phase: 2.1, bank: 0.34, flap: 1.7, span: 6 });
  }

  addCranes(source: Object3D): void {
    for (let i = 0; i < 5; i++)
      this.addFlyer(source, {
        scale: 1.5, centre: new Vector3(-10 + (i % 3) * 5, 30 + i * 2.2, -20 + i * 6), radius: 62 + i * 5, speed: 0.13, phase: -i * 0.11, bank: 0.25, flap: 4.2, span: 1.2, color: '#efe9e4',
      });
  }

  private addFlyer(source: Object3D, o: { scale: number; centre: Vector3; radius: number; speed: number; phase: number; bank: number; flap: number; span: number; color?: string }): void {
    source.updateMatrixWorld(true);
    const holder = new Group();
    source.traverse((n) => {
      if (!(n instanceof Mesh)) return;
      const map = (n.material as { map?: Texture }).map ?? null;
      const material = new MeshLambertMaterial({ map, side: DoubleSide, color: o.color ?? '#ffffff' });
      material.onBeforeCompile = (s) => {
        s.uniforms.uTime = sharedUniforms.uTime;
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
          float wing = max( abs( position.x ) / ${o.span.toFixed(2)} - 0.08, 0.0 );
          float beat = uTime * ${o.flap.toFixed(2)} + ${(o.phase * 9).toFixed(2)};
          float glide = smoothstep( -0.35, 0.35, sin( beat * 0.19 ) );
          transformed.y += ( sin( beat - wing * 1.3 ) * glide + 0.22 ) * wing * ${(o.span * 0.42).toFixed(2)};`);
      };
      material.customProgramCacheKey = () => `flyer${o.span}${o.flap}${o.phase}`;
      const mesh = new Mesh(bakeGeometry(n), material);
      mesh.geometry.computeBoundingSphere();
      mesh.geometry.boundingSphere!.radius *= 1.4;
      holder.add(mesh);
    });
    holder.scale.setScalar(o.scale);
    this.valley.add(holder);
    this.flyers.push({ object: holder, centre: o.centre, radius: o.radius, speed: o.speed, phase: o.phase, bank: o.bank });
  }

  update(time: number, eye: Vector3, reach: number): void {
    this.valley.visible = Math.hypot(eye.x, eye.z) < reach + 260;
    if (!this.valley.visible) return;
    for (const f of this.flyers) {
      const a = time * f.speed + f.phase;
      const r = f.radius * (1 + 0.16 * Math.sin(a * 2.3));
      f.object.position.set(f.centre.x + Math.cos(a) * r, f.centre.y + Math.sin(a * 3.1) * 5, f.centre.z + Math.sin(a) * r * 0.82);
      f.object.rotation.set(0, -a, -f.bank, 'YXZ');
    }
  }
}

function createWaterfall(noise: Texture): Mesh {
  const [dx, dz] = FALL_DIR;
  const [px, pz] = [-dz, dx];
  const width = 8.5;
  const lip = MESA.top + 1.5;
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const ROWS = 14;
  const COLS = 6;
  const topY = baseHeight(MESA.x + dx * (MESA.top - 4), MESA.z + dz * (MESA.top - 4)) + 0.25;
  for (let j = 0; j <= ROWS; j++) {
    const t = j / ROWS;
    const fall = Math.max(0, (t - 0.12) / 0.88);
    const out = t < 0.12 ? lerp(MESA.top - 6, lip, t / 0.12) : lip + 7.5 * Math.sqrt(fall);
    const y = lerp(topY, -0.3, fall ** 1.35);
    for (let i = 0; i <= COLS; i++) {
      const s = i / COLS - 0.5;
      const spread = width * (0.8 + 0.4 * fall);
      const bow = (0.25 - s * s) * 3.2 * Math.min(1, fall * 4);
      const x = MESA.x + dx * (out + bow) + px * s * spread;
      const z = MESA.z + dz * (out + bow) + pz * s * spread;
      const ground = t > 0.12 && fall < 0.92 ? baseHeight(x, z) + 0.4 : -Infinity;
      position.push(x, Math.max(y, Math.min(ground, topY)), z);
      uv.push(i / COLS, fall);
      if (j < ROWS && i < COLS) {
        const a = j * (COLS + 1) + i;
        index.push(a, a + 1, a + COLS + 1, a + 1, a + COLS + 2, a + COLS + 1);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  const material = effectMaterial(noise, /* glsl */ `
    ${FOG_VERTEX}
    varying vec2 vUv;
    void main() {
      vUv = uv;
      vec4 mvPosition = viewMatrix * vec4( position, 1.0 );
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`, /* glsl */ `
    ${FOG_FRAGMENT}
    uniform sampler2D uNoise;
    uniform float uTime;
    varying vec2 vUv;
    void main() {
      float drop = sqrt( vUv.y );
      float a = texture2D( uNoise, vec2( vUv.x * 1.6, drop * 0.75 - uTime * 0.30 ) ).b;
      float b = texture2D( uNoise, vec2( vUv.x * 3.4 + 0.4, drop * 0.45 - uTime * 0.42 ) ).g;
      float strands = smoothstep( 0.18, 0.85, a * 0.6 + b * 0.55 );
      float edge = smoothstep( 0.0, 0.16, vUv.x ) * smoothstep( 1.0, 0.84, vUv.x );
      vec3 c = mix( vec3( 0.26, 0.31, 0.42 ), vec3( 1.02, 0.94, 0.95 ), strands );
      gl_FragColor = vec4( c, ( 0.42 + 0.58 * strands ) * smoothstep( 0.0, 0.35, edge * ( 0.35 + b ) ) );
      ${OUTPUT}
    }`, { side: DoubleSide });
  const mesh = new Mesh(g, material);
  mesh.renderOrder = 62;
  return mesh;
}

/** Billboards of drifting haze: dense under the falls, thin banks over the lake and valley floor. */
function createMist(noise: Texture): Mesh {
  const rnd = mulberry32(31);
  const items: number[][] = [];
  const base = [MESA.x + FALL_DIR[0] * (MESA.top + 11), MESA.z + FALL_DIR[1] * (MESA.top + 11)] as const;
  for (let i = 0; i < 9; i++) items.push([base[0] + (rnd() - 0.5) * 14, 2 + rnd() * 6, base[1] + (rnd() - 0.5) * 14, 9 + rnd() * 8, 0.42]);
  for (let i = 0; i < 20; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 150 + rnd() * 130;
    const [x, z] = [Math.cos(a) * d, Math.sin(a) * d];
    items.push([x, Math.max(0, baseHeight(x, z)) + 7, z, 38 + rnd() * 34, 0.26]);
  }
  const g = quadInstances(items.flat(), 5);
  const material = effectMaterial(noise, /* glsl */ `
    ${FOG_VERTEX}
    attribute vec4 item;
    attribute float power;
    uniform float uTime;
    varying vec2 vUv;
    varying float vPower;
    varying float vShift;
    void main() {
      vec4 mvPosition = viewMatrix * vec4( item.xyz, 1.0 );
      mvPosition.xy += position.xy * item.w * vec2( 1.0, 0.55 );
      vUv = position.xy;
      vShift = item.x * 0.13 + uTime * 0.008;
      vPower = power * smoothstep( item.w * 0.3, item.w * 1.3, - mvPosition.z );
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`, /* glsl */ `
    ${FOG_FRAGMENT}
    uniform sampler2D uNoise;
    varying vec2 vUv;
    varying float vPower;
    varying float vShift;
    void main() {
      float n = texture2D( uNoise, vUv * 0.22 + vec2( vShift, 0.2 ) ).r;
      float a = smoothstep( 1.0, 0.15, length( vUv ) ) * ( 0.35 + 0.65 * n ) * vPower;
      gl_FragColor = vec4( ${glslColor(mood.mist)}, a * ${mood.mistPower.toFixed(2)} );
      ${OUTPUT}
    }`);
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 65;
  mesh.layers.set(NO_REFLECT_LAYER);
  return mesh;
}

function quadInstances(data: number[], stride: 5): InstancedBufferGeometry {
  const count = data.length / stride;
  const item = new Float32Array(count * 4);
  const power = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    item.set(data.slice(i * stride, i * stride + 4), i * 4);
    power[i] = data[i * stride + 4]!;
  }
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('item', new InstancedBufferAttribute(item, 4));
  g.setAttribute('power', new InstancedBufferAttribute(power, 1));
  g.instanceCount = count;
  return g;
}

function createLotus(): Group {
  const rnd = mulberry32(88);
  const pads: Matrix4[] = [];
  const blooms: Matrix4[] = [];
  const m = new Matrix4();
  const clusters = [[-14, 74], [-52, 66], [8, 76], [88, 34], [84, 14], [96, 4], [-88, 40], [-96, -12], [-40, -68], [30, -76], [60, 56]] as const;
  for (const [cx, cz] of clusters)
    for (let i = 0; i < 34; i++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * 12;
      const [x, z] = [cx + Math.cos(a) * d, cz + Math.sin(a) * d];
      if (baseHeight(x, z) > -0.35 || Math.hypot(x / LAKE.rx, z / LAKE.rz) > 1.1 || Math.abs(x + 34) < 4.5) continue;
      const s = 0.4 + rnd() * 0.75;
      pads.push(m.makeRotationY(rnd() * 6.28).scale(new Vector3(s, 1, s)).setPosition(x, 0.025 + rnd() * 0.02, z).clone());
      if (rnd() < 0.2) blooms.push(m.makeRotationY(rnd() * 6.28).scale(new Vector3(0.6 + s * 0.4, 0.6 + s * 0.4, 0.6 + s * 0.4)).setPosition(x + s * 0.7, 0.05, z).clone());
    }

  const pad = fan(14, (k, n) => {
    const a = 0.16 + (k / n) * (Math.PI * 2 - 0.32);
    return [Math.cos(a), 0.05, Math.sin(a)];
  }, new Color('#2f4a22'), new Color('#6f8a3c'));
  const petals: number[] = [];
  const colors: number[] = [];
  const pink = new Color('#f08fb4');
  const pale = new Color('#ffe6ee');
  for (const [count, tilt, len, y] of [[8, 0.35, 0.3, 0.2], [7, 0.85, 0.27, 0.22], [5, 1.25, 0.2, 0.24]] as const)
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + tilt;
      const at = (r: number, side: number, up: number): number[] => {
        const w = side * 0.085;
        return [Math.cos(a) * r * Math.cos(tilt) - Math.sin(a) * w, y + r * Math.sin(tilt) + up, Math.sin(a) * r * Math.cos(tilt) + Math.cos(a) * w];
      };
      const [b, l, r, t] = [at(0.02, 0, 0), at(len * 0.55, -1, 0.02), at(len * 0.55, 1, 0.02), at(len, 0, 0.05)];
      petals.push(...b, ...l, ...r, ...l, ...t, ...r);
      for (const c of [pale, pale, pale, pale, pink, pale]) colors.push(c.r, c.g, c.b);
    }
  const bloom = new BufferGeometry();
  bloom.setAttribute('position', new BufferAttribute(new Float32Array(petals), 3));
  bloom.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  bloom.setAttribute('normal', new BufferAttribute(Float32Array.from({ length: petals.length }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3));

  const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  const group = new Group();
  for (const [g, list] of [[pad, pads], [bloom, blooms]] as const) {
    const mesh = new InstancedMesh(g, material, list.length);
    list.forEach((q, i) => mesh.setMatrixAt(i, q));
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    mesh.renderOrder = 61;
    mesh.layers.set(NO_REFLECT_LAYER);
    group.add(mesh);
  }
  return group;
}

function fan(n: number, rim: (k: number, n: number) => [number, number, number], centre: Color, edge: Color): BufferGeometry {
  const position = [0, 0, 0];
  const color = centre.toArray();
  const index: number[] = [];
  for (let k = 0; k <= n; k++) {
    position.push(...rim(k, n));
    color.push(...edge.toArray());
    if (k > 0) index.push(0, k + 1, k);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function createIsles(material: Material): Group {
  const group = new Group();
  const isles = [[-6, 128, -250, 26, 1], [84, 176, -330, 22, 2], [236, 142, -70, 24, 3], [-190, 120, -170, 17, 4]] as const;
  for (const [x, y, z, r, seed] of isles) {
    const b = new Builder(true);
    const radius = (a: number, t: number): number => r * (0.82 + 0.3 * fbm(Math.cos(a) * 1.4 + seed * 7, Math.sin(a) * 1.4, 3, 9)) * (t < 0.12 ? lerp(0.55, 1, t / 0.12) : (1 - (t - 0.12) / 0.88) ** 0.8 * (0.78 + 0.34 * fbm(Math.cos(a) * 3 + t * 5, Math.sin(a) * 3 + seed, 3, 13)) + 0.02);
    const shape = (u: number, v: number): [number, number, number] => {
      const a = -u * Math.PI * 2;
      const q = radius(a, v);
      const spike = v > 0.12 ? fbm(Math.cos(a) * 2.6 + seed, Math.sin(a) * 2.6, 2, 17) * 0.35 + 1 : 1;
      return [Math.cos(a) * q, v < 0.12 ? lerp(2.2, 0, v / 0.12) : -((v - 0.12) / 0.88) * r * 1.35 * spike, Math.sin(a) * q];
    };
    b.patch(26, 11, shape, (u, v) => [u * 8, v * 4], MAT.cliff, false, (u, v) => 0.65 + 0.6 * fbm(u * 26, v * 9, 2, seed));
    b.patch(20, 3, (u, v) => { const p = shape(u, 0.12 * (1 - v)); return [p[0] * (1 - v * 0.98), p[1] + 0.3 + v * 1.2, p[2] * (1 - v * 0.98)]; }, (u, v) => [u * 6, v * 3], MAT.moss);
    const rnd = mulberry32(seed * 13);
    for (let i = 0; i < 26; i++) {
      const a = rnd() * 6.28;
      const d = (0.3 + rnd() * 0.62) * r * 0.86;
      const s = 1.6 + rnd() * 2.4;
      b.moved(Math.cos(a) * d, 1.4, Math.sin(a) * d, () => {
        b.prism(0, 0, 0, s * 1.1, s * 0.8, s * 0.95, 6, MAT.moss, { smooth: true, cap: false });
        b.prism(0, 0, s * 1.1, s * 2, s * 0.95, 0.1, 6, MAT.moss, { smooth: true, cap: false });
      });
    }
    b.moved(0, 2.6, 0, () => {
      b.prism(0, 0, 0, 3.4, 2.6, 2.6, 4, MAT.window, { phase: Math.PI / 4, cap: false, bays: 2 });
      hipRoof(b, 3.6, 3.2, 3.4, 2.4, 0.9);
    });
    const mesh = new Mesh(b.build(), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
  }
  return group;
}

function createPetals(noise: Texture): Mesh<InstancedBufferGeometry, ShaderMaterial> {
  const rnd = mulberry32(3);
  const MAX = 260;
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 0, 0.55, 0.15, 1, 0, 0, 0, -0.55, 0.15]), 3));
  g.setIndex([0, 1, 3, 1, 2, 3]);
  g.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: MAX * 4 }, rnd), 4));
  const material = effectMaterial(noise, /* glsl */ `
    ${FOG_VERTEX}
    attribute vec4 seed;
    uniform float uTime;
    varying float vTone;
    varying float vFade;
    void main() {
      vec3 box = vec3( 38.0, 15.0, 38.0 );
      vec3 drift = vec3( uTime * 1.3, - uTime * ( 0.42 + seed.w * 0.4 ), uTime * 0.7 );
      vec3 p = seed.xyz * box + drift + vec3( sin( uTime * 0.9 + seed.w * 30.0 ), 0.0, cos( uTime * 0.7 + seed.w * 20.0 ) ) * 0.8;
      vec3 origin = cameraPosition - box * vec3( 0.5, 0.4, 0.5 );
      p = origin + mod( p - origin, box );
      float a = uTime * ( 1.4 + seed.w * 2.0 ) + seed.x * 30.0;
      float c = cos( a ), s = sin( a );
      vec3 q = position * ( 0.045 + seed.y * 0.035 );
      q = vec3( q.x * c - q.y * s, q.x * s + q.y * c, q.z );
      q = vec3( q.x, q.y * c - q.z * s, q.y * s + q.z * c );
      vTone = seed.z;
      float d = distance( p, cameraPosition );
      vFade = smoothstep( 1.0, 3.0, d ) * smoothstep( 19.0, 13.0, d );
      vec4 mvPosition = viewMatrix * vec4( p + q, 1.0 );
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`, /* glsl */ `
    ${FOG_FRAGMENT}
    varying float vTone;
    varying float vFade;
    void main() {
      gl_FragColor = vec4( mix( vec3( 0.90, 0.34, 0.66 ), vec3( 1.0, 0.68, 0.86 ), vTone ), vFade );
      ${OUTPUT}
    }`, { side: DoubleSide });
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 72;
  mesh.layers.set(NO_REFLECT_LAYER);
  return mesh;
}

