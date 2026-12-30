import type { AssetName } from '../assets/AssetManager';
import type { SteedId, Travel } from './mounts';

export interface Body {
  id: string;
  name: string;
  /** Shown first and on weak devices. */
  light: AssetName;
  /** Detailed version for capable devices; `light` then only casts shadows. */
  detailed?: AssetName;
  /** Carries a sculpted weapon in the right hand. */
  armed?: true;
  /** Walks with a staff instead of drawing a sword. */
  staff?: true;
  /** Companions destined for this cultivator: shown in the lobby, and quicker to trust in the world. */
  travel: Travel & { ground: SteedId };
}

export const BODIES: readonly Body[] = [
  { id: 'wanglin', name: 'Renegade Immortal', light: 'player.glb', detailed: 'player-hd.glb', travel: { ground: 'horse', air: 'wraith' } },
  { id: 'azure', name: 'Azure Disciple', light: 'hero-azure.glb', travel: { ground: 'stag', air: 'sword' } },
  { id: 'crimson', name: 'Midnight Blade', light: 'hero-crimson.glb', armed: true, travel: { ground: 'horse', air: 'roc' } },
  { id: 'shadow', name: 'Shadow Sword Lord', light: 'hero-shadow.glb', travel: { ground: 'wolf', air: 'sword' } },
  { id: 'wanderer', name: 'Wandering Swordsaint', light: 'hero-wanderer.glb', travel: { ground: 'lion', air: 'lion' } },
  { id: 'mirror', name: 'Mirror Sage', light: 'hero-mirror.glb', staff: true, travel: { ground: 'skyBeast', air: 'staff' } },
];
export const bodyOf = (id: string): Body => BODIES.find((b) => b.id === id) ?? BODIES[0]!;
