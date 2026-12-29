import { Horse, Stations } from './challenges';
import type { ShotId, ThrowInfo } from './shots';

/** Spellägenas regler, utan beroende av grafik. Avstånd i meter, tid i sekunder. */
export type ModeId = 'classic' | 'practice' | 'ladder' | 'timed' | 'stations' | 'horse';

export const MODES: readonly { id: ModeId; name: string; detail: string }[] = [
  { id: 'classic', name: 'Klassisk', detail: '20 puttar. Satt putt? Backa en meter.' },
  { id: 'practice', name: 'Träning', detail: 'Putta fritt från valt avstånd.' },
  { id: 'ladder', name: 'Stegen', detail: 'Sätt den för att få gå vidare.' },
  { id: 'timed', name: 'Tidspress', detail: 'Sätt så många du kan på en minut.' },
  { id: 'stations', name: 'Stationer', detail: 'Vänsterhand, hyzer, knästående …' },
  { id: 'horse', name: 'HORSE', detail: 'Utmana Kim och härma kasten.' },
];

export interface Stat {
  label: string;
  value: string;
}

export interface GameMode {
  readonly id: ModeId | 'tutorial';
  /** Avståndet som nästa kast ska göras från. I rummet är det bara ett mål. */
  readonly distance: number;
  /** Grader runt korgen från den vanliga puttplatsen. */
  readonly angle?: number;
  /** Krav på hur nästa kast ska göras. */
  readonly shot?: ShotId;
  /** Vems tur det är. Utan värde är det alltid spelarens. */
  readonly turn?: 'player' | 'friend';
  readonly finished: boolean;
  /** Satta i rad. */
  readonly streak: number;
  /** 0 = inget rekord än. */
  readonly record: number;
  /** Sant om nästa kast får göras så fort det förra är avgjort. */
  readonly rapid: boolean;
  /** Anropas när en disc släpps. */
  release(): void;
  /** `from` är det verkliga avståndet i rummet. Returnerar tavlans rubrik. */
  register(made: boolean, from?: number, info?: ThrowInfo): string;
  /** Klockan. Sant om visningen har ändrats. */
  tick(dt: number, discInAir: boolean): boolean;
  stats(): readonly Stat[];
  /** Text längst ned på tavlan i stället för kontrollhjälpen. */
  hint?(): string;
  summary(): string;
  restart(): void;
}

export const PUTTS = 20;
export const MIN_DISTANCE = 3;
/** Slutet på cirkel 2. */
export const MAX_DISTANCE = 20;
const START = 5;

export function meters(value: number): string {
  return `${String(value).replace('.', ',')} m`;
}

/** Avrundar till närmaste halva meter. */
export function roundDistance(value: number): number {
  return Math.round(value * 2) / 2;
}

/** 20 puttar. Sätter du får du avståndet i poäng och backar en meter, annars går du fram en meter. */
export class Classic implements GameMode {
  readonly id = 'classic';
  readonly rapid = false;
  distance = START;
  score = 0;
  thrown = 0;
  made = 0;
  streak = 0;

  constructor(public record = 0) {}

  get finished(): boolean {
    return this.thrown >= PUTTS;
  }

  release(): void {}

  register(made: boolean, from = this.distance): string {
    if (this.finished) return '';
    this.thrown++;
    if (!made) {
      this.streak = 0;
      this.distance = Math.max(MIN_DISTANCE, this.distance - 1);
      return 'Miss';
    }
    this.made++;
    this.streak++;
    this.score += from;
    this.record = Math.max(this.record, this.score);
    this.distance = Math.min(MAX_DISTANCE, this.distance + 1);
    const points = String(from).replace('.', ',');
    return this.streak >= 3 ? `${this.streak} i rad! +${points}` : `Satt! +${points}`;
  }

  tick(): boolean {
    return false;
  }

  stats(): Stat[] {
    return [
      { label: 'Poäng', value: String(this.score).replace('.', ',') },
      { label: 'Putt', value: `${Math.min(this.thrown + 1, PUTTS)}/${PUTTS}` },
      { label: 'Rekord', value: this.record ? String(this.record).replace('.', ',') : '–' },
    ];
  }

  summary(): string {
    return `Klart! ${String(this.score).replace('.', ',')} p, ${this.made} av ${PUTTS}`;
  }

  restart(): void {
    this.distance = START;
    this.score = this.thrown = this.made = this.streak = 0;
  }
}

export const LADDER = [3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20] as const;
/** Kortare steg som ryms i ett vardagsrum. */
export const ROOM_LADDER = [1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] as const;

/** Varje steg måste sättas innan nästa. Färst kast vinner. */
export class Ladder implements GameMode {
  readonly id = 'ladder';
  readonly rapid = false;
  thrown = 0;
  streak = 0;
  private step = 0;

  constructor(public record = 0, private readonly steps: readonly number[] = LADDER) {}

  get distance(): number {
    return this.steps[Math.min(this.step, this.steps.length - 1)]!;
  }

