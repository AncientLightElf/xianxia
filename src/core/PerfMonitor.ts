import type { WebGLRenderer } from 'three';

export interface PerfExtras { tier: string; scale: number; chunks: string; instances: number; position: string }

/** On-screen performance readout, refreshed twice a second. */
export class PerfMonitor {
  private readonly samples = new Float32Array(120);
  private cursor = 0;
  private filled = 0;
  private cpu = 0;
  private since = 0;
  fps = 0;

  constructor(private readonly element: HTMLElement, private readonly counter: HTMLElement, private readonly renderer: WebGLRenderer) {
    // Several passes make up one frame, so counters are reset manually.
    renderer.info.autoReset = false;
  }

  get visible(): boolean {
    return !this.element.hidden;
  }

  toggle(show = this.element.hidden): void {
    this.element.hidden = !show;
  }

  frame(frameMs: number, cpuMs: number, extras: () => PerfExtras): void {
    this.samples[this.cursor] = frameMs;
    this.cursor = (this.cursor + 1) % this.samples.length;
    this.filled = Math.min(this.filled + 1, this.samples.length);
    this.cpu += (cpuMs - this.cpu) * 0.08;
    this.since += frameMs;
    if (this.since < 500) return;
    this.since = 0;
    const sorted = this.samples.slice(0, this.filled).sort();
    const mean = sorted.reduce((a, b) => a + b, 0) / this.filled;
    const worst = sorted[Math.floor(this.filled * 0.99)] ?? mean;
    this.fps = 1000 / mean;
    this.counter.textContent = `FPS ${this.fps.toFixed(0)}`;
    if (!this.visible) return;
    const { render, memory, programs } = this.renderer.info;
    const heap = (performance as { memory?: { usedJSHeapSize: number } }).memory;
    const e = extras();
    this.element.textContent = [
      `${this.fps.toFixed(0)} fps   ${mean.toFixed(1)} ms   p99 ${worst.toFixed(1)}`,
      `cpu ${this.cpu.toFixed(1)} ms   draws ${render.calls}   tris ${(render.triangles / 1000).toFixed(0)}k`,
      `geo ${memory.geometries}   tex ${memory.textures}   prog ${programs?.length ?? 0}${heap ? `   heap ${(heap.usedJSHeapSize / 1048576).toFixed(0)} MB` : ''}`,
      `${e.tier} @ ${(e.scale * 100).toFixed(0)}%   chunks ${e.chunks}   inst ${e.instances}`,
      e.position,
    ].join('\n');
  }
}
