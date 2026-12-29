import type { CourseId } from '../world/courses';
import { PRACTICE_DISTANCES, type ModeId } from './modes';
import type { Assist } from './throwTracker';

export type WindLevel = 'av' | 'lätt' | 'hård';

export interface Settings {
  course: CourseId;
  mode: ModeId;
  wind: WindLevel;
  assist: Assist;
  /** Discens fart mot handens. 1 = verklig fart. */
  power: number;
  /** Valt avstånd i träningsläget, meter. */
  practice: number;
  /** Index i listan över flygegenskaper. */
  flight: number;
  design: string;
  basket: string;
}

const KEY = 'quest-vr-val';
const VERSION = 2;
/** Farthjälp: discens fart mot handens. 1 är verklig fart. */
export const POWERS = [1, 1.25, 1.5, 1.75, 2] as const;
export const boost = (power: number): string => `${String(power).replace('.', ',')}×`;

const DEFAULTS: Settings = {
  course: 'park', mode: 'classic', wind: 'av', assist: 'lätt', power: 1, practice: 10, flight: 0, design: '', basket: '',
};

/** Tål trasig eller gammal data: okända värden ersätts med standardvärdet. */
export function parseSettings(text: string | null): Settings {
  let raw: Partial<Record<keyof Settings | 'version', unknown>> = {};
  try {
    raw = (JSON.parse(text ?? '{}') as typeof raw | null) ?? {};
  } catch {
    // Använd standardvärdena.
  }
  const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(value as T) ? (value as T) : fallback;
  return {
    course: pick(raw.course, ['park', 'winter', 'coast', 'autumn', 'fell'], DEFAULTS.course),
    mode: pick(raw.mode, ['classic', 'practice', 'ladder', 'timed', 'stations', 'horse'], DEFAULTS.mode),
    // Äldre sparade val hade vind som standard, så där vet vi inte om spelaren valt den själv.
    wind: pick(raw.version === VERSION ? raw.wind : undefined, ['av', 'lätt', 'hård'], DEFAULTS.wind),
    assist: pick(raw.assist, ['av', 'lätt'], DEFAULTS.assist),
    power: POWERS.find((p) => p === raw.power) ?? DEFAULTS.power,
    practice: PRACTICE_DISTANCES.find((d) => d === raw.practice) ?? DEFAULTS.practice,
    flight: raw.flight === 1 || raw.flight === 2 ? raw.flight : 0,
    design: typeof raw.design === 'string' ? raw.design : '',
    basket: typeof raw.basket === 'string' ? raw.basket : '',
  };
}

export const loadSettings = (): Settings => parseSettings(read(KEY));
export const saveSettings = (settings: Settings): void => write(KEY, JSON.stringify({ ...settings, version: VERSION }));

export function readRecord(mode: ModeId, place: string): number {
  const old = mode === 'classic' && place === 'park' ? readNumber('quest-vr-rekord', 0) : 0;
  return readNumber(`quest-vr-rekord-${mode}-${place}`, old);
}

export const saveRecord = (mode: ModeId, place: string, value: number): void =>
  write(`quest-vr-rekord-${mode}-${place}`, String(value));

export const wasShown = (hint: string): boolean => read(`quest-vr-tips-${hint}`) !== null;
export const markShown = (hint: string): void => write(`quest-vr-tips-${hint}`, '1');

function readNumber(key: string, fallback: number): number {
  return Number(read(key)) || fallback;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // lagring kan vara avstängd
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Värdet gäller då bara till sidan stängs.
  }
}
