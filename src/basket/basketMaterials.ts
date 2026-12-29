import { Color, type MeshStandardMaterial, type Texture } from 'three';
import { BASKET } from '../physics/basketDimensions';
import { FIXED_BASKET, PORTABLE_BASKET, type BasketShape } from '../physics/basketShapes';

export interface BasketStyle {
  readonly id: string;
  readonly name: string;
  /** Bandets lack. `null` är obehandlad, förzinkad plåt. */
  readonly band: number | null;
  /** Pulverlack på bur och kedjehållare (den portabla har bara hållaren lackad). `null` är förzinkat. */
  readonly cage: number | null;
  readonly shape: BasketShape;
  /** Blank och ren lack, utan slitage. */
  readonly fresh?: boolean;
}

export const BASKET_STYLES: readonly BasketStyle[] = [
  { id: 'klassisk', name: 'Klassisk gul', band: 0xf3bb13, cage: null, shape: FIXED_BASKET },
  { id: 'turnering', name: 'Turnering', band: 0x1450b8, cage: 0x1450b8, shape: FIXED_BASKET },
  { id: 'rod', name: 'Klubbröd', band: 0xc41a1c, cage: 0xc41a1c, shape: FIXED_BASKET },
  { id: 'stal', name: 'Rå stål', band: null, cage: null, shape: FIXED_BASKET },
  { id: 'portabel', name: 'Portabel', band: 0xf5b80a, cage: 0xf5b80a, shape: PORTABLE_BASKET, fresh: true },
];

export const basketStyle = (id: string | undefined): BasketStyle => BASKET_STYLES.find((style) => style.id === id) ?? BASKET_STYLES[0]!;

const ZINC = 0xc4c6c8;
/** UV-förskjutningen COAT i build.py markerar delar som kan pulverlackas. */
const COATED = 'step(32.0, vMapUv.x)';
const GLOW_Y = ((BASKET.bandBottom + BASKET.bandTop) / 2).toFixed(3);

/** Bandets ljus på stål och kedjor: avtar med avståndet och är starkast på ytor vända mot bandet. */
const GLOW_VERTEX = `
  vec3 glowPoint = transformed;
  vec3 glowNormal = objectNormal;
  #ifdef USE_INSTANCING
    glowPoint = (instanceMatrix * vec4(transformed, 1.0)).xyz;
    glowNormal = mat3(instanceMatrix) * glowNormal;
  #endif
  vec3 toBand = vec3(normalize(glowPoint.xz + 1e-4) * ${BASKET.bandRadius}, ${GLOW_Y}).xzy - glowPoint;
  vBandLight = (0.35 + 0.65 * max(0.0, dot(normalize(glowNormal), normalize(toBand)))) / (1.0 + 30.0 * dot(toBand, toBand));`;

/** Kopplar stilarnas uniformer till korgens tre material. Inga extra draw calls eller programbyten mellan stilar. */
export class BasketMaterials {
  private readonly bandColor = { value: new Color() };
  private readonly bandRaw = { value: 0 };
  private readonly fresh = { value: 0 };
  private readonly cageColor = { value: new Color() };
  private readonly cageCoat = { value: 0 };
  private readonly glow = { value: 0 };
  private readonly glowColor = { value: new Color() };

  constructor(steel: MeshStandardMaterial, paint: MeshStandardMaterial, zinc: MeshStandardMaterial) {
    this.patchPaint(paint, steel.map!);
    this.patchSteel(steel);
    this.patchBandLight(zinc, 'basket-zinc');
    this.setStyle(BASKET_STYLES[0]!);
  }

  setStyle(style: BasketStyle): void {
    this.fresh.value = Number(style.fresh ?? false);
    this.bandColor.value.set(style.band ?? ZINC);
    this.bandRaw.value = Number(style.band === null);
    this.cageCoat.value = Number(style.cage !== null);
    this.cageColor.value.set(style.cage ?? ZINC);
    // Lyser i bandets kulör, uppskalad så att även mörk lack syns i mörkret. Rå plåt får varmvitt.
    const light = this.glowColor.value.set(style.band ?? 0xffd9a0).lerp(new Color(0xffffff), 0.05);
    light.multiplyScalar(0.95 / Math.max(light.r, light.g, light.b));
  }

  setGlow(amount: number): void {
    this.glow.value = Math.max(0, amount);
  }

  private patchPaint(material: MeshStandardMaterial, spangle: Texture): void {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { bandColor: this.bandColor, bandRaw: this.bandRaw, fresh: this.fresh, glow: this.glow, glowColor: this.glowColor, spangle: { value: spangle } });
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 bandColor, glowColor;\nuniform float bandRaw, glow, fresh;\nuniform sampler2D spangle;')
        .replace('#include <map_fragment>', `vec4 diffuseMapTexel = texture2D(map, vMapUv);
          diffuseMapTexel.rgb *= 1.0 - fresh;
          diffuseColor.rgb = diffuseMapTexel.rgb;
          // Texturen är förmultiplicerad smuts och slitage, masken är andelen ren lack.
          float lacquer = mix(texture2D(roughnessMap, vRoughnessMapUv).r, 1.0, fresh);
          vec3 coat = bandColor;
          if (bandRaw > 0.5) {
            float s = texture2D(spangle, vMapUv * vec2(12.566, 1.816)).g;
            coat = vec3(0.55 + 0.85 * (s - 0.5)) * vec3(0.98, 1.0, 1.02);
          }
          diffuseColor.rgb += coat * lacquer;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor - 0.05 * lacquer, 0.44, bandRaw * lacquer);
          roughnessFactor = mix(roughnessFactor, 0.24, fresh);`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor = max(metalnessFactor * (1.0 - fresh), 0.82 * bandRaw * lacquer);`)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += glow * glowColor * (mix(0.62, 0.46, fresh) * lacquer * lacquer * (0.55 + 0.45 * vColor.g) + 0.35 * diffuseMapTexel.rgb);');
    };
    material.customProgramCacheKey = () => 'basket-paint';
  }

  private patchSteel(material: MeshStandardMaterial): void {
    this.patchBandLight(material, 'basket-steel', (fragment) => fragment
      .replace('#include <common>', '#include <common>\nuniform vec3 cageColor;\nuniform float cageCoat, fresh;')
      .replace('#include <map_fragment>', `
        vec4 zincTexel = texture2D(map, vMapUv);
        float coated = cageCoat * ${COATED} * max(fresh, smoothstep(0.35, 0.65, texture2D(roughnessMap, vRoughnessMapUv).r));
        diffuseColor.rgb *= mix(zincTexel.rgb, cageColor * (0.55 + 0.6 * zincTexel.g), coated);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.33, coated);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - coated;'));
  }

  private patchBandLight(material: MeshStandardMaterial, key: string, extra: (fragment: string) => string = (f) => f): void {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { cageColor: this.cageColor, cageCoat: this.cageCoat, fresh: this.fresh, glow: this.glow, glowColor: this.glowColor });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vBandLight;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>${GLOW_VERTEX}`);
      shader.fragmentShader = extra(shader.fragmentShader)
        .replace('#include <common>', '#include <common>\nvarying float vBandLight;\nuniform float glow;\nuniform vec3 glowColor;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += glow * vBandLight * glowColor * diffuseColor.rgb * 0.8;');
    };
    material.customProgramCacheKey = () => key;
  }
}
