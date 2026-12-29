import { Group, Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DISCS, PuttSimulation } from '../physics';
import { applyPlacement, facing, placeInFront, pointOnFloor, wallFrom } from './ar';
import { layoutSections } from './menu';
import { Classic, Ladder, LADDER, MIN_DISTANCE, PUTTS, ROOM_LADDER, Practice, Timed } from './modes';
import { parseSettings } from './settings';
import { buttonAt } from './surface';
import { ThrowTracker } from './throwTracker';
import { Tutorial } from './tutorial';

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

/** En hand som svingar kort och snabbt: farten växer och avtar kring toppen. */
function sharpSwing(peak: number, hz: number, assist: 'av' | 'lätt', power = 1, loft = 0.12, distance = 10, yaw = 0) {
  const tracker = new ThrowTracker();
  const p = new Vector3(0, 1.1, distance + 0.6);
  const way = new Vector3(yaw, Math.sin(loft), -Math.cos(loft)).normalize();
  for (let i = 0, t = 0; t < 0.33; i++, t = i / hz) {
    const v = peak * Math.exp(-(((t - 0.28) / 0.11) ** 2));
    p.addScaledVector(way, v / hz);
    tracker.add(t, new Matrix4().makeRotationX(loft).setPosition(p));
  }
  return tracker.release('right', DISCS.stable, wind, assist, power)!;
}

describe('verklig fart', () => {
  it('ger discen handens toppfart, även i snabba kast', () => {
    for (const hz of [72, 90, 120]) {
      for (const peak of [7, 10, 14, 18]) {
        const speed = sharpSwing(peak, hz, 'av').velocity.length();
        expect(speed / peak).toBeGreaterThan(0.93);
        expect(speed / peak).toBeLessThan(1.02);
      }
    }
  });

  it('ändrar farten bara med farthjälpen, aldrig med sikthjälpen', () => {
    const real = sharpSwing(9, 90, 'av').velocity.length();
    expect(sharpSwing(9, 90, 'lätt').velocity.length()).toBeCloseTo(real);
    expect(sharpSwing(9, 90, 'av', 1.5).velocity.length()).toBeCloseTo(real * 1.5);
  });

  it('når inte korgen från 20 m med samma arm som räcker på 5 m', () => {
    const thrown = (speed: number, distance: number, power = 1) => {
      for (let i = 0; i < 30; i++) {
        const loft = 0.05 + (i % 10) * 0.02;
        const yaw = [0, -0.015, 0.015][Math.floor(i / 10)]!;
        const simulation = new PuttSimulation(DISCS.stable);
        simulation.release(sharpSwing(speed, 90, 'lätt', power, loft, distance, yaw));
        for (let step = 0; step < 250 && simulation.result === 'none'; step++) simulation.step(1 / 72);
        if (simulation.result === 'made') return true;
      }
      return false;
    };
    expect(thrown(8, 5)).toBe(true);
    expect(thrown(8, 20)).toBe(false);
    expect(thrown(15, 20)).toBe(true);
    expect(thrown(8, 20, 2)).toBe(true);
  });
});

describe('träning', () => {
  it('behåller avståndet och minns längsta satta putten', () => {
    const practice = new Practice(12, 20);
    practice.register(false);
    expect(practice.distance).toBe(20);
    expect(practice.record).toBe(12);
    practice.register(true);
    expect(practice.record).toBe(20);
    practice.choose(8);
    expect([practice.distance, practice.thrown, practice.record]).toEqual([8, 0, 20]);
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
    expect(parseSettings('{"course":"mars","mode":"timed","power":9}')).toMatchObject({ course: 'park', mode: 'timed', power: 1 });
    expect(parseSettings('{"power":1.5,"practice":20}')).toMatchObject({ power: 1.5, practice: 20 });
    // Vind var standard i första versionen, så gamla sparade val nollställs.
    expect(parseSettings('{"wind":"hård"}').wind).toBe('av');
    expect(parseSettings('{"wind":"hård","version":2}').wind).toBe('hård');
  });
});

describe('menyn', () => {
  it('träffar bara knappar med åtgärd', () => {
    const area = { y: 0, width: 100, height: 50, draw: () => {} };
    const buttons = [{ ...area, x: 0, action: () => {} }, { ...area, x: 120 }];
    expect(buttonAt(buttons, 5, 5)).toBe(0);
    expect(buttonAt(buttons, 110, 5)).toBe(-1);
    expect(buttonAt(buttons, 125, 5)).toBe(-1);
  });

  it('håller valen inom panelen utan överlapp, även med alla val för HORSE', () => {
    const option = { text: 'x' };
    const areas = layoutSections([
      { kind: 'card', columns: 3, options: Array(6).fill(option) },
      { kind: 'chip', label: 'Avstånd', options: Array(8).fill(option) },
      { kind: 'chip', label: 'Kast', columns: 4, options: Array(8).fill(option) },
    ]).flat();
    for (const a of areas) {
      expect(a.x + a.width).toBeLessThanOrEqual(1240.01);
      expect(a.y + a.height).toBeLessThanOrEqual(740);
      for (const b of areas) {
        const apart = a === b || a.x + a.width < b.x || b.x + b.width < a.x || a.y + a.height < b.y || b.y + b.height < a.y;
        expect(apart).toBe(true);
      }
    }
  });
});

describe('genomgången', () => {
  it('går från Kims putt till spelarens och ger råd vid miss', () => {
    const guide = new Tutorial();
    expect(guide.mayThrow).toBe(false);
    expect(guide.next()).toBe(false);
    expect(guide.turn).toBe('friend');
    guide.register(true);
    expect([guide.step, guide.turn, guide.mayThrow]).toEqual(['grab', 'player', true]);
    expect(guide.holding(true)).toBe(true);
    expect(guide.step).toBe('throw');
    guide.miss = 'short';
    guide.register(false);
    expect(guide.speech().text).toContain('snabbare');
    guide.register(true);
    expect(guide.step).toBe('done');
    expect(guide.next()).toBe(true);
  });

  it('släpper vidare efter tre missar', () => {
    const guide = new Tutorial();
    guide.next();
    guide.register(true);
    for (let i = 0; i < 3; i++) guide.register(false);
    expect(guide.step).toBe('done');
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
