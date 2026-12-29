/** Skriver banans layout som JSON till bake.py. */
import { BASKET } from '../../src/physics/basketDimensions';
import { forestMask } from '../../src/world/layout';
import { BASKET_SHADOW, LAMPS, LIGHT_HALF, TRACKS, TRAIL_SAMPLES, lampPosition, winterTrees } from '../../src/world/winter/layout';

const n = 192, mask: number[] = [];
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) mask.push(+forestMask(((i + 0.5) / n * 2 - 1) * LIGHT_HALF, ((j + 0.5) / n * 2 - 1) * LIGHT_HALF).toFixed(3));
console.log(JSON.stringify({
  basket: BASKET, half: LIGHT_HALF, tracks: TRACKS, shadow: BASKET_SHADOW, trail: [...TRAIL_SAMPLES], n, mask,
  lamps: LAMPS.map((l) => ({ ...l, pos: lampPosition(l) })), trees: winterTrees(),
}));
