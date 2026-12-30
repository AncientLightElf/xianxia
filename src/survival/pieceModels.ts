import { Color, type BufferGeometry, type Vector3 } from 'three';
import { lerp } from '../shared/math';
import { CELL, pieceOf, STOREY } from '../shared/survival/pieces';
import { Builder, Layer, MAT, type Surface } from '../world/architecture/Builder';
import { railing, roof } from '../world/architecture/parts';

const surface = (layer: number, color: string, tile: number, glow = 0): Surface => ({ layer, color: new Color(color), glow, tile });
const M = {
  ...MAT,
  log: surface(Layer.Timber, '#8c6a48', 1.2), board: surface(Layer.Timber, '#a98660', 1.1), raw: surface(Layer.Timber, '#6d4e35', 1),
  block: surface(Layer.Stone, '#a8a39b', 1.5), dark: surface(Layer.Stone, '#6c6862', 1.6), brick: surface(Layer.Stone, '#a35f47', 0.9), thatch: surface(Layer.Timber, '#c2a86a', 0.5), thatchDark: surface(Layer.Timber, '#8f7a48', 0.5),
  iron: surface(Layer.Plaster, '#4a4e55', 1), silver: surface(Layer.Plaster, '#aab4c0', 1), jade: surface(Layer.Plaster, '#58a883', 1, 0.35), violet: surface(Layer.Plaster, '#8a6be0', 1, 0.8), ember: surface(Layer.Plaster, '#ff7a26', 1, 2.6), soot: surface(Layer.Plaster, '#1c1a19', 1),
  cloth: surface(Layer.Plaster, '#7c2a2e', 1), silk: surface(Layer.Plaster, '#d9cfb8', 1), indigo: surface(Layer.Plaster, '#2f3a63', 1), glass: surface(Layer.Window, '#dfeef0', 1, 0.35), paper: surface(Layer.Plaster, '#e9dcbd', 1),
};
const H = CELL / 2;
type Build = (b: Builder, grade: number, open: boolean) => void;

const posts = (b: Builder, m: Surface = M.raw): void => { for (const x of [-H + 0.12, H - 0.12]) b.box(x, 0, 0, 0.18, STOREY, 0.2, m); };
/** Horizontal logs between two posts, leaving an opening from x0 to x1 below `top` and above `sill`. */
function logs(b: Builder, open: { x0: number; x1: number; sill: number; top: number } | null): void {
  const rows = 10;
  const h = STOREY / rows;
  for (let i = 0; i < rows; i++) {
    const y = i * h;
    const spans = open && y + h > open.sill + 0.05 && y < open.top - 0.05 ? [[-H, open.x0], [open.x1, H]] : [[-H, H]];
    for (const [a, c] of spans) b.box((a! + c!) / 2, y, 0, c! - a!, h - 0.015, 0.16 + (i % 2) * 0.012, i % 3 ? M.log : M.board);
  }
}
const masonry = (b: Builder, m: Surface, t = 0.24): void => {
  b.box(0, 0, 0, CELL, STOREY, t, m);
  if (!b.fine) return;
  b.box(0, 0, 0, CELL, 0.24, t + 0.08, M.dark);
  b.box(0, STOREY - 0.14, 0, CELL, 0.14, t + 0.08, M.timberDark);
};
const legs = (b: Builder, w: number, d: number, h: number, t: number, m: Surface): void => { for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(x * (w / 2 - t), 0, z * (d / 2 - t), t, h, t, m); };
/** Lattice of thin bars filling a rectangle in the wall plane. */
function lattice(b: Builder, x0: number, x1: number, y0: number, y1: number, z: number, n: number, m: Surface): void {
  for (let i = 0; i <= n; i++) b.box(lerp(x0, x1, i / n), y0, z, 0.035, y1 - y0, 0.04, m);
  for (let j = 0; j <= n; j++) b.box((x0 + x1) / 2, lerp(y0, y1, j / n) - 0.015, z, x1 - x0, 0.03, 0.045, m);
}
const cornerBand = (b: Builder, w: number, d: number, y: number, h: number, m: Surface): void => { b.box(0, y, 0, w + 0.03, h, d + 0.03, m); };

function hearth(b: Builder, r: number): void {
  const n = b.fine ? 11 : 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    b.rotated(a, () => b.prism(0, r, -0.08, 0.13 + (i % 3) * 0.03, 0.13, 0.085, 6, i % 2 ? M.dark : M.block, { phase: i }));
  }
  b.prism(0, 0, 0, 0.05, r * 0.9, r * 0.75, 10, M.soot);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    b.bar([[Math.cos(a) * r * 0.72, 0.03, Math.sin(a) * r * 0.72], [Math.cos(a) * 0.05, 0.32, Math.sin(a) * 0.05]], 0.09, 0.08, i % 2 ? M.raw : M.soot);
  }
}

