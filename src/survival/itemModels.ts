import { Color, type BufferGeometry } from 'three';
import { FISH, itemOf, type Item } from '../shared/survival/items';
import { Sculptor, tone, TONE, type Tone, type V3 } from './Sculptor';

/** Metal, grip and trim of each tier, stone first. */
export const TIER_LOOK: readonly { metal: Tone; grip: Tone; trim: Tone; cloth: string }[] = [
  { metal: tone('#7d7870', 0, 0.9, 0.4), grip: TONE.wood, trim: TONE.cord, cloth: '#6b5a40' },
  { metal: tone('#6d737a', 0.88, 0.42, 0.18), grip: tone('#4b2f1d', 0, 0.75, 0.3), trim: tone('#3a3d42', 0.8, 0.5, 0.2), cloth: '#5b3a22' },
  { metal: tone('#cfd6dc', 0.95, 0.26, 0.08), grip: tone('#262a4f', 0, 0.7, 0.25), trim: tone('#8f98a6', 0.9, 0.35, 0.1), cloth: '#2a2f5e' },
  { metal: tone('#d3a03c', 0.96, 0.28, 0.12), grip: tone('#7a1f22', 0, 0.65, 0.25), trim: tone('#8c5a1e', 0.9, 0.4, 0.15), cloth: '#8f2427' },
  { metal: tone('#9fc0da', 0.95, 0.2, 0.06, 0.03), grip: tone('#2b3a4a', 0, 0.6, 0.2), trim: tone('#58c6cf', 0.6, 0.3, 0.1, 0.35), cloth: '#34495e' },
  { metal: tone('#b4532e', 0.95, 0.28, 0.14), grip: tone('#3a1a16', 0, 0.65, 0.25), trim: tone('#e0b04a', 0.95, 0.25, 0.08), cloth: '#5e1f1a' },
  { metal: tone('#ddd0ae', 0.05, 0.45, 0.22), grip: tone('#2a211c', 0, 0.8, 0.3), trim: tone('#8f7a55', 0.2, 0.5, 0.2), cloth: '#2f2722' },
  { metal: tone('#2b2733', 0.92, 0.22, 0.1), grip: tone('#1b1722', 0, 0.55, 0.2), trim: tone('#8a5be0', 0.5, 0.25, 0.1, 0.7), cloth: '#2a1f45' },
];
export const WOODEN_LOOK = { metal: TONE.pale, grip: TONE.wood, trim: TONE.cord, cloth: '#7a6240' };

type Draw = (s: Sculptor, item: Item) => void;
/** Along +Z with the grip at the origin, the way a hand holds it. */
const Z: V3 = [Math.PI / 2, 0, 0];
const shaft = (s: Sculptor, from: number, to: number, r: number, t: Tone): Sculptor => s.rod(r * 1.08, r * 0.92, to - from, t, { at: [0, 0, (from + to) / 2], turn: Z });
const wrap = (s: Sculptor, at: number, r: number, t: Tone, n = 4, gap = 0.016): Sculptor => s.repeat(n, (i) => s.ring(r, 0.008, t, { at: [0, 0, at + i * gap] }));
const blade = (s: Sculptor, from: number, to: number, w: number, d: number, t: Tone): Sculptor =>
  s.plate([[-w, from], [-w * 1.05, from + (to - from) * 0.3], [-w * 0.8, to - (to - from) * 0.16], [0, to], [w * 0.8, to - (to - from) * 0.16], [w * 1.05, from + (to - from) * 0.3], [w, from]], d, t, { turn: [Math.PI / 2, 0, 0] }, d * 0.49);

