import { shadowCaster } from '../castShadows';
import { SHADOW_HALF, SUN } from './shading';

export const { castScenery, castBasket, SUN_VISIBILITY } = shadowCaster({ sun: SUN, half: SHADOW_HALF, basket: { back: 0.5, length: 6.9, half: 0.45 } });
