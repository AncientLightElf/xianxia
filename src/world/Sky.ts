import { BackSide, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3, type Texture, type WebGLRenderer } from 'three';
import { ATMOSPHERE_GLSL, glslColor, glslVec, mood, sharedUniforms } from './atmosphere';

const MOON_DIR = new Vector3(0.46, 0.47, -0.76).normalize();

export class Sky {
  readonly mesh: Mesh<SphereGeometry, ShaderMaterial>;

  constructor(noise: Texture) {
    const material = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: { uNoise: { value: noise }, uTime: sharedUniforms.uTime },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        ${ATMOSPHERE_GLSL}
        uniform sampler2D uNoise;
        uniform float uTime;
        varying vec3 vDir;
        const vec3 MOON = ${glslVec(MOON_DIR.toArray())};
        void main() {
          vec3 d = normalize( vDir );
          vec3 c = skyGradient( d );
          float toSun = max( dot( d, SUN_DIR ), 0.0 );

          vec2 p = d.xz / ( abs( d.y ) + 0.16 );
          float drift = uTime * 0.0012;
          float n = texture2D( uNoise, p * vec2( 0.055, 0.11 ) + vec2( drift, 0.0 ) ).r * 0.65
                  + texture2D( uNoise, p * vec2( 0.17, 0.31 ) - vec2( drift * 1.7, 0.0 ) ).r * 0.35;
          float cloud = smoothstep( ${mood.cloudCover.toFixed(2)}, ${(mood.cloudCover + 0.36).toFixed(2)}, n ) * smoothstep( 0.015, 0.12, d.y ) * ( 1.0 - 0.55 * smoothstep( 0.45, 1.0, d.y ) );
          vec3 lit = mix( ${glslColor(mood.cloudShade)}, ${glslColor(mood.cloudLit)}, clamp( n * 0.6 + pow( toSun, 3.0 ) * 0.6, 0.0, 1.0 ) );
          c = mix( c, lit, cloud * ${mood.cloudOpacity.toFixed(2)} );

          float disc = smoothstep( 0.99905, 0.99935, toSun );
          c = mix( c, ${glslVec(mood.disc)}, disc * step( -0.02, d.y ) );
          #if ${mood.moon}
          float t = max( dot( d, MOON ), 0.0 );
          float moon = smoothstep( 0.99938, 0.99950, t );
          float maria = texture2D( uNoise, ( d.xy - MOON.xy ) * 9.0 + 0.3 ).g;
          c = mix( c, vec3( 1.25, 1.2, 1.1 ) * ( 0.55 + 0.6 * maria ), moon );
          c += vec3( 0.32, 0.32, 0.42 ) * pow( t, 420.0 ) * 0.5;
          #endif

          gl_FragColor = vec4( c, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(new SphereGeometry(10, 32, 16), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 50;
  }

  bakeEnvironment(renderer: WebGLRenderer): Texture {
    const generator = new PMREMGenerator(renderer);
    const scene = new Scene();
    const dome = this.mesh.clone();
    scene.add(dome);
    const { texture } = generator.fromScene(scene, 0, 0.1, 50, { size: 64 });
    generator.dispose();
    return texture;
  }
}