const GEAR: Record<string, (s: Sculptor, i: number) => void> = {
  pickaxe: (s, i) => {
    const { metal, grip, trim } = TIER_LOOK[i]!;
    shaft(s, -0.22, 0.72, 0.019, i > 4 ? grip : TONE.wood);
    wrap(s, -0.1, 0.021, grip, 6);
    if (i === 0) s.lump(0.1, metal, { at: [0.02, 0, 0.66], scale: [2.3, 0.5, 0.55] }, 0.3), wrap(s, 0.62, 0.03, TONE.cord, 5);
    else s.plate([[-0.3, -0.05], [-0.18, 0.045], [0, 0.07], [0.18, 0.045], [0.3, -0.05], [0.16, 0], [0, 0.015], [-0.16, 0]], 0.045, metal, { at: [0, 0, 0.64], turn: Z }).box(0.07, 0.06, 0.09, trim, { at: [0, 0, 0.68] });
  },
  axe: (s, i) => {
    const { metal, grip, trim } = TIER_LOOK[i]!;
    shaft(s, -0.22, 0.7, 0.019, i > 4 ? grip : TONE.wood);
    wrap(s, -0.1, 0.021, grip, 6);
    if (i === 0) s.plate([[-0.03, -0.05], [0.13, -0.09], [0.19, 0], [0.13, 0.1], [-0.05, 0.05]], 0.05, metal, { at: [0, 0, 0.6], turn: Z }, 0.022), wrap(s, 0.57, 0.03, TONE.cord, 5);
    else s.plate([[-0.06, -0.035], [0.05, -0.04], [0.15, -0.13], [0.21, -0.05], [0.22, 0.05], [0.16, 0.12], [0.05, 0.045], [-0.06, 0.035]], 0.032, metal, { at: [0, 0, 0.6], turn: Z }).box(0.06, 0.05, 0.1, trim, { at: [0, 0, 0.6] });
  },
  shovel: (s, i) => {
    const { metal, grip } = TIER_LOOK[i]!;
    shaft(s, -0.35, 0.62, 0.018, TONE.wood);
    s.box(0.13, 0.024, 0.03, grip, { at: [0, 0, -0.35] }).plate([[-0.09, 0], [-0.1, 0.16], [0, 0.27], [0.1, 0.16], [0.09, 0], [0.03, -0.05], [-0.03, -0.05]], 0.02, metal, { at: [0, 0, 0.62], turn: Z });
  },
  sword: (s, i) => {
    const { metal, grip, trim } = TIER_LOOK[i]!;
    blade(s, 0.13, 1.02 + i * 0.012, i === 0 ? 0.034 : 0.024 + i * 0.0012, i === 0 ? 0.026 : 0.014, metal);
    s.plate([[-0.085, -0.02], [-0.05, 0.028], [0, 0.012], [0.05, 0.028], [0.085, -0.02], [0, -0.03]], 0.03, trim, { at: [0, 0, 0.125], turn: Z });
    shaft(s, -0.1, 0.11, 0.0145, grip);
    wrap(s, -0.08, 0.0155, trim, 5, 0.034);
    s.ball(0.024, trim, { at: [0, 0, -0.115] });
    if (i > 2) s.tube([[0, 0, -0.13], [0.012, -0.03, -0.2], [0, -0.05, -0.3]], 0.011, tone(TIER_LOOK[i]!.cloth, 0, 0.9), 6, undefined, 1.7);
  },
  club: (s, i) => {
    const { metal, grip } = TIER_LOOK[i]!;
    shaft(s, -0.16, 0.4, 0.02, TONE.wood);
    wrap(s, -0.1, 0.022, grip, 6);
    s.lathe([[0.02, 0], [0.05, 0.05], [0.066, 0.2], [0.06, 0.33], [0.024, 0.37], [0, 0.37]], metal, { at: [0, 0, 0.36], turn: Z }, 10);
    s.repeat(8, (k, a) => s.cone(0.014, 0.04, metal, { at: [Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0.5 + (k % 2) * 0.1], turn: [0, 0, a - Math.PI / 2] }, 5));
  },
  spear: (s, i) => {
    const { metal, grip, trim } = TIER_LOOK[i]!;
    shaft(s, -0.75, 1.02, 0.016, i > 4 ? grip : TONE.wood);
    blade(s, 1.02, 1.34 + i * 0.01, 0.036, 0.02, metal);
    wrap(s, 0.98, 0.021, trim, 4);
    s.repeat(7, (_, a) => s.tube([[0, 0, 0.98], [Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0.93], [Math.cos(a) * 0.035, Math.sin(a) * 0.035, 0.84]], 0.007, tone(TIER_LOOK[i]!.cloth === '#5b3a22' ? '#8c2a20' : TIER_LOOK[i]!.cloth, 0, 0.95), 4));
  },
  bow: (s, i) => {
    const { metal, grip, trim } = TIER_LOOK[i]!;
    const limb = i > 1 ? metal : TONE.wood;
    // Held upright: the limbs run along X of the hand, the string is behind the grip.
    for (const k of [-1, 1]) s.tube([[0, 0, 0], [k * 0.2, 0, 0.035], [k * 0.45, 0, -0.03], [k * 0.62, 0, -0.17], [k * 0.7, 0, -0.17]], 0.017, limb, 7, undefined, 0.5);
    s.rod(0.02, 0.02, 0.15, grip, { turn: [0, 0, Math.PI / 2] }).tube([[-0.68, 0, -0.17], [0, 0, -0.172], [0.68, 0, -0.17]], 0.0025, tone('#e8e2cf', 0, 0.9), 4);
    for (const k of [-1, 1]) s.ring(0.019, 0.006, trim, { at: [k * 0.085, 0, 0], turn: [0, Math.PI / 2, 0] });
  },
  shield: (s, i) => {
    const { metal, trim } = TIER_LOOK[i]!;
    if (i === 0) {
      s.repeat(5, (k) => s.box(0.105, 0.62 - Math.abs(k - 2) * 0.09, 0.03, TONE.wood, { at: [(k - 2) * 0.108, 0, 0] })).box(0.5, 0.05, 0.03, TONE.bark, { at: [0, 0.14, 0.025] }).box(0.5, 0.05, 0.03, TONE.bark, { at: [0, -0.14, 0.025] }).lump(0.08, metal, { at: [0, 0, 0.03], scale: [1, 1, 0.5] });
      return;
    }
    s.lathe([[0, 0.075], [0.09, 0.07], [0.2, 0.05], [0.29, 0.02], [0.31, 0], [0.28, -0.005], [0, 0.03]], metal, { turn: Z }, 28).ring(0.305, 0.014, trim).lathe([[0.075, 0.066], [0.06, 0.1], [0, 0.115]], trim, { turn: Z }, 16);
    s.repeat(8, (_, a) => s.ball(0.014, trim, { at: [Math.cos(a) * 0.22, Math.sin(a) * 0.22, 0.045] }, 6));
  },
  arrow: (s, i) => {
    shaft(s, -0.38, 0.36, 0.0055, TONE.pale);
    blade(s, 0.35, 0.44, 0.015, 0.008, TIER_LOOK[i]!.metal);
    for (const a of [0, 2.1, 4.2]) s.plate([[0, 0], [0.032, 0.02], [0.032, 0.11], [0, 0.14]], 0.002, tone('#d8d2c4', 0, 0.9), { at: [0, 0, -0.38], turn: [Math.PI / 2, 0, a] }, 0.0008);
  },
  helmet: (s, i) => armorPiece(s, 'helmet', i), chest: (s, i) => armorPiece(s, 'chest', i), arms: (s, i) => armorPiece(s, 'arms', i), legs: (s, i) => armorPiece(s, 'legs', i), boots: (s, i) => armorPiece(s, 'boots', i),
};

