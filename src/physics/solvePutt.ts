import { Quaternion, Vector3 } from 'three';
import { RigidDisc } from './rigidDisc';
import type { DiscSpec, DiscState } from './types';

export interface PuttOptions {
  /** m/s. Utan värde väljs en typisk fart för avståndet. */
  speed?: number;
  /** Varv per sekund. */
  spin?: number;
  /** Lutning i radianer, positiv = hyzer (vänster kant ned för högerhänt backhand). */
  hyzer?: number;
  /** Nosvinkel mot kastriktningen, radianer. */
  nose?: number;
  leftHanded?: boolean;
  target?: Vector3;
}

/** Mitten av kedjorna, strax framför stolpen. */
export const CHAIN_TARGET = new Vector3(0, 1.08, 0);

/** Typisk utgångsfart (m/s) för en putt på avståndet i meter. */
export function puttSpeed(distance: number): number {
  return Math.min(15, Math.max(7, 6 + 0.45 * distance));
}

/** Bygger ett utkast. elevation och yaw i radianer, yaw = 0 mot -Z, positiv åt höger. */
export function makeRelease(
  from: Vector3, speed: number, spin: number, elevation: number, yaw: number,
  hyzer: number, nose: number, leftHanded: boolean, out: DiscState = emptyState(),
): DiscState {
  const ce = Math.cos(elevation), se = Math.sin(elevation);
  out.position.copy(from);
  out.velocity.set(Math.sin(yaw) * ce, se, -Math.cos(yaw) * ce).multiplyScalar(speed);
  const sign = leftHanded ? -1 : 1;
  // Först lutning kring kastriktningen, sedan nosen, sist riktningen. Allt i lokala axlar.
  out.orientation.set(0, Math.sin(-yaw / 2), 0, Math.cos(yaw / 2))
    .multiply(tmp.set(Math.sin((elevation + nose) / 2), 0, 0, Math.cos((elevation + nose) / 2)))
    .multiply(tmp.set(0, 0, Math.sin(hyzer * sign / 2), Math.cos(hyzer / 2)));
  out.angularVelocity.set(0, 1, 0).applyQuaternion(out.orientation).multiplyScalar(-spin * Math.PI * 2 * sign);
  return out;
}

const tmp = new Quaternion();

export function emptyState(): DiscState {
  return { position: new Vector3(), velocity: new Vector3(), orientation: new Quaternion(), angularVelocity: new Vector3() };
}

/** Hittar numeriskt ett utkast som träffar kedjorna. Några millisekunder; allokerar, anropa inte per bildruta. */
export function solvePutt(from: Vector3, spec: DiscSpec, wind: Vector3, options: PuttOptions = {}): DiscState {
  const target = options.target ?? CHAIN_TARGET;
  const dx = target.x - from.x, dz = target.z - from.z;
  const distance = Math.hypot(dx, dz);
  let speed = options.speed ?? puttSpeed(distance);
  const spin = options.spin ?? 8;
  const hyzer = options.hyzer ?? 0.09;
  const nose = options.nose ?? 0.03;
  const left = options.leftHanded ?? false;
  const aim = Math.atan2(dx, -dz);
  const ux = dx / distance, uz = dz / distance;
  // Sikta på kedjornas framsida; där börjar träffen.
  const range = Math.max(0.2, distance - 0.15);
  const disc = new RigidDisc(spec);
  const state = emptyState();
  for (let attempt = 0; attempt < 6; attempt++) {
    let elevation = Math.min(0.5, 0.5 * 9.81 * 0.7 * distance / (speed * speed));
    let yaw = aim;
    for (let i = 0; i < 25; i++) {
      makeRelease(from, speed, spin, elevation, yaw, hyzer, nose, left, state);
      disc.load(state);
      let along = 0;
      for (let k = 0; k < 1400 && along < range && disc.py > -8; k++) {
        disc.integrate(1 / 480, wind.x, wind.y, wind.z);
        along = (disc.px - from.x) * ux + (disc.pz - from.z) * uz;
      }
      const errY = target.y - disc.py;
      const errSide = (disc.px - from.x) * -uz + (disc.pz - from.z) * ux;
      if (along >= range && Math.abs(errY) < 0.003 && Math.abs(errSide) < 0.003) return state;
      elevation = Math.min(0.9, elevation + Math.max(-0.15, Math.min(0.15, errY / Math.max(1, distance) * 0.8)));
      yaw -= Math.max(-0.15, Math.min(0.15, errSide / Math.max(1, distance) * 0.9));
    }
    speed *= 1.12; // för svagt kast för avståndet eller vinden
  }
  return state;
}
