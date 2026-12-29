import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { makeRelease } from '../physics';
import { Horse, Stations } from './challenges';
import { describeThrow, shot, SHOTS, type ThrowInfo } from './shots';

const throwWith = (hyzer: number, left = false, yaw = 0) =>
  describeThrow(makeRelease(new Vector3(0, 1.2, 5), 9, 8, 0.1, yaw, hyzer, 0, left), left ? 'left' : 'right', 1.65);
const plain: ThrowInfo = { side: 'right', forehand: false, hyzer: 0, loft: 5, eyes: 1.65 };

describe('kasttyper', () => {
  it('mäter hyzer och anhyzer lika för båda händerna och alla riktningar', () => {
    for (const left of [false, true]) {
      for (const yaw of [0, 1.2, -2]) {
        expect(throwWith(0.35, left, yaw).hyzer).toBeCloseTo(20, 0);
        expect(throwWith(-0.35, left, yaw).hyzer).toBeCloseTo(-20, 0);
        expect(throwWith(0, left, yaw).forehand).toBe(false);
      }
    }
  });

  it('skiljer giltiga kast från ogiltiga', () => {
    expect(shot('left').valid(plain)).toBe(false);
    expect(shot('left').valid({ ...plain, side: 'left' })).toBe(true);
    expect(shot('anhyzer').valid({ ...plain, hyzer: 20 })).toBe(false);
    expect(shot('kneel').valid({ ...plain, eyes: 1.1 })).toBe(true);
    for (const { id } of SHOTS) expect(shot(id).id).toBe(id);
  });
});

describe('stationer', () => {
  it('ger färre poäng för varje försök och går vidare efter tre', () => {
    const game = new Stations();
    game.register(false, undefined, plain);
    game.register(true, undefined, plain);
    expect(game.score).toBe(2);
    expect(game.shot).toBe('left');
    for (let i = 0; i < 3; i++) expect(game.register(true, undefined, plain)).toContain('Fel stil');
    expect(game.score).toBe(2);
    expect(game.shot).toBe('hyzer');
  });

  it('tar slut efter sista stationen', () => {
    const game = new Stations();
    while (!game.finished) game.register(false, undefined, plain);
    expect(game.summary()).toContain('0 av 30');
  });
});

describe('HORSE', () => {
  it('ger bokstav bara när ett satt kast inte görs om', () => {
    const game = new Horse(0, () => 0.5);
    game.register(true, 5, plain);
    expect(game.turn).toBe('friend');
    game.register(false);
    expect(game.stats()[1]!.value).toBe('H');
    expect(game.choosing).toBe(true);
    game.register(false, 5, plain);
    expect(game.turn).toBe('friend');
    expect(game.stats()[0]!.value).toBe('–');
    game.register(true);
    expect(game.turn).toBe('player');
    expect(game.choosing).toBe(false);
    game.register(false, 5, plain);
    expect(game.stats()[0]!.value).toBe('H');
    expect(game.turn).toBe('friend');
  });

  it('avslutas vid fem bokstäver och räknar vinsten', () => {
    const game = new Horse(2, () => 0.5);
    for (let i = 0; i < 5; i++) {
      game.register(true, 5, plain);
      game.register(false);
    }
    expect(game.finished).toBe(true);
    expect(game.record).toBe(3);
  });

  it('godkänner inte fel stil', () => {
    const game = new Horse(0, () => 0.5);
    game.choose({ shot: 'left' });
    game.register(true, 5, plain);
    expect(game.turn).toBe('friend');
    expect(game.stats()[1]!.value).toBe('–');
  });
});
