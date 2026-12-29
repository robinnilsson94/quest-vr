export type DiscPlastic = 'premium' | 'base' | 'glow';

export interface DiscDesign {
  readonly id: string;
  readonly name: string;
  /** Plastens grundfärg. */
  readonly color: number;
  readonly foil: number;
  readonly plastic: DiscPlastic;
  /** Ruta i stamps.webp, se ORDER i tools/basket/stamps.py. */
  readonly stamp: number;
  /** Andra färgen i strömmad (`swirl`) eller infärgad (`burst`, från kanten och in) plast. */
  readonly blend?: { readonly color: number; readonly kind: 'swirl' | 'burst' };
  /** Regnbågsfolie som skiftar med blickvinkeln. */
  readonly holo?: boolean;
  /** Hur mycket av spelarens tuschmärken som syns, 0 till 1. */
  readonly ink?: number;
}

export const DISC_DESIGNS: readonly DiscDesign[] = [
  { id: 'fjallglimt', name: 'Fjällglimt', color: 0xf0ede2, foil: 0x1a4fb0, plastic: 'base', stamp: 0, ink: 1 },
  { id: 'skogskung', name: 'Skogskung', color: 0x0fa04e, foil: 0xf0c050, plastic: 'premium', stamp: 1 },
  { id: 'bolja', name: 'Bölja', color: 0x1596dc, foil: 0xe8edf2, plastic: 'premium', stamp: 2, blend: { color: 0x0c49b4, kind: 'burst' } },
  { id: 'norrsken', name: 'Norrsken', color: 0x34137c, foil: 0xffffff, plastic: 'premium', stamp: 3, blend: { color: 0x0b8f94, kind: 'swirl' }, holo: true },
  { id: 'nattuggla', name: 'Nattuggla', color: 0xdfe8c4, foil: 0x16181c, plastic: 'glow', stamp: 4 },
  { id: 'vindros', name: 'Vindros', color: 0xffc21a, foil: 0x141a30, plastic: 'premium', stamp: 5, blend: { color: 0xe0164f, kind: 'burst' } },
  { id: 'glod', name: 'Glöd', color: 0xf0501a, foil: 0xf2ddc0, plastic: 'base', stamp: 6, blend: { color: 0xa80f16, kind: 'swirl' } },
  { id: 'kotte', name: 'Kotte', color: 0xe8729c, foil: 0x5a1f3a, plastic: 'base', stamp: 7, ink: 0.8 },
];