/** Folded or standing armour as it lies in the bag; worn armour is fitted to the body elsewhere. */
function armorPiece(s: Sculptor, piece: string, i: number): void {
  const { metal, trim, cloth } = i < 0 ? WOODEN_LOOK : TIER_LOOK[i]!;
  const under = tone(cloth, 0, 0.85, 0.25);
  if (piece === 'helmet') {
    s.lathe([[0.15, 0], [0.155, 0.06], [0.14, 0.15], [0.085, 0.22], [0, 0.245]], metal, {}, 22).ring(0.153, 0.011, trim, { turn: Z, at: [0, 0.01, 0] }).lathe([[0.02, 0.24], [0.026, 0.27], [0.008, 0.36], [0, 0.4]], trim, {}, 10);
    s.repeat(5, (k) => s.box(0.075, 0.1, 0.012, metal, { at: [Math.cos(Math.PI + (k / 4) * Math.PI) * 0.155, -0.05, Math.sin(Math.PI + (k / 4) * Math.PI) * 0.155], turn: [0, Math.PI / 2 - (Math.PI + (k / 4) * Math.PI), 0] }));
  } else if (piece === 'chest') {
    s.lathe([[0.15, -0.26], [0.13, -0.1], [0.175, 0.1], [0.16, 0.22], [0.07, 0.27]], under, { scale: [1, 1, 0.62] }, 22);
    for (let row = 0; row < 5; row++) s.repeat(12, (_, a) => { if (Math.abs(Math.cos(a)) < 0.95 || row < 3) s.box(0.078, 0.095, 0.014, metal, { at: [Math.cos(a) * 0.168, 0.15 - row * 0.085, Math.sin(a) * 0.108], turn: [0.12, Math.PI / 2 - a, 0] }); });
    for (const k of [-1, 1]) s.lathe([[0.1, -0.05], [0.085, 0.02], [0.03, 0.055], [0, 0.06]], metal, { at: [k * 0.2, 0.2, 0], turn: [0, 0, -k * 0.5], scale: [1, 1, 0.9] }, 14);
    s.ring(0.045, 0.01, trim, { at: [0, 0.09, 0.122] }).box(0.32, 0.035, 0.225, trim, { at: [0, -0.2, 0] });
  } else if (piece === 'arms') {
    for (const k of [-1, 1]) s.lathe([[0.043, -0.13], [0.05, 0], [0.062, 0.13]], metal, { at: [k * 0.085, 0, 0], turn: [0, 0, k * 0.12] }, 14).ring(0.062, 0.008, trim, { at: [k * 0.1, 0.13, 0], turn: Z }).ring(0.045, 0.008, trim, { at: [k * 0.07, -0.13, 0], turn: Z });
  } else if (piece === 'legs') {
    s.box(0.3, 0.05, 0.17, trim, { at: [0, 0.25, 0] });
    for (const k of [-1, 1]) {
      s.lathe([[0.055, -0.27], [0.07, -0.05], [0.085, 0.22]], under, { at: [k * 0.085, 0, 0] }, 14);
      for (let row = 0; row < 4; row++) s.box(0.125, 0.1, 0.018, metal, { at: [k * 0.085, 0.15 - row * 0.11, 0.075 - row * 0.005], turn: [0.1, 0, 0] });
    }
  } else for (const k of [-1, 1]) s.lathe([[0.05, 0], [0.045, 0.09], [0.06, 0.24]], under, { at: [k * 0.075, 0, -0.03] }, 14).lump(0.06, under, { at: [k * 0.075, 0.01, 0.05], scale: [0.85, 0.65, 1.6] }, 0.06).box(0.07, 0.17, 0.016, metal, { at: [k * 0.075, 0.15, 0.025], turn: [-0.05, 0, 0] }).lump(0.05, metal, { at: [k * 0.075, 0.03, 0.1], scale: [0.95, 0.6, 1.1] }, 0.05);
}

