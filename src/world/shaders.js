// Small dedicated shaders for the details that make the cabin feel wet:
// rain-streaked window panes and shallow, lamp-lit puddles on the deck.

import * as THREE from 'three';
import { mulberry32, randRange, TAU } from '../util/math.js';

// ---------------------------------------------------------------------------
// Window glass: cool, rain-beaded glass when viewed from inside; a warm,
// breathing glow when seen from out in the storm.
// ---------------------------------------------------------------------------

const windowVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const windowFragment = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  uniform float uTime;
  uniform float uRain;
  uniform float uWarmth;
  uniform float uFlash;
  uniform float uDay;
  uniform vec3 uWarmColor;
  uniform vec3 uColdColor;
  uniform vec3 uFlashColor;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
  }

  void main() {
    vec2 uv = vUv;
    float edge = smoothstep(0.0, 0.26, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
    float cond = smoothstep(0.26, 0.74, noise2(uv * 6.5 + 3.0) * 0.58 + noise2(uv * 18.0) * 0.42);
    cond *= 0.28 + 0.72 * (1.0 - edge);

    // Two layers of glistening static rainwater beads on the glass.
    float bead = 0.0;
    float beadHi = 0.0;
    for (int L = 0; L < 2; L++) {
      float fl = float(L);
      vec2 g = uv * (L == 0 ? vec2(8.0, 13.0) : vec2(15.0, 24.0));
      vec2 id = floor(g);
      vec2 f = fract(g) - 0.5;
      float h = hash21(id + fl * 31.7);
      vec2 off = (vec2(hash21(id + 11.3 + fl * 7.0), hash21(id + 7.7 + fl * 13.0)) - 0.5) * 0.58;
      float r = (L == 0 ? 0.16 : 0.13) + fract(h * 5.7) * 0.07;
      float dropDist = length((f - off) * vec2(1.0, 1.28));
      float b = smoothstep(r, r * 0.35, dropDist) * step(L == 0 ? 0.52 : 0.62, h);
      float hi = smoothstep(r * 0.48, 0.0, length(f - off + vec2(-0.03, 0.04))) * b;
      bead += b * (L == 0 ? 0.85 : 0.48);
      beadHi += hi * (L == 0 ? 0.9 : 0.55);
    }

    // Organic meandering rivulets sliding slowly down the cold pane.
    vec2 tg = uv * vec2(14.0, 2.2);
    float colId = floor(tg.x);
    float th = hash21(vec2(colId, 3.4));
    float speed = 0.016 + th * 0.055;
    float ly = fract(tg.y + uTime * speed + th * 4.7);
    float wiggle = sin(uv.y * 22.0 + th * 31.0) * 0.14 + sin(uv.y * 47.0 - th * 13.0) * 0.06;
    float lx = fract(tg.x) - 0.5 + wiggle;
    float headDrop = smoothstep(0.11, 0.02, length(vec2(lx * 1.4, (ly - 0.05) * 2.2))) * step(0.58, th);
    float trails = smoothstep(0.055, 0.0, abs(lx)) * smoothstep(0.62, 0.04, ly) * smoothstep(0.0, 0.05, ly) * 0.42 * step(0.58, th);
    bead = clamp(bead + headDrop * 0.9, 0.0, 1.2);
    beadHi = clamp(beadHi + headDrop * 0.7, 0.0, 1.2);

    float wet = clamp(cond * 0.24 + bead * 0.82 + beadHi * 0.55 + trails, 0.0, 1.2);

    float inside = gl_FrontFacing ? 1.0 : 0.0;
    // Viewed from inside: cold blue rain outside, tiny warm lamp catch on the beads!
    vec3 insideCol = uColdColor * (0.04 + cond * 0.05)
      + vec3(0.56, 0.70, 0.78) * (bead * 0.16 + trails * 0.22)
      + uWarmColor * (beadHi * 0.34 + cond * 0.045) * uWarmth * (1.0 - uDay * 0.75);
    insideCol += uColdColor * edge * uDay * 0.14;
    insideCol += uFlashColor * uFlash * (0.14 + wet * 0.85);

    vec3 outsideCol = uWarmColor * (0.20 + cond * 0.14 + uWarmth * 0.55);
    outsideCol += uWarmColor * (bead * 0.24 + beadHi * 0.3 + trails * 0.14);
    outsideCol += uFlashColor * uFlash * 0.12;

    float insideAlpha = 0.045 + wet * 0.30 + cond * 0.07;
    float outsideAlpha = 0.42 + cond * 0.12 + wet * 0.24;

    vec3 col = mix(outsideCol, insideCol, inside);
    float alpha = mix(outsideAlpha, insideAlpha, inside);
    alpha *= 0.80 + uRain * 0.20;

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.9));
  }
