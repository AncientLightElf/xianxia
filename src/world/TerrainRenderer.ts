import { BufferAttribute, BufferGeometry, Group, Mesh, MeshLambertMaterial, Sphere, Vector3, type Texture } from 'three';
import { GRID_STEP, HALF_WORLD, TILE_CELLS, tileKey, TILE_ROW, TILE_SIZE } from '../shared/config';
import { VOLCANO } from '../shared/islands';
import type { TerrainTile } from '../shared/terrain';
import { sharedUniforms } from './atmosphere';
import { TERRAIN_UV_GLSL, type GroundMaps } from './GroundMaps';
import type { TileLayer } from './TileStreamer';

const SEG = 32;
const VERTS = SEG + 1;
const ROOT = 256;
const LEAF = SEG * GRID_STEP;
const SKIRT = [0, 1.6, 4, 9];

interface Chunk { key: number; mesh: Mesh; lastUsed: number }
interface Node { x: number; z: number; size: number }

/**
 * Quadtree of fixed-resolution chunks: every node is a 32x32 grid, so far terrain costs as little as near terrain.
 * A new selection is swapped in only once all of its chunks exist, which avoids holes while streaming.
 */
export class TerrainRenderer implements TileLayer {
  readonly group = new Group();
  readonly material: MeshLambertMaterial;
  private readonly index = buildIndex();
  private readonly cache = new Map<number, Chunk>();
  private active: Chunk[] = [];
  private pending: Node[] = [];
  private frame = 0;
  private readonly focus = new Vector3(Infinity, 0, 0);
  detail = 1;
  /** Metres drawn around the viewer. */
  radius = 640;
  private stale = false;

  constructor(private readonly tiles: ReadonlyMap<number, TerrainTile>, textures: GroundMaps, detailMap: Texture, noise: Texture) {
    this.material = createTerrainMaterial(textures, detailMap, noise);
  }

  get stats(): { active: number; cached: number } {
    return { active: this.active.length, cached: this.cache.size };
  }

  addTile(): void {
    this.stale = true;
  }

  removeTile(): void {
    this.stale = true;
  }

  /** `budget` caps chunk builds per call to keep frame time flat. */
  update(eye: Vector3, budget: number): void {
    this.frame++;
    const moved = this.focus.distanceToSquared(eye) > 36;
    if (this.pending.length === 0 && !moved && !this.stale) return;
    if (this.pending.length === 0 || this.stale || this.focus.distanceToSquared(eye) > 900) {
      this.focus.copy(eye);
      this.stale = false;
      this.pending = this.select(eye);
    }
    let built = 0;
    for (const n of this.pending) {
      if (this.cache.has(keyOf(n))) continue;
      if (built++ >= budget) return;
      this.cache.set(keyOf(n), this.build(n));
    }
    for (const c of this.active) c.mesh.visible = false;
    this.active = this.pending.map((n) => this.cache.get(keyOf(n))!);
    for (const c of this.active) {
      c.mesh.visible = true;
      c.lastUsed = this.frame;
    }
    this.pending = [];
    this.evict();
  }

  private tile(x: number, z: number): TerrainTile | undefined {
    return this.tiles.get(tileKey(x / TILE_SIZE, z / TILE_SIZE));
  }

