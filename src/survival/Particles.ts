import { Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, CustomBlending, AddEquation, OneFactor, OneMinusSrcAlphaFactor, Vector3 } from 'three';
import { NO_REFLECT_LAYER } from '../world/Water';

const POOL = 420;
interface Particle { age: number; life: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; grow: number; gravity: number; drag: number; floor: number }
export interface Burst {
  x: number; y: number; z: number; n: number; color: Color;
  /** Solid chips tumble, puffs are soft, sparks add light. */
  look: 'chip' | 'puff' | 'spark';
  speed?: number; up?: number; size?: number; life?: number; spread?: number; gravity?: number; grow?: number; alpha?: number; dir?: readonly [x: number, z: number];
}
const LOOK = { chip: 0, puff: 1, spark: 2 } as const;

/** Every chip, puff, spark and splash of the world in one draw call. */
export class Particles {
  readonly mesh: Mesh;
  private readonly list: Particle[] = Array.from({ length: POOL }, () => ({ age: 1, life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, grow: 0, gravity: 0, drag: 0, floor: -1e9 }));
  private readonly place = new InstancedBufferAttribute(new Float32Array(POOL * 4), 4).setUsage(DynamicDrawUsage);
  private readonly tint = new InstancedBufferAttribute(new Float32Array(POOL * 4), 4).setUsage(DynamicDrawUsage);
  private readonly kind = new InstancedBufferAttribute(new Float32Array(POOL * 2), 2).setUsage(DynamicDrawUsage);
  private next = 0;
  private live = 0;

  constructor() {
    const quad = new PlaneGeometry(1, 1);
    const g = new InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute('uv', quad.getAttribute('uv'));
    g.setAttribute('place', this.place);
    g.setAttribute('tint', this.tint);
    g.setAttribute('kind', this.kind);
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        attribute vec4 place; attribute vec4 tint; attribute vec2 kind;
        varying vec2 vUv; varying vec4 vTint; varying float vKind;
        void main() {
          vUv = uv * 2.0 - 1.0; vTint = tint; vKind = kind.x;
          vec4 p = viewMatrix * vec4( place.xyz, 1.0 );
          float c = cos( kind.y ), s = sin( kind.y );
          vec2 q = position.xy * ( vKind < 0.5 ? vec2( 1.0, 0.55 ) : vec2( 1.0 ) );
          p.xy += mat2( c, s, -s, c ) * q * place.w;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying vec4 vTint; varying float vKind;
        void main() {
          float r = length( vUv );
          float a = vKind < 0.5 ? step( max( abs( vUv.x ) + abs( vUv.y ) * 0.45, abs( vUv.y ) ), 0.95 ) : vKind < 1.5 ? pow( max( 0.0, 1.0 - r ), 1.4 ) : pow( max( 0.0, 1.0 - r ), 2.2 ) * 1.8;
          a *= vTint.a;
          if ( a < 0.004 ) discard;
          vec3 c = vTint.rgb * ( vKind < 0.5 ? 0.75 + 0.35 * vUv.y : 1.0 );
          gl_FragColor = vec4( c, 1.0 );
          #include <colorspace_fragment>
          gl_FragColor = vec4( gl_FragColor.rgb * a, vKind > 1.5 ? 0.0 : a );
        }`,
    });
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 62;
    this.mesh.layers.set(NO_REFLECT_LAYER);
  }

  emit(b: Burst): void {
    const { speed = 2.4, up = 2, size = 0.07, life = 0.7, spread = 0.12, look, gravity = look === 'chip' ? 11 : look === 'spark' ? 4 : -0.25, grow = look === 'puff' ? 1.6 : 0, alpha = look === 'puff' ? 0.4 : 1 } = b;
    for (let i = 0; i < b.n; i++) {
      const at = this.next++ % POOL;
      const p = this.list[at]!;
      const [a, r] = [Math.random() * Math.PI * 2, Math.sqrt(Math.random())];
      const v = speed * (0.35 + 0.65 * Math.random());
      Object.assign(p, {
        age: 0, life: life * (0.6 + 0.6 * Math.random()), x: b.x + Math.cos(a) * r * spread, y: b.y + (Math.random() - 0.5) * spread, z: b.z + Math.sin(a) * r * spread,
        vx: Math.cos(a) * r * v + (b.dir?.[0] ?? 0) * v, vz: Math.sin(a) * r * v + (b.dir?.[1] ?? 0) * v, vy: up * (0.4 + 0.8 * Math.random()), size: size * (0.6 + 0.8 * Math.random()), grow, gravity, drag: look === 'puff' ? 1.6 : 0.4, floor: look === 'chip' ? b.y - 1.4 : -1e9,
      } satisfies Particle);
      const shade = look === 'chip' ? 0.7 + 0.6 * Math.random() : 0.9 + 0.2 * Math.random();
      this.tint.setXYZW(at, b.color.r * shade, b.color.g * shade, b.color.b * shade, alpha);
      this.kind.setXY(at, LOOK[look], Math.random() * 6.28);
    }
    this.live = Math.min(POOL, this.live + b.n);
  }

  update(dt: number): void {
    this.mesh.visible = this.live > 0;
    if (this.live === 0) return;
    this.live = 0;
    this.list.forEach((p, i) => {
      if (p.age >= p.life) {
        if (this.place.getW(i) !== 0) this.place.setW(i, 0);
        return;
      }
      this.live++;
      p.age += dt;
      const slow = Math.exp(-p.drag * dt);
      p.vx *= slow; p.vz *= slow;
      p.vy = p.vy * slow - p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < p.floor) { p.y = p.floor; p.vy = Math.abs(p.vy) * 0.3; p.vx *= 0.6; p.vz *= 0.6; }
      const t = Math.min(1, p.age / p.life);
      this.place.setXYZW(i, p.x, p.y, p.z, t >= 1 ? 0 : p.size * (1 + p.grow * t) * (p.grow ? 1 : 1 - t * t));
      this.kind.setY(i, this.kind.getY(i) + dt * (p.grow ? 0.4 : 7));
    });
    this.place.needsUpdate = this.tint.needsUpdate = this.kind.needsUpdate = true;
  }

  /** Warm smoke and embers above a fire; call it a few times per second. */
  smoke(at: Vector3, strength: number): void {
    this.emit({ x: at.x, y: at.y, z: at.z, n: 1, color: SMOKE, look: 'puff', speed: 0.2, up: 1.1, size: 0.5 * strength, life: 2.6, grow: 2.4, alpha: 0.2, gravity: -0.3 });
    if (Math.random() < 0.6) this.emit({ x: at.x, y: at.y - 0.2, z: at.z, n: 1, color: EMBER, look: 'spark', speed: 0.5, up: 1.7, size: 0.045, life: 1.5, gravity: -0.5, spread: 0.3 * strength });
  }
}
const SMOKE = new Color('#8d8a88');
const EMBER = new Color('#ff9440');
