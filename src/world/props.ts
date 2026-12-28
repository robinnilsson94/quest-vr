import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, Group, InstancedMesh, Matrix4,
  Mesh, MeshLambertMaterial, MeshStandardMaterial, Quaternion, SRGBColorSpace, Vector3, type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { forestMask, groundHeight, pathDistance, random } from './layout';

/** Låda med UV i meter, så att träfibrerna får rätt skala och följer längsta sidan. */
function plank(w: number, h: number, d: number, x: number, y: number, z: number, seed: number, rx = 0): BufferGeometry {
  const g = new BoxGeometry(w, h, d);
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  const size = [w, h, d];
  const long = size.indexOf(Math.max(...size));
  for (let i = 0; i < p.count; i++) {
    const c = [p.getX(i), p.getY(i), p.getZ(i)];
    const na = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    const other = [0, 1, 2].find((k) => k !== long && na[k]! < 0.5) ?? 0;
    uv.setXY(i, c[other]! / 1.4 + seed * 0.37, c[long]! / 1.4 + seed * 0.61);
  }
  g.rotateX(rx);
  g.translate(x, y, z);
  return g;
}

function signTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 704;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e9e4d3';
  g.fillRect(0, 0, 1024, 704);
  g.fillStyle = '#24402f';
  g.fillRect(0, 0, 1024, 150);
  g.fillStyle = '#f4f0e2';
  g.font = '700 104px system-ui, sans-serif';
  g.fillText('HÅL 8', 44, 112);
  g.font = '600 64px system-ui, sans-serif';
  g.textAlign = 'right';
  g.fillText('PAR 3   84 m', 980, 100);
  // Karta över hålet
  g.fillStyle = '#a9bd86';
  g.fillRect(44, 190, 936, 470);
  g.strokeStyle = '#d3dba9';
  g.lineCap = 'round';
  g.lineWidth = 120;
  g.beginPath();
  g.moveTo(150, 560);
  g.bezierCurveTo(360, 560, 520, 300, 850, 300);
  g.stroke();
  const rnd = random(8);
  for (let i = 0; i < 90; i++) {
    const x = 60 + rnd() * 900, y = 205 + rnd() * 440;
    const t = Math.min(1, Math.max(0, (x - 150) / 700));
    const mid = 560 - 260 * t * t * (3 - 2 * t);
    if (Math.abs(y - mid) < 95) continue;
    g.fillStyle = rnd() < 0.5 ? '#4d6f46' : '#5f8450';
    g.beginPath();
    g.arc(x, y, 14 + rnd() * 12, 0, 7);
    g.fill();
  }
  g.strokeStyle = '#b8462f';
  g.lineWidth = 7;
  g.setLineDash([22, 18]);
  g.beginPath();
  g.moveTo(150, 560);
  g.bezierCurveTo(360, 560, 520, 300, 850, 300);
  g.stroke();
  g.fillStyle = '#24402f';
  g.fillRect(118, 544, 56, 32);
  g.fillStyle = '#b8462f';
  g.beginPath();
  g.arc(850, 300, 20, 0, 7);
  g.fill();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function flowers(count: number): InstancedMesh {
  // Tusenskönor och smörblommor: små sexhörningar, nästan gratis.
  const pos: number[] = [0, 0.002, 0], color: number[] = [0.95, 0.65, 0.05];
  const index: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    pos.push(Math.cos(a), 0, Math.sin(a));
    color.push(1, 1, 1);
    index.push(0, 1 + ((i + 1) % 6), 1 + i);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const mesh = new InstancedMesh(g, new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), count);
  const rnd = random(31), m = new Matrix4(), q = new Quaternion(), e = new Vector3(), p = new Vector3(), s = new Vector3();
  let n = 0;
  for (let i = 0; i < 20000 && n < count; i++) {
    const a = rnd() * Math.PI * 2, d = 2 + Math.sqrt(rnd()) * 24;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const patch = Math.sin(x * 0.55 + 1) + Math.sin(z * 0.6 + x * 0.2);
    if (patch < 0.75 || forestMask(x, z) > 0.4 || pathDistance(x, z) < 1.1) continue;
    const rough = d > 12.8;
    e.set(rnd() - 0.5, 1.6, rnd() - 0.5).normalize();
    q.setFromUnitVectors(p.set(0, 1, 0), e);
    p.set(x, groundHeight(x, z) + (rough ? 0.2 + rnd() * 0.12 : 0.036 + rnd() * 0.012), z);
    m.compose(p, q, s.setScalar(rough ? 0.012 : 0.0085));
    mesh.setMatrixAt(n++, m);
  }
  mesh.count = n;
  mesh.name = 'blommor';
  return mesh;
}

