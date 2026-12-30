import { lerp } from './math';

export type Point = readonly [x: number, z: number, y?: number];

export interface Pad { x: number; z: number; r: number; h: number; falloff: number }
export interface Peak { x: number; z: number; r: number; h: number }

export const CREATURES = {
  frostWolf: { level: 48, flying: false }, cloudLion: { level: 36, flying: false }, valleySpirit: { level: 18, flying: false }, steleTortoise: { level: 30, flying: false },
  lavaGolem: { level: 62, flying: false }, tombKing: { level: 70, flying: false }, celestialArbiter: { level: 80, flying: false },
  mountainApe: { level: 55, flying: false }, kilnTitan: { level: 66, flying: false }, furnaceWarden: { level: 72, flying: false }, oathGuardian: { level: 58, flying: false },
  jadeMonitor: { level: 40, flying: false }, rootFiend: { level: 44, flying: false }, briarMatriarch: { level: 78, flying: false }, crimsonConstruct: { level: 74, flying: false }, skyBeast: { level: 60, flying: false }, thunderSaint: { level: 95, flying: false },
  frostPup: { level: 6, flying: false }, spiritCrane: { level: 8, flying: false }, flameLizard: { level: 10, flying: false }, talismanGolem: { level: 12, flying: false },
  flameDragon: { level: 88, flying: true }, stormDragon: { level: 92, flying: true }, voidRoc: { level: 75, flying: true },
} as const;
export type CreatureId = keyof typeof CREATURES;

export type StructureKind =
  | 'pavilion' | 'hall' | 'pagoda' | 'gate' | 'bridge' | 'dock' | 'plaza' | 'stoneLantern' | 'golem' | 'boat' | 'isle' | 'langya' | 'creature';

export interface Structure {
  kind: StructureKind;
  x: number;
  /** Absolute elevation, or null to rest on the terrain. */
  y: number | null;
  z: number;
  rot: number;
  /** Footprint: width along local X, depth along local Z. */
  w: number;
  d: number;
  /** Kind specific: roof sides for pavilions, tiers for halls/pagodas, rise for bridges, seed for floating isles, height in metres for creatures. */
  n: number;
  creature?: CreatureId;
}

export interface Landmark { id: string; x: number; z: number; r: number }

export const LAKE = { rx: 112, rz: 85 } as const;
export const MESA = { x: 150, z: -170, top: 46, base: 96, h: 58 } as const;
/** Unit vector from the mesa centre toward the waterfall lip. */
export const FALL_DIR = [-Math.SQRT1_2, Math.SQRT1_2] as const;

export const SPAWN = { x: -34, z: 80, y: 1.3, yaw: Math.PI * 0.94 } as const;

export const RIVERS: readonly { width: number; depth: number; valley: number; points: readonly Point[] }[] = [
  { width: 7, depth: 2.4, valley: 14, points: [[108, -128], [100, -112], [93, -92], [83, -68], [70, -44]] },
  {
    width: 9, depth: 2.8, valley: 42,
    points: [[78, 44], [112, 68], [150, 92], [185, 122], [212, 168], [240, 220], [292, 272], [352, 332], [430, 420], [520, 510], [720, 640], [930, 800], [1180, 930], [1440, 1010]],
  },
];

const VALLEY_PADS: readonly Pad[] = [
  { x: 15, z: -128, r: 35, h: 4.4, falloff: 14 },
  { x: -66, z: 95, r: 8, h: 3.1, falloff: 9 },
  { x: -184, z: 38, r: 9, h: 9, falloff: 12 },
  { x: 126, z: 24, r: 5, h: 1.4, falloff: 8 },
];

