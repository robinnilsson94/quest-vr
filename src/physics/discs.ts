import type { DiscAero, DiscSpec } from './types';

const DEG = Math.PI / 180;

function putter(name: string, height: number, rimDepth: number, aero: Partial<DiscAero>): DiscSpec {
  return {
    name,
    mass: 0.174,
    diameter: 0.211,
    height,
    rimDepth,
    axialInertia: 0.165,
    transverseInertia: 0.0835,
    aero: {
      cl0: 0.15,
      clAlpha: 0.046 / DEG,
      cdMin: 0.071,
      alphaCdMin: -4 * DEG,
      cdAlpha2: 0.00076 / (DEG * DEG),
      cm0: -0.015,
      cmAlpha: 0.002 / DEG,
      cmq: -0.52,
      cnr: -0.00074,
      ...aero,
    },
  };
}

/** Generiska puttrar. "Stable" följer publicerade vindtunnelvärden, de andra två är anpassade kring den. */
export const DISCS: { readonly understable: DiscSpec; readonly stable: DiscSpec; readonly overstable: DiscSpec } = {
  understable: putter('Understabil putter', 0.019, 0.013, { cm0: -0.028, cl0: 0.17 }),
  stable: putter('Stabil putter', 0.02, 0.014, {}),
  overstable: putter('Överstabil putter', 0.021, 0.015, { cm0: 0.004, cl0: 0.11, cdMin: 0.076 }),
};
