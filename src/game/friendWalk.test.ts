import { describe, expect, it } from 'vitest';
import { FriendWalk, fromLine, route, toLine, type Lying } from './friendWalk';

const TIMES = { take: 0.85, stow: 1.55, end: 2.1 };
const FAR_AWAY = { x: 0, z: 50 };
const disc = (x: number, z: number, inBasket = false): Lying => ({ mesh: { position: { x, z } }, inBasket });

function setup(discs: Lying[], distance = 6, angle = 0) {
  const lying = [...discs];
  const taken: Lying[] = [];
  let stowed = 0;
  const walk = new FriendWalk(lying, TIMES, (spot) => {
    lying.splice(lying.indexOf(spot), 1);
    taken.push(spot);
  }, () => stowed++);
  walk.goHome({ distance, angle });
  return { walk, lying, taken, stowed: () => stowed, line: { distance, angle } };
}

/** Går tills Kim är hemma. Ger alla platser i puttlinjens rymd. */
function finish(walk: FriendWalk, angle = 0, player = FAR_AWAY, limit = 90) {
  const track: { x: number; z: number; act: string }[] = [];
  for (let t = 0; walk.away && t < limit; t += 1 / 72) {
    walk.update(1 / 72, player);
    track.push({ ...toLine(walk.x, walk.z, angle), act: walk.act });
  }
  return track;
}

