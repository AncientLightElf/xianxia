import { BufferAttribute, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshLambertMaterial, Vector2, type Texture, type Vector3 } from 'three';
import { mulberry32 } from '../shared/math';
import { sharedUniforms } from './atmosphere';
import { TERRAIN_UV_GLSL, type GroundMaps } from './GroundMaps';
import { NO_REFLECT_LAYER } from './Water';

const MAX_CLUMPS = 26000;
const BLADES = 7;

/**
 * Endless grass from one static instance buffer: positions wrap around the viewer in the vertex shader and
 * read elevation from the terrain texture, so there is no per-frame CPU work.
 */
export class Grass {
  readonly mesh: Mesh<InstancedBufferGeometry, MeshLambertMaterial>;
  private readonly uniforms = { uCentre: { value: new Vector2() }, uExtent: { value: 40 } };

  constructor(textures: GroundMaps, noise: Texture) {
    const material = new MeshLambertMaterial({ side: DoubleSide });
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms, sharedUniforms, { uHeight: { value: textures.height }, uFlow: { value: textures.flow }, uSurface: { value: textures.surface }, uNoise: { value: noise } });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', /* glsl */ `#include <common>
          attribute vec4 seed;
          uniform sampler2D uHeight, uSurface, uNoise, uFlow;
          uniform vec2 uCentre;
          uniform float uExtent, uTime;
          uniform vec3 uPlayer;
          varying vec3 vBlade;
          varying vec3 vGroundN;
          ${TERRAIN_UV_GLSL}`)
        .replace('#include <beginnormal_vertex>', /* glsl */ `
          vec2 cell = seed.xy * uExtent;
          vec2 at = uCentre + mod( cell - uCentre, uExtent ) - uExtent * 0.5;
          vec2 guv = terrainUv( at );
          vec4 surf = texture2D( uSurface, guv );
          vec3 objectNormal = normalize( vec3( surf.r * 2.008 - 1.004, 1.0, surf.g * 2.008 - 1.004 ) );
          vGroundN = normalMatrix * objectNormal;`)
        .replace('#include <begin_vertex>', /* glsl */ `
          vec3 macro = texture2D( uNoise, at * 0.011 ).rgb;
          vec2 edge = abs( at - uCentre ) / ( uExtent * 0.5 );
          float grow = ( 1.0 - smoothstep( 0.72, 1.0, max( edge.x, edge.y ) ) ) * smoothstep( seed.z * 0.85, seed.z * 0.85 + 0.12, surf.a );
          float size = ( 0.20 + 0.24 * seed.w + 0.16 * macro.g ) * grow;
          float ca = cos( seed.w * 40.0 ), sa = sin( seed.w * 40.0 );
          vec3 local = vec3( position.x * ca - position.z * sa, position.y, position.x * sa + position.z * ca ) * vec3( 0.55 + grow * 0.45, size, 0.55 + grow * 0.45 );
          vec3 transformed = vec3( at.x, texture2D( uHeight, guv ).r - 0.04, at.y ) + local * step( 0.02, grow );
          float tip = position.y * position.y;
          float gust = texture2D( uNoise, at * 0.018 + uTime * vec2( 0.035, 0.022 ) ).g;
          transformed.xz += vec2( 0.55, 0.32 ) * ( gust - 0.35 ) * tip * size;
          vec2 away = transformed.xz - uPlayer.xz;
          float press = ( 1.0 - smoothstep( 0.25, 1.05, length( away ) ) ) * step( abs( transformed.y - uPlayer.y ), 1.2 );
          transformed.xz += normalize( away + 1e-3 ) * press * 0.32 * tip;
          transformed.y -= press * 0.24 * tip;

          vec3 root = mix( vec3( 0.045, 0.085, 0.018 ), vec3( 0.095, 0.150, 0.032 ), macro.g );
          vec3 top = mix( vec3( 0.20, 0.34, 0.07 ), vec3( 0.32, 0.40, 0.10 ), smoothstep( 0.45, 0.95, macro.r ) * 0.7 + seed.w * 0.2 );
          vBlade = mix( root, top, position.y );
          vec2 biome = biomeOf( texture2D( uFlow, flowUv( at ) ) );
          vBlade = mix( vBlade, vBlade.g * vec3( 1.75, 0.95, 0.22 ), max( - biome.y, 0.0 ) * ( 0.45 + 0.55 * macro.g ) );
          vBlade = mix( vBlade, vBlade.g * vec3( 1.5, 1.25, 0.6 ), max( biome.y, - biome.x ) * step( 0.02, max( biome.y, - biome.x ) ) );
          vBlade = mix( vBlade, vec3( 0.62, 0.70, 0.76 ), max( biome.x, 0.0 ) * ( 0.35 + 0.6 * position.y ) );
          float bloom = step( 0.965, fract( seed.w * 91.7 ) ) * step( 0.8, position.y ) * smoothstep( 0.3, 0.6, macro.b );
          vBlade = mix( vBlade, mix( vec3( 0.95, 0.72, 0.80 ), vec3( 0.75, 0.65, 0.95 ), seed.x ), bloom );`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBlade;\nvarying vec3 vGroundN;')
        .replace('#include <map_fragment>', 'diffuseColor.rgb = vBlade;')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vGroundN );\nvec3 nonPerturbedNormal = normal;');
    };
    this.mesh = new Mesh(buildClumps(), material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.layers.set(NO_REFLECT_LAYER);
  }

  configure(clumps: number, extent: number, receiveShadow: boolean): void {
    this.mesh.visible = clumps > 0;
    this.mesh.geometry.instanceCount = Math.min(clumps, MAX_CLUMPS);
    this.mesh.receiveShadow = receiveShadow;
    this.uniforms.uExtent.value = extent;
  }

  /** Centres the field ahead of the camera so few instances are spent behind it. */
  update(eye: Vector3, dir: Vector3): void {
    const flat = Math.hypot(dir.x, dir.z) || 1;
    const lead = this.uniforms.uExtent.value * 0.36 * Math.min(1, flat * 1.3);
    this.uniforms.uCentre.value.set(eye.x + (dir.x / flat) * lead, eye.z + (dir.z / flat) * lead);
  }
}

function buildClumps(): InstancedBufferGeometry {
  const rnd = mulberry32(7);
  const position: number[] = [];
  const index: number[] = [];
  for (let b = 0; b < BLADES; b++) {
    const a = (b / BLADES) * Math.PI * 2 + rnd();
    const r = 0.04 + rnd() * 0.24;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const [tx, tz] = [Math.cos(a + 1.3), Math.sin(a + 1.3)];
    const h = 0.55 + rnd() * 0.45;
    const lean = 0.1 + rnd() * 0.2;
    const at = (t: number, side: number): number[] => {
      const w = 0.019 * (1 - t * 0.5) * side;
      return [x + tx * w + Math.cos(a) * lean * t * t, h * t, z + tz * w + Math.sin(a) * lean * t * t];
    };
    const k = position.length / 3;
    position.push(...at(0, -1), ...at(0, 1), ...at(0.55, -1), ...at(0.55, 1), ...at(1, 0));
    index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3, k + 2, k + 3, k + 4);
  }
  const seeds = new Float32Array(MAX_CLUMPS * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rnd();
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('seed', new InstancedBufferAttribute(seeds, 4));
  g.setIndex(index);
  return g;
}
