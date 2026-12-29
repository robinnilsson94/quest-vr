import { meters, type GameMode, type Stat } from './modes';
import { SHOTS, shot, type ShotId, type ThrowInfo } from './shots';

interface Station {
  distance: number;
  /** Grader runt korgen från den vanliga puttplatsen, positivt åt höger. */
  angle: number;
  shot: ShotId;
}

export const STATIONS: readonly Station[] = [
  { distance: 4, angle: 0, shot: 'free' },
  { distance: 4, angle: -35, shot: 'left' },
  { distance: 5, angle: 30, shot: 'hyzer' },
  { distance: 5, angle: -20, shot: 'anhyzer' },
  { distance: 4, angle: 45, shot: 'kneel' },
  { distance: 6, angle: 0, shot: 'high' },
  { distance: 5, angle: -45, shot: 'forehand' },
  { distance: 6, angle: 20, shot: 'left' },
  { distance: 8, angle: -30, shot: 'hyzer' },
  { distance: 10, angle: 0, shot: 'free' },
  // Cirkel 2
  { distance: 12, angle: 0, shot: 'free' },
  { distance: 15, angle: 0, shot: 'free' },
  { distance: 20, angle: 0, shot: 'free' },
];
const TRIES = 3;

/** Tretton stationer med var sitt krav. Tre försök på varje: 3, 2 eller 1 poäng. */
export class Stations implements GameMode {
  readonly id = 'stations';
  readonly rapid = false;
  readonly turn = 'player';
  streak = 0;
  score = 0;
  private index = 0;
  private tries = 0;

  constructor(public record = 0, private readonly room = false) {}

  private get station(): Station {
    return STATIONS[Math.min(this.index, STATIONS.length - 1)]!;
  }

  get distance(): number {
    return this.room ? Math.min(3.5, this.station.distance / 2) : this.station.distance;
  }

  get angle(): number {
    return this.station.angle;
  }

  get shot(): ShotId {
    return this.station.shot;
  }

  get finished(): boolean {
    return this.index >= STATIONS.length;
  }

  release(): void {}

  register(made: boolean, from = this.distance, info?: ThrowInfo): string {
    if (this.finished) return '';
    // Fel stil är ett förbrukat försök, annars går kravet att chansa förbi.
    const styled = !info || shot(this.shot).valid(info);
    const near = from < this.distance;
    this.tries++;
    if (made && styled && !near) {
      const points = TRIES + 1 - this.tries;
      this.score += points;
      this.streak++;
      this.record = Math.max(this.record, this.score);
      this.next();
      return `Klarat! +${points}`;
    }
    this.streak = 0;
    const reason = !styled ? 'Fel stil' : near ? `Backa till ${meters(this.distance)}` : 'Miss';
    if (this.tries < TRIES) return `${reason}, ${TRIES - this.tries} försök kvar`;
    this.next();
    return `${reason}, nästa station`;
  }

  private next(): void {
    this.index++;
    this.tries = 0;
  }

  tick(): boolean {
    return false;
  }

  stats(): Stat[] {
    return [
      { label: 'Station', value: `${Math.min(this.index + 1, STATIONS.length)}/${STATIONS.length}` },
      { label: 'Poäng', value: String(this.score) },
      { label: 'Rekord', value: this.record ? String(this.record) : '–' },
    ];
  }

  hint(): string {
    return `${shot(this.shot).rule}\nFörsök ${this.tries + 1} av ${TRIES}   A/X: meny`;
  }

  summary(): string {
    return `Klart! ${this.score} av ${STATIONS.length * TRIES} poäng`;
  }

  restart(): void {
    this.index = this.tries = this.streak = this.score = 0;
  }
}

const WORD = 'HORSE';
export const HORSE_DISTANCES = [3, 5, 7, 10, 12, 15, 18, 20] as const;
type Side = 'player' | 'friend';