`;

export function createWindowMaterial() {
  const uniforms = {
    uTime: { value: 0 },
    uRain: { value: 0.8 },
    uWarmth: { value: 1.0 },
    uFlash: { value: 0 },
    uDay: { value: 0 },
    uWarmColor: { value: new THREE.Color('#ffb066') },
    uColdColor: { value: new THREE.Color('#7f9aa3') },
    uFlashColor: { value: new THREE.Color('#e8f1ff') },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: windowVertex,
    fragmentShader: windowFragment,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  material.name = 'rain-window-glass';
  return { material, uniforms };
}

// ---------------------------------------------------------------------------
// Crystal-clear panoramic observatory glass (Chapter XI Modern Lighthouse):
// Ultra-transparent low-iron storm glass with crisp animated raindrops and
// vertical gravity-driven rivulets streaming down the pane, catching moonlight,
// warm observatory accents, and storm flashes with zero milky haze.
// ---------------------------------------------------------------------------

const lighthouseGlassVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const lighthouseGlassFragment = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewDir;

  uniform float uTime;
  uniform float uRain;
  uniform float uFlash;
  uniform float uWarmth;

  float lhHash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 41.23);
    return fract(p.x * p.y);
  }

  // One layer of crystal-clear falling raindrop heads + thin glistening vertical trails
  vec2 rainRivulets(vec2 uv, vec2 grid, float speedScale, float seedOff) {
    vec2 g = uv * grid;
    float col = floor(g.x);
    float h = lhHash21(vec2(col + seedOff, 17.3 + seedOff));
    float h2 = lhHash21(vec2(col * 3.1 + seedOff, 9.7));
    float onCol = step(0.28, h);

    // Steady downward slide with slight organic stop-and-go gravity pulse
    float t = uTime * speedScale * (0.55 + 0.85 * h2) + h * 19.0;
    float cycle = floor(t);
    float fracT = fract(t);
    // Subtle jerky gravity slip (beads gather mass, then glide faster down the pane)
    float dropY = 1.0 - fract(fracT + 0.045 * sin(fracT * 18.84 + h * 6.28));

    // Organic horizontal meander along the vertical trickle path
    float wiggle = sin(uv.y * 26.0 + h * 41.0 + cycle * 2.1) * 0.16
                 + sin(uv.y * 58.0 - h2 * 23.0) * 0.07;
    float cellX = fract(g.x) - 0.5 - (h2 - 0.5) * 0.28 + wiggle;
    float cellY = fract(g.y);

    // Distance from the moving drop head inside this vertical cell
    float dy = cellY - dropY;
    float dyWrap = dy - floor(dy + 0.5);
    float headR = 0.095 + 0.045 * h;
    float headD = length(vec2(cellX * 1.45, dyWrap * 2.65));
    float head = smoothstep(headR, headR * 0.25, headD) * onCol;
    // Crisp specular crescent highlight on the top-left of each raindrop bead
    float headSpec = smoothstep(headR * 0.55, 0.0, length(vec2((cellX - 0.025) * 1.45, (dyWrap - 0.025) * 2.65))) * head;

    // Slim wet glistening trail stretching upward behind the falling bead
    float behind = fract(cellY - dropY); // 0 at head -> 1 far above
    float trailMask = smoothstep(0.015, 0.06, behind) * smoothstep(0.58, 0.06, behind);
    float trailWidth = mix(0.045, 0.016, behind);
    float trail = smoothstep(trailWidth, 0.0, abs(cellX)) * trailMask * onCol * 0.62;

    // Micro residual droplets left along the trail
    float microCell = fract(cellY * 7.0 + h * 11.0) - 0.5;
    float micro = smoothstep(0.06, 0.015, length(vec2(cellX * 2.2, microCell * 0.6))) * trailMask * onCol * 0.55;

    return vec2(clamp(head + micro + trail * 0.75, 0.0, 1.3), clamp(headSpec * 1.35 + micro * 0.5 + trail * 0.45, 0.0, 1.3));
  }

  void main() {
    vec2 uv = vUv;
    float rainAmt = clamp(uRain, 0.15, 1.0);

    // Two scrolling falling-drop rivulet layers at distinct scales & speeds
    vec2 r1 = rainRivulets(uv, vec2(11.0, 1.65), 0.16, 1.3);
    vec2 r2 = rainRivulets(uv, vec2(21.0, 2.40), 0.24, 7.9);

    // Fine static clinging rain beads between streaks
    vec2 sg = uv * vec2(26.0, 34.0);
    vec2 sid = floor(sg);
    vec2 sf = fract(sg) - 0.5;
    float sh = lhHash21(sid + 13.7);
    vec2 soff = (vec2(lhHash21(sid + 4.1), lhHash21(sid + 8.9)) - 0.5) * 0.52;
    float sr = 0.10 + fract(sh * 7.3) * 0.06;
    float staticBead = smoothstep(sr, sr * 0.25, length((sf - soff) * vec2(1.0, 1.25))) * step(0.68, sh);
    float staticSpec = smoothstep(sr * 0.5, 0.0, length(sf - soff + vec2(-0.02, 0.025))) * staticBead;

    float dropMask = clamp((r1.x * 0.95 + r2.x * 0.72 + staticBead * 0.48) * rainAmt, 0.0, 1.4);
    float specMask = clamp((r1.y * 1.05 + r2.y * 0.80 + staticSpec * 0.65) * rainAmt, 0.0, 1.5);

    // Ultra-clear low-iron glass Fresnel sheen (almost invisible straight-on, crisp cyan-silver glint at edges)
    float ndotv = abs(dot(normalize(vNormalW), normalize(vViewDir)));
    float fresnel = pow(1.0 - ndotv, 3.2);
    // Subtle dark-edge frame tint only at extreme pane borders
    float paneEdge = 1.0 - smoothstep(0.0, 0.045, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));

    vec3 moonTint = vec3(0.58, 0.78, 0.92);
    vec3 warmGlint = vec3(1.0, 0.78, 0.52);
    vec3 col = moonTint * (0.14 * fresnel + 0.42 * dropMask + 0.72 * specMask)
             + warmGlint * (0.28 * specMask + 0.08 * dropMask) * uWarmth
             + vec3(0.82, 0.92, 1.0) * uFlash * (0.18 + 0.95 * specMask);

    // Crystal-clear base (0.022) so the stormy sea & glowing islands shine through razor-sharp,
    // while glistening raindrops & trails read vividly!
    float alpha = 0.022 + fresnel * 0.14 + paneEdge * 0.06 + dropMask * 0.26 + specMask * 0.34;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.82));
  }
`;