/** Fast geometri vars skugga bakas i ljuskartan. */
export const SHADOW_CASTERS = ['trä', 'stenar'];

export function createProps(rockGeometries: BufferGeometry[], rock: Texture, wood: Texture): Group {
  const group = new Group();
  const woodMaterial = new MeshStandardMaterial({ map: wood, roughness: 0.85, metalness: 0, color: 0xd9d0c4 });

  const place = (g: BufferGeometry, x: number, z: number, ry: number) => {
    g.rotateY(ry);
    g.translate(x, groundHeight(x, z), z);
    return g;
  };
  // Bänk av grova plank, riktad mot korgen.
  const bench = mergeGeometries([
    plank(1.7, 0.06, 0.17, 0, 0.45, -0.09, 1), plank(1.7, 0.06, 0.17, 0, 0.45, 0.09, 2),
    plank(1.7, 0.15, 0.045, 0, 0.72, -0.235, 3, -0.18), plank(0.1, 0.44, 0.34, -0.62, 0.2, 0, 4), plank(0.1, 0.44, 0.34, 0.62, 0.2, 0, 5),
    plank(0.07, 0.62, 0.05, -0.62, 0.55, -0.2, 6, -0.18), plank(0.07, 0.62, 0.05, 0.62, 0.55, -0.2, 7, -0.18),
  ])!;
  const signX = -8.3, signZ = -12.2, signRy = 0.72;
  const signWood = mergeGeometries([
    plank(0.09, 1.6, 0.09, -0.36, 0.75, 0, 8), plank(0.09, 1.6, 0.09, 0.36, 0.75, 0, 9),
    plank(0.98, 0.035, 0.24, 0, 1.6, 0.02, 10, 0.2), plank(0.84, 0.58, 0.03, 0, 1.2, 0.055, 11),
  ])!;
  // Kantstockar vid utkastplatsen
  const tee = mergeGeometries([plank(0.12, 0.1, 3.2, -0.85, 0.02, 0, 12), plank(0.12, 0.1, 3.2, 0.85, 0.02, 0, 13), plank(1.6, 0.1, 0.12, 0, 0.02, -1.6, 14)])!;
  const woodMesh = new Mesh(
    mergeGeometries([place(bench, 7.7, -10.9, -0.61), place(signWood, signX, signZ, signRy), place(tee, -10.6, -13.6, 0.95)])!, woodMaterial);
  woodMesh.name = 'trä';
  group.add(woodMesh);

  const board = new BufferGeometry();
  board.setAttribute('position', new BufferAttribute(new Float32Array([-0.39, 0.93, 0.0725, 0.39, 0.93, 0.0725, 0.39, 1.466, 0.0725, -0.39, 1.466, 0.0725]), 3));
  board.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  board.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  board.setIndex([0, 1, 2, 0, 2, 3]);
  const sign = new Mesh(place(board, signX, signZ, signRy), new MeshStandardMaterial({ map: signTexture(), roughness: 0.45, metalness: 0 }));
  sign.name = 'skylt';
  group.add(sign);

  const rockMaterial = new MeshLambertMaterial({ map: rock, vertexColors: true, color: 0xe6e2d8 });
  const at = [
    [[-13.2, -10.2, 0.4, 0.55], [15.6, -10.8, 2.0, 0.8], [17.2, 6.2, 1.1, 0.7], [-15.6, 11.5, 4.1, 0.6]],
    [[-14.2, -9.6, 2.4, 0.42], [12.0, -19.0, 0.3, 0.9], [-18.6, 1.0, 3.0, 0.75], [15.0, -11.9, 5.0, 0.35]],
  ] as const;
  const m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), v = new Vector3(), s = new Vector3();
  const rocks = rockGeometries.flatMap((g, i) => at[i]!.map(([x, z, r, k]) =>
    g.clone().applyMatrix4(m.compose(v.set(x, groundHeight(x, z) - 0.06 * k, z), q.setFromAxisAngle(up, r), s.setScalar(k)))));
  const rockMesh = new Mesh(mergeGeometries(rocks)!, rockMaterial);
  rockMesh.name = 'stenar';
  group.add(rockMesh, flowers(300));

  group.traverse((o) => {
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  });
  return group;
}
