import { LANDMARKS, type Landmark } from '../shared/layout';

/** Tracks which landmarks the character has reached and points at the closest remaining one. */
export class Exploration {
  readonly found: Set<string>;
  nearest: Landmark | null = null;
  distance = 0;
  current: string | null = null;

  constructor(found: readonly string[]) {
    this.found = new Set(found.filter((id) => LANDMARKS.some((l) => l.id === id)));
  }

  /** Returns a landmark id when it is reached for the first time. */
  update(x: number, z: number): string | null {
    this.nearest = null;
    this.current = null;
    let best = Infinity;
    let reached: string | null = null;
    for (const l of LANDMARKS) {
      const d = Math.hypot(l.x - x, l.z - z);
      if (d < l.r) {
        this.current = l.id;
        if (!this.found.has(l.id)) {
          this.found.add(l.id);
          reached = l.id;
        }
      }
      if (!this.found.has(l.id) && d < best) {
        best = d;
        this.nearest = l;
      }
    }
    this.distance = this.nearest ? Math.round(best) : 0;
    return reached;
  }
}