const ore = (vein: Tone): Draw => (s) => {
  s.lump(0.12, TONE.stone, { scale: [1.15, 0.85, 1] }, 0.5);
  s.repeat(9, (i, a) => s.lump(0.035 + (i % 3) * 0.009, vein, { at: [Math.cos(a * 2.3) * 0.1, 0.02 + ((i * 37) % 7) * 0.012, Math.sin(a * 2.3) * 0.088] }, 0.5, 1).flat());
};
const ingot = (metal: Tone): Draw => (s) => {
  for (const [x, y, z] of [[-0.062, 0, 0], [0.062, 0, 0], [0, 0.058, 0.01]] as const) s.plate([[-0.052, 0], [0.052, 0], [0.038, 0.05], [-0.038, 0.05]], 0.25, metal, { at: [x, y, z] }, 0.006);
};
const gems = (t: Tone, n = 5): Draw => (s) => {
  s.repeat(n, (i, a) => s.crystal(0.03 + (i % 3) * 0.008, 0.13 + ((i * 7) % 4) * 0.035, t, { at: [Math.cos(a) * 0.045, 0, Math.sin(a) * 0.045], turn: [Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45] })).crystal(0.042, 0.24, t);
};
const orb = (t: Tone): Draw => (s) => { s.ball(0.085, t, {}, 20).ring(0.1, 0.007, TONE.gold, { turn: [1.2, 0, 0.4] }).ring(0.1, 0.007, TONE.gold, { turn: [0.2, 0.9, 0] }); };
const flask = (t: Tone): Draw => (s) => { s.lathe([[0, 0], [0.07, 0.005], [0.085, 0.07], [0.05, 0.14], [0.026, 0.165], [0.026, 0.2]], t, {}, 18).lathe([[0.03, 0.195], [0.034, 0.21], [0.02, 0.24], [0, 0.245]], TONE.gold, {}, 12); };
const bundle = (t: Tone, r: number, n: number, length: number): Draw => (s) => {
  s.repeat(n, (i, a) => { const d = i === 0 ? 0 : r * 2; s.tube([[Math.cos(a) * d, -length / 2, Math.sin(a) * d], [Math.cos(a) * d * 0.8, 0, Math.sin(a) * d * 0.8], [Math.cos(a) * d * 1.7, length / 2, Math.sin(a) * d * 1.7]], r, t, 5, undefined, 0.6); }).ring(r * 3, r * 0.7, TONE.cord, { turn: Z });
};
const leafy = (leaf: Tone, bloom?: Tone): Draw => (s) => {
  s.repeat(9, (i, a) => s.plate([[0, 0], [0.022, 0.05], [0.016, 0.12], [0, 0.17], [-0.016, 0.12], [-0.022, 0.05]], 0.004, leaf, { at: [0, 0, 0], turn: [0.35 + (i % 3) * 0.28, a, 0] }, 0.001));
  if (bloom) s.repeat(5, (_, a) => s.ball(0.017, bloom, { at: [Math.cos(a) * 0.045, 0.13, Math.sin(a) * 0.045] }, 8));
};
const plume = (t: Tone): Draw => (s) => {
  s.tube([[0, -0.17, 0], [0.01, 0, 0], [-0.015, 0.17, 0]], 0.004, TONE.bone, 5).plate([[0, -0.09], [0.034, -0.03], [0.036, 0.07], [0, 0.19], [-0.03, 0.08], [-0.036, -0.02]], 0.004, t, { turn: [0, 0.2, 0.05] }, 0.001);
};
const sheet = (t: Tone, fringe: Tone): Draw => (s) => {
  s.lathe([[0.05, -0.13], [0.055, 0], [0.05, 0.13]], t, { turn: [0, 0, Math.PI / 2] }, 14).plate([[-0.13, -0.16], [0.13, -0.14], [0.12, 0.05], [-0.12, 0.05]], 0.016, t, { at: [0, -0.02, 0.05], turn: [Math.PI / 2 - 0.15, 0, 0] }, 0.005).ring(0.057, 0.007, fringe, { at: [0.06, 0, 0], turn: [0, Math.PI / 2, 0] }).ring(0.057, 0.007, fringe, { at: [-0.06, 0, 0], turn: [0, Math.PI / 2, 0] });
};
export const fishBody = (s: Sculptor, t: Tone, length: number, p: { at?: V3; turn?: V3 } = {}): void => {
  const h = length / 0.5;
  const belly = { ...t, color: t.color.clone().lerp(new Color('#e8e2d2'), 0.35) };
  s.lathe([[0, -0.2], [0.018, -0.17], [0.05, -0.05], [0.062, 0.05], [0.045, 0.15], [0, 0.2]].map(([r, y]) => [r! * h, y! * h] as const), t, { turn: [Math.PI / 2, 0, 0], scale: [0.62, 1.15, 1], ...p }, 14);
  const at = p.at ?? [0, 0, 0];
  const fin = (o: readonly (readonly [number, number])[], x: number, y: number, z: number, turn: V3): void => { s.plate(o.map(([a, b]) => [a * h, b * h] as const), 0.005 * h, belly, { at: [at[0] + x * h, at[1] + y * h, at[2] + z * h], turn: p.turn ? [p.turn[0] + turn[0], p.turn[1] + turn[1], p.turn[2] + turn[2]] : turn }, 0.0015 * h); };
  if (p.turn) return;
  fin([[0, 0.012], [-0.085, 0.085], [-0.055, 0], [-0.085, -0.085], [0, -0.012]], 0, 0, -0.18, [0, -Math.PI / 2, 0]);
  fin([[-0.06, 0], [0.05, 0], [-0.03, 0.06]], 0, 0.06, 0, [0, -Math.PI / 2, 0]);
  for (const k of [-1, 1]) {
    fin([[0, 0], [-0.07, -0.01], [-0.06, 0.03]], k * 0.035, -0.02, 0.08, [k * 0.9, -Math.PI / 2, 0]);
    s.ball(0.009 * h, TONE.coal, { at: [at[0] + k * 0.028 * h, at[1] + 0.012 * h, at[2] + 0.14 * h] }, 6);
  }
};
const T = {
  ironOre: tone('#a0593a', 0.45, 0.55, 0.3), silver: tone('#d5dbe0', 0.95, 0.25, 0.1), gold: tone('#e2ab3a', 0.95, 0.25, 0.12), mithril: tone('#8fc4e8', 0.8, 0.18, 0.1, 0.12), orichalcum: tone('#cf5a2c', 0.9, 0.28, 0.15), adamant: tone('#6d48b8', 0.75, 0.18, 0.15, 0.25),
  obsidian: tone('#1a1620', 0.3, 0.08, 0.2), ice: tone('#bfe6f7', 0.05, 0.1, 0.1, 0.08), crystal: tone('#9fdcec', 0.1, 0.12, 0.12, 0.12), map: tone('#4f8f86', 0.4, 0.35, 0.3), spirit: tone('#7fe3cf', 0.05, 0.15, 0.1, 0.4), violet: tone('#a98bf0', 0.05, 0.12, 0.1, 0.45), divine: tone('#fff0b8', 0.1, 0.1, 0.05, 0.8),
  fire: tone('#ff6a2a', 0.05, 0.15, 0.15, 0.9), jade: tone('#5fae7e', 0.05, 0.2, 0.2), meat: tone('#8f3a34', 0, 0.45, 0.35), cooked: tone('#6d3d20', 0, 0.5, 0.35), bowl: tone('#6a4a34', 0, 0.5, 0.2),
};