const BUILD: Record<string, Build> = {
  woodFoundation: (b) => {
    for (let i = 0; i < 8; i++) b.box(-H + (i + 0.5) * (CELL / 8), -0.09, 0, CELL / 8 - 0.012, 0.09, CELL, i % 2 ? M.board : M.deck);
    for (const x of [-1, 0, 1]) b.box(x * (H - 0.12), -0.3, 0, 0.2, 0.21, CELL, M.raw);
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.prism(x * (H - 0.2), z * (H - 0.2), -2.9, -0.28, 0.15, 0.14, b.fine ? 8 : 4, M.log, { cap: false });
    if (b.fine) for (const z of [-1, 1]) b.box(0, -0.2, z * (H - 0.03), CELL, 0.2, 0.08, M.timberDark);
  },
  stoneFoundation: (b) => { b.box(0, -2.9, 0, CELL, 2.78, CELL, M.block); b.box(0, -0.12, 0, CELL, 0.12, CELL, M.paving); if (b.fine) cornerBand(b, CELL, CELL, -0.2, 0.09, M.dark); },
  reinforcedFoundation: (b) => { b.box(0, -2.9, 0, CELL, 2.78, CELL, M.brick); b.box(0, -0.12, 0, CELL, 0.12, CELL, M.paving); for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(x * (H - 0.09), -2.9, z * (H - 0.09), 0.2, 2.86, 0.2, M.iron); cornerBand(b, CELL, CELL, -0.24, 0.1, M.iron); },
  woodFloor: (b) => { for (let i = 0; i < 8; i++) b.box(-H + (i + 0.5) * (CELL / 8), -0.08, 0, CELL / 8 - 0.012, 0.08, CELL, i % 2 ? M.board : M.deck, true); for (const z of [-1, 0, 1]) b.box(0, -0.22, z * (H - 0.1), CELL, 0.15, 0.15, M.raw, true); },
  balcony: (b) => { BUILD.woodFloor!(b, 1, false); railing(b, [-H + 0.06, H - 0.06], [H - 0.06, H - 0.06], 0); for (const x of [-1, 1]) { railing(b, [x * (H - 0.06), -H + 0.1], [x * (H - 0.06), H - 0.06], 0); b.bar([[x * (H - 0.2), -1, -H + 0.05], [x * (H - 0.2), -0.2, H - 0.4]], 0.12, 0.12, M.raw); } },
  stairs: (b) => {
    const n = 12;
    for (let i = 0; i < n; i++) b.box(0, ((i + 1) / n) * STOREY - 0.06, H - (i + 0.5) * (CELL / n), 2.3, 0.06, CELL / n + 0.05, M.board, true);
    for (const x of [-1, 1]) { b.bar([[x * 1.18, -0.2, H], [x * 1.18, STOREY - 0.2, -H]], 0.09, 0.26, M.raw); if (b.fine) { b.bar([[x * 1.18, 0.95, H - 0.1], [x * 1.18, STOREY + 0.85, -H + 0.05]], 0.07, 0.07, M.timber); for (let i = 0; i < 5; i++) b.box(x * 1.18, (i / 4) * (STOREY - 0.25) + 0.1, lerp(H - 0.12, -H + 0.12, i / 4), 0.06, 0.95, 0.06, M.timber); } }
  },
  entrySteps: (b) => { const n = 6; for (let i = 0; i < n; i++) b.box(0, -1.7, (i + 0.5) * 0.31, 1.9, 1.7 - i * 0.235, 0.32, i % 2 ? M.block : M.paving); for (const x of [-1, 1]) b.bar([[x * 1.03, -0.1, -0.02], [x * 1.03, -1.5, 1.9]], 0.18, 0.2, M.dark); },
  woodWall: (b) => { logs(b, null); posts(b); }, stoneWall: (b) => masonry(b, M.block), brickWall: (b) => masonry(b, M.brick),
  doorWall: (b, _, open) => {
    logs(b, { x0: -0.6, x1: 0.6, sill: 0, top: 2.25 });
    posts(b);
    for (const x of [-0.65, 0.65]) b.box(x, 0, 0, 0.12, 2.3, 0.26, M.lacquer);
    b.box(0, 2.22, 0, 1.44, 0.16, 0.28, M.lacquer);
    for (const s of [-1, 1]) b.moved(s * 0.59, 0, 0, () => b.rotated(open ? s * 1.75 : 0, () => {
      b.box(-s * 0.29, 0.03, 0, 0.57, 2.17, 0.06, M.timber);
      if (!b.fine) return;
      lattice(b, -s * 0.29 - 0.23, -s * 0.29 + 0.23, 1, 2.08, 0.035, 4, M.timberDark);
      b.prism(-s * 0.49, 0.05, 0.94, 1.02, 0.04, 0.04, 8, M.gold);
    }));
  },
  gateWall: (b) => {
    const n = b.fine ? 24 : 12;
    // The wall around a circular opening, built as wedges from the ring to the frame.
    for (const z of [0.13, -0.13]) for (let i = 0; i < n; i++) {
      const at = (k: number): [number, number, number, number] => {
        const a = -Math.PI / 2 + 0.72 + (k / n) * (2 * Math.PI - 1.44);
        const [c, s] = [Math.sin(a + Math.PI / 2 - Math.PI), -Math.cos(a + Math.PI / 2 - Math.PI)];
        const [x, y] = [c * 1.24, 1.32 + s * 1.24];
        const k2 = Math.min(H / Math.max(1e-3, Math.abs(c)), (s > 0 ? STOREY - 1.32 : 1.32) / Math.max(1e-3, Math.abs(s)));
        return [x, Math.max(0, y), c * k2, Math.max(0, 1.32 + s * k2)];
      };
      const [a, c] = [at(i), at(i + 1)];
      if (z > 0) b.quad([a[0], a[1], z], [c[0], c[1], z], [c[2], c[3], z], [a[2], a[3], z], M.plaster);
      else b.quad([c[0], c[1], z], [a[0], a[1], z], [a[2], a[3], z], [c[2], c[3], z], M.plaster);
      if (z > 0) b.quad([c[0], c[1], 0.17], [a[0], a[1], 0.17], [a[0], a[1], -0.17], [c[0], c[1], -0.17], M.dark);
    }
    b.box(0, STOREY - 0.2, 0, CELL, 0.2, 0.42, M.roof);
    for (const x of [-1, 1]) b.box(x * (H - 0.06), 0, 0, 0.14, STOREY - 0.2, 0.34, M.block);
  },
  windowWall: (b) => {
    logs(b, { x0: -0.75, x1: 0.75, sill: 0.95, top: 2.3 });
    posts(b);
    for (const [x, y, w, h] of [[-0.78, 0.9, 0.1, 1.5], [0.78, 0.9, 0.1, 1.5], [0, 0.86, 1.66, 0.1], [0, 2.28, 1.66, 0.12]] as const) b.box(x, y, 0, w, h, 0.26, M.lacquer);
    b.quad([-0.75, 0.95, 0.02], [0.75, 0.95, 0.02], [0.75, 2.3, 0.02], [-0.75, 2.3, 0.02], M.glass, 2, 1);
    b.quad([0.75, 0.95, -0.02], [-0.75, 0.95, -0.02], [-0.75, 2.3, -0.02], [0.75, 2.3, -0.02], M.glass, 2, 1);
  },
  fence: (b) => { railing(b, [-H, 0], [H, 0], 0); for (const x of [-1, 1]) { b.box(x * (H - 0.06), 0, 0, 0.14, 1.05, 0.14, M.lacquer); b.prism(x * (H - 0.06), 0, 1.05, 1.18, 0.09, 0.02, 6, M.gold); } },
  pillar: (b) => { b.prism(0, 0, 0.12, STOREY, 0.14, 0.13, b.fine ? 12 : 6, M.lacquer, { smooth: true, cap: false }); b.prism(0, 0, 0, 0.16, 0.24, 0.18, 8, M.carved); if (b.fine) for (const a of [0, Math.PI / 2]) b.rotated(a, () => b.box(0, STOREY - 0.26, 0, 0.62, 0.14, 0.16, M.timber)); },
  beam: (b) => { b.box(0, STOREY - 0.3, 0, CELL, 0.28, 0.2, M.timber, true); if (b.fine) b.box(0, STOREY - 0.36, 0, CELL * 0.92, 0.07, 0.12, M.gold, true); },
  roof: (b) => {
    for (const [i, m] of [M.thatchDark, M.thatch, M.thatch].entries()) {
      const [r, y] = [H + 0.34 - i * 0.12, i * 0.13];
      roofShell(b, r, y - 0.04, 1.05, m!);
    }
    b.box(0, 1.2, 0, 0.5, 0.16, 0.5, M.thatchDark);
  },
  curvedRoof: (b) => { roof(b, { corners: [[-H - 0.42, H + 0.42], [H + 0.42, H + 0.42], [H + 0.42, -H - 0.42], [-H - 0.42, -H - 0.42]], tops: [[-0.45, 0.45], [0.45, 0.45], [0.45, -0.45], [-0.45, -0.45]], y: -0.02, height: 1.25, curl: 0.42 }); b.box(0, 1.12, 0, 1, 0.16, 1, M.ridge); if (b.fine) { b.prism(0, 0, 1.26, 1.5, 0.2, 0.12, 8, M.ridge); b.prism(0, 0, 1.5, 1.85, 0.13, 0.02, 8, M.gold, { smooth: true }); } b.box(0, -0.18, 0, CELL, 0.18, CELL, M.timberDark, true); },
  rampart: (b) => { b.box(0, -1, 0, 4, 4.3, 0.9, M.block); b.box(0, 3.3, 0, 4, 0.16, 1.16, M.paving); for (const z of [-0.5, 0.5]) for (let i = 0; i < 4; i++) b.box(-1.5 + i, 3.46, z, 0.6, 0.55, 0.16, M.block); if (b.fine) { b.box(0, -1, 0, 4.02, 1.5, 1.02, M.dark); b.box(0, 2.9, 0, 4.02, 0.1, 0.98, M.timberDark); } },

  workbench: (b, g) => {
    const top = g >= 4 ? M.timberDark : g >= 2 ? M.timber : M.board;
    b.box(0, 0.86, 0, 1.9, 0.1, 0.95, top, true);
    legs(b, 1.8, 0.85, 0.86, 0.13, g >= 3 ? M.lacquer : M.raw);
    b.box(0, 0.26, 0, 1.6, 0.06, 0.65, M.log, true);
    if (!b.fine) return;
    b.box(-0.55, 0.96, -0.3, 0.5, 0.1, 0.22, M.raw);
    b.bar([[0.2, 0.97, 0.1], [0.55, 0.97, 0.22]], 0.04, 0.04, M.raw);
    b.box(0.6, 0.95, 0.24, 0.16, 0.09, 0.09, M.block);
    b.prism(0.75, -0.2, 0.96, 1.16, 0.09, 0.08, 10, M.raw);
    if (g >= 2) { cornerBand(b, 1.9, 0.95, 0.83, 0.05, M.iron); for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(x * 0.83, 0, z * 0.36, 0.16, 0.16, 0.16, M.iron); b.box(0.2, 0.96, -0.3, 0.2, 0.15, 0.16, M.iron); b.box(0.2, 1.11, -0.3, 0.34, 0.07, 0.15, M.iron); }
    if (g >= 3) { b.box(0, 0.96, -0.44, 1.9, 0.9, 0.06, M.lacquer, true); for (let i = 0; i < 6; i++) b.box(-0.75 + i * 0.3, 1.2, -0.39, 0.035, 0.42, 0.03, i % 2 ? M.silver : M.gold); b.box(0, 1.84, -0.42, 2.04, 0.08, 0.16, M.gold); b.lantern(-0.95, 1.55, -0.3, 0.7); }
    if (g >= 4) { for (const x of [-1, 1]) b.prism(x * 0.82, -0.3, 0.96, 1.5, 0.07, 0.02, 6, M.violet); b.prism(0, 0.05, 0.96, 0.985, 0.34, 0.34, 20, M.jade); }
    if (g >= 5) { b.moved(0, 1.9, -0.42, () => { roof(b, { corners: [[-1.25, 0.42], [1.25, 0.42], [1.25, -0.3], [-1.25, -0.3]], tops: [[-0.8, 0.02], [0.8, 0.02], [0.8, -0.02], [-0.8, -0.02]], y: 0, height: 0.36, curl: 0.2 }); }); b.prism(0, 0.05, 1.25, 1.55, 0.1, 0.02, 6, M.lantern); b.prism(0, 0.05, 1.1, 1.25, 0.02, 0.1, 6, M.lantern, { cap: false }); }
  },
  campfire: (b) => hearth(b, 0.52),
  furnace: (b) => {
    b.prism(0, 0, 0, 0.22, 0.86, 0.84, 10, M.dark);
    const n = b.fine ? 16 : 8;
    for (const [y0, y1, r0, r1] of [[0.2, 0.75, 0.76, 0.8], [0.75, 1.25, 0.8, 0.66], [1.25, 1.7, 0.66, 0.4], [1.7, 2.25, 0.36, 0.3]] as const) b.prism(0, 0, y0, y1, r0, r1, n, y0 > 1.6 ? M.dark : M.brick, { phase: 0.2, cap: y0 > 1.6 });
    if (b.fine) for (const [y, r] of [[0.72, 0.84], [1.22, 0.7], [1.68, 0.43]] as const) b.prism(0, 0, y, y + 0.07, r, r, n, M.block);
    b.box(0, 0.22, 0.7, 0.62, 0.62, 0.24, M.block);
    b.box(0, 0.28, 0.815, 0.4, 0.42, 0.02, M.soot);
    b.box(0, 0.28, 0.82, 0.34, 0.12, 0.03, M.ember);
    b.box(0, 0.84, 0.76, 0.74, 0.1, 0.2, M.dark);
    b.prism(0, 0, 2.25, 2.28, 0.24, 0.24, 10, M.soot);
  },
  forge: (b) => {
    b.box(-0.45, 0, 0, 1.05, 0.8, 1.1, M.brick); b.box(-0.45, 0.8, 0, 1.15, 0.1, 1.2, M.block); b.prism(-0.45, 0, 0.9, 0.94, 0.4, 0.36, 12, M.ember); b.prism(-0.45, -0.42, 0.9, 1.9, 0.3, 0.16, 8, M.dark);
    b.prism(0.6, 0.1, 0, 0.5, 0.27, 0.25, 10, M.raw); b.box(0.6, 0.5, 0.1, 0.28, 0.16, 0.2, M.iron); b.box(0.6, 0.66, 0.1, 0.56, 0.13, 0.24, M.iron); b.bar([[0.88, 0.69, 0.1], [1.06, 0.73, 0.1]], 0.12, 0.05, M.iron);
    if (b.fine) { b.bar([[0.5, 0.8, 0.1], [0.72, 0.84, 0.2]], 0.035, 0.035, M.raw); b.box(0.5, 0.79, 0.09, 0.1, 0.1, 0.17, M.iron); b.box(0.75, 0, -0.42, 0.4, 0.42, 0.3, M.timber); }
  },
  alchemyFurnace: (b) => {
    for (let i = 0; i < 3; i++) b.rotated((i / 3) * Math.PI * 2, () => b.bar([[0, 0, 0.5], [0, 0.36, 0.42]], 0.14, 0.16, M.gold));
    const n = b.fine ? 18 : 8;
    for (const [y0, y1, r0, r1] of [[0.32, 0.55, 0.34, 0.6], [0.55, 0.95, 0.6, 0.62], [0.95, 1.12, 0.62, 0.5]] as const) b.prism(0, 0, y0, y1, r0, r1, n, M.iron, { smooth: true, cap: false });
    b.prism(0, 0, 1.12, 1.2, 0.56, 0.56, n, M.gold); b.prism(0, 0, 1.2, 1.5, 0.48, 0.16, n, M.iron, { smooth: true }); b.prism(0, 0, 1.5, 1.74, 0.09, 0.02, 8, M.gold);
    for (const x of [-1, 1]) b.bar([[x * 0.6, 0.85, 0], [x * 0.78, 0.95, 0], [x * 0.78, 1.25, 0]], 0.09, 0.09, M.gold);
    b.box(0, 0.62, 0.6, 0.24, 0.2, 0.04, M.ember);
  },
  cookingStation: (b) => { b.box(0, 0, 0, 1.6, 0.8, 0.9, M.brick); b.box(0, 0.8, 0, 1.68, 0.08, 0.98, M.block); for (const x of [-0.4, 0.4]) { b.prism(x, 0, 0.86, 1.02, 0.22, 0.31, 14, M.iron, { smooth: true }); b.box(x, 0.2, 0.455, 0.36, 0.34, 0.03, M.soot); b.box(x, 0.2, 0.46, 0.28, 0.12, 0.04, M.ember); } if (b.fine) { b.prism(0.4, 0, 1.02, 1.1, 0.3, 0.05, 14, M.board); b.bar([[-0.75, 0.88, -0.3], [-0.45, 0.88, -0.36]], 0.04, 0.03, M.raw); } },
  spiritRefinery: (b) => { b.prism(0, 0, 0, 0.3, 0.8, 0.74, 8, M.block); b.prism(0, 0, 0.3, 0.42, 0.6, 0.56, 8, M.gold); for (let i = 0; i < 4; i++) b.rotated((i / 4) * Math.PI * 2 + Math.PI / 4, () => { b.bar([[0, 0.4, 0.56], [0, 1.2, 0.68], [0, 1.75, 0.36]], 0.1, 0.1, M.lacquer); b.prism(0, 0.36, 1.8, 1.95, 0.06, 0.01, 6, M.gold); }); b.prism(0, 0, 1.0, 1.55, 0.24, 0.02, 6, M.violet); b.prism(0, 0, 0.62, 1.0, 0.02, 0.24, 6, M.violet, { cap: false }); b.prism(0, 0, 0.42, 0.45, 0.42, 0.42, 20, M.jade); },

  woodenChest: (b) => { b.box(0, 0.05, 0, 1.1, 0.46, 0.68, M.timber); for (let i = 0; i < 5; i++) { const [a, c] = [(i / 5) * Math.PI, ((i + 1) / 5) * Math.PI]; b.quad([-0.55, 0.51 + Math.sin(a) * 0.26, Math.cos(a) * 0.34], [0.55, 0.51 + Math.sin(a) * 0.26, Math.cos(a) * 0.34], [0.55, 0.51 + Math.sin(c) * 0.26, Math.cos(c) * 0.34], [-0.55, 0.51 + Math.sin(c) * 0.26, Math.cos(c) * 0.34], M.board); } for (const x of [-0.55, 0.55]) b.box(x * 0.985, 0.5, 0, 0.03, 0.2, 0.5, M.timber); for (const x of [-0.42, 0.42]) { b.box(x, 0.03, 0, 0.09, 0.5, 0.72, M.iron); } b.box(0, 0.42, 0.35, 0.16, 0.18, 0.04, M.gold); },
  storageCabinet: (b) => cabinet(b, 1.5, 0.65, 2, M.timber, M.timberDark, 3),
  wardrobe: (b) => cabinet(b, 1.3, 0.6, 2, M.lacquer, M.timberDark, 2),
  ironStorage: (b) => { b.box(0, 0.08, 0, 1.6, 1.08, 0.8, M.iron); cornerBand(b, 1.6, 0.8, 0.06, 0.1, M.silver); cornerBand(b, 1.6, 0.8, 1.06, 0.12, M.silver); legs(b, 1.6, 0.8, 0.1, 0.16, M.iron); b.box(0, 0.16, 0.41, 0.03, 0.9, 0.02, M.soot); b.prism(0.14, 0.42, 0.6, 0.72, 0.06, 0.06, 10, M.gold); if (b.fine) for (const x of [-0.7, -0.35, 0.35, 0.7]) for (const y of [0.25, 0.95]) b.box(x, y, 0.4, 0.06, 0.06, 0.04, M.silver); },
  spiritStorage: (b) => { cabinet(b, 1.4, 0.8, 1.6, M.indigo, M.gold, 2); b.prism(0, 0, 1.75, 2.05, 0.13, 0.01, 6, M.violet); b.prism(0, 0.42, 0.7, 0.98, 0.09, 0.09, 6, M.jade); },
  warehouse: (b) => { legs(b, 3, 1, 2.4, 0.12, M.raw); for (const y of [0.25, 1, 1.75, 2.36]) b.box(0, y, 0, 3, 0.07, 1, M.board, true); if (!b.fine) return; for (const [x, y, w] of [[-1, 0.32, 0.7], [0, 0.32, 0.6], [0.95, 0.32, 0.75], [-0.8, 1.07, 0.8], [0.5, 1.07, 0.55], [1.1, 1.07, 0.4], [-0.2, 1.82, 0.9]] as const) b.box(x, y, 0, w, 0.45, 0.65, x > 0.4 ? M.timber : M.log); b.prism(-1.1, 0, 1.82, 2.25, 0.2, 0.23, 10, M.block, { smooth: true }); },
  weaponRack: (b) => { for (const x of [-1, 1]) { b.box(x * 0.72, 0, 0, 0.1, 1.6, 0.12, M.lacquer); b.box(x * 0.72, 0, 0, 0.14, 0.08, 0.5, M.lacquer); } for (const y of [0.45, 1.25]) b.box(0, y, 0, 1.5, 0.08, 0.1, M.timber); b.prism(-0.72, 0, 1.6, 1.7, 0.08, 0.02, 6, M.gold); b.prism(0.72, 0, 1.6, 1.7, 0.08, 0.02, 6, M.gold); },
  armorStand: (b) => { b.prism(0, 0, 0, 0.08, 0.3, 0.26, 10, M.timberDark); b.prism(0, 0, 0.08, 1.55, 0.045, 0.045, 8, M.timber); b.box(0, 1.28, 0, 0.55, 0.08, 0.08, M.timber); b.prism(0, 0, 0.75, 1.3, 0.13, 0.19, 10, M.raw, { smooth: true }); b.prism(0, 0, 1.5, 1.75, 0.09, 0.08, 10, M.raw, { smooth: true }); },
  table: (b) => { b.box(0, 0.68, 0, 1.6, 0.07, 0.9, M.lacquer, true); legs(b, 1.5, 0.8, 0.68, 0.08, M.lacquer); b.box(0, 0.58, 0.38, 1.4, 0.09, 0.03, M.timberDark); b.box(0, 0.58, -0.38, 1.4, 0.09, 0.03, M.timberDark); if (b.fine) { b.prism(-0.2, 0.05, 0.75, 0.87, 0.07, 0.09, 12, M.jade, { smooth: true }); b.prism(-0.2, 0.05, 0.87, 0.9, 0.09, 0.02, 12, M.gold); for (const [x, z] of [[0.15, 0.2], [0.25, -0.15]] as const) b.prism(x, z, 0.75, 0.8, 0.03, 0.045, 10, M.silk); } },
  chair: (b) => { b.box(0, 0.42, 0, 0.56, 0.05, 0.52, M.lacquer, true); legs(b, 0.56, 0.52, 0.42, 0.05, M.lacquer); for (const x of [-1, 1]) b.box(x * 0.23, 0.45, -0.22, 0.05, 0.62, 0.05, M.lacquer); b.box(0, 1, -0.22, 0.66, 0.08, 0.06, M.lacquer); b.box(0, 0.47, -0.22, 0.16, 0.54, 0.025, M.timber); },
  bed: (b) => {
    b.box(0, 0.12, 0, 2.1, 0.28, 1.4, M.lacquer); b.box(0, 0.4, 0, 1.98, 0.14, 1.28, M.silk); b.box(0.25, 0.53, 0, 1.45, 0.05, 1.3, M.indigo); b.box(-0.75, 0.54, 0, 0.3, 0.12, 0.8, M.cloth);
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(x * 0.99, 0, z * 0.64, 0.09, 2.1, 0.09, M.lacquer);
    b.box(0, 2.05, 0, 2.16, 0.08, 1.46, M.timberDark, true);
    for (const z of [-0.66, 0.66]) { b.box(0, 1.9, z, 2, 0.14, 0.03, M.gold); if (b.fine) for (const x of [-0.85, 0.85]) b.box(x, 0.45, z, 0.18, 1.45, 0.05, M.cloth); }
    if (b.fine) b.box(-0.99, 0.5, 0, 0.04, 0.8, 1.2, M.timber);
  },
  bookshelf: (b) => { legs(b, 1.4, 0.45, 2.1, 0.06, M.lacquer); for (const y of [0.1, 0.62, 1.14, 1.66, 2.05]) b.box(0, y, 0, 1.36, 0.045, 0.43, M.lacquer, true); if (!b.fine) return; for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) { const h = 0.26 + ((i * 7 + r * 5) % 5) * 0.03; if ((i + r) % 7 !== 6) b.box(-0.55 + i * 0.135, 0.145 + r * 0.52, 0.02, 0.1, h, 0.28, [M.indigo, M.cloth, M.paper, M.timber][(i * 3 + r) % 4]!); } },
  standingLantern: (b) => { b.prism(0, 0, 0, 0.07, 0.2, 0.17, 8, M.timberDark); b.prism(0, 0, 0.07, 1.1, 0.028, 0.028, 6, M.lacquer); b.prism(0, 0, 1.1, 1.14, 0.17, 0.17, 6, M.timberDark); b.prism(0, 0, 1.14, 1.52, 0.13, 0.15, 6, M.lantern, { cap: false }); for (let i = 0; i < 6; i++) b.rotated((i / 6) * Math.PI * 2, () => b.box(0, 1.12, 0.15, 0.02, 0.42, 0.02, M.timberDark)); b.prism(0, 0, 1.53, 1.7, 0.21, 0.03, 6, M.timberDark); },
  cushion: (b) => { b.prism(0, 0, 0, 0.09, 0.36, 0.41, 18, M.cloth, { smooth: true }); b.prism(0, 0, 0.09, 0.17, 0.41, 0.33, 18, M.cloth, { smooth: true }); b.prism(0, 0, 0.17, 0.185, 0.12, 0.1, 12, M.gold); },
  screen: (b) => { for (let i = 0; i < 4; i++) b.moved(-0.75 + i * 0.5, 0, 0, () => b.rotated(i % 2 ? 0.42 : -0.42, () => { b.box(0, 0.08, 0, 0.52, 1.7, 0.035, M.lacquer); b.box(0, 0.42, 0, 0.42, 1.24, 0.045, M.paper); if (b.fine) { b.box(0, 0.14, 0, 0.42, 0.2, 0.05, M.timberDark); b.bar([[-0.12, 0.5, 0.025], [0.02, 0.85, 0.025], [0.12, 1.3, 0.025]], 0.012, 0.02, M.timberDark); for (const [x, y] of [[0.05, 1], [-0.06, 0.8], [0.12, 1.25]] as const) b.box(x, y, 0.026, 0.06, 0.05, 0.01, M.cloth); } })); },
  altar: (b) => { b.prism(0, 0, -0.3, 0.2, 1.1, 1.08, 8, M.block); b.prism(0, 0, 0.2, 0.36, 0.82, 0.8, 8, M.paving); b.prism(0, 0, 0.36, 0.38, 0.6, 0.6, 24, M.jade); b.prism(0, 0, 0.38, 0.7, 0.2, 0.26, 8, M.carved); b.prism(0, 0, 0.7, 1.35, 0.16, 0.01, 6, M.violet); for (let i = 0; i < 4; i++) b.rotated((i / 4) * Math.PI * 2, () => { b.box(0, 0.2, 0.92, 0.16, 0.75, 0.16, M.carved); b.lantern(0, 1.12, 0.92, 0.75); }); },
};

