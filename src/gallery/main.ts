import {
  ACESFilmicToneMapping, CircleGeometry, Color, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, PerspectiveCamera, PMREMGenerator, Scene, WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { BEAST_MOVES, Exhibit, PERSON_MOVES, type Move } from './Exhibit';
import { TABS, type Tab } from './roster';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');
const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.setClearColor('#2b4148');
renderer.toneMapping = ACESFilmicToneMapping;
const scene = new Scene();
scene.background = new Color('#2b4148');
const environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const sun = new DirectionalLight('#fff3dd', 2.4);
sun.position.set(2.5, 4, 5);
scene.add(new HemisphereLight('#dcebf5', '#6a5a48', 1.1), sun);
const floor = new Mesh(new CircleGeometry(1, 48).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#1d2f35' }));
scene.add(floor);
const camera = new PerspectiveCamera(26, 1, 0.02, 200);
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

let tab: Tab = TABS[0]!;
let exhibits: (Exhibit | null)[] = [];
let picked = -1;
let move: Move = 'idle';
let [bones, wire, spin] = [false, false, true];
let [yaw, pitch, zoom, lift] = [0.25, 0.06, 1, 0];
let visit = 0;

const loadedCell = (i: number, e: Exhibit): void => {
  const cell = $('grid').children[i]!;
  cell.classList.toggle('rigged', e.rigged);
  cell.querySelector('small')!.textContent = e.rigged ? `Rig ${e.bones.length} bones` : e.moves.length > 0 ? 'Tanpa rig, sayap animasi' : 'Tanpa rig';
};

async function open(next: Tab): Promise<void> {
  const mine = ++visit;
  tab = next;
  exhibits.forEach((e) => e?.dispose());
  exhibits = tab.entries.map(() => null);
  pick(-1);
  $('grid').replaceChildren(...tab.entries.map((e, i) => {
    const b = document.createElement('button');
    b.innerHTML = '<span><b></b><small></small></span>';
    b.querySelector('b')!.textContent = e.name;
    b.onclick = () => { if (exhibits[i]) pick(i); };
    return b;
  }));
  for (const b of $('tabs').children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.id === tab.id));
  layout();
  $('busy').hidden = false;
  let left = tab.entries.length;
  await Promise.all(tab.entries.map(async (entry, i) => {
    try {
      const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}${entry.file}?v=${__ASSET_VERSION__}`);
      if (mine !== visit) return;
      const e = new Exhibit(entry, gltf, environment);
      scene.add(e.root);
      exhibits[i] = e;
      e.play(move);
      e.wire(wire);
      if (bones) e.showBones(true);
      loadedCell(i, e);
      if (i === picked || picked < 0) buttons();
    } catch (error) {
      console.error(entry.file, error);
      if (mine === visit) $('grid').children[i]!.querySelector('small')!.textContent = 'Gagal dimuat';
    } finally {
      if (mine === visit) $('busy').hidden = --left === 0;
    }
  }));
}

function pick(i: number): void {
  picked = i;
  const e = exhibits[i];
  $('grid').hidden = Boolean(e);
  for (const id of ['card', 'prev', 'next']) $(id).hidden = !e;
  [zoom, lift] = [1, 0];
  $('report').textContent = '';
  if (e) {
    $('name').textContent = e.entry.name;
    $('facts').textContent = `${Math.round(e.triangles).toLocaleString('id-ID')} segitiga · ${e.rigged ? `${e.bones.length} bones` : 'tanpa rig'}`;
    $('note').textContent = e.entry.note ?? '';
  }
  buttons();
}

function step(by: number): void {
  for (let k = 1; k <= exhibits.length; k++) {
    const i = (picked + by * k + exhibits.length * k) % exhibits.length;
    if (exhibits[i]) return pick(i);
  }
}

function chip(label: string, on: boolean, act: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = label;
  b.setAttribute('aria-pressed', String(on));
  b.onclick = act;
  return b;
}

function buttons(): void {
  const one = exhibits[picked];
  const shown = one ? [one] : exhibits.filter((e) => e !== null);
  const moves = one ? one.moves : (tab.people ? PERSON_MOVES : BEAST_MOVES).filter(([m]) => shown.some((e) => e.moves.some(([own]) => own === m)));
  const current = one ? one.move : move;
  $('clips').replaceChildren(...moves.map(([id, label]) => chip(label, current === id, () => {
    move = id;
    for (const e of exhibits) e?.play(id);
    buttons();
  })));
  $('tools').replaceChildren(
    chip('Skeleton', bones, () => { bones = !bones; exhibits.forEach((e) => e?.showBones(bones)); buttons(); }),
    chip('Wireframe', wire, () => { wire = !wire; exhibits.forEach((e) => e?.wire(wire)); buttons(); }),
    chip('Putar', spin, () => { spin = !spin; buttons(); }),
    ...(one ? [chip('Cek Rig', false, () => check(one))] : []),
  );
}

function check(e: Exhibit): void {
  const r = e.inspect();
  const torn = r.worst?.torn ?? 0;
  const lines = r.bones === 0 || !e.rigged
    ? ['Tidak ada skeleton, jadi belum bisa dianimasikan.']
    : [
      r.loose === 0 ? 'Semua vertex terikat ke bone.' : `${r.loose} vertex belum terikat penuh.`,
      `Bagian yang tertarik paling banyak: ${torn.toFixed(1).replace('.', ',')}% (${r.worst!.move}).`,
      ...(r.idle.length > 0 ? [`${r.idle.length} bone tidak menggerakkan mesh.`] : []),
    ];
  $('report').textContent = lines.join('\n');
  $('report').classList.toggle('warn', !e.rigged || r.loose > 0 || torn > 2);
}

function layout(): void {
  const [w, h] = [innerWidth, innerHeight];
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  const grid = $('grid');
  const was = grid.hidden;
  grid.hidden = false;
  const box = grid.getBoundingClientRect();
  grid.hidden = was;
  const n = tab.entries.length;
  const shape = tab.people ? 0.56 : 1;
  // As many columns as make the cells closest to the shape of what stands in them.
  let [best, score] = [1, Infinity];
  for (let c = 1; c <= n; c++) {
    const rows = Math.ceil(n / c);
    const size = Math.min(box.width / c / shape, box.height / rows);
    if (-size < score) [best, score] = [c, -size];
  }
  grid.style.gridTemplate = `repeat(${Math.ceil(n / best)}, minmax(0, 1fr)) / repeat(${best}, minmax(0, 1fr))`;
}

function shoot(e: Exhibit, x: number, y: number, w: number, h: number, close: number, label: number): void {
  const aspect = w / h;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  const { size } = e;
  const wide = tab.people ? Math.min(size.x, size.y * 0.72) : Math.hypot(size.x, size.z) * 0.86;
  const half = Math.tan((camera.fov * Math.PI) / 360);
  const usable = (h - label) / h;
  const distance = (Math.max((size.y * 1.12) / usable, wide / aspect) / 2 / half + size.z * 0.35) / close;
  const middle = size.y * 0.5 + lift * size.y - (size.y * 0.5 * (1 - usable)) / usable;
  camera.position.set(Math.sin(yaw) * Math.cos(pitch) * distance, middle + Math.sin(pitch) * distance, Math.cos(yaw) * Math.cos(pitch) * distance);
  camera.lookAt(0, middle, 0);
  floor.scale.setScalar(Math.max(size.x, size.z) * 0.75);
  renderer.setViewport(x, y, w, h);
  renderer.setScissor(x, y, w, h);
  renderer.render(scene, camera);
}

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (spin && !drag.size) yaw += dt * 0.45;
  renderer.setScissorTest(false);
  renderer.clear();
  renderer.setScissorTest(true);
  const one = exhibits[picked];
  const cells = one ? [] : [...$('grid').children].map((c) => c.getBoundingClientRect());
  exhibits.forEach((e, i) => {
    if (!e || (one && e !== one)) return;
    e.update(dt);
    for (const other of exhibits) if (other) {
      other.root.visible = other === e;
      other.bonesVisible(other === e);
    }
    if (one) {
      // The card keeps its own corner: above the model on a tall screen, beside it on a wide one.
      const [card, foot] = [$('card').getBoundingClientRect(), document.querySelector('footer')!.getBoundingClientRect().top];
      const tall = innerHeight > innerWidth;
      const [x, y] = tall ? [0, card.bottom] : [card.right, document.querySelector('header')!.getBoundingClientRect().bottom];
      shoot(e, x, innerHeight - foot, innerWidth - x, foot - y, zoom, 0);
      if (e.move === 'joints') $('report').textContent = `Bone: ${e.bending}`;
    } else {
      const c = cells[i]!;
      shoot(e, c.left, innerHeight - c.bottom, c.width, c.height, 1, 34);
    }
  });
  requestAnimationFrame(frame);
}

const drag = new Map<number, { x: number; y: number }>();
canvas.addEventListener('pointerdown', (e) => { drag.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  const from = drag.get(e.pointerId);
  if (!from) return;
  const other = [...drag].find(([id]) => id !== e.pointerId)?.[1];
  if (other) {
    zoom = Math.min(8, Math.max(0.6, (zoom * Math.hypot(e.clientX - other.x, e.clientY - other.y)) / Math.max(1, Math.hypot(from.x - other.x, from.y - other.y))));
    lift += ((e.clientY - from.y) / innerHeight / zoom) * 0.6;
  } else {
    yaw -= (e.clientX - from.x) * 0.009;
    if (zoom > 1.05) lift += (e.clientY - from.y) / innerHeight / zoom;
    else pitch = Math.min(1.2, Math.max(-0.2, pitch + (e.clientY - from.y) * 0.005));
  }
  lift = Math.min(0.55, Math.max(-0.55, lift));
  Object.assign(from, { x: e.clientX, y: e.clientY });
});
for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, (e) => drag.delete(e.pointerId));
canvas.addEventListener('wheel', (e) => { zoom = Math.min(8, Math.max(0.6, zoom * Math.exp(-e.deltaY * 0.0012))); }, { passive: true });
addEventListener('resize', layout);
$('back').onclick = () => pick(-1);
$('prev').onclick = () => step(-1);
$('next').onclick = () => step(1);
$('tabs').append(...TABS.map((t) => {
  const b = chip(t.name, false, () => void open(t));
  b.dataset.id = t.id;
  return b;
}));
if (location.hash === '#debug') Object.assign(window, { gallery: { get exhibits() { return exhibits; } } });

const wanted = new URLSearchParams(location.search).get('tab');
void open(TABS.find((t) => t.id === wanted) ?? TABS[0]!);
requestAnimationFrame(frame);
