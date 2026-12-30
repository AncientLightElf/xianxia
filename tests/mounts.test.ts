import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../src/player/bodies';
import { isSteed, nameOf, STEEDS } from '../src/player/mounts';

describe('mounts', () => {
  it('gives every cultivator a different way to travel', () => {
    const ways = BODIES.map(({ travel }) => `${travel.ground}/${travel.air}`);
    expect(new Set(ways).size).toBe(BODIES.length);
  });

  it('ships the model and the portrait behind every choice', () => {
    for (const { id, light, detailed, travel } of BODIES) {
      const steeds = [travel.ground, travel.air].filter(isSteed).map((s) => STEEDS[s].asset);
      for (const file of [light, ...(detailed ? [detailed] : []), `face-${id}.webp`, ...steeds]) expect(existsSync(`public/assets/${file}`), file).toBe(true);
      expect(nameOf(travel.air).length).toBeGreaterThan(3);
    }
  });
});
