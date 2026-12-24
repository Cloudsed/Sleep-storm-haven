// Storm sky: a layered, procedural storm ceiling rendered on a camera-following
// inside-out dome.
//
// Everything is direction-based, so there are no UV seams or polar pinch points:
//   * a *warped* gnomonic deck projection (dir.xz / (dir.y + k)) for the low and
//     mid cloud decks. The cloud base is not a flat plane: it swells, tilts and
//     leans downwind, which breaks the concentric "onion ring" banding of a plain
//     projection and makes the forms feel like weather instead of stripes.
//   * a circle-traced 2D noise for the high cirrus and the rain veils. Sampling
//     on the azimuth circle keeps the pattern continuous all the way around,
//     with no atan seam, and gives the high layer a completely different visual
//     language from the perspective-compressed decks below it.
//
// Layers, back to front:
//   1. storm gradient + hidden moon/sun + fading stars
//   2. high cirrus / anvil streaks (circle domain, wind-sheared)
//   3. soft storm ceiling: broad, low-contrast dark masses that give the deck
//      depth behind the billows (the "sky behind the sky")
//   4. main billow deck: domain-warped fbm with billows, torn edges, dark
//      bellies, subtle silver rims and internal self-shadowing
//   5. fast torn low scud, leaning into the wind
//   6. rain veils
//   7. the break: a luminous, undulating band of wet air between the cloud base
//      and the water that keeps silhouettes (islands, the leviathan) legible
//   8. fog junction, so the sky melts into the sea mist with no hard line
//
// Lightning is fed into the cloud *bodies*: interiors light up with depth, torn
// rims flare, thin electric veins appear for a couple of frames and the mist
// under the squall glows, instead of a flat additive flash.
//
// Movement is wind driven: a slow gust envelope modulates the drift of every
// layer, the decks lean along uWindDir, and the upper layers shear faster than
// the shelf. Optional palette keys `wind` (0..1) and `windDir` ([x,z]) are
// accepted if a scene wants to define them.