export function createLighthouseGlassMaterial() {
  const uniforms = {
    uTime: { value: 0 },
    uRain: { value: 0.98 },
    uFlash: { value: 0 },
    uWarmth: { value: 0.65 },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: lighthouseGlassVertex,
    fragmentShader: lighthouseGlassFragment,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  material.name = 'lighthouse-observatory-rain-glass';
  return { material, uniforms };
}

// ---------------------------------------------------------------------------
// Overhead skylight glass roof (2nd-floor Glass Pavilion):
// Transparent storm-sky view with animated raindrop impact rings, clinging
// raindrops sliding slowly toward the front eave, warm lantern glints, and
// lightning specular highlights.
// ---------------------------------------------------------------------------

const glassRoofFragment = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  uniform float uTime;
  uniform float uRain;
  uniform float uWarmth;
  uniform float uFlash;
  uniform float uDay;
  uniform vec3 uWarmColor;
  uniform vec3 uColdColor;
  uniform vec3 uFlashColor;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
  }

  float impactRings(vec2 p, float scale, float speed, float seed) {
    vec2 cell = floor(p * scale);
    vec2 f = fract(p * scale) - 0.5;
    float h = hash21(cell + seed);
    vec2 off = (vec2(hash21(cell + 4.1 + seed), hash21(cell + 9.3 + seed)) - 0.5) * 0.56;
    float d = length(f - off);
    float phase = fract(uTime * speed + h * 7.0);
    float radius = phase * 0.34;
    float ring = smoothstep(0.032, 0.0, abs(d - radius)) * pow(1.0 - phase, 1.8);
    float core = smoothstep(0.075, 0.0, d) * pow(1.0 - phase, 5.5);
    return (ring * 0.52 + core * 0.95) * step(0.42, h);
  }

  void main() {
    vec2 uv = vUv;
    vec2 wp = vWorldPos.xz;
    vec3 V = normalize(cameraPosition - vWorldPos);
    float fres = pow(1.0 - abs(V.y), 2.4);

    // Subtle edge condensation & glass panel border reflection
    float border = 1.0 - smoothstep(0.0, 0.12, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
    float mist = smoothstep(0.28, 0.78, noise2(uv * 5.8 + 1.7) * 0.6 + noise2(uv * 15.0) * 0.4);

    // Fine, delicate overhead raindrop splash rings on tempered skylight glass
    float rings = (impactRings(wp, 6.4, 1.75, 2.7) + impactRings(wp, 10.6, 2.25, 14.3) * 0.58) * uRain;

    // Clinging backlit rainwater beads + slow downhill rivulets along the sloped glass
    float beads = 0.0;
    float beadHi = 0.0;
    for (int L = 0; L < 2; L++) {
      float fl = float(L);
      vec2 g = uv * (L == 0 ? vec2(18.0, 19.0) : vec2(32.0, 34.0));
      vec2 id = floor(g);
      vec2 f = fract(g) - 0.5;
      float h = hash21(id + fl * 41.3);
      vec2 off = (vec2(hash21(id + 6.3 + fl * 9.0), hash21(id + 12.7 + fl * 5.0)) - 0.5) * 0.58;
      float r = (L == 0 ? 0.125 : 0.095) + fract(h * 7.3) * 0.055;
      float b = smoothstep(r, r * 0.32, length(f - off)) * step(L == 0 ? 0.44 : 0.52, h);
      float hi = smoothstep(r * 0.48, 0.0, length(f - off + vec2(-0.022, 0.028))) * b;
      beads += b * (L == 0 ? 0.72 : 0.42);
      beadHi += hi * (L == 0 ? 0.95 : 0.55);
    }

    // Slow downhill trails sliding toward the front eave (vUv.y)
    vec2 tg = uv * vec2(22.0, 2.8);
    float th = hash21(vec2(floor(tg.x), 8.2));
    float ly = fract(tg.y - uTime * (0.032 + th * 0.068) + th * 5.1);
    float lx = fract(tg.x) - 0.5 + sin(uv.y * 20.0 + th * 27.0) * 0.12;
    float trail = smoothstep(0.052, 0.0, abs(lx)) * smoothstep(0.58, 0.04, ly) * smoothstep(0.0, 0.05, ly) * step(0.52, th) * uRain;

    float wet = clamp(rings * 0.65 + beads * 0.68 + trail * 0.62, 0.0, 1.2);

    // Architectural bluish-teal tempered skylight tint catching lantern & sky light
    vec3 col = uColdColor * (0.11 + fres * 0.28 + mist * 0.06 + border * 0.1);
    col += vec3(0.68, 0.83, 0.92) * (rings * 0.28 + beads * 0.18 + trail * 0.24);
    col += uWarmColor * (beadHi * 0.36 + rings * 0.22 + fres * 0.12) * uWarmth * (1.0 - uDay * 0.65);
    col += uFlashColor * uFlash * (0.24 + wet * 0.85 + fres * 0.38);

    float alpha = 0.10 + fres * 0.22 + border * 0.07 + mist * 0.045 + wet * 0.20;
    gl_FragColor = vec4(col, clamp(alpha, 0.09, 0.68));
  }
`;

export function createGlassRoofMaterial() {
  const uniforms = {
    uTime: { value: 0 },
    uRain: { value: 0.85 },
    uWarmth: { value: 1.0 },
    uFlash: { value: 0 },
    uDay: { value: 0 },
    uWarmColor: { value: new THREE.Color('#ffb46e') },
    uColdColor: { value: new THREE.Color('#5a7e8f') },
    uFlashColor: { value: new THREE.Color('#e8f2ff') },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: windowVertex,
    fragmentShader: glassRoofFragment,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  material.name = 'rain-glass-roof';
  return { material, uniforms };
}

// ---------------------------------------------------------------------------
// Puddles: flat custom shader, animated rain rings, warm lantern smear.
// ---------------------------------------------------------------------------

const puddleVertex = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec2 vLocalPos;
  void main() {
    vLocalPos = position.xz;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const puddleFragment = /* glsl */ `
  precision highp float;
  varying vec3 vWorldPos;
  varying vec2 vLocalPos;

  uniform float uTime;
  uniform float uFlash;
  uniform float uOpacity;
  uniform float uRain;
  uniform float uLampIntensity;
  uniform vec3 uDeep;
  uniform vec3 uSky;
  uniform vec3 uFlashColor;
  uniform vec3 uLampPos;
  uniform vec3 uLampColor;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
  }

  float rippleLayer(vec2 p, float scale, float speed, float seed) {
    vec2 cell = floor(p * scale);
    vec2 f = fract(p * scale) - 0.5;
    float h = hash21(cell + seed);
    vec2 off = (vec2(hash21(cell + 3.2 + seed), hash21(cell + 8.8 + seed)) - 0.5) * 0.54;
    float d = length(f - off);
    float phase = fract(uTime * speed + h * 5.0);
    float r1 = smoothstep(0.036, 0.0, abs(d - phase * 0.52)) * (1.0 - phase);
    float r2 = smoothstep(0.024, 0.0, abs(d - max(0.0, phase - 0.14) * 0.52)) * (1.0 - phase) * 0.55;
    return (r1 + r2) * step(0.36, h);
  }

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 3.0);
    vec2 p = vWorldPos.xz;

    // Two-scale concentric raindrop ripples, world-stable.
    float ring = rippleLayer(p, 2.8, 1.55, 1.3) + rippleLayer(p, 4.6, 1.95, 19.7) * 0.55;

    // Soft organic puddle feathering so water melts seamlessly into wet planks.
    float edgeNoise = noise2(p * 3.4) * 0.45 + noise2(p * 8.2) * 0.25;
    float softMask = smoothstep(0.18, 0.62, edgeNoise + 0.34);

    vec3 col = mix(uDeep, uSky, fres * 0.85);
    col += uSky * (0.07 + ring * 0.24 * uRain);

    // Warm lantern spilling and shimmering across the wet deck puddles.
    float lampD = length(p - uLampPos.xz);
    float smear = exp(-lampD * 0.52) * 0.48 + exp(-lampD * 2.2) * 0.85;
    col += uLampColor * smear * uLampIntensity * (0.14 + fres * 0.32 + ring * 0.22 * uRain);
    col += uLampColor * pow(max(0.0, noise2(p * 2.4 + uTime * 0.04) - 0.52), 2.0) * smear * 0.18;

    col += uFlashColor * uFlash * (fres * 0.9 + ring * 0.45);

    float alpha = clamp(0.18 + fres * 0.44, 0.0, 0.72) * uOpacity * softMask;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createPuddleMaterial() {
  const uniforms = {
    uTime: { value: 0 },
    uFlash: { value: 0 },
    uOpacity: { value: 0.58 },
    uRain: { value: 0.8 },
    uLampIntensity: { value: 1 },
    uDeep: { value: new THREE.Color('#03070a') },
    uSky: { value: new THREE.Color('#263c47') },
    uFlashColor: { value: new THREE.Color('#dcecff') },
    uLampPos: { value: new THREE.Vector3(2.62, 6.3, 1.38) },
    uLampColor: { value: new THREE.Color('#ffb46e') },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: puddleVertex,
    fragmentShader: puddleFragment,
    uniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    toneMapped: false,
  });
  material.name = 'rain-puddles';
  return { material, uniforms };
}

