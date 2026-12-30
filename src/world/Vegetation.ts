import {
  AmbientLight, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh,
  LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, OrthographicCamera, Scene, ShaderMaterial, UniformsLib, UniformsUtils,
  Vector3, WebGLRenderTarget, type Material, type MeshStandardMaterial, type Object3D, type Texture, type WebGLRenderer,
} from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm, noise2 } from '../shared/math';
import { tileKey, tileOf, TILE_SIZE } from '../shared/config';
import { SCATTER_STRIDE, SPECIES, type Species } from '../shared/scatter';
import { OUTPUT_GLSL, glslColor, glslVec, mood, sharedUniforms } from './atmosphere';
import type { StreamedTile, TileLayer } from './TileStreamer';

type TreeSpecies = Exclude<Species, 'rock'>;
const TREES = SPECIES.filter((s): s is TreeSpecies => s !== 'rock');
type Range = readonly [Color, Color];
/** Leaf tints per palette: lush, autumn, frost, scorched, cinder. */
const TINTS: Record<TreeSpecies, readonly Range[]> = {
  pine: [
    [new Color('#7fb07a'), new Color('#b4d08f')], [new Color(0.62, 0.62, 0.3), new Color(0.9, 0.7, 0.3)],
    [new Color(1.5, 1.2, 3.6), new Color(3.1, 2.4, 7.5)], [new Color(0.42, 0.24, 0.24), new Color(0.75, 0.42, 0.3)],
  ],
  oak: [
    [new Color('#8fd070'), new Color('#d9e88a')], [new Color(2.5, 0.34, 0.16), new Color(3.3, 1.35, 0.2)],
    [new Color(2, 1.7, 3), new Color(3, 2.6, 4.4)], [new Color(1.1, 0.62, 0.4), new Color(1.5, 0.95, 0.5)],
  ],
  sakura: [
    [new Color(0.95, 0.5, 1.12), new Color(1.05, 0.78, 1.3)], [new Color(0.95, 0.16, 0.14), new Color(1.05, 0.42, 0.2)],
    [new Color(0.9, 0.95, 1.4), new Color(1, 1.1, 1.5)], [new Color(0.7, 0.4, 0.5), new Color(0.8, 0.5, 0.5)],
  ],
  bamboo: [[new Color('#c4e88f'), new Color('#eef7a8')]],
  palm: [[new Color(0.42, 0.5, 0.3), new Color(0.72, 0.72, 0.4)]],
};

const ROCK_TONE = [new Color(1, 1, 1), new Color(1.05, 0.9, 0.78), new Color(1.35, 1.45, 1.7), new Color(0.98, 0.56, 0.4), new Color(0.3, 0.27, 0.28)] as const;

export interface VegetationSettings {
  /** Distance at which full meshes give way to impostors. */
  meshDistance: number;
  farDistance: number;
  rockDistance: number;
  castShadow: boolean;
}

interface Lod { meshes: InstancedMesh[]; matrices: InstancedBufferAttribute; tints: InstancedBufferAttribute; capacity: number }
interface Layer { species: Species; near: Lod; far: Lod }
interface Patch { x: number; z: number; sets: Record<Species, { data: Float32Array; matrices: Float32Array; hidden: Set<number> | null }> }

const NEAR_CAPACITY: Record<Species, number> = { pine: 300, oak: 260, sakura: 120, bamboo: 200, palm: 220, rock: 420 };
const FAR_CAPACITY = 9000;
const HALF_TILE = TILE_SIZE / 2;

/**
 * Vegetation arrives per tile in flat arrays and is re-bucketed into two instanced LODs whenever the camera has moved or turned
 * enough. Culling happens on the CPU per instance, so nothing behind the camera reaches the vertex shader.
 */
export class Vegetation implements TileLayer {
  readonly group = new Group();
  private readonly layers: Layer[] = [];
  private readonly patches = new Map<number, Patch>();
  private cooldown = 0;
  private readonly lastEye = new Vector3(Infinity, 0, 0);
  private readonly lastDir = new Vector3();
  private dirty = true;
  private settings: VegetationSettings = { meshDistance: 60, farDistance: 480, rockDistance: 200, castShadow: true };
  instances = 0;

  constructor(detail: Texture) {
    this.addRocks(detail);
  }

