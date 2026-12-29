import { Vector3 } from 'three';
import type { DiscState } from '../physics';

export type ShotId = 'free' | 'left' | 'right' | 'hyzer' | 'anhyzer' | 'forehand' | 'high' | 'kneel';

/** Hur ett kast gjordes, mätt i släppögonblicket. */
export interface ThrowInfo {
  side: 'left' | 'right';
  forehand: boolean;
  /** Grader. Positivt = hyzer, negativt = anhyzer, oavsett hand. */
  hyzer: number;
  /** Kastets vinkel uppåt i grader. */
  loft: number;
  /** Ögonens höjd över marken i meter. */
  eyes: number;
}

interface Shot {
  id: ShotId;
  name: string;
  /** Visas på tavlan. */
  rule: string;
  /** Hur mycket svårare kastet är för medspelaren, 0–1. */
  difficulty: number;
  valid(info: ThrowInfo): boolean;
}

export const SHOTS: readonly Shot[] = [
  { id: 'free', name: 'Valfri', rule: 'Valfri putt', difficulty: 0, valid: () => true },
  { id: 'left', name: 'Vänster', rule: 'Putta med vänster hand', difficulty: 0.3, valid: ({ side }) => side === 'left' },
  { id: 'right', name: 'Höger', rule: 'Putta med höger hand', difficulty: 0, valid: ({ side }) => side === 'right' },
  { id: 'hyzer', name: 'Hyzer', rule: 'Hyzer: luta discen minst 15°', difficulty: 0.05, valid: ({ hyzer }) => hyzer >= 15 },
  { id: 'anhyzer', name: 'Anhyzer', rule: 'Anhyzer: luta åt andra hållet, minst 10°', difficulty: 0.15, valid: ({ hyzer }) => hyzer <= -10 },
  { id: 'forehand', name: 'Forehand', rule: 'Forehand: snärta med handflatan framåt', difficulty: 0.2, valid: ({ forehand }) => forehand },
  { id: 'high', name: 'Hög båge', rule: 'Hög båge: kasta minst 25° uppåt', difficulty: 0.15, valid: ({ loft }) => loft >= 25 },
  { id: 'kneel', name: 'På knä', rule: 'Ner på knä när du puttar', difficulty: 0.1, valid: ({ eyes }) => eyes < 1.25 },
];

export const shot = (id: ShotId): Shot => SHOTS.find((s) => s.id === id)!;

const normal = new Vector3();

export function describeThrow(state: DiscState, side: 'left' | 'right', eyes: number): ThrowInfo {
  const { velocity, orientation, angularVelocity } = state;
  normal.set(0, 1, 0).applyQuaternion(orientation);
  const flat = Math.sqrt(velocity.x * velocity.x + velocity.z * velocity.z) || 1e-6;
  // Lutning åt höger sett i kastriktningen.
  const right = (normal.x * -velocity.z + normal.z * velocity.x) / flat;
  const lean = (Math.asin(Math.max(-1, Math.min(1, right))) * 180) / Math.PI;
  const clockwise = angularVelocity.dot(normal) < 0;
  return {
    side,
    forehand: clockwise !== (side === 'right'),
    // Discen faller ut åt vänster vid medurs spinn; hyzer är lutning åt det hållet.
    hyzer: clockwise ? -lean : lean,
    loft: (Math.atan2(velocity.y, flat) * 180) / Math.PI,
    eyes,
  };
}
