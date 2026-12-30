import { AnimationClip, Euler, Quaternion, QuaternionKeyframeTrack, VectorKeyframeTrack, type KeyframeTrack, type Object3D } from 'three';
import { smoothstep } from '../shared/math';

export type SculptMove = 'idle' | 'walk' | 'fly' | 'strike';
type Angles = [x: number, y: number, z: number];
type Pose = (bone: string, phase: number, t: number) => Angles | null;
interface Motion { duration: number; keys: number; pose: Pose; lift?: (phase: number, t: number) => Angles }

const TAU = Math.PI * 2;
const { sin, cos } = Math;
const part = (bone: string): [name: string, index: number] => [bone.replace(/\d+$/, ''), Number(/\d+$/.exec(bone)?.[0] ?? 0)];

/** Long dragons: a wave runs down the body while the head stays level. */
function serpent(root: Object3D): Partial<Record<SculptMove, Motion>> {
  const head = root.getObjectByName('head')!;
  const sideways = Math.abs(head.position.x) > Math.abs(head.position.z) ? Math.sign(head.position.x) : 0;
  const nod = (a: number): Angles => (sideways ? [0, 0, -a * sideways] : [a, 0, 0]);
  const spines = Array.from({ length: 8 }, (_, i) => root.getObjectByName(`spine${i + 1}`)).filter(Boolean).length;
  const swim = (amount: number): Pose => (bone, p) => {
    const [name, i] = part(bone);
    const k = name === 'tail' ? spines + i : i;
    if (name === 'spine' || name === 'tail') return [amount * 0.55 * sin(p - k * 0.62 + 1), 0, amount * sin(p - k * 0.62) * (0.6 + k * 0.05)];
    if (bone === 'body') return [amount * 0.3 * sin(p + 0.8), amount * 0.5 * sin(p), 0];
    if (name === 'neck') return nod(amount * 0.5 * sin(p + 1.4 - i * 0.7));
    if (bone === 'head') return nod(-amount * 0.6 * sin(p + 0.5));
    if (bone.endsWith('Upper')) return [amount * 1.6 * sin(p + (bone.includes('Left') ? 0 : 1.7) + (bone.startsWith('hind') ? 1 : 0)), 0, 0];
    if (bone.endsWith('Lower')) return [amount * 1.4 * sin(p - 0.6 + (bone.includes('Left') ? 0 : 1.7)), 0, 0];
    return null;
  };
  return {
    idle: { duration: 5, keys: 30, pose: swim(0.05), lift: (p) => [0, 0.012 * sin(p), 0] },
    fly: { duration: 2.8, keys: 30, pose: swim(0.11), lift: (p) => [0, 0.03 * sin(p), 0] },
    strike: {
      duration: 1.5, keys: 30,
      pose: (bone, p, t) => {
        const coil = smoothstep(0, 0.32, t) * (1 - smoothstep(0.36, 0.5, t));
        const bite = smoothstep(0.36, 0.5, t) * (1 - smoothstep(0.62, 1, t));
        const [name] = part(bone);
        if (name === 'neck') return nod(-0.26 * coil + 0.34 * bite);
        if (bone === 'head') return nod(0.3 * coil - 0.4 * bite);
        if (bone === 'body') return nod(-0.1 * coil + 0.16 * bite);
        if (/^fore.*(Upper|Lower)$/.test(bone)) return [-0.5 * coil + 0.6 * bite, 0, 0];
        return swim(0.04)(bone, p, t);
      },
    },
  };
}

