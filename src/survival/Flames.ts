import { AdditiveBlending, Color, Group, Mesh, PlaneGeometry, PointLight, ShaderMaterial, type Vector3 } from 'three';
import { sharedUniforms } from '../world/atmosphere';
import { NO_REFLECT_LAYER } from '../world/Water';

const POOL = 10;
const LIGHTS = 2;
export interface Fireplace { at: Vector3; size: number; /** Reach of its light in metres. */ light: number }

/** Animated fire. Only the closest hearths light their surroundings, so the shader cost never grows with the camp. */
export class Flames {
  readonly group = new Group();
  private readonly quads: Mesh[] = [];
  private readonly lights: PointLight[] = [];

  constructor(lights: boolean) {
    const geometry = new PlaneGeometry(1, 1.5).translate(0, 0.62, 0);
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uTime: sharedUniforms.uTime },
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying float vSeed;
        void main() {
          vUv = uv; vSeed = modelMatrix[ 3 ].x * 3.7 + modelMatrix[ 3 ].z * 1.3;
          vec4 p = modelViewMatrix * vec4( 0.0, position.y, 0.0, 1.0 );
          p.x += position.x * length( modelMatrix[ 0 ].xyz );
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; varying vec2 vUv; varying float vSeed;
        float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
        float noise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f *= f * ( 3.0 - 2.0 * f ); return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y ); }
        void main() {
          vec2 p = vec2( vUv.x * 2.0 - 1.0, vUv.y );
          float t = uTime * 2.1 + vSeed;
          float n = noise( vec2( p.x * 2.4 + vSeed, p.y * 2.6 - t * 1.6 ) ) * 0.65 + noise( vec2( p.x * 6.0, p.y * 6.0 - t * 2.8 ) ) * 0.35;
          p.x += ( n - 0.5 ) * 0.75 * p.y;
          float width = 0.62 * pow( 1.0 - p.y, 0.75 ) * smoothstep( -0.05, 0.16, p.y );
          float body = smoothstep( width, width * 0.15, abs( p.x ) ) * smoothstep( 0.1, 0.5, n + 0.55 - p.y * 0.9 );
          float heat = body * ( 1.15 - p.y );
          vec3 c = mix( vec3( 0.85, 0.16, 0.02 ), vec3( 1.0, 0.55, 0.12 ), smoothstep( 0.15, 0.6, heat ) );
          c = mix( c, vec3( 1.0, 0.92, 0.6 ), smoothstep( 0.55, 1.0, heat ) );
          gl_FragColor = vec4( c * body * 1.5, 1.0 );
          #include <colorspace_fragment>
        }`,
    });
    for (let i = 0; i < POOL; i++) {
      const m = new Mesh(geometry, material);
      m.visible = false;
      m.renderOrder = 61;
      m.layers.set(NO_REFLECT_LAYER);
      this.quads.push(m);
      this.group.add(m);
    }
    if (lights) for (let i = 0; i < LIGHTS; i++) {
      // Always present with zero intensity: adding a light later would recompile every shader mid-game.
      const l = new PointLight(new Color('#ff9a4a'), 0, 14, 1.6);
      this.lights.push(l);
      this.group.add(l);
    }
  }

  update(fires: readonly Fireplace[], eye: Vector3, time: number): void {
    const near = [...fires].sort((a, b) => a.at.distanceToSquared(eye) - b.at.distanceToSquared(eye));
    this.quads.forEach((q, i) => {
      const f = near[i];
      q.visible = f !== undefined && f.at.distanceToSquared(eye) < 90 * 90;
      if (!f) return;
      q.position.copy(f.at);
      q.scale.setScalar(f.size);
    });
    this.lights.forEach((l, i) => {
      const f = near[i];
      l.intensity = f && f.at.distanceToSquared(eye) < 60 * 60 ? 1.9 * f.light * (0.86 + 0.09 * Math.sin(time * 11 + i * 3) + 0.05 * Math.sin(time * 23.7)) : 0;
      if (!f) return;
      l.position.copy(f.at);
      l.position.y += 0.7;
      l.distance = f.light * 1.7;
    });
  }
}