  /** Trees stream in after the world is already playable. */
  addTrees(source: Object3D, renderer: WebGLRenderer): void {
    source.updateMatrixWorld(true);
    for (const species of TREES) {
      const root = source.getObjectByName(species);
      if (!root) throw new Error(`trees.glb is missing "${species}"`);
      const parts: { geometry: BufferGeometry; map: Texture; leaf: boolean }[] = [];
      root.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        const material = o.material as MeshStandardMaterial;
        parts.push({ geometry: bakeGeometry(o), map: material.map!, leaf: material.name.startsWith('leaf') });
      });
      const near = this.createLod(parts.map((p) => p.geometry), parts.map((p) => (p.leaf ? leafMaterial(p.map) : barkMaterial(p.map))), NEAR_CAPACITY[species]);
      const impostor = bakeImpostor(renderer, parts);
      const far = this.createLod([impostor.geometry], [impostor.material], FAR_CAPACITY);
      for (const m of near.meshes) m.receiveShadow = true;
      this.layers.push({ species, near, far });
    }
    this.applyShadow();
    this.dirty = true;
  }

  private addRocks(detail: Texture): void {
    const material = rockMaterial(detail);
    const near = this.createLod([rockGeometry(3)], [material], NEAR_CAPACITY.rock);
    const far = this.createLod([rockGeometry(1)], [material], 1500);
    for (const m of [...near.meshes, ...far.meshes]) m.receiveShadow = true;
    this.layers.push({ species: 'rock', near, far });
  }

  private createLod(geometries: BufferGeometry[], materials: Material[], capacity: number): Lod {
    const matrices = new InstancedBufferAttribute(new Float32Array(capacity * 16), 16).setUsage(DynamicDrawUsage);
    const tints = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage);
    const meshes = geometries.map((g, i) => {
      const m = new InstancedMesh(g, materials[i], 0);
      m.instanceMatrix = matrices;
      m.instanceColor = tints;
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      this.group.add(m);
      return m;
    });
    return { meshes, matrices, tints, capacity };
  }

  addTile(tile: StreamedTile): void {
    const sets = Object.fromEntries(SPECIES.map((s) => [s, { data: tile.scatter[s], matrices: composeMatrices(tile.scatter[s]), hidden: null }])) as Patch['sets'];
    this.patches.set(tileKey(tile.tx, tile.tz), { x: tile.tx * TILE_SIZE + HALF_TILE, z: tile.tz * TILE_SIZE + HALF_TILE, sets });
    this.dirty = true;
  }

  removeTile(key: number): void {
    this.patches.delete(key);
    this.dirty = true;
  }

  /** Hides or shows whatever is rooted at a node key. */
  hide(key: string, hidden: boolean): void {
    const [x, z] = key.split(',').map((v) => Number(v) / 10) as [number, number];
    const patch = this.patches.get(tileKey(tileOf(x), tileOf(z)));
    if (!patch) return;
    for (const species of SPECIES) {
      const set = patch.sets[species];
      for (let i = 0; i < set.data.length; i += SCATTER_STRIDE) {
        if (Math.abs(set.data[i]! - x) > 0.06 || Math.abs(set.data[i + 2]! - z) > 0.06) continue;
        if (hidden) (set.hidden ??= new Set()).add(i);
        else set.hidden?.delete(i);
        this.dirty = true;
        this.cooldown = 0;
        return;
      }
    }
  }

  /** A free-standing copy of one tree, rooted at the origin of the returned group. */
  detach(species: Species, scale: number, yaw: number, tint: Color): Group | null {
    const layer = this.layers.find((l) => l.species === species);
    if (!layer) return null;
    const group = new Group();
    const matrix = new Matrix4().makeRotationY(yaw).scale(new Vector3(scale, scale, scale));
    for (const source of layer.near.meshes) {
      const mesh = new InstancedMesh(source.geometry, source.material, 1);
      mesh.setMatrixAt(0, matrix);
      mesh.setColorAt(0, tint);
      mesh.frustumCulled = false;
      mesh.castShadow = source.castShadow;
      group.add(mesh);
    }
    return group;
  }

  /** Foliage colour of a tree from the tint stored in its scatter data. */
  tintAt(species: Species, x: number, z: number): Color {
    const data = this.patches.get(tileKey(tileOf(x), tileOf(z)))?.sets[species].data ?? new Float32Array();
    for (let i = 0; i < data.length; i += SCATTER_STRIDE) if (Math.abs(data[i]! - x) < 0.06 && Math.abs(data[i + 2]! - z) < 0.06) {
      const palette = Math.floor(data[i + 5]!);
      if (species === 'rock') return (ROCK_TONE[palette] ?? ROCK_TONE[0]).clone();
      const [a, b] = TINTS[species][Math.min(palette, 3)] ?? TINTS[species][0]!;
      return a.clone().lerp(b, data[i + 5]! - palette);
    }
    return new Color(1, 1, 1);
  }

  configure(settings: VegetationSettings): void {
    this.settings = settings;
    this.applyShadow();
    this.dirty = true;
  }

  private applyShadow(): void {
    for (const l of this.layers) for (const m of l.near.meshes) m.castShadow = this.settings.castShadow;
  }

  update(eye: Vector3, dir: Vector3, halfFov: number): void {
    this.cooldown--;
    const turned = eye.distanceToSquared(this.lastEye) >= 4 || dir.dot(this.lastDir) <= 0.992;
    if (!turned && (!this.dirty || this.cooldown > 0)) return;
    this.dirty = false;
    this.cooldown = 12;
    this.lastEye.copy(eye);
    this.lastDir.copy(dir);
    const flat = Math.hypot(dir.x, dir.z);
    const [fx, fz] = [dir.x / flat, dir.z / flat];
    // Steep pitch widens the visible ground wedge; margin also covers movement until the next refresh.
    const half = flat < 0.55 ? Math.PI : Math.min(Math.PI, halfFov / flat + 0.2);
    const cone = Math.cos(half);

    const visible: Patch[] = [];
    for (const p of this.patches.values()) {
      const [dx, dz] = [p.x - eye.x, p.z - eye.z];
      const d = Math.hypot(dx, dz);
      const r = HALF_TILE * Math.SQRT2;
      if (d - r > this.settings.farDistance) continue;
      if (d > r * 1.4 && Math.acos((dx * fx + dz * fz) / d) - Math.asin(r / d) > half) continue;
      visible.push(p);
    }
    this.instances = 0;
    for (const l of this.layers) this.bucket(l, visible, eye, fx, fz, cone);
  }

  private bucket(l: Layer, patches: readonly Patch[], eye: Vector3, fx: number, fz: number, cone: number): void {
    const rock = l.species === 'rock';
    const nearLimit = rock ? 34 : this.settings.meshDistance;
    const farLimit = rock ? this.settings.rockDistance : this.settings.farDistance;
    const tint = rock ? null : TINTS[l.species as TreeSpecies];
    let near = 0;
    let far = 0;
    for (const patch of patches) {
      const { data, matrices, hidden } = patch.sets[l.species];
      for (let o = 0, i = 0; o < data.length; o += SCATTER_STRIDE, i += 16) {
        if (hidden?.has(o)) continue;
        const dx = data[o]! - eye.x;
        const dz = data[o + 2]! - eye.z;
        const d = Math.hypot(dx, dz);
        if (d > (rock ? farLimit * Math.min(1.4, 0.35 + data[o + 3]! * 0.5) : farLimit)) continue;
        if (d > 26 && (dx * fx + dz * fz) / d < cone) continue;
        const close = d < nearLimit && near < l.near.capacity;
        const lod = close ? l.near : l.far;
        if (!close && far >= lod.capacity) continue;
        const at = close ? near++ : far++;
        const m = lod.matrices.array;
        for (let k = 0; k < 16; k++) m[at * 16 + k] = matrices[i + k]!;
        const palette = Math.floor(data[o + 5]!);
        const t = data[o + 5]! - palette;
        const c = lod.tints.array;
        if (tint) {
          const [a, b] = tint[Math.min(palette, 3)] ?? tint[0]!;
          c[at * 3] = a.r + (b.r - a.r) * t;
          c[at * 3 + 1] = a.g + (b.g - a.g) * t;
          c[at * 3 + 2] = a.b + (b.b - a.b) * t;
        } else {
          const tone = ROCK_TONE[palette] ?? ROCK_TONE[0];
          const shade = 0.8 + t * 0.4;
          c[at * 3] = tone.r * shade;
          c[at * 3 + 1] = tone.g * shade;
          c[at * 3 + 2] = tone.b * shade;
        }
      }
    }
    this.instances += near + far;
    commit(l.near, near);
    commit(l.far, far);
  }
}

