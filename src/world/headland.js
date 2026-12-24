// Chapter XI: Cliff Lighthouse Headland (悬崖灯塔岛)
// Commercial-grade coastal storm environment featuring:
//  1) Soaring ascending suspension bridge from cabin 2nd floor (10.5 m -> 88 m)
//     supported by twin basalt sea-stack pylons & steel A-frame towers
//  2) Massive sheer-cliff coastal mainland (88–115 m basalt cliffs, uneven
//     natural rocky plateau, towering 155–238 m forested inland mountains)
//  3) Rough hand-built wooden cliffside fences wrapping the walkable cliff rim
//  4) 540+ instanced wind-swept coastal pines & dense coastal shrubs
//  5) Grand climbable modern architectural concrete-and-steel lighthouse
//     (18.4 m stepped plinth, equipment annex, full walkable 3.25-turn spiral
//     staircase inside, panoramic glass lantern gallery, 360° exterior catwalk,
//     rotating Fresnel optical drum & volumetric storm-mist sweeping beams)
//  6) Expedition rain-fly storm tent pitched directly beneath the lighthouse
//     with crackling stone-ringed campfire, animated flames, sparks & camp props

import * as THREE from 'three';
import { HEADLAND, headlandBridgeHeightAt, headlandHeightAt } from './layout.js';
import { GeometryBag, box, cylinder, attachColor } from './materials.js';
import { buildLantern, DripCurtain, Steam } from './porch.js';
import { createLighthouseGlassMaterial } from './shaders.js';
import { buildHeadlandFloraAndRocks, buildHeadlandFloraAndRocksAsync } from './headland-flora.js';
import { mulberry32, randRange, clamp, smoothstep } from '../util/math.js';

function strut(a, b, r, color, segments = 6, variation = 0.03) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.001, dir.length());
  const geo = new THREE.CylinderGeometry(r, r, len, segments);
  attachColor(geo, color, variation);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  geo.applyQuaternion(q);
  geo.translate((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5);
  return geo;
}

// ---------------------------------------------------------------------------
// Procedural commercial-grade PBR textures (100% offline canvas)
// ---------------------------------------------------------------------------

function makeConcreteTextures() {
  const size = 512;
  const col = document.createElement('canvas');
  col.width = size;
  col.height = size;
  const c = col.getContext('2d');
  c.fillStyle = '#737d85';
  c.fillRect(0, 0, size, size);

  const rng = mulberry32(911);
  // Subtle horizontal board-form architectural concrete pours + tie-rod holes
  for (let row = 0; row < 8; row++) {
    const y0 = (row / 8) * size;
    const h = size / 8;
    const shade = Math.round(112 + (rng() - 0.5) * 14);
    c.fillStyle = `rgb(${shade - 4},${shade + 2},${shade + 7})`;
    c.fillRect(0, y0, size, h);
    c.fillStyle = 'rgba(20,26,32,0.38)';
    c.fillRect(0, y0, size, 2);
    // Architectural tie-rod dimples
    for (let t = 0; t < 4; t++) {
      const tx = ((t + 0.5) / 4) * size;
      const ty = y0 + h * 0.5;
      c.fillStyle = 'rgba(22,28,34,0.48)';
      c.beginPath();
      c.arc(tx, ty, 3.2, 0, Math.PI * 2);
      c.fill();
    }
  }
  // Vertical storm rain runoff streaks & mineral staining
  for (let i = 0; i < 220; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 35 + rng() * 140;
    const w = 1 + rng() * 3.5;
    const alpha = 0.04 + rng() * 0.11;
    const grad = c.createLinearGradient(x, y, x, y + len);
    grad.addColorStop(0, `rgba(18,24,29,${alpha})`);
    grad.addColorStop(1, 'rgba(18,24,29,0)');
    c.fillStyle = grad;
    c.fillRect(x, y, w, len);
  }
  // Fine mineral grain
  for (let i = 0; i < 4500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = rng() > 0.5 ? 205 : 35;
    c.fillStyle = `rgba(${v},${v + 4},${v + 8},0.07)`;
    c.fillRect(x, y, 2, 2);
  }

  const map = new THREE.CanvasTexture(col);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(3, 3);
  return map;
}

function makeRipstopTentTexture() {
  const size = 256;
  const col = document.createElement('canvas');
  col.width = size;
  col.height = size;
  const c = col.getContext('2d');
  // Rich storm charcoal-olive expedition rain-fly with subtle ripstop grid
  c.fillStyle = '#313d39';
  c.fillRect(0, 0, size, size);
  c.strokeStyle = 'rgba(195,212,205,0.08)';
  c.lineWidth = 1;
  for (let i = 0; i < size; i += 8) {
    c.beginPath();
    c.moveTo(i, 0);
    c.lineTo(i, size);
    c.stroke();
    c.beginPath();
    c.moveTo(0, i);
    c.lineTo(size, i);
    c.stroke();
  }
  // Subtle panel seam + waterproof sheen variations
  const rng = mulberry32(404);
  for (let i = 0; i < 160; i++) {
    c.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.04)';
    c.fillRect(rng() * size, rng() * size, 12 + rng() * 34, 4 + rng() * 14);
  }
  c.fillStyle = 'rgba(182,108,52,0.22)';
  c.fillRect(0, 0, size, 6);
  c.fillRect(0, size - 6, size, 6);

  const map = new THREE.CanvasTexture(col);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(4, 4);
  return map;
}

function makeCoastalGroundTextures() {
  const size = 512;
  const col = document.createElement('canvas');
  col.width = size;
  col.height = size;
  const c = col.getContext('2d');
  // Neutral mid-light base so vertexColors drive biome tint (moss, mud path, basalt cliff)
  c.fillStyle = '#c8cbc8';
  c.fillRect(0, 0, size, size);

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const b = bump.getContext('2d');
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);

  const rng = mulberry32(2026);
  // Organic damp soil / turf blotches
  for (let i = 0; i < 420; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 6 + rng() * 26;
    const dark = rng() > 0.45;
    c.fillStyle = dark ? 'rgba(55,62,54,0.16)' : 'rgba(225,232,218,0.12)';
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    b.fillStyle = dark ? 'rgba(60,60,60,0.22)' : 'rgba(210,210,210,0.20)';
    b.beginPath();
    b.arc(x, y, r * 0.85, 0, Math.PI * 2);
    b.fill();
  }
  // Crisp coastal gravel pebbles, heather stems & rocky crevices
  for (let i = 0; i < 6500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 1 + rng() * 3.5;
    const h = 1 + rng() * 3.5;
    const bright = rng() > 0.5;
    c.fillStyle = bright ? 'rgba(235,238,232,0.14)' : 'rgba(30,36,34,0.18)';
    c.fillRect(x, y, w, h);
    b.fillStyle = bright ? 'rgba(230,230,230,0.28)' : 'rgba(30,30,30,0.32)';
    b.fillRect(x, y, w, h);
  }

  const map = new THREE.CanvasTexture(col);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(42, 42);

  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(42, 42);
  return { map, bumpMap };
}