/** Hand-placed karst towers that frame the valley; more are scattered procedurally on the rim. */
export const PEAKS: readonly Peak[] = [
  { x: -48, z: -232, h: 104, r: 52 }, { x: 26, z: -268, h: 138, r: 60 }, { x: -122, z: -206, h: 88, r: 46 },
  { x: 92, z: -300, h: 150, r: 62 }, { x: 262, z: -158, h: 118, r: 58 }, { x: 250, z: -262, h: 150, r: 66 },
  { x: -236, z: -128, h: 104, r: 54 }, { x: -262, z: -22, h: 118, r: 56 }, { x: 244, z: 6, h: 96, r: 50 },
  { x: -236, z: 142, h: 92, r: 52 }, { x: -120, z: 224, h: 84, r: 50 }, { x: 18, z: 236, h: 98, r: 54 },
  { x: 118, z: 236, h: 78, r: 44 }, { x: -20, z: -330, h: 165, r: 70 }, { x: -190, z: -290, h: 140, r: 66 },
  { x: 196, z: -330, h: 160, r: 64 },
];

const bridge = (a: Point, b: Point, rise: number, width: number): Structure => ({
  kind: 'bridge',
  x: (a[0] + b[0]) / 2,
  z: (a[1] + b[1]) / 2,
  y: ((a[2] ?? 0) + (b[2] ?? 0)) / 2,
  rot: Math.atan2(-(b[1] - a[1]), b[0] - a[0]),
  w: Math.hypot(b[0] - a[0], b[1] - a[1]),
  d: width,
  n: rise,
});

const B1: readonly [Point, Point] = [[81.5, -99.5, 3], [106.5, -90.5, 3]];
const B2: readonly [Point, Point] = [[156.8, 81, 2.8], [143, 103, 2.8]];

const spiral: Point[] = Array.from({ length: 15 }, (_, i) => {
  const t = i / 14;
  const a = ((104 - 270 * t) * Math.PI) / 180;
  const r = lerp(91, 41, t);
  return [MESA.x + Math.cos(a) * r, MESA.z + Math.sin(a) * r, lerp(5, MESA.h, t)];
});

export const PATHS: readonly (readonly Point[])[] = [
  [[-34, 97, 1.3], [-34, 104, 1.8], [-34, 112]],
  [B2[1], [122, 124], [84, 130], [44, 128], [0, 116], [-34, 112], [-62, 113], [-108, 96], [-148, 64], [-162, 20], [-142, -34], [-106, -86], [-62, -116], [-24, -124], [12, -120, 4.4], [48, -114], B1[0]],
  [[-62, 113], [-66, 104, 3.1]],
  [[-150, 60], [-170, 44], [-178, 40, 9]],
  [B1[1], ...spiral],
  [[128, -80], [152, -38], [148, 0], [140, 24], [152, 54], B2[0]],
  [[140, 24], [126, 24, 1.4]],
];

/** Long-distance roads. Unlike valley paths they also carve passes through the mountains. */
export const ROADS: readonly (readonly Point[])[] = [
  [[122, 124], [140, 160], [165, 205], [200, 262], [256, 318], [318, 380], [392, 462], [480, 560], [700, 740], [960, 920], [1220, 1130], [1400, 1290], [1520, 1327], [1560, 1324]],
  [[-162, 20], [-196, 12], [-236, 36], [-272, 66], [-330, 70], [-430, 60], [-560, 40], [-800, -80], [-1200, -260], [-1600, -600], [-1950, -1000], [-2080, -1300], [-2100, -1376]],
  [[-106, -86], [-150, -130], [-176, -190], [-130, -262], [-100, -340], [-110, -440], [-90, -560], [0, -800], [120, -1300], [60, -1900], [240, -2360], [300, -2586]],
  [[480, 560], [456, 566], [436, 580], [430, 594, 46]],
  [[-1200, -260], [-1700, 200], [-2300, 620], [-2720, 860], [-2800, 910]],
  [[700, 740], [500, 1200], [120, 1700], [-250, 2300], [-490, 2900], [-520, 3010], [-570, 3024], [-600, 3018]],
  [[1560, 1324], [1660, 1330], [2100, 1270], [2700, 1000], [3300, 800], [3860, 640], [3900, 630]],
  [[300, -2586], [380, -2560], [900, -2500], [1700, -2300], [2600, -2050], [3300, -1790], [3400, -1776]],
];

