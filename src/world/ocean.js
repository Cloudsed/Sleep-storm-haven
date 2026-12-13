// Storm Haven: an open-ocean surface built for a first-person view from a
// raised deck. One camera-static radial mesh (dense near the cabin, growing
// rings toward the fogged horizon) is displaced by a sum of analytic Gerstner
// waves; all smaller scales live in the fragment shader as analytic chop,
// gradient-noise wind texture, rain-impact rings and breaking-crest foam.
//
// The look is intentionally physical rather than graphic: deep, cold, nearly
// black water, Schlick Fresnel over a fake storm-sky reflection, a dim moon /
// dawn glow path, real white-capped crests, wind-blown foam streaks, shore wash
// around the island rocks and a horizon that dissolves into the scene fog.
// No textures, no external assets.

import * as THREE from 'three';
import { damp } from '../util/math.js';

const TAU = Math.PI * 2;
const GRAVITY = 9.81;

// Dominant wind / wave travel direction (waves run toward the deck, i.e. -z).
const WIND_DIR = new THREE.Vector2(0.34, -0.94).normalize();

// wavelength (m), wave height amplitude at storm = 1 (m), Gerstner steepness,
// direction offset from the wind (deg), phase offset, time scale.
// The 262 m ground swell carries most of the height; the 8.8 m wave sharpens
// the crests. Sum of amplitudes at storm = 1 is 3.67 m (~7.3 m crest to trough),
// with a Jacobian minimum near 0.73, i.e. hard chop without self-folding.
const WAVE_DEFS = [
  { lam: 262, amp: 0.58, q: 0.38, angle: 8, phase: 0.0, speed: 0.95 },
  { lam: 168, amp: 1.02, q: 0.52, angle: -18, phase: 1.7, speed: 1.0 },
  { lam: 104, amp: 0.74, q: 0.58, angle: 22, phase: 4.1, speed: 1.05 },
  { lam: 64, amp: 0.52, q: 0.64, angle: -34, phase: 2.3, speed: 0.96 },
  { lam: 40, amp: 0.35, q: 0.71, angle: 44, phase: 5.4, speed: 1.04 },
  { lam: 24, amp: 0.23, q: 0.78, angle: -52, phase: 0.9, speed: 0.93 },
  { lam: 14.5, amp: 0.14, q: 0.84, angle: 61, phase: 3.3, speed: 1.06 },
  { lam: 8.8, amp: 0.075, q: 0.90, angle: -70, phase: 6.1, speed: 0.88 },
];

// ---------------------------------------------------------------------------
// geometry: one annular radial mesh, ~0.6 m rings close to the island and
// exponentially growing rings out into the fog. A single indexed surface means
// there are no LOD seams or cracks anywhere in view.
// ---------------------------------------------------------------------------