const MODELS: Record<string, Draw> = {
  wood: (s) => { for (const [x, y] of [[-0.075, 0], [0.075, 0], [0, 0.125]] as const) s.rod(0.072, 0.066, 0.46, TONE.bark, { at: [x, y, 0], turn: Z }, 12).rod(0.064, 0.064, 0.464, TONE.pale, { at: [x, y, 0], turn: Z }, 12); },
  branch: (s) => { s.tube([[-0.22, 0, 0], [-0.05, 0.02, 0.02], [0.1, 0, -0.01], [0.24, 0.03, 0.03]], 0.014, TONE.bark, 6, undefined, 0.5).tube([[0, 0.012, 0.01], [0.07, 0.05, 0.08], [0.12, 0.07, 0.15]], 0.009, TONE.bark, 5, undefined, 0.4).tube([[-0.1, 0.01, 0], [-0.05, 0.03, -0.08]], 0.007, TONE.bark, 5); },
  bamboo: (s) => { for (const [x, y] of [[-0.05, 0], [0.05, 0], [0, 0.085]] as const) { s.rod(0.04, 0.038, 0.48, tone('#7f9a45', 0, 0.5, 0.2), { at: [x, y, 0], turn: Z }, 12); for (const z of [-0.12, 0.06, 0.2]) s.ring(0.04, 0.006, tone('#a9b26a', 0, 0.6), { at: [x, y, z] }); } },
  fiber: bundle(tone('#a8a15c', 0, 0.95, 0.4), 0.012, 9, 0.3), reed: bundle(tone('#7f8f4a', 0, 0.9, 0.3), 0.01, 8, 0.38),
  rock: (s) => { s.lump(0.13, TONE.stone, { scale: [1.2, 0.85, 1] }, 0.5); }, flint: (s) => { s.lump(0.09, TONE.flint, { scale: [1.3, 0.5, 0.8] }, 0.7, 1).flat().lump(0.06, TONE.flint, { at: [0.09, 0, 0.06], scale: [1.2, 0.5, 0.8] }, 0.7, 1).flat(); },
  sand: (s) => { s.lathe([[0.17, 0], [0.12, 0.05], [0.05, 0.1], [0, 0.115]], tone('#d8bf8c', 0, 1, 0.3), {}, 20); }, clay: (s) => { s.lump(0.11, tone('#9a6a4c', 0, 0.7, 0.2), { scale: [1.25, 0.75, 1] }, 0.25).lump(0.06, tone('#8f6146', 0, 0.7), { at: [0.1, 0.02, 0.08] }, 0.25); },
  seed: (s) => { s.repeat(5, (i, a) => s.ball(0.03, tone('#6b4a2a', 0, 0.6, 0.3), { at: [Math.cos(a) * 0.045, 0.01 * i, Math.sin(a) * 0.045], scale: [1, 1.35, 1] }, 10)); },
  shell: (s) => { s.repeat(4, (i, a) => s.lathe([[0, 0.05], [0.03, 0.043], [0.05, 0.01], [0.045, 0]], tone(i % 2 ? '#e8d5c2' : '#d9b8a8', 0.05, 0.35, 0.2), { at: [Math.cos(a) * 0.06, 0, Math.sin(a) * 0.06], turn: [0.3, a, 0] }, 9)); },
  leather: sheet(tone('#7a4a28', 0, 0.65, 0.25), TONE.cord), hide: sheet(tone('#8a6f52', 0, 0.95, 0.5), TONE.leather), frostFur: sheet(tone('#cfdfea', 0, 0.95, 0.35), tone('#7f9cb4', 0, 0.8)),
  bone: (s) => { for (const a of [0.5, -0.6]) { s.rod(0.016, 0.016, 0.26, TONE.bone, { turn: [Math.PI / 2, a, 0] }); for (const k of [-1, 1]) s.ball(0.026, TONE.bone, { at: [Math.sin(a) * k * 0.13, 0, Math.cos(a) * k * 0.13], scale: [1.2, 0.9, 1] }, 8); } },
  feather: plume(tone('#ece7dc', 0, 0.9)), phoenixFeather: plume(tone('#ff8a2c', 0, 0.5, 0.2, 0.7)),
  wolfFang: (s) => { for (const x of [-0.05, 0.05]) s.tube([[x, 0, 0], [x * 1.1, 0.07, 0.015], [x * 0.9, 0.15, 0.06]], 0.024, TONE.bone, 8, undefined, 0.1); },
  antler: (s) => { s.tube([[0, -0.15, 0], [0.04, 0, 0.02], [0.02, 0.15, 0.05], [0.08, 0.26, 0.04]], 0.018, TONE.bone, 7, undefined, 0.4).tube([[0.04, 0, 0.02], [0.12, 0.06, 0.05], [0.14, 0.14, 0.06]], 0.012, TONE.bone, 6, undefined, 0.3).tube([[0.02, 0.13, 0.05], [-0.05, 0.19, 0.08]], 0.01, TONE.bone, 6, undefined, 0.3); },
  shellPlate: (s) => { s.lathe([[0, 0.05], [0.09, 0.04], [0.15, 0], [0.14, -0.01], [0, 0.02]], tone('#4d5a3c', 0.1, 0.5, 0.4), {}, 6).flat().ring(0.15, 0.012, tone('#8f8560', 0, 0.6), { turn: Z }); },
  dragonScale: (s) => { s.repeat(3, (i) => s.plate([[0, -0.1], [0.075, -0.03], [0.065, 0.07], [0, 0.1], [-0.065, 0.07], [-0.075, -0.03]], 0.022, tone('#8e2f28', 0.55, 0.25, 0.2), { at: [(i - 1) * 0.07, 0, (i % 2) * 0.025], turn: [-0.5, 0, (i - 1) * 0.3] })); },
  dragonHorn: (s) => { s.tube([[-0.1, -0.12, 0], [0, -0.02, 0.02], [0.06, 0.1, 0.01], [0.03, 0.24, -0.02]], 0.045, tone('#4b4038', 0.1, 0.4, 0.35), 10, undefined, 0.1).ring(0.046, 0.009, TONE.gold, { at: [-0.085, -0.1, 0], turn: [Math.PI / 2, 0, 0.7] }); },
  plank: (s) => { for (let i = 0; i < 3; i++) s.box(0.14, 0.03, 0.5, TONE.pale, { at: [(i - 1) * 0.03, i * 0.034, (i - 1) * 0.015], turn: [0, (i - 1) * 0.12, 0] }); },
  stoneBlock: (s) => { s.box(0.24, 0.13, 0.15, tone('#8d8982', 0, 0.9, 0.3)); }, brick: (s) => { for (const [x, y, z] of [[-0.06, 0, 0], [0.06, 0, 0.02], [0, 0.062, 0.01]] as const) s.box(0.105, 0.055, 0.2, tone('#a2503a', 0, 0.9, 0.3), { at: [x, y, z] }); },
  glass: (s) => { s.box(0.2, 0.26, 0.014, tone('#bfe0e2', 0.2, 0.06, 0.04), { turn: [-0.25, 0.3, 0] }).box(0.2, 0.26, 0.014, tone('#a8d2d6', 0.2, 0.06, 0.04), { at: [0.03, 0, -0.05], turn: [-0.25, 0.3, 0] }); },
  coal: (s) => { s.repeat(4, (i, a) => s.lump(0.055, TONE.coal, { at: [Math.cos(a) * 0.05, (i % 2) * 0.04, Math.sin(a) * 0.05] }, 0.6, 1).flat()); }, charcoal: (s) => { for (const [x, y, a] of [[-0.04, 0, 0.2], [0.05, 0, -0.3], [0, 0.055, 0.7]] as const) s.rod(0.03, 0.026, 0.22, tone('#201c1b', 0, 0.9, 0.6), { at: [x, y, 0], turn: [Math.PI / 2, a, 0] }, 7); },
  mapOre: ore(T.map), ironOre: ore(T.ironOre), silverOre: ore(T.silver), goldOre: ore(T.gold), mithrilOre: ore(T.mithril), orichalcumOre: ore(T.orichalcum), adamantiteOre: ore(T.adamant),
  crystalOre: gems(T.crystal), obsidianOre: gems(T.obsidian, 4), northernIce: gems(T.ice), spiritStone: gems(T.spirit, 3), spiritCrystal: gems(T.violet), divineCrystal: gems(T.divine), fireCrystal: gems(T.fire),
  boneShard: (s) => { s.tube([[-0.13, 0, 0], [0, 0.05, 0], [0.14, 0.02, 0.02]], 0.035, tone('#cbbb94', 0, 0.55, 0.35), 8, undefined, 0.3).tube([[-0.03, 0.02, 0.06], [0.05, 0.08, 0.08], [0.09, 0.16, 0.07]], 0.024, tone('#d8caa4', 0, 0.55, 0.3), 7, undefined, 0.2); },
  spiritWood: (s) => { s.rod(0.06, 0.055, 0.42, tone('#8a6f8f', 0, 0.6, 0.35), { turn: Z }, 12).rod(0.05, 0.05, 0.424, tone('#d9c7e8', 0, 0.5, 0.2, 0.15), { turn: Z }, 12).tube([[-0.05, 0.03, -0.15], [0.03, 0.065, 0], [-0.02, 0.05, 0.16]], 0.008, tone('#9ff0d8', 0, 0.4, 0, 0.7), 5); },
  beastCore: orb(tone('#c9462f', 0.1, 0.2, 0.3, 0.45)), dragonCore: orb(tone('#f0a83a', 0.2, 0.15, 0.3, 0.9)), essence: flask(tone('#8fe8c8', 0.05, 0.12, 0.1, 0.4)), heavenlyEssence: flask(tone('#d6ecff', 0.05, 0.1, 0.05, 0.8)), dragonEssence: flask(tone('#6a8cff', 0.05, 0.1, 0.1, 0.7)), phoenixEssence: flask(tone('#ff7a3a', 0.05, 0.1, 0.1, 0.9)),
  ancientJade: (s) => { s.lathe([[0.045, -0.02], [0.12, -0.02], [0.125, 0], [0.12, 0.02], [0.045, 0.02], [0.04, 0], [0.045, -0.02]], T.jade, { turn: [1.1, 0, 0.2] }, 28); },
  lotusFlower: (s) => { for (const [n, r, tilt] of [[8, 0.075, 1.05], [6, 0.05, 0.65]] as const) s.repeat(n, (_, a) => s.plate([[0, 0], [0.032, 0.055], [0, 0.13], [-0.032, 0.055]], 0.006, tone('#f2b8cf', 0, 0.6, 0.15), { at: [Math.sin(a) * r * 0.4, 0, Math.cos(a) * r * 0.4], turn: [tilt, a, 0] }, 0.002)); s.ball(0.024, TONE.gold, { at: [0, 0.03, 0] }, 8); },
  herb: leafy(TONE.leaf, tone('#d8c0f0', 0, 0.7)), aquaticHerb: leafy(tone('#2f7a5c', 0, 0.5, 0.3)),
  mushroom: (s) => { for (const [x, z, k] of [[0, 0, 1], [0.08, 0.04, 0.7], [-0.05, 0.07, 0.6]] as const) s.rod(0.018 * k, 0.014 * k, 0.1 * k, TONE.bone, { at: [x, 0.05 * k, z] }).lathe([[0.062, 0], [0.056, 0.03], [0.025, 0.055], [0, 0.06]].map(([r, y]) => [r! * k, y! * k] as const), tone('#9c5a34', 0, 0.6, 0.3), { at: [x, 0.09 * k, z] }, 14); },
  berry: (s) => { s.repeat(8, (i, a) => s.ball(0.026, tone('#8e2140', 0, 0.3, 0.2), { at: [Math.cos(a * 2.6) * 0.05, (i % 3) * 0.032, Math.sin(a * 2.6) * 0.05] }, 9)).plate([[0, 0], [0.03, 0.05], [0, 0.11], [-0.03, 0.05]], 0.004, TONE.leaf, { at: [0, 0.07, 0], turn: [0.9, 0.5, 0] }, 0.001); },
  rawMeat: (s) => { s.lump(0.1, T.meat, { scale: [1.3, 0.7, 1] }, 0.25).lump(0.05, tone('#e2c9b8', 0, 0.5), { at: [0.09, 0.015, 0.01], scale: [0.7, 0.8, 1] }, 0.2).rod(0.016, 0.016, 0.16, TONE.bone, { at: [-0.16, 0, 0], turn: [0, 0, Math.PI / 2] }); },
  cookedMeat: (s) => { s.lump(0.1, T.cooked, { scale: [1.3, 0.75, 1] }, 0.25).rod(0.016, 0.016, 0.16, TONE.bone, { at: [-0.16, 0, 0], turn: [0, 0, Math.PI / 2] }).ball(0.026, TONE.bone, { at: [-0.24, 0, 0] }, 8); },
  grilledFish: (s) => { fishBody(s, T.cooked, 0.42); s.rod(0.006, 0.006, 0.6, TONE.pale, { turn: Z }, 5); }, spiritFish: (s) => { s.lathe([[0, 0], [0.13, 0.01], [0.19, 0.04], [0.185, 0.045], [0, 0.015]], tone('#dfe6e2', 0.05, 0.3, 0.05), { at: [0, -0.05, 0] }, 24); fishBody(s, tone('#d98f5a', 0, 0.4, 0.2, 0.1), 0.34); },
  herbSoup: (s) => { s.lathe([[0, 0], [0.05, 0], [0.11, 0.06], [0.12, 0.1], [0.11, 0.1], [0.1, 0.065]], T.bowl, {}, 20).rod(0.105, 0.105, 0.006, tone('#6f8a3c', 0, 0.2, 0.3), { at: [0, 0.082, 0] }, 20).plate([[0, 0], [0.02, 0.03], [0, 0.07], [-0.02, 0.03]], 0.003, TONE.leaf, { at: [0.02, 0.09, 0], turn: [1.4, 0.4, 0] }, 0.001); },
  qiPill: (s) => { s.lathe([[0, 0], [0.09, 0], [0.095, 0.03], [0.085, 0.03]], TONE.dark, {}, 20).repeat(3, (_, a) => s.ball(0.032, tone('#7fd8c4', 0.1, 0.2, 0.1, 0.35), { at: [Math.cos(a) * 0.04, 0.04, Math.sin(a) * 0.04] }, 12)); },
  chart: (s) => { s.rod(0.016, 0.016, 0.32, TONE.dark, { at: [0, 0.12, 0], turn: [0, 0, Math.PI / 2] }).rod(0.016, 0.016, 0.32, TONE.dark, { at: [0, -0.12, 0], turn: [0, 0, Math.PI / 2] }).box(0.27, 0.24, 0.006, tone('#d9c69a', 0, 0.9, 0.2)).tube([[-0.09, -0.06, 0.006], [-0.02, 0.02, 0.006], [0.05, 0, 0.006], [0.09, 0.07, 0.006]], 0.004, tone('#8c3b2a', 0, 0.8), 4); },
  woodenClub: (s) => { s.lathe([[0.018, -0.2], [0.022, 0], [0.034, 0.25], [0.056, 0.5], [0.05, 0.62], [0, 0.65]], TONE.wood, { turn: Z }, 10); wrap(s, -0.1, 0.024, TONE.cord, 6); },
  torch: (s) => { shaft(s, -0.2, 0.4, 0.018, TONE.wood); s.lathe([[0.02, 0], [0.042, 0.04], [0.045, 0.1], [0.02, 0.15], [0, 0.15]], tone('#4a3a26', 0, 0.9, 0.5), { at: [0, 0, 0.36], turn: Z }, 10).lump(0.035, tone('#ffb04a', 0, 0.6, 0.2, 2.4), { at: [0, 0, 0.5], scale: [0.9, 0.9, 1.5] }, 0.4); },
  bambooRod: (s) => rod(s, tone('#8f9a4f', 0, 0.5, 0.2)), silverRod: (s) => rod(s, TIER_LOOK[2]!.metal),
  spiritStaff: (s) => { shaft(s, -0.9, 0.95, 0.02, tone('#7a5f7c', 0, 0.6, 0.35)); s.ring(0.09, 0.013, TIER_LOOK[2]!.metal, { at: [0, 0, 1.05], turn: [0, Math.PI / 2, 0] }).crystal(0.04, 0.16, T.violet, { at: [0, 0, 0.97], turn: Z }); wrap(s, -0.05, 0.023, TIER_LOOK[2]!.trim, 5, 0.03); },
  divineStaff: (s) => { shaft(s, -0.95, 0.95, 0.021, TIER_LOOK[5]!.metal); for (const k of [-1, 1]) s.tube([[0, 0, 0.9], [k * 0.12, 0, 1], [k * 0.14, 0, 1.18], [k * 0.04, 0, 1.3]], 0.016, TONE.gold, 7, undefined, 0.3); s.crystal(0.05, 0.22, T.divine, { at: [0, 0, 0.98], turn: Z }).ring(0.05, 0.01, TONE.gold, { at: [0, 0, 0.92] }); },
  furMantle: (s) => mantle(s, tone('#8a7256', 0, 0.95, 0.5), TONE.leather), frostMantle: (s) => mantle(s, tone('#d3e2ec', 0, 0.95, 0.35), TIER_LOOK[2]!.metal), dragonMantle: (s) => mantle(s, tone('#8e2f28', 0.55, 0.25, 0.3), TONE.gold),
  leatherGloves: (s) => gloves(s, tone('#6d4526', 0, 0.7, 0.3), TONE.cord), crystalGloves: (s) => gloves(s, tone('#35405e', 0, 0.6, 0.2), T.crystal),
  leatherBelt: (s) => belt(s, tone('#5e3a20', 0, 0.7, 0.3), TONE.brass), jadeBelt: (s) => belt(s, tone('#2a3a34', 0, 0.6, 0.2), T.jade),
  fangNecklace: (s) => { chain(s, TONE.cord); for (const a of [-0.5, 0, 0.5]) s.cone(0.016, 0.075, TONE.bone, { at: [Math.sin(a) * 0.13, -0.04 - Math.cos(a) * 0.12, 0], turn: [0, 0, Math.PI + a] }); }, jadeNecklace: (s) => { chain(s, TONE.gold); s.lathe([[0.018, -0.008], [0.05, -0.008], [0.05, 0.008], [0.018, 0.008]], T.jade, { at: [0, -0.18, 0], turn: Z }, 20); },
  crystalRing: (s) => gemRing(s, TIER_LOOK[2]!.metal, T.crystal), obsidianRing: (s) => gemRing(s, TONE.gold, T.obsidian), iceRing: (s) => gemRing(s, TIER_LOOK[2]!.metal, T.ice), spatialRing: (s) => gemRing(s, TIER_LOOK[4]!.metal, T.violet), voidRing: (s) => gemRing(s, TIER_LOOK[7]!.metal, T.divine),
  spiritBell: (s) => { s.lathe([[0.1, 0], [0.085, 0.04], [0.07, 0.13], [0.03, 0.17], [0, 0.175]], TONE.gold, {}, 20).ring(0.026, 0.008, TONE.brass, { at: [0, 0.195, 0] }).ball(0.026, TONE.brass, { at: [0, 0, 0] }, 8).ring(0.092, 0.006, TONE.brass, { at: [0, 0.03, 0], turn: Z }); },
  phoenixCenser: (s) => { s.lathe([[0.04, 0], [0.1, 0.05], [0.115, 0.1], [0.09, 0.14]], TONE.gold, {}, 20).lathe([[0.09, 0.15], [0.06, 0.2], [0.015, 0.23], [0, 0.26]], TIER_LOOK[5]!.metal, {}, 20).ball(0.07, T.fire, { at: [0, 0.12, 0] }, 12); for (const a of [0, 2.1, 4.2]) s.rod(0.014, 0.01, 0.07, TONE.brass, { at: [Math.cos(a) * 0.07, 0.005, Math.sin(a) * 0.07] }); },
};
for (const f of FISH) MODELS[f.id] = (s) => fishBody(s, tone(f.color, f.rarity === 'common' ? 0.15 : 0.35, 0.35, 0.3, f.rarity === 'epic' || f.rarity === 'divine' ? 0.25 : 0), 0.45);
for (const [i, id] of ['ironIngot', 'silverIngot', 'goldIngot', 'mithrilIngot', 'orichalcumIngot', 'boneIngot', 'adamantiteIngot'].entries()) MODELS[id] = ingot(i === 6 ? tone('#3a3346', 0.92, 0.2, 0.12, 0.05) : TIER_LOOK[i + 1]!.metal);

