// Cinema-grade 24-Hour Celestial Time-of-Day & Smooth Time-Lapse Engine for 孤屿·雨夜 / Storm Haven
//
// Runs on a true continuous 24-hour clock (hour in [0, 24)):
//   - Sun  rises cleanly from the East sea horizon at 06:00, arcs high across midday (12:30),
//          sinks into molten-copper West horizon sunset at 17:38 (dusk), sets at 18:00.
//   - Moon rises cleanly from the East sea horizon at 18:00, arcs high across midnight (00:30),
//          and sets into the West sea horizon at 06:00 as dawn breaks!
//
// Switching between 雨夜 (00:30), 黄昏 (17:38), and 白昼 (12:30) ALWAYS flows forward in time
// along the real 24-hour celestial orbit with smooth time-lapse cloud/wave acceleration.

import * as THREE from 'three';
import { clamp, lerp } from './util/math.js';
import { CABIN_LIFT } from './world/layout.js';

export const TOD_ORDER = ['night', 'dusk', 'day'];

// Target 24-hour clock stops for the 3 selectable user modes
export const TOD_TARGET_HOUR = {
  night: 0.5,    // 00:30 — midnight storm, moon high overhead
  day: 12.5,     // 12:30 — Nordic silver storm daylight, sun high overhead
  dusk: 17.63,   // 17:38 — low molten-copper sun kissing West sea horizon
};

export const TOD_MODES = {
  night: {
    id: 'night',
    hour: TOD_TARGET_HOUR.night,
    label: '雨夜',
    en: 'MIDNIGHT STORM',
    toast: '夜幕沉降 · 月升东海，万籁归于雨声',
  },
  dusk: {
    id: 'dusk',
    hour: TOD_TARGET_HOUR.dusk,
    label: '黄昏',
    en: 'SOLITARY DUSK',
    toast: '残阳西沉 · 孤屿独留一盏暖灯',
  },
  day: {
    id: 'day',
    hour: TOD_TARGET_HOUR.day,
    label: '白昼',
    en: 'SILVER DOWNPOUR',
    toast: '旭日东升 · 银雾暴雨漫过海面',
  },
};

/**
 * Exact unit-sphere circular 24-hour celestial orbit across the open-sea vista (+Z):
 *  - 06:00 -> (+0.78,  0.00, +0.6258) : rises cleanly from the East sea horizon (left)
 *  - 12:00 -> ( 0.00, +0.78, +0.6258) : arcs high overhead across the stormy sea sky
 *  - 18:00 -> (-0.78,  0.00, +0.6258) : sets cleanly into the West sea horizon (right)
 *  - 00:00 -> ( 0.00, -0.78, +0.6258) : deep below horizon (invisible)
 */
export function celestialDirAt(hour, offsetHours = 0, outVec = null) {
  const ang = ((hour - 6.0 + offsetHours) / 24.0) * Math.PI * 2;
  const r = 0.78;
  const x = Math.cos(ang) * r;
  const y = Math.sin(ang) * r;
  const z = 0.62578; // sqrt(1 - 0.78^2) -> unit length = 1.000 everywhere
  if (outVec) return outVec.set(x, y, z);
  return new THREE.Vector3(x, y, z);
}

