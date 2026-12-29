import type { Object3D } from 'three';
import { drawWide, text } from './menu';
import type { GameMode, Stat } from './modes';
import { box, COLORS, FONT, TITLE_FONT, wrap } from './panel';
import { Surface } from './surface';

export type Step = 'hello' | 'watch' | 'grab' | 'throw' | 'done';
export type Miss = 'short' | 'long' | 'side';

const TRIES = 3;
const STEPS: readonly Step[] = ['hello', 'watch', 'grab', 'throw', 'done'];
const ADVICE: Record<Miss, string> = {
  short: 'Lite kort. Svinga snabbare, discen får samma fart som din hand.',
  long: 'Lite för hårt. Svinga lugnare den här gången.',
  side: 'Nära! Släpp när armen pekar rakt mot korgen.',
};

/** Vad Kim säger just nu. */
export interface Speech {
  title: string;
  text: string;
  /** Knappen som går vidare, om steget inte går vidare av sig självt. */
  next?: string;
  skip: boolean;
  /** Hur långt genomgången har kommit, 0–1. */
  progress: number;
}

/** Genomgången första gången: Kim visar en putt och sedan får spelaren prova. Ger inga poäng. */
export class Tutorial implements GameMode {
  readonly id = 'tutorial';
  readonly distance = 4;
  readonly rapid = false;
  readonly finished = false;
  readonly streak = 0;
  readonly record = 0;
  step: Step = 'hello';
  miss: Miss = 'side';
  private advice = '';
  private tries = 0;

  get turn(): 'player' | 'friend' {
    return this.step === 'watch' ? 'friend' : 'player';
  }

  get mayThrow(): boolean {
    return this.step === 'grab' || this.step === 'throw';
  }

  /** Knappen i pratbubblan. Sant när genomgången är slut. */
  next(): boolean {
    if (this.step === 'hello') this.step = 'watch';
    return this.step === 'done';
  }

  /** Följer om spelaren håller en disc, så att texten passar. Sant om steget ändrades. */
  holding(held: boolean): boolean {
    const step = held && this.step === 'grab' ? 'throw' : !held && this.step === 'throw' ? 'grab' : this.step;
    if (step === this.step) return false;
    this.step = step;
    return true;
  }

  release(): void {}

  register(made: boolean): string {
    if (this.step === 'watch') {
      this.step = 'grab';
      return 'Din tur';
    }
    this.tries++;
    this.advice = made ? '' : ADVICE[this.miss];
    if (made || this.tries >= TRIES) this.step = 'done';
    else this.step = 'grab';
    return made ? 'Satt!' : 'Miss';
  }

  speech(): Speech {
    const progress = STEPS.indexOf(this.step) / (STEPS.length - 1);
    switch (this.step) {
      case 'hello':
        return { title: 'Hej, jag heter Kim!', text: 'Jag visar hur du puttar. Peka på en knapp och tryck på avtryckaren.', next: 'Visa mig', skip: true, progress };
      case 'watch':
        return { title: 'Titta på mig först', text: 'Jag siktar på kedjorna, svingar armen framåt och släpper.', skip: true, progress };
      case 'grab':
        return {
          title: this.advice ? 'Prova igen' : 'Nu är det din tur', skip: true, progress,
          text: this.advice || 'Ta en disc: håll in greppknappen på sidan av kontrollen.',
        };
      case 'throw':
        return { title: 'Svinga och släpp', text: 'Svinga mot korgen och släpp knappen när armen pekar på kedjorna.', skip: true, progress };
      case 'done':
        return {
          title: this.advice ? 'Du är på väg!' : 'Snyggt, den satt!', next: 'Börja spela', skip: false, progress,
          text: 'A eller X öppnar menyn. Där byter du bana, spel och disc, och där avslutar du.',
        };
    }
  }

  tick(): boolean {
    return false;
  }

  stats(): Stat[] {
    return [];
  }

  hint(): string {
    return 'Kim visar hur du puttar\nA/X: meny';
  }

  summary(): string {
    return '';
  }

  restart(): void {
    this.step = 'hello';
    this.tries = 0;
    this.advice = '';
  }
}

const WIDTH = 1024;
const HEIGHT = 470;
const BODY = 430;

/** Kims pratbubbla med knappar. */
export class SpeechBubble extends Surface {
  private speech: Speech | null = null;

  constructor(parent: Object3D) {
    super(parent, 1.35, WIDTH, HEIGHT);
  }

  get mesh(): Object3D {
    return this.panel.mesh;
  }

  say(speech: Speech, onNext: () => void, onSkip: () => void): void {
    this.speech = speech;
    const y = BODY - 104;
    const { next } = speech;
    this.buttons = [];
    if (next) this.buttons.push({ x: 44, y, width: 440, height: 78, action: onNext, draw: (c, area, hovered) => drawWide(c, area, hovered, next, true) });
    if (speech.skip) this.buttons.push({ x: WIDTH - 44 - 300, y, width: 300, height: 78, action: onSkip, draw: (c, area, hovered) => drawWide(c, area, hovered, 'Hoppa över') });
    this.show();
    this.draw();
  }

  protected paint(c: CanvasRenderingContext2D): void {
    const { speech } = this;
    if (!speech) return;
    box(c, 0, 0, WIDTH, BODY, 40, COLORS.glass);
    // Pilen mot Kim, som står till vänster
    c.beginPath();
    c.moveTo(90, BODY - 1);
    c.lineTo(60, HEIGHT);
    c.lineTo(170, BODY - 1);
    c.fill();
    text(c, 'KIM', 44, 48, `700 32px ${TITLE_FONT}`, COLORS.accent);
    text(c, speech.title, 44, 104, `700 62px ${TITLE_FONT}`, COLORS.text, WIDTH - 88);
    c.font = `500 40px ${FONT}`;
    c.fillStyle = '#dbe3e8';
    wrap(c, speech.text, WIDTH - 88).forEach((line, i) => c.fillText(line, 44, 176 + i * 52, WIDTH - 88));
    box(c, WIDTH - 244, 40, 200, 12, 6, COLORS.line);
    if (speech.progress > 0) box(c, WIDTH - 244, 40, 200 * speech.progress, 12, 6, COLORS.accent);
  }
}