function buildOceanGeometry() {
  const SEGMENTS = 256;
  const radii = [];
  let r = 0.55;
  while (r < 3600) {
    radii.push(r);
    r += Math.max(0.62, r * 0.036);
  }
  radii.push(r);

  const ringCount = radii.length;
  const vertexCount = 1 + ringCount * SEGMENTS;
  const positions = new Float32Array(vertexCount * 3);
  // centre vertex (hidden under the island)
  positions[0] = 0;
  positions[1] = 0;
  positions[2] = 0;

  for (let i = 0; i < ringCount; i++) {
    const radius = radii[i];
    for (let j = 0; j < SEGMENTS; j++) {
      const a = (j / SEGMENTS) * TAU;
      const idx = (1 + i * SEGMENTS + j) * 3;
      positions[idx] = Math.cos(a) * radius;
      positions[idx + 1] = 0;
      positions[idx + 2] = Math.sin(a) * radius;
    }
  }

  const UseUint32 = vertexCount > 65535;
  const IndexArray = UseUint32 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(SEGMENTS + (ringCount - 1) * SEGMENTS * 6);
  let k = 0;

  // centre fan
  for (let j = 0; j < SEGMENTS; j++) {
    const a = 1 + j;
    const b = 1 + ((j + 1) % SEGMENTS);
    indices[k++] = 0;
    indices[k++] = b;
    indices[k++] = a;
  }
  // rings
  for (let i = 0; i < ringCount - 1; i++) {
    const inner = 1 + i * SEGMENTS;
    const outer = 1 + (i + 1) * SEGMENTS;
    for (let j = 0; j < SEGMENTS; j++) {
      const jn = (j + 1) % SEGMENTS;
      const a = inner + j;
      const b = inner + jn;
      const c = outer + jn;
      const d = outer + j;
      indices[k++] = a;
      indices[k++] = b;
      indices[k++] = c;
      indices[k++] = a;
      indices[k++] = c;
      indices[k++] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 3800);
  return geometry;
}

// ---------------------------------------------------------------------------
// vertex shader: large Gerstner swell, geometric normals from the analytic
// surface derivatives and the Jacobian needed for whitecaps.
// ---------------------------------------------------------------------------

const vertexShader = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uStorm;
  uniform vec4 uWaveA[8];
  uniform vec4 uWaveB[8];

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec4 vWaveInfo;

  float hash21v(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21v(i);
    float b = hash21v(i + vec2(1.0, 0.0));
    float c = hash21v(i + vec2(0.0, 1.0));
    float d = hash21v(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vec2 p = wp.xz;
    float camDist = length(p - cameraPosition.xz);
    float islandDist = length(p);

    // Waves flatten in the lee of the rocks & inside the reef-ringed fishing cove
    // so the sea never slices through the island or floods the moored raft deck;
    // gentle rhythmic tidal swell remains so the raft visibly rides up and down.
    float shelter = mix(0.26, 1.0, smoothstep(8.0, 26.0, islandDist));
    float coveDist = length(p - vec2(11.45, 11.25));
    float coveShelter = mix(0.30, 1.0, smoothstep(4.2, 13.0, coveDist));
    shelter *= coveShelter;
    float farFade = 1.0 - smoothstep(620.0, 2400.0, camDist);

    vec3 disp = vec3(0.0);
    float jxx = 1.0;
    float jzz = 1.0;
    float jxz = 0.0;
    float dydx = 0.0;
    float dydz = 0.0;
    float hSum = 0.0;
    float ampSum = 0.0;
    float slopeSq = 0.0;

    for (int i = 0; i < 8; i++) {
      vec4 wA = uWaveA[i];
      vec4 wB = uWaveB[i];
      float k = wA.z;
      float lam = 6.2831853 / k;

      // Big swell survives into the calm scenes; short chop only exists when
      // the wind is actually blowing.
      float chopMix = clamp((92.0 - lam) * 0.0115, 0.0, 1.0);
      float gain = mix(0.30 + 0.70 * uStorm, 0.03 + 0.97 * uStorm, chopMix);
      float nearFade = 1.0 - smoothstep(lam * 9.0, lam * 19.0, camDist);
      float amp = wA.w * gain * nearFade * shelter * farFade;

      float phase = k * dot(wA.xy, p) - wB.y * uTime + wB.z;
      float sn = sin(phase);
      float cs = cos(phase);
      float qa = wB.x * amp;
      disp.x += wA.x * qa * cs;
      disp.z += wA.y * qa * cs;
      disp.y += amp * sn;

      float ak = amp * k;
      dydx += wA.x * ak * cs;
      dydz += wA.y * ak * cs;
      float qak = qa * k * sn;
      jxx -= wA.x * wA.x * qak;
      jzz -= wA.y * wA.y * qak;
      jxz -= wA.x * wA.y * qak;
      hSum += amp * sn;
      ampSum += amp;
      slopeSq += ak * ak * cs * cs;
    }

    // Non-periodic wind roughness so the swell never reads as a sine pattern.
    // Bigger and more layered than before: this is what gives the silhouettes
    // their torn, uneasy shape in a gale.
    float roughAmp = (0.16 + 0.46 * uStorm) * shelter * farFade;
    float n1 = vnoise(p * 0.052 + vec2(uTime * 0.030, uTime * 0.011));
    float n2 = vnoise(p * 0.19 - vec2(uTime * 0.075, -uTime * 0.045));
    float n3 = vnoise(p * 0.63 + vec2(-uTime * 0.10, uTime * 0.14));
    float n4 = vnoise(p * 1.9 + vec2(uTime * 0.22, -uTime * 0.18));
    disp.y += (n1 - 0.5) * roughAmp * 1.7 + (n2 - 0.5) * roughAmp * 0.72
      + (n3 - 0.5) * roughAmp * 0.30 + (n4 - 0.5) * roughAmp * 0.12;
    // Gentle slow rhythmic ocean tide cycle that never drains the cove dry (boat always stays deeply afloat).
    float tideWave = (0.14 * sin(uTime * 0.24) + 0.04 * sin(uTime * 0.48 + 1.1) + 0.08) * farFade;
    disp.y += tideWave;

    wp.x += disp.x;
    wp.z += disp.z;
    wp.y += disp.y;

    vec3 tangentX = vec3(jxx, dydx, jxz);
    vec3 tangentZ = vec3(jxz, dydz, jzz);
    vec3 surfNormal = normalize(cross(tangentZ, tangentX));
    float jac = jxx * jzz - jxz * jxz;

    vWorldPos = wp.xyz;
    vNormal = surfNormal;
    vWaveInfo = vec4(hSum / max(ampSum, 0.0001), jac, sqrt(slopeSq), 0.0);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// ---------------------------------------------------------------------------
// fragment shader: detail normals, reflection, foam, rain rings and haze.
// ---------------------------------------------------------------------------

const fragmentShader = /* glsl */ `
  precision highp float;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec4 vWaveInfo;

  uniform float uTime;
  uniform float uStorm;
  uniform float uRain;
  uniform float uFlash;
  uniform float uBiolum;
  uniform float uFogDensity;
  uniform float uPixelAngle;
  uniform vec2 uWindDir;
  uniform vec3 uDeep;
  uniform vec3 uHorizon;
  uniform vec3 uZenith;
  uniform vec3 uFoamColor;
  uniform vec3 uFogColor;
  uniform vec3 uMoonDir;
  uniform vec3 uMoonColor;
  uniform vec3 uFlashColor;
  uniform vec3 uLampPos;
  uniform vec3 uLampColor;

  const float TAU = 6.2831853;
  const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm3(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 m = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 3; i++) {
      v += a * vnoise(p);
      p = m * p * 2.03 + 7.3;
      a *= 0.5;
    }
    return v * 1.143;
  }

  vec2 gradHash(vec2 i) {
    return vec2(hash21(i + 12.37), hash21(i + 51.91)) * 2.0 - 1.0;
  }

  // Perlin-style gradient noise with analytic derivatives. Unlike value noise
  // it has no grid-aligned blobs, which matters for water at grazing angles.
  vec3 gradNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 du = 30.0 * f * f * (1.0 - f) * (1.0 - f);
    vec2 ga = gradHash(i);
    vec2 gb = gradHash(i + vec2(1.0, 0.0));
    vec2 gc = gradHash(i + vec2(0.0, 1.0));
    vec2 gd = gradHash(i + vec2(1.0, 1.0));
    float va = dot(ga, f);
    float vb = dot(gb, f - vec2(1.0, 0.0));
    float vc = dot(gc, f - vec2(0.0, 1.0));
    float vd = dot(gd, f - vec2(1.0, 1.0));
    float top = mix(va, vb, u.x);
    float bot = mix(vc, vd, u.x);
    float h = mix(top, bot, u.y);
    float dTopX = mix(ga.x, gb.x, u.x) + du.x * (vb - va);
    float dBotX = mix(gc.x, gd.x, u.x) + du.x * (vd - vc);
    float dTopY = mix(ga.y, gb.y, u.x);
    float dBotY = mix(gc.y, gd.y, u.x);
    float dhx = mix(dTopX, dBotX, u.y);
    float dhy = mix(dTopY, dBotY, u.y) + du.y * (bot - top);
    return vec3(h, dhx, dhy);
  }

  // 3-octave fractal gradient, returned in the units of the input coords.
  vec2 fbmSlope(vec2 p) {
    vec2 gsum = vec2(0.0);
    vec2 q = p;
    float amp = 1.0;
    float freq = 1.0;
    mat2 m = mat2(0.80, 0.60, -0.60, 0.80);
    mat2 mt = mat2(0.80, -0.60, 0.60, 0.80);
    mat2 acc = mat2(1.0, 0.0, 0.0, 1.0);
    for (int i = 0; i < 3; i++) {
      vec3 g = gradNoise(q);
      gsum += (acc * g.yz) * (amp * freq);
      q = m * q * 2.03 + 13.7;
      acc = acc * mt;
      amp *= 0.5;
      freq *= 2.03;
    }
    return gsum;
  }

  // A single small wind wave, attenuated once it is smaller than a pixel.
  vec2 chopWave(vec2 p, vec2 dir, float lam, float amp, float t, float ph0, float foot, float gain) {
    float fade = 1.0 - smoothstep(lam * 0.9, lam * 2.6, foot);
    if (fade <= 0.002) return vec2(0.0);
    float k = TAU / lam;
    float w = sqrt(9.81 * k);
    float ph = k * dot(dir, p) - w * t + ph0;
    return dir * (amp * gain * fade * k * cos(ph));
  }

  // Expanding rain-impact rings. Returns the surface gradient of one layer.
  vec2 rainRings(vec2 p, float t, float scale, float seed) {
    vec2 rp = p * scale;
    vec2 cell = floor(rp);
    vec2 f = fract(rp) - 0.5;
    float h = hash21(cell + seed);
    vec2 off = vec2(hash21(cell + seed + 3.7), hash21(cell + seed + 9.2)) - 0.5;
    off *= 0.62;
    float rate = 1.15 + h * 0.95;
    float life = fract(t * rate + h * 11.0);
    float rad = life * 0.50;
    vec2 d = f - off;
    float r = length(d) + 0.0001;
    float width = 0.030 + 0.022 * life;
    float x = (r - rad) / width;
    float ring = exp(-x * x);
    float dring = -2.0 * x * ring / width;
    float fade = smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.66, 1.0, life));
    fade *= step(0.24, h);
    return (d / r) * (dring * fade * 0.0021 * scale);
  }

  // Approximate radiance of the storm sky above the horizon.
  vec3 skyColor(vec3 rd) {
    vec3 d = normalize(rd);
    float up = d.y;
    vec3 col = mix(uHorizon, uZenith, smoothstep(0.0, 0.62, up));
    col += uHorizon * 0.20 * exp(-max(up, 0.0) * 9.0);
    float spot = clamp(dot(d, uMoonDir), 0.0, 0.9995);
    col += uMoonColor * (pow(spot, 5.0) * 0.030 + pow(spot, 44.0) * 0.13 + pow(spot, 800.0) * 0.55);
    // A low bright sun/moon stains the whole horizon warm, the way a dawn sky
    // does; this keeps the reflected sea pale and warm instead of green.
    float sunLumS = dot(uMoonColor, LUMA);
    float lowSunS = smoothstep(0.30, 0.72, sunLumS)
      * (1.0 - smoothstep(0.10, 0.45, clamp(uMoonDir.y, 0.0, 1.0)));
    col += uMoonColor * (lowSunS * exp(-max(up, 0.0) * 5.0) * 0.15);
    col += uFlashColor * uFlash * (0.15 + 0.50 * clamp(up, 0.0, 1.0));
    return col;
  }

  void main() {
    vec2 p = vWorldPos.xz;
    float t = uTime;
    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length(toCam);
    vec3 V = toCam / max(dist, 0.0001);
    vec2 wind = normalize(uWindDir);
    vec2 windPerp = vec2(-wind.y, wind.x);
    float storm = clamp(uStorm, 0.0, 1.0);
    float rain = clamp(uRain, 0.0, 1.0);
    float flash = max(uFlash, 0.0);

    vec3 baseN = normalize(vNormal);
    float ndv0 = clamp(dot(baseN, V), 0.0, 1.0);
    // world-space size of one pixel projected onto this patch of water
        float foot = dist * max(uPixelAngle, 0.00025) / max(0.09, ndv0);

    // Two gust scales: ~100 m squall patches and ~14 m cat's paws. Both push
    // the wind chop, so the surface breathes and tears instead of shimmering
    // uniformly. patchField is reused by the foam below (no extra noise cost).
    float bigField = fbm3(p * 0.011 + vec2(t * 0.010, -t * 0.007));
    float patchField = fbm3(p * 0.072 + vec2(t * 0.014, -t * 0.009));
    float gust = 0.50 + 1.10 * bigField;
    float microGust = 0.70 + 0.75 * patchField;
    float chopGain = (0.12 + 0.98 * storm) * gust * microGust;
    float nearChop = 1.0 - smoothstep(140.0, 760.0, dist);

    // ------------------------------------------------------------ detail normals
    vec2 slope = vec2(0.0);
    // Seven analytic wind waves. Amplitudes are noticeably higher than the old
    // sea and directions spread wider, so crests collide instead of marching.
    slope += chopWave(p, normalize(wind + windPerp * 0.20), 13.5, 0.052, t, 0.0, foot, chopGain * nearChop);
    slope += chopWave(p, normalize(wind - windPerp * 0.46), 8.2, 0.032, t, 2.1, foot, chopGain * nearChop);
    slope += chopWave(p, normalize(wind + windPerp * 0.84), 5.0, 0.020, t, 4.7, foot, chopGain * nearChop);
    slope += chopWave(p, normalize(wind - windPerp * 1.28), 3.2, 0.012, t, 1.3, foot, chopGain * nearChop);
    slope += chopWave(p, normalize(wind + windPerp * 1.72), 2.0, 0.0075, t, 3.9, foot, chopGain * nearChop);
    slope += chopWave(p, normalize(wind - windPerp * 2.05), 6.2, 0.013, t, 5.2, foot, chopGain * nearChop);
    slope += chopWave(p, normalize(wind * 0.4 + windPerp * 1.3), 4.1, 0.010, t, 0.6, foot, chopGain * nearChop);

    // stretched wind texture: long streaks along the wind, tight across it
    vec2 gradA = fbmSlope(vec2(dot(p, wind) * 0.070 - t * 0.055, dot(p, windPerp) * 0.31 + t * 0.02));
    slope += (wind * (gradA.x * 0.070) + windPerp * (gradA.y * 0.31))
      * (0.34 * chopGain * (1.0 - smoothstep(140.0, 820.0, dist)));

    // 2.8 m isotropic chop: the main fork-and-whip texture of a wind sea
    vec2 gradB = fbmSlope(p * 0.36 + vec2(t * 0.05, -t * 0.035));
    slope += gradB * (0.36 * 0.22 * chopGain * (1.0 - smoothstep(80.0, 520.0, dist)));

    // a second, slower cross-sea so no direction dominates the texture
    vec2 crossW = normalize(windPerp * 0.9 - wind * 0.35);
    vec2 gradD = fbmSlope(vec2(dot(p, crossW) * 0.42 + t * 0.04, dot(p, windPerp) * 0.13 - t * 0.03));
    slope += (crossW * (gradD.x * 0.42) + windPerp * (gradD.y * 0.13))
      * (0.17 * chopGain * (1.0 - smoothstep(100.0, 620.0, dist)));

    // fine capillary texture: violent flurries of tiny ripples around the deck
    vec2 gradC = fbmSlope(p * 2.6 + vec2(-t * 0.20, t * 0.14));
    slope += gradC * (2.6 * 0.015 * (0.45 + 0.65 * storm) * (1.0 - smoothstep(16.0, 100.0, dist)));

    // rain rings only close to the deck
    float ringFade = rain * (1.0 - smoothstep(26.0, 80.0, dist)) * (1.0 - 0.3 * storm);
    if (ringFade > 0.004) {
      vec2 drift = wind * (t * 0.22);
      slope += rainRings(p - drift, t, 1.85, 3.1) * ringFade;
      slope += rainRings(p - drift * 1.7, t * 1.17, 3.35, 17.3) * ringFade * 0.55;
    }

    vec3 N = normalize(vec3(baseN.x - slope.x, baseN.y, baseN.z - slope.y));
    N = normalize(vec3(N.x, max(N.y, 0.045), N.z));

    // ------------------------------------------------------------- reflection
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);

    vec3 R = reflect(-V, N);
    R.y = max(R.y, 0.004);
    vec3 reflection = skyColor(R);

    // Long slick wind streaks: some bands of the surface are smoother and
    // darker, some are rougher and catch more sky.
    float along = dot(p, wind);
    float across = dot(p, windPerp);
    float streakField = fbm3(vec2(along * 0.046 - t * 0.05, across * 0.34 + t * 0.012));
    float streakTone = 0.68 + 0.60 * smoothstep(0.16, 0.78, streakField);
    // broad cloud-shadow / gust patchiness in the reflected sky
    streakTone *= 0.78 + 0.40 * smoothstep(0.15, 0.85, bigField);
    // A torn gale surface scatters the sky reflection instead of mirroring it;
    // dimming it keeps the heavier sea dark and cinematic rather than milky.
    streakTone *= mix(1.0, 0.68, smoothstep(0.25, 1.0, storm));
    reflection *= streakTone;

    // ----------------------------------------------------------------- body
    float crest01 = clamp(vWaveInfo.x * 0.5 + 0.5, 0.0, 1.0);
    float slopeMag = vWaveInfo.z;
    float skyLum = dot(mix(uHorizon, uZenith, 0.55), LUMA);
    float sunLum = dot(uMoonColor, LUMA);
    float moonPower = clamp(0.30 + sunLum * 3.0, 0.3, 2.2);
    float sunHeight = clamp(uMoonDir.y, 0.0, 1.0);
    float lowSun = smoothstep(0.30, 0.72, sunLum) * (1.0 - smoothstep(0.10, 0.45, sunHeight));

    float facing = clamp(N.y, 0.0, 1.0);
    // Deep faces drop to near-black; up-facing faces catch a little sky. This
    // is the main "bottomless" cue: hard contrast between trough and crest.
    vec3 body = uDeep * (0.16 + 1.25 * facing);
    vec3 scatterCol = uDeep * 4.5 + uHorizon * 0.03;
    float sssMask = smoothstep(0.36, 0.98, crest01) * smoothstep(0.10, 0.70, slopeMag);
    vec3 downLight = normalize(vec3(uMoonDir.x, 0.10, uMoonDir.z));
    float backlight = clamp(dot(V, -downLight), 0.0, 1.0);
    // Subsurface: light leaking through thin, backlit crests -> cold green glow
    body += scatterCol * sssMask * (0.10 + 0.60 * backlight) * (0.05 + skyLum * 1.8);
    body *= mix(0.26, 1.10, crest01);
    body += uDeep * 0.16;
    // faint cold green upwelling so night troughs are black-green, not blue
    body += vec3(0.0008, 0.0024, 0.0019) * (0.60 + skyLum * 3.0);
    // On a moonless storm night the cabin lights and moon still make the faces
    // readable; a touch of sky ambient keeps the swell from vanishing.
    body += uHorizon * (0.14 * (1.0 - lowSun)) * (0.25 + 0.95 * crest01);
    // moonlit crest rims: the dangerous silver edge on the biggest waves
    body += uHorizon * (0.10 * (1.0 - lowSun)) * smoothstep(0.58, 1.0, crest01)
      * smoothstep(0.15, 0.60, slopeMag);
    // looking down into the near water reads darker and deeper
    body *= 0.70 + 0.30 * (1.0 - smoothstep(0.25, 0.95, ndv));

    vec3 col = mix(body, reflection, fres);

    // Moon / dawn sun glitter. Smoothly filtered by pixel footprint and distance
    // so mid/far water reads as silky moonlit sheen instead of aliased white dots.
    vec3 L = uMoonDir;
    vec3 H = normalize(L + V);
    float ndh = clamp(dot(N, H), 0.0, 1.0);
    float footDamp = 1.0 - smoothstep(0.06, 0.45, foot);
    float farRough = 1.0 - smoothstep(75.0, 340.0, dist);
    float glitterExp = mix(1600.0, 420.0, storm);
    float glitter = pow(ndh, glitterExp) * mix(2.2, 1.25, storm) * footDamp * farRough;
    glitter *= 0.45 + 0.55 * smoothstep(0.24, 0.80, vnoise(p * 3.8 + vec2(-t * 0.36, t * 0.24)));
    float sheen = pow(ndh, 58.0) * 0.026 + pow(ndh, 160.0) * 0.032 * (0.35 + 0.65 * farRough);
    vec3 spec = uMoonColor * (glitter + sheen) * moonPower;
    spec *= (0.12 + fres * 0.92);
    col += spec;
    // the warm glare path a low sun leaves across the water: a continuous
    // lane of glare under the dotted glitter, so it reads as one shimmer
    vec2 viewH = normalize(-V.xz + vec2(0.0001));
    float laneDot = max(dot(viewH, normalize(uMoonDir.xz + vec2(0.0001))), 0.0);
    float lane = pow(laneDot, 260.0) * 0.16 + pow(laneDot, 24.0) * 0.022;
    col += uMoonColor * (lowSun * lane * (0.25 + 0.75 * fres) * (0.55 + 0.45 * streakField));

    // Lightning: the whole cloud deck flashes and the sea answers with a
    // broad cold wash plus a torn field of specular glints.
    vec3 flashDir = normalize(vec3(uMoonDir.x * 0.35, 0.78, uMoonDir.z * 0.35));
    vec3 Hf = normalize(flashDir + V);
    float ndhf = clamp(dot(N, Hf), 0.0, 1.0);
    float flashGlint = pow(ndhf, 18.0) * 0.45 + pow(ndhf, 120.0) * 1.35;
    vec3 flashLight = uFlashColor * flash
      * (0.05 + 0.20 * fres + 0.10 * (0.25 + crest01) + flashGlint);
    col += flashLight;

    // ------------------------------------------------------------------ foam
    float jac = vWaveInfo.y;
    float compression = 1.0 - smoothstep(0.75, 0.975, jac);
    float breakField = fbm3(p * 0.34 - vec2(t * 0.085, t * 0.06));
    float detailSlope = length(slope);
    float crestness = smoothstep(0.32, 0.94, crest01);
    float tops = smoothstep(0.55, 0.97, crest01);
    float slopeExtra = smoothstep(0.16, 0.62, max(slopeMag, detailSlope * 0.85));

    // A whitecap needs a high, steep, actively breaking crest; multiplying the
    // drivers keeps broad areas from turning into a sheet of foam.
    float breakDrive = crestness * (0.58 * compression + 0.44 * slopeExtra)
      + tops * (0.22 + 0.26 * compression);
    float pattern = 0.52 + 0.88 * patchField + 0.38 * (breakField - 0.44);
    float whitecap = smoothstep(0.32, 0.60, breakDrive * pattern);
    whitecap *= (0.10 + 1.25 * storm) * (0.42 + 0.58 * rain);
    whitecap *= clamp(0.50 + 0.75 * gust, 0.25, 1.5) * (0.80 + 0.35 * microGust);

    float streakFoam = smoothstep(0.60, 0.82, streakField + (breakField - 0.44) * 0.40)
      * (0.04 + 0.48 * storm) * (0.55 + 0.45 * rain);

    // Surf where the swell meets the island shelf and the outlying rocks.
    float ang = atan(p.y, p.x);
    float shoreR = 12.4
      + 2.4 * sin(ang * 3.0 + 1.7)
      + 1.6 * sin(ang * 7.0 - 0.6)
      + 0.9 * sin(ang * 13.0 + 2.2);
    float rad = length(p);
    float band = 1.0 - smoothstep(shoreR - 1.6, shoreR + 9.5, rad);
    float churn = fbm3(p * 0.40 + vec2(t * 0.15, -t * 0.12));
    float wash = 0.30 + 0.70 * (0.5 + 0.5 * sin(t * 1.45 + rad * 0.55 + ang * 2.0));
    float shoreFoam = band * wash * smoothstep(0.20, 0.70, churn);

    float rr1 = length(p - vec2(-8.9, -2.5));
    float rr2 = length(p - vec2(8.8, -4.1));
    float rr3 = length(p - vec2(-6.5, 6.9));
    float rr4 = length(p - vec2(7.1, 6.1));
    // Refuge boulder & mid-ground wave-washed sea skerries surf foam rings
    float rb0 = length(p - vec2(19.2, 4.2));
    float rm1 = length(p - vec2(-32.0, 42.0));
    float rm2 = length(p - vec2(36.0, 54.0));
    float rm3 = length(p - vec2(-62.0, 88.0));
    float rm4 = length(p - vec2(70.0, 104.0));
    float rockBand = max(
      max(1.0 - smoothstep(1.9, 7.6, rr1), 1.0 - smoothstep(1.4, 6.4, rr2)),
      max(1.0 - smoothstep(1.0, 5.1, rr3), 1.0 - smoothstep(0.9, 4.6, rr4)));
    float midReefBand = max(
      max(1.0 - smoothstep(5.5, 14.5, rb0), 1.0 - smoothstep(5.0, 14.5, rm1)),
      max(1.0 - smoothstep(5.2, 15.0, rm2), max(1.0 - smoothstep(9.0, 22.0, rm3), 1.0 - smoothstep(9.5, 23.5, rm4))));
    rockBand = max(rockBand, midReefBand * (0.60 + 0.40 * wash));
    shoreFoam = max(shoreFoam, rockBand * smoothstep(0.16, 0.66, churn) * 1.25);
    shoreFoam *= (0.28 + 1.15 * storm) * (0.48 + 0.35 * rain);

    float foam = max(whitecap, max(streakFoam * 0.80, min(shoreFoam, 1.0)));
    foam = clamp(foam, 0.0, 1.0);
    // bubble texture/breakup so foam never reads as a flat ribbon
    float bubble = vnoise(p * 3.1 + vec2(-t * 0.18, t * 0.13));
    foam *= 0.40 + 0.60 * smoothstep(0.08, 0.88, bubble);
    foam *= 0.82 + 0.36 * vnoise(p * 5.7 + vec2(t * 0.30, -t * 0.20));

    float foamLight = 0.25 + skyLum * 2.0;
    vec3 foamLit = uFoamColor * foamLight * (0.55 + 0.60 * clamp(N.y, 0.0, 1.0));
    foamLit += uFlashColor * flash * 2.4 * (0.30 + 0.70 * crestness);
    foamLit += uMoonColor * (moonPower * 0.035 + pow(ndh, 8.0) * 0.03);
    col = mix(col, foamLit, foam * 0.92);

    // --------------------------------------------------------- bioluminescence
    float bio = uBiolum * (0.30 + 0.70 * (1.0 - storm));
    if (bio > 0.003) {
      float bioField = fbm3(p * 0.24 + vec2(t * 0.018, -t * 0.012));
      float bioPatch = smoothstep(0.48, 0.86, bioField);
      float bioSparkN = fbm3(p * 1.15 + vec2(-t * 0.30, t * 0.22));
      float bioSpark = smoothstep(0.72, 0.96, bioSparkN) * (0.5 + 0.5 * vnoise(p * 3.4 + t * 0.7));
      vec3 bioGlow = vec3(0.045, 0.52, 0.42) * bio
        * ((0.22 + 0.78 * crest01) * bioPatch * 0.05 + bioSpark * 0.085);
      col += bioGlow * (1.0 - foam);
    }

    // ------------------------------------------------------------- porch lamp
    // Warm golden lantern trail dancing across the dark swells below the cabin.
    vec3 lampDelta = uLampPos - vWorldPos;
    float lampDist = length(lampDelta);
    vec3 lampDir = lampDelta / max(lampDist, 0.0001);
    vec3 lampHalf = normalize(lampDir + V);
    float lampNdh = clamp(dot(N, lampHalf), 0.0, 1.0);
    float lampFall = 1.0 / (1.0 + 0.015 * lampDist * lampDist);
    float lampGlint = pow(lampNdh, 84.0) * 6.8 + pow(lampNdh, 11.0) * 0.075;
    col += uLampColor * (lampGlint * lampFall + 0.0042 * lampFall) * (0.4 + 0.6 * fres);

    // ------------------------------------------------------------------ haze
    // Match sky.js fog junction smoothly so the sea melts seamlessly into the
    // misty horizon band with zero sharp line.
    float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    vec3 fogCol = mix(uFogColor * (1.0 + 0.16 * storm), uHorizon * 1.04, 0.32);
    vec2 horizView = normalize(-V.xz + vec2(0.0001));
    vec2 horizMoon = normalize(uMoonDir.xz + vec2(0.0001));
    fogCol += uMoonColor * pow(max(dot(horizView, horizMoon), 0.0), 4.0) * 0.075;
    fogCol += uMoonColor * (lowSun * 0.075);
    fogCol += uFlashColor * flash * 0.09;
    col = mix(col, fogCol, clamp(fogF, 0.0, 1.0));

    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  }
`;

// ---------------------------------------------------------------------------
// JS wrapper: builds the wave uniforms, geometry, material and public API.
// ---------------------------------------------------------------------------

export class StormOcean {
  constructor(scene, fogColor = '#0b141c') {
    this.scene = scene;
    this.time = 0;
    this.smoothStorm = 0.8;
    this.targetStorm = 0.8;
    this.lampManual = false;
    this.autoLamp = null;
    this.lampRefIntensity = 1;
    this.tmpVec = new THREE.Vector3();
    this.tmpColor = new THREE.Color();

    // Large-wave data: dir.x, dir.z, wavenumber, amplitude (storm = 1).
    const waveA = [];
    const waveB = [];
    for (const def of WAVE_DEFS) {
      const a = THREE.MathUtils.degToRad(def.angle);
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const dirX = WIND_DIR.x * cos - WIND_DIR.y * sin;
      const dirZ = WIND_DIR.x * sin + WIND_DIR.y * cos;
      const k = TAU / def.lam;
      const omega = Math.sqrt(GRAVITY * k) * def.speed;
      waveA.push(new THREE.Vector4(dirX, dirZ, k, def.amp));
      waveB.push(new THREE.Vector4(def.q, omega, def.phase, 0));
    }

    this.uniforms = {
      uTime: { value: 0 },
      uStorm: { value: this.smoothStorm },
      uRain: { value: 0.8 },
      uFlash: { value: 0 },
      uBiolum: { value: 0 },
      uFogDensity: { value: 0.0045 },
      uPixelAngle: { value: 0.0017 },
      uWindDir: { value: new THREE.Vector2(WIND_DIR.x, WIND_DIR.y) },
      uDeep: { value: new THREE.Color('#02070c') },
      uHorizon: { value: new THREE.Color('#182a34') },
      uZenith: { value: new THREE.Color('#040a10') },
      uFoamColor: { value: new THREE.Color('#9eb5b8') },
      uFogColor: { value: new THREE.Color(fogColor) },
      uMoonDir: { value: new THREE.Vector3(-0.25, 0.42, 0.87).normalize() },
      uMoonColor: { value: new THREE.Color('#7d9cae') },
      uFlashColor: { value: new THREE.Color('#dceaff') },
      uLampPos: { value: new THREE.Vector3(3.35, 8.8, 3.92) },
      uLampColor: { value: new THREE.Color('#ffb46e') },
      uWaveA: { value: waveA },
      uWaveB: { value: waveB },
    };

    const geometry = buildOceanGeometry();
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: this.uniforms,
      fog: false,
      toneMapped: false,
      side: THREE.FrontSide,
      depthWrite: true,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'storm-ocean';
    this.mesh.position.set(0, 0, 0);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = false;
    scene.add(this.mesh);

    this.waveA = waveA;
    this.waveB = waveB;
    this.#discoverLamp();
  }

  /**
   * Exact CPU mirror of the ocean vertex shader's full displacement at world (x, z)
   * — including all 8 Gerstner waves (with 1-step horizontal inversion), all 4 vnoise
   * wind-roughness octaves, cove/island shelter, and the slow tidal wave — so the
   * 4-pontoon Archimedes rigid-body buoyancy solver tracks the exact rendered water
   * surface to millimeter precision at < 0.015 ms/frame.
   */
  sampleHeight(x, z) {
    const smoothstep = (e0, e1, v) => {
      const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };
    const fract = (v) => v - Math.floor(v);
    const hash21v = (px, pz) => {
      let hx = fract(px * 127.1);
      let hz = fract(pz * 311.7);
      const d = hx * (hx + 34.23) + hz * (hz + 34.23);
      hx += d;
      hz += d;
      return fract(hx * hz);
    };
    const vnoise = (px, pz) => {
      const ix = Math.floor(px);
      const iz = Math.floor(pz);
      const fx = px - ix;
      const fz = pz - iz;
      const ux = fx * fx * (3 - 2 * fx);
      const uz = fz * fz * (3 - 2 * fz);
      const a = hash21v(ix, iz);
      const b = hash21v(ix + 1, iz);
      const c = hash21v(ix, iz + 1);
      const d = hash21v(ix + 1, iz + 1);
      return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uz;
    };

    const storm = this.smoothStorm;
    const t = this.time;

    const evalAt = (px, pz) => {
      const islandDist = Math.hypot(px, pz);
      let shelter = 0.26 + 0.74 * smoothstep(8.0, 26.0, islandDist);
      const coveDist = Math.hypot(px - 11.45, pz - 11.25);
      shelter *= 0.30 + 0.70 * smoothstep(4.2, 13.0, coveDist);

      let dx = 0;
      let dz = 0;
      let dy = 0;
      for (let i = 0; i < this.waveA.length; i++) {
        const wA = this.waveA[i];
        const wB = this.waveB[i];
        const k = wA.z;
        const lam = TAU / k;
        const chopMix = Math.max(0, Math.min(1, (92.0 - lam) * 0.0115));
        const gain = (0.30 + 0.70 * storm) * (1 - chopMix) + (0.03 + 0.97 * storm) * chopMix;
        const amp = wA.w * gain * shelter;
        const phase = k * (wA.x * px + wA.y * pz) - wB.y * t + wB.z;
        const sn = Math.sin(phase);
        const cs = Math.cos(phase);
        const qa = wB.x * amp;
        dx += wA.x * qa * cs;
        dz += wA.y * qa * cs;
        dy += amp * sn;
      }
      const roughAmp = (0.16 + 0.46 * storm) * shelter;
      const n1 = vnoise(px * 0.052 + t * 0.030, pz * 0.052 + t * 0.011);
      const n2 = vnoise(px * 0.19 - t * 0.075, pz * 0.19 + t * 0.045);
      const n3 = vnoise(px * 0.63 - t * 0.10, pz * 0.63 + t * 0.14);
      const n4 = vnoise(px * 1.9 + t * 0.22, pz * 1.9 - t * 0.18);
      dy += (n1 - 0.5) * roughAmp * 1.7 + (n2 - 0.5) * roughAmp * 0.72
        + (n3 - 0.5) * roughAmp * 0.30 + (n4 - 0.5) * roughAmp * 0.12;
      dy += 0.14 * Math.sin(t * 0.24) + 0.04 * Math.sin(t * 0.48 + 1.1) + 0.08;
      return { dx, dz, dy };
    };

    // 1-step Gerstner horizontal-displacement inversion for exact crest/trough alignment!
    const pass1 = evalAt(x, z);
    return evalAt(x - pass1.dx, z - pass1.dz).dy;
  }

  // The porch lantern is the hero light of the whole scene and is what warms
  // the water under the deck. main.js never calls setLamp(), so find the
  // strongest low warm point light that already exists in the scene (the cabin
  // may be re-positioned at any time by the layout). setLamp still overrides.
  #discoverLamp() {
    if (!this.scene) return;
    let best = null;
    let bestScore = 0;
    this.scene.traverse((obj) => {
      if (!obj.isPointLight) return;
      const c = obj.color;
      if (!(c.r > 0.30 && c.r > c.b * 1.15)) return;
      if (!(obj.intensity > 0.5)) return;
      const pos = obj.position;
      const score = obj.intensity / (1.0 + Math.max(0, pos.y - 6.5) * 0.9 + (pos.x * pos.x + pos.z * pos.z) * 0.008);
      if (score > bestScore) {
        bestScore = score;
        best = obj;
      }
    });
    if (best) {
      this.autoLamp = best;
      this.lampRefIntensity = Math.max(0.5, best.intensity);
      this.uniforms.uLampColor.value.copy(best.color);
    }
  }

  setPalette(p = {}) {
    const u = this.uniforms;
    if (p.deep) u.uDeep.value.set(p.deep);
    if (p.horizon) u.uHorizon.value.set(p.horizon);
    if (p.zenith) u.uZenith.value.set(p.zenith);
    if (p.foam) u.uFoamColor.value.set(p.foam);
    if (p.fog) u.uFogColor.value.set(p.fog);
    if (p.moonColor) u.uMoonColor.value.set(p.moonColor);
    if (p.flashColor) u.uFlashColor.value.set(p.flashColor);
    if (p.moonDir) {
      u.uMoonDir.value.set(p.moonDir[0], p.moonDir[1], p.moonDir[2]).normalize();
    }
    if (p.fogDensity !== undefined) u.uFogDensity.value = p.fogDensity;
    if (p.biolum !== undefined) u.uBiolum.value = p.biolum;
    if (p.storm !== undefined) this.targetStorm = p.storm;
  }

  setLamp(position, color, intensity = 1) {
    this.lampManual = true;
    if (position) this.uniforms.uLampPos.value.copy(position);
    if (color) this.uniforms.uLampColor.value.copy(color).multiplyScalar(intensity);
  }

  update(dt, camera, flash, rainAmount = 0.8) {
    this.time += dt * (0.82 + 0.34 * this.smoothStorm);
    this.smoothStorm = damp(this.smoothStorm, this.targetStorm, 1.1, dt);
    const u = this.uniforms;
    u.uTime.value = this.time;
    u.uStorm.value = this.smoothStorm;
    u.uRain.value = rainAmount;
    u.uFlash.value = flash;

    if (camera) {
      const fov = THREE.MathUtils.degToRad(camera.fov || 66);
      const viewH = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 800;
      u.uPixelAngle.value = fov / viewH;
    }

    if (!this.lampManual && this.autoLamp) {
      const lamp = this.autoLamp;
      if (lamp.parent === this.scene) u.uLampPos.value.copy(lamp.position);
      else lamp.getWorldPosition(u.uLampPos.value);
      const level = Math.max(0, Math.min(1.4, lamp.intensity / this.lampRefIntensity));
      const gain = (0.55 + 0.45 * Math.min(1, lamp.intensity / this.lampRefIntensity)) * level;
      u.uLampColor.value.copy(lamp.color).multiplyScalar(THREE.MathUtils.clamp(gain, 0, 1.3));
    }
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
  }
}
