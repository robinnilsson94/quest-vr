import type { Quaternion, Vector3 } from 'three';

export interface DiscState {
  position: Vector3;
  velocity: Vector3;
  /** Lokal +Y är discens ovansida. Origo i tyngdpunkten. */
  orientation: Quaternion;
  /** Världsrymd, rad/s. Högerhänt backhand (medurs uppifrån) = negativ kring discens +Y. */
  angularVelocity: Vector3;
}

/** Linjära koefficienter för små anfallsvinklar. Vinklar i radianer. Se docs/physics.md. */
export interface DiscAero {
  cl0: number;
  clAlpha: number;
  cdMin: number;
  /** Anfallsvinkel med minst motstånd. */
  alphaCdMin: number;
  cdAlpha2: number;
  /** Negativt = nosen trycks ned = discen svänger (turn) i fart. */
  cm0: number;
  cmAlpha: number;
  /** Dämpning av tippning, per rate*d/(2V). */
  cmq: number;
  /** Spinnbroms, per spin*d/(2V). */
  cnr: number;
}

export interface DiscSpec {
  name: string;
  mass: number;
  diameter: number;
  height: number;
  rimDepth: number;
  /** I / (m d²) kring spinnaxeln respektive tvärs. */
  axialInertia: number;
  transverseInertia: number;
  aero: DiscAero;
}

/** Banans underlag. Styr studs, friktion, glid och ljud. */
export type Surface = 'grass' | 'snow' | 'rock' | 'floor';

/**
 * Oändligt plan i korgens rymd, samma form som THREE.Plane: normal·p + constant är avståndet,
 * positivt på rummets sida. normal ska ha längden 1.
 */
export interface Wall {
  normal: Vector3;
  constant: number;
}

/**
 * En kropp som discen kan träffa: kapslar med sju tal var, (x, y, z) i ena änden, vektorn till den andra och radien.
 * Ägaren skriver nya värden när kroppen rör sig.
 */
export interface Obstacle {
  readonly capsules: Float64Array;
}

export type SimStatus = 'idle' | 'flying' | 'inChains' | 'settled';
export type SimResult = 'none' | 'made' | 'missed';
export type SimEventType = 'chain' | 'pole' | 'rim' | 'cage' | 'band' | 'ground' | 'wall' | 'body' | 'made' | 'missed';

/** Objektet återanvänds: kopiera värden som ska sparas efter återanropet. */
export interface SimEvent {
  type: SimEventType;
  position: Vector3;
  speed: number;
}