function commit(lod: Lod, count: number): void {
  for (const m of lod.meshes) {
    m.count = count;
    m.visible = count > 0;
  }
  if (count === 0) return;
  for (const [attribute, size] of [[lod.matrices, 16], [lod.tints, 3]] as const) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count * size);
    attribute.needsUpdate = true;
  }
}

function composeMatrices(data: Float32Array): Float32Array {
  const count = data.length / SCATTER_STRIDE;
  const out = new Float32Array(count * 16);
  const m = new Matrix4();
  for (let i = 0; i < count; i++) {
    const o = i * SCATTER_STRIDE;
    const s = data[o + 3]!;
    m.makeRotationY(data[o + 4]!).scale(new Vector3(s, s, s)).setPosition(data[o]!, data[o + 1]!, data[o + 2]!).toArray(out, i * 16);
  }
  return out;
}

/** Bakes the node transform (meshopt quantisation lives there) into plain float attributes for instancing. */
export function bakeGeometry(mesh: Mesh): BufferGeometry {
  const g = new BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const src = mesh.geometry.getAttribute(name);
    if (!src) continue;
    const data = new Float32Array(src.count * src.itemSize);
    for (let i = 0; i < src.count; i++) for (let c = 0; c < src.itemSize; c++) data[i * src.itemSize + c] = src.getComponent(i, c);
    g.setAttribute(name, new BufferAttribute(data, src.itemSize));
  }
  g.setIndex(mesh.geometry.getIndex());
  return g.applyMatrix4(mesh.matrixWorld);
}

