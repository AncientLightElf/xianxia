import { lerp } from '../../shared/math';
import { MAT, type Builder } from './Builder';

type P2 = readonly [x: number, z: number];

export const polygon = (n: number, r: number): P2[] =>
  Array.from({ length: n }, (_, k) => {
    const a = ((k + 0.5) * 2 * Math.PI) / n;
    return [Math.sin(a) * r, Math.cos(a) * r] as const;
  });

export interface RoofSpec {
  /** Eave corners, counter-clockwise seen from above when starting right of +Z. */
  corners: readonly P2[];
  /** Matching upper corners; repeat a point to form a hip. */
  tops: readonly P2[];
  y: number;
  height: number;
  curl: number;
}

/** Sweeping tiled roof: concave pitch, corners that flare outward and upward, hip ridges and lit soffit. */
export function roof(b: Builder, r: RoofSpec): void {
  const n = r.corners.length;
  const nu = b.fine ? 8 : 4;
  const nv = b.fine ? 5 : 2;
  const pitch = (v: number): number => r.height * (0.42 * v + 0.58 * v * v);

  const point = (k: number, u: number, v: number, drop = 0): [number, number, number] => {
    const [a, c] = [r.corners[k]!, r.corners[(k + 1) % n]!];
    const [ta, tc] = [r.tops[k]!, r.tops[(k + 1) % n]!];
    const edge = Math.abs(2 * u - 1) ** 3;
    const flare = edge * (1 - v) ** 2;
    const corner = u < 0.5 ? a : c;
    const l = Math.hypot(corner[0], corner[1]) || 1;
    const ex = lerp(a[0], c[0], u) + (corner[0] / l) * r.curl * 0.55 * flare;
    const ez = lerp(a[1], c[1], u) + (corner[1] / l) * r.curl * 0.55 * flare;
    return [lerp(ex, lerp(ta[0], tc[0], u), v), r.y + pitch(v) + r.curl * flare - drop, lerp(ez, lerp(ta[1], tc[1], u), v)];
  };

  for (let k = 0; k < n; k++) {
    const [a, c] = [r.corners[k]!, r.corners[(k + 1) % n]!];
    const [ta, tc] = [r.tops[k]!, r.tops[(k + 1) % n]!];
    const eave = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const top = Math.hypot(tc[0] - ta[0], tc[1] - ta[1]);
    const run = Math.hypot((a[0] + c[0] - ta[0] - tc[0]) / 2, (a[1] + c[1] - ta[1] - tc[1]) / 2);
    const slope = Math.hypot(run, r.height);
    const t = MAT.roof.tile;
    b.patch(nu, nv, (u, v) => point(k, u, v), (u, v) => [((u - 0.5) * lerp(eave, top, v)) / t, (v * slope) / t], MAT.roof);
    b.patch(b.fine ? nu : 2, 1, (u, v) => point(k, u, v * 0.62, 0.14), (u, v) => [(u * eave) / 1.4, v * 2], MAT.timberDark, true, (_, v) => 1.1 - v * 0.6);
    if (!b.fine) continue;
    b.patch(nu, 1, (u, v) => point(k, u, 0, 0.14 * (1 - v)), (u, v) => [u * eave, v * 0.2], MAT.eave);
    const ridge = Array.from({ length: 6 }, (_, i) => {
      const p = point(k, 0, 1 - i / 5);
      return [p[0], p[1] - 0.02, p[2]] as const;
    });
    const tip = ridge[5]!;
    const prev = ridge[4]!;
    ridge.push([tip[0] + (tip[0] - prev[0]) * 0.16, tip[1] + 0.2 * r.curl + 0.05, tip[2] + (tip[2] - prev[2]) * 0.16]);
    b.bar(ridge, 0.17, 0.2, MAT.ridge);
  }
}

/** Hip roof over a rectangle with an ornamented main ridge. */
export function hipRoof(b: Builder, halfW: number, halfD: number, y: number, height: number, curl: number): void {
  const ridge = Math.max(0.3, halfW - halfD * 0.72);
  roof(b, {
    corners: [[-halfW, halfD], [halfW, halfD], [halfW, -halfD], [-halfW, -halfD]],
    tops: [[-ridge, 0], [ridge, 0], [ridge, 0], [-ridge, 0]],
    y, height, curl,
  });
  const top = y + height - 0.06;
  b.box(0, top, 0, ridge * 2 + 0.3, 0.34, 0.26, MAT.ridge);
  if (!b.fine) return;
  for (const s of [-1, 1]) {
    b.bar([[s * (ridge + 0.05), top + 0.2, 0], [s * (ridge + 0.35), top + 0.55, 0], [s * (ridge + 0.2), top + 0.95, 0]], 0.2, 0.2, MAT.ridge);
  }
}

/** Closes a roof's upper opening with a finial. */
export function finial(b: Builder, y: number, s: number): void {
  b.prism(0, 0, y - 0.1, y + 0.25 * s, 0.34 * s, 0.24 * s, 8, MAT.ridge);
  b.prism(0, 0, y + 0.25 * s, y + 0.5 * s, 0.16 * s, 0.26 * s, 8, MAT.gold, { smooth: true, cap: false });
  b.prism(0, 0, y + 0.5 * s, y + 0.95 * s, 0.26 * s, 0.02, 8, MAT.gold, { smooth: true, cap: false });
}

export function railing(b: Builder, a: P2, c: P2, y: number, height = 0.9): void {
  const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const bars = Math.max(2, Math.round(l / 0.55));
  const line = (h: number, w: number, t: number): void => b.bar([[a[0], y + h, a[1]], [c[0], y + h, c[1]]], w, t, MAT.timber);
  line(height - 0.09, 0.12, 0.09);
  line(height * 0.62, 0.07, 0.06);
  line(0.1, 0.08, 0.07);
  for (let i = 1; i < bars; i++) {
    const t = i / bars;
    b.box(lerp(a[0], c[0], t), y + 0.12, lerp(a[1], c[1], t), 0.055, height - 0.2, 0.055, MAT.timber);
  }
}

export function steps(b: Builder, edge: number, height: number, width: number, run: number): void {
  const count = b.fine ? Math.max(3, Math.round(height / 0.2)) : 2;
  for (let i = 0; i < count; i++) {
    const h = height * (1 - i / count);
    b.box(0, -0.6, edge + (i + 0.5) * (run / count), width, h + 0.6, run / count + 0.01, MAT.stone);
  }
  if (b.fine) for (const s of [-1, 1]) b.bar([[s * (width / 2 + 0.12), height - 0.05, edge - 0.05], [s * (width / 2 + 0.12), -0.05, edge + run]], 0.24, 0.16, MAT.carved);
}