function rod(s: Sculptor, t: Tone): void {
  s.tube([[0, 0, -0.25], [0, 0, 0.5], [0, 0.03, 1.2], [0, 0.1, 1.9]], 0.014, t, 7, undefined, 0.25).ring(0.035, 0.01, TONE.brass, { at: [0, -0.045, 0.12], turn: [0, Math.PI / 2, 0] });
  wrap(s, -0.18, 0.017, TONE.cord, 8, 0.02);
}
const mantle = (s: Sculptor, fur: Tone, clasp: Tone): void => { for (const k of [-1, 1]) s.lump(0.13, fur, { at: [k * 0.13, 0.02, 0], scale: [1.1, 0.75, 1.1], turn: [0, 0, -k * 0.4] }, 0.3); s.lump(0.12, fur, { at: [0, 0.03, -0.07], scale: [1.5, 0.7, 0.8] }, 0.3).ball(0.028, clasp, { at: [0, -0.02, 0.1] }, 10); };
const gloves = (s: Sculptor, t: Tone, trim: Tone): void => { for (const k of [-1, 1]) { s.lathe([[0.052, 0], [0.04, 0.09], [0.045, 0.15]], t, { at: [k * 0.075, -0.1, 0] }, 12).lump(0.048, t, { at: [k * 0.075, 0.08, 0], scale: [1, 1.1, 0.6] }, 0.1).ring(0.05, 0.007, trim, { at: [k * 0.075, -0.08, 0], turn: Z }); for (let f = 0; f < 4; f++) s.rod(0.012, 0.01, 0.075, t, { at: [k * 0.075 + (f - 1.5) * 0.023, 0.155, 0] }, 7); s.rod(0.013, 0.011, 0.06, t, { at: [k * 0.022, 0.085, 0.01], turn: [0, 0, k * 0.7] }, 7); } };
const belt = (s: Sculptor, t: Tone, clasp: Tone): void => { s.lathe([[0.17, -0.025], [0.176, 0], [0.17, 0.025], [0.162, 0.025], [0.162, -0.025], [0.17, -0.025]], t, { turn: [0.5, 0, 0] }, 28).box(0.075, 0.065, 0.02, clasp, { at: [0, -0.083, 0.155], turn: [0.5, 0, 0] }); };
const chain = (s: Sculptor, t: Tone): void => { s.ring(0.13, 0.006, t); };
const gemRing = (s: Sculptor, band: Tone, gem: Tone): void => { s.ring(0.08, 0.016, band, { turn: [0.3, 0.5, 0] }).crystal(0.04, 0.06, gem, { at: [0.0, 0.075, 0], turn: [0.3, 0.5, 0] }).lathe([[0.03, 0], [0.045, 0.02], [0.044, 0.026]], band, { at: [0, 0.07, 0], turn: [0.3, 0.5, 0] }, 10); };

const cache = new Map<string, BufferGeometry>();
const PIECE = /^(stone|iron|silver|golden|mithril|orichalcum|bone|adamantite)(Pickaxe|Axe|Shovel|Sword|Club|Spear|Bow|Shield|Arrow|Helmet|Chest|Arms|Legs|Boots)$/;

/** Geometry of any item, built on first use and shared by the hand, the ground and the icons. */
export function itemGeometry(id: string): BufferGeometry {
  let g = cache.get(id);
  if (g) return g;
  const item = itemOf(id);
  const s = new Sculptor();
  const piece = PIECE.exec(id);
  if (piece) GEAR[piece[2]!.toLowerCase()]!(s, item.tier!);
  else if (id.startsWith('wooden') && item.slot) armorPiece(s, item.slot, -1);
  else (MODELS[id] ?? MODELS.rock!)(s, item);
  cache.set(id, (g = s.build()));
  return g;
}
export const hasModel = (id: string): boolean => id in MODELS || PIECE.test(id) || id.startsWith('wooden');
