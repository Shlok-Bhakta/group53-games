import { gustShape, rng, type Vec } from "../../../convex/golf/engine";

export const WISPS = { gap: 1.7, sparse: 2.4, span: 7, len: 3.2, width: 0.15, wave: 0.22, life: 0.42, lag: 0.1, ease: 0.35 };
const CALM = 0.3;
const MEAN = 0.65;

export const gustAt = (dir: Vec, clock: number) => (gustShape(dir, clock) - CALM) / (1 - CALM);

export type Drift = { phase: number; level: number };
export function drifter() {
  const seen = new WeakMap<Vec, Drift & { at: number }>();
  return (dir: Vec, t: number, gust: number): Drift => {
    const last = seen.get(dir);
    const dt = last ? Math.min(WISPS.lag, Math.max(0, t - last.at)) : 0;
    const level = last ? last.level + (gust - last.level) * Math.min(1, dt / WISPS.ease) : gust;
    const phase = last ? last.phase + (dt * (CALM + level * (1 - CALM))) / MEAN : 0;
    seen.set(dir, { phase, level, at: t });
    return { phase, level };
  };
}

export const travelOf = (phase: number, strength: number) => phase * (2.5 + strength * 1.1);

export type Span = { u0: number; u1: number; v0: number; v1: number };
export type Wisp = { id: string; head: number; y: number; len: number; alpha: number; wave: number };
export const wispGap = (strength: number, zone: boolean) => (zone ? WISPS.gap : WISPS.gap * WISPS.sparse * (1.15 - strength * 0.05));
export function wisps(at: Span, strength: number, phase: number, level: number, fadeFrom = 0, every = 1): Wisp[] {
  const { span } = WISPS;
  const gap = wispGap(strength, fadeFrom > 0);
  const travel = travelOf(phase, strength);
  const out: Wisp[] = [];
  const first = (n: number) => Math.floor(n / every) * every;
  for (let i = first(Math.floor(at.v0 / gap) - 1); i * gap <= at.v1 + gap; i += every) {
    const k0 = Math.floor((at.u0 - travel) / span) - 2;
    const k1 = Math.ceil((at.u1 - travel) / span) + 1;
    for (let k = k0; k <= k1; k++) {
      const r = rng(Math.imul(i, 7919) ^ Math.imul(k, 104729) ^ 977);
      const head = travel + k * span + r() * span * 0.6;
      const len = WISPS.len * (0.6 + r() * 0.8) * (0.75 + 0.5 * level);
      const y = i * gap + (r() - 0.5) * gap * 0.5;
      const life = (phase * WISPS.life * (0.8 + r() * 0.4) + r()) % 1;
      const fade = Math.sin(Math.PI * life);
      const edge = fadeFrom ? Math.max(0, 1 - Math.abs(head - len / 2) / fadeFrom) : 1;
      const alpha = 0.85 * edge * fade * (0.4 + 0.6 * level);
      if (head < at.u0 || head - len > at.u1 || alpha < 0.01) continue;
      out.push({ id: `${i}:${k}`, head, y, len, alpha, wave: r() * 6.28 + phase * 2.2 });
    }
  }
  return out;
}