  private select(eye: Vector3): Node[] {
    const out: { n: Node; d: number }[] = [];
    const visit = (n: Node): void => {
      const dx = Math.max(Math.abs(eye.x - n.x) - n.size / 2, 0);
      const dz = Math.max(Math.abs(eye.z - n.z) - n.size / 2, 0);
      const d = Math.hypot(dx, dz);
      if (d > this.radius) return;
      const near = d < n.size * 0.85 * this.detail;
      const [x, z] = [n.x - n.size / 2, n.z - n.size / 2];
      let split = n.size > LEAF && near;
      if (n.size === ROOT && !split) split = [0, 1].some((j) => [0, 1].some((i) => !this.tile(x + i * TILE_SIZE, z + j * TILE_SIZE)));
      if (n.size === TILE_SIZE) {
        const tile = this.tile(x, z);
        if (!tile) return;
        if (tile.detail > 1) split = false;
      }
      if (split) {
        const q = n.size / 4;
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) visit({ x: n.x + sx * q, z: n.z + sz * q, size: n.size / 2 });
      } else out.push({ n, d });
    };
    const snap = (v: number): number => Math.floor(v / ROOT) * ROOT + ROOT / 2;
    for (let z = snap(eye.z - this.radius); z < eye.z + this.radius + ROOT; z += ROOT)
      for (let x = snap(eye.x - this.radius); x < eye.x + this.radius + ROOT; x += ROOT) visit({ x, z, size: ROOT });
    return out.sort((a, b) => a.d - b.d).map((e) => e.n);
  }

  private build(n: Node): Chunk {
    const stride = n.size / LEAF;
    const [x0, z0] = [n.x - n.size / 2, n.z - n.size / 2];
    const [tx0, tz0] = [Math.floor(x0 / TILE_SIZE), Math.floor(z0 / TILE_SIZE)];
    // Offsets inside the first tile, in cells; only leaves start mid-tile.
    const [ci, cj] = [(x0 - tx0 * TILE_SIZE) / GRID_STEP, (z0 - tz0 * TILE_SIZE) / GRID_STEP];
    const last = Math.max(1, n.size / TILE_SIZE) - 1;
    const position = new Float32Array((VERTS * VERTS + VERTS * 4) * 3);
    let lo = Infinity;
    let hi = -Infinity;
    let o = 0;
    const put = (i: number, j: number, drop: number): void => {
      const [gx, gz] = [ci + i * stride, cj + j * stride];
      const a = Math.min(last, Math.floor(gx / TILE_CELLS));
      const b = Math.min(last, Math.floor(gz / TILE_CELLS));
      const tile = this.tiles.get(tileKey(tx0 + a, tz0 + b))!;
      const h = tile.heights[(gz - b * TILE_CELLS) * TILE_ROW + gx - a * TILE_CELLS]!;
      position[o++] = x0 + i * stride * GRID_STEP;
      position[o++] = h - drop;
      position[o++] = z0 + j * stride * GRID_STEP;
      lo = Math.min(lo, h - drop);
      hi = Math.max(hi, h);
    };
    for (let j = 0; j < VERTS; j++) for (let i = 0; i < VERTS; i++) put(i, j, 0);
    const drop = SKIRT[Math.log2(stride) + 1] ?? 9;
    for (let i = 0; i < VERTS; i++) put(i, 0, drop);
    for (let i = 0; i < VERTS; i++) put(i, SEG, drop);
    for (let j = 0; j < VERTS; j++) put(0, j, drop);
    for (let j = 0; j < VERTS; j++) put(SEG, j, drop);

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setIndex(this.index);
    geometry.boundingSphere = new Sphere(new Vector3(n.x, (lo + hi) / 2, n.z), Math.hypot(n.size * Math.SQRT1_2, (hi - lo) / 2));
    const mesh = new Mesh(geometry, this.material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    this.group.add(mesh);
    return { key: keyOf(n), mesh, lastUsed: this.frame };
  }

  private evict(): void {
    const LIMIT = 260;
    if (this.cache.size <= LIMIT) return;
    const idle = [...this.cache.values()].filter((c) => !c.mesh.visible).sort((a, b) => a.lastUsed - b.lastUsed);
    for (const c of idle.slice(0, this.cache.size - LIMIT)) {
      this.cache.delete(c.key);
      this.group.remove(c.mesh);
      // The index buffer is shared by every chunk; detach it so dispose() leaves it on the GPU.
      c.mesh.geometry.setIndex(null);
      c.mesh.geometry.dispose();
    }
  }
}

const keyOf = (n: Node): number => ((n.size / LEAF) * 512 + (n.z + HALF_WORLD) / 32) * 512 + (n.x + HALF_WORLD) / 32;

