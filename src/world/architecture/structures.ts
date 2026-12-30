import { Vector3 } from 'three';
import { BRIDGE_SEGMENTS, HALL_BASE, PAGODA_BASE, PAVILION_BASE, bridgeDeck, columnOffsets, type PlacedStructure } from '../../shared/collision';
import type { StructureKind } from '../../shared/layout';
import { fbm, lerp } from '../../shared/math';
import { MAT, type Builder } from './Builder';
import { finial, hipRoof, polygon, railing, roof, steps } from './parts';

type Recipe = (b: Builder, s: PlacedStructure) => void;

function pavilion(b: Builder, s: PlacedStructure): void {
  const R = s.w / 2;
  const n = s.n;
  const phase = Math.PI / n;
  const col = polygon(n, R * 0.82);
  const top = PAVILION_BASE + 2.85;
  b.prism(0, 0, -1.2, PAVILION_BASE - 0.12, R * 0.97, R * 0.97, n, MAT.stone, { phase, cap: false });
  b.prism(0, 0, PAVILION_BASE - 0.12, PAVILION_BASE, R, R, n, MAT.paving, { phase });
  if (s.y > 1 && s.y < 1.6) for (const [x, z] of polygon(n, R * 0.8)) b.prism(x, z, -7, -0.6, 0.24, 0.24, 6, MAT.timberDark, { cap: false });
  steps(b, R * Math.cos(phase) - 0.05, PAVILION_BASE, 2.2, 1.3);

  col.forEach(([x, z], k) => {
    b.prism(x, z, PAVILION_BASE, top + 0.2, 0.15, 0.14, b.fine ? 8 : 4, MAT.lacquer, { smooth: true, cap: false });
    if (b.fine) b.prism(x, z, PAVILION_BASE, PAVILION_BASE + 0.16, 0.24, 0.2, 8, MAT.carved);
    const next = col[(k + 1) % n]!;
    b.bar([[x, top - 0.12, z], [next[0], top - 0.12, next[1]]], 0.18, 0.3, MAT.timber);
    if (b.fine) {
      b.bar([[x, top - 0.52, z], [next[0], top - 0.52, next[1]]], 0.06, 0.08, MAT.timber);
      for (let i = 1; i < 6; i++) b.box(lerp(x, next[0], i / 6), top - 0.46, lerp(z, next[1], i / 6), 0.05, 0.36, 0.05, MAT.timber);
      if (k !== n - 1) railing(b, [x, z], next, PAVILION_BASE);
    }
    const l = Math.hypot(x, z);
    b.lantern(x + (x / l) * 0.72, top - 0.42, z + (z / l) * 0.72, 1.15);
  });
  const eave = R * 1.22;
  if (n >= 6) {
    roof(b, { corners: polygon(n, eave), tops: polygon(n, R * 0.46), y: top, height: 1.05, curl: 0.75 });
    b.prism(0, 0, top + 0.9, top + 1.5, R * 0.42, R * 0.42, n, MAT.timber, { phase, cap: false });
    roof(b, { corners: polygon(n, R * 0.7), tops: polygon(n, 0.12), y: top + 1.4, height: 1.7, curl: 0.55 });
    finial(b, top + 3.05, 1);
  } else {
    roof(b, { corners: polygon(n, eave), tops: polygon(n, 0.14), y: top, height: 2.5, curl: 0.85 });
    finial(b, top + 2.45, 1.1);
  }
}

