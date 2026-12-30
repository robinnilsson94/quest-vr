/** Kims promenader fram till korgen för att hämta discar, utan beroende av grafik. Allt i korgens rymd, meter och sekunder. */

/** En disc som ligger ute, på marken eller i korgen. */
export interface Lying {
  readonly mesh: { readonly position: { readonly x: number; readonly z: number } };
  readonly inBasket: boolean;
}

/** Var spelaren puttar från. Vinkeln i radianer runt korgen. */
export interface PuttLine {
  readonly distance: number;
  readonly angle: number;
}

export type WalkAct = 'stand' | 'walk' | 'pickup' | 'reach';

/** Tider ur klippen i player.glb. */
export interface PickTimes {
  readonly take: number;
  readonly stow: number;
  readonly end: number;
}

interface Point { x: number; z: number }

/** Kims plats i puttlinjens rymd: korgen i origo och spelaren på (0, avståndet). */
const HOME = { x: -1.7, back: 0.2 } as const;
const SPEED = 1.35;
const ACCELERATION = 2.4;
const TURN = 4.2;
/** Från fötterna till discen som ska plockas upp. */
const REACH = 0.62;
const BASKET_REACH = 0.86;
/** Handen når ned lite till höger om fötterna, så Kim vänder sig så mycket åt vänster. */
const HAND_SIDE = 0.24;
/** Närmare korgens mitt än så går Kim aldrig. */
const CLEAR = 0.76;
const DETOUR = 1.1;
/** Kim går över puttlinjen bakom korgen, aldrig framför. */
const BEHIND = -1.3;
/** Så länge väntar Kim på någon som står i vägen innan Kim går runt, och hur långt åt sidan. */
const PATIENCE = 1;
const ASIDE = 1;
const FAR = 7;
const CARRY = 5;
/** Kim går efter ungefär vart tredje eget kast, och när så här många discar ligger på marken. */
const EVERY = 3;
const MANY = 3;

export function toLine(x: number, z: number, angle: number, out: Point = { x: 0, z: 0 }): Point {
  const c = Math.cos(angle), s = Math.sin(angle);
  out.x = x * c - z * s;
  out.z = x * s + z * c;
  return out;
}

export function fromLine(x: number, z: number, angle: number, out: Point = { x: 0, z: 0 }): Point {
  return toLine(x, z, -angle, out);
}

/** Vägen i puttlinjens rymd, runt korgen och aldrig över linjen mellan korgen och spelaren. */
export function route(from: Point, to: Point): Point[] {
  const points: Point[] = [];
  const crossing = from.x * to.x < 0 ? from.z + ((to.z - from.z) * from.x) / (from.x - to.x) : -Infinity;
  if (crossing > BEHIND) {
    if (from.z > BEHIND) points.push({ x: Math.sign(from.x) * DETOUR, z: BEHIND });
    if (to.z > BEHIND) points.push({ x: Math.sign(to.x) * DETOUR, z: BEHIND });
  }
  points.push(to);
  let a = from;
  for (let i = 0; i < points.length; i++) {
    const b = points[i]!;
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, -(a.x * dx + a.z * dz) / (dx * dx + dz * dz || 1)));
    const x = a.x + dx * t, z = a.z + dz * t, near = Math.hypot(x, z);
    if (t > 0 && t < 1 && near < CLEAR) {
      // Rakt genom mitten finns ingen närmaste sida; ta den bort från spelaren.
      const side = near > 0.05 ? { x: x / near, z: z / near } : dz * dz > dx * dx ? { x: -1, z: 0 } : { x: 0, z: -1 };
      points.splice(i++, 0, { x: side.x * DETOUR, z: side.z * DETOUR });
    }
    a = b;
  }
  return points;
}

export class FriendWalk {
  x = 0;
  z = 0;
  /** Riktningen som i Object3D.rotation.y; 0 är mot -Z. */
  yaw = 0;
  act: WalkAct = 'stand';
  /** Farten som gången ska visas i. */
  pace = 0;
  private line: PuttLine = { distance: 5, angle: 0 };
  private state: 'home' | 'walk' | 'face' | 'pick' | 'hurt' = 'home';
  private readonly claims = new Set<Lying>();
  private path: Point[] = [];
  private spot: Lying | null = null;
  private speed = 0;
  private timer = 0;
  private waited = 0;
  private taken = false;
  private stowed = false;
  private carried = 0;
  /** Så att Kims första kast i spelet hämtas. */
  private throws = EVERY - 1;

  /** `lying` är spelets egen lista. `onTake` anropas när handen når discen och `onStow` när den läggs i andra handen. */
  constructor(
    private readonly lying: readonly Lying[],
    private readonly times: PickTimes,
    private readonly onTake: (spot: Lying) => void,
    private readonly onStow: () => void,
    private readonly flat: (x: number, z: number) => boolean = () => true,
  ) {}