const WIND_GLSL = /* glsl */ `
#ifdef USE_INSTANCING
  vec3 anchor = instanceMatrix[ 3 ].xyz;
  float bend = position.y * position.y * 0.0011;
  float gust = sin( uTime * 1.1 + anchor.x * 0.07 + anchor.z * 0.05 ) + 0.5 * sin( uTime * 2.7 + anchor.x * 0.3 );
  transformed.xz += vec2( 0.8, 0.45 ) * gust * bend;
#endif`;

function barkMaterial(map: Texture): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ map });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = sharedUniforms.uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND_GLSL}`);
    // Bark ignores the foliage tint.
    s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '');
  };
  return m;
}

function leafMaterial(map: Texture): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ map, alphaTest: 0.42, side: DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = sharedUniforms.uTime;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND_GLSL}
        transformed += normal * sin( uTime * 3.1 + position.x * 2.3 + position.z * 1.9 ) * 0.035;`);
    s.fragmentShader = s.fragmentShader
      // Foliage dissolves right in front of the lens so it never hides the hero.
      .replace('#include <map_fragment>', '#include <map_fragment>\nif ( length( vViewPosition ) < 2.2 + 3.2 * fract( 52.98 * fract( dot( gl_FragCoord.xy, vec2( 0.0671, 0.00584 ) ) ) ) ) discard;')
      // Crown normals already describe the volume; flipping them per face would bring back card noise.
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <opaque_fragment>', /* glsl */ `
        float through = pow( max( dot( - normalize( vViewPosition ), directionalLights[ 0 ].direction ), 0.0 ), 3.0 );
        outgoingLight += diffuseColor.rgb * ${glslColor(mood.through)} * ( 0.08 + 0.5 * through );
        #include <opaque_fragment>`);
  };
  return m;
}

function rockMaterial(detail: Texture): MeshLambertMaterial {
  const m = new MeshLambertMaterial();
  m.onBeforeCompile = (s) => {
    s.uniforms.uDetail = { value: detail };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRock;\nvarying vec3 vRockN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRock = ( instanceMatrix * vec4( position, 1.0 ) ).xyz;
        vRockN = normalize( mat3( instanceMatrix ) * normal );`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uDetail;\nvarying vec3 vRock;\nvarying vec3 vRockN;')
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 w = pow( abs( vRockN ), vec3( 4.0 ) );
        w /= w.x + w.y + w.z;
        vec3 q = vRock * 0.24;
        vec3 dx = texture2D( uDetail, q.zy ).rgb, dy = texture2D( uDetail, q.xz ).rgb, dz = texture2D( uDetail, q.xy ).rgb;
        vec3 t = dx * w.x + dy * w.y + dz * w.z;
        vec3 stone = mix( vec3( 0.075, 0.060, 0.046 ), vec3( 0.50, 0.44, 0.35 ), t.b );
        float moss = smoothstep( 0.35, 0.85, vRockN.y + ( t.r - 0.5 ) * 0.7 );
        stone = mix( stone, mix( vec3( 0.040, 0.075, 0.018 ), vec3( 0.18, 0.27, 0.06 ), t.r ), moss * 0.7 );
        diffuseColor.rgb = stone * ( 1.0 - 0.5 * smoothstep( 0.45, -0.1, vRock.y ) );`);
  };
  return m;
}