function hall(b: Builder, s: PlacedStructure): void {
  const [w, d] = [s.w, s.d];
  b.box(0, -1.2, 0, w, HALL_BASE + 1.08, d, MAT.stone);
  b.box(0, HALL_BASE - 0.12, 0, w + 0.24, 0.12, d + 0.24, MAT.paving);
  steps(b, d / 2 - 0.05, HALL_BASE, 4.8, 2);

  const wall = { w: w - 3.2, d: d - 4.6, z: -0.7 };
  const storey = 3.7;
  const shell = (y: number, h: number, ww: number, dd: number, z: number): void => {
    const [x0, x1, z0, z1] = [-ww / 2, ww / 2, z - dd / 2, z + dd / 2];
    const bays = Math.max(2, Math.round(ww / 2.1));
    const sideBays = Math.max(1, Math.round(dd / 2.3));
    b.quad([x0, y, z1], [x1, y, z1], [x1, y + h, z1], [x0, y + h, z1], MAT.window, bays, 1);
    b.quad([x1, y, z0], [x0, y, z0], [x0, y + h, z0], [x1, y + h, z0], MAT.plaster);
    b.quad([x1, y, z1], [x1, y, z0], [x1, y + h, z0], [x1, y + h, z1], MAT.window, sideBays, 1);
    b.quad([x0, y, z0], [x0, y, z1], [x0, y + h, z1], [x0, y + h, z0], MAT.window, sideBays, 1);
    if (b.fine) for (let i = 0; i <= bays; i++) b.box(lerp(x0, x1, i / bays), y, z1 + 0.02, 0.2, h, 0.2, MAT.lacquer);
  };
  shell(HALL_BASE, storey, wall.w, wall.d, wall.z);

  const columns = columnOffsets(w);
  const front = d / 2 - 0.9;
  for (const x of columns) {
    b.prism(x, front, HALL_BASE, HALL_BASE + storey, 0.21, 0.19, b.fine ? 10 : 4, MAT.lacquer, { smooth: true, cap: false });
    if (b.fine) {
      b.prism(x, front, HALL_BASE, HALL_BASE + 0.2, 0.33, 0.27, 8, MAT.carved);
      b.box(x, HALL_BASE + storey - 0.1, front, 0.7, 0.18, 0.5, MAT.timber);
    }
  }
  const beam = HALL_BASE + storey;
  b.box(0, beam - 0.42, front, w - 1.6, 0.34, 0.24, MAT.timber, true);
  if (b.fine) b.box(0, beam - 0.62, front, w - 1.9, 0.1, 0.16, MAT.gold, true);
  for (let i = 0; i < columns.length - 1; i++) b.lantern((columns[i]! + columns[i + 1]!) / 2, beam - 0.95, front, 1.35);

  let y = beam;
  let [hw, hd] = [w / 2 + 1.5, d / 2 + 1.3];
  if (s.n === 1) hipRoof(b, hw, hd, y, d * 0.33, 0.8);
  for (let tier = 1; tier < s.n; tier++) {
    const [uw, ud] = [w * 0.6, d * 0.5];
    roof(b, {
      corners: [[-hw, hd], [hw, hd], [hw, -hd], [-hw, -hd]],
      tops: [[-uw / 2, ud / 2], [uw / 2, ud / 2], [uw / 2, -ud / 2], [-uw / 2, -ud / 2]],
      y, height: 1.7, curl: 0.9,
    });
    y += 1.6;
    shell(y, 2.5, uw - 0.6, ud - 0.6, 0);
    if (b.fine) {
      const [rx, rz] = [uw / 2 - 0.02, ud / 2 - 0.02];
      const ring = [[-rx, rz], [rx, rz], [rx, -rz], [-rx, -rz]] as const;
      ring.forEach((p, i) => railing(b, p, ring[(i + 1) % 4]!, y + 0.12, 0.75));
      b.box(0, y + 1.5, ud / 2 + 0.1, 2.6, 0.85, 0.12, MAT.timberDark, true);
      b.box(0, y + 1.62, ud / 2 + 0.17, 2.2, 0.6, 0.04, MAT.gold);
    }
    y += 2.4;
    [hw, hd] = [uw / 2 + 1.7, ud / 2 + 1.5];
    hipRoof(b, hw, hd, y, 2.9, 0.95);
  }
}