  get away(): boolean {
    return this.state !== 'home';
  }

  /** Sant för discar i korgen som Kim är på väg att hämta. */
  claimed(spot: Lying): boolean {
    return this.claims.has(spot);
  }

  /** Efter ett avgjort kast: ska Kim gå fram nu? */
  wantsToGo(thrower: 'player' | 'friend'): boolean {
    if (thrower === 'friend') this.throws++;
    const reachable = this.lying.filter((spot) => this.reachable(spot));
    const many = reachable.filter((spot) => !spot.inBasket).length >= MANY;
    return !this.away && reachable.length > 0 && (many || (thrower === 'friend' && this.throws >= EVERY));
  }

  /** Ställer Kim på sin plats direkt. */
  goHome(line: PuttLine): void {
    this.line = line;
    const { x, z } = this.home();
    this.x = x;
    this.z = z;
    this.yaw = Math.atan2(x, z);
    this.arrive();
  }

  /** Spelaren har flyttats medan Kim är ute. Falskt om Kim nu skulle stå i vägen. */
  moveHome(line: PuttLine): boolean {
    this.line = line;
    const at = toLine(this.x, this.z, line.angle);
    const onLine = Math.abs(at.x) < 0.5 && at.z > 0;
    const nearPlayer = Math.hypot(at.x, at.z - line.distance) < 1.1;
    if (onLine || nearPlayer || this.nearBoard(at, 0.8)) return false;
    if (this.state === 'walk') this.next();
    return true;
  }

  start(): void {
    if (this.away) return;
    this.throws = 0;
    this.carried = 0;
    this.speed = 0;
    this.next();
  }

  /** Kim fick en disc på sig och stannar en stund. */
  interrupt(seconds: number): void {
    if (!this.away) return;
    if (this.taken && !this.stowed) this.stow();
    this.state = 'hurt';
    this.act = 'stand';
    this.timer = seconds;
    this.speed = this.pace = 0;
  }

  /** `player` är spelarens huvud, som Kim inte går in i. */
  update(dt: number, player: Point): void {
    switch (this.state) {
      case 'home':
        return;
      case 'hurt':
        this.timer -= dt;
        if (this.timer <= 0) this.next();
        return;
      case 'walk':
        return this.walk(dt, player);
      case 'face':
        return this.face(dt);
      case 'pick':
        return this.pick(dt);
    }
  }

  private walk(dt: number, player: Point): void {
    if (this.spot && !this.taken && !this.lying.includes(this.spot)) return this.next();
    let goal = this.path[0]!;
    let dx = goal.x - this.x, dz = goal.z - this.z, left = Math.hypot(dx, dz);
    if (this.path.length > 1 && left < 0.3) {
      this.path.shift();
      goal = this.path[0]!;
      dx = goal.x - this.x;
      dz = goal.z - this.z;
      left = Math.hypot(dx, dz);
    }
    const last = this.path.length === 1;
    if (last && left < 0.004) {
      this.speed = 0;
      this.state = 'face';
      return this.face(dt);
    }
    const off = this.turn(Math.atan2(-dx, -dz), dt);
    const ahead = Math.hypot(this.x + (dx / left) * 0.5 - player.x, this.z + (dz / left) * 0.5 - player.z);
    const blocked = ahead < 0.6 && dx * (player.x - this.x) + dz * (player.z - this.z) > 0;
    this.waited = blocked ? this.waited + dt : 0;
    if (this.waited > PATIENCE) {
      this.waited = 0;
      if (last && !this.spot && Math.hypot(goal.x - player.x, goal.z - player.z) < 0.9) this.state = 'face'; // platsen är upptagen
      else this.path.unshift(this.aside(player, dx / left, dz / left));
    }
    const top = blocked ? 0 : SPEED * Math.max(0, Math.min(1, (Math.cos(off) - 0.5) * 2.5));
    const wanted = last ? Math.min(top, Math.sqrt(2 * ACCELERATION * left)) : top;
    this.speed += Math.max(-ACCELERATION * 1.6 * dt, Math.min(ACCELERATION * dt, wanted - this.speed));
    const move = Math.min(left, Math.max(this.speed, blocked ? 0 : 0.06) * dt);
    this.x += (dx / left) * move;
    this.z += (dz / left) * move;
    this.stride(Math.abs(off) > 0.3 ? 0.5 : this.speed);
  }

  /** En punkt vid sidan av den som står i vägen, på den sida som är längst från puttlinjen. */
  private aside(player: Point, x: number, z: number): Point {
    const a = { x: player.x - z * ASIDE, z: player.z + x * ASIDE }, b = { x: player.x + z * ASIDE, z: player.z - x * ASIDE };
    const offLine = (p: Point): number => Math.abs(toLine(p.x, p.z, this.line.angle).x) + (Math.hypot(p.x, p.z) < CLEAR ? -9 : 0);
    return offLine(a) > offLine(b) ? a : b;
  }

