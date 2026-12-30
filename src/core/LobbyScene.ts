import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, Color, ConeGeometry, DirectionalLight, Euler, Group, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial,
  PerspectiveCamera, Points, Scene, ShaderMaterial, SphereGeometry, Vector3, type FogExp2, type Material, type Object3D, type Texture,
} from 'three';
import type { PlayerView } from '../player/PlayerView';
import type { Stable } from '../player/Stable';
import { mulberry32 } from '../shared/math';
import { STEEDS } from '../player/mounts';
import { createCharacter, type CharacterState } from '../shared/motor';
import { Builder, MAT } from '../world/architecture/Builder';
import { RECIPES } from '../world/architecture/structures';
import { mood, sharedUniforms } from '../world/atmosphere';
import { createFlyer, type Flyer } from '../world/Scenery';
import { NO_REFLECT_LAYER } from '../world/Water';

const MOUNT_AT = new Vector3(1.9, 0, -0.9);
const HOVER_AT = new Vector3(-3.1, 2.1, -5.2);

/** Character selection stage: a stone terrace adrift among immortal isles in a starlit void. */
export class LobbyScene {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(36, 1, 0.12, 400);
  readonly sun = new DirectionalLight('#cfe0ff', 3.2);
  private readonly pose: CharacterState = { ...createCharacter(), x: 0, y: 0, z: 0, yaw: 0.12 };
  private dragon: Flyer | null = null;
  private readonly drifting: { object: Object3D; y: number; phase: number }[] = [];
  private stable: Stable | null = null;
  private time = 0;

  constructor(noise: Texture, architecture: Material, fog: FogExp2) {
    // Same light rig and fog as the world, so the hero keeps one compiled shader in both places.
    this.scene.fog = fog;
    this.scene.add(new HemisphereLight('#8fa4ff', '#4a3a78', 2.3), this.sun, this.sun.target);
    this.sun.position.set(-26, 46, 62);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.camera.layers.enable(NO_REFLECT_LAYER);
    this.scene.add(createCosmos(noise), createStars(), createCrystals(), this.createTerrace(architecture));
    const isles = [[-27, -3, -52, 7, 3], [31, 2, -58, 7, 5], [-48, 15, -96, 9, 9], [58, 20, -110, 10, 12], [-8, -9, -90, 8, 7]] as const;
    for (const [x, y, z, r, n] of isles) {
      const b = new Builder(true);
      RECIPES.isle!(b, { kind: 'isle', x: 0, y: 0, z: 0, rot: 0, w: r * 2, d: r * 2, n });
      const mesh = new Mesh(b.build(), architecture);
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      this.drifting.push({ object: mesh, y, phase: n });
    }
  }

  private createTerrace(material: Material): Group {
    const b = new Builder(true);
    b.prism(0, -0.6, -0.5, 0, 6.2, 6, 8, MAT.paving, { phase: Math.PI / 8 });
    b.prism(0, -0.6, -1.3, -0.5, 7.4, 7.2, 8, MAT.stone, { phase: Math.PI / 8 });
    b.prism(0, -0.6, -7, -1.3, 1.2, 7.3, 8, MAT.cliff, { phase: Math.PI / 8, cap: false });
    for (const [x, z] of [[-3.7, -3.2], [3.9, -3.4], [-4.9, 0.6], [5, 0.4]] as const) b.moved(x, 0, z, () => RECIPES.stoneLantern!(b, { kind: 'stoneLantern', x, y: 0, z, rot: 0, w: 0.8, d: 0.8, n: 0 }));
    const terrace = new Mesh(b.build(), material);
    terrace.receiveShadow = terrace.castShadow = true;
    const group = new Group();
    group.add(terrace);
    return group;
  }

  addDragon(source: Object3D): void {
    this.dragon = createFlyer(source, { scale: 1.9, centre: new Vector3(-2.4, 3.9, -25), radius: 5, speed: 0.12, phase: 0.4, bank: 0.2, flap: 1.3, span: 6 });
    this.scene.add(this.dragon.object);
  }

  /** Takes over the hero and the steeds while the lobby is showing. */
  adopt(hero: PlayerView, stable: Stable): void {
    this.scene.add(hero.root);
    this.stable = stable;
    const { ground, air } = stable;
    for (const steed of stable.all) this.scene.add(steed.root);
    ground?.exhibit(MOUNT_AT, -0.62, false);
    if (air && air !== ground) air.exhibit(HOVER_AT, 0.75, true);
    // The backdrop dragon steps aside for the same kind of steed.
    if (this.dragon) this.dragon.object.visible = air?.spec !== STEEDS.wraith;
  }

  turn(radians: number): void {
    this.pose.yaw += radians;
  }

  resize(width: number, height: number): void {
    const portrait = width < height;
    this.camera.aspect = width / height;
    this.camera.fov = portrait ? 46 : 36;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(0.25, 1.65, portrait ? 6.6 : 6.1);
    this.camera.lookAt(portrait ? 0.35 : 0.3, 1.22, 0);
  }

