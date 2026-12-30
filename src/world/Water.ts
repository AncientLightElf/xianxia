import {
  HalfFloatType, Matrix4, Mesh, PerspectiveCamera, Plane, PlaneGeometry, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3, Vector4,
  WebGLRenderTarget, type Scene, type Texture, type WebGLRenderer,
} from 'three';
import { WATER_LEVEL } from '../shared/config';
import { ATMOSPHERE_GLSL, glslColor, mood, sharedUniforms } from './atmosphere';
import { FLOW_SCALE } from './flow';
import { TERRAIN_UV_GLSL, WINDOW, type GroundMaps } from './GroundMaps';

/** Objects on this layer are skipped in the mirror pass. */
export const NO_REFLECT_LAYER = 1;
const EXTENT = WINDOW - 160;


export class Water {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private target: WebGLRenderTarget | null = null;
  private readonly mirror = new PerspectiveCamera();
  private readonly matrix = new Matrix4();
  private readonly plane = new Plane();
  private readonly clip = new Vector4();
  private readonly q = new Vector4();
  private pass = 0;
  private readonly centre = new Vector2();
  /** Mirror passes are skipped while no water is close enough to notice. */
  active = true;
  /** Mirror refresh interval in frames. */
  interval = 1;

  constructor(maps: GroundMaps, normals: Texture, noise: Texture) {
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uReflection: { value: null }, uMirror: { value: new Matrix4() } }]),
      vertexShader: /* glsl */ `
        #include <common>
        #include <fog_pars_vertex>
        uniform vec2 uCentre;
        varying vec3 vWorld;
        #ifdef MIRROR
          uniform mat4 uMirror;
          varying vec4 vMirror;
        #endif
        void main() {
          vWorld = position + vec3( uCentre.x, 0.0, uCentre.y );
          #ifdef MIRROR
            vMirror = uMirror * vec4( vWorld, 1.0 );
          #endif
          vec4 mvPosition = viewMatrix * vec4( vWorld, 1.0 );
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <fog_pars_fragment>
        ${ATMOSPHERE_GLSL}
        ${TERRAIN_UV_GLSL}
        uniform sampler2D uHeight, uFlow, uNormals, uNoise;
        uniform float uTime;
        varying vec3 vWorld;
        #ifdef MIRROR
          uniform sampler2D uReflection;
          varying vec4 vMirror;
        #endif
        void main() {
          float depth = ${WATER_LEVEL.toFixed(1)} - texture2D( uHeight, terrainUv( vWorld.xz ) ).r;
          // Swash: the waterline breathes in and out and hides the straight edges of the terrain mesh.
          float lap = texture2D( uNoise, vWorld.xz * 0.045 ).g;
          depth -= 0.10 + 0.07 * sin( uTime * 0.7 + lap * 9.0 ) * smoothstep( 0.8, 0.1, depth );
          if ( depth < 0.0 ) discard;
          vec2 vFlow = ( texture2D( uFlow, flowUv( vWorld.xz ) ).rg * 2.0 - 1.0 ) * ${FLOW_SCALE.toFixed(1)};

          vec3 toEye = cameraPosition - vWorld;
          float dist = length( toEye );
          vec3 V = toEye / dist;
          float speed = length( vFlow );
          float p0 = fract( uTime * 0.22 );
          float p1 = fract( uTime * 0.22 + 0.5 );
          vec2 uv = vWorld.xz * 0.085;
          vec2 a = texture2D( uNormals, uv - vFlow * p0 * 0.42 ).xy;
          vec2 b = texture2D( uNormals, uv - vFlow * p1 * 0.42 + 0.37 ).xy;
          vec2 fine = texture2D( uNormals, vWorld.xz * 0.27 + vec2( 0.021, -0.017 ) * uTime ).xy;
          vec2 slope = ( mix( a, b, abs( p0 * 2.0 - 1.0 ) ) - 0.5 ) * 1.1 + ( fine - 0.5 ) * 0.7;
          float calm = 1.0 / ( 1.0 + dist * 0.012 );
          vec3 N = normalize( vec3( slope.x * ( 0.30 + speed * 0.35 ) * calm, 1.0, slope.y * ( 0.30 + speed * 0.35 ) * calm ) );

          vec3 R = reflect( -V, N );
          R.y = abs( R.y ) + 0.01;
          vec3 sky = skyGradient( normalize( R ) );
          #ifdef MIRROR
            vec2 muv = vMirror.xy / vMirror.w + N.xz * vec2( 0.16, 0.34 ) * clamp( 14.0 / dist + 0.12, 0.0, 1.0 );
            vec4 mirrored = texture2D( uReflection, clamp( muv, 0.002, 0.998 ) );
            sky = mix( sky, mirrored.rgb, min( mirrored.a, 1.0 ) );
          #endif

          float d = max( depth, 0.0 );
          vec3 body = mix( ${glslColor(mood.shallow)}, ${glslColor(mood.deep)}, 1.0 - exp( - d * 0.55 ) );
          float fresnel = 0.04 + 0.96 * pow( 1.0 - max( dot( N, V ), 0.0 ), 4.2 );
          vec3 c = mix( body, sky, clamp( fresnel, 0.0, 0.94 ) );

          float glint = max( dot( normalize( R ), SUN_DIR ), 0.0 );
          c += GLOW * ( pow( glint, 420.0 ) * 5.0 + pow( glint, 48.0 ) * 0.32 );

          float n = texture2D( uNoise, vWorld.xz * 0.16 - vFlow * uTime * 0.09 ).b;
          float foam = smoothstep( 0.26, 0.04, d + ( n - 0.5 ) * 0.4 ) * 0.55 + smoothstep( 0.66, 1.0, n + slope.x * 0.35 ) * smoothstep( 0.5, 1.4, speed ) * 0.3;
          c = mix( c, vec3( 0.80, 0.84, 0.86 ), foam );

          float alpha = clamp( smoothstep( -0.05, 0.75, depth ) * 0.72 + fresnel * 0.5 + foam * 0.4, 0.0, 1.0 ) * smoothstep( 0.0, 0.14, depth );
          gl_FragColor = vec4( c, alpha );
          #include <fog_fragment>
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    Object.assign(material.uniforms, {
      uHeight: { value: maps.height }, uFlow: { value: maps.flow }, uCentre: { value: this.centre }, uNormals: { value: normals }, uNoise: { value: noise }, uTime: sharedUniforms.uTime,
    });
    this.mesh = new Mesh(new PlaneGeometry(EXTENT, EXTENT, 8, 8).rotateX(-Math.PI / 2).translate(0, WATER_LEVEL, 0), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 60;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.layers.set(NO_REFLECT_LAYER);
  }

  follow(eye: Vector3): void {
    this.centre.set(eye.x, eye.z);
  }

  /** `size` 0 disables the mirror pass; the shader then reflects the analytic sky only. */
  setReflection(size: number): void {
    if ((this.target?.width ?? 0) === size) return;
    this.target?.dispose();
    this.target = size > 0 ? new WebGLRenderTarget(size, size / 2, { type: HalfFloatType }) : null;
    this.mesh.material.uniforms.uReflection!.value = this.target?.texture ?? null;
    this.mesh.material.defines = this.target ? { MIRROR: '' } : {};
    this.mesh.material.needsUpdate = true;
  }

  renderReflection(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): void {
    if (!this.target || !this.active || this.pass++ % this.interval !== 0) return;
    const m = this.mirror;
    m.position.copy(camera.position);
    m.position.y = 2 * WATER_LEVEL - camera.position.y;
    const forward = camera.getWorldDirection(new Vector3());
    forward.y *= -1;
    m.up.set(0, 1, 0);
    m.lookAt(m.position.clone().add(forward));
    m.far = camera.far;
    m.projectionMatrix.copy(camera.projectionMatrix);
    m.updateMatrixWorld();
    m.matrixWorldInverse.copy(m.matrixWorld).invert();

    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.matrix.multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    this.mesh.material.uniforms.uMirror!.value.copy(this.matrix);

    this.plane.set(new Vector3(0, 1, 0), -WATER_LEVEL + 0.04).applyMatrix4(m.matrixWorldInverse);
    this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const e = m.projectionMatrix.elements;
    this.q.set((Math.sign(this.clip.x) + e[8]!) / e[0]!, (Math.sign(this.clip.y) + e[9]!) / e[5]!, -1, (1 + e[10]!) / e[14]!);
    this.clip.multiplyScalar(2 / this.clip.dot(this.q));
    e[2] = this.clip.x;
    e[6] = this.clip.y;
    e[10] = this.clip.z + 1;
    e[14] = this.clip.w;

    const { shadowMap, autoClear } = renderer;
    const shadowAuto = shadowMap.autoUpdate;
    const alpha = renderer.getClearAlpha();
    shadowMap.autoUpdate = false;
    renderer.autoClear = true;
    renderer.setClearAlpha(0);
    m.layers.set(0);
    renderer.setRenderTarget(this.target);
    renderer.render(scene, m);
    renderer.setRenderTarget(null);
    renderer.setClearAlpha(alpha);
    renderer.autoClear = autoClear;
    shadowMap.autoUpdate = shadowAuto;
  }
}
