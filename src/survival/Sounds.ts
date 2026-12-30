import type { NodeKind } from '../shared/survival/nodes';

export type SoundId = NodeKind['sound'] | 'swing' | 'pickup' | 'craft' | 'break' | 'fall' | 'splash' | 'bow' | 'flesh' | 'block' | 'hurt' | 'growl' | 'neigh' | 'place' | 'remove' | 'eat' | 'levelup' | 'deny' | 'door' | 'bite' | 'reel' | 'click';
export type Surface = 'grass' | 'stone' | 'sand' | 'snow' | 'wood' | 'water';

interface Hit { /** Filtered noise. */ noise?: readonly [type: BiquadFilterType, from: number, to: number, q: number, time: number, gain: number]; tones?: readonly (readonly [wave: OscillatorType, from: number, to: number, time: number, gain: number, delay?: number])[] }
const HITS: Record<SoundId, Hit> = {
  wood: { noise: ['bandpass', 900, 380, 1.6, 0.09, 0.9], tones: [['triangle', 190, 95, 0.11, 0.7]] },
  stone: { noise: ['highpass', 2600, 1500, 0.8, 0.07, 0.6], tones: [['square', 720, 420, 0.05, 0.16], ['triangle', 160, 90, 0.07, 0.45]] },
  metal: { noise: ['highpass', 3400, 2600, 1, 0.05, 0.4], tones: [['sine', 1870, 1840, 0.45, 0.22], ['sine', 3120, 3080, 0.3, 0.11], ['triangle', 210, 120, 0.06, 0.4]] },
  crystal: { noise: ['highpass', 4200, 3600, 1, 0.04, 0.25], tones: [['sine', 2350, 2340, 0.6, 0.16], ['sine', 3525, 3510, 0.5, 0.1], ['sine', 4700, 4690, 0.35, 0.06]] },
  soft: { noise: ['lowpass', 900, 300, 0.7, 0.16, 0.85] }, leaf: { noise: ['bandpass', 3600, 2200, 0.7, 0.16, 0.5] },
  swing: { noise: ['bandpass', 500, 1700, 1.1, 0.17, 0.32] }, pickup: { tones: [['sine', 520, 780, 0.09, 0.22], ['sine', 1040, 1170, 0.11, 0.1, 0.05]] },
  craft: { noise: ['bandpass', 1200, 700, 2, 0.08, 0.6], tones: [['triangle', 330, 330, 0.12, 0.3, 0.05], ['triangle', 495, 495, 0.2, 0.26, 0.13]] },
  break: { noise: ['lowpass', 2600, 300, 0.7, 0.42, 1], tones: [['triangle', 120, 50, 0.25, 0.7]] }, fall: { noise: ['bandpass', 260, 900, 3.5, 0.85, 0.7], tones: [['sawtooth', 92, 58, 0.8, 0.1]] },
  splash: { noise: ['lowpass', 2200, 500, 0.6, 0.5, 0.8] }, bow: { noise: ['highpass', 1500, 3000, 1, 0.08, 0.3], tones: [['triangle', 240, 110, 0.14, 0.5]] },
  flesh: { noise: ['lowpass', 700, 200, 0.9, 0.11, 1], tones: [['sine', 130, 60, 0.1, 0.6]] }, block: { noise: ['bandpass', 1600, 900, 2, 0.08, 0.8], tones: [['triangle', 300, 180, 0.12, 0.5]] },
  hurt: { noise: ['lowpass', 900, 260, 0.8, 0.16, 0.8], tones: [['sawtooth', 190, 110, 0.18, 0.14]] }, growl: { noise: ['lowpass', 420, 180, 3, 0.7, 0.7], tones: [['sawtooth', 84, 56, 0.7, 0.24]] },
  neigh: { tones: [['sawtooth', 760, 420, 0.5, 0.07], ['triangle', 900, 520, 0.55, 0.12]] }, place: { noise: ['lowpass', 1200, 300, 0.8, 0.12, 0.9], tones: [['triangle', 170, 85, 0.14, 0.6]] },
  remove: { noise: ['bandpass', 1400, 600, 1, 0.22, 0.7] }, eat: { noise: ['bandpass', 1900, 900, 1.6, 0.08, 0.5], tones: [['sine', 380, 300, 0.05, 0.1, 0.1]] },
  levelup: { tones: [['sine', 392, 392, 0.7, 0.22], ['sine', 587, 587, 0.8, 0.2, 0.14], ['sine', 784, 784, 1.2, 0.2, 0.3]] }, deny: { tones: [['triangle', 200, 160, 0.13, 0.28]] },
  door: { noise: ['bandpass', 320, 520, 5, 0.35, 0.6], tones: [['triangle', 110, 80, 0.1, 0.4, 0.3]] }, bite: { noise: ['lowpass', 1800, 700, 0.8, 0.16, 0.6], tones: [['sine', 620, 340, 0.13, 0.25]] },
  reel: { noise: ['highpass', 2500, 2500, 2, 0.025, 0.3] }, click: { tones: [['sine', 660, 620, 0.04, 0.1]] },
};
const STEP: Record<Surface, Hit> = {
  grass: { noise: ['bandpass', 1500, 900, 0.6, 0.09, 0.22] }, stone: { noise: ['bandpass', 2400, 1200, 1.4, 0.05, 0.28] }, sand: { noise: ['lowpass', 1300, 600, 0.5, 0.13, 0.26] },
  snow: { noise: ['bandpass', 3000, 1700, 0.8, 0.13, 0.26] }, wood: { noise: ['bandpass', 700, 350, 2, 0.06, 0.4] }, water: { noise: ['lowpass', 1900, 800, 0.6, 0.18, 0.3] },
};

