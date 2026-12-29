import {
  LinearFilter, LinearMipmapLinearFilter, Mesh, NoToneMapping, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderTarget,
  type IUniform, type RenderTargetOptions, type WebGLRenderer,
} from 'three';

/**
 * Kör ritningar till egna ytor. Banor byts mitt i en VR-session, och då skulle three annars
 * använda headsetets kameror och vyrutor även här.
 */
export function offscreen<T>(renderer: WebGLRenderer, draw: () => T): T {
  const target = renderer.getRenderTarget(), xr = renderer.xr.enabled, tone = renderer.toneMapping, shadows = renderer.shadowMap.autoUpdate;
  renderer.xr.enabled = false;
  renderer.toneMapping = NoToneMapping;
  renderer.shadowMap.autoUpdate = false;
  try {
    return draw();
  } finally {
    renderer.xr.enabled = xr;
    renderer.toneMapping = tone;
    renderer.shadowMap.autoUpdate = shadows;
    renderer.setRenderTarget(target);
  }
}

/**
 * Räknar ut en karta en gång vid laddning, så att markens shader slipper göra det per pixel.
 * `body` är GLSL som sätter `result` (vec4) utifrån `uv`.
 */
export function bakeMap(renderer: WebGLRenderer, size: number, pars: string, body: string, uniforms: Record<string, IUniform>, options: RenderTargetOptions = {}, height = size): WebGLRenderTarget {
  const target = new WebGLRenderTarget(size, height, {
    depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, ...options,
  });
  const material = new ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `${pars}\nvarying vec2 vUv;\nvoid main() {\nvec2 uv = vUv;\nvec4 result;\n${body}\ngl_FragColor = result;\n}`,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new Scene();
  scene.add(quad);
  offscreen(renderer, () => {
    renderer.setRenderTarget(target);
    renderer.render(scene, new OrthographicCamera());
  });
  quad.geometry.dispose();
  material.dispose();
  return target;
}
