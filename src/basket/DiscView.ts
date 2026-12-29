import {
  Color,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  RedFormat,
  TextureLoader,
  Vector2,
  Vector4,
  type BufferGeometry,
  type ColorRepresentation,
  type Object3D,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DISC_DESIGNS, type DiscDesign, type DiscPlastic } from './discDesigns';

/** Tyngdpunktens höjd över ringplanet (discens undersida), och discens yttermått, i meter. */
export const DISC_MODEL = { comHeight: 0.01132, diameter: 0.212, height: 0.0207 } as const;

export interface DiscOptions {
  /** Folietryckets färg. Väljs annars efter plastens ljushet. */
  foil?: ColorRepresentation;
}

/** x: genomlysning, y: tillägg till ytråheten, z: hur mycket färgen djupnar där plasten är tjock. */
const PLASTIC: Record<DiscPlastic, readonly [number, number, number]> = {
  premium: [1.7, -0.19, 0.55],
  base: [0.7, 0.13, 0.1],
  glow: [1.4, -0.02, 0.2],
};
const GLOW_COLOR = 0x62ff9a;

const VERTEX = `#include <begin_vertex>
  vDisc = position.xz;`;

const FRAGMENT_HEAD = `#include <common>
  uniform sampler2D stamps;
  uniform vec2 stampTile;
  uniform vec3 foilColor;
  uniform vec3 blendColor;
  uniform vec4 plastic;   // genomlysning, ytråhet, djup, tusch
  uniform vec4 effect;    // swirl, burst, holo, självlysande (0 eller 1)
  uniform vec3 glowColor;
  uniform float glowLevel;
  varying vec2 vDisc;`;

// Trycket är vridet så att det står rätt för spelaren när discen hålls i höger hand (handens discSocket).
const SURFACE = `
  vec3 discMask = texture2D(map, vMapUv).rgb;
  float topSide = step(vMapUv.x, 0.5);
  float discRadius = length(vDisc);
  vec2 artUp = vec2(0.173, 0.985);
  vec2 art = vec2(dot(vDisc, vec2(-artUp.y, artUp.x)), -dot(vDisc, artUp)) / 0.164 + 0.5;
  float stamped = texture2D(stamps, (stampTile + clamp(art, 0.004, 0.996)) * ${(682 / 2048).toFixed(7)}).r * topSide * step(discRadius, 0.0815);
  float foilAmount = smoothstep(0.25, 0.75, stamped);
  float mark = mix(discMask.b, mix(1.0, discMask.b, plastic.w), topSide);
  float flow = discMask.r;
  float blendAmount = effect.x * smoothstep(0.12, 0.88, flow)
    + effect.y * smoothstep(0.030, 0.094, discRadius + (flow - 0.5) * 0.050);
  vec3 plasticColor = mix(diffuseColor.rgb, blendColor, blendAmount);
  plasticColor *= 1.0 + (flow - 0.5) * 0.10;
  // Tjock plast (kanten) blir mättad och mörk, den tunna plattan ljusare.
  float thick = smoothstep(0.084, 0.0945, discRadius);
  plasticColor = pow(max(plasticColor, vec3(0.0)), vec3(1.0 + plastic.z * (thick - 0.12)));
  float wear = smoothstep(0.42, 0.55, discMask.g);
  plasticColor = mix(plasticColor, plasticColor * 0.8 + 0.09, wear * 0.5);
  vec3 foilTint = foilColor;
  if (effect.z > 0.5) {
    vec3 eye = normalize(vViewPosition);
    vec3 bent = normalize(vNormal);
    float phase = dot(eye, bent) * 2.6 + dot(eye.xy, vec2(1.7, 1.1)) + dot(vDisc, vec2(7.0, 10.0)) + flow * 0.5;
    foilTint = 0.60 + 0.40 * cos(6.28318 * (phase + vec3(0.0, 0.33, 0.67)));
    foilTint = mix(foilTint, vec3(1.0), 0.18);
  }
  diffuseColor.rgb = mix(plasticColor, foilTint, foilAmount) * mix(0.03, 1.0, mark)
    * (1.0 - 0.6 * stamped * (1.0 - foilAmount)); // värmepressens nedtryckta kant`;