/** A dragon's torso and arms on a coiled tail. */
function naga(): Partial<Record<SculptMove, Motion>> {
  const sway = (amount: number, wave: number): Pose => (bone, p) => {
    const [name, i] = part(bone);
    // The first bones of the tail hold the body up; the rest slides over the ground.
    if (name === 'tail') return i < 3 ? [0, 0, 0] : [0, wave * sin(p - i * 0.75), 0];
    if (bone === 'body') return [amount * 0.4 * sin(p), amount * sin(p + 0.6), amount * 0.5 * sin(p)];
    if (bone === 'chest') return [amount * 0.6 * sin(p + 1), amount * 0.8 * sin(p), 0];
    if (bone === 'neck') return [amount * 0.5 * sin(p + 1.8), -amount * 0.8 * sin(p), 0];
    if (bone === 'head') return [-amount * 0.8 * sin(p + 1.2), -amount * sin(p), 0];
    if (bone.endsWith('UpperArm')) return [amount * 1.6 * sin(p + (bone[0] === 'l' ? 0 : 2)), 0, 0];
    if (bone.endsWith('LowerArm')) return [amount * 1.8 * sin(p - 0.7 + (bone[0] === 'l' ? 0 : 2)), 0, 0];
    return null;
  };
  return {
    idle: { duration: 4.6, keys: 28, pose: sway(0.045, 0.06) },
    walk: { duration: 1.9, keys: 28, pose: sway(0.1, 0.2) },
    strike: {
      duration: 1.4, keys: 28,
      pose: (bone, p, t) => {
        const raise = smoothstep(0, 0.32, t) * (1 - smoothstep(0.38, 0.52, t));
        const claw = smoothstep(0.38, 0.52, t) * (1 - smoothstep(0.62, 1, t));
        if (bone === 'rightUpperArm') return [-1.1 * raise + 0.35 * claw, 0.7 * claw, 0];
        if (bone === 'rightLowerArm') return [-0.7 * raise + 0.2 * claw, 0.35 * claw, 0];
        if (bone === 'rightHand') return [-0.4 * raise + 0.4 * claw, 0, 0];
        if (bone === 'body' || bone === 'chest') return [-0.08 * raise + 0.13 * claw, -0.14 * raise + 0.2 * claw, 0];
        if (bone === 'head') return [0.12 * raise - 0.2 * claw, 0.2 * raise - 0.3 * claw, 0];
        return sway(0.03, 0.05)(bone, p, t);
      },
    },
  };
}

/** Birds sculpted in flight. */
function bird(): Partial<Record<SculptMove, Motion>> {
  const beat = (root: number, mid: number, tip: number, neck: number): Pose => (bone, p) => {
    const side = bone.includes('Left') ? 1 : -1;
    if (/^wing(Left|Right)$/.test(bone)) return [0, 0, side * root * sin(p)];
    if (/^wing.*Mid$/.test(bone)) return [0, 0, side * mid * sin(p - 0.7)];
    if (/^wing.*(Tip|Feather)$/.test(bone)) return [0, 0, side * tip * sin(p - 1.35)];
    const [name, i] = part(bone);
    if (name === 'neck') return [neck * sin(p + 0.6 * i), 0, 0];
    if (bone === 'head') return [-neck * 2 * sin(p + 1.2), 0, 0];
    if (name === 'tail') return [neck * 1.6 * sin(p - 0.8 * i), 0, 0];
    if (/^leg(Left|Right)/.test(bone)) return [neck * sin(p - 1.2), 0, 0];
    return null;
  };
  return {
    idle: { duration: 4, keys: 24, pose: beat(0.06, 0.05, 0.06, 0.015), lift: (p) => [0, -0.02 * sin(p), 0] },
    fly: { duration: 1.15, keys: 24, pose: beat(0.46, 0.3, 0.26, 0.03), lift: (p) => [0, -0.07 * cos(p - 1.2), 0] },
  };
}

/** Clips for sculpts that are neither people nor plain four-legged beasts, or null when the skeleton is one of those. */
export function createSculptClips(root: Object3D): Partial<Record<SculptMove, AnimationClip>> | null {
  const has = (name: string): boolean => Boolean(root.getObjectByName(name));
  const motions = has('spine1') && has('body') ? serpent(root) : has('leftUpperArm') && has('body') ? naga() : has('neck3') ? bird() : null;
  if (!motions) return null;
  const bones: Object3D[] = [];
  root.traverse((o) => { if ((o as { isBone?: boolean }).isBone) bones.push(o); });
  const body = root.getObjectByName('body')!;
  const [q, e] = [new Quaternion(), new Euler()];
  return Object.fromEntries(Object.entries(motions).map(([name, { duration, keys, pose, lift }]) => {
    const at = Array.from({ length: keys + 1 }, (_, i) => i / keys);
    const times = at.map((t) => t * duration);
    const tracks: KeyframeTrack[] = bones.flatMap((bone) => {
      if (!pose(bone.name, 0, 0)) return [];
      return new QuaternionKeyframeTrack(`${bone.name}.quaternion`, times, at.flatMap((t) => q.setFromEuler(e.set(...pose(bone.name, t * TAU, t)!)).toArray()));
    });
    if (lift) tracks.push(new VectorKeyframeTrack('body.position', times, at.flatMap((t) => lift(t * TAU, t).map((d, i) => body.position.getComponent(i) + d))));
    return [name, new AnimationClip(name, duration, tracks)];
  }));
}
