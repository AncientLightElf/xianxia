import { BufferAttribute, BufferGeometry, Color, Matrix4, Vector3 } from 'three';

/** Layers of architecture.webp. */
export const Layer = { Plaster: 0, Tile: 1, Timber: 2, Stone: 3, Window: 4 } as const;

export interface Surface { layer: number; color: Color; glow: number; /** Metres covered by one texture repeat. */ tile: number }

const surface = (layer: number, color: string, tile: number, glow = 0): Surface => ({ layer, color: new Color(color), glow, tile });

export const MAT = {
  roof: surface(Layer.Tile, '#8d8a86', 1.7),
  ridge: surface(Layer.Plaster, '#55504e', 2),
  eave: surface(Layer.Timber, '#7c4a2c', 2),
  timber: surface(Layer.Timber, '#8a4f33', 1.6),
  timberDark: surface(Layer.Timber, '#4d2f22', 1.6),
  lacquer: surface(Layer.Timber, '#a8392b', 2.4),
  deck: surface(Layer.Timber, '#a5856a', 1.4),
  stone: surface(Layer.Stone, '#b9b2ac', 2.4),
  paving: surface(Layer.Stone, '#a59d95', 3),
  carved: surface(Layer.Plaster, '#b5aea8', 2),
  plaster: surface(Layer.Plaster, '#d9c9b4', 3),
  gold: surface(Layer.Plaster, '#d6a24c', 2, 0.12),
  window: surface(Layer.Window, '#ffffff', 1, 0.85),
  lantern: surface(Layer.Plaster, '#ffae57', 1, 2.1),
  cliff: surface(Layer.Plaster, '#8f7a60', 6),
  moss: surface(Layer.Plaster, '#55682f', 5),
} satisfies Record<string, Surface>;

type P3 = readonly [number, number, number];

