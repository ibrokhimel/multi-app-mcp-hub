/**
 * Spring physics for UI motion, with no animation library.
 *
 * A damped spring released from 1 and pulled to 0 has a closed-form solution, so the motion is
 * sampled once into Web Animations keyframes and then runs on the compositor (transform and opacity).
 * Under-damped springs overshoot a little, which is what makes the motion feel physical.
 */
import { prefersReducedMotion } from './keys';

export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass?: number;
}

/** Message bubble travelling up from the composer: quick, one small overshoot. */
export const SPRING_FLIGHT: SpringConfig = { stiffness: 320, damping: 27 };
/** Small elements appearing in place. */
export const SPRING_POP: SpringConfig = { stiffness: 460, damping: 32 };

/** Remaining displacement at time t (seconds): 1 at the start, 0 at rest. */
export function springAt(t: number, { stiffness: k, damping: c, mass: m = 1 }: SpringConfig): number {
  const w0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    return Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
  }
  if (zeta === 1) return Math.exp(-w0 * t) * (1 + w0 * t);
  const s = Math.sqrt(zeta * zeta - 1);
  const r1 = -w0 * (zeta - s);
  const r2 = -w0 * (zeta + s);
  return (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
}

/** Samples the spring every `dt` seconds until it has settled (or `maxSeconds`). Always ends at exactly 0. */
export function springSamples(cfg: SpringConfig, dt = 1 / 60, maxSeconds = 1.6): number[] {
  const out: number[] = [];
  let calm = 0;
  for (let t = 0; t <= maxSeconds; t += dt) {
    const x = springAt(t, cfg);
    out.push(x);
    // settled: close to rest for a few frames in a row
    calm = Math.abs(x) < 0.002 ? calm + 1 : 0;
    if (calm >= 4) break;
  }
  out[out.length - 1] = 0;
  return out;
}

/** Sideways part of the send flight: quick and nearly without overshoot. */
export const FLIGHT_X: SpringConfig = { stiffness: 420, damping: 34 };
/** Upward part of the send flight. */
export const FLIGHT_Y: SpringConfig = SPRING_FLIGHT;
/** The rise starts this much later than the sideways move, so the path bends like an L with a round corner. */
export const FLIGHT_Y_DELAY = 0.13;

const settleTime = (cfg: SpringConfig) => (springSamples(cfg).length - 1) / 60;

/**
 * Flies `clone` (position: fixed) from the viewport point `start` to wherever `target()` is on each frame.
 * Sideways first, then up. The target is read every frame, so the clone still lands exactly on its element
 * when the conversation scrolls during the flight. Returns a cancel function; `done` runs once at the end.
 */
export function fly(
  clone: HTMLElement,
  start: { x: number; y: number },
  target: () => DOMRect,
  done: () => void,
  opts: { background?: string } = {},
): () => void {
  const end = Math.max(settleTime(FLIGHT_X), FLIGHT_Y_DELAY + settleTime(FLIGHT_Y));
  let bg: ((k: number) => string) | undefined;
  const m = opts.background?.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const [r, g, b, a = '1'] = m[1].split(/[,/ ]+/).filter(Boolean);
    bg = (k) => `rgba(${r}, ${g}, ${b}, ${(Number(a) * k).toFixed(3)})`;
  }
  let t0 = 0;
  let raf = 0;
  let over = false;
  const finish = () => {
    if (over) return;
    over = true;
    cancelAnimationFrame(raf);
    done();
  };
  const frame = (now: number) => {
    if (!t0) t0 = now;
    const t = (now - t0) / 1000;
    const r = target();
    const kx = t >= end ? 0 : springAt(t, FLIGHT_X);
    const ky = t >= end ? 0 : t < FLIGHT_Y_DELAY ? 1 : springAt(t - FLIGHT_Y_DELAY, FLIGHT_Y);
    const x = r.left + (start.x - r.left) * kx;
    const y = r.top + (start.y - r.top) * ky;
    clone.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
    // the bubble's background shows up during the sideways move, so the text lands in a bubble
    if (bg) clone.style.backgroundColor = bg(Math.min(1, t / 0.22));
    if (t >= end) return finish();
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return finish;
}

interface Pose {
  x?: number;
  y?: number;
  scale?: number;
  opacity?: number;
}

/**
 * Moves an element from `from` to its natural place (identity) with a spring.
 * `x` and `y` may use different springs, so the path is a little curved instead of a straight slide.
 * Returns the animation (or undefined under reduced motion, where a short fade is used instead).
 */
export function springIn(
  el: HTMLElement,
  from: Pose,
  opts: { x?: SpringConfig; y?: SpringConfig; fadeBackground?: boolean } = {},
): Animation | undefined {
  if (prefersReducedMotion()) {
    return el.animate([{ opacity: from.opacity ?? 0 }, { opacity: 1 }], { duration: 100, easing: 'ease-out' });
  }
  const cfgY = opts.y ?? SPRING_FLIGHT;
  const cfgX = opts.x ?? { ...cfgY, stiffness: cfgY.stiffness * 0.7, damping: cfgY.damping * 0.9 };
  const sx = springSamples(cfgX);
  const sy = springSamples(cfgY);
  const n = Math.max(sx.length, sy.length);
  const at = (a: number[], i: number) => a[Math.min(i, a.length - 1)];

  // background is revealed over the first third, so text appears to leave the composer and land in a bubble
  let bg: ((a: number) => string) | undefined;
  if (opts.fadeBackground) {
    const c = getComputedStyle(el).backgroundColor;
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (m) {
      const [r, g, b, a = '1'] = m[1].split(/[,/ ]+/).filter(Boolean);
      bg = (k) => `rgba(${r}, ${g}, ${b}, ${(Number(a) * k).toFixed(3)})`;
    }
  }

  const frames: Keyframe[] = [];
  for (let i = 0; i < n; i++) {
    const dx = (from.x ?? 0) * at(sx, i);
    const dy = (from.y ?? 0) * at(sy, i);
    const ds = 1 + ((from.scale ?? 1) - 1) * at(sy, i);
    const f: Keyframe = { offset: n === 1 ? 1 : i / (n - 1), transform: `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${ds.toFixed(4)})` };
    if (from.opacity !== undefined) f.opacity = Math.min(1, Math.max(0, 1 - (1 - from.opacity) * at(sy, i)));
    if (bg) f.backgroundColor = bg(Math.min(1, i / Math.max(1, n * 0.33)));
    frames.push(f);
  }
  return el.animate(frames, { duration: Math.round((n - 1) * (1000 / 60)), easing: 'linear' });
}