function rockGeometry(detail: number): BufferGeometry {
  const src = new IcosahedronGeometry(1, detail);
  src.deleteAttribute('normal');
  src.deleteAttribute('uv');
  const g = mergeVertices(src, 1e-4);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const lump = 1 + 0.3 * fbm(x * 1.3 + 5, z * 1.3 + y * 1.7, 2, 3) + 0.09 * noise2(x * 4 + y * 3, z * 4, 9);
    const flat = Math.max(y, -0.35);
    p.setXYZ(i, x * lump * 1.12, flat * lump * 0.72, z * lump * 0.92);
  }
  g.computeVertexNormals();
  return g;
}

/** Renders the tree once into a small texture; distant instances become a single lit quad each. */
function bakeImpostor(renderer: WebGLRenderer, parts: { geometry: BufferGeometry; map: Texture; leaf: boolean }[]): { geometry: BufferGeometry; material: ShaderMaterial } {
  const scene = new Scene();
  scene.add(new AmbientLight(0xffffff, Math.PI));
  let radius = 0;
  let height = 0;
  for (const p of parts) {
    const material = p.leaf
      ? new MeshBasicMaterial({ map: p.map, alphaTest: 0.35, side: DoubleSide })
      : new MeshBasicMaterial({ map: p.map });
    scene.add(new Mesh(p.geometry, material));
    p.geometry.computeBoundingBox();
    const b = p.geometry.boundingBox!;
    radius = Math.max(radius, -b.min.x, b.max.x);
    height = Math.max(height, b.max.y);
  }
  const target = new WebGLRenderTarget(128, 256, { generateMipmaps: true, minFilter: LinearMipmapLinearFilter, anisotropy: 2 });
  const camera = new OrthographicCamera(-radius, radius, height, 0, 0.1, 100);
  camera.position.set(0, 0, 50);
  const clear = renderer.getClearColor(new Color());
  const alpha = renderer.getClearAlpha();
  renderer.setClearColor(0x3c4a28, 0);
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.setClearColor(clear, alpha);
  scene.traverse((o) => { if (o instanceof Mesh) (o.material as Material).dispose(); });

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-radius, 0, 0, radius, 0, 0, radius, height, 0, -radius, height, 0]), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const material = new ShaderMaterial({
    fog: true,
    side: DoubleSide,
    uniforms: UniformsUtils.merge([UniformsLib.fog, {}]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vLight;
      void main() {
        vec3 anchor = instanceMatrix[ 3 ].xyz;
        float scale = length( instanceMatrix[ 1 ].xyz );
        vec3 toEye = normalize( vec3( cameraPosition.x - anchor.x, 0.0, cameraPosition.z - anchor.z ) );
        vec3 right = vec3( toEye.z, 0.0, - toEye.x );
        float mirror = fract( anchor.x * 7.31 ) > 0.5 ? 1.0 : -1.0;
        vec3 world = anchor + ( right * position.x + vec3( 0.0, position.y, 0.0 ) ) * scale;
        vUv = vec2( ( uv.x - 0.5 ) * mirror + 0.5, uv.y );
        vTint = instanceColor;
        vec3 sun = ${glslVec(mood.light.toArray())};
        vLight = vec3( dot( sun, right ) * sign( position.x ), uv.y, max( dot( sun, toEye ), 0.0 ) );
        vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D map;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vLight;
      void main() {
        vec4 c = texture2D( map, vUv );
        if ( c.a < 0.38 ) discard;
        float sun = clamp( 0.35 + vLight.x * 0.45 + vLight.z * 0.35, 0.0, 1.0 ) * smoothstep( 0.1, 0.9, vLight.y );
        vec3 light = mix( ${glslColor(mood.groundLight)}, ${glslColor(mood.skyLight)}, 0.35 + 0.5 * vLight.y ) * ${(mood.ambient / Math.PI).toFixed(3)} + ${glslColor(mood.sunLight)} * sun * ${(mood.sunIntensity / Math.PI).toFixed(3)} + ${glslColor(mood.through)} * 0.12;
        gl_FragColor = vec4( c.rgb / max( c.a, 0.4 ) * vTint * light, 1.0 );
        ${OUTPUT_GLSL}
      }`,
  });
  material.uniforms.map = { value: target.texture };
  return { geometry, material };
}

