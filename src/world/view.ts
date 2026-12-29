import { Vector3, type Camera } from 'three';

const forward = new Vector3();

/** Horisontell siktkon för grov gallring per instans. Marginalen täcker båda ögonen och en bildrutas fördröjning. */
export class ViewCone {
  x = 0;
  z = 0;
  private dx = 0;
  private dz = -1;
  private cos = -1;
  private lastX = 1e9;
  private lastZ = 0;
  private lastDx = 0;
  private lastDz = 0;

  /** Sant om vyn ändrats så mycket att instanserna ska gallras om. */
  update(camera: Camera): boolean {
    const e = camera.matrixWorld.elements;
    this.x = e[12]!;
    this.z = e[14]!;
    forward.set(-e[8]!, -e[9]!, -e[10]!);
    const h = Math.sqrt(forward.x * forward.x + forward.z * forward.z);
    // Tittar man brant ned eller upp vidgas konen tills allt är med.
    const steep = Math.abs(forward.y);
    this.cos = steep > 0.94 ? -1 : Math.cos(((60 + 22 * steep) * Math.PI) / 180);
    if (h > 1e-3) {
      this.dx = forward.x / h;
      this.dz = forward.z / h;
    }
    const moved = (this.x - this.lastX) ** 2 + (this.z - this.lastZ) ** 2 > 0.04;
    const turned = this.dx * this.lastDx + this.dz * this.lastDz < 0.9994;
    if (!moved && !turned) return false;
    this.lastX = this.x;
    this.lastZ = this.z;
    this.lastDx = this.dx;
    this.lastDz = this.dz;
    return true;
  }

  sees(x: number, z: number, radius: number): boolean {
    const px = x - this.x, pz = z - this.z;
    // Math.hypot lägger ett tal på heapen per anrop; här körs det för varje ruta gräs.
    const close = radius + 1.8;
    if (px * px + pz * pz < close * close) return true;
    // Förskjut konens spets bakåt så att objekt med utsträckning inte försvinner i kanten.
    const back = radius * 1.3;
    const qx = px + this.dx * back, qz = pz + this.dz * back;
    return qx * this.dx + qz * this.dz > this.cos * Math.sqrt(qx * qx + qz * qz);
  }
}
