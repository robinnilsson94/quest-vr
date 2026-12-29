/** Mätsida: laddar, ritar och frigör banorna. Styrs utifrån via window.perf. */
import { ACESFilmicToneMapping, InstancedBufferAttribute, Mesh, NeutralToneMapping, PerspectiveCamera, Vector3, WebGLRenderer } from 'three';
import { COURSES, type Course, type CourseId } from '../../src/world/courses';

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(960, 640);
renderer.toneMapping = new URLSearchParams(location.search).get('tone') === 'neutral' ? NeutralToneMapping : ACESFilmicToneMapping;
document.body.append(renderer.domElement);
const camera = new PerspectiveCamera(75, 960 / 640, 0.05, 400);
const wind = new Vector3(0.6, 0, 0.3);
let course: Course | null = null;

/** Rutnätsbuffertar som three annars tömmer efter uppladdning. */
const touched: InstancedBufferAttribute[] = [];

const perf = {
  renderer,
  memory: () => ({ ...renderer.info.memory, programs: renderer.info.programs?.length }),
  async load(id: CourseId, quality: 'high' | 'low' = 'high') {
    course = await COURSES.find((c) => c.id === id)!.load(renderer, { quality });
    renderer.toneMappingExposure = course.exposure;
    touched.length = 0;
    course.scene.traverse((o) => {
      if (o instanceof Mesh) for (const a of Object.values(o.geometry.attributes)) if (a instanceof InstancedBufferAttribute) touched.push(a);
    });
  },
  draw(yaw = 0, pitch = -0.12, z = 5) {
    camera.position.set(0, 1.65, z);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    course!.update(3, wind, camera);
    renderer.render(course!.scene, camera);
    return { ...renderer.info.render };
  },
  /** Medeltid för en bild i ms; gl.finish + läsning tvingar fram allt arbete. */
  time(n = 6) {
    const gl = renderer.getContext(), px = new Uint8Array(4);
    this.draw();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t = performance.now();
    for (let i = 0; i < n; i++) { this.draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
    return (performance.now() - t) / n;
  },
  /** Bara update(), med huvudet i ständig rörelse så att gallringen körs varje gång. */
  spin(n: number) {
    for (let i = 0; i < n; i++) {
      camera.rotation.y += 0.05;
      camera.updateMatrixWorld();
      course!.update(i * 0.014, wind, camera);
      for (const a of touched) a.clearUpdateRanges();
    }
  },
  drop() { course!.dispose(); course = null; },
};
Object.assign(window, { perf });
