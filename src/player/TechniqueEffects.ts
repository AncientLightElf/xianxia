import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, PlaneGeometry, Points, ShaderMaterial, Vector3, type Object3D } from 'three';
import { mulberry32 } from '../shared/math';
import { TECHNIQUES, type CharacterState } from '../shared/motor';
import { sharedUniforms } from '../world/atmosphere';
import { haloPixels } from '../world/architecture/Architecture';
import { NO_REFLECT_LAYER } from '../world/Water';

const WAVE = { speed: 36, life: 0.85 } as const;
const VERTEX = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`;

function glow(fragment: string, vertex = VERTEX): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { uT: { value: 0 }, uTime: sharedUniforms.uTime, uPixels: haloPixels }, vertexShader: vertex,
    fragmentShader: `uniform float uT;\nuniform float uTime;\nvarying vec2 vUv;\n${fragment}`,
  });
}

/** Arc in the XZ plane opening toward +Z; u runs along it, v from the inner to the outer edge. */
function crescent(angle: number, thickness: number): BufferGeometry {
  const g = new PlaneGeometry(1, 1, 28, 1);
  const [p, uv] = [g.getAttribute('position'), g.getAttribute('uv')];
  for (let i = 0; i < p.count; i++) {
    const a = (0.5 - uv.getX(i)) * angle;
    const r = 1 - (1 - uv.getY(i)) * thickness * Math.cos((a / angle) * Math.PI);
    p.setXYZ(i, Math.sin(a) * r, 0, Math.cos(a) * r);
  }
  return g;
}

const CRESCENT = /* glsl */ `
  float edge = pow( vUv.y, 3.0 ) + 0.35 * vUv.y;`;

/** Light shows for the techniques. Purely presentational: everything is derived from the CharacterState it is shown. */
export class TechniqueEffects {
  readonly group = new Group();
  private readonly slash = new Mesh(crescent(2.9, 0.42), glow(`void main() {${CRESCENT}
    float head = uT * 1.5;
    float sweep = smoothstep( head, head - 0.06, vUv.x ) * smoothstep( head - 0.75, head - 0.05, vUv.x );
    gl_FragColor = vec4( mix( vec3( 0.25, 0.65, 1.0 ), vec3( 1.0 ), edge * 0.7 ) * edge * sweep * 0.8 * ( 1.0 - uT * uT ), 1.0 ); }`));
  private readonly wave = new Mesh(crescent(2.3, 0.5), glow(`void main() {${CRESCENT}
    float ends = smoothstep( 0.0, 0.2, vUv.x ) * smoothstep( 1.0, 0.8, vUv.x );
    gl_FragColor = vec4( mix( vec3( 0.1, 0.75, 0.85 ), vec3( 0.9, 1.0, 1.0 ), edge * 0.6 ) * edge * ends * 2.0 * ( 1.0 - uT * uT * uT ), 1.0 ); }`));
  private readonly trail = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5), glow(`void main() {
    float across = 1.0 - abs( vUv.x * 2.0 - 1.0 );
    float along = 1.0 - vUv.y;
    float streaks = 0.7 + 0.3 * sin( vUv.x * 40.0 ) * sin( vUv.y * 9.0 - uTime * 24.0 );
    gl_FragColor = vec4( vec3( 0.35, 0.8, 1.0 ) * across * across * pow( 1.0 - along, 1.6 ) * streaks * uT, 1.0 ); }`));
  private readonly aura: Group;
  private waveAge: number = WAVE.life;
  private readonly heading = new Vector3();
  private last = Infinity;
  private calm = 0;

  constructor() {
    this.aura = createAura();
    this.group.add(this.slash, this.wave, this.trail, this.aura);
    this.group.traverse((o: Object3D) => {
      o.frustumCulled = false;
      o.renderOrder = 60;
      o.layers.set(NO_REFLECT_LAYER);
      o.visible = o === this.group;
    });
  }

  /** `swing` is the length of a stroke, or zero when what is in hand leaves no trace in the air. */
  update(s: CharacterState, dt: number, swing: number = TECHNIQUES.strike.duration): void {
    const started = s.act !== 'none' && s.actTime < this.last;
    this.last = s.act === 'none' ? Infinity : s.actTime;
    const [fx, fz] = [Math.sin(s.yaw), Math.cos(s.yaw)];

    const slashT = (s.actTime - swing * 0.16) / (swing * 0.7);
    this.slash.visible = s.act === 'strike' && swing > 0 && slashT > 0 && slashT < 1;
    if (this.slash.visible) {
      this.set(this.slash, slashT);
      this.slash.position.set(s.x, s.y + 1.2, s.z);
      this.slash.rotation.set(0.15, s.yaw, 0.85, 'YXZ');
      this.slash.scale.setScalar(1.6);
    }

    if (started && s.act === 'wave') {
      this.waveAge = -TECHNIQUES.wave.duration * 0.35;
      this.heading.set(fx, 0, fz);
      this.wave.position.set(s.x + fx * 0.6, s.y + 1.15, s.z + fz * 0.6);
      this.wave.rotation.set(0, s.yaw, -0.8, 'YXZ');
    }
    this.waveAge = Math.min(WAVE.life, this.waveAge + dt);
    this.wave.visible = this.waveAge > 0 && this.waveAge < WAVE.life;
    if (this.wave.visible) {
      const t = this.waveAge / WAVE.life;
      this.set(this.wave, t);
      this.wave.position.addScaledVector(this.heading, WAVE.speed * dt);
      this.wave.scale.setScalar(1.4 + 2.2 * t);
    }

    const speed = Math.hypot(s.vx, s.vz);
    const dashing = s.act === 'dash';
    this.trail.visible = dashing || (s.stance === 'flying' && speed > 3);
    if (this.trail.visible) {
      this.set(this.trail, Math.min(1, speed / 24) * (dashing ? 0.7 : 1));
      this.trail.position.set(s.x - fx * 0.6, s.y + (dashing ? 0.9 : -0.04), s.z - fz * 0.6);
      this.trail.rotation.set(0, s.yaw, dashing ? Math.PI / 2 : 0, 'YXZ');
      this.trail.scale.set(dashing ? 1.5 : 0.42, 1, 1.5 + speed * 0.22);
    }

    this.calm += ((s.stance === 'meditating' ? 1 : 0) - this.calm) * Math.min(1, dt * 2.5);
    this.aura.visible = this.calm > 0.02;
    if (this.aura.visible) {
      this.aura.position.set(s.x, s.y + 0.06, s.z);
      for (const o of this.aura.children) {
        o.visible = true;
        this.set(o as Mesh, this.calm);
      }
    }
  }

  private set(o: Object3D, t: number): void {
    (o as Mesh<BufferGeometry, ShaderMaterial>).material.uniforms.uT!.value = t;
  }
}

/** A slow talisman circle with motes of qi drifting up through it. */
function createAura(): Group {
  const circle = new Mesh(new PlaneGeometry(4.4, 4.4).rotateX(-Math.PI / 2), glow(`void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length( p );
    float a = atan( p.y, p.x );
    float w = fwidth( r ) * 1.4;
    float line = smoothstep( w, 0.0, abs( r - 0.92 ) - 0.006 ) + smoothstep( w, 0.0, abs( r - 0.62 ) - 0.004 );
    float ticks = step( 0.5, fract( ( a + uTime * 0.22 ) * 24.0 / 6.2832 ) ) * step( 0.7, r ) * step( r, 0.82 ) * step( 0.35, fract( ( a + uTime * 0.22 ) * 8.0 / 6.2832 ) );
    float petals = smoothstep( 0.05, 0.0, abs( r - 0.38 - 0.13 * cos( a * 8.0 - uTime * 0.5 ) ) ) * 0.6;
    float haze = exp( - r * 3.0 ) * 0.5;
    gl_FragColor = vec4( vec3( 0.35, 0.95, 0.85 ) * ( line + ticks * 0.6 + petals + haze ) * 0.6 * uT * step( r, 1.0 ), 1.0 ); }`));
  const rnd = mulberry32(8);
  const motes = new BufferGeometry();
  motes.setAttribute('position', new BufferAttribute(Float32Array.from({ length: 46 * 3 }, rnd), 3));
  const points = new Points(motes, glow(`void main() {
      float d = length( gl_PointCoord - 0.5 ) * 2.0;
      gl_FragColor = vec4( vec3( 0.55, 1.0, 0.85 ) * pow( max( 0.0, 1.0 - d ), 2.0 ) * vUv.x * uT, 1.0 ); }`, /* glsl */ `
    uniform float uTime;
    uniform float uPixels;
    varying vec2 vUv;
    void main() {
      float t = fract( position.y + uTime * ( 0.09 + 0.08 * position.z ) );
      float a = position.x * 6.2832 + t * 2.4;
      float r = mix( 2.0, 0.35, t ) * ( 0.4 + 0.6 * position.z );
      vUv = vec2( sin( t * 3.1416 ), 0.0 );
      vec4 p = modelViewMatrix * vec4( sin( a ) * r, t * 2.6, cos( a ) * r, 1.0 );
      gl_Position = projectionMatrix * p;
      gl_PointSize = 0.16 * uPixels * projectionMatrix[ 1 ][ 1 ] / - p.z;
    }`));
  const group = new Group();
  group.add(circle, points);
  return group;
}
