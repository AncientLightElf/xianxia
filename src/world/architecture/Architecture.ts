import {
  AdditiveBlending, BufferAttribute, BufferGeometry, DataArrayTexture, Group, LinearFilter, LinearMipmapLinearFilter, LOD, Matrix4, Mesh, MeshLambertMaterial,
  Points, RepeatWrapping, RGBAFormat, ShaderMaterial, SRGBColorSpace, UniformsLib, UniformsUtils, Vector3, type Object3D,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PlacedStructure } from '../../shared/collision';
import { mood, sharedUniforms } from '../atmosphere';
import { tileKey, tileOf } from '../../shared/config';
import type { StreamedTile, TileLayer } from '../TileStreamer';
import { bakeGeometry } from '../Vegetation';
import { Builder } from './Builder';
import { RECIPES } from './structures';

/** Splits the vertical strip into array layers so every building shares one material with per-vertex surfaces. */
export function createLayerTexture(image: HTMLImageElement | ImageBitmap): DataArrayTexture {
  const size = image.width;
  const depth = Math.round(image.height / size);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0);
  const strip = ctx.getImageData(0, 0, size, image.height).data;
  const data = new Uint8Array(strip.length);
  const row = size * 4;
  for (let l = 0; l < depth; l++) for (let y = 0; y < size; y++) data.set(strip.subarray((l * size + y) * row, (l * size + y + 1) * row), (l * size + (size - 1 - y)) * row);
  const texture = new DataArrayTexture(data, size, size, depth);
  texture.format = RGBAFormat;
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export function createArchitectureMaterial(layers: DataArrayTexture): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (s) => {
    s.uniforms.uLayers = { value: layers };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 surface;\nvarying vec3 vLayer;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLayer = vec3( uv, surface.x );\nvGlow = surface.y;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nprecision highp sampler2DArray;\nuniform sampler2DArray uLayers;\nvarying vec3 vLayer;\nvarying float vGlow;')
      .replace('#include <map_fragment>', 'vec3 texel = texture( uLayers, vec3( vLayer.xy, floor( vLayer.z + 0.5 ) ) ).rgb;\ndiffuseColor.rgb *= texel;')
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += diffuseColor.rgb * vGlow * smoothstep( 0.12, 0.5, max( texel.r, texel.g ) ) * ${(0.25 + 1.25 * mood.lamps).toFixed(3)};`);
  };
  // three only emits the uv attribute when a map is present.
  material.defines = { USE_UV: '' };
  return material;
}

interface Site { group: Group; queue: PlacedStructure[]; flames: Vector3[]; golems: PlacedStructure[]; geometries: BufferGeometry[] }

/** Buildings are assembled when their tile streams in, one per frame, and released with it. */
export class Architecture implements TileLayer {
  readonly group = new Group();
  private readonly sites = new Map<number, Site>();
  /** Simple versions that give way to a detailed model up close. */
  private readonly standIns = new Map<PlacedStructure, Object3D>();
  private readonly replaced = new WeakSet<PlacedStructure>();
  private statue: { geometry: BufferGeometry; scale: number } | null = null;

  constructor(private readonly material: MeshLambertMaterial) {}

  addTile(tile: StreamedTile): void {
    const key = tileKey(tile.tx, tile.tz);
    if (tile.structures.length === 0 || this.sites.has(key)) return;
    const site: Site = { group: new Group(), queue: [...tile.structures], flames: [], golems: [], geometries: [] };
    this.sites.set(key, site);
    this.group.add(site.group);
  }

  removeTile(key: number): void {
    const site = this.sites.get(key);
    if (!site) return;
    this.sites.delete(key);
    this.group.remove(site.group);
    for (const g of site.geometries) g.dispose();
    for (const s of this.standIns.keys()) if (tileKey(tileOf(s.x), tileOf(s.z)) === key) this.standIns.delete(s);
  }

  setStandIn(s: PlacedStructure, visible: boolean): void {
    if (visible) this.replaced.delete(s);
    else this.replaced.add(s);
    const o = this.standIns.get(s);
    if (o) o.visible = visible;
  }

  get pending(): number {
    let n = 0;
    for (const s of this.sites.values()) n += s.queue.length;
    return n;
  }

  /** Builds at most one queued structure. */
  update(): void {
    for (const site of this.sites.values()) {
      const s = site.queue.shift();
      if (!s) continue;
      if (s.kind === 'golem') {
        site.golems.push(s);
        this.placeStatue(site, s);
      } else this.assemble(site, s);
      if (site.queue.length === 0 && site.flames.length > 0) {
        const halos = createHalos(site.flames);
        site.geometries.push(halos.geometry);
        site.group.add(halos);
      }
      return;
    }
  }

  private assemble(site: Site, s: PlacedStructure): void {
    const recipe = RECIPES[s.kind];
    if (!recipe) return;
    const place = new Matrix4().makeRotationY(s.rot).setPosition(s.x, s.y, s.z);
    const fine = new Builder(true);
    recipe(fine, s);
    site.flames.push(...fine.flames.map((f) => f.clone().applyMatrix4(place)));
    const coarse = new Builder(false);
    recipe(coarse, s);
    const lod = new LOD();
    lod.name = s.kind;
    const reach = Math.max(s.w, s.d);
    lod.addLevel(this.mesh(site, fine.build(), true), 0);
    if (s.kind === 'stoneLantern') lod.addLevel(new Group(), 150);
    else lod.addLevel(this.mesh(site, coarse.build(), false), 45 + reach * 2.2, 0.08);
    lod.applyMatrix4(place);
    lod.updateMatrixWorld(true);
    lod.traverse((o) => { o.matrixAutoUpdate = false; });
    site.group.add(lod);
    if (s.kind === 'hall' && s.n === 2) {
      this.standIns.set(s, lod);
      lod.visible = !this.replaced.has(s);
    }
  }

  private mesh(site: Site, geometry: BufferGeometry, castShadow: boolean): Mesh {
    const m = new Mesh(geometry, this.material);
    m.castShadow = castShadow;
    m.receiveShadow = true;
    site.geometries.push(geometry);
    return m;
  }

  /** The gate guardians reuse the clay golem, dressed in the shared stone surface. */
  addStatues(source: Object3D): void {
    source.updateMatrixWorld(true);
    const parts: BufferGeometry[] = [];
    source.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = bakeGeometry(o);
      g.deleteAttribute('uv');
      parts.push(g.index ? g.toNonIndexed() : g);
    });
    const base = mergeVertices(mergeGeometries(parts)!);
    base.computeBoundingBox();
    const scale = 4.1 / (base.boundingBox!.max.y - base.boundingBox!.min.y);
    const count = base.getAttribute('position').count;
    const pos = base.getAttribute('position');
    const uv = new Float32Array(count * 2);
    const color = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      uv.set([(pos.getX(i) + pos.getZ(i)) * 1.6, pos.getY(i) * 1.6], i * 2);
      const moss = Math.max(0, base.getAttribute('normal').getY(i)) * 0.45;
      color.set([0.3 - moss * 0.2, 0.3 - moss * 0.07, 0.31 - moss * 0.42], i * 3);
    }
    base.setAttribute('uv', new BufferAttribute(uv, 2));
    base.setAttribute('color', new BufferAttribute(color, 3));
    base.setAttribute('surface', new BufferAttribute(new Float32Array(count * 2), 2));
    this.statue = { geometry: base, scale };
    for (const site of this.sites.values()) for (const s of site.golems) this.placeStatue(site, s);
  }

  private placeStatue(site: Site, s: PlacedStructure): void {
    if (!this.statue) return;
    const m = new Mesh(this.statue.geometry, this.material);
    m.castShadow = m.receiveShadow = true;
    m.position.set(s.x, s.y, s.z);
    m.rotation.y = s.rot;
    m.scale.setScalar(this.statue.scale);
    site.group.add(m);
  }
}

/** Soft additive glow around every flame; stands in for real point lights, which mobile GPUs cannot afford. */
function createHalos(flames: readonly Vector3[]): Points {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(flames.flatMap((f) => f.toArray())), 3));
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: UniformsUtils.merge([UniformsLib.fog]),
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPixels;
      varying float vPower;
      void main() {
        vec4 p = viewMatrix * vec4( position, 1.0 );
        float flicker = 0.9 + 0.1 * sin( uTime * 5.0 + position.x * 3.0 ) * sin( uTime * 3.1 + position.z * 5.0 );
        vPower = flicker * exp( p.z * 0.0045 );
        gl_Position = projectionMatrix * p;
        gl_PointSize = min( 160.0, 1.9 * uPixels * projectionMatrix[ 1 ][ 1 ] / - p.z );
      }`,
    fragmentShader: /* glsl */ `
      varying float vPower;
      void main() {
        float r = length( gl_PointCoord - 0.5 ) * 2.0;
        float a = pow( max( 0.0, 1.0 - r ), 2.6 );
        gl_FragColor = vec4( vec3( 1.0, 0.50, 0.17 ) * a * vPower * ${(0.75 * mood.lamps).toFixed(3)}, 1.0 );
        #include <colorspace_fragment>
      }`,
  });
  material.uniforms.uTime = sharedUniforms.uTime;
  material.uniforms.uPixels = haloPixels;
  const points = new Points(g, material);
  points.frustumCulled = false;
  points.renderOrder = 70;
  return points;
}

/** Half the drawing-buffer height, kept in sync by the renderer on resize. */
export const haloPixels = { value: 400 };
