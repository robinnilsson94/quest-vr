export const PUTTS = 20;
export const MIN_DISTANCE = 3;
export const MAX_DISTANCE = 15;
const START = 5;

/** Sätter du får du avståndet i poäng och backar en meter. Missar du går du fram en meter. */
export class Round {
  distance = START;
  score = 0;
  thrown = 0;
  made = 0;
  streak = 0;
  longest = 0;

  constructor(public record = 0) {}

  get finished(): boolean {
    return this.thrown >= PUTTS;
  }

  /** Returnerar poängen för putten. */
  register(made: boolean): number {
    if (this.finished) return 0;
    this.thrown++;
    if (!made) {
      this.streak = 0;
      this.distance = Math.max(MIN_DISTANCE, this.distance - 1);
      return 0;
    }
    const points = this.distance;
    this.made++;
    this.streak++;
    this.score += points;
    this.longest = Math.max(this.longest, points);
    this.record = Math.max(this.record, this.score);
    this.distance = Math.min(MAX_DISTANCE, this.distance + 1);
    return points;
  }

  restart(): void {
    this.distance = START;
    this.score = this.thrown = this.made = this.streak = this.longest = 0;
  }
}