/** Accumulates textured primitives into a single indexed geometry. */
export class Builder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  private readonly surface: number[] = [];
  private readonly index: number[] = [];
  /** Lantern flames in local space, for halo sprites. */
  readonly flames: Vector3[] = [];
  readonly matrix = new Matrix4();
  private readonly v = new Vector3();

  constructor(readonly fine: boolean) {}

  within(m: Matrix4, fn: () => void): void {
    const saved = this.matrix.clone();
    this.matrix.multiply(m);
    fn();
    this.matrix.copy(saved);
  }

  rotated(angle: number, fn: () => void): void {
    this.within(new Matrix4().makeRotationY(angle), fn);
  }

  moved(x: number, y: number, z: number, fn: () => void): void {
    this.within(new Matrix4().makeTranslation(x, y, z), fn);
  }

  private vertex(p: P3, n: Vector3, u: number, v: number, m: Surface, shade = 1): number {
    this.v.set(...p).applyMatrix4(this.matrix);
    this.position.push(this.v.x, this.v.y, this.v.z);
    this.v.copy(n).transformDirection(this.matrix);
    this.normal.push(this.v.x, this.v.y, this.v.z);
    this.uv.push(u, v);
    this.color.push(m.color.r * shade, m.color.g * shade, m.color.b * shade);
    this.surface.push(m.layer, m.glow);
    return this.position.length / 3 - 1;
  }

  /** Counter-clockwise quad with explicit extents for texture mapping. */
  quad(a: P3, b: P3, c: P3, d: P3, m: Surface, w?: number, h?: number, shade = 1): void {
    const ab = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const ad = new Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const n = ab.clone().cross(ad).normalize();
    const tw = w ?? ab.length() / m.tile;
    const th = h ?? ad.length() / m.tile;
    const i = this.vertex(a, n, 0, 0, m, shade);
    this.vertex(b, n, tw, 0, m, shade);
    this.vertex(c, n, tw, th, m, shade);
    this.vertex(d, n, 0, th, m, shade);
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  /** Box resting on `y`, centred on x/z. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, m: Surface, bottom = false): void {
    const [x0, x1, y0, y1, z0, z1] = [x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2];
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], m);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], m);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], m);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], m);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], m);
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], m, undefined, undefined, 0.6);
  }

  /** Vertical frustum. `phase` rotates the first corner; sharp edges keep prisms crisp. */
  prism(x: number, z: number, y0: number, y1: number, r0: number, r1: number, sides: number, m: Surface, o: { cap?: boolean; phase?: number; smooth?: boolean; bays?: number } = {}): void {
    const phase = o.phase ?? 0;
    const at = (k: number, r: number, y: number): P3 => {
      const a = phase + (k * 2 * Math.PI) / sides;
      return [x + Math.sin(a) * r, y, z + Math.cos(a) * r];
    };
    const slope = (r0 - r1) / Math.max(1e-3, y1 - y0);
    for (let k = 0; k < sides; k++) {
      if (!o.smooth) this.quad(at(k, r0, y0), at(k + 1, r0, y0), at(k + 1, r1, y1), at(k, r1, y1), m, o.bays, o.bays ? 1 : undefined);
      else {
        const ids = [[k, r0, y0, 0], [k + 1, r0, y0, 0], [k + 1, r1, y1, 1], [k, r1, y1, 1]].map(([kk, r, y, v]) => {
          const a = phase + (kk! * 2 * Math.PI) / sides;
          return this.vertex(at(kk!, r!, y!), new Vector3(Math.sin(a), slope, Math.cos(a)).normalize(), (kk! / sides) * ((2 * Math.PI * r0) / m.tile), (v! * (y1 - y0)) / m.tile, m);
        });
        this.index.push(ids[0]!, ids[1]!, ids[2]!, ids[0]!, ids[2]!, ids[3]!);
      }
    }
    if (o.cap === false) return;
    const up = new Vector3(0, 1, 0);
    const c = this.vertex([x, y1, z], up, 0, 0, m);
    for (let k = 0; k <= sides; k++) {
      const p = at(k, r1, y1);
      this.vertex(p, up, (p[0] - x) / m.tile, (p[2] - z) / m.tile, m);
      if (k > 0) this.index.push(c, c + k, c + k + 1);
    }
  }

  /** Smooth-shaded parametric patch; orientation follows dP/du x dP/dv. */
  patch(nu: number, nv: number, at: (u: number, v: number) => P3, uvAt: (u: number, v: number) => [number, number], m: Surface, flip = false, shade?: (u: number, v: number) => number): void {
    const base = this.position.length / 3;
    const e = 1e-3;
    const n = new Vector3();
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        const v = j / nv;
        const [a, b] = [at(Math.max(0, u - e), v), at(Math.min(1, u + e), v)];
        const [c, d] = [at(u, Math.max(0, v - e)), at(u, Math.min(1, v + e))];
        n.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new Vector3(d[0] - c[0], d[1] - c[1], d[2] - c[2]));
        if (n.lengthSq() < 1e-14) n.set(0, 1, 0);
        n.normalize();
        if (flip) n.negate();
        const [tu, tv] = uvAt(u, v);
        this.vertex(at(u, v), n, tu, tv, m, shade?.(u, v) ?? 1);
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = base + j * (nu + 1) + i;
        const [b, c, d] = [a + 1, a + nu + 1, a + nu + 2];
        if (flip) this.index.push(a, c, b, b, c, d);
        else this.index.push(a, b, c, b, d, c);
      }
  }

  /** Square-section bar swept along points. */
  bar(points: readonly P3[], w: number, h: number, m: Surface): void {
    for (let i = 0; i < points.length - 1; i++) {
      const [a, b] = [points[i]!, points[i + 1]!];
      const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1e-3;
      const sx = (-(b[2] - a[2]) / l) * (w / 2);
      const sz = ((b[0] - a[0]) / l) * (w / 2);
      const [al, ar, bl, br]: P3[] = [[a[0] + sx, a[1], a[2] + sz], [a[0] - sx, a[1], a[2] - sz], [b[0] + sx, b[1], b[2] + sz], [b[0] - sx, b[1], b[2] - sz]] as [P3, P3, P3, P3];
      const up = (p: P3): P3 => [p[0], p[1] + h, p[2]];
      this.quad(al!, bl!, up(bl!), up(al!), m);
      this.quad(br!, ar!, up(ar!), up(br!), m);
      this.quad(up(al!), up(bl!), up(br!), up(ar!), m);
      if (i === 0) this.quad(ar!, al!, up(al!), up(ar!), m);
      if (i === points.length - 2) this.quad(bl!, br!, up(br!), up(bl!), m);
    }
  }

  lantern(x: number, y: number, z: number, s = 1): void {
    this.flames.push(new Vector3(x, y, z).applyMatrix4(this.matrix));
    if (!this.fine) return;
    this.prism(x, z, y - 0.2 * s, y + 0.02 * s, 0.11 * s, 0.17 * s, 8, MAT.lantern, { smooth: true, cap: false });
    this.prism(x, z, y + 0.02 * s, y + 0.22 * s, 0.17 * s, 0.11 * s, 8, MAT.lantern, { smooth: true, cap: false });
    this.prism(x, z, y + 0.22 * s, y + 0.29 * s, 0.14 * s, 0.05 * s, 6, MAT.timberDark);
    this.prism(x, z, y - 0.27 * s, y - 0.19 * s, 0.05 * s, 0.12 * s, 6, MAT.timberDark, { cap: false });
    this.prism(x, z, y + 0.29 * s, y + 0.55 * s, 0.012, 0.012, 3, MAT.timberDark, { cap: false });
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute('normal', new BufferAttribute(Int8Array.from(this.normal, (v) => Math.round(v * 127)), 3, true));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.color), 3));
    g.setAttribute('surface', new BufferAttribute(new Float32Array(this.surface), 2));
    const count = this.position.length / 3;
    g.setIndex(new BufferAttribute(count > 65535 ? new Uint32Array(this.index) : new Uint16Array(this.index), 1));
    g.computeBoundingSphere();
    return g;
  }
}
