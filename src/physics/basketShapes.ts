import { BASKET } from './basketDimensions';

/** Det som skiljer korgmodellerna åt. Bur, kedjornas radier och höjder är gemensamma i BASKET, så att ett bra kast är bra på alla. */
export interface BasketShape {
  readonly id: 'fast' | 'portabel';
  readonly poleTop: number;
  readonly bandBottom: number;
  readonly bandTop: number;
  readonly rimTubeRadius: number;
  readonly cageWireRadius: number;
  readonly cageUprights: number;
  /** Första spröt i delar av ett mellanrum, 0 är längs +X. */
  readonly uprightPhase: number;
  readonly uprightRadius: number;
  /** Höjd för en ring mitt på buren. 0 om den saknas. */
  readonly middleRingY: number;
  readonly chainTop: number;
  readonly chainSlack: number;
  /** Fotring på marken med fyra ben. 0 om stolpen står i marken. */
  readonly footRadius: number;
  readonly footTubeRadius: number;
  readonly footHeight: number;
}

export const FIXED_BASKET: BasketShape = {
  ...BASKET, id: 'fast', uprightPhase: 0, uprightRadius: BASKET.cageRadius, middleRingY: 0, footRadius: 0, footTubeRadius: 0, footHeight: 0,
};

/** Flyttbar korg på rund fot. Måtten läses också av tools/basket/build_portable.py. */
export const PORTABLE_BASKET: BasketShape = {
  id: 'portabel',
  poleTop: 1.46,
  bandBottom: 1.332,
  bandTop: 1.45,
  rimTubeRadius: 0.0065,
  cageWireRadius: 0.0055,
  cageUprights: 12,
  uprightPhase: 0.5,
  uprightRadius: 0.342,
  middleRingY: 0.715,
  chainTop: 1.317,
  chainSlack: 1.09,
  footRadius: 0.28,
  footTubeRadius: 0.0065,
  footHeight: 0.12,
};
