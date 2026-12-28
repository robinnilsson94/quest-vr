import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BASKET, DISCS, emptyState, makeRelease, PuttSimulation, solvePutt, TrajectoryPredictor, type DiscSpec, type DiscState, type PuttOptions } from './index';

const CALM = new Vector3();
const DT = 1 / 72;

function random(seed: number): () => number {
  let r = seed;
  return () => (r = (r * 48271) % 2147483647) / 2147483647;
}

function run(sim: PuttSimulation, state: DiscState, onStep?: () => void): number {
  sim.chains.reset();
  sim.release(state);
  let t = 0;
  while (sim.status !== 'settled' && t < 20) {
    sim.step(DT);
    t += DT;
    onStep?.();
  }
  return t;
}

function makeRate(sim: PuttSimulation, distance: number, offset: number, count: number, options: PuttOptions = {}): number {
  const rnd = random(11);
  let made = 0;
  for (let i = 0; i < count; i++) {
    const target = new Vector3(offset + 0.03 * (rnd() - 0.5), 1 + 0.18 * rnd(), 0);
    run(sim, solvePutt(new Vector3(0, 1.2, distance), sim.spec, CALM, { hyzer: 0.2 * rnd(), spin: 7 + 3 * rnd(), ...options, target }));
    if (sim.result === 'made') made++;
  }
  return made / count;
}

/** Fri flygning till marken; returnerar banans punkter. */
function fly(spec: DiscSpec, speed: number, spin: number, elevation: number, hyzer = 0, left = false): Float32Array {
  const out = new Float32Array(3 * 1200);
  const s = makeRelease(new Vector3(0, 1.4, 0), speed, spin, elevation, 0, hyzer, 0, left);
  const n = new TrajectoryPredictor(spec).predict(s, CALM, out, 0.01);
  return out.subarray(0, n * 3);
}

describe('flykt', () => {
  it('har rimlig räckvidd jämfört med publicerad simulering (49 m, 20 m/s, 15 grader)', () => {
    const p = fly(DISCS.stable, 20, 15, 15 * Math.PI / 180);
    const range = Math.hypot(p.at(-3)!, p.at(-1)!);
    expect(range).toBeGreaterThan(36);
    expect(range).toBeLessThan(60);
  });

  it('svänger höger i fart och viker vänster i slutet för högerhänt backhand', () => {
    const p = fly(DISCS.understable, 24, 18, 0.12);
    const maxRight = Math.max(...p.filter((_, i) => i % 3 === 0));
    expect(maxRight).toBeGreaterThan(0.3);
    const slow = fly(DISCS.stable, 11, 8, 0.35);
    expect(slow.at(-3)!).toBeLessThan(-0.05);
    const leftHand = fly(DISCS.stable, 11, 8, 0.35, 0, true);
    expect(leftHand.at(-3)!).toBeCloseTo(-slow.at(-3)!, 3);
  });

  it('ordnar discarna från understabil till överstabil', () => {
    const end = (s: DiscSpec): number => fly(s, 18, 14, 0.15).at(-3)!;
    expect(end(DISCS.understable)).toBeGreaterThan(end(DISCS.stable));
    expect(end(DISCS.stable)).toBeGreaterThan(end(DISCS.overstable));
  });

  it('hyzer går vänster och anhyzer höger', () => {
    expect(fly(DISCS.stable, 10, 8, 0.2, 0.4).at(-3)!).toBeLessThan(-0.3);
    expect(fly(DISCS.stable, 10, 8, 0.2, -0.4).at(-3)!).toBeGreaterThan(0.3);
  });
});