export function formatHour24(hour) {
  const wrapped = ((hour % 24) + 24) % 24;
  const totalMin = Math.floor(wrapped * 60 + 0.5) % 1440;
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// 6 Keyframes around the 24-hour cycle (smooth periodic interpolation!)
//   00:30 night  -> 05:15 pre-dawn -> 06:25 misty rose dawn ->
//   12:30 day    -> 17:38 solitary molten-copper dusk -> 19:15 blue twilight -> wraps to 00:30!
// ---------------------------------------------------------------------------

const NIGHT_STOP = {
  fogColor: '#0b1620',
  fogDensity: 0.0044,
  envIntensity: 0.58,
  dayness: 0.0,
  duskness: 0.0,
  lightningFreq: 0.58,
  sky: {
    zenith: '#02060e',
    horizon: '#142634',
    cloudDark: '#091119',
    cloudLight: '#314756',
    sunColor: '#e89052',
    moonColor: '#82a9c4',
    duskWarm: '#b87654',
    sunPower: 0.0,
    moonPower: 0.42,
    coverage: 0.80,
    stars: 0.08,
  },
  ocean: {
    deep: '#02070d',
    horizon: '#1c313d',
    zenith: '#03080e',
    foam: '#9db4b9',
    glintColor: '#7fa4ba',
    biolum: 0.02,
  },
  lights: {
    hemiSky: '#3e5e6f',
    hemiGround: '#070d12',
    hemiIntensity: 0.72,
    moonColor: '#91b1c7',
    moonIntensity: 1.06,
    sunColor: '#ffd2a5',
    sunIntensity: 0.0,
    porchScale: 1.04,
    interiorScale: 1.0,
    stoveScale: 1.0,
  },
  rain: {
    dropColor: '#a6c4d4',
    splashColor: '#c2d4da',
    lampColor: '#ffc386',
    mistColor: '#6f8ea0',
    sunTint: '#8cb4cc',
    sunRimGain: 0.14,
  },
  post: {
    exposure: 1.14,
    vignette: 0.68,
    grain: 0.034,
    ca: 0.68,
    saturation: 0.92,
    contrast: 1.06,
    tint: [0.93, 1.0, 1.07],
    lift: [0.003, 0.008, 0.013],
    warmth: 0.035,
    bloomStrength: 0.48,
    bloomRadius: 0.72,
    bloomThreshold: 0.48,
    shadowTint: [0.87, 0.97, 1.12],
    highlightTint: [1.04, 1.0, 0.94],
  },
  puddleSky: '#152731',
  windowDay: 0.0,
};

const DAWN_STOP = {
  fogColor: '#283142',
  fogDensity: 0.0040,
  envIntensity: 0.72,
  dayness: 0.42,
  duskness: 0.72,
  lightningFreq: 0.12,
  sky: {
    zenith: '#111b30',
    horizon: '#7a5d64',
    cloudDark: '#1c2436',
    cloudLight: '#7d7a8a',
    sunColor: '#f5b078',
    moonColor: '#8ba8c4',
    duskWarm: '#df9468',
    sunPower: 0.92,
    moonPower: 0.12,
    coverage: 0.80,
    stars: 0.04,
  },
  ocean: {
    deep: '#071321',
    horizon: '#555866',
    zenith: '#142236',
    foam: '#cfd2d6',
    glintColor: '#f2b17e',
    biolum: 0.0,
  },
  lights: {
    hemiSky: '#748299',
    hemiGround: '#171d29',
    hemiIntensity: 0.88,
    moonColor: '#8ca2bd',
    moonIntensity: 0.25,
    sunColor: '#f5b482',
    sunIntensity: 1.05,
    porchScale: 0.78,
    interiorScale: 0.82,
    stoveScale: 0.85,
  },
  rain: {
    dropColor: '#d3d5dc',
    splashColor: '#e6e8ee',
    lampColor: '#ffc488',
    mistColor: '#838494',
    sunTint: '#f6ba86',
    sunRimGain: 0.56,
  },
  post: {
    exposure: 1.08,
    vignette: 0.62,
    grain: 0.029,
    ca: 0.54,
    saturation: 0.98,
    contrast: 1.08,
    tint: [0.98, 0.99, 1.04],
    lift: [0.006, 0.008, 0.015],
    warmth: 0.045,
    bloomStrength: 0.46,
    bloomRadius: 0.72,
    bloomThreshold: 0.50,
    shadowTint: [0.87, 0.93, 1.13],
    highlightTint: [1.07, 0.99, 0.93],
  },
  puddleSky: '#4e5566',
  windowDay: 0.45,
};

const DAY_STOP = {
  fogColor: '#566d7b',
  fogDensity: 0.0034,
  envIntensity: 0.92,
  dayness: 1.0,
  duskness: 0.0,
  lightningFreq: 0.0,
  sky: {
    zenith: '#213747',
    horizon: '#8ca5b4',
    cloudDark: '#304554',
    cloudLight: '#b9ccd6',
    sunColor: '#eef0ea',
    moonColor: '#9fb4c4',
    duskWarm: '#cfd8dc',
    sunPower: 0.82,
    moonPower: 0.0,
    coverage: 0.84,
    stars: 0.0,
  },
  ocean: {
    deep: '#0b222e',
    horizon: '#5b7888',
    zenith: '#213c4d',
    foam: '#e5eff3',
    glintColor: '#e9ece6',
    biolum: 0.0,
  },
  lights: {
    hemiSky: '#a4c0d0',
    hemiGround: '#293e48',
    hemiIntensity: 1.14,
    moonColor: '#bfd4de',
    moonIntensity: 0.34,
    sunColor: '#e9eee8',
    sunIntensity: 1.22,
    porchScale: 0.44,
    interiorScale: 0.50,
    stoveScale: 0.55,
  },
  rain: {
    dropColor: '#f3f9fd',
    splashColor: '#ffffff',
    lampColor: '#ffe0aa',
    mistColor: '#bfd4df',
    sunTint: '#eef5fa',
    sunRimGain: 0.32,
  },
  post: {
    exposure: 1.05,
    vignette: 0.52,
    grain: 0.024,
    ca: 0.42,
    saturation: 0.94,
    contrast: 1.09,
    tint: [0.95, 1.0, 1.05],
    lift: [0.006, 0.010, 0.015],
    warmth: 0.02,
    bloomStrength: 0.34,
    bloomRadius: 0.64,
    bloomThreshold: 0.56,
    shadowTint: [0.91, 0.98, 1.08],
    highlightTint: [1.02, 1.01, 0.99],
  },
  puddleSky: '#748e9c',
  windowDay: 1.0,
};

const DUSK_STOP = {
  fogColor: '#212230',
  fogDensity: 0.0040,
  envIntensity: 0.74,
  dayness: 0.44,
  duskness: 1.0,
  lightningFreq: 0.14,
  sky: {
    zenith: '#0a1124',
    horizon: '#7d4742',
    cloudDark: '#161b2e',
    cloudLight: '#6b5b6e',
    sunColor: '#f2944c',
    moonColor: '#98b4cc',
    duskWarm: '#e6783a',
    sunPower: 1.12,
    moonPower: 0.08,
    coverage: 0.79,
    stars: 0.14,
  },
  ocean: {
    deep: '#070e1c',
    horizon: '#5c454a',
    zenith: '#10182e',
    foam: '#cbc1be',
    glintColor: '#ff9a52',
    biolum: 0.0,
  },
  lights: {
    hemiSky: '#686480',
    hemiGround: '#131622',
    hemiIntensity: 0.86,
    moonColor: '#7488b0',
    moonIntensity: 0.42,
    sunColor: '#ff9652',
    sunIntensity: 1.38,
    porchScale: 0.96,
    interiorScale: 0.96,
    stoveScale: 0.95,
  },
  rain: {
    dropColor: '#cfc6cb',
    splashColor: '#e2d6d4',
    lampColor: '#ffb770',
    mistColor: '#766472',
    sunTint: '#ffa85e',
    sunRimGain: 0.72,
  },
  post: {
    exposure: 1.09,
    vignette: 0.68,
    grain: 0.032,
    ca: 0.60,
    saturation: 1.02,
    contrast: 1.10,
    tint: [1.0, 0.98, 1.02],
    lift: [0.007, 0.006, 0.015],
    warmth: 0.062,
    bloomStrength: 0.54,
    bloomRadius: 0.76,
    bloomThreshold: 0.46,
    shadowTint: [0.84, 0.90, 1.16],
    highlightTint: [1.10, 0.98, 0.89],
  },
  puddleSky: '#443c4b',
  windowDay: 0.40,
};

const CYCLE_STOPS = [
  { hour: 0.5, data: NIGHT_STOP },
  { hour: 4.8, data: NIGHT_STOP },
  { hour: 6.35, data: DAWN_STOP },
  { hour: 10.5, data: DAY_STOP },
  { hour: 14.5, data: DAY_STOP },
  { hour: 17.63, data: DUSK_STOP },
  { hour: 19.6, data: NIGHT_STOP },
];

function parseStop(data) {
  return {
    data,
    fogColor: new THREE.Color(data.fogColor),
    skyZenith: new THREE.Color(data.sky.zenith),
    skyHorizon: new THREE.Color(data.sky.horizon),
    skyCloudDark: new THREE.Color(data.sky.cloudDark),
    skyCloudLight: new THREE.Color(data.sky.cloudLight),
    skySunColor: new THREE.Color(data.sky.sunColor),
    skyMoonColor: new THREE.Color(data.sky.moonColor),
    skyDuskWarm: new THREE.Color(data.sky.duskWarm),
    oceanDeep: new THREE.Color(data.ocean.deep),
    oceanHorizon: new THREE.Color(data.ocean.horizon),
    oceanZenith: new THREE.Color(data.ocean.zenith),
    oceanFoam: new THREE.Color(data.ocean.foam),
    oceanGlint: new THREE.Color(data.ocean.glintColor),
    hemiSky: new THREE.Color(data.lights.hemiSky),
    hemiGround: new THREE.Color(data.lights.hemiGround),
    moonColor: new THREE.Color(data.lights.moonColor),
    sunColor: new THREE.Color(data.lights.sunColor),
    dropColor: new THREE.Color(data.rain.dropColor),
    splashColor: new THREE.Color(data.rain.splashColor),
    lampColor: new THREE.Color(data.rain.lampColor),
    mistColor: new THREE.Color(data.rain.mistColor),
    sunTint: new THREE.Color(data.rain.sunTint),
    puddleSky: new THREE.Color(data.puddleSky),
  };
}

function easeInOutCubic(u) {
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

export class TimeOfDayController {
  constructor() {
    this.mode = 'night';
    this.currentHour = TOD_TARGET_HOUR.night;
    this.fromHour = this.currentHour;
    this.deltaHours = 0;
    this.animating = false;
    this.animElapsed = 0;
    this.animDuration = 4.6;
    this.timelapseSkyMul = 1.0;
    this.timelapseOceanMul = 1.0;
    this.dirty = true;

    this._stops = CYCLE_STOPS.map((s) => ({ hour: s.hour, parsed: parseStop(s.data) }));

    // Zero-GC scratch vectors/colors
    this._cOut = new THREE.Color();
    this._sunDir = new THREE.Vector3();
    this._moonDir = new THREE.Vector3();
    this._arr3A = [0, 0, 0];
    this._arr3B = [0, 0, 0];
    this._arr3C = [0, 0, 0];
    this._arr3D = [0, 0, 0];
  }

  get isTransitioning() {
    return this.animating;
  }

  get clockText() {
    return formatHour24(this.currentHour);
  }

  setMode(mode, { instant = false, duration = null } = {}) {
    if (!TOD_MODES[mode]) return false;
    const targetH = TOD_TARGET_HOUR[mode];
    const curWrapped = ((this.currentHour % 24) + 24) % 24;
    // Always flow FORWARD in real 24-hour time so the sun rises in the East & sets in the West!
    let forwardDelta = (targetH - curWrapped + 24) % 24;
    const changed = this.mode !== mode || forwardDelta > 0.04;
    this.mode = mode;

    if (instant) {
      this.currentHour = targetH;
      this.fromHour = targetH;
      this.deltaHours = 0;
      this.animating = false;
      this.animElapsed = 0;
      this.timelapseSkyMul = 1.0;
      this.timelapseOceanMul = 1.0;
      this.dirty = true;
      return changed;
    }

    if (forwardDelta < 0.05) {
      this.currentHour = targetH;
      this.animating = false;
      this.timelapseSkyMul = 1.0;
      this.timelapseOceanMul = 1.0;
      this.dirty = true;
      return false;
    }

    this.fromHour = curWrapped;
    this.deltaHours = forwardDelta;
    this.animElapsed = 0;
    // Natural cinematic time-lapse pacing proportional to elapsed hours (~4.5 s for ~6 h, ~6.4 s for ~12 h, ~7.8 s for ~18 h)
    this.animDuration =
      duration != null
        ? Math.max(0.4, duration)
        : clamp(3.4 + (forwardDelta / 24) * 5.6, 4.2, 8.0);
    this.animating = true;
    this.dirty = true;
    return true;
  }

  cycle({ instant = false } = {}) {
    // Natural chronological order when pressing T: 雨夜 (00:30) -> 白昼 (12:30) -> 黄昏 (17:38) -> 雨夜 (00:30)!
    const chrono = ['night', 'day', 'dusk'];
    const idx = chrono.indexOf(this.mode);
    const next = chrono[(idx + 1) % chrono.length];
    this.setMode(next, { instant });
    return TOD_MODES[next];
  }

  #findBracketingStops(hourWrapped) {
    const stops = this._stops;
    const n = stops.length;
    for (let i = 0; i < n; i++) {
      const a = stops[i];
      const b = stops[(i + 1) % n];
      const hA = a.hour;
      const hB = i + 1 < n ? b.hour : b.hour + 24;
      const hQ = hourWrapped < stops[0].hour ? hourWrapped + 24 : hourWrapped;
      if (hQ >= hA && hQ <= hB) {
        const span = Math.max(0.0001, hB - hA);
        const u = clamp((hQ - hA) / span, 0, 1);
        // Smoothstep between adjacent hour stops for silky transitions
        const smooth = u * u * (3 - 2 * u);
        return { pA: a.parsed, pB: b.parsed, t: smooth };
      }
    }
    return { pA: stops[0].parsed, pB: stops[0].parsed, t: 0 };
  }

  update(dt, { scene, renderer, sky, ocean, rain, world, post, lightning, activeScene }) {
    let rawProgress = 1.0;
    if (this.animating) {
      this.animElapsed += Math.min(0.05, Math.max(0, dt));
      rawProgress = clamp(this.animElapsed / Math.max(0.001, this.animDuration), 0, 1);
      const eased = easeInOutCubic(rawProgress);
      this.currentHour = (this.fromHour + this.deltaHours * eased) % 24;

      // Time-lapse motion surge proportional to simulated hour speed
      const bell = Math.pow(Math.sin(Math.PI * rawProgress), 1.15);
      const hourFactor = clamp(this.deltaHours / 12.0, 0.55, 1.55);
      this.timelapseSkyMul = 1.0 + bell * 3.8 * hourFactor;
      this.timelapseOceanMul = 1.0 + bell * 0.72 * hourFactor;
      this.dirty = true;

      if (rawProgress >= 1.0) {
        this.currentHour = (this.fromHour + this.deltaHours) % 24;
        this.animating = false;
        this.timelapseSkyMul = 1.0;
        this.timelapseOceanMul = 1.0;
      }
    } else {
      this.timelapseSkyMul = 1.0;
      this.timelapseOceanMul = 1.0;
    }

    if (sky?.setTimelapseMultiplier) sky.setTimelapseMultiplier(this.timelapseSkyMul);
    if (ocean?.setTimelapseMultiplier) ocean.setTimelapseMultiplier(this.timelapseOceanMul);

    const clockText = formatHour24(this.currentHour);
    if (!this.dirty || !scene || !sky || !ocean || !rain || !world || !post) {
      return { animating: this.animating, progress: rawProgress, hour: this.currentHour, clockText, mode: this.mode };
    }
    this.dirty = false;

    const h = ((this.currentHour % 24) + 24) % 24;
    const { pA, pB, t } = this.#findBracketingStops(h);
    const mA = pA.data;
    const mB = pB.data;

    // Physical 24-hour orbits: Sun rises East (06:00) -> high midday -> sets West (18:00);
    // Moon rises East (18:00) -> high midnight -> sets West (06:00)!
    const sunDir = celestialDirAt(h, 0, this._sunDir);
    const moonDir = celestialDirAt(h, 12, this._moonDir);

    const sunAbove = clamp((sunDir.y + 0.04) / 0.14, 0, 1);
    const moonAbove = clamp((moonDir.y + 0.04) / 0.14, 0, 1);

    const lerp3 = (a, b, dst) => {
      dst[0] = lerp(a[0], b[0], t);
      dst[1] = lerp(a[1], b[1], t);
      dst[2] = lerp(a[2], b[2], t);
      return dst;
    };

    const sceneId = activeScene?.id || 'arrival';
    const isAbyss = sceneId === 'abyss';
    const isHearth = sceneId === 'hearth';

    // 1. Fog & Clear Color
    const fogCol = this._cOut.copy(pA.fogColor).lerp(pB.fogColor, t);
    const dayness = lerp(mA.dayness, mB.dayness, t);
    const duskness = lerp(mA.duskness, mB.duskness, t);
    if (isAbyss && dayness < 0.35) fogCol.multiplyScalar(lerp(0.76, 1.0, dayness / 0.35));
    const fogDens = lerp(mA.fogDensity, mB.fogDensity, t);
    scene.fog.color.copy(fogCol);
    scene.fog.density = fogDens;
    renderer?.setClearColor(fogCol, 1);

    // 2. Sky Dome (dual independent Sun + Moon celestial bodies on real 24h orbits!)
    const su = sky.uniforms;
    su.uZenith.value.copy(pA.skyZenith).lerp(pB.skyZenith, t);
    su.uHorizon.value.copy(pA.skyHorizon).lerp(pB.skyHorizon, t);
    su.uCloudDark.value.copy(pA.skyCloudDark).lerp(pB.skyCloudDark, t);
    su.uCloudLight.value.copy(pA.skyCloudLight).lerp(pB.skyCloudLight, t);

    // Primary glow follows whichever body dominates (Sun by day/dawn/dusk, Moon at night)
    // while secondary moon/sun disc renders cleanly on its OWN exact orbital direction!
    const sunPow = lerp(mA.sky.sunPower, mB.sky.sunPower, t) * sunAbove;
    const moonPow = lerp(mA.sky.moonPower, mB.sky.moonPower, t) * moonAbove;

    su.uGlowColor.value.copy(pA.skySunColor).lerp(pB.skySunColor, t);
    if (su.uMoonGlowColor) su.uMoonGlowColor.value.copy(pA.skyMoonColor).lerp(pB.skyMoonColor, t);
    if (su.uDuskWarm) su.uDuskWarm.value.copy(pA.skyDuskWarm).lerp(pB.skyDuskWarm, t);
    su.uGlowDir.value.copy(sunDir);
    if (su.uMoonDir) su.uMoonDir.value.copy(moonDir);
    if (su.uMoonPower) su.uMoonPower.value = moonPow;
    su.uFogColor.value.copy(fogCol);

    const cov = lerp(mA.sky.coverage, mB.sky.coverage, t);
    const stars = lerp(mA.sky.stars, mB.sky.stars, t);
    sky.targets.glowPower = sunPow;
    sky.targets.coverage = cov;
    sky.targets.stars = stars;
    sky.targetDay = dayness;
    su.uGlowPower.value = sunPow;
    su.uCoverage.value = cov;
    su.uStars.value = stars;
    su.uDay.value = dayness;
    if (su.uDusk) su.uDusk.value = duskness;

    // 3. Ocean (tracks active celestial body — Sun during dawn/day/dusk, Moon at night!)
    const ou = ocean.uniforms;
    ou.uDeep.value.copy(pA.oceanDeep).lerp(pB.oceanDeep, t);
    ou.uHorizon.value.copy(pA.oceanHorizon).lerp(pB.oceanHorizon, t);
    ou.uZenith.value.copy(pA.oceanZenith).lerp(pB.oceanZenith, t);
    ou.uFoamColor.value.copy(pA.oceanFoam).lerp(pB.oceanFoam, t);
    ou.uMoonColor.value.copy(pA.oceanGlint).lerp(pB.oceanGlint, t);
    if (sunAbove >= moonAbove) {
      ou.uMoonDir.value.set(sunDir.x, Math.max(0.06, sunDir.y), sunDir.z).normalize();
    } else {
      ou.uMoonDir.value.set(moonDir.x, Math.max(0.08, moonDir.y), moonDir.z).normalize();
    }
    ou.uFogColor.value.copy(fogCol);
    ou.uFogDensity.value = fogDens;
    ou.uBiolum.value = lerp(mA.ocean.biolum, mB.ocean.biolum, t);
    if (ou.uDusk) ou.uDusk.value = duskness;

    // 4. Rain (tracks live Sun/Moon position for true backlit rim-scattering!)
    const ru = rain.shared;
    ru.uDropColor.value.copy(pA.dropColor).lerp(pB.dropColor, t);
    ru.uSplashColor.value.copy(pA.splashColor).lerp(pB.splashColor, t);
    ru.uLampColor.value.copy(pA.lampColor).lerp(pB.lampColor, t);
    ru.uSheetColor.value.copy(pA.mistColor).lerp(pB.mistColor, t);
    if (ru.uSunDir) ru.uSunDir.value.copy(sunAbove >= moonAbove ? sunDir : moonDir);
    if (ru.uSunTint) ru.uSunTint.value.copy(pA.sunTint).lerp(pB.sunTint, t);
    if (ru.uSunRimGain) ru.uSunRimGain.value = lerp(mA.rain.sunRimGain, mB.rain.sunRimGain, t);

    // 5. World Lights — Directional Sun & Moon physically follow their 24h orbital vectors!
    const sceneLights = activeScene?.lights || {};
    const basePorch = sceneLights.porch ?? 1.0;
    const baseInterior = sceneLights.interior ?? 1.0;
    const baseStove = sceneLights.stove ?? 0.55;

    world.hemi.color.copy(pA.hemiSky).lerp(pB.hemiSky, t);
    world.hemi.groundColor.copy(pA.hemiGround).lerp(pB.hemiGround, t);
    world.moon.color.copy(pA.moonColor).lerp(pB.moonColor, t);
    world.sun.color.copy(pA.sunColor).lerp(pB.sunColor, t);

    // Place directional light rigs at 165 m along the true celestial vectors
    world.sun.position.set(sunDir.x * 165, Math.max(8, sunDir.y * 165) + CABIN_LIFT, sunDir.z * 165);
    world.moon.position.set(moonDir.x * 135, Math.max(12, moonDir.y * 135) + CABIN_LIFT, moonDir.z * 135);

    world.base.hemiIntensity = lerp(mA.lights.hemiIntensity, mB.lights.hemiIntensity, t) * (isAbyss && dayness < 0.25 ? 0.72 : 1.0);
    world.base.moonIntensity = lerp(mA.lights.moonIntensity, mB.lights.moonIntensity, t) * (0.25 + 0.75 * moonAbove);
    world.base.sunIntensity = lerp(mA.lights.sunIntensity, mB.lights.sunIntensity, t) * sunAbove;

    const porchMul = lerp(mA.lights.porchScale, mB.lights.porchScale, t);
    const intMul = lerp(mA.lights.interiorScale, mB.lights.interiorScale, t);
    const stoveMul = lerp(mA.lights.stoveScale, mB.lights.stoveScale, t);
    world.base.porch = Math.max(0.32, (isHearth ? basePorch : Math.max(basePorch, 0.92)) * porchMul);
    world.base.interior = Math.max(0.42, (isHearth ? baseInterior : Math.max(baseInterior, 0.85)) * intMul);
    world.base.stove = Math.max(0.18, baseStove * stoveMul);

    scene.environmentIntensity = lerp(mA.envIntensity, mB.envIntensity, t);

    const winDay = lerp(mA.windowDay, mB.windowDay, t);
    if (world.hut?.windows?.uniforms) {
      world.hut.windows.uniforms.uDay.value = winDay;
      world.hut.windows.uniforms.uWarmColor.value.copy(ru.uLampColor.value);
    }
    if (world.porch?.puddleUniforms) {
      world.porch.puddleUniforms.uSky.value.copy(pA.puddleSky).lerp(pB.puddleSky, t);
      world.porch.puddleUniforms.uLampColor.value.copy(ru.uLampColor.value);
    }
    if (activeScene?.windows) {
      activeScene.windows.day = winDay;
    }

    // 6. Lightning cadence
    if (lightning) {
      const freq = lerp(mA.lightningFreq, mB.lightningFreq, t) * (isAbyss ? 1.45 : 1.0);
      lightning.setFrequency(freq);
      lightning.setAuto(freq > 0.04);
    }

    // 7. Post-processing Cinema Color Grading & Dynamic Split-Tone
    const postCfg = {
      exposure: lerp(mA.post.exposure, mB.post.exposure, t) * (isHearth ? 0.96 : 1.0),
      vignette: lerp(mA.post.vignette, mB.post.vignette, t),
      grain: lerp(mA.post.grain, mB.post.grain, t),
      ca: lerp(mA.post.ca, mB.post.ca, t),
      saturation: lerp(mA.post.saturation, mB.post.saturation, t),
      contrast: lerp(mA.post.contrast, mB.post.contrast, t),
      warmth: lerp(mA.post.warmth, mB.post.warmth, t) + (isHearth ? 0.045 : 0),
      tint: lerp3(mA.post.tint, mB.post.tint, this._arr3A),
      lift: lerp3(mA.post.lift, mB.post.lift, this._arr3B),
      bloomStrength: lerp(mA.post.bloomStrength, mB.post.bloomStrength, t),
      bloomRadius: lerp(mA.post.bloomRadius, mB.post.bloomRadius, t),
      bloomThreshold: lerp(mA.post.bloomThreshold, mB.post.bloomThreshold, t),
      shadowTint: lerp3(mA.post.shadowTint, mB.post.shadowTint, this._arr3C),
      highlightTint: lerp3(mA.post.highlightTint, mB.post.highlightTint, this._arr3D),
    };
    post.setConfig(postCfg);

    return { animating: this.animating, progress: rawProgress, hour: this.currentHour, clockText, mode: this.mode };
  }
}
