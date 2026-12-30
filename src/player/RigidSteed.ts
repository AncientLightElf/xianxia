import { Mesh, Object3D, type MeshStandardMaterial, type Texture } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { damp } from '../shared/math';
import { animateSculpt } from '../world/Monuments';
import type { SteedSpec } from './mounts';
import { Steed, type Riding } from './Steed';

/** A beast sculpted in one piece: it breathes in the shader and sways with its stride. */
export class RigidSteed extends Steed {
  protected readonly saddle = new Object3D();
  private readonly body = new Object3D();
  private stride = 0;
  private move = 0;

  constructor(gltf: GLTF, spec: SteedSpec, environment: Texture) {
    super(spec);
    gltf.scene.scale.setScalar(spec.scale);
    gltf.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
      const m = o.material as MeshStandardMaterial;
      m.envMap = environment;
      m.envMapIntensity = 0.8;
      animateSculpt(m, spec.motion!);
    });
    const [x, y, z] = spec.seat;
    this.saddle.position.set(x * spec.scale, y * spec.scale, z * spec.scale);
    this.body.add(gltf.scene, this.saddle);
    this.root.add(this.body);
  }

  protected animate(dt: number, speed: number, riding: Riding): void {
    this.move = damp(this.move, riding === 'air' ? 0.25 : Math.min(1, speed / 3), 6, dt);
    this.stride += dt * (2 + speed * (riding === 'air' ? 0.1 : 0.75));
    this.body.position.y = Math.abs(Math.sin(this.stride)) * 0.07 * this.move;
    this.body.rotation.set(Math.sin(this.stride * 2) * 0.02 * this.move, Math.sin(this.stride) * 0.05 * this.move, Math.sin(this.stride) * 0.045 * this.move);
  }
}