/** Ragged puddle shape, laid flat on the deck. */
export function createPuddleGeometry(rx, rz, seed = 1, points = 26) {
  const rng = mulberry32(seed * 73 + 11);
  const shape = new THREE.Shape();
  for (let i = 0; i <= points; i++) {
    const a = (i / points) * TAU;
    const wobble =
      1 +
      Math.sin(a * 3 + seed) * 0.14 +
      Math.sin(a * 7 - seed * 1.7) * 0.07 +
      (rng() - 0.5) * 0.1;
    const x = Math.cos(a) * rx * wobble;
    const y = Math.sin(a) * rz * wobble;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

export function makePuddleField(material, deckY) {
  const group = new THREE.Group();
  group.name = 'puddles';
  const spots = [
    { x: -2.8, z: 3.1, rx: 1.0, rz: 0.52, s: 2 },
    { x: -0.4, z: 1.4, rx: 0.7, rz: 0.4, s: 5 },
    { x: 4.25, z: 0.45, rx: 0.55, rz: 1.1, s: 7 },
    { x: -4.25, z: 0.1, rx: 0.6, rz: 0.8, s: 11 },
    { x: 0.2, z: 4.63, rx: 0.75, rz: 0.34, s: 14 },
    { x: 3.7, z: 2.55, rx: 0.5, rz: 0.45, s: 17 },
    { x: -4.0, z: -2.8, rx: 0.5, rz: 0.7, s: 23 },
    { x: 1.0, z: 3.25, rx: 0.38, rz: 0.28, s: 29 },
  ];
  for (const s of spots) {
    const geo = createPuddleGeometry(s.rx, s.rz, s.s);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(s.x, deckY + 0.012, s.z);
    mesh.renderOrder = 2;
    mesh.receiveShadow = false;
    group.add(mesh);
  }
  return group;
}

export function randomPuddleShape(rng, rx, rz) {
  return createPuddleGeometry(rx, rz, Math.floor(randRange(rng, 1, 1000)));
}