describe('puttar', () => {
  it.each([4, 6, 10])('rak putt från %i m går i, för alla discar', (distance) => {
    for (const spec of Object.values(DISCS)) {
      expect(makeRate(new PuttSimulation(spec), distance, 0.04, 25)).toBeGreaterThanOrEqual(0.88);
    }
  });

  it('bommar bredvid, över och under', () => {
    const sim = new PuttSimulation(DISCS.stable);
    const from = new Vector3(0, 1.2, 6);
    for (const target of [new Vector3(0.7, 1, 0), new Vector3(-0.7, 1, 0), new Vector3(0, 1.9, 0), new Vector3(0, 0.4, 0)]) {
      const t = run(sim, solvePutt(from, DISCS.stable, CALM, { target }));
      expect(sim.result).toBe('missed');
      expect(t).toBeLessThan(12);
    }
  });

  it('ger ett rimligt träffönster', () => {
    const sim = new PuttSimulation(DISCS.stable);
    const rates = [-0.32, -0.2, -0.08, 0, 0.12, 0.28, 0.36].map((o) => makeRate(sim, 6, o, 30));
    expect(rates[0]).toBeLessThan(0.1);
    expect(rates[1]).toBeLessThan(0.5);
    expect(rates[2]).toBeGreaterThan(0.7);
    expect(rates[3]).toBeGreaterThan(0.85);
    expect(rates[4]).toBeGreaterThan(0.85);
    expect(rates[5]).toBeLessThan(0.7);
    expect(rates[6]).toBeLessThan(0.1);
  });

  it('kompenserar för vind', () => {
    const sim = new PuttSimulation(DISCS.stable);
    sim.wind.set(4, 0, 2);
    let made = 0;
    for (let i = 0; i < 20; i++) {
      run(sim, solvePutt(new Vector3(0, 1.2, 7), DISCS.stable, sim.wind, { hyzer: i * 0.01, target: new Vector3(0.04, 1.05, 0) }));
      if (sim.result === 'made') made++;
    }
    expect(made).toBeGreaterThanOrEqual(15);
  });
});

