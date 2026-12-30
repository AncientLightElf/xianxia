import {
  BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, Euler, ExtrudeGeometry, IcosahedronGeometry, LatheGeometry, Matrix4, MeshStandardMaterial,
  Quaternion, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3, type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm, noise2 } from '../shared/math';

/** A painted surface: colour with grain, metalness, roughness and inner light. */
export interface Tone { color: Color; metal: number; rough: number; glow: number; /** Strength of the mottling. */ grain: number }
export const tone = (hex: string, metal = 0, rough = 0.8, grain = 0.18, glow = 0): Tone => ({ color: new Color(hex), metal, rough, glow, grain });

export const TONE = {
  bark: tone('#4a3626', 0, 0.95, 0.5), wood: tone('#7a5a3a', 0, 0.8, 0.35), pale: tone('#b08f62', 0, 0.75, 0.3), dark: tone('#33241b', 0, 0.7, 0.3), leather: tone('#5b3a22', 0, 0.75, 0.3), cord: tone('#a3905f', 0, 0.95, 0.4),
  stone: tone('#77736c', 0, 0.95, 0.45), flint: tone('#3d4148', 0.05, 0.4, 0.3), coal: tone('#17171a', 0.1, 0.45, 0.6), bone: tone('#d9cdb0', 0, 0.6, 0.2), leaf: tone('#4f7a2f', 0, 0.8, 0.4), brass: tone('#b98a3e', 0.9, 0.35, 0.1), gold: tone('#d9a441', 0.95, 0.25, 0.08), steel: tone('#a9b0b6', 0.9, 0.35, 0.12),
} as const;

export type V3 = readonly [x: number, y: number, z: number];
interface Placement { at?: V3; turn?: V3; scale?: number | V3 }

/** Collects painted shapes into one geometry with per-vertex material values, so every small object shares one draw state. */
export class Sculptor {
  private readonly parts: BufferGeometry[] = [];
  private seed = 1;

