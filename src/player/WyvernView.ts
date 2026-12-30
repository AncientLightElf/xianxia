import { Object3D, Vector3 } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { createFlyer } from '../world/Scenery';
import { STEEDS } from './mounts';
import { Steed } from './Steed';

/** The Wraith Dragon under a rider; its wings beat in the vertex shader. */
export class WyvernView extends Steed {
  protected readonly saddle = new Object3D();

  constructor(gltf: GLTF) {
    super(STEEDS.wraith);
    const { scale, seat } = this.spec;
    const { object } = createFlyer(gltf.scene, { scale, centre: new Vector3(), radius: 0, speed: 0, phase: 0, bank: 0, flap: 3.4, span: 6 });
    object.traverse((o) => {
      o.castShadow = true;
      o.frustumCulled = false;
    });
    this.saddle.position.set(...seat);
    object.add(this.saddle);
    this.root.add(object);
  }

  protected animate(): void {}
}
