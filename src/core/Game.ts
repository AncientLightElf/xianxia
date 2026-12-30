import {
  ACESFilmicToneMapping, CanvasTexture, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, OrthographicCamera, PCFShadowMap, PlaneGeometry, Scene,
  Vector3, WebGLRenderer, type FogExp2, type Object3D, type Texture,
} from 'three';
import { AssetManager, type AssetName } from '../assets/AssetManager';
import { InputManager } from '../input/InputManager';
import { LocalCharacterStore, SAVE_VERSION, type CharacterRecord, type CharacterStore } from '../persistence/CharacterStore';
import { saveSettings, type Settings } from '../persistence/settings';
import { FollowCamera } from '../player/FollowCamera';
import { HorseView } from '../player/HorseView';
import { LocalPlayer } from '../player/LocalPlayer';
import { PlayerView } from '../player/PlayerView';
import { CollisionWorld } from '../shared/collision';
import { tileKey, tileOf } from '../shared/config';
import { LANDMARKS } from '../shared/layout';
import { damp } from '../shared/math';
import { Button, createCharacter } from '../shared/motor';
import { Hud } from '../ui/Hud';
import type { TextKey } from '../ui/i18n';
import { MapView } from '../ui/MapView';
import { TouchControls } from '../ui/TouchControls';
import { Architecture, createArchitectureMaterial, createLayerTexture, haloPixels } from '../world/architecture/Architecture';
import { installAtmosphere, mood, sharedUniforms, type TimeOfDay } from '../world/atmosphere';
import { Grass } from '../world/Grass';
import { GroundMaps } from '../world/GroundMaps';
import { Scenery } from '../world/Scenery';
import { Sky } from '../world/Sky';
import { TerrainRenderer } from '../world/TerrainRenderer';
import { TileStreamer } from '../world/TileStreamer';
import { Vegetation } from '../world/Vegetation';
import { NO_REFLECT_LAYER, Water } from '../world/Water';
import { Exploration } from './Exploration';
import { PerfMonitor } from './PerfMonitor';
import { AdaptiveQuality, detectTier } from './Quality';

const CRITICAL: readonly AssetName[] = ['player.glb', 'terrain-detail.webp', 'noise.webp', 'water-normal.webp', 'architecture.webp'];
const SAVE_INTERVAL = 5;
/** Radius that must be present before the player may enter. */
const ENTRY_DISTANCE = 230;
const WATER_NEAR = 420;

/** Everything that exists once the critical assets have arrived. */
interface World {
  collision: CollisionWorld;
  streamer: TileStreamer;
  terrain: TerrainRenderer;
  water: Water;
  grass: Grass;
  vegetation: Vegetation;
  architecture: Architecture;
  scenery: Scenery;
  player: LocalPlayer;
  view: PlayerView;
  camera: FollowCamera;
  map: MapView;
  exploration: Exploration;
}