function buildIndex(): BufferAttribute {
  const idx: number[] = [];
  for (let j = 0; j < SEG; j++)
    for (let i = 0; i < SEG; i++) {
      const a = j * VERTS + i;
      idx.push(a, a + VERTS, a + 1, a + 1, a + VERTS, a + VERTS + 1);
    }
  const base = VERTS * VERTS;
  const edges: [number, (i: number) => number, boolean][] = [
    [base, (i) => i, true],
    [base + VERTS, (i) => SEG * VERTS + i, false],
    [base + VERTS * 2, (i) => i * VERTS, false],
    [base + VERTS * 3, (i) => i * VERTS + SEG, true],
  ];
  for (const [start, top, flip] of edges)
    for (let i = 0; i < SEG; i++) {
      const [a, b, c, d] = [top(i), top(i + 1), start + i, start + i + 1];
      if (flip) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  return new BufferAttribute(new Uint16Array(idx), 1);
}

function createTerrainMaterial(textures: GroundMaps, detail: Texture, noise: Texture): MeshLambertMaterial {
  const material = new MeshLambertMaterial();
  material.defines = { TRIPLANAR: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uSurface: { value: textures.surface }, uFlow: { value: textures.flow }, uDetail: { value: detail }, uNoise: { value: noise }, uTime: sharedUniforms.uTime });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3( 0.0, 1.0, 0.0 );')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        uniform sampler2D uSurface;
        uniform sampler2D uFlow;
        uniform sampler2D uDetail;
        uniform sampler2D uNoise;
        uniform float uTime;
        varying vec3 vWorld;
        ${TERRAIN_UV_GLSL}`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec4 surf = texture2D( uSurface, terrainUv( vWorld.xz ) );
        vec3 wn = vec3( surf.r * 2.008 - 1.004, 0.0, surf.g * 2.008 - 1.004 );
        wn.y = sqrt( max( 0.02, 1.0 - dot( wn.xz, wn.xz ) ) );
        wn = normalize( wn );
        vec3 near = texture2D( uDetail, vWorld.xz * 0.31 ).rgb;
        vec3 micro = texture2D( uDetail, vWorld.zx * 1.13 + 0.37 ).rgb;
        near = clamp( near + ( micro - 0.45 ) * 0.6, 0.0, 1.0 );
        vec3 macro = texture2D( uNoise, vWorld.xz * 0.011 ).rgb;

        vec2 biome = biomeOf( texture2D( uFlow, flowUv( vWorld.xz ) ) );
        float snow = max( biome.x, 0.0 ), ash = max( - biome.x, 0.0 ), dry = max( biome.y, 0.0 ), fall = max( - biome.y, 0.0 );
        // The highest summits keep their snow in every season.
        snow = max( snow, smoothstep( 215.0, 285.0, vWorld.y + ( macro.g - 0.5 ) * 70.0 ) * ( 1.0 - max( ash, dry ) ) );

        float rockTone;
        #ifdef TRIPLANAR
          vec2 side = pow( abs( wn.xz ), vec2( 3.0 ) );
          side /= side.x + side.y + 1e-4;
          rockTone = texture2D( uDetail, vWorld.zy * vec2( 0.055, 0.05 ) ).b * side.x + texture2D( uDetail, vWorld.xy * vec2( 0.055, 0.05 ) ).b * side.y;
        #else
          rockTone = texture2D( uDetail, vec2( vWorld.x + vWorld.z, vWorld.y ) * 0.05 ).b;
        #endif
        rockTone = mix( rockTone, rockTone * ( 0.55 + near.b ), 0.6 );

        vec3 grass = mix( vec3( 0.040, 0.078, 0.016 ), vec3( 0.190, 0.290, 0.058 ), near.r * 0.75 + macro.g * 0.35 );
        grass = mix( grass, vec3( 0.27, 0.28, 0.080 ) * ( 0.5 + near.r ), smoothstep( 0.55, 0.95, macro.r ) * 0.45 );
        grass = mix( grass, grass.g * vec3( 1.65, 0.95, 0.26 ), fall * ( 0.4 + 0.6 * macro.g ) );
        vec3 soil = mix( vec3( 0.085, 0.052, 0.032 ), vec3( 0.47, 0.36, 0.23 ), near.g );
        vec2 face = vec2( abs( wn.x ) > abs( wn.z ) ? vWorld.z : vWorld.x, vWorld.y );
        float seam = texture2D( uNoise, face * vec2( 0.021, 0.0045 ) ).g * 0.6 + texture2D( uNoise, face * vec2( 0.006, 0.033 ) + 0.4 ).r * 0.6;
        float stain = texture2D( uNoise, face * 0.0085 + 0.2 ).b;
        vec3 rock = mix( vec3( 0.060, 0.043, 0.030 ), mix( vec3( 0.50, 0.365, 0.225 ), vec3( 0.46, 0.42, 0.36 ), smoothstep( 0.35, 0.7, stain ) ), clamp( rockTone * ( 0.25 + 1.15 * seam ), 0.0, 1.0 ) );
        rock *= mix( vec3( 1.0 ), vec3( 1.30, 0.72, 0.46 ), dry ) * mix( vec3( 1.0 ), vec3( 0.30, 0.27, 0.29 ), ash );
        rock = mix( rock, vec3( dot( rock, vec3( 0.36 ) ) ) * vec3( 0.92, 0.98, 1.08 ), snow * 0.8 );
        rock = mix( rock, grass * 0.9, ( 1.0 - max( max( snow, ash ), dry ) ) * smoothstep( 0.22, 0.55, wn.y + ( macro.b - 0.5 ) * 0.5 ) * smoothstep( 0.25, 0.6, macro.g + near.r * 0.3 ) * 0.85 );

        float rocky = smoothstep( 0.82, 0.68, wn.y + ( near.b - 0.4 ) * 0.14 );
        vec3 ground = mix( grass, soil, smoothstep( 0.25, 0.75, surf.b + ( near.g - 0.5 ) * 0.5 ) );
        vec3 sand = mix( vec3( 0.36, 0.27, 0.16 ), vec3( 0.72, 0.58, 0.38 ), near.g * 0.55 + macro.g * 0.4 );
        // Wind ripples, fading before they could alias.
        float ripple = sin( dot( vWorld.xz, vec2( 5.2, 2.6 ) ) + macro.r * 26.0 ) * ( 1.0 - smoothstep( 12.0, 45.0, length( vWorld - cameraPosition ) ) );
        ground = mix( ground, sand * vec3( 1.06, 0.95, 0.80 ) * ( 1.0 + 0.07 * ripple ), dry * ( 1.0 - 0.75 * surf.b ) );
        ground = mix( ground, mix( vec3( 0.030, 0.026, 0.027 ), vec3( 0.150, 0.128, 0.120 ), near.g * 0.8 + macro.b * 0.3 ), ash * 0.9 );
        ground = mix( ground, sand * mix( vec3( 1.0 ), vec3( 0.26, 0.24, 0.25 ), ash ), smoothstep( 2.1, 0.9, vWorld.y + ( near.g - 0.5 ) * 0.7 ) );
        ground = mix( ground, rock, rocky );
        float drift = snow * smoothstep( 0.52, 0.74, wn.y + ( macro.b - 0.5 ) * 0.22 + ( near.b - 0.5 ) * 0.10 * smoothstep( 0.62, 0.85, wn.y ) * ( 1.0 - smoothstep( 8.0, 40.0, length( vWorld - cameraPosition ) ) ) ) * smoothstep( 0.35, 1.3, vWorld.y );
        ground = mix( ground, vec3( 0.80, 0.86, 0.93 ) * ( 0.86 + 0.16 * near.g ), drift * ( 1.0 - 0.45 * surf.b ) );
        ground *= 1.0 - 0.45 * smoothstep( 0.35, -0.1, vWorld.y );
        diffuseColor.rgb = ground;
        #ifdef TRIPLANAR
          // Relief from the tone itself: screen-space slopes bend the normal without a normal map.
          float soft = near.r * 0.035 * ( 1.0 - 0.7 * max( drift, dry ) ) + near.g * surf.b * 0.03 + ripple * 0.006 * dry;
          // A blurred mip carries the shape; texel-sized relief would shimmer pixel by pixel.
          float relief = texture2D( uDetail, vWorld.zy * vec2( 0.055, 0.05 ), 2.5 ).b * side.x + texture2D( uDetail, vWorld.xy * vec2( 0.055, 0.05 ), 2.5 ).b * side.y;
          vec2 slope = mix( vec2( dFdx( soft ), dFdy( soft ) ), vec2( dFdx( relief ), dFdy( relief ) ) * 0.32, rocky );
          vec3 px = dFdx( vWorld ), py = dFdy( vWorld );
          vec3 r1 = cross( py, wn ), r2 = cross( wn, px );
          float det = dot( px, r1 );
          vec3 grad = sign( det ) * ( slope.x * r1 + slope.y * r2 );
          // Relief finer than a pixel only turns into speckle, so it fades with the pixel footprint.
          float fade = 1.0 - smoothstep( 0.025, 0.11, max( length( px ), length( py ) ) );
          wn = normalize( mix( wn, normalize( abs( det ) * wn - grad ), fade * 0.8 ) );
        #endif`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        // The crater holds a lava lake: dark crust drifting over glowing seams.
        float crater = 1.0 - smoothstep( ${(VOLCANO.lake * 0.72).toFixed(1)}, ${(VOLCANO.lake * 1.05).toFixed(1)}, length( vWorld.xz - vec2( ${VOLCANO.x.toFixed(1)}, ${VOLCANO.z.toFixed(1)} ) ) + ( macro.g - 0.5 ) * 30.0 );
        if ( crater > 0.0 ) {
          float seams = 1.0 - abs( texture2D( uNoise, vWorld.xz * 0.021 + uTime * 0.0012 ).g + texture2D( uNoise, vWorld.xz * 0.055 - uTime * 0.0016 ).r - 1.0 ) * 3.4;
          totalEmissiveRadiance += crater * ( vec3( 0.55, 0.05, 0.004 ) + vec3( 5.0, 1.35, 0.14 ) * pow( clamp( seams, 0.0, 1.0 ), 2.0 ) );
        }`)
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( ( viewMatrix * vec4( wn, 0.0 ) ).xyz );\nvec3 nonPerturbedNormal = normal;');
  };
  return material;
}

