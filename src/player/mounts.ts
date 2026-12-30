import type { AssetName } from '../assets/AssetManager';
import type { MountId } from '../shared/survival/beasts';

export type SteedId = MountId;
export type VesselId = 'sword' | 'staff';

export interface SteedSpec {
  asset: AssetName;
  name: string;
  /** Metres per model unit. */
  scale: number;
  /** Where the rider's hips rest, in model units. */
  seat: readonly [x: number, y: number, z: number];
  /** Camera target height in metres and how much farther back it stays. */
  eye: number;
  room: number;
  /** Nose-down tilt in flight, for sculpts posed in a climb or a dive. */
  tilt?: number;
  /** Sculpts without a skeleton come alive in the vertex shader. */
  motion?: 'breathe' | 'serpent' | 'wings';
}

export const VESSELS: Record<VesselId, string> = { sword: 'Flying Sword', staff: 'Spirit Staff' };

export const STEEDS: Record<SteedId, SteedSpec> = {
  horse: { asset: 'horse.glb', name: 'Spirit Horse', scale: 0.0112, seat: [0, 0, 0], eye: 2.45, room: 1.3 },
  wraith: { asset: 'dragon.glb', name: 'Wraith Dragon', scale: 0.95, seat: [0, 1.08, -0.3], eye: 2.0, room: 2.0 },
  lion: { asset: 'cloud-lion.glb', name: 'Celestial Winged Lion', scale: 2.5, seat: [0, 0.68, -0.13], eye: 2.5, room: 1.5 },
  stag: { asset: 'valley-spirit.glb', name: 'Sacred Stag', scale: 2.3, seat: [0, 0.65, -0.12], eye: 2.35, room: 1.4 },
  wolf: { asset: 'frost-wolf.glb', name: 'Frost Wolf King', scale: 1.85, seat: [0, 0.79, -0.27], eye: 2.3, room: 1.5 },
  skyBeast: { asset: 'sky-beast.glb', name: 'Auspicious Sky Beast', scale: 2.1, seat: [0, 0.73, -0.12], eye: 2.4, room: 1.5 },
  roc: { asset: 'void-roc.glb', name: 'Void Roc', scale: 3.6, seat: [0, 0.74, -0.04], eye: 3.3, room: 2.0, tilt: 0.5 },
  lizard: { asset: 'jade-monitor.glb', name: 'Giant Jade Lizard', scale: 1.7, seat: [0, 0.62, -0.1], eye: 2.3, room: 1.6, motion: 'breathe' },
  crane: { asset: 'spirit-crane.glb', name: 'Spirit Crane', scale: 2.3, seat: [0, 0.62, -0.08], eye: 2.4, room: 1.5, motion: 'breathe' },
  thunder: { asset: 'storm-dragon.glb', name: 'Thunder Dragon', scale: 4.2, seat: [0, 0.62, 0], eye: 3.6, room: 2.4, motion: 'serpent' },
  celestial: { asset: 'flame-dragon.glb', name: 'Celestial Dragon', scale: 4.2, seat: [0, 0.62, 0], eye: 3.6, room: 2.4, motion: 'serpent' },
  tortoise: { asset: 'stele-tortoise.glb', name: 'Ancient Guardian Tortoise', scale: 2.4, seat: [0, 0.6, 0], eye: 2.6, room: 1.7, motion: 'breathe' },
};

/** What a cultivator travels on. A steed that also flies carries its rider in both. */
export interface Travel { ground: SteedId | null; air: SteedId | VesselId; water?: SteedId | null }

export const nameOf = (id: SteedId | VesselId): string => (isSteed(id) ? STEEDS[id].name : VESSELS[id]);
export const isSteed = (id: SteedId | VesselId): id is SteedId => id in STEEDS;
