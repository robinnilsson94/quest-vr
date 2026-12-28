import {
  Color,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  TextureLoader,
  type BufferGeometry,
  type ColorRepresentation,
  type Object3D,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** Tyngdpunktens höjd över ringplanet (discens undersida), och discens yttermått, i meter. */
export const DISC_MODEL = { comHeight: 0.01132, diameter: 0.212, height: 0.0207 } as const;

export interface DiscOptions {
  /** Folietryckets färg. Väljs annars efter plastens ljushet. */
  foil?: ColorRepresentation;
}

export class DiscView {
  private constructor(private readonly geometry: BufferGeometry, private readonly mask: Texture) {}

  static async load(): Promise<DiscView> {
    const base = import.meta.env.BASE_URL;
    const [gltf, mask] = await Promise.all([
      new GLTFLoader().loadAsync(`${base}models/disc.glb`),
      new TextureLoader().loadAsync(`${base}textures/basket/disc.webp`),
    ]);
    let geometry: BufferGeometry | undefined;
    gltf.scene.traverse((object) => {
      if (object instanceof Mesh) geometry = object.geometry as BufferGeometry;
    });
    if (!geometry) throw new Error('disc.glb saknar geometri');
    // Masken: R folie, G ytråhet, B tusch och prägling.
    mask.colorSpace = NoColorSpace;
    mask.flipY = false;
    mask.anisotropy = 8;
    return new DiscView(geometry, mask);
  }

  /** Origo i tyngdpunkten, +Y är ovansidan. Geometri, textur och shader delas mellan discarna. */
  create(color: ColorRepresentation, options: DiscOptions = {}): Object3D {
    const plastic = new Color(color);
    const light = 0.2126 * plastic.r + 0.7152 * plastic.g + 0.0722 * plastic.b;
    const foil = new Color(options.foil ?? (light > 0.3 ? 0x1c3f8f : 0xe9e4d2));
    const material = new MeshStandardMaterial({ color: plastic, map: this.mask, roughness: 1, metalness: 0 });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.foilColor = { value: foil };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vThin;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvThin = 1.0 - smoothstep(0.086, 0.100, length(position.xz));');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 foilColor;\nvarying float vThin;')
        .replace('#include <map_fragment>', `
          vec3 discMask = texture2D(map, vMapUv).rgb;
          float foilAmount = smoothstep(0.25, 0.75, discMask.r);
          vec3 plasticColor = diffuseColor.rgb;
          diffuseColor.rgb = mix(plasticColor, foilColor, foilAmount) * mix(0.03, 1.0, discMask.b);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(discMask.g, 0.24, foilAmount);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.85 * foilAmount;')
        // Billig genomlysning: solen på motsatt sida och himlen lyser upp den tunna plattan, kanten lite mindre.
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          float through = mix(0.05, 0.24, vThin) * (1.0 - foilAmount) * discMask.b;
          vec3 body = plasticColor * sqrt(max(plasticColor, vec3(0.0)));
          #if NUM_DIR_LIGHTS > 0
            float back = max(0.0, dot(-geometryNormal, directionalLights[0].direction));
            reflectedLight.directDiffuse += directionalLights[0].color * back * through * body * RECIPROCAL_PI * 1.6;
          #endif
          #ifdef USE_ENVMAP
            reflectedLight.indirectDiffuse += getIBLIrradiance(-geometryNormal) * through * body * RECIPROCAL_PI;
          #endif`);
    };
    material.customProgramCacheKey = () => 'disc-plastic';
    const mesh = new Mesh(this.geometry, material);
    mesh.name = 'disc';
    mesh.castShadow = true;
    return mesh;
  }
}
