import {
  ACESFilmicToneMapping, CanvasTexture, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, OrthographicCamera, PCFShadowMap, PlaneGeometry, Scene,
  Vector3, WebGLRenderer, type FogExp2, type Object3D, type Texture,
} from 'three';
import { AssetManager, type AssetName } from '../assets/AssetManager';
import { InputManager } from '../input/InputManager';
import { LocalCharacterStore, type CharacterStore, type Roster } from '../persistence/CharacterStore';
import { saveSettings, type Settings } from '../persistence/settings';
import { FollowCamera } from '../player/FollowCamera';
import { LocalPlayer } from '../player/LocalPlayer';
import { BODIES, bodyOf, type Body } from '../player/bodies';
import { PlayerView } from '../player/PlayerView';
import { Stable } from '../player/Stable';
import { TechniqueEffects } from '../player/TechniqueEffects';
import { CollisionWorld } from '../shared/collision';
import { tileKey, tileOf } from '../shared/config';
import { cultivationOf, QI_PER_LANDMARK } from '../shared/cultivation';
import { landAt, type Biome } from '../shared/islands';
import { LANDMARKS } from '../shared/layout';
import { damp } from '../shared/math';
import { Lobby } from '../ui/Lobby';
import { Button, createCharacter, type CharacterState } from '../shared/motor';
import { IconStudio } from '../survival/IconStudio';
import { Survival } from '../survival/Survival';
import { itemOf } from '../shared/survival/items';
import { MOUNTS, type MountId } from '../shared/survival/beasts';
import { Hud, type Effect } from '../ui/Hud';
import { SurvivalUi, type Tab } from '../ui/SurvivalUi';
import type { UiAction } from '../input/InputManager';
import { t, type TextKey } from '../ui/i18n';
import { MapView } from '../ui/MapView';
import { TouchControls } from '../ui/TouchControls';
import { Architecture, createArchitectureMaterial, createLayerTexture, haloPixels } from '../world/architecture/Architecture';
import { installAtmosphere, mood, sharedUniforms, type TimeOfDay } from '../world/atmosphere';
import { Grass } from '../world/Grass';
import { GroundMaps } from '../world/GroundMaps';
import { Monuments } from '../world/Monuments';
import { Scenery } from '../world/Scenery';
import { Sky } from '../world/Sky';
import { SkyLanterns } from '../world/SkyLanterns';
import { TerrainRenderer } from '../world/TerrainRenderer';
import { TileStreamer } from '../world/TileStreamer';
import { Vegetation } from '../world/Vegetation';
import { NO_REFLECT_LAYER, Water } from '../world/Water';
import { Exploration } from './Exploration';
import { LobbyScene } from './LobbyScene';
import { PerfMonitor } from './PerfMonitor';
import { AdaptiveQuality, detectTier } from './Quality';

const CRITICAL: readonly AssetName[] = ['terrain-detail.webp', 'noise.webp', 'water-normal.webp', 'architecture.webp'];
const SAVE_INTERVAL = 5;
/** Radius that must be present before the player may enter. */
const ENTRY_DISTANCE = 230;
const WATER_NEAR = 420;
const LANTERN_INTERVAL = 0.6;

/** Everything that exists once the critical assets have arrived. */
interface World {
  collision: CollisionWorld;
  streamer: TileStreamer;
  terrain: TerrainRenderer;
  water: Water;
  grass: Grass;
  vegetation: Vegetation;
  architecture: Architecture;
  monuments: Monuments;
  scenery: Scenery;
  player: LocalPlayer;
  view: PlayerView;
  camera: FollowCamera;
  map: MapView;
  exploration: Exploration;
  effects: TechniqueEffects;
  lanterns: SkyLanterns;
  survival: Survival;
  stage: LobbyScene;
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
  private stable!: Stable;
  private lastFrame = 0;
  private environment: Texture | null = null;
  private frames = 0;
  private time = 0;
  private sinceSave = 0;
  private sinceExplore = 1;
  private readonly fog: FogExp2;
  private body: Body = BODIES[0]!;
  private dressing: Promise<void> = Promise.resolve();
  private roster!: Roster;
  private lobby!: Lobby;
  private mode: 'lobby' | 'world' = 'lobby';
  private entering = false;
  private level = 0;
  private lastLantern = 0;
  private readonly bootTime: TimeOfDay;
  private region: TextKey | null = null;
  private temperature = 20;
  private ui!: SurvivalUi;
  private readonly footing = { at: (x: number, z: number, y: number) => this.world!.collision.groundAt(x, z, y, 0), resolve: (spot: { x: number; z: number }, y: number) => this.world!.collision.resolve(spot, y, 0.6, 1.6, 0.6) };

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
    this.perf = new PerfMonitor(document.querySelector<HTMLElement>('#perf')!, document.querySelector<HTMLElement>('#fps')!, this.renderer);
    this.hud = new Hud(settings, this.input, {
      mapOpened: () => this.world?.map.open(this.world.player.view),
      settingsChanged: (s) => this.onSettings(s),
      togglePerf: (show) => this.perf.toggle(show),
      recall: () => this.recall(),
      lantern: () => this.releaseLantern(),
      lobby: () => this.openLobby(),
      bagShown: (open) => { if (!open) this.ui?.close(); },
      action: (a) => this.act(a),
    });
    this.input.enabled = false;

