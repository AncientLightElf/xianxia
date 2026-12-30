import { AmbientLight, Box3, Color, DirectionalLight, Mesh, OrthographicCamera, Scene, Vector3, WebGLRenderTarget, type BufferGeometry, type Material, type WebGLRenderer } from 'three';
import { pieceModel } from './pieceModels';
import { PIECES } from '../shared/survival/pieces';
import { itemGeometry } from './itemModels';

const SIZE = 96;
const PER_FRAME = 3;

/** Takes a portrait of every item with the real model, the first time an icon is asked for. */
export class IconStudio {
  private readonly icons = new Map<string, string>();
  private readonly waiting = new Map<string, HTMLElement[]>();
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  private readonly target = new WebGLRenderTarget(SIZE, SIZE, { samples: 4 });
  private readonly pixels = new Uint8Array(SIZE * SIZE * 4);
  private readonly canvas = document.createElement('canvas');
  private readonly mesh = new Mesh();

  constructor(private readonly renderer: WebGLRenderer, private readonly items: Material, private readonly pieces: Material) {
    const [key, rim] = [new DirectionalLight('#fff3dc', 4.2), new DirectionalLight('#9fd0ff', 1.8)];
    key.position.set(-2, 4, 4);
    rim.position.set(3, 1, -3);
    this.scene.add(key, rim, new AmbientLight('#cfe0ea', 1.7), this.mesh);
    this.camera.position.set(0, 0, 8);
    this.canvas.width = this.canvas.height = SIZE;
  }

  /** Shows the portrait of an item (or `piece:<id>` of a building piece) as the background of an element. */
  paint(el: HTMLElement, id: string): void {
    if (el.dataset.painted === id) return;
    el.dataset.painted = id;
    const ready = this.icons.get(id);
    el.style.backgroundImage = ready ? `url(${ready})` : '';
    if (!ready) this.waiting.set(id, [...(this.waiting.get(id) ?? []), el]);
  }

  /** Works off a few requests between two frames. */
  update(): void {
    if (this.waiting.size === 0) return;
    const renderer = this.renderer;
    const [clear, alpha, shadows, exposure] = [renderer.getClearColor(new Color()), renderer.getClearAlpha(), renderer.shadowMap.autoUpdate, renderer.toneMappingExposure];
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0, 0);
    let n = 0;
    for (const [id, elements] of this.waiting) {
      this.waiting.delete(id);
      const url = this.shoot(id);
      this.icons.set(id, url);
      for (const el of elements) if (el.dataset.painted === id) el.style.backgroundImage = `url(${url})`;
      if (++n >= PER_FRAME) break;
    }
    renderer.setRenderTarget(null);
    renderer.setClearColor(clear, alpha);
    renderer.shadowMap.autoUpdate = shadows;
    renderer.toneMappingExposure = exposure;
  }

  private shoot(id: string): string {
    const piece = id.startsWith('piece:') ? id.slice(6) : PIECES.has(id) ? id : null;
    const g: BufferGeometry = piece ? pieceModel(piece, 1, false, true).geometry : itemGeometry(id);
    this.mesh.geometry = g;
    this.mesh.material = piece ? this.pieces : this.items;
    g.computeBoundingBox();
    const size = g.boundingBox!.getSize(new Vector3());
    const long = size.z > 1.6 * Math.max(size.x, size.y);
    // Long things lie across the diagonal; everything else is seen from slightly above.
    if (long) this.mesh.rotation.set(0.35, Math.PI / 2, 0.75, 'ZXY');
    else this.mesh.rotation.set(0.5, piece ? 0.7 : 0.55, 0, 'XYZ');
    this.mesh.position.set(0, 0, 0);
    this.mesh.updateMatrixWorld(true);
    const box = new Box3().setFromObject(this.mesh, true);
    const middle = box.getCenter(new Vector3());
    let half = Math.max(box.max.x - box.min.x, box.max.y - box.min.y) / 2 + 1e-3;
    if (long && size.z > 0.75) {
      // Tools and weapons are told apart by their heads, so the grip runs out of the picture.
      this.mesh.localToWorld(middle.set(0, 0, g.boundingBox!.max.z - size.z * 0.3));
      half *= 0.62;
    }
    this.mesh.position.sub(middle);
    this.camera.left = this.camera.bottom = -half * 1.08;
    this.camera.right = this.camera.top = half * 1.08;
    this.camera.updateProjectionMatrix();
    this.renderer.setRenderTarget(this.target);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.readRenderTargetPixels(this.target, 0, 0, SIZE, SIZE, this.pixels);
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
    const image = ctx.createImageData(SIZE, SIZE);
    // Render targets hold linear light; the canvas wants display values.
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const [from, to] = [((SIZE - 1 - y) * SIZE + x) * 4, (y * SIZE + x) * 4];
      const a = this.pixels[from + 3]! / 255;
      for (let c = 0; c < 3; c++) image.data[to + c] = a > 0 ? 255 * Math.min(1, this.pixels[from + c]! / 255 / a) ** (1 / 2.2) : 0;
      image.data[to + 3] = this.pixels[from + 3]!;
    }
    ctx.putImageData(image, 0, 0);
    return this.canvas.toDataURL('image/webp', 0.9);
  }
}