function pagoda(b: Builder, s: PlacedStructure): void {
  const N = 8;
  const phase = Math.PI / N;
  const R = s.w / 2;
  b.prism(0, 0, -2, PAGODA_BASE - 0.15, R * 0.98, R * 0.96, N, MAT.stone, { phase, cap: false });
  b.prism(0, 0, PAGODA_BASE - 0.15, PAGODA_BASE, R, R, N, MAT.paving, { phase });
  steps(b, R * Math.cos(phase) - 0.1, PAGODA_BASE, 3.6, 2.4);
  if (b.fine) polygon(N, R * 0.95).forEach((p, k, all) => { if (k !== N - 1) railing(b, p, all[(k + 1) % N]!, PAGODA_BASE, 0.95); });

  let y = PAGODA_BASE;
  for (let t = 0; t < s.n; t++) {
    const k = t / (s.n - 1);
    const r = lerp(s.w * 0.36, s.w * 0.19, k);
    const next = lerp(s.w * 0.36, s.w * 0.19, Math.min(1, (t + 1) / (s.n - 1)));
    const h = lerp(3.9, 2.7, k);
    b.prism(0, 0, y, y + h, r, r, N, MAT.window, { phase, cap: false, bays: 1 });
    const corners = polygon(N, r + 0.05);
    for (const [x, z] of corners) b.prism(x, z, y, y + h, 0.17, 0.15, b.fine ? 6 : 3, MAT.lacquer, { smooth: true, cap: false });
    if (b.fine) {
      corners.forEach((p, i) => {
        const q = corners[(i + 1) % N]!;
        b.bar([[p[0], y + h - 0.36, p[1]], [q[0], y + h - 0.36, q[1]]], 0.24, 0.32, MAT.timber);
      });
      if (t > 0) polygon(N, r + 0.75).forEach((p, i, all) => railing(b, p, all[(i + 1) % N]!, y + 0.05, 0.7));
    }
    const eave = r + lerp(2.7, 1.7, k);
    const last = t === s.n - 1;
    roof(b, { corners: polygon(N, eave), tops: polygon(N, last ? 0.2 : next + 0.35), y: y + h - 0.05, height: last ? 3 : 1.25, curl: lerp(0.85, 0.6, k) });
    if (t % 2 === 0) polygon(N, eave * 0.98).forEach(([x, z], i) => { if (i % 2 === 0) b.lantern(x, y + h + 0.05, z, 1.3); });
    if (!last && b.fine) b.prism(0, 0, y + h + 1, y + h + 1.24, next + 0.85, next + 0.85, N, MAT.timber, { phase });
    y += h + (last ? 2.9 : 1.2);
  }
  finial(b, y, 1.6);
  b.prism(0, 0, y + 1.2, y + 4.6, 0.09, 0.02, 6, MAT.gold, { smooth: true, cap: false });
  if (b.fine) for (let i = 0; i < 5; i++) b.prism(0, 0, y + 1.5 + i * 0.46, y + 1.62 + i * 0.46, 0.4 - i * 0.055, 0.4 - i * 0.055, 8, MAT.gold);
}

function gate(b: Builder): void {
  const posts = [[-4.4, 4.7], [-1.9, 6.2], [1.9, 6.2], [4.4, 4.7]] as const;
  for (const [x, h] of posts) {
    b.box(x, -0.8, 0, 0.95, 1.5, 1.3, MAT.stone);
    b.prism(x, 0, 0.6, h, 0.27, 0.24, b.fine ? 10 : 5, MAT.lacquer, { smooth: true, cap: false });
    if (b.fine) for (const z of [-1, 1]) b.bar([[x, 0.6, z * 0.95], [x, 2.6, z * 0.2]], 0.14, 0.16, MAT.timber);
  }
  b.box(0, 4.25, 0, 4.4, 0.42, 0.34, MAT.timber, true);
  b.box(0, 5.35, 0, 4.8, 0.4, 0.36, MAT.timber, true);
  b.box(0, 4.67, 0.02, 2.5, 0.68, 0.2, MAT.timberDark);
  b.box(0, 4.76, 0.13, 2.15, 0.5, 0.05, MAT.gold);
  for (const s of [-1, 1]) {
    b.box(s * 3.15, 3.35, 0, 2.9, 0.34, 0.3, MAT.timber, true);
    b.box(s * 3.15, 4.15, 0, 3.1, 0.34, 0.32, MAT.timber, true);
    b.moved(s * 3.5, 0, 0, () => hipRoof(b, 1.95, 1.25, 4.55, 0.95, 0.5));
    b.lantern(s * 1.35, 3.75, 0, 1.6);
  }
  hipRoof(b, 3.3, 1.55, 5.85, 1.35, 0.7);
}