/** Lakes outside the valley; more appear procedurally. */
export const LAKES: readonly { x: number; z: number; rx: number; rz: number }[] = [
  { x: 1640, z: 1050, rx: 290, rz: 215 },
  { x: 3520, z: -1960, rx: 260, rz: 170 },
];

const at = (kind: StructureKind, x: number, z: number, rot: number, w: number, d: number, n: number, y: number | null = null): Structure =>
  ({ kind, x, y, z, rot, w, d, n });

const GATE_ROT = Math.atan2(0.86, -0.42);
const beside = (cx: number, cz: number, rot: number, side: number, ahead: number): [number, number] => [
  cx + Math.cos(rot) * side + Math.sin(rot) * ahead,
  cz - Math.sin(rot) * side + Math.cos(rot) * ahead,
];
const golem = (side: number): Structure => {
  const [x, z] = beside(-62, -116, GATE_ROT, side, -4);
  return at('golem', x, z, GATE_ROT + Math.PI, 3, 3, 0);
};

/** `y` is only given for flying creatures. */
const creature = (id: CreatureId, x: number, z: number, rot: number, height: number, girth: number, y: number | null = null): Structure => ({ ...at('creature', x, z, rot, girth, girth, height, y), creature: id });

const VALLEY: readonly Structure[] = [
  at('dock', -34, 80, 0, 4.2, 34, 0, 1.3),
  at('pavilion', -66, 93, Math.PI * 0.85, 9, 9, 6),
  at('plaza', 15, -121, 0, 30, 22, 0),
  at('hall', 15, -147, 0, 22, 13, 2),
  at('hall', -13, -132, Math.PI / 2, 13, 9, 1),
  at('hall', 43, -132, -Math.PI / 2, 13, 9, 1),
  at('gate', -62, -116, GATE_ROT, 10, 2, 0),
  golem(-7.5),
  golem(7.5),
  bridge(B1[0], B1[1], 2.6, 4.4),
  bridge(B2[0], B2[1], 2.4, 4),
  at('pagoda', 154, -174, 0.2, 17, 17, 7),
  at('dock', 114, 24, Math.PI / 2, 3.2, 22, 0, 1.4),
  at('pavilion', 100, 24, Math.PI / 2, 8.4, 8.4, 4, 1.4),
  at('pavilion', -184, 38, 1.9, 7.6, 7.6, 8),
  creature('steleTortoise', -17, 105, 2.6, 3.6, 5),
  creature('cloudLion', 38, -110, 0.5, 3.4, 4),
  creature('valleySpirit', -174, 27, 0.9, 3.2, 3),
  creature('stormDragon', 150, -170, -0.7, 42, 0, 134),
  creature('frostPup', -57, 101, 2.4, 1.1, 1), creature('spiritCrane', 129, 28, -2.2, 1.7, 0.8),
  creature('flameLizard', 34, -112, -0.3, 1, 1.2), creature('talismanGolem', -5, -109, 0.3, 2.1, 1.3),
  at('boat', 10, 8, 0.7, 2, 6.4, 0, 0),
  at('boat', -28.5, 71, 0.12, 2, 6.4, 0, 0),
  ...([[-1, 107], [-90, 104], [-156, 40], [-124, -62], [66, -104], [150, -30], [143, 12], [102, 128], [1, -108], [29, -108], [1, -133], [29, -133], [138, -150], [168, -150]] as const)
    .map(([x, z]) => at('stoneLantern', x, z, 0, 0.8, 0.8, 0)),
];

/** Remote sites reuse the valley's building kit; `x, z` is the pad centre. */
interface Site { pad: Pad; structures: readonly Structure[] }

const lanterns = (x: number, z: number, spots: readonly (readonly [number, number])[]): Structure[] =>
  spots.map(([dx, dz]) => at('stoneLantern', x + dx, z + dz, 0, 0.8, 0.8, 0));