function makeVolumetricBeamMaterial() {
  // Physically-inspired 3D Volumetric Raymarched Lighthouse Beam in Pouring Rain:
  // - True analytical ray-frustum entry/exit intersection (works seamlessly outside & inside volume)
  // - Dual-lobe Fresnel lens divergence (collimated core + wide multiple-scattered rain halo)
  // - Dual-lobe Henyey-Greenstein Mie phase function (g1=+0.62 forward glare, g2=-0.15 broadside mist)
  // - Beer-Lambert exponential atmospheric extinction + optical inverse-square falloff
  // - World-space 3D animated falling wind-slanted rain curtains & billowing sea-mist pockets
  //   (the rotating light sweeps ACROSS stationary/falling storm sheets — ZERO "rigid rotating pole"!)
  // - Spectral warm-amber-to-cool-mist scatter shift + Interleaved Gradient Noise (IGN) dithering
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    fog: false,
    toneMapped: false,
    uniforms: {
      uColorCore: { value: new THREE.Color('#fff0c8') },
      uColorHalo: { value: new THREE.Color('#7ca6c2') },
      uIntensity: { value: 1.02 },
      uTime: { value: 0 },
      uRain: { value: 0.95 },
      uWind: { value: 0.85 },
      uCamLocal: { value: new THREE.Vector3(0, -100, 0) },
      uBeamMatrix: { value: new THREE.Matrix4() },
      uBeamOriginWorld: { value: new THREE.Vector3(-153, 123, 14) },
      uInside: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorCore;
      uniform vec3 uColorHalo;
      uniform float uIntensity;
      uniform float uTime;
      uniform float uRain;
      uniform float uWind;
      uniform vec3 uCamLocal;
      uniform mat4 uBeamMatrix;
      uniform vec3 uBeamOriginWorld;
      uniform float uInside;

      varying vec3 vLocalPos;

      const float BEAM_LEN = 260.0;
      const float R_NEAR = 1.10;
      const float R_FAR = 76.0;
      const float CONE_K = (R_FAR - R_NEAR) / BEAM_LEN; // ~0.2881 (16.1 deg half-angle)
      const float X_APEX = -R_NEAR / CONE_K;            // ~-3.818 m virtual focus

      // Normalized Henyey-Greenstein Mie Phase Function (mean = 1.0 over sphere)
      float hgPhase(float cosTheta, float g) {
        float g2 = g * g;
        float denom = max(0.06, 1.0 + g2 - 2.0 * g * cosTheta);
        return (1.0 - g2) / pow(denom, 1.5);
      }

      // Fast smooth 3D trigonometric-gyroid volumetric storm-mist & rain-curtain density
      // (evaluates in WORLD space so the beam sweeps across real falling rain & drifting clouds!)
      float gyroid(vec3 p) {
        return dot(sin(p), cos(p.yzx));
      }

      float sampleStormMedia(vec3 pw, float rain, float wind, float time) {
        // 1) Billowing 3D coastal sea-mist & storm cloud wisps drifting in world space
        vec3 mistP = pw * 0.030 + vec3(-time * 0.24 * wind, -time * 0.06, time * 0.44 * wind);
        float m1 = gyroid(mistP);
        float m2 = gyroid(mistP * 2.15 + vec3(2.3, -1.7, 3.1));
        float mistField = clamp(0.58 + 0.30 * m1 + 0.16 * m2, 0.18, 1.62);

        // 2) Wind-slanted falling rain curtains (broad squall sheets + crisp falling rain-veils)
        vec3 slanted = vec3(
          pw.x + pw.y * 0.14 * wind,
          pw.y * 0.075 + time * 2.85,
          pw.z + pw.y * 0.10 * wind
        );
        float squall = gyroid(slanted * vec3(0.11, 0.34, 0.11));
        float streaks = gyroid(slanted * vec3(0.48, 0.62, 0.48) + vec3(0.0, time * 2.2, 0.0));
        float rainCurtains = clamp(0.64 + 0.36 * squall + 0.30 * streaks, 0.16, 1.88);

        // Heavier rain thickens both mist scattering and bright falling rain curtains
        float rainWeight = clamp(rain, 0.15, 1.35);
        return mix(0.58 * mistField, 0.42 * mistField + 0.64 * rainCurtains, clamp(rainWeight, 0.0, 1.0));
      }

      // Exact analytical exit intersection against the convex frustum [x in 0..BEAM_LEN, r <= R_NEAR + k*x]
      float computeExitT(vec3 ro, vec3 rd, float tEnter) {
        float tExit = tEnter;

        // Axial near & far caps (x = 0 and x = BEAM_LEN)
        if (abs(rd.x) > 1e-5) {
          float t0 = -ro.x / rd.x;
          if (t0 > tEnter + 1e-3) {
            vec2 yz0 = ro.yz + rd.yz * t0;
            if (dot(yz0, yz0) <= (R_NEAR + 0.12) * (R_NEAR + 0.12)) {
              tExit = max(tExit, t0);
            }
          }
          float tL = (BEAM_LEN - ro.x) / rd.x;
          if (tL > tEnter + 1e-3) {
            vec2 yzL = ro.yz + rd.yz * tL;
            if (dot(yzL, yzL) <= (R_FAR + 0.6) * (R_FAR + 0.6)) {
              tExit = max(tExit, tL);
            }
          }
        }

        // Lateral cone wall: y^2 + z^2 = k^2 * (x - X_APEX)^2
        vec3 q = ro - vec3(X_APEX, 0.0, 0.0);
        float k2 = CONE_K * CONE_K;
        float A = rd.y * rd.y + rd.z * rd.z - k2 * rd.x * rd.x;
        float B = 2.0 * (q.y * rd.y + q.z * rd.z - k2 * q.x * rd.x);
        float C = q.y * q.y + q.z * q.z - k2 * q.x * q.x;

        if (abs(A) < 1e-6) {
          if (abs(B) > 1e-6) {
            float tl = -C / B;
            float xl = ro.x + rd.x * tl;
            if (tl > tEnter + 1e-3 && xl >= -0.2 && xl <= BEAM_LEN + 0.2) {
              tExit = max(tExit, tl);
            }
          }
        } else {
          float disc = B * B - 4.0 * A * C;
          if (disc >= 0.0) {
            float sd = sqrt(disc);
            float inv2A = 0.5 / A;
            float t1 = (-B - sd) * inv2A;
            float t2 = (-B + sd) * inv2A;
            float x1 = ro.x + rd.x * t1;
            float x2 = ro.x + rd.x * t2;
            if (t1 > tEnter + 1e-3 && x1 >= -0.2 && x1 <= BEAM_LEN + 0.2) {
              tExit = max(tExit, t1);
            }
            if (t2 > tEnter + 1e-3 && x2 >= -0.2 && x2 <= BEAM_LEN + 0.2) {
              tExit = max(tExit, t2);
            }
          }
        }
        return tExit;
      }

      void main() {
        vec3 ro = uCamLocal;
        vec3 diff = vLocalPos - ro;
        float distSurf = length(diff);
        if (distSurf < 1e-4) discard;
        vec3 rd = diff / distSurf;

        float tEnter = (uInside > 0.5) ? 0.0 : distSurf;
        float tExit = (uInside > 0.5) ? distSurf : computeExitT(ro, rd, tEnter);
        float marchLen = min(tExit - tEnter, 210.0);
        if (marchLen <= 0.08) discard;

        // Interleaved Gradient Noise (IGN) dithering eliminates raymarch banding cleanly
        float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

        const int STEPS = 30;
        float dt = marchLen / float(STEPS);
        float t = tEnter + dt * (0.12 + 0.88 * ign);

        // Beer-Lambert atmospheric extinction scales with rainfall intensity
        float sigmaT = 0.0048 + 0.0044 * uRain;
        vec3 accum = vec3(0.0);

        for (int i = 0; i < STEPS; i++) {
          vec3 pLoc = ro + rd * t;
          float x = pLoc.x;

          if (x > 0.05 && x < BEAM_LEN) {
            float r = length(pLoc.yz);
            float ang = r / max(2.2, x - X_APEX);

            // Smooth boundary fade well inside the frustum edge (0.2881) -> invisible mesh bounds!
            float edgeSoft = smoothstep(0.282, 0.135, ang);
            if (edgeSoft > 0.002) {
              float uDist = clamp(x / BEAM_LEN, 0.0, 1.0);

              // Dual-lobe Fresnel lens + progressive multiple-scattering rain divergence:
              // Tight warm core near lens naturally broadens into wide misty shafts as it travels through rain!
              float coreSig = mix(0.028, 0.104, pow(uDist, 0.76)) * (0.86 + 0.26 * uRain);
              float haloSig = mix(0.082, 0.188, pow(uDist, 0.64)) * (0.88 + 0.26 * uRain);
              float core = exp(-0.5 * (ang * ang) / (coreSig * coreSig));
              float halo = exp(-0.5 * (ang * ang) / (haloSig * haloSig));

              // Delicate Fresnel lantern steel-mullion crepuscular striations (soften with distance)
              float phi = atan(pLoc.z, pLoc.y);
              float striations = mix(0.80 + 0.20 * cos(phi * 12.0 + x * 0.014), 1.0, smoothstep(6.0, 92.0, x));

              // Soft optical emergence outside glass drum + smooth far storm dissipation
              float axialFade = smoothstep(0.0, 3.6, x) * smoothstep(BEAM_LEN, 172.0, x);
              float beamProfile = (core * 0.78 + halo * 0.40) * edgeSoft * axialFade * striations;

              // World-space sample position for Mie phase + drifting rain/mist curtains
              vec3 pWorld = (uBeamMatrix * vec4(pLoc, 1.0)).xyz;
              vec3 lightVec = pWorld - uBeamOriginWorld;
              float lightDist = max(1.0, length(lightVec));
              vec3 L = lightVec / lightDist;
              vec3 toCam = normalize(cameraPosition - pWorld);

              // Dual-lobe Henyey-Greenstein Mie Phase Function (strong forward rain glare + soft side mist)
              float cosTheta = dot(L, toCam);
              float phase = 0.56 * hgPhase(cosTheta, 0.62) + 0.44 * hgPhase(cosTheta, -0.15);
              phase = min(phase, 3.2);

              // World-space falling rain curtains & drifting coastal mist banks
              float media = sampleStormMedia(pWorld, uRain, uWind, uTime);

              // Optical inverse-square divergence + Beer-Lambert exponential attenuation (beam + view)
              float invSq = 1.0 / (1.0 + 0.014 * x + 0.000085 * x * x);
              float transBeam = exp(-sigmaT * x);
              float transView = exp(-sigmaT * 0.32 * t);

              // Spectral scattering shift: warm incandescent Fresnel gold core -> cool misty rain-blue halo
              float coolMix = clamp(uDist * 0.68 + smoothstep(0.025, 0.165, ang) * 0.56, 0.0, 0.88);
              vec3 scatterCol = mix(uColorCore, uColorHalo, coolMix);

              // Subtle near-camera soft fade so stepping right under the lantern feels dreamy, never harsh
              float nearCamFade = smoothstep(1.8, 7.5, t);

              accum += scatterCol * (beamProfile * media * phase * invSq * transBeam * transView * nearCamFade * dt);
            }
          }
          t += dt;
        }

        // Physical radiant scaling + soft filmic shoulder so forward-scatter flares stay creamy, never flat white
        vec3 col = accum * (0.044 * uIntensity);
        col = col / (1.0 + col * 0.72);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

function makeLanternGlassMaterial() {
  return new THREE.MeshPhysicalMaterial({
    color: '#9ec4d8',
    roughness: 0.12,
    metalness: 0.05,
    transmission: 0.0,
    transparent: true,
    opacity: 0.22,
    envMapIntensity: 1.5,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
}

// ---------------------------------------------------------------------------
// 1. Massive Sheer-Cliff Coastal Headland & Inland Forested Mountains
// ---------------------------------------------------------------------------

function buildHeadlandTerrain(materials, parent) {
  const minX = -418;
  const maxX = -106;
  const minZ = -205;
  const maxZ = 205;
  const segX = 256;
  const segZ = 256;

  const geo = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;

  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + cx;
    const wz = pos.getZ(i) + cz;
    const wy = headlandHeightAt(wx, wz);
    pos.setXYZ(i, wx, wy, wz);
  }
  geo.computeVertexNormals();

  const norm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const cWetBasalt = new THREE.Color('#162028');
  const cCliffRock = new THREE.Color('#2d3740');
  const cCliffLight = new THREE.Color('#424f5a');
  const cMossTurf = new THREE.Color('#2c402e');
  const cHeather = new THREE.Color('#35442d');
  const cMudPath = new THREE.Color('#483f35');
  const cHighMtn = new THREE.Color('#233235');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = norm.getY(i);

    const nNoise = Math.sin(x * 0.11 + z * 0.09) * 0.5 + 0.5;
    const strata = Math.sin(y * 0.45 + x * 0.05) * 0.5 + 0.5;

    // Base basalt cliff tone with horizontal geological stratification
    tmp.copy(cCliffRock).lerp(cCliffLight, strata * 0.55);

    // Dark glistening surf-washed base below y = 18 m
    const surfWet = 1 - smoothstep(2.0, 22.0, y);
    tmp.lerp(cWetBasalt, surfWet * 0.85);

    // Plateau mossy coastal meadow & highland heather on gentler slopes
    const flatMask = smoothstep(0.68, 0.90, ny) * smoothstep(74.0, 87.0, y);
    const meadowCol = tmp.clone().copy(cMossTurf).lerp(cHeather, nNoise * 0.65);
    if (y > 118) {
      // Exposed wet slate-granite ridges & moonlit alpine rock faces on the towering 140–210 m back peaks!
      const cragMask = smoothstep(118, 178, y) * (0.55 + 0.45 * (1 - flatMask));
      meadowCol.lerp(cHighMtn, cragMask * 0.72);
    }
    tmp.lerp(meadowCol, flatMask * 0.88);
    // Silver-slate mineral strata on towering inland granite crags (y > 128 m)
    if (y > 128) {
      const highRock = smoothstep(128, 195, y) * (1 - flatMask * 0.55);
      tmp.lerp(cCliffLight, highRock * (0.42 + 0.35 * strata));
    }

    // Worn muddy gravel cliff path from bridge -> tent -> lighthouse -> lookout
    const dBridgePath = Math.abs((z - HEADLAND.bridge.z) - (x - -130.0) * ((2.5 - HEADLAND.bridge.z) / -12.0));
    const onPath1 = x <= -129.0 && x >= -144.5 ? 1 - smoothstep(1.1, 3.0, dBridgePath) : 0;
    const dLhPath = Math.abs((z - 2.5) - (x - -142.0) * ((5.8 - 2.5) / -11.0));
    const onPath2 = x <= -141.0 && x >= -155.0 ? 1 - smoothstep(1.2, 3.2, dLhPath) : 0;
    const dTentClear = 1 - smoothstep(2.8, 5.2, Math.hypot(x - HEADLAND.tent.x, z - HEADLAND.tent.z));
    const pathBlend = clamp(Math.max(onPath1, onPath2, dTentClear * 0.85), 0, 1) * flatMask;
    tmp.lerp(cMudPath, pathBlend * 0.78);

    // Subtle organic grain variation
    const vJitter = 0.90 + 0.20 * (Math.sin(x * 0.67 - z * 0.53) * 0.5 + 0.5);
    colors[i * 3] = clamp(tmp.r * vJitter, 0, 1);
    colors[i * 3 + 1] = clamp(tmp.g * vJitter, 0, 1);
    colors[i * 3 + 2] = clamp(tmp.b * vJitter, 0, 1);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const groundTex = makeCoastalGroundTextures();
  const terrainUniforms = {
    uMtnFlash: { value: 0 },
    uMtnTime: { value: 0 },
  };
  const terrainMat = new THREE.MeshStandardMaterial({
    map: groundTex.map,
    vertexColors: true,
    roughness: 0.76,
    metalness: 0.06,
    bumpMap: groundTex.bumpMap,
    bumpScale: 0.14,
    envMapIntensity: 0.68,
  });
  // Cinematic Craggy Basalt Cliff Normal-Perturbation, Moonlit Ridges & Valley Aerial-Mist Shader:
  // Uses true screen-space dFdx/dFdy procedural cliff normal mapping in linear HDR space so every
  // mountain flank exhibits sharp fractured rock facets, wet basalt strata & deep alpine ravines!
  terrainMat.customProgramCacheKey = () => 'headland_cinematic_mountain_v3';
  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uMtnFlash = terrainUniforms.uMtnFlash;
    shader.uniforms.uMtnTime = terrainUniforms.uMtnTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vMtnWorldPos;
        varying vec3 vMtnWorldNorm;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 _mw = modelMatrix * vec4(transformed, 1.0);
        vMtnWorldPos = _mw.xyz;
        vMtnWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uMtnFlash;
        uniform float uMtnTime;
        varying vec3 vMtnWorldPos;
        varying vec3 vMtnWorldNorm;
        float _mtnHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float _mtnNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(_mtnHash(i), _mtnHash(i + vec2(1.0, 0.0)), f.x),
            mix(_mtnHash(i + vec2(0.0, 1.0)), _mtnHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        float _mtnRockHeight(vec3 pw) {
          vec2 uv1 = vec2(pw.z * 0.10 + pw.x * 0.055, pw.y * 0.22);
          float a = _mtnNoise(uv1);
          float b = _mtnNoise(uv1 * 2.5 + vec2(3.7, 1.9));
          float c = _mtnNoise(uv1 * 6.4 + vec2(7.1, 4.3));
          // Sharp ridged basalt strata shelves + angular vertical cliff cracks
          float shelf = 1.0 - abs(sin(pw.y * 0.42 + a * 3.4 + pw.z * 0.05));
          float crack = 1.0 - abs(sin(pw.z * 0.22 + pw.x * 0.14 + b * 2.8));
          return shelf * shelf * 0.52 + crack * crack * 0.34 + c * 0.22;
        }`
      )
      .replace(
        '#include <fog_fragment>',
        `{
          // Inland mountain range mask (behind lighthouse x < -170, elevation y > 92 m)
          float inland = smoothstep(-168.0, -210.0, vMtnWorldPos.x) * smoothstep(92.0, 114.0, vMtnWorldPos.y);
          if (inland > 0.005) {
            float highPeak = smoothstep(120.0, 178.0, vMtnWorldPos.y);
            vec3 viewDirW = normalize(cameraPosition - vMtnWorldPos);
            vec3 baseN = normalize(vMtnWorldNorm);
            float steepness = clamp(1.0 - baseN.y, 0.0, 1.0);

            // True screen-space analytical micro-relief normal perturbation (crisp faceted basalt crags!)
            float rH = _mtnRockHeight(vMtnWorldPos);
            vec3 dPosX = dFdx(vMtnWorldPos);
            vec3 dPosY = dFdy(vMtnWorldPos);
            float dHx = dFdx(rH);
            float dHy = dFdy(rH);
            vec3 r1 = cross(dPosY, baseN);
            vec3 r2 = cross(baseN, dPosX);
            float det = dot(dPosX, r1);
            vec3 surfGrad = sign(det) * (dHx * r1 + dHy * r2);
            vec3 nPerturb = normalize(abs(det) * baseN - surfGrad * (1.85 * inland * (0.45 + 0.55 * steepness)));

            // Directional cold-moonlight cliff facet lighting + sharp wet basalt specular glint
            vec3 moonDir = normalize(vec3(0.45, 0.62, 0.64));
            float ndl = clamp(dot(nPerturb, moonDir), 0.0, 1.0);
            vec3 halfV = normalize(moonDir + viewDirW);
            float wetSpec = pow(clamp(dot(nPerturb, halfV), 0.0, 1.0), 18.0) * (0.4 + 0.6 * rH);

            // Deepen shadowed basalt fissures while crisp-lighting upward rock shelves
            float creviceAO = mix(1.0, 0.34 + 0.85 * rH * (0.45 + 0.75 * ndl), inland * (0.55 + 0.45 * steepness));
            gl_FragColor.rgb *= creviceAO;

            float tightRim = pow(clamp(1.0 - max(0.0, dot(viewDirW, nPerturb)), 0.0, 1.0), 3.4);
            vec3 moonCol = vec3(0.044, 0.084, 0.130) * (1.0 + uMtnFlash * 3.4);
            gl_FragColor.rgb += moonCol * inland * (
              ndl * (0.28 + 0.55 * highPeak) * (0.45 + 0.75 * rH) +
              tightRim * (0.24 + 0.56 * highPeak) +
              wetSpec * 0.42
            );

            // 3-tier misty gorge depth separation between ridges
            float distLh = length(vMtnWorldPos.xz - vec2(-153.0, 14.0));
            float valleyBand = smoothstep(94.0, 122.0, vMtnWorldPos.y) * (1.0 - smoothstep(138.0, 174.0, vMtnWorldPos.y));
            float mistDrift = 0.78 + 0.22 * _mtnNoise(vec2(vMtnWorldPos.z * 0.025 + uMtnTime * 0.08, vMtnWorldPos.x * 0.025));
            float aerialHaze = smoothstep(48.0, 210.0, distLh) * inland * (0.14 + 0.44 * valleyBand) * mistDrift;
            vec3 valleyMistCol = vec3(0.017, 0.040, 0.066) * (1.0 + uMtnFlash * 2.2);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, valleyMistCol, clamp(aerialHaze * 0.70, 0.0, 0.50));
          }
        }
        #include <fog_fragment>`
      );
  };

  const mesh = new THREE.Mesh(geo, terrainMat);
  mesh.name = 'headland-cliff-terrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  parent.add(mesh);

  // Add dramatic offshore coastal sea-stacks hugging the base of the sheer 90 m east cliffs
  const stackRng = mulberry32(731);
  const stackCoords = [
    [-116, -24, 9.5, 22, 8.5],
    [-112, 18, 11.0, 28, 9.5],
    [-120, 44, 13.5, 34, 11.0],
    [-118, -50, 12.0, 26, 10.5],
    [-138, 54, 14.5, 38, 12.5],
  ];
  const rockMat = new THREE.MeshStandardMaterial({
    color: '#1f272e',
    roughness: 0.76,
    metalness: 0.06,
    envMapIntensity: 0.6,
  });
  for (const [sx, sz, rx, ry, rz] of stackCoords) {
    const sGeo = new THREE.DodecahedronGeometry(1, 2);
    const sp = sGeo.attributes.position;
    for (let k = 0; k < sp.count; k++) {
      const vx = sp.getX(k);
      const vy = sp.getY(k);
      const vz = sp.getZ(k);
      const jag = 0.82 + 0.32 * Math.sin(vx * 5.2 + vy * 3.7 + sx) * Math.cos(vz * 4.5 + sz);
      const taper = vy > 0 ? 1 - vy * 0.36 : 1 + Math.abs(vy) * 0.25;
      sp.setXYZ(k, vx * rx * taper * jag, vy * ry, vz * rz * taper * jag);
    }
    sGeo.computeVertexNormals();
    const sm = new THREE.Mesh(sGeo, rockMat);
    sm.position.set(sx, ry * 0.35 - 5.0, sz);
    sm.rotation.y = stackRng() * Math.PI * 2;
    parent.add(sm);
  }
  return { terrainUniforms };
}

// ---------------------------------------------------------------------------
// 2. Pure Swaying Rope-and-Plank Sky Suspension Bridge (双绳挂木板软吊桥)
//    Zero concrete walls, zero rigid steel girders — just twin braided ropes
//    on both sides suspending spaced weathered wooden planks that genuinely
//    sway, breathe, and roll in the coastal storm gale!
// ---------------------------------------------------------------------------

function bridgeSwayAt(u, t, wind = 0.9) {
  // Zero sway right at the two timber anchors (u = 0 & u = 1), peaking gracefully over the open sea chasm
  const env = Math.pow(Math.sin(u * Math.PI), 1.15) * (0.55 + 0.65 * wind);
  const lateralZ =
    (Math.sin(t * 1.18 + u * 5.0) * 0.34 +
      Math.sin(t * 2.05 - u * 7.8 + 0.7) * 0.11) *
    env;
  const verticalY =
    (Math.sin(t * 1.52 + u * 6.4 + 0.4) * 0.14 +
      Math.cos(t * 2.4 - u * 4.2) * 0.05) *
    env;
  const roll =
    (Math.sin(t * 1.18 + u * 5.0 + 0.55) * 0.052 +
      Math.sin(t * 2.35 + u * 8.6) * 0.018) *
    env;
  return { lateralZ, verticalY, roll, env };
}

function buildAscendingBridge(materials, textures, localMats, parent) {
  const b = HEADLAND.bridge;
  const bag = new GeometryBag();
  const bridgeGroup = new THREE.Group();
  bridgeGroup.name = 'headland-rope-plank-bridge';
  parent.add(bridgeGroup);

  const halfW = b.width * 0.5; // 0.86 m
  const ropeOffsetZ = halfW + 0.08;
  const ropeHandH = 1.08;
  const spanX = b.startX - b.endX;
  const lanterns = [];
  const lanternMeta = [];
  const bridgeLights = [];

  // A) Solid Basalt-and-Timber Cliff Bridgehead Abutment & Anchor Posts at the 88 m Cliff Rim
  //    Eliminates any floating gap between cliff soil and the first wooden bridge plank!
  const cliffX = b.endX - 0.35;
  const cliffY = b.endY;

  // Grounded rough-basalt masonry abutment pier sunk deep into the sheer cliff face (y = 87.9 -> 78.5)
  const pierMat = new THREE.MeshStandardMaterial({
    color: '#283037',
    roughness: 0.88,
    metalness: 0.06,
    envMapIntensity: 0.55,
  });
  const pierBlock = new THREE.Mesh(new THREE.BoxGeometry(2.45, 9.4, 2.75), pierMat);
  pierBlock.position.set(b.endX - 0.82, cliffY - 4.78, b.z);
  pierBlock.receiveShadow = true;
  bridgeGroup.add(pierBlock);

  // Flush weathered-oak bridgehead threshold deck seamlessly bridging cliff trail (-132.2) to first plank (-129.58)
  const approachDeckLen = 2.65;
  const approachDeckW = b.width + 0.56;
  const numApproachPlanks = 7;
  for (let p = 0; p < numApproachPlanks; p++) {
    const px = b.endX - 2.15 + (p + 0.5) * (approachDeckLen / numApproachPlanks);
    bag.add('timberDark', box(0.34, 0.09, approachDeckW, px, cliffY - 0.045, b.z, 0, 0, 0, '#786048', 0.06));
  }
  // Twin heavy longitudinal timber stringers under the threshold deck resting on the basalt pier
  for (const side of [-1, 1]) {
    bag.add('timberDark', box(approachDeckLen + 0.15, 0.22, 0.20, b.endX - 0.85, cliffY - 0.18, b.z + side * (halfW - 0.04), 0, 0, 0, '#524030', 0.05));
  }

  for (const side of [-1, 1]) {
    const pz = b.z + side * (ropeOffsetZ + 0.14);
    // Heavy weathered oak anchor post anchored into dark-iron pier shoe + angled backstay into cliff ground
    bag.add('darkSteel', box(0.42, 0.36, 0.42, cliffX, cliffY + 0.12, pz, 0, 0, 0, '#2a333c', 0.02));
    bag.add('timberDark', cylinder(0.14, 0.17, 3.25, 8, cliffX, cliffY + 1.55, pz, 0, 0, 0.04, '#5c4936', 0.07));
    bag.add('timberDark', strut(
      new THREE.Vector3(cliffX, cliffY + 2.25, pz),
      new THREE.Vector3(cliffX - 2.15, cliffY - 0.12, pz + side * 0.22),
      0.095, '#52402f', 6
    ));
    // Forged dark-iron cable anchor brackets & tension turnbuckles (clean tie-offs for upper & lower ropes)
    bag.add('darkSteel', box(0.28, 0.16, 0.28, cliffX + 0.08, cliffY + ropeHandH + 0.55, pz - side * 0.08, 0, 0, 0, '#36414c', 0.02));
    bag.add('darkSteel', box(0.24, 0.14, 0.24, cliffX + 0.14, cliffY - 0.04, b.z + side * ropeOffsetZ, 0, 0, 0, '#36414c', 0.02));
    // Rustic approach side handrail flanking the 2 m threshold deck from cliff fence into the rope anchor post
    const railZ = b.z + side * (approachDeckW * 0.5 - 0.08);
    bag.add('timberDark', box(0.10, 1.08, 0.10, b.endX - 2.15, cliffY + 0.52, railZ, 0, 0, 0, '#544232', 0.06));
    bag.add('timberDark', strut(
      new THREE.Vector3(b.endX - 2.15, cliffY + 1.02, railZ),
      new THREE.Vector3(cliffX, cliffY + 1.08, pz),
      0.055, '#66513c', 6
    ));
    bag.add('timberDark', strut(
      new THREE.Vector3(b.endX - 2.15, cliffY + 0.56, railZ),
      new THREE.Vector3(cliffX, cliffY + 0.58, pz),
      0.042, '#5a4735', 6
    ));
    // Warm storm lantern hung neatly on cantilevered iron bracket
    bag.add('darkSteel', strut(
      new THREE.Vector3(cliffX, cliffY + 2.85, pz),
      new THREE.Vector3(cliffX + 0.44, cliffY + 2.75, pz - side * 0.16),
      0.028, '#2d3740', 5
    ));
    const ln = buildLantern(materials, 0.84, textures.softGlowMap);
    ln.position.set(cliffX + 0.44, cliffY + 2.52, pz - side * 0.16);
    bridgeGroup.add(ln);
    lanterns.push(ln);
  }
  // Rough timber overhead cross-beam linking the two cliff anchor posts
  bag.add('timberDark', cylinder(0.095, 0.105, (ropeOffsetZ + 0.34) * 2, 7, cliffX, cliffY + 3.12, b.z, Math.PI / 2, 0, 0, '#5a4735', 0.07));
  const cliffEntryLight = new THREE.PointLight('#ffaa5c', 16, 20, 1.8);
  cliffEntryLight.position.set(cliffX + 0.65, cliffY + 2.85, b.z);
  bridgeGroup.add(cliffEntryLight);

  // B) 168 Spaced Weathered Wooden Planks (dynamic InstancedMesh — visibly sways & rolls in the gale!)
  const numPlanks = 168;
  const plankGeo = new THREE.BoxGeometry(0.46, 0.068, b.width + 0.06);
  const plankMat = new THREE.MeshStandardMaterial({
    map: materials.deck?.map || materials.timber?.map || null,
    bumpMap: materials.deck?.bumpMap || null,
    bumpScale: 0.025,
    color: '#c4ab8c',
    roughness: 0.68,
    metalness: 0.04,
    envMapIntensity: 0.65,
  });
  const plankInst = new THREE.InstancedMesh(plankGeo, plankMat, numPlanks);
  plankInst.frustumCulled = false;
  plankInst.receiveShadow = true;
  bridgeGroup.add(plankInst);

  const rng = mulberry32(606);
  const plankMeta = [];
  const cTmp = new THREE.Color();
  for (let i = 0; i < numPlanks; i++) {
    const u = (i + 0.5) / numPlanks;
    const x = b.startX - u * spanX;
    const y = headlandBridgeHeightAt(x);
    const yNext = headlandBridgeHeightAt(x - 0.5);
    const slope = Math.atan2(yNext - y, 0.5);
    plankMeta.push({
      u, x, y,
      pitchZ: -slope * 0.62 + randRange(rng, -0.025, 0.025),
      yawY: randRange(rng, -0.025, 0.025),
      scaleZ: randRange(rng, 0.96, 1.04),
    });
    const shade = randRange(rng, 0.80, 1.14);
    cTmp.setRGB(0.80 * shade, 0.69 * shade, 0.56 * shade);
    plankInst.setColorAt(i, cTmp);
  }
  if (plankInst.instanceColor) plankInst.instanceColor.needsUpdate = true;

  // C) Dynamic Swaying Side Ropes (2 upper handrail ropes + 2 lower plank-carrying ropes + vertical rope hangers!)
  const ropeSegs = 68;
  const ropeMat = new THREE.MeshStandardMaterial({
    color: '#9c8360',
    roughness: 0.92,
    metalness: 0.02,
  });
  const makeDynamicRope = (radius) => {
    // Tubular strip ribbon / faceted line updated live in vertex buffer every frame (super fast < 0.05 ms!)
    const radial = 5;
    const vertCount = (ropeSegs + 1) * radial;
    const posArr = new Float32Array(vertCount * 3);
    const indices = [];
    for (let i = 0; i < ropeSegs; i++) {
      for (let j = 0; j < radial; j++) {
        const jNext = (j + 1) % radial;
        const a = i * radial + j;
        const bIdx = i * radial + jNext;
        const c = (i + 1) * radial + j;
        const d = (i + 1) * radial + jNext;
        indices.push(a, c, bIdx, bIdx, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, ropeMat);
    mesh.frustumCulled = false;
    bridgeGroup.add(mesh);
    return { geo, posArr, radial, radius };
  };

  const upperRopes = [-1, 1].map((side) => ({ side, ...makeDynamicRope(0.044) }));
  const lowerRopes = [-1, 1].map((side) => ({ side, ...makeDynamicRope(0.036) }));

  // Vertical rope hangers connecting upper handrail ropes down to the plank edges (dynamic InstancedMesh!)
  const hangerCountPerSide = 44;
  const hangerGeo = new THREE.CylinderGeometry(0.014, 0.014, 1.0, 4);
  const hangerInst = new THREE.InstancedMesh(hangerGeo, ropeMat, hangerCountPerSide * 2);
  hangerInst.frustumCulled = false;
  bridgeGroup.add(hangerInst);

  // D) 10 Swaying Rope-Hung Warm Storm Lanterns along the skywalk + 4 warm PointLights lighting the pouring rain!
  for (let k = 1; k <= 10; k++) {
    const u = k / 11;
    const x = b.startX - u * spanX;
    const y = headlandBridgeHeightAt(x);
    const side = k % 2 === 0 ? 1 : -1;
    const ln = buildLantern(materials, 0.72, textures.softGlowMap);
    bridgeGroup.add(ln);
    lanterns.push(ln);
    lanternMeta.push({ ln, u, x, y, side });

    if (k === 2 || k === 5 || k === 8 || k === 10) {
      const pt = new THREE.PointLight('#ffa958', 15, 26, 1.75);
      pt.position.set(x, y + 1.4, b.z);
      bridgeGroup.add(pt);
      bridgeLights.push({ pt, u, x, y });
    }
  }

  const dummy = new THREE.Object3D();

  const updateDynamicRope = (ropeObj, isUpper, t, wind) => {
    const { geo, posArr, radial, radius, side } = ropeObj;
    const baseOffZ = side * ropeOffsetZ;
    for (let i = 0; i <= ropeSegs; i++) {
      const u = i / ropeSegs;
      const x = b.startX - u * spanX;
      const baseY = headlandBridgeHeightAt(x);
      const sw = bridgeSwayAt(u, t, wind);
      // Upper rope flares subtly higher at the cabin & cliff timber anchor posts like a real hanging rope bridge
      const endFlare = isUpper ? Math.pow(Math.abs(u * 2 - 1), 3.2) * 0.55 : 0;
      const hOff = isUpper ? ropeHandH + endFlare : -0.05;
      const cy = baseY + hOff + sw.verticalY + side * Math.sin(sw.roll) * ropeOffsetZ;
      const cz = b.z + baseOffZ + sw.lateralZ;
      for (let j = 0; j < radial; j++) {
        const ang = (j / radial) * Math.PI * 2;
        const idx = (i * radial + j) * 3;
        posArr[idx] = x;
        posArr[idx + 1] = cy + Math.sin(ang) * radius;
        posArr[idx + 2] = cz + Math.cos(ang) * radius;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
  };

  const updateBridgeMotion = (t, wind) => {
    // 1) Animate all 168 spaced wooden stepping planks
    for (let i = 0; i < numPlanks; i++) {
      const m = plankMeta[i];
      const sw = bridgeSwayAt(m.u, t, wind);
      dummy.position.set(m.x, m.y - 0.032 + sw.verticalY, b.z + sw.lateralZ);
      dummy.rotation.set(sw.roll, m.yawY, m.pitchZ);
      dummy.scale.set(1, 1, m.scaleZ);
      dummy.updateMatrix();
      plankInst.setMatrixAt(i, dummy.matrix);
    }
    plankInst.instanceMatrix.needsUpdate = true;

    // 2) Animate upper handrail ropes & lower carrier ropes
    for (const r of upperRopes) updateDynamicRope(r, true, t, wind);
    for (const r of lowerRopes) updateDynamicRope(r, false, t, wind);

    // 3) Animate vertical rope hangers linking upper rope down to plank edge
    let hIdx = 0;
    for (const side of [-1, 1]) {
      for (let i = 0; i < hangerCountPerSide; i++) {
        const u = (i + 0.5) / hangerCountPerSide;
        const x = b.startX - u * spanX;
        const baseY = headlandBridgeHeightAt(x);
        const sw = bridgeSwayAt(u, t, wind);
        const endFlare = Math.pow(Math.abs(u * 2 - 1), 3.2) * 0.55;
        const hLen = ropeHandH + endFlare + 0.06;
        const cy = baseY + hLen * 0.5 - 0.05 + sw.verticalY + side * Math.sin(sw.roll) * ropeOffsetZ;
        const cz = b.z + side * ropeOffsetZ + sw.lateralZ;
        dummy.position.set(x, cy, cz);
        dummy.rotation.set(sw.roll * 0.8, 0, 0);
        dummy.scale.set(1, hLen, 1);
        dummy.updateMatrix();
        hangerInst.setMatrixAt(hIdx++, dummy.matrix);
      }
    }
    hangerInst.instanceMatrix.needsUpdate = true;

    // 4) Animate hanging storm lanterns swinging from the side ropes
    for (const m of lanternMeta) {
      const sw = bridgeSwayAt(m.u, t, wind);
      const endFlare = Math.pow(Math.abs(m.u * 2 - 1), 3.2) * 0.55;
      m.ln.position.set(
        m.x,
        m.y + ropeHandH + endFlare - 0.24 + sw.verticalY + m.side * Math.sin(sw.roll) * ropeOffsetZ,
        b.z + m.side * (ropeOffsetZ + 0.02) + sw.lateralZ
      );
      m.ln.rotation.x = sw.roll * 2.2 + Math.sin(t * 2.4 + m.u * 12) * 0.12 * wind;
      m.ln.rotation.z = Math.cos(t * 1.9 + m.u * 9) * 0.09 * wind;
    }
    for (const bl of bridgeLights) {
      const sw = bridgeSwayAt(bl.u, t, wind);
      bl.pt.position.set(bl.x, bl.y + 1.4 + sw.verticalY, b.z + sw.lateralZ);
    }
  };

  // Initial pose at t = 0
  updateBridgeMotion(0, 0.9);

  bag.build({ ...materials, darkSteel: localMats.darkSteel }, bridgeGroup, { cast: false, receive: true });
  return { group: bridgeGroup, lanterns, bridgeLights, updateBridgeMotion };
}

// ---------------------------------------------------------------------------
// 3. Rough Hand-Built Wooden Cliffside Fence (崖边粗糙的木栅栏)
// ---------------------------------------------------------------------------

function buildCliffFence(materials, parent) {
  const bag = new GeometryBag();
  const rng = mulberry32(812);

  // Build organic perimeter polyline hugging the east, south, and north sheer cliff rims
  const loops = [];

  // Segment A: East rim south of bridge (z = -2.1 -> +53.5) + South promontory west to x = -190
  const segA = [];
  for (let z = -2.1; z <= 52.5; z += 2.4) {
    const rimRippleE = Math.sin(z * 0.055 + 0.5) * 4.8 + Math.cos(z * 0.14) * 2.1;
    const bridgePin = 1 - clamp((Math.abs(z - HEADLAND.bridge.z) - 2.5) / 7.0, 0, 1);
    const eastX = (-129.6 + rimRippleE) * (1 - bridgePin) + -129.2 * bridgePin - 0.85;
    segA.push([eastX, z]);
  }
  for (let x = -132.5; x >= -190.0; x -= 2.6) {
    const southZ = 55.2 + Math.sin(x * 0.042) * 6.5 - 1.3;
    segA.push([x, southZ]);
  }
  loops.push(segA);

  // Segment B: East rim north of bridge (z = -5.8 -> -55.0) + North rim west to x = -190
  const segB = [];
  for (let z = -5.8; z >= -54.5; z -= 2.4) {
    const rimRippleE = Math.sin(z * 0.055 + 0.5) * 4.8 + Math.cos(z * 0.14) * 2.1;
    const bridgePin = 1 - clamp((Math.abs(z - HEADLAND.bridge.z) - 2.5) / 7.0, 0, 1);
    const eastX = (-129.6 + rimRippleE) * (1 - bridgePin) + -129.2 * bridgePin - 0.85;
    segB.push([eastX, z]);
  }
  for (let x = -132.5; x >= -190.0; x -= 2.6) {
    const northZ = -57.2 + Math.cos(x * 0.040 + 0.8) * 6.5 + 1.3;
    segB.push([x, northZ]);
  }
  loops.push(segB);

  for (const pts of loops) {
    const postTops = [];
    for (let i = 0; i < pts.length; i++) {
      const [px, pz] = pts[i];
      const gy = headlandHeightAt(px, pz);
      const postH = randRange(rng, 1.12, 1.42);
      const rad = randRange(rng, 0.062, 0.088);
      const leanX = randRange(rng, -0.07, 0.07);
      const leanZ = randRange(rng, -0.07, 0.07);
      // Rough crooked driftwood / hand-split pine fence post sunk 0.45 m into cliff soil
      bag.add(
        'timberDark',
        cylinder(rad * 0.86, rad * 1.12, postH + 0.45, 6, px, gy + postH * 0.5 - 0.22, pz, leanX, randRange(rng, 0, Math.PI), leanZ, '#6f5a44', 0.14)
      );
      postTops.push(new THREE.Vector3(px + Math.sin(leanZ) * 0.04, gy + postH, pz + Math.sin(leanX) * 0.04));
    }
    // Uneven double rough split-timber rails nailed between posts
    for (let i = 0; i < postTops.length - 1; i++) {
      const a = postTops[i];
      const b = postTops[i + 1];
      const topA = a.clone().add(new THREE.Vector3(0, -randRange(rng, 0.12, 0.24), 0));
      const topB = b.clone().add(new THREE.Vector3(0, -randRange(rng, 0.12, 0.24), 0));
      bag.add('timber', strut(topA, topB, randRange(rng, 0.042, 0.058), '#8a7257', 5, 0.12));

      const midA = a.clone().add(new THREE.Vector3(0, -randRange(rng, 0.56, 0.72), 0));
      const midB = b.clone().add(new THREE.Vector3(0, -randRange(rng, 0.56, 0.72), 0));
      bag.add('timberDark', strut(midA, midB, randRange(rng, 0.036, 0.052), '#75604a', 5, 0.12));

      // Occasional crooked X-brace on windswept corners
      if (i % 5 === 2) {
        bag.add('timberDark', strut(topA, midB, 0.03, '#6b5642', 5, 0.10));
      }
    }
  }

  // Rough-hewn cliffside wooden lookout bench at cliffLookoutSeat
  const ls = HEADLAND.cliffLookoutSeat;
  const by = headlandHeightAt(ls.x, ls.z);
  bag.add('timber', box(0.56, 0.08, 1.55, ls.x, by + 0.48, ls.z, 0, 0.08, 0, '#8d7357', 0.07));
  bag.add('timberDark', box(0.46, 0.52, 0.16, ls.x, by + 0.24, ls.z - 0.52, 0, 0.08, 0, '#6a5541', 0.06));
  bag.add('timberDark', box(0.46, 0.52, 0.16, ls.x, by + 0.24, ls.z + 0.52, 0, 0.08, 0, '#6a5541', 0.06));

  const fenceGroup = new THREE.Group();
  fenceGroup.name = 'headland-cliff-fence';
  bag.build(materials, fenceGroup, { cast: false, receive: true });
  parent.add(fenceGroup);
}

// ---------------------------------------------------------------------------
// 5. Grand Climbable Modern Coastal Lighthouse (现代化可攀登灯塔)
// ---------------------------------------------------------------------------

function buildModernLighthouse(materials, textures, localMats, parent, { externalSweepSpot = null } = {}) {
  const lh = HEADLAND.lighthouse;
  const group = new THREE.Group();
  group.name = 'headland-modern-lighthouse';
  group.position.set(lh.x, lh.baseY, lh.z);
  parent.add(group);

  const bag = new GeometryBag();
  const plinthH = lh.plinthY - lh.baseY; // 1.2 m above baseY
  const towerH = lh.galleryY - lh.plinthY; // 23.0 m shaft height

  // A) Massive Stepped Architectural Concrete Seawall Plinth (diameter 18.4 m!)
  // Deep foundation skirt (-6 m) so the huge plinth embeds solidly into the cliff rock
  const plinthMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(lh.plinthRadius, lh.plinthRadius + 0.85, plinthH + 6.2, 32),
    localMats.concrete
  );
  plinthMesh.position.y = plinthH - (plinthH + 6.2) * 0.5;
  plinthMesh.receiveShadow = true;
  group.add(plinthMesh);

  // Clean dark titanium architectural rim coping around plinth perimeter
  const rimRing = new THREE.Mesh(
    new THREE.TorusGeometry(lh.plinthRadius - 0.06, 0.12, 8, 48),
    localMats.darkSteel
  );
  rimRing.rotation.x = Math.PI / 2;
  rimRing.position.y = plinthH + 0.04;
  group.add(rimRing);

  // North Entry Concrete Staircase — cleanly OUTSIDE the 9.2 m plinth cylinder!
  // Rises from cliff path z = -12.60 (y = 0) up to plinth edge z = -9.15 (y = plinthH = 1.2 m)
  const entrySteps = 7;
  const stairStartZ = -12.60;
  const stairEndZ = -9.15;
  const stairRun = stairEndZ - stairStartZ; // 3.45 m
  const treadDepth = stairRun / entrySteps;
  for (let i = 0; i < entrySteps; i++) {
    const t = (i + 1) / entrySteps;
    const sy = t * plinthH;
    const sz = stairStartZ + (i + 0.5) * treadDepth;
    // Deep grounded concrete step block extending -1.4 m below baseY so zero floating seams
    const h = sy + 1.4;
    const step = new THREE.Mesh(new THREE.BoxGeometry(3.40, h, treadDepth + 0.04), localMats.concrete);
    step.position.set(0, sy - h * 0.5, sz);
    step.receiveShadow = true;
    group.add(step);
    // Crisp dark-steel nosing trim strip along each step edge for modern architectural contrast
    bag.add('darkSteel', box(3.42, 0.032, 0.05, 0, sy - 0.012, sz - treadDepth * 0.5 + 0.02, 0, 0, 0, '#36414c', 0.02));
  }
  // Solid dark-steel side stair stringers + continuous brushed-steel handrails joining the plinth railing cleanly!
  for (const sx of [-1.74, 1.74]) {
    bag.add('darkSteel', strut(
      new THREE.Vector3(sx, -0.05, stairStartZ),
      new THREE.Vector3(sx, plinthH - 0.02, stairEndZ + 0.15),
      0.085, '#2b343d', 6
    ));
    bag.add('darkSteel', strut(
      new THREE.Vector3(sx, 1.02, stairStartZ),
      new THREE.Vector3(sx, plinthH + 1.06, stairEndZ + 0.22),
      0.038, '#465360', 6
    ));
    bag.add('darkSteel', strut(
      new THREE.Vector3(sx, 0.54, stairStartZ),
      new THREE.Vector3(sx, plinthH + 0.56, stairEndZ + 0.22),
      0.022, '#3c4752', 5
    ));
    // Bottom, mid, and top vertical newel posts grounded cleanly on the stringer
    bag.add('darkSteel', box(0.06, 1.08, 0.06, sx, 0.50, stairStartZ, 0, 0, 0, '#313a43', 0.02));
    bag.add('darkSteel', box(0.05, 1.06, 0.05, sx, plinthH * 0.5 + 0.52, (stairStartZ + stairEndZ) * 0.5, 0, 0, 0, '#313a43', 0.02));
    bag.add('darkSteel', box(0.06, 1.08, 0.06, sx, plinthH + 0.54, stairEndZ + 0.22, 0, 0, 0, '#313a43', 0.02));
  }
  const plinthSegs = 36;
  const rRail = lh.plinthRadius - 0.28;
  const isInsideAnnexXZ = (px, pz) => px < -4.75 && px > -9.25 && pz > -1.35 && pz < 4.95;
  for (let i = 0; i < plinthSegs; i++) {
    const a0 = (i / plinthSegs) * Math.PI * 2;
    const a1 = ((i + 1) / plinthSegs) * Math.PI * 2;
    const am = (a0 + a1) * 0.5;
    // Leave clean wide north opening matching stair width (±1.74 m at r=8.92 -> ±0.20 rad)
    let diffN = am - Math.PI * 1.5;
    while (diffN > Math.PI) diffN -= Math.PI * 2;
    while (diffN < -Math.PI) diffN += Math.PI * 2;
    if (Math.abs(diffN) < 0.22) continue;
    const p0 = new THREE.Vector3(Math.cos(a0) * rRail, plinthH + 1.06, Math.sin(a0) * rRail);
    const p1 = new THREE.Vector3(Math.cos(a1) * rRail, plinthH + 1.06, Math.sin(a1) * rRail);
    const pmX = (p0.x + p1.x) * 0.5;
    const pmZ = (p0.z + p1.z) * 0.5;
    // Terminate handrails cleanly against the concrete annex walls instead of piercing inside
    if (isInsideAnnexXZ(pmX, pmZ) || (isInsideAnnexXZ(p0.x, p0.z) && isInsideAnnexXZ(p1.x, p1.z))) continue;
    bag.add('darkSteel', strut(p0, p1, 0.036, '#44505c', 6));
    bag.add('darkSteel', strut(p0.clone().setY(plinthH + 0.56), p1.clone().setY(plinthH + 0.56), 0.022, '#3c4752', 5));
    if (i % 2 === 0 && !isInsideAnnexXZ(p0.x, p0.z)) {
      bag.add('darkSteel', box(0.055, 1.08, 0.055, p0.x, plinthH + 0.54, p0.z, 0, 0, 0, '#313a43', 0.02));
    }
  }

  // B) Modern Attached Equipment & Control-Room Annex Wing (cleanly OUTSIDE towerInnerR = 3.92 m -> ZERO stairwell clipping!)
  //    Deep grounded foundation (-3.5 m below baseY) so the west overhang embeds solidly into cliff rock with ZERO gap or under-clip trap!
  const annexFoundationDepth = 3.5;
  const annexTotalH = plinthH + 4.1 + annexFoundationDepth;
  const annex = new THREE.Mesh(new THREE.BoxGeometry(4.2, annexTotalH, 6.0), localMats.concrete);
  annex.position.set(-6.95, plinthH + 4.1 - annexTotalH * 0.5, 1.8);
  annex.receiveShadow = true;
  group.add(annex);
  // Dark steel roof parapet fascia + warm frosted architectural control-room strip window
  bag.add('darkSteel', box(4.42, 0.28, 6.22, -6.95, plinthH + 4.18, 1.8, 0, 0, 0, '#2a333c', 0.02));
  const annexWinMat = new THREE.MeshBasicMaterial({ color: '#ffcf8a', toneMapped: false });
  const annexWinN = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.15), annexWinMat);
  annexWinN.position.set(-7.1, plinthH + 2.45, -1.22);
  annexWinN.rotation.y = Math.PI;
  group.add(annexWinN);
  const annexWinS = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.15), annexWinMat);
  annexWinS.position.set(-7.1, plinthH + 2.45, 4.82);
  group.add(annexWinS);
  // Roof weather/radar mast atop annex
  bag.add('darkSteel', cylinder(0.05, 0.08, 4.2, 6, -7.8, plinthH + 6.3, 3.4, 0, 0, 0, '#46525e', 0.02));
  bag.add('darkSteel', box(1.8, 0.09, 0.14, -7.8, plinthH + 8.1, 3.4, 0, 0.4, 0, '#5a6875', 0.02));

  // C) Hollow Tapered Modern Architectural Concrete-and-Steel Tower Shaft (y = 1.2 -> 24.2 local)
  // Built as 24 faceted thick hollow wall panels, leaving an authentic open ground-floor arched entrance at angle = -PI/2!
  const wallSegs = 28;
  const doorAngle = -Math.PI * 0.5;
  const doorHalfArc = 0.28;
  const doorH = 3.6;

  // Lower tier (plinthY .. plinthY + doorH) with open north doorway!
  const lowerTaperR = lh.towerOuterRBottom - (lh.towerOuterRBottom - lh.towerOuterRTop) * (doorH / towerH);
  for (let i = 0; i < wallSegs; i++) {
    const a0 = (i / wallSegs) * Math.PI * 2;
    const a1 = ((i + 1) / wallSegs) * Math.PI * 2;
    const am = (a0 + a1) * 0.5;
    let diff = am - doorAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (Math.abs(diff) < doorHalfArc) continue; // Open modern doorway!

    const rMid = (lh.towerOuterRBottom + lh.towerInnerR) * 0.5;
    const thickness = lh.towerOuterRBottom - lh.towerInnerR;
    const arcW = (Math.PI * 2 / wallSegs) * lh.towerOuterRBottom + 0.14;
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(thickness, doorH, arcW),
      localMats.concrete
    );
    panel.position.set(Math.cos(am) * rMid, plinthH + doorH * 0.5, Math.sin(am) * rMid);
    panel.rotation.y = -am;
    group.add(panel);
  }
  // Commercial-grade Marine Architectural Entrance Vestibule Canopy + Open Heavy Steel Bulkhead Door!
  bag.add('darkSteel', box(3.25, 0.26, 2.05, 0, plinthH + doorH + 0.12, -lh.towerOuterRBottom - 0.68, 0, 0, 0, '#273039', 0.02));
  // Recessed warm architectural soffit LED strip under the cantilevered entrance canopy
  const entrySoffitLed = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 0.04, 0.14),
    new THREE.MeshBasicMaterial({ color: '#ffd596', toneMapped: false })
  );
  entrySoffitLed.position.set(0, plinthH + doorH - 0.02, -lh.towerOuterRBottom - 1.15);
  group.add(entrySoffitLed);
  // Diagonal steel tension rods supporting the cantilevered entrance rain canopy
  for (const sx of [-1.42, 1.42]) {
    bag.add('darkSteel', box(0.24, doorH + 0.14, 1.45, sx, plinthH + doorH * 0.5, -lh.towerOuterRBottom - 0.35, 0, 0, 0, '#2a333c', 0.02));
    bag.add('darkSteel', strut(
      new THREE.Vector3(sx, plinthH + doorH + 1.45, -lh.towerOuterRBottom + 0.05),
      new THREE.Vector3(sx, plinthH + doorH + 0.20, -lh.towerOuterRBottom - 1.55),
      0.028, '#4c5966', 5
    ));
  }
  // Heavy marine steel bulkhead door swung open against the west jamb (complete with brass porthole & wheel latch!)
  const bulkheadDoor = new THREE.Group();
  bulkheadDoor.position.set(-1.30, plinthH, -lh.towerOuterRBottom - 0.30);
  bulkheadDoor.rotation.y = -1.32;
  group.add(bulkheadDoor);
  const doorSlab = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.55, 0.12), localMats.darkSteel);
  doorSlab.position.set(0.59, 1.28, 0);
  bulkheadDoor.add(doorSlab);
  const doorBrassMat = new THREE.MeshStandardMaterial({ color: '#cfa157', metalness: 0.84, roughness: 0.25 });
  const doorPortholeRim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.032, 8, 20), doorBrassMat);
  doorPortholeRim.position.set(0.59, 1.72, 0.06);
  bulkheadDoor.add(doorPortholeRim);
  const doorPortholeGlass = new THREE.Mesh(
    new THREE.CircleGeometry(0.20, 16),
    new THREE.MeshBasicMaterial({ color: '#ffd99c', toneMapped: false })
  );
  doorPortholeGlass.position.set(0.59, 1.72, 0.055);
  bulkheadDoor.add(doorPortholeGlass);
  const doorWheel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.018, 6, 16), doorBrassMat);
  doorWheel.position.set(0.95, 1.15, 0.10);
  bulkheadDoor.add(doorWheel);

  // Warm architectural doorway entrance downlight
  const doorLight = new THREE.PointLight('#ffbd72', 16, 15, 1.8);
  doorLight.position.set(0, plinthH + doorH - 0.3, -lh.towerOuterRBottom - 0.72);
  group.add(doorLight);

  // Upper hollow tapered cylindrical tower shaft (y = plinthH + doorH .. plinthH + towerH)
  const upperH = towerH - doorH;
  const outerShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(lh.towerOuterRTop, lowerTaperR, upperH, 32, 1, true),
    localMats.concrete
  );
  outerShaft.position.y = plinthH + doorH + upperH * 0.5;
  group.add(outerShaft);

  // Smooth warm-concrete inner cylindrical stairwell wall (overlaps lower tier cleanly with interior steel ring trim!)
  const innerConcreteMat = localMats.concrete.clone();
  innerConcreteMat.side = THREE.BackSide;
  innerConcreteMat.color = new THREE.Color('#8e969d');
  const innerShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(lh.towerInnerR, lh.towerInnerR, upperH + 0.22, 32, 1, true),
    innerConcreteMat
  );
  innerShaft.position.y = plinthH + doorH - 0.11 + (upperH + 0.22) * 0.5;
  group.add(innerShaft);
  const seamRing = new THREE.Mesh(new THREE.TorusGeometry(lh.towerInnerR + 0.04, 0.07, 8, 36), localMats.darkSteel);
  seamRing.rotation.x = Math.PI / 2;
  seamRing.position.y = plinthH + doorH;
  group.add(seamRing);

  // Architectural horizontal titanium reveal shadow bands + 8 vertical rain-channel ribs up the exterior shaft
  for (let bIdx = 0; bIdx < 6; bIdx++) {
    const frac = (bIdx + 1) / 6;
    const by = plinthH + frac * towerH;
    const br = lh.towerOuterRBottom + (lh.towerOuterRTop - lh.towerOuterRBottom) * frac + 0.08;
    const band = new THREE.Mesh(new THREE.TorusGeometry(br, 0.10, 6, 36), localMats.darkSteel);
    band.rotation.x = Math.PI / 2;
    band.position.y = by;
    group.add(band);
  }
  for (let rIdx = 0; rIdx < 8; rIdx++) {
    const ang = (rIdx / 8) * Math.PI * 2 + Math.PI / 8;
    const pBot = new THREE.Vector3(Math.cos(ang) * (lh.towerOuterRBottom + 0.05), plinthH, Math.sin(ang) * (lh.towerOuterRBottom + 0.05));
    const pTop = new THREE.Vector3(Math.cos(ang) * (lh.towerOuterRTop + 0.05), plinthH + towerH, Math.sin(ang) * (lh.towerOuterRTop + 0.05));
    bag.add('darkSteel', strut(pBot, pTop, 0.085, '#2b343d', 6));
  }

  // 12 Deep Steel-Framed Recessed Vertical Slit Windows spiraling up the exterior shaft
  const slitGlowMat = new THREE.MeshBasicMaterial({ color: '#ffca80', toneMapped: false });
  for (let w = 0; w < 12; w++) {
    const frac = (w + 0.5) / 12;
    const wy = plinthH + 4.4 + frac * (towerH - 6.2);
    const wang = lh.stairStartAngle + frac * lh.stairTurns * Math.PI * 2;
    const wr = lh.towerOuterRBottom + (lh.towerOuterRTop - lh.towerOuterRBottom) * ((wy - plinthH) / towerH) + 0.04;
    const winGrp = new THREE.Group();
    winGrp.position.set(Math.cos(wang) * wr, wy, Math.sin(wang) * wr);
    winGrp.rotation.y = -wang;
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.10, 0.56), localMats.darkSteel);
    frameTop.position.set(0.05, 1.02, 0);
    const frameBot = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.10, 0.58), localMats.darkSteel);
    frameBot.position.set(0.06, -1.02, 0);
    const jambL = new THREE.Mesh(new THREE.BoxGeometry(0.26, 2.08, 0.08), localMats.darkSteel);
    jambL.position.set(0.04, 0, -0.25);
    const jambR = new THREE.Mesh(new THREE.BoxGeometry(0.26, 2.08, 0.08), localMats.darkSteel);
    jambR.position.set(0.04, 0, 0.25);
    const mullMid = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.045, 0.46), localMats.darkSteel);
    mullMid.position.set(0.06, 0.18, 0);
    const slit = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.92, 0.42), slitGlowMat);
    winGrp.add(frameTop, frameBot, jambL, jambR, mullMid, slit);
    group.add(winGrp);
  }

  // D) Interior Central Steel Core Column (terminates as a Jumpable 360° Panoramic Central Viewing Dais!)
  //    + Full 3.659-Turn Walkable Spiral Steel-and-Oak Staircase (shifted right of doorway!)
  const galY = lh.galleryY - lh.baseY; // 24.2 m local
  const pedTopLocal = (lh.pedestalTopY || lh.galleryY + 0.88) - lh.baseY; // galY + 0.88
  const coreTotalH = towerH + (pedTopLocal - galY) - 0.04;
  const coreMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(lh.coreR, lh.coreR, coreTotalH, 24),
    localMats.darkSteel
  );
  coreMesh.position.y = plinthH + coreTotalH * 0.5;
  group.add(coreMesh);

  // Subtle vertical warm LED architectural accent stripes running up the central core (stops below gallery pedestal)
  for (let s = 0; s < 4; s++) {
    const ang = (s / 4) * Math.PI * 2;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, towerH - 0.6, 0.06), slitGlowMat);
    strip.position.set(Math.cos(ang) * (lh.coreR + 0.02), plinthH + towerH * 0.5, Math.sin(ang) * (lh.coreR + 0.02));
    strip.rotation.y = -ang;
    group.add(strip);
  }

  // Wide sleek circular oiled-oak + brushed-steel jumpable panoramic dais cap atop the central core (top at galY + 0.88)
  const capRing = new THREE.Mesh(new THREE.CylinderGeometry(lh.coreR + 0.20, lh.coreR + 0.12, 0.08, 32), localMats.warmOak);
  capRing.position.y = pedTopLocal - 0.04;
  group.add(capRing);
  const capTrim = new THREE.Mesh(new THREE.TorusGeometry(lh.coreR + 0.20, 0.028, 8, 36), localMats.darkSteel);
  capTrim.rotation.x = Math.PI / 2;
  capTrim.position.y = pedTopLocal - 0.04;
  group.add(capTrim);

  const totalSteps = 132;
  const totalAngle = lh.stairTurns * Math.PI * 2;
  const rMidStair = (lh.stairMinR + lh.stairMaxR) * 0.5;
  const treadW = lh.stairMaxR - lh.stairMinR + 0.06;
  let prevOuterRail = null;
  let prevInnerRail = null;

  for (let i = 0; i <= totalSteps; i++) {
    const frac = i / totalSteps;
    const ang = lh.stairStartAngle + frac * totalAngle;
    const sy = plinthH + frac * towerH;

    // Cantilevered oiled-oak stair tread + steel underside spine bracket
    const tx = Math.cos(ang) * rMidStair;
    const tz = Math.sin(ang) * rMidStair;
    bag.add('warmOak', box(treadW, 0.075, 0.44, tx, sy - 0.038, tz, 0, -ang, 0, '#a37b52', 0.05));
    bag.add('darkSteel', box(treadW - 0.2, 0.08, 0.14, tx, sy - 0.11, tz, 0, -ang, 0, '#2a333c', 0.02));

    // Inner core handrail (clean continuous spiral from step 0 to top landing)
    const curInner = new THREE.Vector3(Math.cos(ang) * (lh.stairMinR + 0.06), sy + 0.96, Math.sin(ang) * (lh.stairMinR + 0.06));
    if (prevInnerRail) {
      bag.add('darkSteel', strut(prevInnerRail, curInner, 0.028, '#53606c', 5));
    }
    if (i % 4 === 0 || i === totalSteps) {
      bag.add('darkSteel', box(0.04, 0.98, 0.04, curInner.x, sy + 0.48, curInner.z, 0, 0, 0, '#36414c', 0.02));
    }
    prevInnerRail = curInner;

    // Outer wall-mounted brushed-steel handrail: begins cleanly at step 3 (well rotated past the North doorway!)
    // and anchors horizontally into the outer concrete wall — ZERO awkward posts blocking the entrance!
    if (i >= 3) {
      const curOuter = new THREE.Vector3(Math.cos(ang) * (lh.stairMaxR - 0.08), sy + 0.96, Math.sin(ang) * (lh.stairMaxR - 0.08));
      if (prevOuterRail) {
        bag.add('darkSteel', strut(prevOuterRail, curOuter, 0.028, '#53606c', 5));
      }
      if (i % 5 === 3 || i === totalSteps) {
        const wallPt = new THREE.Vector3(Math.cos(ang) * (lh.towerInnerR + 0.02), sy + 0.96, Math.sin(ang) * (lh.towerInnerR + 0.02));
        bag.add('darkSteel', strut(curOuter, wallPt, 0.022, '#3a4550', 5));
      }
      prevOuterRail = curOuter;
    }
  }

  // Interior stairwell warm lights (bottom, lower-mid, upper-mid, top landing) so climbing is well-lit & atmospheric
  for (const hOff of [2.8, 9.2, 16.0, 21.8]) {
    const sl = new THREE.PointLight('#ffbd76', 14, 15, 1.7);
    sl.position.set(2.3 * Math.cos(hOff * 0.8), plinthH + hOff, 2.3 * Math.sin(hOff * 0.8));
    group.add(sl);
  }

  // E) Top Panoramic Glass Observatory Floor (WITH WIDE 143° OPEN SKYLIGHT STAIRWELL ATRIUM!)
  //    Provides 2.18 m true clear headroom beneath the concrete slab lip — ZERO ceiling clipping!
  const endAngleRaw = lh.stairStartAngle + totalAngle;
  const cutEnd = Math.atan2(Math.sin(endAngleRaw), Math.cos(endAngleRaw)); // ~+3.05 rad (West arrival)
  const cutSpan = lh.stairCutoutSpan || 2.50; // ~143° sweeping stairwell atrium opening!
  const cutStart = cutEnd - cutSpan;

  // Helper: map world XZ angle -> 2D Shape (sx, sy) for ExtrudeGeometry rotated -PI/2 around X
  // Under rotateX(-PI/2): (sx, sy, sz) -> (sx, sz, -sy), so sx = r*cos(a), sy = -r*sin(a).
  const shapePt = (r, a) => [Math.cos(a) * r, -Math.sin(a) * r];

  // 1) Single Seamless Thick Architectural Concrete Observatory Floor Slab (top at y = galY, thick = 0.32 m)
  const floorOuterR = lh.catwalkInnerR + 0.08;
  const floorShape = new THREE.Shape();
  const fSegs = 48;
  for (let i = 0; i <= fSegs; i++) {
    const a = (i / fSegs) * Math.PI * 2;
    const [sx, sy2] = shapePt(floorOuterR, a);
    if (i === 0) floorShape.moveTo(sx, sy2);
    else floorShape.lineTo(sx, sy2);
  }
  // True through-going 143° annular stairwell atrium opening!
  const holeRIn = lh.coreR;
  const holeROut = lh.towerInnerR - 0.02;
  const stairHole = new THREE.Path();
  const hSegs = 28;
  for (let i = 0; i <= hSegs; i++) {
    const a = cutStart + (i / hSegs) * (cutEnd - 0.02 - cutStart);
    const [sx, sy2] = shapePt(holeROut, a);
    if (i === 0) stairHole.moveTo(sx, sy2);
    else stairHole.lineTo(sx, sy2);
  }
  for (let i = hSegs; i >= 0; i--) {
    const a = cutStart + (i / hSegs) * (cutEnd - 0.02 - cutStart);
    const [sx, sy2] = shapePt(holeRIn, a);
    stairHole.lineTo(sx, sy2);
  }
  stairHole.closePath();
  floorShape.holes.push(stairHole);

  const galleryFloorGeo = new THREE.ExtrudeGeometry(floorShape, {
    depth: 0.32,
    bevelEnabled: false,
    curveSegments: 28,
  });
  galleryFloorGeo.rotateX(-Math.PI / 2);
  // Normalize UVs so the architectural concrete formwork grid tiles crisply without stretching!
  const gfPos = galleryFloorGeo.attributes.position;
  const gfUv = galleryFloorGeo.attributes.uv;
  for (let i = 0; i < gfPos.count; i++) {
    gfUv.setXY(i, gfPos.getX(i) * 0.22, gfPos.getZ(i) * 0.22);
  }
  gfUv.needsUpdate = true;
  const galleryFloorMesh = new THREE.Mesh(galleryFloorGeo, localMats.concrete);
  galleryFloorMesh.position.y = galY - 0.32;
  galleryFloorMesh.receiveShadow = true;
  group.add(galleryFloorMesh);

  // Sleek brushed-steel stairwell cutout rim trim + waist-high safety balustrade guarding the open stairwell drop!
  // Leaves the top arrival edge (angle = cutEnd) completely open so you step straight onto the observatory floor!
  const railH = 0.98;
  const guardSegs = 24;
  for (let i = 0; i < guardSegs; i++) {
    const a0 = cutStart + (i / guardSegs) * (cutEnd - 0.04 - cutStart);
    const a1 = cutStart + ((i + 1) / guardSegs) * (cutEnd - 0.04 - cutStart);
    const rG = holeROut + 0.05;
    const p0 = new THREE.Vector3(Math.cos(a0) * rG, galY + railH, Math.sin(a0) * rG);
    const p1 = new THREE.Vector3(Math.cos(a1) * rG, galY + railH, Math.sin(a1) * rG);
    bag.add('darkSteel', strut(p0, p1, 0.028, '#53606c', 6));
    bag.add('darkSteel', strut(p0.clone().setY(galY + 0.50), p1.clone().setY(galY + 0.50), 0.014, '#43505c', 5));
    // Flush floor-edge steel kickplate
    bag.add('darkSteel', strut(p0.clone().setY(galY + 0.04), p1.clone().setY(galY + 0.04), 0.028, '#2b343d', 5));
    if (i % 3 === 0 || i === guardSegs - 1) {
      bag.add('darkSteel', box(0.04, railH, 0.04, p0.x, galY + railH * 0.5, p0.z, 0, 0, 0, '#36414c', 0.02));
    }
  }
  // Radial guardrail closing off the steep drop side (angle = cutStart) from central core to outer stairwell rim
  const rDropIn = new THREE.Vector3(Math.cos(cutStart) * (holeRIn + 0.04), galY + railH, Math.sin(cutStart) * (holeRIn + 0.04));
  const rDropOut = new THREE.Vector3(Math.cos(cutStart) * (holeROut + 0.05), galY + railH, Math.sin(cutStart) * (holeROut + 0.05));
  bag.add('darkSteel', strut(rDropIn, rDropOut, 0.030, '#53606c', 6));
  bag.add('darkSteel', strut(rDropIn.clone().setY(galY + 0.50), rDropOut.clone().setY(galY + 0.50), 0.015, '#43505c', 5));
  bag.add('darkSteel', strut(rDropIn.clone().setY(galY + 0.04), rDropOut.clone().setY(galY + 0.04), 0.030, '#2b343d', 5));
  for (const frac of [0.02, 0.5, 0.98]) {
    const pt = rDropIn.clone().lerp(rDropOut, frac);
    bag.add('darkSteel', box(0.042, railH, 0.042, pt.x, galY + railH * 0.5, pt.z, 0, 0, 0, '#36414c', 0.02));
  }

  // 2) True Hollow Annular Exterior 360° Catwalk Deck (ZERO solid cap across the interior shaft!)
  const catShape = new THREE.Shape();
  for (let i = 0; i <= fSegs; i++) {
    const a = (i / fSegs) * Math.PI * 2;
    const [sx, sy2] = shapePt(lh.catwalkOuterR + 0.08, a);
    if (i === 0) catShape.moveTo(sx, sy2);
    else catShape.lineTo(sx, sy2);
  }
  const catHole = new THREE.Path();
  for (let i = 0; i <= fSegs; i++) {
    const a = (i / fSegs) * Math.PI * 2;
    const [sx, sy2] = shapePt(lh.catwalkInnerR - 0.06, a);
    if (i === 0) catHole.moveTo(sx, sy2);
    else catHole.lineTo(sx, sy2);
  }
  catShape.holes.push(catHole);
  const catwalkGeo = new THREE.ExtrudeGeometry(catShape, { depth: 0.46, bevelEnabled: false });
  catwalkGeo.rotateX(-Math.PI / 2);
  const cwPos = catwalkGeo.attributes.position;
  const cwUv = catwalkGeo.attributes.uv;
  for (let i = 0; i < cwPos.count; i++) {
    cwUv.setXY(i, cwPos.getX(i) * 0.22, cwPos.getZ(i) * 0.22);
  }
  cwUv.needsUpdate = true;
  const catwalkSlab = new THREE.Mesh(catwalkGeo, localMats.concrete);
  catwalkSlab.position.y = galY - 0.52; // top surface at galY - 0.06 (near-flush seamless step onto wide 2.1m balcony!)
  catwalkSlab.receiveShadow = true;
  group.add(catwalkSlab);

  // Dark-steel architectural fascia ring framing the spacious exterior balcony perimeter cleanly
  const catwalkFascia = new THREE.Mesh(
    new THREE.TorusGeometry(lh.catwalkOuterR + 0.08, 0.075, 8, 56),
    localMats.darkSteel
  );
  catwalkFascia.rotation.x = Math.PI / 2;
  catwalkFascia.position.y = galY - 0.09;
  group.add(catwalkFascia);

  // 16 Heavy Structural Dark-Steel Cantilever Corbel Brackets supporting the spacious 6.35 m exterior storm balcony
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    const pIn = new THREE.Vector3(Math.cos(ang) * (lh.towerOuterRTop - 0.12), galY - 2.45, Math.sin(ang) * (lh.towerOuterRTop - 0.12));
    const pOut = new THREE.Vector3(Math.cos(ang) * (lh.catwalkOuterR - 0.12), galY - 0.34, Math.sin(ang) * (lh.catwalkOuterR - 0.12));
    bag.add('darkSteel', strut(pIn, pOut, 0.115, '#2b343d', 6));
  }

  // 360° Spacious Exterior Balcony Slim Brushed-Steel Cable Railing (unobstructed sea & mountain vistas!)
  const cwSegs = 44;
  const cwR = lh.catwalkOuterR - 0.08;
  const cwBaseY = galY - 0.06;
  for (let i = 0; i < cwSegs; i++) {
    const a0 = (i / cwSegs) * Math.PI * 2;
    const a1 = ((i + 1) / cwSegs) * Math.PI * 2;
    const p0 = new THREE.Vector3(Math.cos(a0) * cwR, cwBaseY + 1.04, Math.sin(a0) * cwR);
    const p1 = new THREE.Vector3(Math.cos(a1) * cwR, cwBaseY + 1.04, Math.sin(a1) * cwR);
    bag.add('darkSteel', strut(p0, p1, 0.030, '#4c5966', 6));
    bag.add('darkSteel', strut(p0.clone().setY(cwBaseY + 0.58), p1.clone().setY(cwBaseY + 0.58), 0.013, '#404c58', 5));
    bag.add('darkSteel', strut(p0.clone().setY(cwBaseY + 0.28), p1.clone().setY(cwBaseY + 0.28), 0.013, '#404c58', 5));
    if (i % 4 === 0) {
      bag.add('darkSteel', box(0.048, 1.06, 0.048, p0.x, cwBaseY + 0.53, p0.z, 0, 0, 0, '#323c46', 0.02));
    }
  }

  // 2 Cozy Exterior Storm-Balcony Oiled-Oak Benches (East Ocean View & West Craggy Mountain View) w/ subtle warm step glow!
  const benchGlowMat = new THREE.MeshBasicMaterial({ color: '#ffcb85', toneMapped: false });
  for (const bSpec of [
    { ang: 0.28, r: 5.42 },             // East ocean & two-islands vista
    { ang: Math.PI - 0.22, r: 5.42 },   // West jagged mountain peaks vista
  ]) {
    const bx = Math.cos(bSpec.ang) * bSpec.r;
    const bz = Math.sin(bSpec.ang) * bSpec.r;
    const bGrp = new THREE.Group();
    bGrp.position.set(bx, cwBaseY, bz);
    // Rotate so bench faces radially OUTWARD toward the railing & vista (+local X faces outward)
    bGrp.rotation.y = -bSpec.ang;
    for (let s = 0; s < 5; s++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.045, 1.85), localMats.warmOak);
      slat.position.set(-0.20 + s * 0.10, 0.46, 0);
      bGrp.add(slat);
    }
    // Slight inward-leaning backrest on the glass-wall side (-local X) so you sit facing outward into the storm!
    for (let br = 0; br < 3; br++) {
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.09, 1.80), localMats.warmOak);
      back.position.set(-0.28 - br * 0.032, 0.65 + br * 0.125, 0);
      back.rotation.z = 0.20;
      bGrp.add(back);
    }
    for (const lz of [-0.72, 0.72]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.45, 0.068), localMats.darkSteel);
      leg.position.set(0, 0.225, lz);
      bGrp.add(leg);
    }
    // Subtle warm under-seat marine LED strip so exterior benches glow invitingly in the rain night
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 1.42), benchGlowMat);
    led.position.set(0.18, 0.42, 0);
    bGrp.add(led);
    group.add(bGrp);
  }

  // F) Level 1 (y = 114.2..118.4 m): Glare-Free Panoramic Rain-Viewing Glass Observatory!
  //    Uses crystal-clear custom GLSL rain-beaded glass with animated falling raindrops
  //    & glistening vertical rivulets, leaving ONLY the North door open to the 360° catwalk
  //    so looking East out over the two islands passes straight through crystal rain glass!
  const glassH = 4.2;
  const glassR = lh.catwalkInnerR - 0.04;
  const { material: rainGlassMat, uniforms: rainGlassUniforms } = createLighthouseGlassMaterial();
  const glassSegs = 12;
  const mullionShift = Math.PI / glassSegs; // centers a wide unobstructed panoramic glass bay dead-East (angle = 0)!
  for (let i = 0; i < glassSegs; i++) {
    const a0 = (i / glassSegs) * Math.PI * 2 - mullionShift;
    const a1 = ((i + 1) / glassSegs) * Math.PI * 2 - mullionShift;
    const am = (a0 + a1) * 0.5;
    // Sleek dark-steel vertical curtain-wall mullion
    bag.add('darkSteel', box(0.085, glassH, 0.085, Math.cos(a0) * glassR, galY + glassH * 0.5, Math.sin(a0) * glassR, 0, -a0, 0, '#2a333c', 0.02));

    // Keep North doorway bay (am ≈ -PI/2) wide open with a warm doorway threshold light so stepping out onto the 360° balcony is obvious!
    let diffN = am - Math.PI * 1.5;
    while (diffN > Math.PI) diffN -= Math.PI * 2;
    while (diffN < -Math.PI) diffN += Math.PI * 2;
    if (Math.abs(diffN) < 0.34) continue;

    const paneW = (Math.PI * 2 / glassSegs) * glassR;
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(paneW, glassH - 0.08), rainGlassMat);
    pane.position.set(Math.cos(am) * glassR, galY + glassH * 0.5, Math.sin(am) * glassR);
    pane.rotation.y = -am + Math.PI * 0.5;
    pane.renderOrder = 3;
    group.add(pane);
  }
  // Warm inviting North balcony doorway threshold & soffit marker strip so you instantly spot the exit onto the outer deck!
  const doorThreshold = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.035, 0.14), benchGlowMat);
  doorThreshold.position.set(0, galY + 0.01, -glassR - 0.06);
  group.add(doorThreshold);
  const doorHeaderLed = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.045, 0.10), benchGlowMat);
  doorHeaderLed.position.set(0, galY + glassH - 0.14, -glassR - 0.04);
  group.add(doorHeaderLed);

  // Commercial-Grade Slatted Oiled-Oak Panoramic Rain-Viewing Bench + Thick Dark Wool Cushion + Steaming Ceramic Mug!
  for (let s = 0; s < 5; s++) {
    bag.add('warmOak', box(0.085, 0.045, 1.72, 3.16 + s * 0.10, galY + 0.45, 0.0, 0, 0, 0, '#a37b52', 0.05));
  }
  for (let b = 0; b < 3; b++) {
    bag.add('warmOak', box(0.04, 0.09, 1.66, 3.06 - b * 0.03, galY + 0.64 + b * 0.12, 0.0, 0, 0, 0.18, '#966d46', 0.04));
  }
  bag.add('darkSteel', box(0.46, 0.44, 0.065, 3.36, galY + 0.22, -0.64, 0, 0, 0, '#2e3740', 0.02));
  bag.add('darkSteel', box(0.46, 0.44, 0.065, 3.36, galY + 0.22, 0.64, 0, 0, 0, '#2e3740', 0.02));
  const benchCushion = new THREE.Mesh(
    new THREE.BoxGeometry(0.44, 0.065, 1.38),
    new THREE.MeshStandardMaterial({ color: '#3b4248', roughness: 0.92 })
  );
  benchCushion.position.set(3.38, galY + 0.50, -0.08);
  group.add(benchCushion);
  const obsMug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.048, 0.044, 0.10, 12),
    new THREE.MeshStandardMaterial({ color: '#d4cfc4', roughness: 0.32, metalness: 0.08 })
  );
  obsMug.position.set(3.38, galY + 0.52, 0.72);
  group.add(obsMug);

  // Soft glare-free warm floor/lounge glow inside the rain-viewing observatory (ZERO harsh beacon glare!)
  const galleryLight = new THREE.PointLight('#ffbd76', 8.5, 14, 1.8);
  galleryLight.position.set(1.8, galY + 1.6, -1.6);
  group.add(galleryLight);

  // Solid Architectural Concrete-and-Steel Ceiling Deck + Radial Oiled-Oak Acoustic Ceiling Slats!
  // Eave overhangs inner half of outer balcony (+1.18 m past glass) while leaving outer edge open to storm rain!
  const sepY = galY + glassH; // 28.4 local (= 118.4 m world)
  const sepEaveR = lh.catwalkInnerR + 1.18;
  const sepSlab = new THREE.Mesh(
    new THREE.CylinderGeometry(sepEaveR, lh.catwalkInnerR + 0.42, 0.62, 40),
    localMats.concrete
  );
  sepSlab.position.y = sepY + 0.31;
  group.add(sepSlab);
  for (let r = 0; r < 24; r++) {
    const a = (r / 24) * Math.PI * 2;
    const rMid = (lh.coreR * 0.4 + lh.catwalkInnerR - 0.15) * 0.5;
    const len = lh.catwalkInnerR - 0.15 - lh.coreR * 0.4;
    bag.add('warmOak', box(len, 0.11, 0.055, Math.cos(a) * rMid, sepY - 0.06, Math.sin(a) * rMid, 0, -a, 0, '#8d6642', 0.05));
  }
  const sepTrim = new THREE.Mesh(new THREE.TorusGeometry(sepEaveR - 0.02, 0.11, 8, 44), localMats.darkSteel);
  sepTrim.rotation.x = Math.PI / 2;
  sepTrim.position.y = sepY + 0.62;
  group.add(sepTrim);

  // G) Architectural Upper Service Drum (+3.4 m elevation!) + Service Maintenance Gallery + High Beacon Room!
  const drumH = 3.40;
  const drumBaseY = sepY + 0.62; // 29.02 local
  const drumR = 3.42;
  const serviceDrum = new THREE.Mesh(
    new THREE.CylinderGeometry(drumR - 0.12, drumR + 0.08, drumH, 32),
    localMats.concrete
  );
  serviceDrum.position.y = drumBaseY + drumH * 0.5;
  group.add(serviceDrum);
  for (const frac of [0.35, 0.72, 1.0]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(drumR + 0.02, 0.075, 8, 36), localMats.darkSteel);
    band.rotation.x = Math.PI / 2;
    band.position.y = drumBaseY + frac * drumH;
    group.add(band);
  }
  const beaconFloorY = drumBaseY + drumH; // 32.42 local (= 122.42 m world!)
  const upperGalR = drumR + 0.68;
  const upperWalk = new THREE.Mesh(
    new THREE.CylinderGeometry(upperGalR, drumR + 0.05, 0.34, 32),
    localMats.darkSteel
  );
  upperWalk.position.y = beaconFloorY - 0.17;
  group.add(upperWalk);
  const upRailRing1 = new THREE.Mesh(new THREE.TorusGeometry(upperGalR - 0.05, 0.028, 6, 36), localMats.darkSteel);
  upRailRing1.rotation.x = Math.PI / 2;
  upRailRing1.position.y = beaconFloorY + 0.96;
  group.add(upRailRing1);
  const upRailRing2 = new THREE.Mesh(new THREE.TorusGeometry(upperGalR - 0.05, 0.018, 6, 36), localMats.darkSteel);
  upRailRing2.rotation.x = Math.PI / 2;
  upRailRing2.position.y = beaconFloorY + 0.50;
  group.add(upRailRing2);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    bag.add('darkSteel', box(0.04, 0.98, 0.04, Math.cos(a) * (upperGalR - 0.05), beaconFloorY + 0.48, Math.sin(a) * (upperGalR - 0.05), 0, -a, 0, '#36424d', 0.02));
  }

  const beaconH = 3.85;
  const beaconR = 3.05;
  const beaconGlassMat = makeLanternGlassMaterial();
  const beaconGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(beaconR, beaconR, beaconH, 24, 1, true),
    beaconGlassMat
  );
  beaconGlass.position.y = beaconFloorY + beaconH * 0.5;
  group.add(beaconGlass);
  // 12 diagonal helical steel astragal ribs framing the upper beacon glass drum (classic maritime lighthouse detail!)
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2;
    const a1 = a0 + 0.34;
    bag.add('darkSteel', strut(
      new THREE.Vector3(Math.cos(a0) * beaconR, beaconFloorY, Math.sin(a0) * beaconR),
      new THREE.Vector3(Math.cos(a1) * beaconR, beaconFloorY + beaconH, Math.sin(a1) * beaconR),
      0.038, '#2b353f', 5
    ));
    bag.add('darkSteel', strut(
      new THREE.Vector3(Math.cos(a1) * beaconR, beaconFloorY, Math.sin(a1) * beaconR),
      new THREE.Vector3(Math.cos(a0) * beaconR, beaconFloorY + beaconH, Math.sin(a0) * beaconR),
      0.038, '#2b353f', 5
    ));
  }

  // Standing-Seam Dark-Zinc Ribbed Cupola Dome + Bronze Ventilator Ball + Lightning Spire + Aviation Beacon!
  const roofY = beaconFloorY + beaconH;
  const roofEave = new THREE.Mesh(
    new THREE.CylinderGeometry(3.25, 3.85, 0.36, 32),
    localMats.darkSteel
  );
  roofEave.position.y = roofY + 0.18;
  group.add(roofEave);
  const cupolaDome = new THREE.Mesh(
    new THREE.SphereGeometry(3.22, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
    localMats.darkSteel
  );
  cupolaDome.scale.set(1, 0.72, 1);
  cupolaDome.position.y = roofY + 0.32;
  group.add(cupolaDome);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    bag.add('darkSteel', strut(
      new THREE.Vector3(Math.cos(a) * 3.22, roofY + 0.36, Math.sin(a) * 3.22),
      new THREE.Vector3(Math.cos(a) * 0.42, roofY + 2.55, Math.sin(a) * 0.42),
      0.035, '#465461', 5
    ));
  }
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#d4a65a',
    metalness: 0.86,
    roughness: 0.22,
  });
  const ventBall = new THREE.Mesh(new THREE.SphereGeometry(0.46, 16, 12), brassMat);
  ventBall.position.y = roofY + 2.82;
  group.add(ventBall);
  bag.add('darkSteel', cylinder(0.025, 0.08, 2.75, 8, 0, roofY + 4.45, 0, 0, 0, 0, '#5a6672', 0.02));
  const topBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 10, 8),
    new THREE.MeshBasicMaterial({ color: '#ff4230', toneMapped: false })
  );
  topBeacon.position.set(0, roofY + 5.95, 0);
  group.add(topBeacon);

  // Rotating Multi-Ring Brass & Prismatic Fresnel Optical Assembly + HIGH SINGLE Volumetric Storm-Mist Beam!
  const fresnelRig = new THREE.Group();
  fresnelRig.position.set(0, beaconFloorY + beaconH * 0.54, 0);
  group.add(fresnelRig);

  const opticPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 1.05, 1.15, 18), localMats.darkSteel);
  opticPedestal.position.y = -1.42;
  fresnelRig.add(opticPedestal);

  const opticCoreMat = new THREE.MeshBasicMaterial({ color: '#fff4d6', toneMapped: false });
  const opticCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.70, 0.70, 1.55, 20),
    opticCoreMat
  );
  fresnelRig.add(opticCore);

  for (const ry of [-0.72, -0.44, -0.18, 0.18, 0.44, 0.72]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.90, 0.038, 8, 28), brassMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = ry;
    fresnelRig.add(ring);
  }
  for (let st = 0; st < 6; st++) {
    const a = (st / 6) * Math.PI * 2;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 1.62, 6), brassMat);
    post.position.set(Math.cos(a) * 0.90, 0, Math.sin(a) * 0.90);
    fresnelRig.add(post);
  }
  for (const [br, bt] of [[0.62, 0.052], [0.40, 0.038], [0.20, 0.028]]) {
    const bull = new THREE.Mesh(new THREE.TorusGeometry(br, bt, 8, 24), brassMat);
    bull.rotation.y = Math.PI / 2;
    bull.position.x = 0.92;
    fresnelRig.add(bull);
  }
  const backShield = new THREE.Mesh(
    new THREE.CylinderGeometry(0.94, 0.94, 1.68, 16, 1, true, Math.PI * 0.45, Math.PI * 1.1),
    localMats.darkSteel
  );
  fresnelRig.add(backShield);

  const opticHaloMat = new THREE.SpriteMaterial({
    map: textures.softGlowMap,
    color: '#ffdf9e',
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const opticHalo = new THREE.Sprite(opticHaloMat);
  opticHalo.scale.set(14, 14, 1);
  fresnelRig.add(opticHalo);

  // Broad atmospheric rain-mist corona wrapping the upper lantern glass drum (multiple-scattering glow in storm!)
  const rainCoronaMat = new THREE.SpriteMaterial({
    map: textures.softGlowMap,
    color: '#c7d5dc',
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const rainCorona = new THREE.Sprite(rainCoronaMat);
  rainCorona.scale.set(36, 32, 1);
  fresnelRig.add(rainCorona);

  // SINGLE Physically-Raymarched Volumetric Storm-Rain Light Frustum (replaces flat crossed sheets!)
  // Wide 16.1 deg half-angle frustum (rNear=1.10m -> rFar=76m over 260m) encloses both collimated core & rain halo.
  const beamMat = makeVolumetricBeamMaterial();
  const beamLen = 260;
  const beamRNear = 1.10;
  const beamRFar = 76.0;
  const beamVolGeo = new THREE.CylinderGeometry(beamRFar, beamRNear, beamLen, 32, 1, false);
  beamVolGeo.rotateZ(-Math.PI / 2); // +Y (rFar) -> +X, -Y (rNear) -> -X
  beamVolGeo.translate(beamLen * 0.5, 0, 0); // local x in [0, 250]

  const beamSingle = new THREE.Group();
  beamSingle.position.set(1.05, 0, 0);
  beamSingle.rotation.z = 0.025;
  const beamVolMesh = new THREE.Mesh(beamVolGeo, beamMat);
  beamVolMesh.name = 'lighthouse-volumetric-rain-beam';
  beamVolMesh.frustumCulled = false; // Bounding frustum is large & rotates dynamically
  beamVolMesh.renderOrder = 6;
  beamSingle.add(beamVolMesh);
  fresnelRig.add(beamSingle);

  // Reuse pre-allocated hardware SpotLight when provided so lazy-loading headland triggers ZERO shader recompiles!
  // Widened, ultra-soft penumbra (0.95) casts a realistic diffused rain-beam wash across wet trees & cliff peaks.
  const sweepSpot = externalSweepSpot || new THREE.SpotLight('#ffe2ae', 145, 340, 0.44, 0.95, 1.05);
  sweepSpot.color.set('#ffe2ae');
  sweepSpot.intensity = 145;
  sweepSpot.distance = 340;
  sweepSpot.angle = 0.44;
  sweepSpot.penumbra = 0.95;
  sweepSpot.decay = 1.05;
  sweepSpot.position.set(1.6, 0, 0);
  const sweepTarget = externalSweepSpot?.target || new THREE.Object3D();
  sweepTarget.position.set(150, -14, 0);
  fresnelRig.add(sweepSpot, sweepTarget);
  sweepSpot.target = sweepTarget;

  // Nautical Brass Compass Binnacle tucked gracefully near rim of the jumpable central viewing dais!
  const binnacle = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.20, 16), brassMat);
  binnacle.position.set(-0.78, pedTopLocal + 0.10, -0.66);
  group.add(binnacle);
  const compassDial = new THREE.Mesh(
    new THREE.CircleGeometry(0.115, 18),
    new THREE.MeshBasicMaterial({ color: '#e6d7b8', toneMapped: false })
  );
  compassDial.rotation.x = -Math.PI / 2;
  compassDial.position.set(-0.78, pedTopLocal + 0.205, -0.66);
  group.add(compassDial);

  // H) Unmistakable Interactive Marine Beacon Control Switch Box mounted cleanly on East rim of central dais!
  const switchConsole = new THREE.Group();
  switchConsole.name = 'lighthouse-beacon-switch';
  switchConsole.position.set(lh.coreR + 0.05, pedTopLocal - 0.14, 0);
  group.add(switchConsole);

  // Angled dark-steel marine control box + brushed brass faceplate
  const switchBody = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.44), localMats.darkSteel);
  switchBody.position.set(0.08, 0.08, 0);
  switchBody.rotation.z = -0.32;
  switchConsole.add(switchBody);

  const switchPlate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.19, 0.38), brassMat);
  switchPlate.position.set(0.21, 0.125, 0);
  switchPlate.rotation.z = -0.32;
  switchConsole.add(switchPlate);

  // Prominent illuminated status indicator dome (bright warm amber when ON, cool dim slate when OFF)
  const indicatorMat = new THREE.MeshBasicMaterial({ color: '#ffca68', toneMapped: false });
  const indicatorBulb = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), indicatorMat);
  indicatorBulb.position.set(0.24, 0.17, -0.10);
  switchConsole.add(indicatorBulb);
  const indicatorRing = new THREE.Mesh(new THREE.TorusGeometry(0.060, 0.012, 8, 18), brassMat);
  indicatorRing.rotation.y = Math.PI / 2;
  indicatorRing.position.set(0.23, 0.165, -0.10);
  switchConsole.add(indicatorRing);

  const indicatorHaloMat = new THREE.SpriteMaterial({
    map: textures.softGlowMap,
    color: '#ffbe55',
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const indicatorHalo = new THREE.Sprite(indicatorHaloMat);
  indicatorHalo.scale.set(0.46, 0.46, 1);
  indicatorHalo.position.set(0.28, 0.18, -0.10);
  switchConsole.add(indicatorHalo);

  // Tactile crimson-brass physical toggle lever that visibly swings up/down when pressed!
  const switchLeverPivot = new THREE.Group();
  switchLeverPivot.position.set(0.22, 0.11, 0.09);
  switchConsole.add(switchLeverPivot);
  const leverArm = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.22, 8), brassMat);
  leverArm.rotation.z = -Math.PI / 2;
  leverArm.position.x = 0.11;
  switchLeverPivot.add(leverArm);
  const leverHandle = new THREE.Mesh(
    new THREE.SphereGeometry(0.036, 10, 8),
    new THREE.MeshStandardMaterial({ color: '#c44634', roughness: 0.35, metalness: 0.22 })
  );
  leverHandle.position.x = 0.22;
  switchLeverPivot.add(leverHandle);
  switchLeverPivot.rotation.z = 0.48; // ON = lever flipped UP!

  // Architectural upward concrete wash lights around the plinth base (commercial architectural lighting!)
  for (let u = 0; u < 4; u++) {
    const ang = (u / 4) * Math.PI * 2 + Math.PI * 0.25;
    const uplight = new THREE.PointLight('#ffba72', 16, 22, 1.65);
    uplight.position.set(Math.cos(ang) * 6.5, plinthH + 2.2, Math.sin(ang) * 6.5);
    group.add(uplight);
  }

  // Dense rain drip curtain falling off the observatory roof eave rim right above the outer balcony!
  const catDripPts = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    catDripPts.push(new THREE.Vector3(
      Math.cos(a) * (sepEaveR + 0.04),
      sepY + 0.05,
      Math.sin(a) * (sepEaveR + 0.04)
    ));
  }
  const galleryDrips = new DripCurtain(catDripPts, { color: '#cde2ec', intensity: 1.12 });
  group.add(galleryDrips.object);

  bag.build({ ...materials, darkSteel: localMats.darkSteel, warmOak: localMats.warmOak }, group, { cast: false, receive: true });

  return {
    group,
    fresnelRig,
    beamMat,
    beamSingle,
    beamVolMesh,
    opticCoreMat,
    opticHalo,
    opticHaloMat,
    rainCorona,
    rainCoronaMat,
    rainGlassUniforms,
    galleryLight,
    sweepSpot,
    topBeacon,
    galleryDrips,
    switchLeverPivot,
    indicatorMat,
    indicatorHaloMat,
  };
}