function bridge(b: Builder, s: PlacedStructure): void {
  const n = b.fine ? 24 : BRIDGE_SEGMENTS;
  const [hw, hd] = [s.w / 2, s.d / 2];
  const span = s.w * 0.33;
  const crown = s.n - 0.75;
  const spring = -3.9;
  const under = (x: number): number => (Math.abs(x) >= span ? -5.5 : spring + Math.sqrt(1 - (x / span) ** 2) * (crown - spring));
  for (let i = 0; i < n; i++) {
    const [x0, x1] = [-hw + (i * s.w) / n, -hw + ((i + 1) * s.w) / n];
    const [t0, t1, u0, u1] = [bridgeDeck(s, x0), bridgeDeck(s, x1), under(x0), under(x1)];
    b.quad([x0, t0, hd], [x1, t1, hd], [x1, t1, -hd], [x0, t0, -hd], MAT.paving);
    for (const z of [hd, -hd]) {
      const [a, c] = z > 0 ? [[x0, u0, t0], [x1, u1, t1]] as const : [[x1, u1, t1], [x0, u0, t0]] as const;
      b.quad([a[0], a[1], z], [c[0], c[1], z], [c[0], c[2], z], [a[0], a[2], z], MAT.stone, Math.abs(x1 - x0) / 2.4, (t0 - u0) / 2.4);
    }
    if (Math.abs(x0 + x1) / 2 < span) b.quad([x0, u0, -hd], [x1, u1, -hd], [x1, u1, hd], [x0, u0, hd], MAT.stone, undefined, undefined, 0.55);
  }
  const rail = Array.from({ length: BRIDGE_SEGMENTS + 1 }, (_, i) => -hw + (i * s.w) / BRIDGE_SEGMENTS);
  for (const z of [hd - 0.14, -hd + 0.14]) {
    b.bar(rail.map((x) => [x, bridgeDeck(s, x) + 0.72, z] as const), 0.2, 0.14, MAT.carved);
    if (b.fine) b.bar(rail.map((x) => [x, bridgeDeck(s, x) + 0.1, z] as const), 0.12, 0.42, MAT.carved);
    rail.forEach((x, i) => {
      if (!b.fine && i % 3) return;
      const y = bridgeDeck(s, x);
      b.box(x, y - 0.1, z, 0.26, 1.12, 0.26, MAT.carved);
      if (b.fine) b.prism(x, z, y + 1.02, y + 1.24, 0.1, 0.15, 6, MAT.carved);
    });
  }
}

function dock(b: Builder, s: PlacedStructure): void {
  const [hw, hd] = [s.w / 2, s.d / 2];
  b.box(0, -0.16, 0, s.w, 0.16, s.d, MAT.deck, true);
  for (const x of [-hw + 0.2, hw - 0.2]) b.box(x, -0.42, 0, 0.22, 0.28, s.d - 0.2, MAT.timberDark);
  const bays = Math.round(s.d / 4);
  for (let i = 0; i <= bays; i++) {
    const z = -hd + 0.15 + (i * (s.d - 0.3)) / bays;
    for (const x of [-hw + 0.1, hw - 0.1]) {
      const tall = x < 0 || i === 0 || i === bays;
      b.prism(x, z, -7, tall ? 1.08 : 0.12, 0.15, 0.13, b.fine ? 7 : 4, MAT.timberDark, { smooth: true });
    }
    if (b.fine && i < bays) railing(b, [-hw + 0.1, z], [-hw + 0.1, z + (s.d - 0.3) / bays], 0, 0.95);
  }
  for (const x of [-hw + 0.1, hw - 0.1]) b.lantern(x, 1.32, -hd + 0.15, 1.2);
}

function boat(b: Builder, s: PlacedStructure): void {
  const [hw, hd] = [s.w / 2, s.d / 2];
  const beam = (t: number): number => hw * Math.max(0.06, 1 - Math.abs(t) ** 2.6);
  const sheer = (t: number): number => 0.42 + 0.62 * Math.abs(t) ** 2.5;
  const hull = (u: number, v: number): [number, number, number] => {
    const t = u * 2 - 1;
    const a = (v * 2 - 1) * Math.PI * 0.5;
    const depth = 0.42 * (1 - 0.7 * Math.abs(t) ** 3);
    return [Math.sin(a) * beam(t), sheer(t) - (sheer(t) + depth) * Math.cos(a) ** 0.7, t * hd];
  };
  b.patch(12, 8, hull, (u, v) => [v * 2, u * 4], MAT.timberDark, false);
  b.patch(12, 8, (u, v) => { const p = hull(u, v); return [p[0] * 0.93, p[1] + 0.05, p[2] * 0.985]; }, (u, v) => [v * 2, u * 4], MAT.timber, true);
  b.box(0, 0.16, 0, s.w * 0.8, 0.08, s.d * 0.62, MAT.deck);
  b.patch(4, 10, (u, v) => { const a = (v - 0.5) * Math.PI; return [-Math.sin(a) * hw * 0.86, 0.45 + Math.cos(a) * 1.05, (u - 0.5) * 2.7]; }, (u, v) => [u * 3, v * 2], MAT.eave, false);
  b.patch(4, 10, (u, v) => { const a = (v - 0.5) * Math.PI; return [-Math.sin(a) * hw * 0.82, 0.43 + Math.cos(a) * 1.0, (u - 0.5) * 2.7]; }, (u, v) => [u * 3, v * 2], MAT.timberDark, true);
  b.lantern(0, 1.12, 1.5, 0.9);
}