/** Den som bestämmer väljer kast och måste sätta det själv. Då ska den andra göra om det, annars blir det en bokstav. */
export class Horse implements GameMode {
  readonly id = 'horse';
  readonly rapid = false;
  readonly angle = 0;
  distance = 5;
  shot: ShotId = 'free';
  streak = 0;
  turn: Side = 'player';
  private setter: Side = 'player';
  /** Sant när kastet är satt och ska göras om av den andra. */
  private matching = false;
  private readonly letters: Record<Side, number> = { player: 0, friend: 0 };

  constructor(public record = 0, private readonly random: () => number = Math.random) {}

  get finished(): boolean {
    return this.letters.player >= WORD.length || this.letters.friend >= WORD.length;
  }

  /** Spelaren får välja kast. */
  get choosing(): boolean {
    return !this.finished && this.turn === 'player' && !this.matching;
  }

  choose(change: { distance?: number; shot?: ShotId }): void {
    if (!this.choosing) return;
    this.distance = change.distance ?? this.distance;
    this.shot = change.shot ?? this.shot;
  }

  /** Avgör om medspelarens nästa kast ska gå i. Svårare med avstånd och kasttyp. */
  friendAims(): boolean {
    return this.random() < Math.max(0.15, 0.98 - 0.055 * this.distance - shot(this.shot).difficulty);
  }

  release(): void {}

  register(made: boolean, _from?: number, info?: ThrowInfo): string {
    if (this.finished) return '';
    const player = this.turn === 'player';
    const styled = !player || !info || shot(this.shot).valid(info);
    const good = made && styled;
    if (player) this.streak = good ? this.streak + 1 : 0;
    const miss = styled ? 'Miss' : 'Fel stil';
    if (!this.matching) {
      if (good) {
        this.matching = true;
        this.turn = player ? 'friend' : 'player';
        return player ? 'Satt! Kim ska göra om det' : 'Kim satte den. Gör om!';
      }
      this.pass(player ? 'friend' : 'player');
      return player ? `${miss}, Kim väljer` : 'Kim missade, du väljer';
    }
    this.matching = false;
    if (!good) this.letters[this.turn]++;
    const word = WORD.slice(0, this.letters[this.turn]);
    if (this.finished) {
      if (this.letters.friend >= WORD.length) this.record++;
      return this.summary();
    }
    const chooser = this.setter;
    this.pass(chooser);
    const next = chooser === 'player' ? 'du väljer' : 'Kim väljer';
    if (good) return player ? `Satt! Nu ${next}` : `Kim klarade det, ${next}`;
    return player ? `${miss}! Du har ${word}` : `Kim missade: ${word}`;
  }

  private pass(to: Side): void {
    this.setter = this.turn = to;
    if (to !== 'friend') return;
    this.distance = HORSE_DISTANCES[Math.floor(this.random() * HORSE_DISTANCES.length)]!;
    this.shot = SHOTS[Math.floor(this.random() * SHOTS.length)]!.id;
  }

  tick(): boolean {
    return false;
  }

  stats(): Stat[] {
    const word = (side: Side): string => WORD.slice(0, this.letters[side]) || '–';
    return [
      { label: 'Du', value: word('player') },
      { label: 'Kim', value: word('friend') },
      { label: 'Vinster', value: String(this.record) },
    ];
  }

  hint(): string {
    if (this.choosing) return `Du väljer: ${shot(this.shot).rule}\nA/X: byt avstånd och kast`;
    return `${this.turn === 'player' ? 'Gör om' : 'Kims tur'}: ${shot(this.shot).rule}\n${meters(this.distance)}`;
  }

  summary(): string {
    return this.letters.friend >= WORD.length ? 'Du vann HORSE!' : 'Kim vann HORSE';
  }

  restart(): void {
    this.distance = 5;
    this.shot = 'free';
    this.turn = this.setter = 'player';
    this.matching = false;
    this.streak = this.letters.player = this.letters.friend = 0;
  }
}
