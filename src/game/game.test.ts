import { Group, Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DISCS, PuttSimulation } from '../physics';
import { applyPlacement, facing, placeInFront, pointOnFloor, wallFrom } from './ar';
import { buttonAt, layoutMenu } from './menu';
import { Classic, Ladder, LADDER, MIN_DISTANCE, PUTTS, ROOM_LADDER, Timed } from './modes';
import { clampPower, parseSettings } from './settings';
import { ThrowTracker } from './throwTracker';

const wind = new Vector3();

/** Simulerar en hand som accelererar mot korgen och släpper lite efter toppfarten. */
function swing(side: 'left' | 'right', speed: number, yaw = 0, noise = 0) {
  const tracker = new ThrowTracker();
  const p = new Vector3(0.1, 1.05, 5.2);
  const dt = 1 / 72;
  const flat = new Quaternion();
  for (let i = 0; i < 24; i++) {
    const v = speed * Math.min(1, i / 16) * (i > 20 ? 0.8 : 1);
    p.x += Math.sin(yaw) * v * dt;
    p.y += 0.2 * v * dt;
    p.z -= Math.cos(yaw) * v * dt;
    const shown = p.clone().addScalar((Math.sin(i * 12.9) % 1) * noise);
    tracker.add(i * dt, new Matrix4().compose(shown, flat, new Vector3(1, 1, 1)));
  }
  return tracker.release(side, DISCS.stable, wind, 'av', 1.35);
}

describe('kast', () => {
  it('följer handens riktning och fart trots skakig spårning', () => {
    const state = swing('right', 6, 0.1, 0.002)!;
    expect(state.velocity.length()).toBeGreaterThan(7);
    expect(state.velocity.length()).toBeLessThan(9.5);
    expect(Math.atan2(state.velocity.x, -state.velocity.z)).toBeCloseTo(0.1, 1);
  });

  it('spinner medurs för höger hand och moturs för vänster', () => {
    expect(swing('right', 6)!.angularVelocity.y).toBeLessThan(-20);
    expect(swing('left', 6)!.angularVelocity.y).toBeGreaterThan(20);
  });

  it('räknar inte en stilla hand som kast', () => {
    expect(swing('right', 0.5)).toBeNull();
  });

  it('hjälpen gör en nästan bra putt till en satt putt', () => {
    let made = 0;
    for (const yaw of [-0.05, -0.025, 0, 0.025, 0.05]) {
      const tracker = new ThrowTracker();
      const p = new Vector3(0, 1.05, 5.4);
      for (let i = 0; i < 24; i++) {
        const v = 6 * Math.min(1, i / 16);
        p.add(new Vector3(Math.sin(yaw), 0.2, -Math.cos(yaw)).multiplyScalar(v / 72));
        tracker.add(i / 72, new Matrix4().setPosition(p));
      }
      const simulation = new PuttSimulation(DISCS.stable);
      simulation.release(tracker.release('right', DISCS.stable, wind, 'lätt', 1.35)!);
      for (let i = 0; i < 900 && simulation.result === 'none'; i++) simulation.step(1 / 72);
      if (simulation.result === 'made') made++;
    }
    expect(made).toBeGreaterThanOrEqual(4);
  });
});

describe('klassisk', () => {
  it('ger avståndet i poäng och flyttar spelaren', () => {
    const round = new Classic();
    expect(round.register(true)).toBe('Satt! +5');
    expect(round.distance).toBe(6);
    expect(round.register(false)).toBe('Miss');
    expect(round.distance).toBe(5);
    expect(round.score).toBe(5);
  });

  it('räknar det verkliga avståndet i rummet', () => {
    const round = new Classic(4);
    expect(round.register(true, 2.5)).toBe('Satt! +2,5');
    expect(round.record).toBe(4);
    round.register(true, 3);
    expect(round.record).toBe(5.5);
  });

  it('stannar vid kortaste avståndet och efter sista putten', () => {
    const round = new Classic();
    for (let i = 0; i < PUTTS + 5; i++) round.register(false);
    expect(round.distance).toBe(MIN_DISTANCE);
    expect(round.thrown).toBe(PUTTS);
    expect(round.finished).toBe(true);
  });
});

