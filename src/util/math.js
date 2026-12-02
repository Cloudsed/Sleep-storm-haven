// Small, dependency-free math helpers shared by the scene.

export const TAU = Math.PI * 2;

export const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (a === b ? 0 : (v - a) / (b - a));
export const smoothstep = (min, max, v) => {
  const t = clamp((v - min) / (max - min || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Frame-rate independent exponential smoothing. */
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));

/** Deterministic PRNG (mulberry32). */
export function mulberry32(seed = 1) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const randRange = (rng, min, max) => min + rng() * (max - min);
export const randInt = (rng, min, max) => Math.floor(randRange(rng, min, max + 1));
export const pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];
export const chance = (rng, p) => rng() < p;

/** Cheap deterministic hash -> [0,1). */
export function hash1(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/** Cheap 2D value noise, enough for CPU-side camera/particle drift. */
export function valueNoise2(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash1(xi + yi * 57.0);
  const b = hash1(xi + 1 + yi * 57.0);
  const c = hash1(xi + (yi + 1) * 57.0);
  const d = hash1(xi + 1 + (yi + 1) * 57.0);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

export function fbm2(x, y, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2(x * freq, y * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return sum / norm;
}

/** Polar rose-ish radius used to make ragged island silhouettes. */
export function raggedRadius(angle, base, roughness = 0.24, seed = 0) {
  const n =
    Math.sin(angle * 3 + seed) * 0.5 +
    Math.sin(angle * 7 + 1.7 + seed * 2) * 0.28 +
    Math.sin(angle * 13 - 0.8 + seed) * 0.12;
  return base * (1 + roughness * (n * 0.8 + (hash1(seed + angle * 7.31) - 0.5) * 0.28));
}

export const toRad = (d) => (d * Math.PI) / 180;
export const toDeg = (r) => (r * 180) / Math.PI;

/** Yaw/pitch that makes a camera (default -Z forward) look at target from eye. */
export function lookAngles(eye, target) {
  const dx = target.x - eye.x;
  const dy = target.y - eye.y;
  const dz = target.z - eye.z;
  const horiz = Math.hypot(dx, dz) || 1e-6;
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(dy, horiz),
  };
}

/** Shortest-path angle lerp in radians. */
export function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return a + d * t;
}