/** Everything audible, synthesised on the spot: no files to download. */
export class Sounds {
  private context: AudioContext | null = null;
  private out: GainNode | null = null;
  private hiss: AudioBuffer | null = null;
  private readonly beds: Partial<Record<'wind' | 'water' | 'fire', GainNode>> = {};
  private chirp = 4;
  volume = 0.7;

  constructor() {
    // Browsers only allow sound after a gesture.
    const wake = (): void => {
      if (!this.context) this.open();
      void this.context?.resume();
    };
    for (const type of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(type, wake, { passive: true });
    document.addEventListener('visibilitychange', () => void (document.hidden ? this.context?.suspend() : this.context?.resume()));
  }

  private open(): void {
    if (typeof AudioContext === 'undefined') return;
    const c = (this.context = new AudioContext());
    this.out = c.createGain();
    this.out.gain.value = this.volume;
    const limit = c.createDynamicsCompressor();
    this.out.connect(limit).connect(c.destination);
    this.hiss = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = this.hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    for (const [name, type, frequency, q] of [['wind', 'bandpass', 380, 0.5], ['water', 'lowpass', 620, 0.4], ['fire', 'bandpass', 900, 0.4]] as const) {
      const [source, filter, gain] = [c.createBufferSource(), c.createBiquadFilter(), c.createGain()];
      source.buffer = this.hiss;
      source.loop = true;
      source.playbackRate.value = name === 'fire' ? 0.5 : 0.8;
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(this.out);
      source.start();
      this.beds[name] = gain;
    }
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.out) this.out.gain.value = v;
  }

  play(id: SoundId, gain = 1): void {
    this.hit(HITS[id], gain, 0.94 + Math.random() * 0.12);
  }

  step(surface: Surface, gain: number): void {
    this.hit(STEP[surface], gain, 0.85 + Math.random() * 0.3);
  }

  private hit(h: Hit, gain: number, pitch: number): void {
    const [c, out] = [this.context, this.out];
    if (!c || !out || c.state !== 'running' || gain < 0.02 || this.volume === 0) return;
    const now = c.currentTime;
    if (h.noise) {
      const [type, from, to, q, time, level] = h.noise;
      const [source, filter, g] = [c.createBufferSource(), c.createBiquadFilter(), c.createGain()];
      source.buffer = this.hiss;
      filter.type = type;
      filter.Q.value = q;
      filter.frequency.setValueAtTime(from * pitch, now);
      filter.frequency.exponentialRampToValueAtTime(to * pitch, now + time);
      g.gain.setValueAtTime(level * gain * 0.6, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + time);
      source.connect(filter).connect(g).connect(out);
      source.start(now, Math.random() * 1.5);
      source.stop(now + time + 0.02);
    }
    for (const [wave, from, to, time, level, delay = 0] of h.tones ?? []) {
      const [o, g] = [c.createOscillator(), c.createGain()];
      o.type = wave;
      o.frequency.setValueAtTime(from * pitch, now + delay);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, to * pitch), now + delay + time);
      g.gain.setValueAtTime(0.0001, now + delay);
      g.gain.exponentialRampToValueAtTime(level * gain * 0.6, now + delay + 0.006);
      g.gain.exponentialRampToValueAtTime(0.001, now + delay + time);
      o.connect(g).connect(out);
      o.start(now + delay);
      o.stop(now + delay + time + 0.02);
    }
  }

  /** Background of the place: wind grows with height, water and fire with nearness, birds sing over green land. */
  ambient(dt: number, wind: number, water: number, fire: number, birds: boolean): void {
    const c = this.context;
    if (!c || c.state !== 'running') return;
    const breeze = 0.75 + 0.25 * Math.sin(c.currentTime * 0.37) * Math.sin(c.currentTime * 0.13);
    for (const [name, level] of [['wind', wind * breeze * 0.13], ['water', water * (0.8 + 0.2 * Math.sin(c.currentTime * 0.8)) * 0.14], ['fire', fire * (0.7 + 0.3 * Math.random()) * 0.12]] as const) this.beds[name]?.gain.setTargetAtTime(level, c.currentTime, name === 'fire' ? 0.05 : 0.4);
    if (!birds || (this.chirp -= dt) > 0) return;
    this.chirp = 2.5 + Math.random() * 7;
    const base = 2300 + Math.random() * 1700;
    this.hit({ tones: Array.from({ length: 2 + Math.floor(Math.random() * 4) }, (_, i) => ['sine', base * (1 + 0.12 * Math.sin(i * 2.1)), base * (1.15 + 0.1 * Math.cos(i * 3)), 0.09, 0.035 + Math.random() * 0.03, i * 0.13] as const) }, 1, 1);
  }
}