describe('stegen', () => {
  it('går vidare först när steget är satt och sparar lägst antal kast', () => {
    const ladder = new Ladder(30);
    ladder.register(false);
    expect(ladder.distance).toBe(3);
    for (const _ of LADDER) ladder.register(true);
    expect(ladder.finished).toBe(true);
    expect(ladder.thrown).toBe(LADDER.length + 1);
    expect(ladder.record).toBe(LADDER.length + 1);
    ladder.restart();
    expect(ladder.distance).toBe(3);
  });

  it('godkänner inte ett kast från för nära håll', () => {
    const ladder = new Ladder(0, ROOM_LADDER);
    ladder.register(true, 1);
    expect(ladder.distance).toBe(1.5);
    ladder.register(true, 2);
    expect(ladder.distance).toBe(2);
  });
});

describe('tidspress', () => {
  it('startar vid första kastet och låter en disc i luften räknas', () => {
    const timed = new Timed(1);
    expect(timed.tick(100, false)).toBe(false);
    timed.release();
    timed.register(true);
    timed.tick(59.5, false);
    expect(timed.finished).toBe(false);
    timed.tick(1, true);
    expect(timed.finished).toBe(false);
    timed.register(true);
    timed.tick(0.01, false);
    expect(timed.finished).toBe(true);
    timed.register(true);
    expect(timed.made).toBe(2);
    expect(timed.record).toBe(2);
  });
});

describe('val', () => {
  it('tål trasig data', () => {
    expect(parseSettings('{').course).toBe('park');
    expect(parseSettings('null').mode).toBe('classic');
    expect(parseSettings('{"course":"mars","mode":"timed","power":9}')).toMatchObject({ course: 'park', mode: 'timed', power: 1.8 });
    expect(clampPower(1.0499)).toBe(1.05);
  });
});

describe('menyn', () => {
  it('träffar bara knappar med åtgärd', () => {
    const buttons = layoutMenu([{ label: 'A', options: [{ text: '1', action: () => {} }, { text: '2' }] }]);
    const [first, second] = buttons;
    expect(buttonAt(buttons, first!.x + 5, first!.y + 5)).toBe(0);
    expect(buttonAt(buttons, second!.x + 5, second!.y + 5)).toBe(-1);
    expect(second!.x + second!.width).toBeLessThanOrEqual(1024);
  });
});

describe('vardagsrummet', () => {
  it('lägger korgen i origo och spelaren på +Z oavsett var i rummet hen står', () => {
    const rig = new Group();
    const head = new Vector3(1, 1.6, -2);
    applyPlacement(rig, placeInFront(head.x, head.z, 1, 0.5));
    const seen = rig.localToWorld(head.clone());
    expect(seen.x).toBeCloseTo(0);
    expect(seen.y).toBeCloseTo(1.6);
    expect(seen.z).toBeCloseTo(2.75);
    applyPlacement(rig, facing(3, 1, head.x, head.z));
    expect(rig.localToWorld(new Vector3(3, 0, 1)).length()).toBeCloseTo(0);
  });

  it('håller markören på golvet inom räckhåll', () => {
    const head = new Vector3(0, 1.6, 2);
    const hit = pointOnFloor(new Vector3(0, 1, 2), new Vector3(0, -1, -2).normalize(), head, new Vector3());
    expect(hit.toArray()).toEqual([0, 0, expect.closeTo(0)]);
    expect(pointOnFloor(head, new Vector3(0, 1, 0), head, new Vector3()).toArray().every(Number.isFinite)).toBe(true);
    const far = pointOnFloor(head, new Vector3(0, 0, -1), head, new Vector3());
    expect(far.z).toBeCloseTo(-6);
    const near = pointOnFloor(head, new Vector3(0, -1, -0.01).normalize(), head, new Vector3());
    expect(near.z).toBeCloseTo(0.8);
  });

  it('vänder väggen mot korgen', () => {
    const wall = wallFrom([new Vector3(-1, 0, -2), new Vector3(1, 0, -2), new Vector3(1, 2, -2), new Vector3(-1, 2, -2)], new Vector3())!;
    expect(wall.normal.z).toBeCloseTo(1);
    expect(wall.constant).toBeCloseTo(2);
    expect(wallFrom([new Vector3(), new Vector3(0.1, 0, 0), new Vector3(0, 2, 0)], new Vector3())).toBeNull();
  });
});