const settlement = (x: number, z: number, h: number): Site => ({
  pad: { x, z, r: 44, h, falloff: 70 },
  structures: [
    at('plaza', x, z + 7, 0, 30, 22, 0), at('hall', x, z - 19, 0, 22, 13, 2),
    at('hall', x - 28, z - 4, Math.PI / 2, 13, 9, 1), at('hall', x + 28, z - 4, -Math.PI / 2, 13, 9, 1),
    at('pavilion', x - 24, z + 27, Math.PI * 0.75, 7.6, 7.6, 6),
    ...lanterns(x, z, [[-14, 20], [14, 20], [-14, -5], [14, -5]]),
  ],
});
const temple = (x: number, z: number, h: number): Site => ({
  pad: { x, z, r: 36, h, falloff: 80 },
  structures: [at('pagoda', x, z, 0, 17, 17, 7), at('gate', x, z + 30, 0, 10, 2, 0), at('golem', x - 8, z + 27, 0, 3, 3, 0), at('golem', x + 8, z + 27, 0, 3, 3, 0), ...lanterns(x, z, [[-13, 12], [13, 12]])],
});
const shrine = (x: number, z: number, h: number): Site => ({
  pad: { x, z, r: 16, h, falloff: 60 },
  structures: [at('pavilion', x, z, 0, 8.4, 8.4, 8), ...lanterns(x, z, [[-7, 6], [7, 6]])],
});

/** The scanned tower stands on its own terrace beside the south road, entrance to the north. */
const LANGYA = { x: 430, z: 652, h: 46 } as const;
const langya: Site = {
  pad: { x: LANGYA.x, z: LANGYA.z, r: 70, h: LANGYA.h, falloff: 60 },
  structures: [
    at('langya', LANGYA.x, LANGYA.z, Math.PI, 64, 112, 0), creature('celestialArbiter', LANGYA.x + 11, LANGYA.z - 9, Math.PI, 4.6, 2.6),
    creature('oathGuardian', LANGYA.x - 12, LANGYA.z - 54, Math.PI, 3.4, 2),
    ...lanterns(LANGYA.x, LANGYA.z, [[-8, -62], [8, -62]]),
  ],
};
/** Hillside behind the terraces of Langya Pavilion: heights above the pad from north to south, between a wall in the west and a slope in the east. */
export const LANGYA_HILL = {
  x: [446, 451, 463, 506],
  profile: [[634, 0], [644, 4.9], [651, 5.1], [656, 7], [665, 7.3], [669, 11.6], [701, 11.6], [728, 0]],
} as const;
const inhabited = (site: Site, ...residents: Structure[]): Site => ({ ...site, structures: [...site.structures, ...residents] });

export const SITES: readonly Site[] = [
  langya,
  inhabited(settlement(1560, 1310, 3), creature('mountainApe', 1583, 1332, -0.7, 4.4, 4)),
  inhabited(settlement(300, -2600, 60), creature('frostWolf', 323, -2578, -0.7, 4.2, 6), creature('skyBeast', 274, -2590, 0.6, 3, 4.4)),
  inhabited(settlement(-600, 3000, 40), creature('cloudLion', -622, 3021, 0.7, 3.8, 4.4), creature('jadeMonitor', -574, 3022, -0.7, 2.6, 4.6)),
  inhabited(settlement(3900, 616, 40), creature('voidRoc', 3900, 590, 0.4, 13, 0, 78), creature('crimsonConstruct', 3924, 640, -0.7, 4.8, 3)),
  inhabited(temple(-2100, -1400, 78), creature('lavaGolem', -2080, -1382, 0.4, 7, 5.6), creature('kilnTitan', -2121, -1383, -0.4, 5.6, 5), creature('furnaceWarden', -2118, -1414, -0.9, 5, 4), creature('flameDragon', -2100, -1400, 0.3, 36, 0, 132)),
  inhabited(temple(3400, -1800, 16), creature('valleySpirit', 3420, -1782, 0.5, 4, 3.6), creature('briarMatriarch', 3379, -1783, -0.4, 6.4, 4.4), creature('thunderSaint', 3421, -1812, 0.9, 6.2, 4.6), creature('stormDragon', 3400, -1800, 0.2, 32, 0, 70)),
  inhabited(shrine(-2800, 900, 36), creature('tombKing', -2789, 893, -0.4, 4.4, 2.6), creature('rootFiend', -2811, 893, 0.4, 5, 4)),
];