const plaza = (b: Builder, s: PlacedStructure): void => {
  b.box(0, -0.9, 0, s.w, 1.02, s.d, MAT.stone);
  b.box(0, 0.12, 0, s.w - 0.5, 0.08, s.d - 0.5, MAT.paving);
};

function stoneLantern(b: Builder): void {
  b.prism(0, 0, -0.4, 0.2, 0.44, 0.38, 6, MAT.carved);
  b.prism(0, 0, 0.2, 1.05, 0.15, 0.13, 6, MAT.carved, { cap: false });
  b.prism(0, 0, 1.0, 1.15, 0.2, 0.34, 6, MAT.carved);
  b.prism(0, 0, 1.15, 1.5, 0.21, 0.21, 6, MAT.lantern, { cap: false });
  roof(b, { corners: polygon(6, 0.52), tops: polygon(6, 0.06), y: 1.48, height: 0.36, curl: 0.12 });
  b.prism(0, 0, 1.8, 2.02, 0.09, 0.02, 6, MAT.carved);
  b.flames.push(new Vector3(0, 1.32, 0).applyMatrix4(b.matrix));
}

/** Floating immortal isle: a walkable meadow over a tapering, spiked root of rock. */
function isle(b: Builder, s: PlacedStructure): void {
  const r = s.w / 2;
  const rim = (a: number): number => r * (1.04 + 0.1 * fbm(Math.cos(a) * 1.6 + s.n * 7, Math.sin(a) * 1.6, 3, 9));
  const rock = (u: number, v: number): [number, number, number] => {
    const a = -u * Math.PI * 2;
    const [cx, cz] = [Math.cos(a), Math.sin(a)];
    const q = rim(a) * ((1 - v) ** 0.72 * (0.86 + 0.42 * fbm(cx * 3 + v * 5, cz * 3 + s.n, 3, 13)) + 0.14 * (1 - v)) + 0.02;
    return [cx * q, -0.25 - v * r * (1.3 + 0.7 * fbm(cx * 2.6 + s.n, cz * 2.6, 2, 17)), cz * q];
  };
  const [nu, nv] = b.fine ? [40, 14] : [18, 6];
  b.patch(nu, nv, rock, (u, v) => [u * r * 0.7, v * r * 0.24], MAT.cliff, false, (u, v) => 0.7 + 0.55 * fbm(u * 26, v * 9, 2, s.n) - v * 0.25);
  b.patch(nu, b.fine ? 5 : 2, (u, v) => {
    const a = -u * Math.PI * 2;
    const q = rim(a) * (1 - v);
    return [Math.cos(a) * q, Math.min(0.02, v * 1.2 - 0.25), Math.sin(a) * q];
  }, (u, v) => [Math.cos(u * 6.283) * (1 - v) * r * 0.3, Math.sin(u * 6.283) * (1 - v) * r * 0.3], MAT.moss, false, (u, v) => 0.85 + 0.5 * fbm(Math.cos(u * 6.283) * (1 - v) * 4, Math.sin(u * 6.283) * (1 - v) * 4, 2, s.n));
  b.prism(0, 0, -0.2, 0.3, 3.2, 3.2, 6, MAT.paving);
  b.prism(0, 0, 0.3, 3.3, 2.5, 2.5, 4, MAT.window, { phase: Math.PI / 4, cap: false, bays: 2 });
  hipRoof(b, 3.6, 3.2, 3.3, 2.4, 0.9);
}

export const RECIPES: Partial<Record<StructureKind, Recipe>> = { pavilion, hall, pagoda, gate, bridge, dock, boat, plaza, stoneLantern, isle };
