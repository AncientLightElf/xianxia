import type { AssetName } from '../assets/AssetManager';

export interface Body {
  id: string;
  name: string;
  /** Shown first and on weak devices. */
  light: AssetName;
  /** Detailed version for capable devices; `light` then only casts shadows. */
  detailed?: AssetName;
  /** Carries a sculpted weapon in the right hand. */
  armed?: true;
}

export const BODIES: readonly Body[] = [
  { id: 'wanglin', name: 'Renegade Immortal', light: 'player.glb', detailed: 'player-hd.glb' },
  { id: 'azure', name: 'Azure Disciple', light: 'hero-azure.glb' },
  { id: 'crimson', name: 'Crimson Blade', light: 'hero-crimson.glb', armed: true },
  { id: 'shadow', name: 'Shadow Sword Lord', light: 'hero-shadow.glb' },
  { id: 'wanderer', name: 'Wandering Swordsaint', light: 'hero-wanderer.glb' },
];
export const bodyOf = (id: string): Body => BODIES.find((b) => b.id === id) ?? BODIES[0]!;