function cabinet(b: Builder, w: number, d: number, h: number, body: Surface, frame: Surface, rows: number): void {
  b.box(0, 0.14, 0, w, h - 0.22, d, body);
  legs(b, w, d, 0.16, 0.09, frame);
  b.box(0, h - 0.09, 0, w + 0.16, 0.09, d + 0.12, frame, true);
  if (!b.fine) return;
  const z = d / 2;
  for (const x of [-w / 2 + 0.03, 0, w / 2 - 0.03]) b.box(x, 0.14, z, 0.07, h - 0.24, 0.05, frame);
  for (let i = 0; i <= rows; i++) b.box(0, 0.14 + (i / rows) * (h - 0.3), z, w, 0.06, 0.05, frame);
  for (const x of [-1, 1]) { lattice(b, x * w * 0.25 - w * 0.16, x * w * 0.25 + w * 0.16, h * 0.62, h * 0.86, z + 0.005, 3, frame); b.prism(x * 0.09, z + 0.03, h * 0.46, h * 0.46 + 0.09, 0.03, 0.03, 8, M.gold); }
}

/** Four sloping sides of thatch. */
function roofShell(b: Builder, r: number, y: number, height: number, m: Surface): void {
  for (let k = 0; k < 4; k++) b.rotated((k * Math.PI) / 2, () => {
    b.quad([-r, y, r], [r, y, r], [0.2, y + height, 0.2], [-0.2, y + height, 0.2], m, 8, 3);
    b.quad([r, y - 0.09, r], [-r, y - 0.09, r], [-r, y, r], [r, y, r], m, 8, 0.4);
    b.quad([r, y - 0.09, r], [r, y, r], [-r, y, r], [-r, y - 0.09, r], m, 8, 0.4);
    b.quad([r, y - 0.09, r], [-r, y - 0.09, r], [0, y + height - 0.25, 0], [0, y + height - 0.25, 0], M.raw, 4, 3, 0.7);
  });
}