// Billig genomlysning: solen på motsatt sida och himlen lyser upp den tunna plattan, kanten mindre.
const THROUGH = `#include <lights_fragment_end>
  float through = mix(0.24, 0.07, thick) * plastic.x * (1.0 - foilAmount) * mark;
  vec3 body = plasticColor * sqrt(max(plasticColor, vec3(0.0)));
  #if NUM_DIR_LIGHTS > 0
    float back = max(0.0, dot(-geometryNormal, directionalLights[0].direction));
    reflectedLight.directDiffuse += directionalLights[0].color * back * through * body * RECIPROCAL_PI * 1.6;
  #endif
  #ifdef USE_ENVMAP
    reflectedLight.indirectDiffuse += getIBLIrradiance(-geometryNormal) * through * body * RECIPROCAL_PI;
  #endif`;

export class DiscView {
  /** Delas av alla självlysande discar. */
  private readonly glowLevel = { value: 0.12 };

  private constructor(
    private readonly geometry: BufferGeometry,
    private readonly mask: Texture,
    private readonly stamps: Texture,
  ) {}

  static async load(): Promise<DiscView> {
    const base = import.meta.env.BASE_URL;
    const textures = new TextureLoader();
    const [gltf, mask, stamps] = await Promise.all([
      new GLTFLoader().loadAsync(`${base}models/disc.glb`),
      textures.loadAsync(`${base}textures/basket/disc.webp`),
      textures.loadAsync(`${base}textures/basket/stamps.webp`),
    ]);
    let geometry: BufferGeometry | undefined;
    gltf.scene.traverse((object) => {
      if (object instanceof Mesh) geometry = object.geometry as BufferGeometry;
    });
    if (!geometry) throw new Error('disc.glb saknar geometri');
    // Masken: R plastens strömning, G ytråhet, B tusch och prägling.
    for (const texture of [mask, stamps]) {
      texture.colorSpace = NoColorSpace;
      texture.flipY = false;
      texture.anisotropy = 8;
      texture.minFilter = LinearMipmapLinearFilter;
    }
    stamps.format = RedFormat;
    return new DiscView(geometry, mask, stamps);
  }

  /** Enfärgad disc. Origo i tyngdpunkten, +Y är ovansidan. */
  create(color: ColorRepresentation, options: DiscOptions = {}): Object3D {
    const plastic = new Color(color);
    const light = 0.2126 * plastic.r + 0.7152 * plastic.g + 0.0722 * plastic.b;
    const foil = new Color(options.foil ?? (light > 0.3 ? 0x1c3f8f : 0xe9e4d2)).getHex();
    return this.build({ id: 'disc', name: '', color: plastic.getHex(), foil, plastic: 'base', stamp: 0, ink: 1 });
  }

  /** Disc ur DISC_DESIGNS. Okänt id ger den första. */
  createDesign(id: string): Object3D {
    return this.build(DISC_DESIGNS.find((design) => design.id === id) ?? DISC_DESIGNS[0]!);
  }

  /** Hur starkt glow-plasten lyser, 0 till 1. Dagsljus omkring 0.1, kvällsbanan 1. */
  setGlow(amount: number): void {
    this.glowLevel.value = Math.min(1, Math.max(0, amount));
  }

  /** Geometri, texturer och shader delas; bara uniformer skiljer. */
  private build(design: DiscDesign): Mesh {
    const [through, rough, depth] = PLASTIC[design.plastic];
    const { blend } = design;
    const uniforms = {
      stamps: { value: this.stamps },
      stampTile: { value: new Vector2(design.stamp % 3, Math.floor(design.stamp / 3)) },
      foilColor: { value: new Color(design.foil) },
      blendColor: { value: new Color(blend?.color ?? design.color) },
      plastic: { value: new Vector4(through, rough, depth, design.ink ?? 0) },
      effect: { value: new Vector4(Number(blend?.kind === 'swirl'), Number(blend?.kind === 'burst'), Number(design.holo ?? false), Number(design.plastic === 'glow')) },
      glowColor: { value: new Color(GLOW_COLOR) },
      glowLevel: this.glowLevel,
    };
    const material = new MeshStandardMaterial({ color: design.color, map: this.mask, roughness: 1, metalness: 0 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vDisc;')
        .replace('#include <begin_vertex>', VERTEX);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', FRAGMENT_HEAD)
        .replace('#include <map_fragment>', SURFACE)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(clamp(discMask.g + plastic.y, 0.1, 1.0), 0.2, foilAmount);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.92 * foilAmount;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += effect.w * glowLevel * glowColor * mix(0.62, 1.0, thick) * (1.0 - foilAmount) * mark;')
        .replace('#include <lights_fragment_end>', THROUGH);
    };
    material.customProgramCacheKey = () => 'disc-plastic';
    const mesh = new Mesh(this.geometry, material);
    mesh.name = 'disc';
    mesh.castShadow = true;
    return mesh;
  }
}
