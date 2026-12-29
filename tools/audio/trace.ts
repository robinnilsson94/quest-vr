/** Kör den riktiga fysiken och skriver ljudhändelser som JSON (används av demo.mjs). */
import { Vector3 } from 'three';
import { DISCS, PuttSimulation, solvePutt, type Surface } from '../../src/physics';

export interface TraceFrame { t: number; energy: number; pos: number[]; speed: number; spin: number; flying: boolean }
export interface Trace { name: string; surface: Surface; events: { t: number; type: string; pos: number[]; speed: number }[]; frames: TraceFrame[] }

export function run(name: string, target: Vector3, speed?: number, distance = 6, surface: Surface = 'grass'): Trace {
  const spec = Object.values(DISCS)[0]!;
  const sim = new PuttSimulation(spec);
  sim.surface = surface;
  const start = 0.8;
  sim.release(solvePutt(new Vector3(0.1, 1.35, distance), spec, sim.wind, { target, speed }));
  const out: Trace = { name, surface, events: [], frames: [] };
  let t = start;
  const r = (v: number): number => Math.round(v * 1000) / 1000;
  sim.onEvent((e) => out.events.push({ t: r(t), type: e.type, pos: e.position.toArray().map(r), speed: r(e.speed) }));
  for (let i = 0; i < 72 * 9; i++) {
    sim.step(1 / 72);
    t += 1 / 72;
    out.frames.push({ t: r(t), energy: Math.round(sim.chainEnergy * 1e5) / 1e5, pos: sim.state.position.toArray().map(r),
      speed: r(sim.state.velocity.length()), spin: r(sim.state.angularVelocity.length()), flying: sim.status === 'flying' });
  }
  return out;
}

export function traces(): Trace[] {
  return [
    run('putt', new Vector3(0, 1.08, 0)),
    run('miss', new Vector3(0.2, 0.84, 0.2)),
    run('band', new Vector3(0.03, 1.4, 0.1)),
    run('hard', new Vector3(0.03, 1.1, 0), 13, 9),
    run('air', new Vector3(0.75, 1.0, 0)),
    run('snow', new Vector3(0.75, 1.0, 0), undefined, 6, 'snow'),
    run('rock', new Vector3(0.75, 1.0, 0), undefined, 6, 'rock'),
    run('floor', new Vector3(0.75, 1.0, 0), undefined, 6, 'floor'),
  ];
}