// ---------------------------------------------------------------------------
// 6. Storm-Rain Camp Tent & Crackling Campfire Directly Below the Lighthouse
// ---------------------------------------------------------------------------

function buildStormTentAndCampfire(materials, textures, localMats, parent) {
  const t = HEADLAND.tent;
  const group = new THREE.Group();
  group.name = 'headland-storm-tent';
  group.position.set(t.x, t.floorY, t.z);
  parent.add(group);

  const bag = new GeometryBag();
  const halfX = (t.maxX - t.minX) * 0.5; // 2.6 m (total length 5.2 m, open East +X!)
  const halfZ = (t.maxZ - t.minZ) * 0.5; // 2.1 m (total width 4.2 m)
  const ridgeH = t.ridgeY - t.floorY; // 2.48 m
  const eaveH = t.eaveY - t.floorY; // 1.25 m

  // A) Taut Curved Expedition Rain-Fly Tent Canopy (custom mesh with wind-flutter animation!)
  const segX = 20;
  const segZ = 20;
  const flyGeo = new THREE.PlaneGeometry(halfX * 2, halfZ * 2, segX, segZ);
  flyGeo.rotateX(-Math.PI / 2);
  const fPos = flyGeo.attributes.position;
  const baseY = new Float32Array(fPos.count);
  const flutterMask = new Float32Array(fPos.count);

  for (let iz = 0; iz <= segZ; iz++) {
    const v = iz / segZ; // 0..1 across width Z (-halfZ..+halfZ)
    const uAcross = Math.abs(v * 2 - 1); // 0 at center ridge, 1 at side eaves
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX; // 0 at back (-halfX), 1 at open front storm porch (+halfX)
      const idx = iz * (segX + 1) + ix;
      // Arched expedition tunnel-ridge cross-section with taut catenary tension between arched ribs
      const arch = Math.cos(uAcross * Math.PI * 0.46);
      const ribWave = Math.abs(Math.sin(u * Math.PI * 3));
      const catenaryDip = -0.055 * ribWave * (0.25 + 0.75 * uAcross);
      // Slight proud upward flare at the front storm vestibule (+X) for sweeping vista!
      const porchLift = smoothstep(0.68, 1.0, u) * 0.16 * (1 - uAcross * 0.4);
      const y = eaveH + (ridgeH - eaveH) * Math.pow(Math.max(0, arch), 0.78) + catenaryDip + porchLift;
      fPos.setY(idx, y);
      baseY[idx] = y;
      flutterMask[idx] = ribWave * (0.35 + 0.65 * uAcross);
    }
  }
  flyGeo.computeVertexNormals();
  const flyMesh = new THREE.Mesh(flyGeo, localMats.tentFly);
  flyMesh.castShadow = false;
  flyMesh.receiveShadow = true;
  group.add(flyMesh);

  // Rear waterproof windbreak canvas wall (-X back of tent) & partial lower side storm skirts
  const backWallGeo = new THREE.PlaneGeometry(halfZ * 2, ridgeH, 12, 8);
  const bp = backWallGeo.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const bz = bp.getX(i); // maps to local Z
    const uAcross = Math.min(1, Math.abs(bz) / halfZ);
    const maxY = eaveH + (ridgeH - eaveH) * Math.pow(Math.max(0, Math.cos(uAcross * Math.PI * 0.46)), 0.78);
    const tY = (bp.getY(i) / ridgeH) + 0.5; // 0..1
    bp.setY(i, tY * maxY);
  }
  backWallGeo.computeVertexNormals();
  const backWall = new THREE.Mesh(backWallGeo, localMats.tentFly);
  backWall.rotation.y = Math.PI / 2;
  backWall.position.set(-halfX, 0, 0);
  group.add(backWall);

  // Lower side waterproof storm walls (covering back 70% of sides) + Rolled-Back Open Front Vestibule Flaps!
  for (const side of [-1, 1]) {
    const sideWall = new THREE.Mesh(
      new THREE.PlaneGeometry(halfX * 1.48, eaveH + 0.08),
      localMats.tentFly
    );
    sideWall.position.set(-halfX * 0.26, eaveH * 0.5, side * halfZ);
    group.add(sideWall);

    // Rolled-up folded canvas storm-door flaps strapped neatly to the front arch posts with brass toggle loops
    const rolledFlap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.13, eaveH + 0.35, 10),
      localMats.tentFly
    );
    rolledFlap.position.set(halfX - 0.08, eaveH * 0.56, side * (halfZ - 0.12));
    rolledFlap.rotation.x = side * 0.12;
    group.add(rolledFlap);
    for (const ty of [0.35, 0.85, 1.25]) {
      bag.add('rope', cylinder(0.125, 0.125, 0.032, 10, halfX - 0.08, ty, side * (halfZ - 0.12), 0, 0, 0, '#9c7848', 0.04));
    }
  }

  // B) 4 Arched Segmented Anodized-Aluminum Expedition Tent Poles, Ridge Hubs, Guy-Lines & Steel Stakes
  const hubMat = new THREE.MeshStandardMaterial({ color: '#b58b4e', metalness: 0.72, roughness: 0.32 });
  for (let r = 0; r < 4; r++) {
    const rx = -halfX + (r / 3) * (halfX * 2);
    const archPts = [];
    for (let k = 0; k <= 18; k++) {
      const f = k / 18;
      const z = -halfZ + f * halfZ * 2;
      const ua = Math.abs(f * 2 - 1);
      const y = eaveH + (ridgeH - eaveH) * Math.pow(Math.max(0, Math.cos(ua * Math.PI * 0.46)), 0.78) - 0.025;
      archPts.push(new THREE.Vector3(rx, y, z));
    }
    const archCurve = new THREE.CatmullRomCurve3(archPts);
    const pole = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 24, 0.034, 7, false), localMats.darkSteel);
    group.add(pole);

    // Anodized brass-alloy ridge connector hub at top of each arch rib
    const ridgeHub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.12, 8), hubMat);
    ridgeHub.rotation.z = Math.PI / 2;
    ridgeHub.position.set(rx, ridgeH - 0.02, 0);
    group.add(ridgeHub);

    // Side vertical support poles, reinforced brass eave grommets & taut diagonal guy-lines staked into wet soil!
    for (const side of [-1, 1]) {
      bag.add('darkSteel', cylinder(0.026, 0.028, eaveH + 0.14, 6, rx, eaveH * 0.5, side * halfZ, 0, 0, 0, '#3a4550', 0.02));
      const eavePt = new THREE.Vector3(rx, eaveH, side * halfZ);
      const stakePt = new THREE.Vector3(rx + (r === 3 ? 0.85 : r === 0 ? -0.85 : 0), -0.05, side * (halfZ + 1.40));
      bag.add('rope', strut(eavePt, stakePt, 0.009, '#c79758', 4));
      // Brass line-tensioner slider halfway down guy-line
      const midGuy = eavePt.clone().lerp(stakePt, 0.42);
      bag.add('darkSteel', box(0.035, 0.025, 0.06, midGuy.x, midGuy.y, midGuy.z, 0, 0, 0, '#b88c4a', 0.03));
      bag.add('darkSteel', cylinder(0.017, 0.012, 0.36, 5, stakePt.x, 0.08, stakePt.z, side * 0.25, 0, 0, '#5a6672', 0.02));
    }
  }
  // Longitudinal ridge pole
  bag.add('darkSteel', strut(
    new THREE.Vector3(-halfX, ridgeH - 0.04, 0),
    new THREE.Vector3(halfX, ridgeH + 0.08, 0),
    0.032, '#3b4652', 6
  ));

  // Waterproof tub groundsheet with raised anti-seepage perimeter curb inside the back sleeping alcove
  const tubMat = new THREE.MeshStandardMaterial({ color: '#1e2629', roughness: 0.72, metalness: 0.06 });
  const tarpFloor = new THREE.Mesh(new THREE.BoxGeometry(2.70, 0.045, 3.72), tubMat);
  tarpFloor.position.set(-1.12, 0.022, 0);
  tarpFloor.receiveShadow = true;
  group.add(tarpFloor);
  bag.add('darkSteel', box(2.74, 0.12, 0.05, -1.12, 0.06, -1.86, 0, 0, 0, '#222b2f', 0.02));
  bag.add('darkSteel', box(2.74, 0.12, 0.05, -1.12, 0.06, 1.86, 0, 0, 0, '#222b2f', 0.02));
  bag.add('darkSteel', box(0.05, 0.12, 3.72, -2.47, 0.06, 0, 0, 0, 0, '#222b2f', 0.02));

  // C) Commercial-Grade Expedition Camp Interior Props
  // Slatted oiled-oak camp bench with draped wool plaid blanket at tentFireSeat (facing East toward campfire & storm!)
  for (let s = 0; s < 4; s++) {
    bag.add('warmOak', box(0.11, 0.045, 1.54, -0.52 + s * 0.12, 0.42, 0.05, 0, 0, 0, '#9a724b', 0.05));
  }
  bag.add('timberDark', box(0.44, 0.42, 0.10, -0.35, 0.21, -0.54, 0, 0, 0, '#6a533d', 0.04));
  bag.add('timberDark', box(0.44, 0.42, 0.10, -0.35, 0.21, 0.64, 0, 0, 0, '#6a533d', 0.04));
  const woolThrow = new THREE.Mesh(
    new THREE.BoxGeometry(0.50, 0.055, 0.56),
    new THREE.MeshStandardMaterial({ color: '#7a3326', roughness: 0.94 })
  );
  woolThrow.position.set(-0.35, 0.46, 0.36);
  woolThrow.rotation.y = 0.08;
  group.add(woolThrow);

  // Expedition quilted sleeping roll + canvas pillow + weathered leather rucksack & coiled climbing rope!
  const bedMat = new THREE.MeshStandardMaterial({ color: '#4d3627', roughness: 0.92 });
  const sleepPad = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.13, 0.90), bedMat);
  sleepPad.position.set(-1.42, 0.105, -1.06);
  group.add(sleepPad);
  const rolledQuilt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.15, 0.86, 12),
    new THREE.MeshStandardMaterial({ color: '#394c41', roughness: 0.9 })
  );
  rolledQuilt.rotation.x = Math.PI / 2;
  rolledQuilt.position.set(-0.62, 0.22, -1.06);
  group.add(rolledQuilt);
  const pillow = new THREE.Mesh(
    new THREE.BoxGeometry(0.44, 0.16, 0.64),
    new THREE.MeshStandardMaterial({ color: '#8f7d67', roughness: 0.9 })
  );
  pillow.position.set(-2.05, 0.18, -1.06);
  group.add(pillow);

  // Weathered leather & waxed-canvas expedition rucksack leaning against the rear-north tent post
  const packMat = new THREE.MeshStandardMaterial({ color: '#5c432c', roughness: 0.86 });
  const rucksack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.58, 0.44), packMat);
  rucksack.position.set(-1.95, 0.32, 1.38);
  rucksack.rotation.set(0.12, -0.45, 0.16);
  group.add(rucksack);
  const packFlap = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.16, 0.46), new THREE.MeshStandardMaterial({ color: '#422f1f', roughness: 0.88 }));
  packFlap.position.set(-1.92, 0.56, 1.37);
  packFlap.rotation.set(0.12, -0.45, 0.16);
  group.add(packFlap);

  // Weathered expedition wood supply crate + enamel camp mug + dry stacked firewood
  bag.add('timber', box(0.68, 0.46, 0.52, -1.35, 0.25, 1.18, 0, 0.22, 0, '#8d7254', 0.06));
  const mug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.05, 0.11, 10),
    new THREE.MeshStandardMaterial({ color: '#c85a32', roughness: 0.35, metalness: 0.25 })
  );
  mug.position.set(-1.32, 0.535, 1.15);
  group.add(mug);
  const mugSteam = new Steam(new THREE.Vector3(-1.32, 0.62, 1.15), 10, { color: '#d8cfc2', scale: 0.65 });
  group.add(mugSteam.object);

  // Stacked dry split firewood pile on north-west tent floor
  for (let l = 0; l < 7; l++) {
    const row = Math.floor(l / 3);
    const col = l % 3;
    bag.add('timberDark', cylinder(0.055, 0.065, 0.56, 6, -1.85, 0.08 + row * 0.11, 0.72 + col * 0.13 + row * 0.05, 0, 0.15, Math.PI / 2, '#5c4532', 0.09));
  }

  // Warm hanging brass tent lantern suspended from the ridge pole
  const tentLantern = buildLantern(materials, 0.82, textures.softGlowMap);
  tentLantern.position.set(-0.35, ridgeH - 0.56, 0.0);
  group.add(tentLantern);

  // D) Crackling Stone-Ringed Campfire + Forged-Iron Tripod & Simmering Cast-Iron Camp Kettle!
  const fx = t.firePos[0] - t.x;
  const fz = t.firePos[2] - t.z;
  const fireGroup = new THREE.Group();
  fireGroup.position.set(fx, 0, fz);
  group.add(fireGroup);

  // Forged-iron cooking tripod standing cleanly over the stone hearth ring + hanging chain + iron kettle
  const triApex = new THREE.Vector3(0, 1.16, 0);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.42;
    const foot = new THREE.Vector3(Math.cos(a) * 0.64, -0.02, Math.sin(a) * 0.64);
    bag.add('darkSteel', strut(
      new THREE.Vector3(fx + foot.x, foot.y, fz + foot.z),
      new THREE.Vector3(fx + triApex.x, triApex.y, fz + triApex.z),
      0.017, '#272f36', 6
    ));
  }
  bag.add('darkSteel', strut(
    new THREE.Vector3(fx, 1.16, fz),
    new THREE.Vector3(fx, 0.68, fz),
    0.009, '#3e474f', 5
  ));
  const kettleMat = new THREE.MeshStandardMaterial({ color: '#22282e', roughness: 0.48, metalness: 0.72 });
  const kettleBody = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), kettleMat);
  kettleBody.scale.set(1.0, 0.78, 1.0);
  kettleBody.position.set(0, 0.54, 0);
  fireGroup.add(kettleBody);
  const kettleBail = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.010, 6, 16, Math.PI), kettleMat);
  kettleBail.position.set(0, 0.56, 0);
  fireGroup.add(kettleBail);
  const kettleSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.024, 0.14, 8), kettleMat);
  kettleSpout.position.set(0.15, 0.58, 0);
  kettleSpout.rotation.z = -0.78;
  fireGroup.add(kettleSpout);

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#283037', roughness: 0.78, metalness: 0.08 });
  const sRng = mulberry32(555);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const stone = new THREE.Mesh(new THREE.IcosahedronGeometry(randRange(sRng, 0.10, 0.15), 1), stoneMat);
    stone.position.set(Math.cos(a) * 0.45, 0.065, Math.sin(a) * 0.45);
    stone.scale.set(1.28, 0.68, 1.05);
    stone.rotation.set(sRng(), sRng(), sRng());
    fireGroup.add(stone);
  }
  // Glowing charcoal ember bed
  const emberMat = new THREE.MeshBasicMaterial({ color: '#ff6e1c', toneMapped: false });
  const emberBed = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.40, 0.07, 14), emberMat);
  emberBed.position.y = 0.035;
  fireGroup.add(emberBed);

  // 6 Cross-stacked charred split campfire logs
  const charredMat = new THREE.MeshStandardMaterial({
    color: '#221814',
    emissive: '#8f2906',
    emissiveIntensity: 0.55,
    roughness: 0.95,
  });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.25;
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.052, 0.62, 6), charredMat);
    log.position.set(Math.cos(a) * 0.16, 0.16, Math.sin(a) * 0.16);
    log.rotation.set(Math.sin(a) * 0.85, a, -Math.cos(a) * 0.85);
    fireGroup.add(log);
  }

  // 6 Animated Translucent 3D Flame Tongues (bright golden core + vibrant amber-orange outer tongues!)
  const flames = [];
  const flameColors = ['#fff2a8', '#ffc44d', '#ff8b24', '#ff6414', '#ffa834', '#ff7b1c'];
  for (let i = 0; i < 6; i++) {
    const isCore = i < 2;
    const fGeo = new THREE.ConeGeometry(isCore ? 0.10 : 0.14, isCore ? 0.48 : 0.64, 7);
    fGeo.translate(0, isCore ? 0.22 : 0.30, 0);
    const fMat = new THREE.MeshBasicMaterial({
      color: flameColors[i],
      transparent: true,
      opacity: isCore ? 0.92 : 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const fm = new THREE.Mesh(fGeo, fMat);
    const ang = (i / 6) * Math.PI * 2;
    fm.position.set(Math.cos(ang) * (isCore ? 0.04 : 0.11), 0.08, Math.sin(ang) * (isCore ? 0.04 : 0.11));
    fireGroup.add(fm);
    flames.push({ mesh: fm, phase: i * 1.47, baseScale: isCore ? 0.9 : 1.05 });
  }

  // Rising glowing ember sparks (18 particles cycling up smoothly)
  const sparkCount = 18;
  const sparkPos = new Float32Array(sparkCount * 3);
  const sparkMeta = [];
  for (let i = 0; i < sparkCount; i++) {
    sparkMeta.push({
      phase: sRng(),
      speed: randRange(sRng, 0.42, 0.82),
      r: randRange(sRng, 0.05, 0.26),
      ang: sRng() * Math.PI * 2,
      drift: randRange(sRng, 0.12, 0.36),
    });
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkMat = new THREE.PointsMaterial({
    color: '#ffb44e',
    size: 0.075,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  fireGroup.add(sparks);

  // Campfire halo + dynamic warm flickering PointLight illuminating the entire storm tent!
  const fireHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.softGlowMap,
      color: '#ff8a36',
      transparent: true,
      opacity: 0.46,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  fireHalo.position.set(0, 0.36, 0);
  fireHalo.scale.set(1.8, 1.8, 1);
  fireGroup.add(fireHalo);

  const fireLight = new THREE.PointLight('#ff8f3a', 26, 18, 1.7);
  fireLight.position.set(0, 0.65, 0);
  fireGroup.add(fireLight);

  const tentFillLight = new THREE.PointLight('#ffbd76', 9.5, 11, 1.8);
  tentFillLight.position.set(-0.55, 1.75, 0);
  group.add(tentFillLight);

  // Subtle campfire smoke wisps drifting out under the front storm porch
  const fireSmoke = new Steam(new THREE.Vector3(fx + 0.15, 0.85, fz), 16, { color: '#9c968c', scale: 1.35 });
  group.add(fireSmoke.object);

  // Dense shimmering eave rain drip curtain pouring off both tent eaves & open front storm porch!
  const tentDripsPts = [];
  const dRng = mulberry32(419);
  for (let i = 0; i < 22; i++) {
    const f = i / 21;
    const z = -halfZ + f * halfZ * 2;
    const ua = Math.abs(f * 2 - 1);
    const y = eaveH + (ridgeH - eaveH) * Math.pow(Math.max(0, Math.cos(ua * Math.PI * 0.46)), 0.78) + 0.14;
    tentDripsPts.push(new THREE.Vector3(halfX + 0.04, y, z + randRange(dRng, -0.05, 0.05)));
  }
  for (let i = 0; i < 24; i++) {
    const x = -halfX + (i / 23) * halfX * 2;
    tentDripsPts.push(new THREE.Vector3(x, eaveH - 0.04, -halfZ - 0.05));
    tentDripsPts.push(new THREE.Vector3(x, eaveH - 0.04, halfZ + 0.05));
  }
  const tentDrips = new DripCurtain(tentDripsPts, { color: '#cde2ec', intensity: 1.18 });
  group.add(tentDrips.object);

  bag.build({ ...materials, darkSteel: localMats.darkSteel, warmOak: localMats.warmOak }, group, { cast: false, receive: true });

  return {
    group,
    flyGeo,
    baseY,
    flutterMask,
    segX,
    segZ,
    flames,
    fireLight,
    tentFillLight,
    fireHalo,
    tentLantern,
    sparks,
    sparkMeta,
    fireSmoke,
    mugSteam,
    tentDrips,
  };
}

// ---------------------------------------------------------------------------
// Public Entrypoints:
//   1) createSkyBridge(materials, textures) — lightweight (<4ms) swaying twin-rope
//      sky ladder built at boot so you can always see & step onto the climb!
//   2) createHeadland / createHeadlandAsync — lazy-loaded high-detail cliff island,
//      EZ-Tree forest, wind grass/ferns/wildflowers, Voronoi basalt rocks,
//      expedition storm tent & commercial-grade modern coastal lighthouse!
// ---------------------------------------------------------------------------

export function createSkyBridge(materials, textures) {
  const localMats = {
    darkSteel: new THREE.MeshStandardMaterial({
      color: '#343f4a',
      roughness: 0.36,
      metalness: 0.76,
      vertexColors: true,
      envMapIntensity: 1.0,
    }),
  };
  const holder = new THREE.Group();
  holder.name = 'headland-sky-bridge-holder';
  const bridgeInfo = buildAscendingBridge(materials, textures, localMats, holder);

  let simTime = 0;
  let lastWind = 0.9;

  const sampleBridge = (x, z) => {
    const b = HEADLAND.bridge;
    if (x > b.startX + 0.15 || x < b.endX - 0.15 || Math.abs(z - b.z) > 1.45) {
      return { on: false, amount: 0, fade: 0, lift: 0, roll: 0 };
    }
    const u = clamp((b.startX - x) / (b.startX - b.endX), 0, 1);
    const sw = bridgeSwayAt(u, simTime, lastWind);
    const fade = Math.sin(u * Math.PI);
    return {
      on: true,
      amount: u,
      fade,
      lift: sw.verticalY * 0.95,
      roll: sw.roll * 1.15,
    };
  };

  const update = (dt, { time = 0, wind = 0.85, lamp = 1 } = {}) => {
    simTime += dt;
    lastWind = wind;
    const t = time || simTime;
    bridgeInfo.updateBridgeMotion(t, wind);
    for (let i = 0; i < bridgeInfo.lanterns.length; i++) {
      const ln = bridgeInfo.lanterns[i];
      if (ln.userData?.flame) ln.userData.flame.scale.setScalar(0.82 + Math.sin(t * 7.6 + i * 1.3) * 0.14);
      if (ln.userData?.halo) ln.userData.halo.material.opacity = 0.22 * lamp;
    }
  };

  return { group: holder, update, sampleBridge };
}

function finalizeHeadlandInstance(group, { terrainInfo, bridgeInfo, floraInfo, lighthouseInfo, tentInfo, mistSprites }) {
  let simTime = 0;
  let lastWind = 0.9;

  const sampleBridge = (x, z) => {
    const b = HEADLAND.bridge;
    if (x > b.startX + 0.15 || x < b.endX - 0.15 || Math.abs(z - b.z) > 1.45) {
      return { on: false, amount: 0, fade: 0, lift: 0, roll: 0 };
    }
    const u = clamp((b.startX - x) / (b.startX - b.endX), 0, 1);
    const sw = bridgeSwayAt(u, simTime, lastWind);
    const fade = Math.sin(u * Math.PI);
    return {
      on: true,
      amount: u,
      fade,
      lift: sw.verticalY * 0.95,
      roll: sw.roll * 1.15,
    };
  };

  let beaconEnabled = true;
  let beaconBlend = 1.0;
  let fresnelAngle = 0.25;
  const opticOnColor = new THREE.Color('#fff4d6');
  const opticOffColor = new THREE.Color('#27313a');
  const indOnColor = new THREE.Color('#ffca68');
  const indOffColor = new THREE.Color('#395462');
  const _invBeamMat = new THREE.Matrix4();
  const _camLocal = new THREE.Vector3();
  const _beamOriginW = new THREE.Vector3();
  const _beamFwdW = new THREE.Vector3();
  const _toCamW = new THREE.Vector3();

  const setBeaconEnabled = (on) => {
    beaconEnabled = !!on;
    return beaconEnabled;
  };
  const toggleBeacon = () => setBeaconEnabled(!beaconEnabled);

  const update = (dt, { time = 0, wind = 0.85, rain = 0.95, flash = 0, lamp = 1, distantOnly = false, cameraPos = null } = {}) => {
    simTime += dt;
    lastWind = wind;
    const t = time || simTime;

    if (bridgeInfo) bridgeInfo.updateBridgeMotion(t, wind);

    // 1) Rotating Modern Lighthouse Physically-Raymarched Storm-Rain Volumetric Beam + Mie Corona!
    const targetB = beaconEnabled ? 1.0 : 0.0;
    beaconBlend += (targetB - beaconBlend) * (1 - Math.exp(-Math.min(0.1, dt) * 4.5));
    if (beaconBlend < 0.002 && !beaconEnabled) beaconBlend = 0;

    fresnelAngle += dt * ((Math.PI * 2) / 16.5) * (0.04 + 0.96 * beaconBlend) * (beaconBlend > 0.01 ? 1 : 0);
    lighthouseInfo.fresnelRig.rotation.y = fresnelAngle;

    const beamActive = beaconBlend > 0.004;
    lighthouseInfo.beamSingle.visible = beamActive;
    lighthouseInfo.sweepSpot.intensity = 145 * beaconBlend;
    lighthouseInfo.opticCoreMat.color.copy(opticOffColor).lerp(opticOnColor, beaconBlend);

    let forwardBloom = 0;
    if (beamActive && lighthouseInfo.beamVolMesh) {
      // Sync world matrices immediately so the raymarched volume has ZERO 1-frame rotational lag
      lighthouseInfo.fresnelRig.updateWorldMatrix(true, false);
      lighthouseInfo.beamVolMesh.updateWorldMatrix(true, false);
      const bm = lighthouseInfo.beamVolMesh.matrixWorld;
      const bu = lighthouseInfo.beamMat.uniforms;
      bu.uTime.value = t;
      bu.uRain.value = rain;
      bu.uWind.value = wind;
      bu.uIntensity.value = (0.88 + 0.34 * rain) * (1 + flash * 0.18) * beaconBlend;
      bu.uBeamMatrix.value.copy(bm);

      _beamOriginW.set(0, 0, 0).applyMatrix4(bm);
      bu.uBeamOriginWorld.value.copy(_beamOriginW);

      if (cameraPos) {
        _invBeamMat.copy(bm).invert();
        _camLocal.copy(cameraPos).applyMatrix4(_invBeamMat);
        bu.uCamLocal.value.copy(_camLocal);

        // Seamless FrontSide (outside frustum) <-> BackSide (inside frustum) switching with near-plane margin
        const rAtCam = 1.10 + 0.2881 * Math.max(0, _camLocal.x) + 0.95;
        const inside =
          _camLocal.x >= -0.95 &&
          _camLocal.x <= 260.95 &&
          Math.hypot(_camLocal.y, _camLocal.z) <= rAtCam;
        const targetSide = inside ? THREE.BackSide : THREE.FrontSide;
        if (lighthouseInfo.beamMat.side !== targetSide) {
          lighthouseInfo.beamMat.side = targetSide;
        }
        bu.uInside.value = inside ? 1.0 : 0.0;

        // Forward Mie glare bloom on the lantern room halo when the rotating beam sweeps toward the viewer
        _beamFwdW.set(1, 0, 0).applyMatrix4(bm).sub(_beamOriginW).normalize();
        _toCamW.copy(cameraPos).sub(_beamOriginW).normalize();
        const align = Math.max(0, _beamFwdW.dot(_toCamW));
        forwardBloom = Math.pow(align, 4.5);
      }
    }

    const coronaBreath = 0.92 + 0.08 * Math.sin(t * 2.1 + rain * 3.0);
    lighthouseInfo.opticHaloMat.opacity = (0.64 + 0.34 * forwardBloom) * beaconBlend;
    if (lighthouseInfo.opticHalo) {
      const hs = 13.5 + 8.5 * forwardBloom;
      lighthouseInfo.opticHalo.scale.set(hs, hs, 1);
    }
    if (lighthouseInfo.rainCoronaMat && lighthouseInfo.rainCorona) {
      lighthouseInfo.rainCoronaMat.opacity = (0.16 + 0.12 * rain + 0.22 * forwardBloom) * coronaBreath * beaconBlend;
      const cs = 34 + 14 * rain + 18 * forwardBloom;
      lighthouseInfo.rainCorona.scale.set(cs, cs * 0.88, 1);
    }

    // Subtle aviation beacon pulse (always visible from the lower islands too!)
    const pulse = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.4), 3);
    lighthouseInfo.topBeacon.scale.setScalar(0.85 + 0.35 * pulse);

    // Skip heavy close-range foliage/fire/canvas updates while down on the lower two outpost islands
    if (distantOnly) return;

    // Live GPU wind sway for EZ-Tree forest, curved grass meadow, sword ferns & cliff wildflowers
    floraInfo?.update?.(t, wind, flash);
    if (terrainInfo?.terrainUniforms) {
      terrainInfo.terrainUniforms.uMtnFlash.value = flash;
      terrainInfo.terrainUniforms.uMtnTime.value = t;
    }

    // Animate physical marine toggle lever & status indicator lamp inside the glass observatory
    const targetLever = beaconEnabled ? 0.48 : -0.48;
    lighthouseInfo.switchLeverPivot.rotation.z +=
      (targetLever - lighthouseInfo.switchLeverPivot.rotation.z) * (1 - Math.exp(-Math.min(0.1, dt) * 14.0));
    lighthouseInfo.indicatorMat.color.copy(indOffColor).lerp(indOnColor, beaconBlend);
    lighthouseInfo.indicatorHaloMat.opacity = 0.16 + 0.62 * beaconBlend;

    if (lighthouseInfo.rainGlassUniforms) {
      lighthouseInfo.rainGlassUniforms.uTime.value = t;
      lighthouseInfo.rainGlassUniforms.uRain.value = rain;
      lighthouseInfo.rainGlassUniforms.uFlash.value = flash;
      lighthouseInfo.rainGlassUniforms.uWarmth.value = 0.55 + 0.35 * lamp;
    }
    lighthouseInfo.galleryDrips?.update(dt, (0.75 + wind * 0.5) * rain);

    // Drifting low coastal cliff-foot sea mist
    for (const m of mistSprites) {
      m.sp.position.z = m.baseZ + Math.sin(t * m.speed + m.phase) * 9.0;
      m.sp.position.x = m.baseX + Math.cos(t * m.speed * 0.7 + m.phase) * 3.5;
    }

    // 2) Crackling Storm-Tent Campfire Flames, Rising Sparks & Warm Flicker
    const flick = 0.88 + Math.sin(t * 10.7) * 0.06 + Math.sin(t * 19.3 + 0.8) * 0.04 + Math.sin(t * 6.1) * 0.04;
    tentInfo.fireLight.intensity = 26.5 * flick;
    tentInfo.tentFillLight.intensity = 9.5 * (0.94 + 0.06 * flick);
    tentInfo.fireHalo.material.opacity = 0.44 * flick;

    for (const fl of tentInfo.flames) {
      const sy = fl.baseScale * (0.82 + 0.28 * Math.sin(t * 12.4 + fl.phase) + 0.14 * Math.cos(t * 21.1 + fl.phase * 1.7));
      const sx = fl.baseScale * (0.88 + 0.16 * Math.cos(t * 9.8 + fl.phase));
      fl.mesh.scale.set(sx, sy, sx);
      fl.mesh.rotation.z = Math.sin(t * 8.2 + fl.phase) * 0.16;
      fl.mesh.rotation.x = Math.cos(t * 7.4 + fl.phase) * 0.14;
    }

    const spAttr = tentInfo.sparks.geometry.attributes.position;
    for (let i = 0; i < tentInfo.sparkMeta.length; i++) {
      const m = tentInfo.sparkMeta[i];
      const life = (t * m.speed + m.phase) % 1.0;
      const a = m.ang + life * 2.4;
      const rad = m.r * (1 + life * 0.9);
      spAttr.setXYZ(
        i,
        Math.cos(a) * rad + life * m.drift * 0.7,
        0.15 + life * 1.75,
        Math.sin(a) * rad + Math.sin(t * 3.0 + i) * 0.06
      );
    }
    spAttr.needsUpdate = true;

    tentInfo.fireSmoke?.update(dt);
    tentInfo.mugSteam?.update(dt);
    tentInfo.tentDrips?.update(dt, (0.85 + wind * 0.45) * rain);

    // 3) Taut Rain-Fly Tent Canvas Wind-Ripple
    const fPos = tentInfo.flyGeo.attributes.position;
    const stride = tentInfo.segX + 1;
    for (let iz = 0; iz <= tentInfo.segZ; iz++) {
      const v = iz / tentInfo.segZ;
      for (let ix = 0; ix <= tentInfo.segX; ix++) {
        const u = ix / tentInfo.segX;
        const idx = iz * stride + ix;
        const mask = tentInfo.flutterMask[idx];
        const wave =
          (Math.sin(t * 3.8 + u * 8.0 + v * 5.0) * 0.014 +
            Math.sin(t * 7.4 - u * 11.0 + v * 6.5) * 0.006) *
          (0.4 + wind * 0.85) *
          mask;
        fPos.setY(idx, tentInfo.baseY[idx] + wave);
      }
    }
    fPos.needsUpdate = true;

    // 4) Bridge & Tent Lantern Flame Flicker
    if (bridgeInfo) {
      for (let i = 0; i < bridgeInfo.lanterns.length; i++) {
        const ln = bridgeInfo.lanterns[i];
        if (ln.userData?.flame) ln.userData.flame.scale.setScalar(0.82 + Math.sin(t * 7.6 + i * 1.3) * 0.14);
        if (ln.userData?.halo) ln.userData.halo.material.opacity = 0.22 * lamp;
      }
    }
    if (tentInfo.tentLantern?.userData?.flame) {
      tentInfo.tentLantern.userData.flame.scale.setScalar(0.84 + Math.sin(t * 8.4) * 0.12);
    }
  };

  return {
    group,
    update,
    sampleBridge,
    sampleForestCanopy: floraInfo?.sampleForestCanopy || (() => ({ density: 0, overhead: 0, nearbyCount: 0 })),
    setBeaconEnabled,
    toggleBeacon,
    get beaconEnabled() {
      return beaconEnabled;
    },
    anchors: {
      tentFire: new THREE.Vector3(...HEADLAND.tent.firePos),
      tentLamp: new THREE.Vector3(...HEADLAND.tent.lampPos),
      lighthouseTop: new THREE.Vector3(HEADLAND.lighthouse.x, HEADLAND.lighthouse.galleryY + 2.4, HEADLAND.lighthouse.z),
    },
  };
}

function makeHeadlandLocalMats(materials) {
  const concreteMap = makeConcreteTextures();
  const tentFlyMap = makeRipstopTentTexture();
  return {
    concrete: new THREE.MeshStandardMaterial({
      map: concreteMap,
      color: '#cfd7de',
      roughness: 0.64,
      metalness: 0.06,
      envMapIntensity: 0.7,
    }),
    darkSteel: new THREE.MeshStandardMaterial({
      color: '#343f4a',
      roughness: 0.36,
      metalness: 0.76,
      vertexColors: true,
      envMapIntensity: 1.0,
    }),
    warmOak: new THREE.MeshStandardMaterial({
      map: materials.timber?.map || null,
      color: '#b88c5e',
      roughness: 0.46,
      metalness: 0.04,
      vertexColors: true,
      envMapIntensity: 0.6,
    }),
    tentFly: new THREE.MeshStandardMaterial({
      map: tentFlyMap,
      color: '#b8c4be',
      roughness: 0.42,
      metalness: 0.08,
      side: THREE.DoubleSide,
      envMapIntensity: 0.85,
    }),
  };
}

function buildHeadlandMist(textures, group) {
  const mistSprites = [];
  const mistRng = mulberry32(303);

  // 1) Low coastal cliff-foot sea mist drifting along the sheer 90 m east rock wall
  const mistMat = new THREE.SpriteMaterial({
    map: textures.softGlowMap,
    color: '#6b8da0',
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    fog: true,
  });
  for (let i = 0; i < 14; i++) {
    const sp = new THREE.Sprite(mistMat);
    const mz = randRange(mistRng, -75, 75);
    const mx = randRange(mistRng, -124, -104);
    const my = randRange(mistRng, 6, 26);
    sp.position.set(mx, my, mz);
    sp.scale.set(randRange(mistRng, 36, 62), randRange(mistRng, 18, 30), 1);
    group.add(sp);
    mistSprites.push({ sp, baseX: mx, baseZ: mz, phase: mistRng() * Math.PI * 2, speed: randRange(mistRng, 0.08, 0.18) });
  }

  // 2) Cinematic 3-tier Luminous Mountain Valley Mist & Summit Storm-Cloud Backdrop!
  //    Creates breathtaking overlapping ridge depth & moonlit mountain silhouettes behind the lighthouse!
  const valleyMistMat = new THREE.SpriteMaterial({
    map: textures.softGlowMap,
    color: '#7da8c4',
    transparent: true,
    opacity: 0.15,
    depthWrite: false,
    fog: true,
  });
  const summitCloudMat = new THREE.SpriteMaterial({
    map: textures.softGlowMap,
    color: '#8bb8d6',
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
    fog: false, // Luminous high-altitude moonlit cloud break behind the 200 m peaks!
  });

  // Near woodland valley & mid-ridge gorge mist ribbons (x = -182 .. -268, y = 108 .. 168 m)
  for (let i = 0; i < 20; i++) {
    const sp = new THREE.Sprite(valleyMistMat);
    const layer = i < 10 ? 0 : 1;
    const mx = layer === 0 ? randRange(mistRng, -212, -176) : randRange(mistRng, -278, -222);
    const mz = randRange(mistRng, -110, 125);
    const my = layer === 0 ? randRange(mistRng, 108, 138) : randRange(mistRng, 128, 168);
    sp.position.set(mx, my, mz);
    sp.scale.set(randRange(mistRng, 68, 125), randRange(mistRng, 28, 52), 1);
    group.add(sp);
    mistSprites.push({ sp, baseX: mx, baseZ: mz, phase: mistRng() * Math.PI * 2, speed: randRange(mistRng, 0.04, 0.11) });
  }
  // High summit moonlit cloud-bank hovering behind the 200 m western peaks so the jagged skyline shines in silhouette!
  for (let i = 0; i < 10; i++) {
    const sp = new THREE.Sprite(summitCloudMat);
    const mx = randRange(mistRng, -395, -325);
    const mz = randRange(mistRng, -165, 175);
    const my = randRange(mistRng, 172, 232);
    sp.position.set(mx, my, mz);
    sp.scale.set(randRange(mistRng, 125, 210), randRange(mistRng, 58, 95), 1);
    group.add(sp);
    mistSprites.push({ sp, baseX: mx, baseZ: mz, phase: mistRng() * Math.PI * 2, speed: randRange(mistRng, 0.025, 0.065) });
  }

  return mistSprites;
}

export function createHeadland(materials, textures, { includeBridge = false, externalSweepSpot = null } = {}) {
  const group = new THREE.Group();
  group.name = 'chapter-xi-cliff-lighthouse-headland';
  const localMats = makeHeadlandLocalMats(materials);

  const terrainInfo = buildHeadlandTerrain(materials, group);
  const bridgeInfo = includeBridge ? buildAscendingBridge(materials, textures, localMats, group) : null;
  buildCliffFence(materials, group);
  const floraInfo = buildHeadlandFloraAndRocks(group, { rockBumpMap: materials.rock?.bumpMap || null });
  const lighthouseInfo = buildModernLighthouse(materials, textures, localMats, group, { externalSweepSpot });
  const tentInfo = buildStormTentAndCampfire(materials, textures, localMats, group);
  const mistSprites = buildHeadlandMist(textures, group);

  return finalizeHeadlandInstance(group, { terrainInfo, bridgeInfo, floraInfo, lighthouseInfo, tentInfo, mistSprites });
}

export async function createHeadlandAsync(
  materials,
  textures,
  { includeBridge = false, externalSweepSpot = null, yieldStep = async () => {}, onStatus = null } = {}
) {
  const group = new THREE.Group();
  group.name = 'chapter-xi-cliff-lighthouse-headland';

  onStatus?.('正在雕琢百米玄武岩悬崖与高山');
  const localMats = makeHeadlandLocalMats(materials);
  await yieldStep();

  const terrainInfo = buildHeadlandTerrain(materials, group);
  await yieldStep();

  const bridgeInfo = includeBridge ? buildAscendingBridge(materials, textures, localMats, group) : null;
  buildCliffFence(materials, group);
  await yieldStep();

  onStatus?.('正在生长海岸松林、风草蕨类与礁石');
  const floraInfo = await buildHeadlandFloraAndRocksAsync(group, {
    rockBumpMap: materials.rock?.bumpMap || null,
    yieldMicro: yieldStep,
  });

  onStatus?.('正在筑起现代海岸灯塔与菲涅尔透镜');
  const lighthouseInfo = buildModernLighthouse(materials, textures, localMats, group, { externalSweepSpot });
  await yieldStep();

  onStatus?.('正在搭起暴雨帐篷并点燃篝火');
  const tentInfo = buildStormTentAndCampfire(materials, textures, localMats, group);
  await yieldStep();

  const mistSprites = buildHeadlandMist(textures, group);
  await yieldStep();

  return finalizeHeadlandInstance(group, { terrainInfo, bridgeInfo, floraInfo, lighthouseInfo, tentInfo, mistSprites });
}