export class Game {
  readonly renderer: WebGLRenderer;
  readonly quality: AdaptiveQuality;
  readonly input: InputManager;
  private readonly scene = new Scene();
  private readonly sun = new DirectionalLight();
  private readonly assets = new AssetManager(import.meta.env.BASE_URL);
  private readonly store: CharacterStore = new LocalCharacterStore();
  private readonly hud: Hud;
  private readonly perf: PerfMonitor;
  private readonly blob: Mesh;
  private readonly lookDir = new Vector3();
  private world: World | null = null;
  private horse: HorseView | null = null;
  private lastFrame = 0;
  private idle = 0;
  private environment: Texture | null = null;
  private frames = 0;
  private time = 0;
  private sinceSave = 0;
  private sinceExplore = 1;
  private readonly fog: FogExp2;
  private name = 'Wang Lin';
  private readonly bootTime: TimeOfDay;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly settings: Settings) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    this.bootTime = settings.time;
    this.fog = installAtmosphere(settings.time);
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = mood.exposure;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.quality = new AdaptiveQuality(detectTier(this.renderer.getContext() as WebGL2RenderingContext), settings.quality);
    this.quality.targetFps = settings.fpsCap;
    this.quality.onChange = () => this.applyQuality();

    this.scene.fog = this.fog;
    this.scene.matrixWorldAutoUpdate = true;
    this.scene.add(new HemisphereLight(mood.skyLight, mood.groundLight, mood.ambient), this.sun, this.sun.target);
    this.sun.color.set(mood.sunLight);
    this.sun.intensity = mood.sunIntensity;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.blob = createBlobShadow();
    this.scene.add(this.blob);

    this.input = new InputManager(canvas);
    this.input.sensitivity = settings.sensitivity;
    new TouchControls(this.input);
    this.perf = new PerfMonitor(document.querySelector<HTMLElement>('#perf')!, this.renderer);
    this.hud = new Hud(settings, this.input, {
      settingsChanged: (s) => this.onSettings(s),
      togglePerf: (show) => this.perf.toggle(show),
      respawn: () => this.world && Object.assign(this.world.player.state, createCharacter()),
    });
    this.input.enabled = false;

    new ResizeObserver(() => this.resize()).observe(canvas);
    addEventListener('pagehide', () => this.save());
    document.addEventListener('visibilitychange', () => document.hidden && this.save());
  }

  /** Loads what is needed to stand in the world, reporting progress in 0..1. */
  async load(onProgress: (fraction: number) => void): Promise<void> {
    const loading = (extra: number): void => onProgress(this.assets.progress(CRITICAL) * 0.7 + extra);
    this.assets.onProgress = () => loading(0);
    const [hero, detail, noise, normals, strip, saved] = await Promise.all([
      this.assets.model('player.glb', 10),
      this.assets.texture('terrain-detail.webp', 9, 8),
      this.assets.texture('noise.webp', 9),
      this.assets.texture('water-normal.webp', 9),
      this.assets.image('architecture.webp', 9, false),
      this.store.load(),
    ]);
    this.assets.onProgress = null;

    const collision = new CollisionWorld();
    const maps = new GroundMaps(this.renderer);
    const sky = new Sky(noise);
    const terrain = new TerrainRenderer(collision.tiles, maps, detail, noise);
    const water = new Water(maps, normals, noise);
    const grass = new Grass(maps, noise);
    const vegetation = new Vegetation(detail);
    const material = createArchitectureMaterial(createLayerTexture(strip));
    const architecture = new Architecture(material);
    const scenery = new Scenery(noise, material);
    const streamer = new TileStreamer(collision, [maps, terrain, vegetation, architecture]);
    const environment = (this.environment = sky.bakeEnvironment(this.renderer));
    const view = new PlayerView(hero, environment);
    if (saved) this.name = saved.name;
    const player = new LocalPlayer(collision, saved?.state);
    const camera = new FollowCamera(player.state.yaw);
    camera.camera.layers.enable(NO_REFLECT_LAYER);
    const map = new MapView(collision.tiles, `${import.meta.env.BASE_URL}assets/world-map.webp`);
    const exploration = new Exploration(saved?.discovered ?? []);
    map.setDiscovered(exploration.found);

    this.scene.add(terrain.group, water.mesh, grass.mesh, vegetation.group, architecture.group, scenery.group, view.root, sky.mesh);
    this.world = { collision, streamer, terrain, water, grass, vegetation, architecture, scenery, player, view, camera, map, exploration };
    this.paintPortrait(view.root);
    this.applyQuality();
    this.resize();

    streamer.radius = this.quality.preset.viewDistance;
    while (streamer.progress(ENTRY_DISTANCE) < 1 || architecture.pending > 0) {
      streamer.update(player.state.x, player.state.z, 4);
      architecture.update();
      loading(streamer.progress(ENTRY_DISTANCE) * 0.2);
      await new Promise((r) => setTimeout(r));
    }
    this.step(1 / 60, true);
    await this.renderer.compileAsync(this.scene, camera.camera);
    this.render();
    onProgress(1);
    void this.stream();
    this.idle = window.setInterval(() => this.warm(), 30);
  }

  /** Uses the time before the player presses Enter to widen the world. */
  private warm(): void {
    const w = this.world!;
    w.streamer.update(w.player.state.x, w.player.state.z, 3);
    w.architecture.update();
    w.terrain.update(w.camera.camera.position, 6);
  }

  /** Non-critical content arrives while the player is already able to move. */
  private async stream(): Promise<void> {
    const w = this.world!;
    const jobs: [AssetName, number, (scene: Object3D) => void][] = [
      ['trees.glb', 5, (o) => w.vegetation.addTrees(o, this.renderer)],
      ['golem.glb', 3, (o) => w.architecture.addStatues(o)],
      ['crane.glb', 2, (o) => w.scenery.addCranes(o)],
      ['dragon.glb', 1, (o) => w.scenery.addDragon(o)],
    ];
    const tasks = jobs.map(async ([name, priority, attach]) => {
      attach((await this.assets.model(name, priority)).scene);
      this.quality.settle(2);
    });
    if (this.quality.preset.heroHd) tasks.push(this.upgradeHero());
    tasks.push(this.assets.model('horse.glb', 4).then((gltf) => {
      this.horse = new HorseView(gltf);
      this.scene.add(this.horse.root);
      this.hud.setMountReady();
      this.quality.settle(2);
    }));
    for (const r of await Promise.allSettled(tasks)) if (r.status === 'rejected') console.error('Streaming asset failed', r.reason);
  }

  /** Swaps in the detailed hero only after its shaders are compiled, so the change is seamless. */
  private async upgradeHero(): Promise<void> {
    const w = this.world!;
    const [detailed, light] = await Promise.all([this.assets.model('player-hd.glb', 6), this.assets.model('player.glb', 6)]);
    const view = new PlayerView(detailed, this.environment!, light);
    await this.renderer.compileAsync(view.root, w.camera.camera, this.scene);
    this.scene.remove(w.view.root);
    this.scene.add(view.root);
    w.view.dispose();
    w.view = view;
    this.quality.settle(2);
  }

  start(): void {
    clearInterval(this.idle);
    this.hud.show();
    this.input.enabled = true;
    this.quality.settle();
    this.lastFrame = performance.now();
    this.renderer.setAnimationLoop((now) => this.frame(now));
  }

  private frame(now: number): void {
    const elapsed = now - this.lastFrame;
    // The slack keeps a 60 Hz display from skipping frames because of timer jitter.
    if (elapsed < 1000 / this.settings.fpsCap - 2.5) return;
    this.lastFrame = now;
    const t0 = performance.now();
    this.step(Math.min(elapsed / 1000, 0.1), false);
    this.render();
    this.quality.sample(elapsed);
    const w = this.world!;
    this.perf.frame(elapsed, performance.now() - t0, () => ({
      tier: this.quality.tier,
      scale: this.renderer.getPixelRatio(),
      chunks: `${w.terrain.stats.active}  tiles ${w.collision.tiles.size}+${w.streamer.pending}  view ${this.fog.density.toFixed(0)} m`,
      instances: w.vegetation.instances,
      position: `${w.player.state.x.toFixed(1)}, ${w.player.state.y.toFixed(1)}, ${w.player.state.z.toFixed(1)}`,
    }));
  }

  private step(dt: number, prime: boolean): void {
    const w = this.world!;
    this.time += dt;
    const input = this.input.poll();
    if (!this.horse) input.buttons &= ~Button.Mount;
    w.camera.autoFollow = this.settings.autoFollow && document.body.classList.contains('touch');
    w.player.update(input, w.camera.yaw, dt);
    const s = w.player.view;
    this.horse?.update(s, dt, (x, z, y) => w.collision.groundAt(x, z, y, 0));
    w.view.update(s, dt, this.horse);
    w.camera.update(input, s, w.collision, dt);

    const eye = w.camera.camera.position;
    const dir = w.camera.camera.getWorldDirection(this.lookDir);
    sharedUniforms.uTime.value = this.time;
    sharedUniforms.uPlayer.value.set(s.x, s.y, s.z);
    w.streamer.update(s.x, s.z, 1);
    const reach = Math.max(120, Math.min(w.streamer.coverage, w.streamer.radius) - 12);
    this.fog.density = prime ? reach : damp(this.fog.density, reach, reach < this.fog.density ? 6 : 1.2, dt);
    w.architecture.update();
    w.terrain.update(eye, prime ? Infinity : 3);
    w.water.follow(eye);
    if (this.frames++ % 20 === 0) w.water.active = this.waterNear(s.x, s.z);
    w.vegetation.update(eye, dir, Math.atan(Math.tan((w.camera.camera.fov * Math.PI) / 360) * w.camera.camera.aspect));
    w.grass.update(eye, dir);
    w.scenery.update(this.time, eye, this.fog.density);
    this.updateSun(s.x, s.y, s.z, dir);

    this.sinceExplore += dt;
    if (this.sinceExplore > 0.3) {
      this.sinceExplore = 0;
      const { exploration: e } = w;
      const reached = e.update(s.x, s.z);
      if (reached) {
        this.hud.announce(reached as TextKey);
        w.map.setDiscovered(e.found);
      }
      this.hud.setQuest(e.found.size, LANDMARKS.length, e.nearest ? e.distance : null);
    }
    this.hud.update(s, (w.exploration.current ?? (Math.hypot(s.x, s.z) < 560 ? 'valley' : 'wilds')) as TextKey);
    w.map.update(s, w.exploration.nearest, this.hud.mapOpen);

    this.sinceSave += dt;
    if (this.sinceSave > SAVE_INTERVAL) this.save();
  }

  private waterNear(x: number, z: number): boolean {
    const span = Math.ceil(WATER_NEAR / 128);
    const { tiles } = this.world!.collision;
    for (let j = -span; j <= span; j++) for (let i = -span; i <= span; i++) if ((tiles.get(tileKey(tileOf(x) + i, tileOf(z) + j))?.low ?? 1) < 0) return true;
    return false;
  }

  private render(): void {
    const w = this.world!;
    this.renderer.info.reset();
    w.water.renderReflection(this.renderer, this.scene, w.camera.camera);
    this.renderer.render(this.scene, w.camera.camera);
  }

  /** Follows the player with a texel-snapped shadow frustum so edges do not crawl. */
  private updateSun(x: number, y: number, z: number, dir: Vector3): void {
    const { shadowMap, shadowRange } = this.quality.preset;
    this.blob.visible = shadowMap === 0;
    if (shadowMap === 0) {
      const ground = this.world!.collision.groundAt(x, z, y + 0.1, 0.2);
      this.blob.position.set(x, ground + 0.03, z);
      this.blob.scale.setScalar(Math.max(0.3, 1.5 - (y - ground) * 0.3));
      this.sun.position.copy(mood.light);
      this.sun.target.position.set(0, 0, 0);
      return;
    }
    const texel = (shadowRange * 2) / shadowMap;
    const snap = (v: number): number => Math.round(v / (texel * 8)) * texel * 8;
    this.sun.target.position.set(snap(x + dir.x * shadowRange * 0.5), snap(y), snap(z + dir.z * shadowRange * 0.5));
    this.sun.position.copy(this.sun.target.position).addScaledVector(mood.light, 90);
  }

  private applyQuality(): void {
    const p = this.quality.preset;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, p.maxPixelRatio) * this.quality.scale);
    haloPixels.value = this.renderer.domElement.height / 2;

    const shadows = p.shadowMap > 0;
    this.renderer.shadowMap.enabled = shadows;
    this.sun.castShadow = shadows;
    if (shadows && this.sun.shadow.mapSize.x !== p.shadowMap) {
      this.sun.shadow.mapSize.set(p.shadowMap, p.shadowMap);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    const cam: OrthographicCamera = this.sun.shadow.camera;
    cam.left = cam.bottom = -p.shadowRange;
    cam.right = cam.top = p.shadowRange;
    cam.near = 1;
    cam.far = 190;
    cam.updateProjectionMatrix();

    const w = this.world;
    if (!w) return;
    w.streamer.radius = w.terrain.radius = p.viewDistance;
    w.terrain.detail = p.terrainDetail;
    const triplanar = 'TRIPLANAR' in (w.terrain.material.defines ?? {});
    if (triplanar !== p.triplanar) {
      w.terrain.material.defines = p.triplanar ? { TRIPLANAR: '' } : {};
      w.terrain.material.needsUpdate = true;
    }
    w.water.setReflection(p.reflection);
    w.water.interval = p.reflectionInterval;
    w.grass.configure(p.grass, p.grassExtent, shadows);
    w.vegetation.configure({ meshDistance: p.treeMesh, farDistance: p.treeFar, rockDistance: p.rocks, castShadow: shadows });
    w.scenery.setPetals(p.petals);
  }

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    haloPixels.value = this.renderer.domElement.height / 2;
    this.world?.camera.resize(width, height);
  }

  private onSettings(s: Settings): void {
    saveSettings(s);
    this.input.sensitivity = s.sensitivity;
    this.quality.targetFps = s.fpsCap;
    if (s.quality !== this.quality.mode) this.quality.setMode(s.quality);
    if (this.world) this.world.map.setDiscovered(this.world.exploration.found);
    if (s.time !== this.bootTime) {
      // Sky, fog and water colours are compiled into shaders, so a new mood starts from a clean page.
      this.save();
      location.reload();
    }
  }

  private save(): void {
    this.sinceSave = 0;
    const w = this.world;
    if (!w) return;
    const { x, y, z, yaw, health, stamina, grounded, swimming } = w.player.state;
    if (!grounded && !swimming) return;
    const record: CharacterRecord = { version: SAVE_VERSION, name: this.name, state: { x, y, z, yaw, health, stamina }, discovered: [...w.exploration.found], savedAt: Date.now() };
    void this.store.save(record);
  }

  /** Renders the hero's face once into the status plate. */
  private paintPortrait(hero: Object3D): void {
    const target = document.querySelector<HTMLCanvasElement>('#portrait')!;
    const camera = new OrthographicCamera(-0.21, 0.21, 0.21, -0.21, 0.1, 10);
    const { x, y, z } = hero.position;
    const yaw = hero.rotation.y;
    hero.position.set(0, 0, 0);
    hero.rotation.y = 0;
    hero.updateMatrixWorld(true);
    camera.position.set(0.5, 1.84, 3);
    camera.lookAt(0, 1.8, 0);
    const stage = new Scene();
    const key = new DirectionalLight(0xfff0dc, 3);
    key.position.set(1, 1.2, 2);
    stage.add(new HemisphereLight(0xffffff, 0x9aa4a4, 2), key);
    const home = hero.parent;
    stage.add(hero);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(target.width, target.height, false);
    this.renderer.setClearColor(0x6b8a94, 1);
    this.renderer.render(stage, camera);
    target.getContext('2d')!.drawImage(this.renderer.domElement, 0, 0);
    home?.add(hero);
    hero.position.set(x, y, z);
    hero.rotation.y = yaw;
  }
}

function createBlobShadow(): Mesh {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const mesh = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true, depthWrite: false, fog: false }));
  mesh.renderOrder = 5;
  return mesh;
}