  private face(dt: number): void {
    const target = this.spot ? this.spot.inBasket ? { x: 0, z: 0 } : this.spot.mesh.position : { x: 0, z: 0 };
    const off = this.turn(Math.atan2(this.x - target.x, this.z - target.z) + (this.spot ? HAND_SIDE : 0), dt);
    this.stride(Math.abs(off) > 0.25 ? 0.5 : 0);
    if (Math.abs(off) > 0.05) return;
    if (!this.spot) return this.arrive();
    if (!this.lying.includes(this.spot)) return this.next();
    this.state = 'pick';
    this.act = this.spot.inBasket ? 'reach' : 'pickup';
    this.timer = this.pace = 0;
    this.taken = this.stowed = false;
  }

  private pick(dt: number): void {
    this.timer += dt;
    const { take, stow, end } = this.times;
    if (!this.taken) {
      if (!this.lying.includes(this.spot!)) return this.next();
      if (this.timer < take) return;
      this.taken = true;
      this.claims.delete(this.spot!);
      this.onTake(this.spot!);
    }
    if (!this.stowed && this.timer >= stow) this.stow();
    if (this.timer >= end) this.next();
  }

  private stow(): void {
    this.stowed = true;
    this.carried++;
    this.onStow();
  }

  /** Närmaste disc som går att nå, annars hem. */
  private next(): void {
    this.claims.clear();
    this.spot = null;
    this.taken = this.stowed = false;
    this.state = 'walk';
    const from = toLine(this.x, this.z, this.line.angle);
    let best = Infinity;
    if (this.carried < CARRY) {
      for (const spot of this.lying) {
        if (!this.reachable(spot)) continue;
        this.claims.add(spot);
        const way = route(from, this.standAt(spot, from));
        let length = 0, a = from;
        for (const b of way) { length += Math.hypot(b.x - a.x, b.z - a.z); a = b; }
        if (length >= best) continue;
        best = length;
        this.spot = spot;
        this.path = way;
      }
    }
    if (!this.spot) this.path = route(from, { x: HOME.x, z: this.line.distance + HOME.back });
    this.path = this.path.map((p) => fromLine(p.x, p.z, this.line.angle));
    this.stride(this.speed);
  }

  private arrive(): void {
    this.state = 'home';
    this.act = 'stand';
    this.speed = this.pace = this.carried = 0;
    this.spot = null;
    this.taken = this.stowed = false;
    this.claims.clear();
  }

  private home(): Point {
    return fromLine(HOME.x, this.line.distance + HOME.back, this.line.angle);
  }

  private nearBoard(at: Point, margin: number): boolean {
    return Math.hypot(at.x - 1.95, at.z - this.line.distance + 1.75) < margin;
  }

  private reachable(spot: Lying): boolean {
    if (spot.inBasket) return true;
    const { x, z } = spot.mesh.position;
    const at = toLine(x, z, this.line.angle);
    if (Math.hypot(x, z) > FAR || !this.flat(x, z)) return false;
    if (at.z > this.line.distance - 1.4 && Math.abs(at.x) < 1.4) return false; // vid spelarens fötter
    return !(at.x > 0 && at.z > this.line.distance - 3); // bakom tavlan
  }

  /** Var Kim ställer sig för att nå discen, i puttlinjens rymd. */
  private standAt(spot: Lying, from: Point): Point {
    if (spot.inBasket) return { x: -0.97 * BASKET_REACH, z: -0.24 * BASKET_REACH };
    const { x, z } = toLine(spot.mesh.position.x, spot.mesh.position.z, this.line.angle);
    const rho = Math.hypot(x, z);
    let to: Point;
    if (Math.abs(x) < 1 && z > -0.3) to = { x: x + (x > 0.15 ? REACH : -REACH), z }; // vid sidan av linjen
    else if (rho < 1.2) to = { x: x + (x / rho) * REACH, z: z + (z / rho) * REACH };
    else {
      const away = Math.hypot(from.x - x, from.z - z) || 1;
      to = { x: x + ((from.x - x) / away) * REACH, z: z + ((from.z - z) / away) * REACH };
    }
    const near = Math.hypot(to.x, to.z);
    return near < CLEAR ? { x: (to.x / near) * CLEAR, z: (to.z / near) * CLEAR } : to;
  }

  private turn(wanted: number, dt: number): number {
    const off = Math.atan2(Math.sin(wanted - this.yaw), Math.cos(wanted - this.yaw));
    const step = Math.sign(off) * Math.min(Math.abs(off), TURN * dt * Math.min(1, 0.25 + Math.abs(off) * 1.6));
    this.yaw += step;
    return off - step;
  }

  private stride(pace: number): void {
    this.pace = pace;
    this.act = pace > 0.04 ? 'walk' : 'stand';
  }
}