/** Floating immortal isles, reachable by sword: x, z, elevation of the meadow on top, radius. */
const ISLES: readonly (readonly [number, number, number, number])[] = [
  [-6, -250, 182, 26], [84, -330, 244, 22], [236, -70, 178, 24], [-190, -170, 160, 17],
  [430, 640, 178, 34], [620, 560, 214, 22], [-690, -300, 190, 30], [-860, -160, 236, 20], [1220, 980, 182, 28], [1700, 620, 218, 36],
  [60, -1080, 205, 32], [170, -980, 240, 18], [420, -2820, 262, 38], [150, -2480, 214, 24], [760, -2720, 238, 26],
  [-1960, -1180, 236, 34], [-2260, -1560, 268, 28], [-2520, -1240, 300, 22], [-2640, 760, 220, 32], [-2960, 1080, 254, 24],
  [-420, 2860, 176, 34], [-800, 3180, 216, 30], [-240, 2560, 150, 20], [3740, 460, 180, 34], [4060, 820, 214, 26],
  [3240, -1980, 172, 36], [3600, -1640, 208, 28], [3080, -1660, 190, 20],
];

export const PADS: readonly Pad[] = [...VALLEY_PADS, ...SITES.map((s) => s.pad)];
export const STRUCTURES: readonly Structure[] = [...VALLEY, ...SITES.flatMap((s) => s.structures), ...ISLES.map(([x, z, y, r], i) => at('isle', x, z, i * 1.7, r * 2, r * 2, i + 1, y))];

export const LANDMARKS: readonly Landmark[] = [
  { id: 'dock', x: -34, z: 80, r: 18 },
  { id: 'pavilion', x: -66, z: 93, r: 12 },
  { id: 'bamboo', x: -184, z: 38, r: 16 },
  { id: 'village', x: 15, z: -122, r: 28 },
  { id: 'falls', x: 94, z: -95, r: 16 },
  { id: 'pagoda', x: 152, z: -170, r: 28 },
  { id: 'lotus', x: 100, z: 24, r: 14 },
  { id: 'fishers', x: 1560, z: 1310, r: 40 },
  { id: 'northTemple', x: 300, z: -2600, r: 40 },
  { id: 'southCity', x: -600, z: 3000, r: 40 },
  { id: 'eastGate', x: 3900, z: 616, r: 40 },
  { id: 'skyPagoda', x: -2100, z: -1400, r: 34 },
  { id: 'seaPagoda', x: 3400, z: -1800, r: 34 },
  { id: 'langya', x: 430, z: 652, r: 62 },
  { id: 'westShrine', x: -2800, z: 900, r: 20 },
];

export const BAMBOO_GROVE = { x: -168, z: 48, r: 66 } as const;

/** Uniform Catmull-Rom resampling at roughly `step` metres. Missing elevations come back as NaN. */
export function samplePolyline(points: readonly Point[], step: number): { x: number; z: number; y: number }[] {
  const out: { x: number; z: number; y: number }[] = [];
  const cr = (a: number, b: number, c: number, d: number, t: number): number =>
    0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p0 = points[i - 1] ?? p1;
    const p3 = points[i + 2] ?? p2;
    const n = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      const y1 = p1[2];
      const y2 = p2[2];
      const y = y1 !== undefined && y2 !== undefined ? lerp(y1, y2, t) : t < 1e-6 && y1 !== undefined ? y1 : t > 1 - 1e-6 && y2 !== undefined ? y2 : NaN;
      out.push({ x: cr(p0[0], p1[0], p2[0], p3[0], t), z: cr(p0[1], p1[1], p2[1], p3[1], t), y });
    }
  }
  return out;
}
