import {
  BoxGeometry,
  CircleGeometry,
  Color,
  DirectionalLight,
  Fog,
  GridHelper,
  HemisphereLight,
  Mesh,
  MeshLambertMaterial,
  RingGeometry,
  Scene,
} from 'three';

const SKY = 0x101826;

/** En stillastående värld med tydligt golv och fasta riktmärken, vilket motverkar åksjuka. */
export function createWorld(): Scene {
  const scene = new Scene();
  scene.background = new Color(SKY);
  scene.fog = new Fog(SKY, 8, 22);

  scene.add(new HemisphereLight(0xdfeaff, 0x35415a, 2.2));
  const sun = new DirectionalLight(0xfff1dc, 1.6);
  sun.position.set(3, 6, 2);
  scene.add(sun);

  const floor = new Mesh(new CircleGeometry(22, 48), new MeshLambertMaterial({ color: 0x2b3a52 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  // Rutor på 1 m så att du kan bedöma om skalan stämmer.
  const grid = new GridHelper(40, 40, 0x6f86a8, 0x465a78);
  grid.position.y = 0.004;
  scene.add(grid);

  const startRing = new Mesh(
    new RingGeometry(0.42, 0.46, 48),
    new MeshLambertMaterial({ color: 0xffb454 }),
  );
  startRing.rotation.x = -Math.PI / 2;
  startRing.position.y = 0.008;
  scene.add(startRing);

  const pillarGeometry = new BoxGeometry(0.5, 1, 0.5);
  const pillarMaterial = new MeshLambertMaterial({ color: 0x6a80a3 });
  for (let i = 0; i < 8; i++) {
    const angle = ((i + 0.5) / 8) * Math.PI * 2;
    const height = 1.2 + (i % 3) * 0.7;
    const pillar = new Mesh(pillarGeometry, pillarMaterial);
    pillar.scale.y = height;
    pillar.position.set(Math.sin(angle) * 6, height / 2, -Math.cos(angle) * 6);
    pillar.rotation.y = -angle;
    scene.add(pillar);
  }

  return scene;
}