  get finished(): boolean {
    return this.step >= this.steps.length;
  }

  release(): void {}

  register(made: boolean, from = this.distance): string {
    if (this.finished) return '';
    this.thrown++;
    if (!made) {
      this.streak = 0;
      return 'Miss, försök igen';
    }
    if (from < this.distance) return `För nära! Backa till ${meters(this.distance)}`;
    this.streak++;
    this.step++;
    if (!this.finished) return `Satt! Nu ${meters(this.distance)}`;
    this.record = this.record ? Math.min(this.record, this.thrown) : this.thrown;
    return this.summary();
  }

  tick(): boolean {
    return false;
  }

  stats(): Stat[] {
    return [
      // I rummet går spelaren själv till rätt avstånd och behöver se målet.
      this.steps === ROOM_LADDER
        ? { label: 'Mål', value: meters(this.distance) }
        : { label: 'Steg', value: `${Math.min(this.step + 1, this.steps.length)}/${this.steps.length}` },
      { label: 'Kast', value: String(this.thrown) },
      { label: 'Rekord', value: this.record ? String(this.record) : '–' },
    ];
  }

  summary(): string {
    return `Klart på ${this.thrown} kast!`;
  }

  restart(): void {
    this.step = this.thrown = this.streak = 0;
  }
}

export const PRACTICE_DISTANCES = [5, 8, 10, 12, 14, 16, 18, 20] as const;

/** Fritt antal puttar från ett valt avstånd, ut till slutet på cirkel 2. Rekordet är längsta satta putten. */
export class Practice implements GameMode {
  readonly id = 'practice';
  readonly rapid = false;
  readonly finished = false;
  made = 0;
  thrown = 0;
  streak = 0;

  constructor(public record = 0, public distance = 10) {}

  release(): void {}

  /** Nytt avstånd börjar om räkningen. */
  choose(distance: number): void {
    this.distance = distance;
    this.restart();
  }

  register(made: boolean): string {
    this.thrown++;
    if (!made) {
      this.streak = 0;
      return 'Miss';
    }
    this.made++;
    this.streak++;
    this.record = Math.max(this.record, this.distance);
    return this.streak >= 3 ? `${this.streak} i rad!` : 'Satt!';
  }

  tick(): boolean {
    return false;
  }

  stats(): Stat[] {
    return [
      { label: 'Satta', value: `${this.made}/${this.thrown}` },
      { label: 'I rad', value: String(this.streak) },
      { label: 'Längsta', value: this.record ? meters(this.record) : '–' },
    ];
  }

  summary(): string {
    return '';
  }

  restart(): void {
    this.made = this.thrown = this.streak = 0;
  }
}

export const TIME_LIMIT = 60;

/** Sätt så många som möjligt på 60 sekunder. Klockan startar vid första kastet. */
export class Timed implements GameMode {
  readonly id = 'timed';
  readonly rapid = true;
  readonly distance = START;
  finished = false;
  made = 0;
  thrown = 0;
  streak = 0;
  private left = TIME_LIMIT;
  private running = false;

  constructor(public record = 0) {}

  get secondsLeft(): number {
    return Math.ceil(this.left);
  }

  release(): void {
    if (!this.finished) this.running = true;
  }

  register(made: boolean): string {
    if (this.finished) return '';
    this.thrown++;
    if (!made) {
      this.streak = 0;
      return 'Miss';
    }
    this.made++;
    this.streak++;
    this.record = Math.max(this.record, this.made);
    return this.streak >= 3 ? `${this.streak} i rad!` : 'Satt!';
  }

  /** En disc som redan är i luften när tiden tar slut får räknas. */
  tick(dt: number, discInAir: boolean): boolean {
    if (!this.running) return false;
    const before = this.secondsLeft;
    this.left = Math.max(0, this.left - dt);
    if (this.left === 0 && !discInAir) {
      this.running = false;
      this.finished = true;
      return true;
    }
    return this.secondsLeft !== before;
  }

  stats(): Stat[] {
    return [
      { label: 'Tid', value: `${this.secondsLeft} s` },
      { label: 'Satta', value: `${this.made}/${this.thrown}` },
      { label: 'Rekord', value: this.record ? String(this.record) : '–' },
    ];
  }

  summary(): string {
    return `Tiden ute! ${this.made} satta`;
  }

  restart(): void {
    this.left = TIME_LIMIT;
    this.finished = this.running = false;
    this.made = this.thrown = this.streak = 0;
  }
}

export function createMode(id: ModeId, record: number, room: boolean, practiceDistance = 10): GameMode {
  if (id === 'ladder') return new Ladder(record, room ? ROOM_LADDER : LADDER);
  if (id === 'stations') return new Stations(record, room);
  if (id === 'practice' && !room) return new Practice(record, practiceDistance);
  // HORSE spelas mot medspelaren, som bara finns på banorna.
  if (id === 'horse' && !room) return new Horse(record);
  return id === 'timed' ? new Timed(record) : new Classic(record);
}
