import { AdditiveBlending, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, type Object3D } from 'three';
import { NO_REFLECT_LAYER } from './Water';

const POOL = 8;
const LIFE = 50;

/** Paper lanterns the player releases; they drift upwards and fade among the clouds. */
export class SkyLanterns {
  readonly group = new Group();
  private readonly lanterns: { object: Group; age: number; phase: number }[] = [];
  private next = 0;

  constructor() {
    const paper = new CylinderGeometry(0.3, 0.2, 0.62, 10, 1, true);
    const shell = new MeshBasicMaterial({ color: '#ff9a3c', side: DoubleSide });
    const halo = new PlaneGeometry(2.6, 2.6);
    const glow = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; vec4 p = modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ); p.xy += position.xy * length( modelMatrix[ 0 ].xyz ); gl_Position = projectionMatrix * p; }`,
      fragmentShader: `varying vec2 vUv; void main() { gl_FragColor = vec4( vec3( 1.0, 0.48, 0.14 ) * pow( max( 0.0, 1.0 - length( vUv ) ), 2.4 ) * 0.9, 1.0 ); }`,
    });
    for (let i = 0; i < POOL; i++) {
      const object = new Group();
      const light = new Mesh(halo, glow);
      light.layers.set(NO_REFLECT_LAYER);
      light.renderOrder = 65;
      object.add(new Mesh(paper, shell), light);
      object.visible = false;
      this.group.add(object);
      this.lanterns.push({ object, age: LIFE, phase: i * 1.9 });
    }
  }

  release(x: number, y: number, z: number): void {
    const l = this.lanterns[this.next++ % POOL]!;
    l.age = 0;
    l.object.position.set(x, y, z);
  }

  update(dt: number): void {
    for (const { object, age, phase } of this.step(dt)) {
      object.position.y += dt * 1.5 * Math.min(1, age * 0.7);
      object.position.x += dt * (0.35 + 0.3 * Math.sin(age * 0.5 + phase));
      object.position.z += dt * 0.3 * Math.cos(age * 0.43 + phase);
      object.scale.setScalar(Math.min(1, age * 2) * Math.min(1, (LIFE - age) * 0.2));
    }
  }

  private step(dt: number): { object: Object3D; age: number; phase: number }[] {
    for (const l of this.lanterns) {
      l.age = Math.min(LIFE, l.age + dt);
      l.object.visible = l.age < LIFE;
    }
    return this.lanterns.filter((l) => l.object.visible);
  }
}