    new ResizeObserver(() => this.resize()).observe(canvas);
    addEventListener('pagehide', () => this.save());
    document.addEventListener('visibilitychange', () => document.hidden && this.save());
  }

  /** Loads what is needed to stand in the world, reporting progress in 0..1. */
  async load(onProgress: (fraction: number) => void): Promise<void> {
    const roster = await this.store.load();
    const body = this.body = bodyOf(roster.characters.find((c) => c.id === roster.selected)!.body);
    const critical = [body.light, ...CRITICAL];
    const loading = (extra: number): void => onProgress(this.assets.progress(critical) * 0.94 + extra);
    this.assets.onProgress = () => loading(0);
    const [hero, detail, noise, normals, strip] = await Promise.all([
      this.assets.model(body.light, 10),
      this.assets.texture('terrain-detail.webp', 9, 8),
      this.assets.texture('noise.webp', 9),
      this.assets.texture('water-normal.webp', 9),
      this.assets.image('architecture.webp', 9, false),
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
    const scenery = new Scenery(noise);
    const environment = (this.environment = sky.bakeEnvironment(this.renderer));
    const monuments = new Monuments(environment, architecture, async (name) => (await this.assets.model(name, 1)).scene, (o) => this.renderer.compileAsync(o, this.world!.camera.camera, this.scene));
    this.stable = new Stable(environment, (name) => this.assets.model(name, 7), (o) => this.renderer.compileAsync(o, this.world!.camera.camera, this.scene), (steed) => {
      if (this.mode === 'lobby') this.world!.stage.adopt(this.world!.view, this.stable);
      else this.scene.add(steed.root);
      this.quality.settle(2);
    });
    const streamer = new TileStreamer(collision, [maps, terrain, vegetation, architecture, monuments, { addTile: (tile) => survival.resources.addTile(tile), removeTile: (key) => survival.resources.removeTile(key) }]);
    const survival = new Survival(this.scene, collision, vegetation, environment, material, this.quality.preset.shadowMap > 0, {
      loot: (stack) => this.ui.loot(stack), tell: (text, tone, detail) => this.ui.tell(text, tone, detail), changed: () => this.ui.changed(), open: (b) => this.ui.open(b), number: (at, n, tone) => this.ui.number(at, n, tone),
    });
    survival.sounds.setVolume(this.settings.sound);
    this.ui = new SurvivalUi(() => survival, new IconStudio(this.renderer, survival.material, material), {
      show: (open) => this.hud.showBag(open),
      leave: () => this.hud.closePanels(),
      order: (order, kind) => this.order(order, kind),
      orderOf: (kind) => { const steed = this.stable.of(kind); return steed?.root.visible ? steed.order : null; },
      steed: (kind) => this.chooseSteed(kind),
      feedMount: (kind, item) => survival.feedMount(kind, item),
      face: () => this.assets.url(`face-${this.body.id}.webp`),
    });
    this.ui.onInteract = () => this.act('interact');
    const view = new PlayerView(hero, environment, body);
    this.roster = roster;
    const player = new LocalPlayer(collision);
    const camera = new FollowCamera(player.state.yaw);
    camera.camera.layers.enable(NO_REFLECT_LAYER);
    const map = new MapView(collision.tiles, this.assets.url('world-map.webp'));
    const exploration = new Exploration([]);
    const effects = new TechniqueEffects();
    const lanterns = new SkyLanterns();
    const stage = new LobbyScene(noise, material, this.fog);

    this.scene.add(terrain.group, water.mesh, grass.mesh, vegetation.group, architecture.group, monuments.group, scenery.group, effects.group, lanterns.group, sky.mesh);
    this.world = { collision, streamer, terrain, water, grass, vegetation, architecture, monuments, scenery, player, view, camera, map, exploration, effects, lanterns, survival, stage };
    this.lobby = new Lobby(roster, {
      changed: () => this.selectCharacter(),
      previewBody: (id) => void this.wear(id),
      start: (progress) => this.enterWorld(progress),
    });
    this.bindTurntable();
    this.applyQuality();
    this.resize();

    streamer.radius = this.quality.preset.viewDistance;
    this.selectCharacter();
    stage.adopt(view, this.stable);
    stage.update(view, 1 / 60);
    await this.renderer.compileAsync(stage.scene, stage.camera);
    this.render();
    onProgress(1);
  }

  /** Shows the character selection; the chosen character's surroundings keep loading behind it. */
  start(): void {
    this.lobby.show(true);
    this.quality.settle();
    this.lastFrame = performance.now();
    this.renderer.setAnimationLoop((now) => this.frame(now));
    void this.stream();
  }

  private selectCharacter(): void {
    const w = this.world!;
    const { state, discovered, body, name, survival } = this.lobby.selected;
    w.player = new LocalPlayer(w.collision, state ?? {});
    w.survival.adopt(survival, state !== null && !survival, body, w.player);
    w.exploration = new Exploration(discovered);
    w.map.setDiscovered(w.exploration.found);
    void this.wear(body);
    this.hud.setName(name);
    this.level = cultivationOf(w.player.state.qi).level;
    this.lobby.render();
    void this.store.save(this.roster);
  }

  private readonly around = (radius: number): number => {
    const w = this.world!;
    const { x, z } = w.player.state;
    w.streamer.update(x, z, 4);
    return w.architecture.pending > 0 ? Math.min(0.95, w.streamer.progress(radius)) : w.streamer.progress(radius);
  };

  private async enterWorld(onProgress: (fraction: number) => void): Promise<void> {
    if (this.entering) return;
    this.entering = true;
    const w = this.world!;
    for (let f = this.around(ENTRY_DISTANCE); f < 1; f = this.around(ENTRY_DISTANCE)) {
      onProgress(f);
      w.architecture.update();
      await new Promise((r) => setTimeout(r));
    }
    await this.dressing;
    void this.saddle();
    settleOnGround(w.player.state, w.collision);
    this.scene.add(w.view.root);
    for (const steed of this.stable.all) this.scene.add(steed.root);
    this.stable.hide();
    while (w.survival.resources.prepare());
    w.camera = new FollowCamera(w.player.state.yaw);
    w.camera.camera.layers.enable(NO_REFLECT_LAYER);
    w.camera.resize(this.canvas.clientWidth, this.canvas.clientHeight);
    this.mode = 'world';
    this.region = null;
    // The last stage frame stays on screen until every world shader exists.
    this.renderer.setAnimationLoop(null);
    this.step(1 / 60, true);
    await this.renderer.compileAsync(this.scene, w.camera.camera);
    this.lobby.show(false);
    this.hud.show(true);
    this.input.enabled = true;
    this.quality.settle();
    this.lastFrame = performance.now();
    this.renderer.setAnimationLoop((now) => this.frame(now));
    this.entering = false;
  }

  private openLobby(): void {
    const w = this.world;
    if (!w || this.mode === 'lobby') return;
    this.save();
    document.exitPointerLock?.();
    this.input.enabled = false;
    this.hud.show(false);
    this.mode = 'lobby';
    void this.stable.outfit(this.body.travel);
    w.stage.adopt(w.view, this.stable);
    this.selectCharacter();
    this.lobby.show(true);
    this.resize();
    this.quality.settle();
  }

  /** Dragging turns the hero on the stage. */
  private bindTurntable(): void {
    let last: number | null = null;
    this.canvas.addEventListener('pointerdown', (e) => { last = this.mode === 'lobby' ? e.clientX : null; });
    window.addEventListener('pointerup', () => { last = null; });
    window.addEventListener('pointermove', (e) => {
      if (last === null || this.mode !== 'lobby') return;
      this.world!.stage.turn((e.clientX - last) * 0.01);
      last = e.clientX;
    });
  }

  /** Brings the chosen mounts into the stable. Without one of its own, a sword or staff carries the flight. */
  private async saddle(): Promise<void> {
    const { riding } = this.world!.survival.state;
    await this.stable.outfit({ ground: riding.ground, air: riding.flying ?? (this.body.staff ? 'staff' : 'sword'), water: riding.aquatic });
  }

  private chooseSteed(kind: MountId): void {
    const { state } = this.world!.survival;
    const slot = MOUNTS[kind].class;
    state.riding[slot] = kind;
    if (kind === 'lion') state.riding.ground = kind;
    else if (slot === 'ground' && state.riding.flying === 'lion') state.riding.flying = null;
    this.world!.survival.touch();
    this.saddle().catch((error: unknown) => console.error('Steed failed to load', kind, error));
  }

  private order(order: 'follow' | 'stay' | 'wander' | 'dismiss', kind: MountId): void {
    const { survival, player } = this.world!;
    const steed = this.stable.of(kind);
    if (order === 'dismiss') {
      if (steed) steed.root.visible = false;
      if (MOUNTS[kind].class === 'flying') {
        // Without a flying mount the cultivator's own sword takes over again.
        survival.state.riding.flying = null;
        if (survival.state.riding.ground === kind) survival.state.riding.ground = null;
        void this.saddle();
      }
      if (player.state.stance === 'mounted') player.state.stance = 'foot';
      survival.touch();
    } else if (steed) {
      steed.order = order;
      if (!steed.root.visible && player.state.stance === 'foot') steed.summon(player.view, this.footing);
    }
  }

  /** Everything the keyboard, the mouse or a button can ask for beyond the panels of the HUD itself. */
  private act(action: UiAction): void {
    const w = this.world;
    if (!w || this.mode !== 'world') return;
    const g = w.survival;
    const tab: Partial<Record<UiAction, Tab>> = { backpack: 'backpack', craft: 'craft', build: 'build' };
    if (action.startsWith('slot')) g.select(Number(action.slice(4)));
    else if (tab[action]) {
      if (g.mode && action === 'build') g.setMode(null);
      else if (this.ui.isOpen) this.hud.showBag(false);
      else this.ui.open(tab[action]!);
    } else if (action === 'rotate') g.rotate();
    else if (action === 'close' || action === 'secondary') g.setMode(null);
    else if (action === 'interact' && g.interact() === 'gather') this.input.tap(Button.Gather);
  }

  private recall(): void {
    if (this.mode !== 'world') return;
    const { state } = this.world!.player;
    const { seq, held, qi, health, stamina, spirit, falls } = state;
    Object.assign(state, createCharacter(), { seq, held, qi, health, stamina, spirit, falls });
    this.hud.announce(t('recalled'));
  }

  private releaseLantern(): void {
    if (this.mode !== 'world' || this.time - this.lastLantern < LANTERN_INTERVAL) return;
    this.lastLantern = this.time;
    const { x, y, z, yaw } = this.world!.player.view;
    this.world!.lanterns.release(x + Math.sin(yaw) * 0.9, y + 1.7, z + Math.cos(yaw) * 0.9);
  }

  /** Non-critical content arrives while the player is already able to move. */
  private async stream(): Promise<void> {
    const w = this.world!;
    const jobs: [AssetName, number, (scene: Object3D) => void][] = [
      ['trees.glb', 5, (o) => w.vegetation.addTrees(o, this.renderer)],
      ['golem.glb', 3, (o) => w.architecture.addStatues(o)],
      ['crane.glb', 2, (o) => w.scenery.addCranes(o)],
      ['dragon.glb', 6, (o) => {
        w.scenery.addDragon(o);
        w.stage.addDragon(o);
      }],
    ];
    const tasks = jobs.map(async ([name, priority, attach]) => {
      attach((await this.assets.model(name, priority)).scene);
      this.quality.settle(2);
    });
    if (this.quality.preset.heroHd && this.body.detailed) tasks.push(this.wear(this.body.id, true));
    if (this.mode === 'lobby') tasks.push(this.stable.outfit(this.body.travel));
    for (const r of await Promise.allSettled(tasks)) if (r.status === 'rejected') console.error('Streaming asset failed', r.reason);
  }

  /** Dresses the hero in another body, swapping only after its shaders are compiled so the change is seamless. */
  private wear(id: string, refresh = false): Promise<void> {
    const body = bodyOf(id);
    if (body === this.body && !refresh) return this.dressing;
    this.body = body;
    if (!refresh && this.mode === 'lobby') this.stable.outfit(body.travel).catch((error: unknown) => console.error('Steed failed to load', body.id, error));
    return (this.dressing = this.dress(body).catch((error: unknown) => console.error('Body failed to load', body.id, error)));
  }

  private async dress(body: Body): Promise<void> {
    const w = this.world!;
    const detailed = this.quality.preset.heroHd ? body.detailed : undefined;
    const [main, proxy] = await Promise.all([this.assets.model(detailed ?? body.light, 8), detailed ? this.assets.model(body.light, 8) : null]);
    const view = new PlayerView(main, this.environment!, body, proxy);
    await this.renderer.compileAsync(view.root, w.camera.camera, this.scene);
    if (body !== this.body) {
      view.dispose();
      return;
    }
    w.view.root.removeFromParent();
    w.view.dispose();
    w.view = view;
    if (this.mode === 'lobby') w.stage.adopt(view, this.stable);
    else this.scene.add(view.root);
    this.quality.settle(2);
  }

  private frame(now: number): void {
    const elapsed = now - this.lastFrame;
    // The slack keeps a 60 Hz display from skipping frames because of timer jitter.
    if (elapsed < 1000 / this.settings.fpsCap - 2.5) return;
    this.lastFrame = now;
    const t0 = performance.now();
    // Quality changes reallocate the canvas, so they must land before the frame is drawn.
    this.quality.sample(elapsed);
    const dt = Math.min(elapsed / 1000, 0.1);
    const w = this.world!;
    if (this.mode === 'lobby') {
      w.stage.update(w.view, dt);
      if (!this.entering) {
        this.around(ENTRY_DISTANCE);
        w.architecture.update();
        w.terrain.update(this.lookDir.set(w.player.state.x, 2, w.player.state.z), 2);
      }
    } else this.step(dt, false);
    this.render();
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
    if (this.hud.panelOpen) input.buttons = 0;
    if (!this.stable.carrying('mounted', w.player.state.swimming)) input.buttons &= ~Button.Mount;
    w.survival.filter(input);
    w.camera.autoFollow = this.settings.autoFollow && document.body.classList.contains('touch');
    w.player.update(input, w.camera.yaw, dt);
    const s = w.player.view;
    this.stable.update(s, dt, this.footing);
    const carrier = this.stable.carrying(s.stance, s.swimming);
    w.view.update(s, dt, carrier);
    w.effects.update(s, dt, w.survival.trace);
    w.lanterns.update(dt);
    w.camera.update(input, s, w.collision, dt, carrier?.spec);
    w.survival.update(dt, this.time, this.temperature, w.camera, w.view);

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
    w.monuments.update(this.time, eye);
    w.scenery.update(this.time, eye, this.fog.density);
    this.updateSun(s.x, s.y, s.z, dir);

    this.sinceExplore += dt;
    if (this.sinceExplore > 0.3) {
      this.sinceExplore = 0;
      const { exploration: e } = w;
      const reached = e.update(s.x, s.z);
      if (reached) {
        this.hud.announce(t(reached as TextKey), 'discovered');
        w.player.state.qi += QI_PER_LANDMARK;
        w.map.setDiscovered(e.found);
      }
      const region = regionAt(s.x, s.z);
      const { level, realm, stage } = cultivationOf(s.qi);
      if (level > this.level) this.hud.announce(`${t(realm)} ${stage}`, 'breakthrough');
      else if (region !== this.region && !reached) this.hud.announce(t(region));
      this.level = level;
      this.region = region;
      this.temperature = temperatureAt(s.x, s.y, s.z);
      this.hud.setQuest(e.found.size, LANDMARKS.length, e.nearest ? e.distance : null);
    }
    this.hud.setMountReady(this.stable.carrying('mounted', s.swimming) !== null);
    const { survival: g } = w;
    const tool = g.hand.stack;
    this.hud.update(s, (w.exploration.current as TextKey | null) ?? this.region ?? 'sea', this.temperature, g.abilities, this.effects(), tool?.d !== undefined ? tool.d / itemOf(tool.id).durability! : null, g.abilities.block);
    const goal = g.goal;
    this.hud.setGoal(goal ? t(goal.id as TextKey) : t('allGoals'), goal?.progress?.(g.state) ?? null);
    this.ui.update(dt, w.camera.camera, this.canvas.clientWidth, this.canvas.clientHeight);
    w.map.update(s, w.exploration.nearest, this.hud.mapOpen);

    this.sinceSave += dt;
    if (this.sinceSave > SAVE_INTERVAL) this.save();
  }

  private effects(): Effect[] {
    const g = this.world!.survival;
    return [
      ...(g.cold ? [{ text: 'fxCold', tone: 'bad' } as const] : []),
      ...(g.state.warm > 0 ? [{ text: 'fxWarm', tone: 'good', value: `${Math.ceil(g.state.warm / 10) * 10}s` } as const] : []),
      ...(g.load > g.limit ? [{ text: 'fxHeavy', tone: 'bad' } as const] : []),
      ...(g.nearFire ? [{ text: 'fxFire', tone: 'good' } as const] : []),
      ...(g.comfort > 2 ? [{ text: 'fxHome', tone: 'good', value: `+${g.comfort}` } as const] : []),
    ];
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
    if (this.mode === 'lobby') {
      this.renderer.render(w.stage.scene, w.stage.camera);
      return;
    }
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
    frameShadow(this.sun, p.shadowRange, 190);

    const w = this.world;
    if (!w) return;
    w.stage.sun.castShadow = shadows;
    if (shadows) w.stage.sun.shadow.mapSize.set(1024, 1024);
    frameShadow(w.stage.sun, 9, 140);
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
    this.world?.stage.resize(width, height);
    if (this.lastFrame > 0 && !this.entering) this.render();
  }

  private onSettings(s: Settings): void {
    saveSettings(s);
    this.input.sensitivity = s.sensitivity;
    this.world?.survival.sounds.setVolume(s.sound);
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
    if (!w || this.mode !== 'world') return;
    const { x, y, z, yaw, health, stamina, qi, spirit, stance, grounded, swimming } = w.player.state;
    const flying = stance === 'flying';
    // Mid-air the last firm place is kept, but what was gathered or built is never left behind.
    const last = this.lobby.selected.state;
    const state = grounded || swimming || flying || !last ? { x, y, z, yaw, health, stamina, qi, spirit, stance: flying ? 'flying' : 'foot' } : { ...last, qi };
    Object.assign(this.lobby.selected, { state, survival: w.survival.state, discovered: [...w.exploration.found], savedAt: Date.now() });
    void this.store.save(this.roster);
  }
}

/** The land may have changed since the character was saved; never start inside it or drop from the sky. */
function settleOnGround(s: CharacterState, world: CollisionWorld): void {
  const ground = world.groundAt(s.x, s.z, s.y, 0.6);
  if (s.y < ground) s.y = ground;
  if (s.stance === 'flying') return;
  s.grounded = s.y - ground < 0.3;
  s.gliding = !s.grounded;
}

function frameShadow(sun: DirectionalLight, range: number, far: number): void {
  const cam: OrthographicCamera = sun.shadow.camera;
  cam.left = cam.bottom = -range;
  cam.right = cam.top = range;
  cam.near = 1;
  cam.far = far;
  cam.updateProjectionMatrix();
}

const CLIMATE: Record<Biome, number> = { meadow: 22, snow: -11, ash: 37, desert: 38, autumn: 15, blossom: 19, tropic: 30 };

/** Degrees Celsius; mountains cool faster than in reality so height is felt. */
function temperatureAt(x: number, y: number, z: number): number {
  const { inland, island } = landAt(x, z);
  return Math.round((inland < -60 ? 21 : CLIMATE[island.biome]) - Math.max(0, y) / 22);
}

function regionAt(x: number, z: number): TextKey {
  if (Math.hypot(x, z) < 560) return 'valley';
  const { inland, island } = landAt(x, z);
  return inland < -60 ? 'sea' : (island.id as TextKey);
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