import * as THREE from 'three';
import { clamp, damp, smoothstep } from '../util/math.js';

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  varying vec3 vDir;

  uniform float uTime;
  uniform float uStorm;
  uniform float uFlash;
  uniform float uCoverage;
  uniform float uStars;
  uniform float uGlowPower;
  uniform float uMoonPower;
  uniform float uDay;
  uniform float uDusk;
  uniform float uWind;
  // Strictly monotone CPU-integrated cloud advection offsets (never multiply
  // uTime by a varying gust/storm — that caused clouds to race, pause, and
  // move backwards over time).
  uniform vec2 uDriftHigh;
  uniform vec2 uDriftMid;
  uniform vec2 uDriftLow;
  uniform float uVeilPhase;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uCloudDark;
  uniform vec3 uCloudLight;
  uniform vec3 uGlowColor;
  uniform vec3 uMoonGlowColor;
  uniform vec3 uDuskWarm;
  uniform vec3 uFlashColor;
  uniform vec3 uGlowDir;
  uniform vec3 uMoonDir;
  uniform vec3 uFlashDir;
  uniform vec3 uFlashDir2;
  uniform vec3 uFogColor;
  uniform vec2 uWindDir;

  const mat2 ROT = mat2(0.80, 0.60, -0.60, 0.80);

  float hash12(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  // Cheap fbm. "lod" fades the upper octaves near the horizon where the dome
  // compression would push them under a pixel (kills shimmer / fireflies).
  float fbm3(vec2 p, float lod) {
    float v = 0.5 * vnoise(p);
    p = ROT * p * 2.03 + 17.3;
    v += 0.25 * vnoise(p);
    p = ROT * p * 2.03 + 17.3;
    v += 0.125 * lod * vnoise(p);
    return v / 0.875;
  }

  float fbm5(vec2 p, float lod) {
    float v = 0.5 * vnoise(p);
    p = ROT * p * 2.02 + 11.7;
    v += 0.25 * vnoise(p);
    p = ROT * p * 2.02 + 11.7;
    v += 0.125 * lod * vnoise(p);
    p = ROT * p * 2.02 + 11.7;
    v += 0.0625 * lod * vnoise(p);
    p = ROT * p * 2.02 + 11.7;
    v += 0.03125 * lod * vnoise(p);
    return v / 0.96875;
  }

  mat2 rot2(float a) {
    float c = cos(a);
    float s = sin(a);
    return mat2(c, s, -s, c);
  }

  // Continuous azimuth parameterisation: a unit circle in 2D. Any function of
  // this vector is seamless around the whole horizon and free of pole artefacts.
  vec2 azCircle(vec3 dir) {
    vec2 hd = dir.xz / max(length(dir.xz), 0.0001);
    return vec2(hd.x * 0.90 - hd.y * 0.44, hd.x * 0.44 + hd.y * 0.90);
  }

  // Gentle gnomonic deck projection onto a curved sky dome (static curvature
  // without time-varying divisor oscillation, so clouds drift solidly along
  // the wind without rubbery stretching or pulsing).
  vec2 deckUV(vec3 dir, float k, float scale, float seed, vec2 wind) {
    vec2 h = dir.xz;
    float y = max(dir.y, 0.0);
    // Subtle static cloud-base elevation variation breaks flat concentric rings
    // without distorting moving clouds.
    float swell = vnoise(h * 1.35 + seed) - 0.5;
    float den = y + k * (1.0 + swell * 0.24) + dot(h, vec2(0.032, 0.018));
    vec2 p = h / max(den, 0.035) * scale;
    // Slight natural stretch perpendicular/along wind.
    vec2 perp = vec2(-wind.y, wind.x);
    p = wind * dot(p, wind) + perp * dot(p, perp) * 1.12;
    return p;
  }

  void main() {
    vec3 dir = normalize(vDir);
    float up = clamp(dir.y, -0.45, 1.0);
    float upPos = max(up, 0.0);

    float storm = clamp(uStorm, 0.0, 1.0);
    float cov = clamp(uCoverage, 0.0, 1.0);
    float day = clamp(uDay, 0.0, 1.0);
    float dusk = clamp(uDusk, 0.0, 1.0);
    float flash = clamp(uFlash, 0.0, 1.5);
    float glowPower = clamp(uGlowPower, 0.0, 2.0);
    float moonPower = clamp(uMoonPower, 0.0, 2.0);
    float windAmt = clamp(uWind, 0.0, 1.0);

    vec2 wind = uWindDir / max(length(uWindDir), 0.0001);

    float lod = mix(0.12, 1.0, smoothstep(0.0, 0.34, upPos));
    float lowBand = exp(-upPos * 5.8);

    // Sun & Moon occupy independent 24-hour celestial positions!
    vec3 glowDir = normalize(uGlowDir);
    vec3 moonDir = normalize(uMoonDir);
    float sunVis = smoothstep(-0.04, 0.05, glowDir.y);
    float moonVis = smoothstep(-0.04, 0.05, moonDir.y);
    float sunAlign = max(dot(dir, glowDir), 0.0);
    float moonAlign = max(dot(dir, moonDir), 0.0);
    // Primary directional scattering alignment tracks whichever celestial body is above the horizon
    float align = max(sunAlign * sunVis, moonAlign * moonVis * (1.0 - 0.65 * day));
    float glowWide = pow(sunAlign, 8.0) * sunVis;
    float glowTight = pow(sunAlign, 30.0) * sunVis;
    float moonWide = pow(moonAlign, 8.0) * moonVis;
    float moonTight = pow(moonAlign, 32.0) * moonVis;
    float flashSpotA = pow(max(dot(dir, normalize(uFlashDir)), 0.0), 2.5);
    float flashSpotB = pow(max(dot(dir, normalize(uFlashDir2)), 0.0), 3.0);
    float flashSpot = flashSpotA + 0.55 * flashSpotB;

    vec2 cir = azCircle(dir);

    // The cloud base undulates, so the break under it breathes instead of
    // reading as a ruler-straight band.
    float breakN = vnoise(cir * 3.4 + vec2(6.1, 2.7) + wind * 1.7);
    float breakY = mix(0.020, 0.085, breakN) * (0.55 + 0.45 * storm);
    float horizonSeam = smoothstep(-0.012, 0.03, upPos);
    float cloudBase = smoothstep(breakY, breakY + 0.05, upPos);
    float clearBand = (1.0 - smoothstep(breakY, breakY + 0.075, upPos)) * horizonSeam;

    // Large scale directional bias: which part of the sky is banked up and which
    // part is torn open. Keeps the same noise field from repeating evenly around
    // the whole dome.
    float azimuthVar = vnoise(cir * 2.1 + vec2(3.2, 8.4));

    // ------------------------------------------------------------------ base
    // Storm gradient: black overhead, a thin airglow band on the horizon.
    // Solitary dusk paints a low molten-copper / burnt-rose twilight band beneath
    // a deep bruised indigo storm vault so solitude & scale feel truly cinematic.
    float gradT = smoothstep(-0.03, 0.40, up);
    vec3 sky = mix(uHorizon, uZenith, pow(gradT, mix(0.92, 0.72, dusk)));
    sky += uHorizon * (0.26 + 0.12 * storm) * exp(-upPos * (8.0 + 5.0 * day));
    if (dusk > 0.005) {
      float duskHorizonBand = exp(-upPos * 14.5) * smoothstep(-0.02, 0.025, up);
      float duskMidBand = exp(-pow((upPos - 0.062) * 11.5, 2.0));
      float sunAz = pow(max(dot(normalize(vec2(dir.x, dir.z) + vec2(0.0001)), normalize(vec2(glowDir.x, glowDir.z) + vec2(0.0001))), 0.0), 2.8);
      sky += uDuskWarm * duskHorizonBand * (0.28 + 0.82 * sunAz) * dusk;
      sky += mix(uHorizon, uDuskWarm, 0.48) * duskMidBand * (0.08 + 0.36 * pow(align, 2.2)) * dusk;
      // Deep bruised indigo contrast high overhead for solitary twilight drama
      sky = mix(sky, uZenith * vec3(0.76, 0.88, 1.32), smoothstep(0.11, 0.52, upPos) * dusk * 0.66);
    }
    sky *= mix(1.0, 0.55, smoothstep(0.08, 0.85, upPos) * storm);
    sky += uGlowColor * (day * 0.12 + dusk * 0.24) * pow(align, 5.5);

    // Separate physical Sun & Moon discs + atmospheric halos (each clipped cleanly at the horizon!)
    float sunHalo = glowWide * 0.16 + glowTight * 0.52;
    sky += uGlowColor * sunHalo * (0.14 + 0.36 * glowPower) * (0.55 + 0.45 * max(day, dusk * 1.15)) * sunVis;
    float sunDisc = smoothstep(0.99955, 0.99992, sunAlign) * sunVis * smoothstep(0.0, 0.025, up);
    sky += uGlowColor * sunDisc * (0.40 + 0.72 * glowPower);

    float moonHalo = moonWide * 0.18 + moonTight * 0.46;
    sky += uMoonGlowColor * moonHalo * (0.20 + 0.42 * moonPower) * moonVis;
    float moonDisc = smoothstep(0.99968, 0.99994, moonAlign) * moonVis * smoothstep(0.0, 0.025, up);
    sky += uMoonGlowColor * moonDisc * (0.35 + 0.65 * moonPower);

    // ----------------------------------------------------------------- stars
    // Fading stars, cell-traced straight on the direction vector: no seam.
    if (uStars > 0.004) {
      vec3 sp = dir * 96.0;
      vec3 cell = floor(sp);
      vec3 fr = fract(sp) - 0.5;
      float sh = hash13(cell + 0.7);
      vec3 off = vec3(hash13(cell + 11.3), hash13(cell + 23.1), hash13(cell + 37.7)) - 0.5;
      float d = length(fr - off * 0.72);
      float star = smoothstep(0.15, 0.0, d) * step(0.9835, sh);
      float twinkle = 0.55 + 0.45 * sin(uTime * 2.1 + sh * 61.0);
      star *= twinkle * uStars * smoothstep(0.06, 0.45, upPos);
      star *= 1.0 - 0.85 * pow(align, 3.0) * day;
      vec3 starCol = mix(vec3(0.52, 0.68, 1.0), vec3(1.0, 0.84, 0.66), hash13(cell + 5.1));
      sky += starCol * star * 1.45;
    }

    vec3 col = sky;

    // ----------------------------------------------------------- high cirrus
    // Smooth, majestic upper-level wisps advected by monotone uDriftHigh.
    {
      vec2 pH = deckUV(dir, 0.34, 0.72, 2.1, wind) - uDriftHigh;
      float wispA = fbm3(pH * vec2(1.15, 2.45) + vec2(3.4, 8.1), lod);
      float wispB = fbm3(pH * vec2(2.35, 4.10) + wispA * 0.85 + vec2(9.2, 1.3), lod);
      float hmix = wispA * 0.62 + wispB * 0.38;
      float hcov = smoothstep(0.44, 0.68, hmix) * smoothstep(0.03, 0.14, upPos);
      hcov *= mix(0.55, 0.92, day);

      vec3 hcol = mix(uCloudDark * 1.35, uCloudLight * 0.62, smoothstep(0.28, 0.82, hmix));
      hcol *= mix(0.40, 0.95, smoothstep(0.75, 0.12, upPos));
      hcol += uGlowColor * pow(align, 2.5) * (0.05 + 0.28 * day);
      vec3 hDay = uCloudLight * (0.44 + 0.30 * hmix) + uZenith * 0.48;
      hDay += uGlowColor * (0.10 + 0.38 * pow(align, 2.0));
      hcol = mix(hcol, hDay, day * 0.85);
      hcol += uFlashColor * flash * (0.05 + 0.26 * hmix) * (0.60 + 0.40 * flashSpotA) * 0.45;
      col = mix(col, hcol, clamp(hcov, 0.0, 1.0) * 0.34);
    }

    // -------------------------------------------------------- storm ceiling
    // Broad, softly layered dark stratus deck moving steadily behind the main
    // cloud billows, giving true multi-altitude atmospheric depth.
    {
      vec2 pS = deckUV(dir, 0.25, 0.92, 5.2, wind) - uDriftHigh * 1.45;
      float sWarp = fbm3(pS * 0.34 + vec2(1.7, 6.3), lod);
      vec2 sp = pS + (sWarp - 0.5) * 0.55;
      float sBody = fbm3(sp * 0.78 + vec2(4.2, 1.9), lod);

      float thrS = 0.52 - cov * 0.24 + (azimuthVar - 0.5) * 0.05;
      float coverS = smoothstep(thrS - 0.12, thrS + 0.20, sBody);
      coverS *= 0.52 + 0.48 * smoothstep(0.02, 0.16, upPos);
      coverS *= mix(0.58, 1.0, day);

      vec3 shelfCol = mix(uCloudDark * 0.82, uCloudLight * 0.52, smoothstep(0.15, 0.85, sBody));
      shelfCol *= 0.62 + 0.36 * sWarp;
      shelfCol *= mix(0.58, 1.02, smoothstep(0.75, 0.10, upPos));
      shelfCol += uHorizon * (0.12 + 0.06 * lowBand);
      shelfCol += uGlowColor * pow(align, 1.8) * (0.04 + 0.08 * day) * (0.4 + 0.6 * lowBand);
      shelfCol += uFlashColor * flash * (0.05 + 0.25 * sBody) * (0.55 + 0.45 * flashSpotA) * 0.55;
      col = mix(col, shelfCol, clamp(coverS, 0.0, 1.0) * 0.68);
    }

    // -------------------------------------------------------- main billow deck
    // Natural, calm volumetric storm clouds driven purely by monotone uDriftMid
    // (advecting steadily downwind with ultra-subtle internal evolution).
    float mainCover = 0.0;
    {
      vec2 pM = deckUV(dir, 0.19, 1.55, 1.7, wind) - uDriftMid;

      // Very gentle internal shape evolution (slow, non-oscillating) so clouds
      // organically billow as they drift without morphing erratically.
      vec2 evolve = uDriftMid * 0.12;
      float w1 = fbm3(pM * 0.52 + vec2(2.7, 5.1) + evolve, lod);
      float w2 = fbm3(pM * 0.52 + vec2(-3.9, 1.3) - evolve * 0.65, lod);
      vec2 pw = pM + (vec2(w1, w2) - 0.5) * (0.48 + 0.24 * storm);

      float body = fbm5(pw, lod);
      float det = fbm3(pw * 2.25 + vec2(8.3, 3.1) + w1 * 1.25, lod);
      float bank = fbm3(pM * 0.18 + vec2(7.7, 2.4), 0.85);

      float billow = 1.0 - abs(2.0 * body - 1.0);
      float softBody = smoothstep(0.32, 0.64, body);
      float dens = mix(body, billow, 0.26) + (bank - 0.5) * 0.24 - det * 0.12;
      dens -= (1.0 - softBody) * smoothstep(0.42, 0.74, det) * 0.20;
      dens -= smoothstep(0.58, 0.74, bank) * 0.14;
      dens -= day * pow(align, 5.0) * 0.10;
      dens += (azimuthVar - 0.5) * 0.04;

      float thr = 0.57 - cov * 0.29;
      float cover = smoothstep(thr - 0.08, thr + 0.18, dens);
      float thick = smoothstep(thr + 0.02, thr + 0.34, dens);
      float softEdge = cover * (1.0 - smoothstep(thr + 0.02, thr + 0.26, dens));

      float lightFace = pow(align, 1.55);
      float underlit = smoothstep(0.46, 0.02, upPos);
      vec2 lightDir2 = normalize(uGlowDir.xz + vec2(0.0001, 0.0001));
      float dLight1 = fbm3(pw + lightDir2 * 0.16, lod);
      float dLight2 = fbm3(pw + lightDir2 * 0.38, lod * 0.85);
      float opticalDepth = clamp((dLight1 * 0.62 + dLight2 * 0.38) * 1.15 + thick * 0.45, 0.0, 1.4);
      float transmittance = exp(-opticalDepth * mix(2.15, 1.55, day));
      float hg = 0.22 + 0.78 * pow(align, 3.2);
      float powder = 1.0 - exp(-max(dens - thr + 0.06, 0.0) * 5.0);

      vec3 shadowCol = mix(uCloudDark * 0.86, uCloudDark * 1.14, 0.35 + 0.65 * underlit);
      vec3 litCol = mix(uCloudLight * 0.90, uCloudLight * 1.16 + uGlowColor * 0.22, day);
      vec3 cloudCol = mix(shadowCol, litCol, clamp(transmittance * (0.45 + 0.75 * powder), 0.0, 1.0));
      cloudCol *= 0.88 + 0.24 * det;
      cloudCol *= mix(0.72, 1.02, day);
      float softShade = smoothstep(0.14, 0.86, w1 * 0.65 + w2 * 0.35);
      cloudCol *= 0.84 + 0.30 * softShade;
      cloudCol *= mix(0.88, 1.12, smoothstep(0.24, 0.78, bank));

      cloudCol += (uHorizon * 0.26 + uGlowColor * 0.035) * (0.40 + 0.60 * det) * mix(1.0, 0.25, day);
      float scatterVar = 0.55 + 0.45 * smoothstep(0.22, 0.78, w2);
      float silverLining = softEdge * transmittance * hg * scatterVar * (0.28 + 0.72 * lowBand);
      cloudCol += uCloudLight * silverLining * (0.46 + 0.62 * day);
      cloudCol += uGlowColor * silverLining * (0.24 + 0.70 * day + 0.62 * dusk * lowBand);
      cloudCol += uDuskWarm * underlit * (0.05 + 0.48 * pow(align, 2.2)) * (0.30 + 0.70 * softEdge) * dusk * pow(lowBand, 1.35);
      cloudCol = mix(cloudCol, uCloudDark * vec3(0.78, 0.86, 1.18), smoothstep(0.16, 0.55, upPos) * dusk * 0.46);
      cloudCol += uGlowColor * glowWide * (0.045 + 0.14 * day + 0.14 * dusk) * (1.0 - thick) * (0.6 + 0.6 * transmittance);
      cloudCol += uGlowColor * underlit * lightFace * (0.08 + 0.26 * day + 0.22 * dusk * lowBand) * (0.45 + 0.55 * lowBand);
      cloudCol += uZenith * day * (0.12 + 0.18 * (1.0 - lightFace)) * (0.45 + 0.55 * det);

      float stab = 0.72 * flashSpotA + 0.38 * flashSpotB;
      float depthLit = 0.35 + 0.65 * smoothstep(0.10, 0.85, thick);
      float lit = (0.14 + 0.86 * cover) * (0.30 + 0.70 * depthLit) * (0.45 + 0.62 * stab);
      cloudCol += uFlashColor * flash * lit * 0.72;
      cloudCol += uFlashColor * flash * softEdge * transmittance * (0.25 + 0.75 * stab) * 0.52;
      if (flash > 0.01) {
        float vein = fbm3(pw * 6.0 + vec2(3.1, -2.2) + w2 * 1.4, lod * 0.8);
        float veins = smoothstep(0.58, 0.80, vein) * smoothstep(0.30, 0.62, body);
        cloudCol += uFlashColor * flash * veins * (0.30 + 0.70 * cover) * (0.5 + 0.5 * stab) * 0.52;
      }

      mainCover = cover * cloudBase;
      col = mix(col, cloudCol, clamp(mainCover, 0.0, 1.0) * 0.94);
    }

    // ------------------------------------------------------------- low scud
    // Soft low-altitude sea-storm scud drifting slightly faster than the main
    // deck (monotone uDriftLow, gentle realistic speed — never frantic).
    {
      vec2 pL = deckUV(dir, 0.12, 2.05, 9.1, wind) - uDriftLow;

      float s1 = fbm3(pL * 0.82 + vec2(4.0, 1.5), lod);
      float s2 = fbm3(vec2(pL.x * 0.55, pL.y * 1.65) + 21.0 + s1 * 1.15, lod);
      float scud = s1 * 0.62 + s2 * 0.38;
      float scudCov = smoothstep(0.56, 0.74, scud);
      scudCov *= mix(0.12, 1.0, smoothstep(0.52, 0.03, upPos));
      scudCov *= 0.45 + 0.55 * cloudBase;

      vec3 scudCol = uCloudDark * 0.76 + uHorizon * 0.08;
      scudCol += uCloudLight * 0.22 * smoothstep(0.44, 0.78, scud);
      scudCol += uGlowColor * (0.08 + 0.22 * day) * pow(align, 2.4) * (1.0 - smoothstep(0.54, 0.74, scud));
      scudCol += uFlashColor * flash * (0.08 + 0.34 * scud) * (0.50 + 0.70 * flashSpotA);
      col = mix(col, scudCol, clamp(scudCov, 0.0, 1.0) * 0.66);
    }

    // ---------------------------------------------------------- rain veils
    // Soft vertical precipitation shafts descending steadily from cloud base
    // into the distant sea mist (monotone uVeilPhase).
    {
      float vn = fbm3(vec2(cir.x * 11.5 - uVeilPhase * 0.08, cir.y * 11.5 + upPos * 2.4 + uVeilPhase), lod);
      float veil = smoothstep(0.42, 0.76, vn) * lowBand * horizonSeam;

      vec3 veilCol = mix(uHorizon * 0.85, uGlowColor, 0.16 + 0.22 * day + 0.28 * dusk);
      veilCol += uDuskWarm * dusk * (0.14 + 0.32 * pow(align, 1.8));
      veilCol += uGlowColor * (0.16 + 0.26 * day) * pow(align, 2.0);
      veilCol += uFlashColor * flash * 0.24;
      col = mix(col, veilCol, veil * (0.36 + 0.14 * max(day, dusk)));
    }

    // ------------------------------------------------------- the break / mist
    // Between the cloud base and the water the air is wet and bright with rain.
    // This undulating band is what makes distant islands read as silhouettes
    // instead of dissolving into one flat horizon.
    {
      float mist = clearBand * (0.55 + 0.45 * breakN) * (0.55 + 0.45 * pow(align, 1.4));
      vec3 mistCol = mix(uHorizon * 1.55, uGlowColor, 0.16 + 0.22 * day);
      mistCol += uGlowColor * pow(align, 2.0) * (0.20 + 0.22 * day + 0.16 * glowPower);
      mistCol += uFlashColor * flash * (0.14 + 0.25 * flashSpotA);
      col = mix(col, mistCol, clamp(mist, 0.0, 1.0) * 0.50);
    }

    // ------------------------------------------------ light breaking through
    // Glare in the tears of the deck: the moon/sun straining at the gaps.
    float gap = 1.0 - clamp(mainCover, 0.0, 1.0);
    col += uGlowColor * pow(align, 2.5) * gap * (0.030 + 0.12 * day + 0.060 * glowPower);
    col += uGlowColor * lowBand * (0.040 + 0.060 * glowPower + 0.060 * day) * (0.4 + 0.6 * gap);

    // Lightning spill on the open sky and the wet air between the layers.
    col += uFlashColor * flash * (0.010 + 0.025 * flashSpotA) * mix(0.5, 1.0, lowBand);

    // --------------------------------------------------------- fog junction
    // Blend into the scene fog over the last few degrees so there is never a
    // hard line where the sea mist meets the sky.
    float fogMix = 1.0 - smoothstep(-0.006, 0.095, up);
    vec3 fogTone = uFogColor * (1.0 + 0.20 * storm);
    fogTone += uHorizon * 0.06;
    fogTone += uGlowColor * (0.010 + 0.050 * day) * pow(align, 2.0);
    fogTone += uFlashColor * flash * 0.06;
    col = mix(col, fogTone, fogMix * 0.78);
    col = mix(col, uFogColor * 1.05, smoothstep(0.004, -0.12, up));

    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  }
`;

const DEFAULTS = {
  zenith: '#010308',
  horizon: '#101e28',
  cloudDark: '#080f15',
  cloudLight: '#2a3b46',
  glowColor: '#6c8ea4',
  glowDir: [0.12, 0.27, 0.95],
  glowPower: 0.26,
  coverage: 0.8,
  stars: 0,
  storm: 0.72,
  flash: 0,
  fog: '#09131b',
  flashColor: '#dfeaff',
  wind: 0.7,
  windDir: [0.94, 0.34],
};

/** Rough "how bright is this palette" measure; 0 = storm night, 1 = dawn. */
function paletteDayness(horizon, cloudLight, glowPower) {
  const lum = (c) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
  const score = lum(horizon) * 1.2 + lum(cloudLight) * 0.8 + clamp(glowPower, 0, 2) * 0.22;
  return smoothstep(0.16, 0.85, score);
}

/** Accepts [x, z] or { x, z }; returns a normalised Vector2 or null. */
function readWindDir(value) {
  if (Array.isArray(value) && value.length >= 2) {
    const v = new THREE.Vector2(Number(value[0]) || 0, Number(value[1]) || 0);
    return v.lengthSq() > 1e-8 ? v.normalize() : null;
  }
  if (value && typeof value === 'object') {
    const v = new THREE.Vector2(Number(value.x ?? value[0]) || 0, Number(value.z ?? value.y ?? value[1]) || 0);
    return v.lengthSq() > 1e-8 ? v.normalize() : null;
  }
  return null;
}

export class StormSky {
  constructor(scene) {
    this.scene = scene;

    this.uniforms = {
      uTime: { value: 0 },
      uStorm: { value: DEFAULTS.storm },
      uFlash: { value: 0 },
      uCoverage: { value: DEFAULTS.coverage },
      uStars: { value: DEFAULTS.stars },
      uGlowPower: { value: DEFAULTS.glowPower },
      uMoonPower: { value: 0.42 },
      uDay: { value: 0 },
      uDusk: { value: 0 },
      uWind: { value: DEFAULTS.wind },
      uDriftHigh: { value: new THREE.Vector2(0, 0) },
      uDriftMid: { value: new THREE.Vector2(0, 0) },
      uDriftLow: { value: new THREE.Vector2(0, 0) },
      uVeilPhase: { value: 0 },
      uZenith: { value: new THREE.Color(DEFAULTS.zenith) },
      uHorizon: { value: new THREE.Color(DEFAULTS.horizon) },
      uCloudDark: { value: new THREE.Color(DEFAULTS.cloudDark) },
      uCloudLight: { value: new THREE.Color(DEFAULTS.cloudLight) },
      uGlowColor: { value: new THREE.Color(DEFAULTS.glowColor) },
      uMoonGlowColor: { value: new THREE.Color('#82a9c4') },
      uDuskWarm: { value: new THREE.Color('#eb7d3c') },
      uFlashColor: { value: new THREE.Color(DEFAULTS.flashColor) },
      uGlowDir: { value: new THREE.Vector3(...DEFAULTS.glowDir).normalize() },
      uMoonDir: { value: new THREE.Vector3(0.10, 0.77, 0.63).normalize() },
      uFlashDir: { value: new THREE.Vector3(0.05, 0.22, 0.97).normalize() },
      uFlashDir2: { value: new THREE.Vector3(-0.45, 0.30, 0.84).normalize() },
      uFogColor: { value: new THREE.Color(DEFAULTS.fog) },
      uWindDir: { value: new THREE.Vector2(DEFAULTS.windDir[0], DEFAULTS.windDir[1]).normalize() },
    };

    const geometry = new THREE.SphereGeometry(1300, 56, 28);
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.mesh.name = 'storm-sky';
    scene.add(this.mesh);

    this.time = 0;
    this.smoothStorm = DEFAULTS.storm;
    this.timelapseMul = 1.0;
    this.targets = {
      storm: DEFAULTS.storm,
      coverage: DEFAULTS.coverage,
      stars: DEFAULTS.stars,
      glowPower: DEFAULTS.glowPower,
      wind: DEFAULTS.wind,
      windDir: new THREE.Vector2(DEFAULTS.windDir[0], DEFAULTS.windDir[1]).normalize(),
    };
    this.targetDay = paletteDayness(
      this.uniforms.uHorizon.value,
      this.uniforms.uCloudLight.value,
      DEFAULTS.glowPower
    );
    // When the palette does not state a wind strength, derive a plausible one
    // from the storm itself (stronger storm = stronger upper winds).
    this.windFromPalette = false;

    // Lightning feedback: remember the flash envelope so one strike only picks a
    // single strike direction, not a new one for every pulse of the flicker.
    this.lastFlash = 0;
    this.flashCooldown = 0;
    this.fwd = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.strikeDir = new THREE.Vector3();
    this.strikeDir2 = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);
  }

  setPalette(p = {}) {
    const u = this.uniforms;
    if (p.zenith) u.uZenith.value.set(p.zenith);
    if (p.horizon) u.uHorizon.value.set(p.horizon);
    if (p.cloudDark) u.uCloudDark.value.set(p.cloudDark);
    if (p.cloudLight) u.uCloudLight.value.set(p.cloudLight);
    if (p.glowColor) u.uGlowColor.value.set(p.glowColor);
    if (p.glowDir) u.uGlowDir.value.set(p.glowDir[0], p.glowDir[1], p.glowDir[2]).normalize();
    if (p.flashColor) u.uFlashColor.value.set(p.flashColor);
    if (p.fog) u.uFogColor.value.set(p.fog);
    if (p.glowPower !== undefined) this.targets.glowPower = p.glowPower;
    if (p.coverage !== undefined) this.targets.coverage = p.coverage;
    if (p.stars !== undefined) this.targets.stars = p.stars;
    if (p.storm !== undefined) this.targets.storm = p.storm;
    // Optional: scenes may define their own wind driving the cloud drift.
    if (p.wind !== undefined && Number.isFinite(Number(p.wind))) {
      this.targets.wind = clamp(Number(p.wind), 0, 1);
      this.windFromPalette = true;
    }
    const dir = readWindDir(p.windDir);
    if (dir) this.targets.windDir.copy(dir);
    this.targetDay = paletteDayness(u.uHorizon.value, u.uCloudLight.value, this.targets.glowPower);
  }

  /** Pick plausible lightning directions just off the camera's line of sight. */
  pickFlashDir(camera) {
    const q = camera.quaternion;
    this.fwd.set(0, 0, -1).applyQuaternion(q);
    this.right.set(1, 0, 0).applyQuaternion(q);
    const lateral = (Math.random() * 2 - 1) * 0.85;
    const lift = 0.26 + Math.random() * 0.40;
    this.strikeDir
      .copy(this.fwd)
      .addScaledVector(this.right, lateral)
      .addScaledVector(this.up, lift)
      .normalize();
    if (this.strikeDir.y < 0.06) this.strikeDir.y = 0.06;
    this.strikeDir.normalize();
    this.uniforms.uFlashDir.value.copy(this.strikeDir);

    // A second, weaker lobe further along the storm: sheet lightning is never
    // a single spotlight.
    const lateral2 = lateral + (Math.random() < 0.5 ? -1 : 1) * (0.9 + Math.random() * 0.7);
    const lift2 = 0.16 + Math.random() * 0.44;
    this.strikeDir2
      .copy(this.fwd)
      .addScaledVector(this.right, lateral2)
      .addScaledVector(this.up, lift2)
      .normalize();
    if (this.strikeDir2.y < 0.04) this.strikeDir2.y = 0.04;
    this.strikeDir2.normalize();
    this.uniforms.uFlashDir2.value.copy(this.strikeDir2);
  }

  update(dt, elapsed, camera, flash = 0) {
    this.smoothStorm = damp(this.smoothStorm, this.targets.storm, 1.2, dt);
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    this.time += step;

    const u = this.uniforms;
    u.uTime.value = this.time;
    u.uStorm.value = this.smoothStorm;
    u.uCoverage.value = damp(u.uCoverage.value, this.targets.coverage, 1.4, step);
    u.uStars.value = damp(u.uStars.value, this.targets.stars, 1.2, step);
    u.uGlowPower.value = damp(u.uGlowPower.value, this.targets.glowPower, 1.2, step);
    u.uDay.value = damp(u.uDay.value, this.targetDay, 1.6, step);

    // Wind: subtle strength change plus a very slow veer of the drift direction.
    const windTarget = this.windFromPalette
      ? this.targets.wind
      : clamp(0.35 + this.targets.storm * 0.65, 0, 1);
    u.uWind.value = damp(u.uWind.value, windTarget, 0.8, step);
    u.uWindDir.value.lerp(this.targets.windDir, 1 - Math.exp(-0.35 * step));
    if (u.uWindDir.value.lengthSq() > 1e-6) u.uWindDir.value.normalize();

    // Monotone CPU-integrated cloud advection: smooth, natural coastal drift
    // that can NEVER pause, speed up over time, or reverse direction.
    const wd = u.uWindDir.value;
    const windFactor = 0.45 + 0.55 * u.uWind.value;
    const stormFactor = 0.55 + 0.65 * this.smoothStorm;
    // Gentle positive gust breath (~0.88..1.12), integrated over dt (never * t!)
    const gustMul = 1.0 + 0.08 * Math.sin(this.time * 0.11 + 1.2) + 0.04 * Math.sin(this.time * 0.27 + 3.4);
    const baseRate = step * windFactor * stormFactor * gustMul * this.timelapseMul;
    u.uDriftHigh.value.x += wd.x * baseRate * 0.0085;
    u.uDriftHigh.value.y += wd.y * baseRate * 0.0085;
    u.uDriftMid.value.x += wd.x * baseRate * 0.022;
    u.uDriftMid.value.y += wd.y * baseRate * 0.022;
    u.uDriftLow.value.x += wd.x * baseRate * 0.044;
    u.uDriftLow.value.y += wd.y * baseRate * 0.044;
    u.uVeilPhase.value += step * (0.14 + 0.28 * this.smoothStorm) * (1.0 + (this.timelapseMul - 1.0) * 0.45);

    const f = clamp(flash, 0, 1.5);
    this.flashCooldown = Math.max(0, this.flashCooldown - dt);
    if (camera && f > 0.16 && f > this.lastFlash + 0.035 && this.flashCooldown <= 0) {
      this.pickFlashDir(camera);
      this.flashCooldown = 0.55;
    }
    this.lastFlash = f;
    u.uFlash.value = f;

    // Fog colour is owned by the scene; read it live so the horizon always
    // melts into the same mist the sea and the rain use.
    if (this.scene?.fog?.color) u.uFogColor.value.copy(this.scene.fog.color);

    if (camera) this.mesh.position.copy(camera.position);
  }

  setTimelapseMultiplier(mul = 1.0) {
    this.timelapseMul = Number.isFinite(mul) ? clamp(mul, 1.0, 8.0) : 1.0;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
