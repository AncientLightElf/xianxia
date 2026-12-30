import type { BufferGeometry } from 'three';
import type { NodeId } from '../shared/survival/nodes';
import { Sculptor, tone, TONE, type Tone, type V3 } from './Sculptor';

export type RemainsId = 'stump' | 'rubble' | 'pit';
type Draw = (s: Sculptor) => void;

const leaf = (hex: string, grain = 0.35): Tone => tone(hex, 0, 0.75, grain);
const petal = (s: Sculptor, t: Tone, length: number, width: number, at: V3, turn: V3): void => {
  s.plate([[0, 0], [width * 0.5, length * 0.35], [width * 0.36, length * 0.75], [0, length], [-width * 0.36, length * 0.75], [-width * 0.5, length * 0.35]], 0.006, t, { at, turn }, 0.002);
};
/** Blades of grass or reed fanning out of one root. */
const blades = (s: Sculptor, t: Tone, n: number, height: number, width: number, spread: number): void => {
  s.repeat(n, (i, a) => {
    const h = height * (0.65 + ((i * 37) % 10) / 28);
    const [c, k] = [Math.cos(a * 2.4) * spread, Math.sin(a * 2.4) * spread];
    s.tube([[c * 0.15, -0.05, k * 0.15], [c * 0.4, h * 0.55, k * 0.4], [c, h, k]], width, t, 4, undefined, 0.15);
  });
};
/** Weathered boulder with whatever grows out of it. */
const boulder = (s: Sculptor, r = 0.85, t: Tone = TONE.stone): void => { s.lump(r, t, { at: [0, r * 0.32, 0], scale: [1.1, 0.82, 0.98] }, 0.5, 4).lump(r * 0.5, t, { at: [r * 0.75, r * 0.1, r * 0.35] }, 0.5, 3).lump(r * 0.36, t, { at: [-r * 0.8, r * 0.08, -r * 0.3] }, 0.5, 2); };
const vein = (ore: Tone, n = 16, r = 0.85): Draw => (s) => {
  boulder(s, r);
  s.repeat(n, (i, a) => {
    const up = 0.15 + ((i * 29) % 11) / 13;
    const ring = Math.sqrt(Math.max(0, 1 - (up - 0.25) ** 2));
    s.lump(r * (0.11 + ((i * 7) % 5) * 0.022), ore, { at: [Math.cos(a * 3.1) * r * 1.02 * ring, up * r * 0.95, Math.sin(a * 3.1) * r * 0.92 * ring], scale: [1.25, 0.8, 1] }, 0.55, 1).flat();
  });
};
const crystals = (t: Tone, n: number, size: number, base: Tone = TONE.stone): Draw => (s) => {
  boulder(s, 0.5, base);
  s.repeat(n, (i, a) => { const k = 0.6 + ((i * 13) % 7) / 9; s.crystal(0.085 * size * k, 0.75 * size * k, t, { at: [Math.cos(a) * 0.26, 0.18, Math.sin(a) * 0.26], turn: [Math.sin(a) * 0.55, a, -Math.cos(a) * 0.55] }); });
  s.crystal(0.13 * size, 1.1 * size, t, { at: [0, 0.15, 0], turn: [0.08, 0.4, -0.06] });
};