export interface PieceModel { geometry: BufferGeometry; flames: readonly Vector3[] }
const cache = new Map<string, PieceModel>();

export function pieceModel(kind: string, grade: number, open: boolean, fine: boolean): PieceModel {
  const key = `${kind}${grade}${open}${fine}`;
  let model = cache.get(key);
  if (!model) {
    pieceOf(kind);
    const b = new Builder(fine);
    BUILD[kind]!(b, grade, open);
    cache.set(key, (model = { geometry: b.build(), flames: b.flames }));
  }
  return model;
}
export const drawn = (kind: string): boolean => kind in BUILD;
/** Where fire burns on a station, and how large. */
export const FIRE_AT: Record<string, readonly [x: number, y: number, z: number, size: number]> = {
  campfire: [0, 0.12, 0, 1], furnace: [0, 0.34, 0.86, 0.42], forge: [-0.45, 0.95, 0, 0.6], alchemyFurnace: [0, 0.1, 0, 0.7], cookingStation: [0, 0.3, 0.48, 0.35],
};
/** Smoke leaves here. */
export const FLUE_AT: Record<string, readonly [x: number, y: number, z: number]> = { campfire: [0, 0.8, 0], furnace: [0, 2.3, 0], forge: [-0.45, 1.9, -0.42], alchemyFurnace: [0, 1.75, 0], cookingStation: [0, 1.1, 0] };