  add(source: BufferGeometry, t: Tone, p: Placement = {}): this {
    const g = source.index ? source.toNonIndexed() : source;
    if (source !== g) source.dispose();
    g.deleteAttribute('uv');
    const s = typeof p.scale === 'number' ? [p.scale, p.scale, p.scale] as const : p.scale ?? [1, 1, 1];
    g.applyMatrix4(new Matrix4().compose(new Vector3(...(p.at ?? [0, 0, 0])), new Quaternion().setFromEuler(new Euler(...(p.turn ?? [0, 0, 0]), 'YXZ')), new Vector3(...s)));
    const position = g.getAttribute('position');
    const color = new Float32Array(position.count * 3);
    const surface = new Float32Array(position.count * 3);
    const at = this.seed++ * 17.3;
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      const shade = 1 + t.grain * (0.7 * noise2(x * 23 + at, y * 23 + z * 19, 5) + 0.5 * noise2(x * 71 + z * 43, y * 67 + at, 6));
      color.set([t.color.r * shade, t.color.g * shade, t.color.b * shade], i * 3);
      surface.set([t.metal, t.rough, t.glow], i * 3);
    }
    g.setAttribute('color', new BufferAttribute(color, 3));
    g.setAttribute('surface', new BufferAttribute(surface, 3));
    this.parts.push(g);
    return this;
  }

  box(w: number, h: number, d: number, t: Tone, p?: Placement): this {
    return this.add(chamfered(w, h, d), t, p);
  }

  /** Tapered rod along +Y. */
  rod(r0: number, r1: number, length: number, t: Tone, p?: Placement, sides = 9): this {
    return this.add(new CylinderGeometry(r1, r0, length, sides, 3), t, p);
  }

  ball(r: number, t: Tone, p?: Placement, detail = 12): this {
    return this.add(new SphereGeometry(r, detail, Math.ceil(detail * 0.7)), t, p);
  }

  ring(r: number, tube: number, t: Tone, p?: Placement): this {
    return this.add(new TorusGeometry(r, tube, 7, 20), t, p);
  }

  cone(r: number, h: number, t: Tone, p?: Placement, sides = 9): this {
    return this.add(new ConeGeometry(r, h, sides), t, p);
  }

  /** Turned profile: radius and height pairs from bottom to top. */
  lathe(profile: readonly (readonly [r: number, y: number])[], t: Tone, p?: Placement, sides = 18): this {
    return this.add(new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), sides), t, p);
  }

  tube(points: readonly V3[], r: number, t: Tone, sides = 7, p?: Placement, taper = 1): this {
    const curve = new CatmullRomCurve3(points.map((q) => new Vector3(...q)));
    const segments = points.length * 5;
    const g = new TubeGeometry(curve, segments, r, sides);
    if (taper !== 1) {
      const position = g.getAttribute('position');
      const centre = new Vector3();
      const v = new Vector3();
      for (let j = 0; j <= segments; j++) {
        curve.getPointAt(j / segments, centre);
        const k = 1 + (taper - 1) * (j / segments);
        for (let i = 0; i <= sides; i++) {
          const at = j * (sides + 1) + i;
          v.fromBufferAttribute(position, at).sub(centre).multiplyScalar(k).add(centre);
          position.setXYZ(at, v.x, v.y, v.z);
        }
      }
      g.computeVertexNormals();
    }
    return this.add(g, t, p);
  }

  /** Flat outline in XY, thick along Z with bevelled edges. */
  plate(outline: readonly (readonly [x: number, y: number])[], depth: number, t: Tone, p?: Placement, bevel = depth * 0.45): this {
    const shape = new Shape(outline.map(([x, y]) => new Vector2(x, y)));
    const g = new ExtrudeGeometry(shape, { depth: Math.max(1e-4, depth - 2 * bevel), bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 6 });
    return this.add(g.translate(0, 0, -(depth - 2 * bevel) / 2), t, p);
  }

  /** Natural lump of rock, clay or meat. */
  lump(r: number, t: Tone, p?: Placement, rough = 0.35, detail = 2): this {
    const g = new IcosahedronGeometry(r, detail);
    const position = g.getAttribute('position');
    const at = this.seed * 7.7;
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i) / r, position.getY(i) / r, position.getZ(i) / r];
      const k = 1 + rough * fbm(x * 1.6 + at, y * 1.6 + z * 2.1, 3, 21);
      position.setXYZ(i, x * r * k, y * r * k, z * r * k);
    }
    g.computeVertexNormals();
    return this.add(g, t, p);
  }

  /** Six-sided crystal standing on the origin. */
  crystal(r: number, h: number, t: Tone, p?: Placement): this {
    return this.add(new LatheGeometry([new Vector2(r * 0.72, 0), new Vector2(r, h * 0.12), new Vector2(r * 0.86, h * 0.72), new Vector2(0, h)], 6).toNonIndexed(), t, p).flat();
  }

  /** Gives the last part hard facets. */
  flat(): this {
    this.parts[this.parts.length - 1]!.computeVertexNormals();
    return this;
  }

  repeat(n: number, each: (i: number, angle: number) => void): this {
    for (let i = 0; i < n; i++) each(i, (i / n) * Math.PI * 2);
    return this;
  }

  build(): BufferGeometry {
    const g = mergeGeometries(this.parts)!;
    for (const p of this.parts) p.dispose();
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

function chamfered(w: number, h: number, d: number): BufferGeometry {
  const b = Math.min(w, h, d) * 0.12;
  const g = new BoxGeometry(w, h, d, 3, 3, 3);
  const position = g.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const v = [position.getX(i), position.getY(i), position.getZ(i)] as [number, number, number];
    const half = [w / 2, h / 2, d / 2] as const;
    // Rows of the subdivided box slide to the edges and corners sink in, which catches light like worn stock.
    const outer = v.map((c, k) => Math.abs(c) > half[k]! * 0.9);
    const edges = outer.filter(Boolean).length;
    const next = v.map((c, k) => (outer[k] ? Math.sign(c) * (half[k]! - (edges > 1 ? b * 0.5 : 0)) : Math.sign(c) * (half[k]! - b)));
    position.setXYZ(i, next[0]!, next[1]!, next[2]!);
  }
  const flat = g.toNonIndexed();
  g.dispose();
  flat.computeVertexNormals();
  return flat;
}

/** Shared material of everything made by a Sculptor; also works on instanced meshes, tinted per instance. */
export function createItemMaterial(environment: Texture): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, envMap: environment, envMapIntensity: 1 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 surface;\nvarying vec3 vSurface;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = surface;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurface;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurface.y;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurface.x;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vSurface.z;');
  };
  m.customProgramCacheKey = () => 'item';
  return m;
}