const DRAW: Partial<Record<NodeId, Draw>> & Record<RemainsId, Draw> = {
  branch: (s) => { s.tube([[-0.62, 0.04, 0], [-0.2, 0.07, 0.06], [0.25, 0.05, -0.04], [0.7, 0.1, 0.08]], 0.035, TONE.bark, 7, undefined, 0.4).tube([[-0.1, 0.07, 0.05], [0.12, 0.13, 0.24], [0.2, 0.14, 0.44]], 0.02, TONE.bark, 6, undefined, 0.4).tube([[0.2, 0.06, -0.03], [0.4, 0.1, -0.2], [0.52, 0.16, -0.28]], 0.016, TONE.bark, 5, undefined, 0.4); for (const [x, z, a] of [[0.2, 0.45, 0.4], [0.24, 0.4, 1.9], [0.53, -0.3, 3], [0.7, 0.1, 5]] as const) petal(s, leaf('#6f7f35'), 0.12, 0.06, [x, 0.13, z], [1.2, a, 0]); },
  driftwood: (s) => { s.tube([[-0.85, 0.05, 0], [-0.3, 0.13, 0.08], [0.35, 0.1, -0.05], [0.9, 0.2, 0.12]], 0.1, tone('#a3978a', 0, 0.95, 0.35), 9, undefined, 0.55).tube([[0, 0.12, 0], [0.2, 0.2, 0.3], [0.22, 0.34, 0.5]], 0.05, tone('#a3978a', 0, 0.95, 0.35), 7, undefined, 0.4); },
  pebbles: (s) => { for (const [x, z, r] of [[0, 0, 0.13], [0.22, 0.08, 0.1], [-0.17, 0.15, 0.09], [0.06, -0.2, 0.11], [-0.22, -0.1, 0.07], [0.3, -0.14, 0.06]] as const) s.lump(r, x > 0.2 ? TONE.flint : TONE.stone, { at: [x, r * 0.45, z], scale: [1.2, 0.75, 1], turn: [0, x * 9, 0] }, 0.4, 2); },
  fiber: (s) => { blades(s, leaf('#8f9a4a'), 22, 0.62, 0.012, 0.36); s.repeat(4, (i, a) => s.tube([[0, 0, 0], [Math.cos(a) * 0.08, 0.5, Math.sin(a) * 0.08], [Math.cos(a) * 0.17, 0.78 + i * 0.03, Math.sin(a) * 0.17]], 0.007, leaf('#b4a866'), 4).lump(0.03, tone('#cdbd86', 0, 1, 0.3), { at: [Math.cos(a) * 0.17, 0.8 + i * 0.03, Math.sin(a) * 0.17], scale: [0.8, 2.4, 0.8] }, 0.2, 1)); },
  reeds: (s) => { blades(s, leaf('#7d8f47'), 20, 1.5, 0.014, 0.34); s.repeat(6, (i, a) => { const [x, z, h] = [Math.cos(a) * 0.16, Math.sin(a) * 0.16, 1.35 + (i % 3) * 0.14]; s.rod(0.009, 0.007, h, leaf('#8c8f4e'), { at: [x, h / 2, z] }, 5).lathe([[0.012, 0], [0.032, 0.03], [0.032, 0.18], [0.008, 0.22]], tone('#6b4427', 0, 1, 0.25), { at: [x, h, z] }, 8); }); },
  herb: (s) => { s.repeat(11, (i, a) => petal(s, leaf('#3f7a3a'), 0.26 + (i % 3) * 0.05, 0.09, [Math.cos(a) * 0.03, 0.02, Math.sin(a) * 0.03], [0.55 + (i % 4) * 0.2, a, 0])); s.repeat(4, (i, a) => { const h = 0.33 + i * 0.05; s.tube([[0, 0, 0], [Math.cos(a) * 0.05, h * 0.6, Math.sin(a) * 0.05], [Math.cos(a) * 0.09, h, Math.sin(a) * 0.09]], 0.006, leaf('#5f8a48'), 4); s.repeat(5, (_, b) => petal(s, tone('#b69af0', 0, 0.6, 0.15, 0.12), 0.055, 0.045, [Math.cos(a) * 0.09, h, Math.sin(a) * 0.09], [1, b, 0])); }); },
  mushroom: (s) => { for (const [x, z, k] of [[0, 0, 1], [0.17, 0.07, 0.72], [-0.12, 0.14, 0.6], [-0.05, -0.16, 0.45]] as const) s.lathe([[0.034, 0], [0.026, 0.07], [0.022, 0.15]].map(([r, y]) => [r! * k, y! * k] as const), TONE.bone, { at: [x, 0, z] }, 9).lathe([[0, 0.02], [0.1, 0], [0.108, 0.015], [0.085, 0.065], [0.03, 0.095], [0, 0.098]].map(([r, y]) => [r! * k, y! * k] as const), tone('#9b5530', 0, 0.55, 0.3), { at: [x, 0.14 * k, z], turn: [0.1, 0, x] }, 16); },
  berry: (s) => { for (const [x, z, r] of [[0, 0, 0.34], [0.26, 0.12, 0.25], [-0.22, 0.16, 0.26], [0.02, -0.24, 0.24]] as const) s.repeat(16, (i, a) => { const e = 0.25 + ((i * 5) % 9) / 8; petal(s, leaf('#41702f'), r * 0.62, r * 0.36, [x + Math.cos(a * 3) * r * 0.35, r * 0.75 * e, z + Math.sin(a * 3) * r * 0.35], [1.35 - e * 0.8, Math.PI / 2 - a * 3, 0]); }); s.repeat(15, (i, a) => s.ball(0.027, tone('#a81f45', 0, 0.25, 0.15), { at: [Math.cos(a * 2.6) * (0.22 + (i % 4) * 0.06), 0.2 + ((i * 7) % 6) * 0.05, Math.sin(a * 2.6) * (0.22 + (i % 3) * 0.07)] }, 7)); s.tube([[0, 0, 0], [0.03, 0.2, 0.02], [0.1, 0.4, 0.06]], 0.018, TONE.bark, 5); },
  lotus: (s) => { for (const [x, z, r] of [[0.32, 0.12, 0.3], [-0.3, 0.2, 0.26], [0.02, -0.36, 0.28]] as const) s.lathe([[0.01, 0.025], [r * 0.6, 0.012], [r, 0.035], [r, 0.03], [0.01, 0.015]], leaf('#3f7a46', 0.25), { at: [x, 0, z] }, 20); for (const [n, l, tilt] of [[9, 0.2, 1.1], [7, 0.17, 0.7], [5, 0.13, 0.35]] as const) s.repeat(n, (_, a) => petal(s, tone('#f3aecb', 0, 0.55, 0.12), l, 0.09, [Math.sin(a + n) * 0.03, 0.09, Math.cos(a + n) * 0.03], [tilt, a + n, 0])); s.ball(0.04, tone('#e8c04a', 0, 0.6), { at: [0, 0.13, 0] }, 9); },
  aquaticHerb: (s) => { blades(s, leaf('#2f8a66', 0.25), 13, 1.05, 0.022, 0.4); s.repeat(5, (_, a) => petal(s, tone('#7fe0c0', 0, 0.4, 0.1, 0.25), 0.09, 0.05, [Math.cos(a) * 0.06, 1, Math.sin(a) * 0.06], [0.9, a, 0])); },
  shell: (s) => { for (const [x, z, k] of [[0, 0, 1], [0.2, 0.1, 0.7], [-0.14, 0.16, 0.55]] as const) s.lathe([[0, 0.055], [0.05, 0.05], [0.09, 0.018], [0.085, 0]].map(([r, y]) => [r! * k, y! * k] as const), tone(k > 0.9 ? '#ead6c4' : '#d8b3a4', 0.05, 0.3, 0.25), { at: [x, 0.01, z], turn: [0.25, x * 20, 0] }, 11); },
  sand: (s) => { s.lathe([[0.75, -0.06], [0.55, 0.06], [0.3, 0.19], [0.12, 0.25], [0, 0.265]], tone('#d9c08c', 0, 1, 0.25), { scale: [1, 1, 0.85] }, 26).lathe([[0.34, -0.03], [0.2, 0.09], [0, 0.13]], tone('#d2b780', 0, 1, 0.25), { at: [0.6, 0, 0.3] }, 18); },
  clay: (s) => { s.lump(0.5, tone('#94623f', 0, 0.55, 0.3), { at: [0, 0.05, 0], scale: [1.35, 0.5, 1.05] }, 0.35, 4).lump(0.26, tone('#8a5a3b', 0, 0.5, 0.3), { at: [0.58, 0.02, 0.22], scale: [1.2, 0.6, 1] }, 0.35, 3).lump(0.2, tone('#9d6b48', 0, 0.55, 0.3), { at: [-0.5, 0.02, -0.28], scale: [1.2, 0.6, 1] }, 0.35, 2); },
  coal: vein(TONE.coal, 20), iron: vein(tone('#a4552f', 0.35, 0.5, 0.35), 18), mapOre: vein(tone('#4b9a8c', 0.4, 0.25, 0.3, 0.08), 14, 0.7),
  silver: vein(tone('#cfd8de', 0.92, 0.24, 0.15), 17), gold: vein(tone('#e0a632', 0.95, 0.24, 0.15), 15), mithril: vein(tone('#8cc6ee', 0.8, 0.16, 0.12, 0.2), 15, 0.9),
  orichalcum: vein(tone('#d2562a', 0.9, 0.25, 0.2, 0.1), 17, 0.95), adamantite: (s) => { boulder(s, 1, tone('#2f2a38', 0.2, 0.5, 0.4)); s.repeat(13, (i, a) => s.crystal(0.1 + (i % 3) * 0.03, 0.42 + (i % 4) * 0.12, tone('#6a45bd', 0.7, 0.15, 0.15, 0.35), { at: [Math.cos(a * 2.3) * 0.7, 0.3 + (i % 5) * 0.12, Math.sin(a * 2.3) * 0.62], turn: [Math.sin(a * 2.3) * 0.9, 0, -Math.cos(a * 2.3) * 0.9] })); },
  crystal: crystals(tone('#9adcf0', 0.1, 0.08, 0.1, 0.18), 9, 1), obsidian: crystals(tone('#17131d', 0.35, 0.06, 0.2), 11, 0.95, tone('#3a3336', 0, 0.8, 0.4)), northernIce: crystals(tone('#c6ecfb', 0.05, 0.06, 0.1, 0.14), 10, 1.15, tone('#c9d8e2', 0, 0.6, 0.15)),
  spiritStone: crystals(tone('#7de6cf', 0.05, 0.1, 0.1, 0.5), 7, 0.62), fireCrystal: crystals(tone('#ff6226', 0.05, 0.12, 0.15, 1.1), 8, 0.8, tone('#2f2725', 0, 0.9, 0.4)), divineCrystal: crystals(tone('#fff0bd', 0.1, 0.06, 0.05, 0.8), 8, 0.95, tone('#d8d2c4', 0, 0.7, 0.2)),
  jade: vein(tone('#58b083', 0.05, 0.14, 0.2, 0.08), 13, 0.7),
  ancientBone: (s) => { boulder(s, 0.6, tone('#6b6355', 0, 0.95, 0.4)); for (let i = 0; i < 6; i++) for (const k of [-1, 1]) s.tube([[0, 0.3, -0.9 + i * 0.36], [k * 0.45, 0.85 - Math.abs(i - 2.5) * 0.08, -0.9 + i * 0.36], [k * 0.68, 0.35, -0.85 + i * 0.36], [k * 0.55, -0.1, -0.8 + i * 0.36]], 0.055, TONE.bone, 7, undefined, 0.5); s.tube([[0, 0.35, -1.2], [0, 0.42, 0], [0, 0.3, 1.2]], 0.1, TONE.bone, 8, undefined, 0.6).lump(0.3, TONE.bone, { at: [0, 0.35, 1.4], scale: [0.85, 0.8, 1.35] }, 0.35, 3); },
  stump: (s) => { s.lathe([[0.52, -0.15], [0.42, 0.04], [0.36, 0.2], [0.35, 0.36], [0.3, 0.375]], TONE.bark, {}, 13).lathe([[0.315, 0.36], [0.31, 0.375], [0.2, 0.38], [0, 0.385]], TONE.pale, {}, 16); for (const r of [0.09, 0.17, 0.25]) s.ring(r, 0.006, TONE.wood, { at: [0, 0.38, 0], turn: [Math.PI / 2, 0, 0] }); s.repeat(5, (_, a) => s.tube([[Math.cos(a) * 0.3, 0.1, Math.sin(a) * 0.3], [Math.cos(a) * 0.55, 0.02, Math.sin(a) * 0.55], [Math.cos(a) * 0.78, -0.1, Math.sin(a) * 0.78]], 0.09, TONE.bark, 6, undefined, 0.3)); },
  rubble: (s) => { s.repeat(9, (i, a) => { const [r, d] = [0.1 + ((i * 7) % 5) * 0.028, 0.14 + ((i * 11) % 7) * 0.075]; s.lump(r, TONE.stone, { at: [Math.cos(a * 2.4) * d, r * 0.3, Math.sin(a * 2.4) * d], scale: [1.2, 0.7, 1] }, 0.6, 2).flat(); }); },
  pit: (s) => { s.lathe([[0.62, 0.0], [0.52, 0.05], [0.38, 0.02], [0.2, 0.005], [0, 0.0]], tone('#8c7353', 0, 1, 0.35), {}, 22); },
};

const cache = new Map<string, BufferGeometry>();
export const drawnNodes = Object.keys(DRAW) as (NodeId | RemainsId)[];
export function nodeGeometry(kind: NodeId | RemainsId): BufferGeometry {
  let g = cache.get(kind);
  if (!g) {
    const s = new Sculptor();
    DRAW[kind]!(s);
    cache.set(kind, (g = s.build()));
  }
  return g;
}
/** What is left where something was harvested. */
export const remainsOf = (kind: NodeId): RemainsId | null =>
  kind === 'smallTree' || kind === 'tree' || kind === 'ancientTree' ? 'stump' : kind === 'sand' || kind === 'clay' ? 'pit' : kind === 'bamboo' ? null : ['smallRock', 'largeRock', 'coal', 'iron', 'mapOre', 'silver', 'gold', 'mithril', 'orichalcum', 'adamantite', 'jade', 'ancientBone', 'crystal', 'obsidian', 'northernIce', 'fireCrystal', 'spiritStone', 'divineCrystal'].includes(kind) ? 'rubble' : null;