describe('Kims promenad', () => {
  it('hämtar discen i korgen och går tillbaka till sin plats', () => {
    const { walk, taken, stowed, lying } = setup([disc(0.05, 0.1, true)]);
    const home = { x: walk.x, z: walk.z, yaw: walk.yaw };
    walk.start();
    const track = finish(walk);
    expect(walk.away).toBe(false);
    expect(taken).toHaveLength(1);
    expect(stowed()).toBe(1);
    expect(lying).toHaveLength(0);
    expect(track.some(({ act }) => act === 'reach')).toBe(true);
    expect(walk.x).toBeCloseTo(home.x, 1);
    expect(walk.z).toBeCloseTo(home.z, 1);
    expect(Math.cos(walk.yaw - home.yaw)).toBeGreaterThan(0.99);
    expect(track.length / 72).toBeLessThan(18);
  });

  it('plockar upp allt på marken utan att gå genom korgen eller in i puttlinjen', () => {
    for (const angle of [0, 0.7, -2]) {
      const spots = [[0.2, -1.8], [1.4, 0.6], [-0.6, 0.4], [0.1, 1.4], [0.02, -0.3]] as const;
      const { walk, taken } = setup(spots.map(([x, z]) => { const p = fromLine(x, z, angle); return disc(p.x, p.z); }), 6, angle);
      walk.start();
      const track = finish(walk, angle);
      expect(taken).toHaveLength(spots.length);
      for (const { x, z } of track) {
        expect(Math.hypot(x, z)).toBeGreaterThan(0.7);
        if (z > 0.3 && z < 6) expect(Math.abs(x)).toBeGreaterThan(0.4);
      }
    }
  });

  it('rör sig mjukt och inte snabbare än en människa går', () => {
    const { walk } = setup([disc(-0.5, -2), disc(1.5, -0.5)], 10);
    walk.start();
    let { x, z } = walk, before = 0;
    for (let i = 0; i < 72 * 60 && walk.away; i++) {
      walk.update(1 / 72, FAR_AWAY);
      const speed = Math.hypot(walk.x - x, walk.z - z) * 72;
      expect(speed).toBeLessThan(1.5);
      expect(Math.abs(speed - before)).toBeLessThan(0.17);
      before = speed;
      ({ x, z } = walk);
    }
  });

  it('går efter vart tredje eget kast och när flera discar ligger ute', () => {
    const { walk, lying } = setup([disc(0, 0, true)]);
    const goes = [1, 2, 3, 4, 5, 6, 7].map(() => {
      const go = walk.wantsToGo('friend');
      if (go) { walk.start(); walk.goHome({ distance: 6, angle: 0 }); }
      return go;
    });
    expect(goes).toEqual([true, false, false, true, false, false, true]);
    expect(walk.wantsToGo('player')).toBe(false);
    lying.length = 0;
    lying.push(disc(1, -1), disc(-1, -1));
    expect(walk.wantsToGo('player')).toBe(false);
    lying.push(disc(0, -2));
    expect(walk.wantsToGo('player')).toBe(true);
    lying.length = 0;
    expect(walk.wantsToGo('friend')).toBe(false);
  });

  it('låter discar vid spelarens fötter och långt bort ligga', () => {
    const { walk } = setup([disc(0.2, 5.4), disc(0, -9), disc(2, 4.5)]);
    for (let i = 0; i < 5; i++) expect(walk.wantsToGo('friend')).toBe(false);
  });

  it('fortsätter mot nya platsen när spelaren flyttas', () => {
    const { walk, taken } = setup([disc(0.05, 0.1, true)]);
    walk.start();
    for (let i = 0; i < 72 * 3; i++) walk.update(1 / 72, FAR_AWAY);
    expect(walk.moveHome({ distance: 7, angle: 0.4 })).toBe(true);
    finish(walk);
    expect(taken).toHaveLength(1);
    const home = toLine(walk.x, walk.z, 0.4);
    expect(home.x).toBeCloseTo(-1.7, 1);
    expect(home.z).toBeCloseTo(7.2, 1);
  });

  it('säger till när Kim skulle stå i vägen på nya platsen', () => {
    const { walk } = setup([disc(0.05, 0.1, true)]);
    walk.start();
    for (let i = 0; i < 20; i++) walk.update(1 / 72, FAR_AWAY);
    const at = toLine(walk.x, walk.z, 0);
    expect(walk.moveHome({ distance: at.z, angle: Math.atan2(walk.x, walk.z) })).toBe(false);
  });

  it('stannar för en träff och lägger undan discen som redan är i handen', () => {
    const { walk, stowed, taken } = setup([disc(0.05, 0.1, true)]);
    walk.start();
    while (!taken.length) walk.update(1 / 72, FAR_AWAY);
    const { x, z } = walk;
    walk.interrupt(1);
    expect(stowed()).toBe(1);
    for (let i = 0; i < 70; i++) walk.update(1 / 72, FAR_AWAY);
    expect([walk.x, walk.z]).toEqual([x, z]);
    finish(walk);
    expect(walk.away).toBe(false);
    expect(stowed()).toBe(1);
  });

  it('vänder om när discen försvinner, och går runt en spelare som står i vägen', () => {
    const { walk, lying } = setup([disc(0.05, 0.1, true)]);
    walk.start();
    const player = { x: walk.x, z: walk.z - 1 };
    for (let i = 0; i < 300; i++) {
      walk.update(1 / 72, player);
      expect(Math.hypot(walk.x - player.x, walk.z - player.z)).toBeGreaterThan(0.35);
    }
    expect(walk.z).toBeLessThan(player.z);
    lying.length = 0;
    finish(walk, 0, player);
    expect(walk.away).toBe(false);
  });

  it('kommer hem även när någon står på Kims plats', () => {
    const { walk } = setup([disc(0.05, 0.1, true)]);
    const player = { x: walk.x, z: walk.z };
    walk.start();
    finish(walk, 0, player);
    expect(walk.away).toBe(false);
    expect(Math.hypot(walk.x - player.x, walk.z - player.z)).toBeGreaterThan(0.35);
  });

  it('rundar korgen', () => {
    for (const [a, b] of [[{ x: -1, z: 1 }, { x: -1, z: -2 }], [{ x: -0.9, z: 0 }, { x: 0.9, z: -0.1 }], [{ x: 0.1, z: -2 }, { x: -1.7, z: 5 }]] as const) {
      let from: { x: number; z: number } = a;
      for (const to of route(a, b)) {
        for (let t = 0; t <= 1; t += 0.02) expect(Math.hypot(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t)).toBeGreaterThan(0.7);
        from = to;
      }
    }
  });
});