  update(hero: PlayerView, dt: number): void {
    this.time += dt;
    sharedUniforms.uTime.value = this.time;
    hero.update(this.pose, dt, null);
    for (const steed of this.stable?.all ?? []) steed.display(dt);
    for (const d of this.drifting) d.object.position.y = d.y + Math.sin(this.time * 0.35 + d.phase) * 0.4;
    if (!this.dragon) return;
    const { object, centre } = this.dragon;
    object.position.set(centre.x + Math.sin(this.time * 0.13) * 3.5, centre.y + Math.sin(this.time * 0.31) * 0.7, centre.z);
    object.rotation.set(0.12, 0.85 + Math.sin(this.time * 0.13) * 0.25, 0.1);
  }
}

function createCosmos(noise: Texture): Mesh {
  // Undoes the exposure of the active mood so night stays night at any time of day.
  const gain = (1 / mood.exposure).toFixed(3);
  return new Mesh(new SphereGeometry(300, 48, 24), new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: { uNoise: { value: noise }, uTime: sharedUniforms.uTime },
    vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize( vDir );
        vec2 p = d.xy * 0.9 + vec2( uTime * 0.0006, 0.0 );
        float a = texture2D( uNoise, p * 0.9 + d.z * 0.2 ).r;
        float b = texture2D( uNoise, p * 2.1 + a * 0.35 + 0.3 ).g;
        float band = exp( - pow( ( d.y - 0.16 - d.x * 0.34 + ( a - 0.5 ) * 0.5 ) * 3.4, 2.0 ) );
        vec3 c = mix( vec3( 0.010, 0.012, 0.060 ), vec3( 0.030, 0.022, 0.150 ), smoothstep( -0.3, 0.7, d.y + a * 0.3 ) );
        c += band * ( vec3( 0.03, 0.07, 0.42 ) * a + vec3( 0.16, 0.08, 0.46 ) * pow( b, 2.0 ) + vec3( 0.55, 0.60, 0.95 ) * pow( a * b, 3.0 ) );
        // A spiral galaxy seen at a slant.
        vec2 g = ( d.xy - vec2( 0.30, 0.20 ) ) * mat2( 0.80, -0.60, 0.60, 0.80 ) * vec2( 5.5, 15.0 );
        float r = length( g );
        float arms = 0.55 + 0.45 * cos( atan( g.y, g.x ) * 2.0 - r * 5.5 + 1.0 );
        if ( d.z < 0.0 ) c += ( vec3( 0.85, 0.72, 1.1 ) * exp( - r * 4.0 ) * 2.2 + vec3( 0.35, 0.40, 1.0 ) * arms * exp( - r * 1.7 ) * 0.9 ) * ( 0.5 + b );
        gl_FragColor = vec4( c * ${gain}, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
}

function createStars(): Points {
  const rnd = mulberry32(77);
  const COUNT = 900;
  const at = new Float32Array(COUNT * 3);
  const size = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    at.set(new Vector3((rnd() - 0.5) * 3, (rnd() - 0.32) * 1.9, -1).normalize().multiplyScalar(280).toArray(), i * 3);
    size[i] = 1 + 3.4 * rnd() ** 7;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(at, 3));
  g.setAttribute('size', new BufferAttribute(size, 1));
  const points = new Points(g, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uTime: sharedUniforms.uTime },
    vertexShader: `attribute float size; uniform float uTime; varying float vPower; void main() { vPower = 0.55 + 0.45 * sin( uTime * ( 0.6 + size ) + position.x ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); gl_PointSize = size * 1.7; }`,
    fragmentShader: `varying float vPower; void main() { float d = 1.0 - length( gl_PointCoord - 0.5 ) * 2.0; gl_FragColor = vec4( vec3( 0.8, 0.88, 1.0 ) * vPower * max( 0.0, d ) * 1.4, 1.0 ); }`,
  }));
  points.renderOrder = 1;
  return points;
}

/** Violet spirit crystals growing around the rim of the terrace. */
function createCrystals(): InstancedMesh {
  const material = new MeshLambertMaterial({ emissive: '#5a2cff', emissiveIntensity: 0.55, flatShading: true });
  const COUNT = 74;
  const mesh = new InstancedMesh(new ConeGeometry(0.13, 1, 5).translate(0, 0.5, 0), material, COUNT);
  const rnd = mulberry32(5);
  const m = new Matrix4();
  const tint = new Color();
  for (let i = 0; i < COUNT; i++) {
    const cluster = Math.floor(rnd() * 7);
    const a = [-2.35, -1.95, -1.55, 1.5, 1.85, 2.25, 2.6][cluster]!;
    const [x, z] = [Math.sin(a) * 5.6 + (rnd() - 0.5) * 1.5, -0.6 - Math.cos(a) * -4.6 + (rnd() - 0.5) * 1.3];
    const s = 0.25 + rnd() * 0.75;
    m.makeRotationFromEuler(new Euler((rnd() - 0.5) * 0.9, rnd() * 6, (rnd() - 0.5) * 0.9)).scale(new Vector3(0.7 + s * 0.6, s, 0.7 + s * 0.6)).setPosition(x, -0.1, z);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, tint.setHSL(0.68 + rnd() * 0.14, 0.75, 0.6));
  }
  mesh.castShadow = true;
  return mesh;
}