describe('robusthet', () => {
  // Marginalen 0,15 J är lägesändringar när överlapp löses upp; kastet har ungefär 9 J.
  it('skapar aldrig energi', () => {
    // Kedjornas lägesenergi: 0,27 kg/m fördelat på de inre noderna.
    const chainPotential = (sim: PuttSimulation): number => {
      let e = 0;
      for (const s of sim.chains.strands) {
        const top = s.outer ? BASKET.outerTopRadius : BASKET.innerTopRadius;
        const length = Math.hypot(top - BASKET.chainBottomRadius, BASKET.chainTop - BASKET.chainBottomY) * BASKET.chainSlack;
        for (let i = 1; i < 8; i++) e += 0.27 * length / 8 * 9.81 * s.nodes[i * 3 + 1]!;
      }
      return e;
    };
    const sim = new PuttSimulation(DISCS.stable);
    for (let i = 0; i < 40; i++) {
      const s = solvePutt(new Vector3(0, 1.2, 5), DISCS.stable, CALM, { speed: 7 + i * 0.25, target: new Vector3(-0.35 + 0.0175 * i, 0.7 + (i % 8) * 0.1, 0) });
      let last = Infinity;
      run(sim, s, () => {
        const e = sim.discEnergy + sim.chainEnergy + chainPotential(sim);
        if (sim.status !== 'settled') expect(e).toBeLessThan(last + 0.15);
        last = Math.min(last, e);
      });
    }
  });

  it('klarar tusentals slumpkast utan NaN och blir alltid klar', () => {
    const rnd = random(5);
    const sim = new PuttSimulation(DISCS.stable);
    const s = emptyState();
    for (let i = 0; i < 3000; i++) {
      s.position.set(rnd() - 0.5, 0.3 + 1.6 * rnd(), 0.6 + 2 * rnd());
      s.velocity.set(4 * (rnd() - 0.5), 6 * (rnd() - 0.4), -25 * rnd());
      s.orientation.copy(new Quaternion(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize());
      s.angularVelocity.set(60 * (rnd() - 0.5), 120 * (rnd() - 0.5), 60 * (rnd() - 0.5));
      sim.wind.set(6 * (rnd() - 0.5), 0, 6 * (rnd() - 0.5));
      const t = run(sim, s);
      const p = sim.state.position;
      if (!(Number.isFinite(p.x + p.y + p.z + sim.chainEnergy) && t < 15 && p.y > -0.05)) throw new Error(`kast ${i}: ${p.toArray()} t=${t}`);
    }
  }, 60000);

  it('tunnlar inte i 25 m/s', () => {
    const sim = new PuttSimulation(DISCS.stable);
    const shoot = (y: number, tilt: number): number => {
      const s = emptyState();
      s.position.set(0, y, 2);
      s.velocity.set(0, 0.4, -25);
      s.orientation.setFromAxisAngle(new Vector3(1, 0, 0), tilt);
      let through = 0;
      run(sim, s, () => { const p = sim.state.position; if (Math.abs(p.x) < 0.02 && p.z < -0.15 && p.z > -0.6 && p.y < BASKET.bandTop) through++; });
      return through;
    };
    for (const tilt of [0, 0.4, 1.57]) {
      expect(shoot(0.4, tilt)).toBe(0); // stolpen
      expect(shoot(1.36, tilt)).toBe(0); // bandet
      expect(shoot(0.7, tilt)).toBe(0); // buren
      expect(shoot(1.05, tilt)).toBe(0); // kedjor och stolpe
    }
  });

  it('en disc som släpps i buren blir kvar och en på taket räknas inte', () => {
    const sim = new PuttSimulation(DISCS.stable);
    const s = emptyState();
    s.position.set(0.17, 0.78, 0);
    run(sim, s);
    expect(sim.result).toBe('made');
    expect(sim.state.position.y).toBeGreaterThan(BASKET.rimHeight - BASKET.cageDepth);
    s.position.set(0.1, 1.55, 0.1);
    run(sim, s);
    expect(sim.result).toBe('missed');
  });
});

describe('kedjor och händelser', () => {
  it('behåller längden, svajar i vind och kommer till ro efter träff', () => {
    const sim = new PuttSimulation(DISCS.stable);
    const rest = sim.chains.positions.slice();
    sim.wind.set(5, 0, 0);
    let sway = 0;
    for (let i = 0; i < 400; i++) {
      sim.step(DT);
      for (let k = 0; k < rest.length; k++) sway = Math.max(sway, Math.abs(sim.chains.positions[k]! - rest[k]!));
    }
    expect(sway).toBeGreaterThan(0.001);
    expect(sway).toBeLessThan(0.08);
    sim.wind.set(0, 0, 0);
    let peak = 0;
    let stretch = 0;
    const o = sim.chains.strands[0]!.nodes;
    const link = Math.hypot(BASKET.outerTopRadius - BASKET.chainBottomRadius, BASKET.chainTop - BASKET.chainBottomY) * BASKET.chainSlack / 8;
    run(sim, solvePutt(new Vector3(6, 1.2, 0), DISCS.stable, CALM), () => {
      peak = Math.max(peak, sim.chainEnergy);
      for (let i = 0; i < 8; i++) stretch = Math.max(stretch, Math.hypot(o[i * 3 + 3]! - o[i * 3]!, o[i * 3 + 4]! - o[i * 3 + 1]!, o[i * 3 + 5]! - o[i * 3 + 2]!) / link);
    });
    expect(peak).toBeGreaterThan(0.5);
    expect(stretch).toBeLessThan(1.1);
    for (let i = 0; i < 72 * 4; i++) sim.step(DT);
    expect(sim.chainEnergy).toBeLessThan(0.03);
    for (let i = 0; i < 72 * 6; i++) sim.step(DT);
    expect(sim.chainEnergy).toBeLessThan(0.001);
  });

  it('skickar händelser med rimlig fart och takt', () => {
    const sim = new PuttSimulation(DISCS.stable);
    const seen: string[] = [];
    let first = 0;
    const off = sim.onEvent((e) => {
      if (seen.length === 0) first = e.speed;
      seen.push(e.type);
      expect(Number.isFinite(e.position.x)).toBe(true);
    });
    run(sim, solvePutt(new Vector3(0, 1.2, 6), DISCS.stable, CALM, { target: new Vector3(0.05, 1.08, 0) }));
    expect(seen[0]).toBe('chain');
    expect(first).toBeGreaterThan(3);
    expect(first).toBeLessThan(12);
    expect(seen.filter((t) => t === 'made')).toHaveLength(1);
    expect(seen.length).toBeLessThan(30);
    off();
    const count = seen.length;
    run(sim, solvePutt(new Vector3(0, 1.2, 6), DISCS.stable, CALM));
    expect(seen).toHaveLength(count);
  });
});
