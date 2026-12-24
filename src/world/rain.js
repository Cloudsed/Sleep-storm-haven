// 孤屿·雨夜 / Storm Haven — the storm's rain.
//
// This module owns four things, all procedural, all on the GPU:
//
//   * three depth layers of camera-facing rain streaks. Each streak is a quad
//     expanded in the vertex shader around the drop's fall axis, so it stays a
//     hairline ribbon at any camera angle and gets perspective-correct thickness
//     (with a pixel floor so distant rain never disappears into the AA).
//   * a ring of procedural rain curtains / mist sheets far from the camera that
//     glue the streak volume into the weather.
//   * crown splashes: expanding rings, an impact flash and a handful of tiny
//     upward-flung droplets on exposed deck boards and rail tops.
//   * occasional fat drips falling off the cabin eave and the umbrella rim.
//
// Everything that lives under the roof or under the umbrella is dry. Those dry
// pockets are soft, wind-ruffled volumes evaluated in the shaders (see
// roofShield()/canopyShield()), never visible boxes.
//
// All world heights are derived from layout.js + CABIN_LIFT at run time: the
// cabin sits high on its stilts and may be raised again by the level designers.

import * as THREE from 'three';
import { mulberry32, randRange, clamp, damp, TAU } from '../util/math.js';
import { DECK, HUT, UPPER_DECK, UPPER_DECK_Y, GLASS_CANOPY, TIN_CANOPY, BURLAP_CANOPY, REFUGE_RAFT_COVE, PORCH, CABIN_LIFT, HEADLAND, beachHeightAt, refugeSandHeightAt } from './layout.js';

// ---------------------------------------------------------------------------
// World-space anchors (derived, never hard-coded)
// ---------------------------------------------------------------------------

const DECK_Y = DECK.topY + CABIN_LIFT;
const EAVE_Y = UPPER_DECK_Y;
const RIDGE_Y = UPPER_DECK_Y;
// PORCH.umbrella.canopyY is the apex of the canopy in cabin-local space.
const CANOPY_Y = PORCH.umbrella.canopyY + CABIN_LIFT;
// The natural lean-to on the far boulder. Its roof runs up from a western
// eave to an eastern ridge, so it needs its own dry volume in addition to the
// cabin roof and the parasol.
const REFUGE_ROOF = {
  minX: 15.9,
  maxX: 20.34,
  minZ: -0.06,
  maxZ: 5.56,
  eaveX: 16.18,
  eaveY: DECK.topY + CABIN_LIFT + 2.52,
  ridgeX: 20.12,
  ridgeY: DECK.topY + CABIN_LIFT + 3.4,
};
// The rock cave is fully enclosed; no rain should streak through its ceiling.
const REFUGE_CAVE = {
  minX: 20.55,
  maxX: 22.95,
  minZ: 2.7,
  maxZ: 5.78,
  floorY: DECK.topY + CABIN_LIFT + 1.6,
  ceilingY: DECK.topY + CABIN_LIFT + 1.6 + 2.2,
};
const REFUGE_NOOK = {
  minX: 16.25,
  maxX: 20.95,
  minZ: 6.02,
  maxZ: 11.15,
  ceilingY: BURLAP_CANOPY.floorY - 0.12,
};
// The umbrella rig is tilted (porch.js rotates it by x=0.10, z=-0.035), which
// slides the canopy a little on X/Z. Derive that offset from the rig so the dry
// pocket always sits under the real fabric, whatever the umbrella height is.
const UMBRELLA_TILT_X = 0.1;
const UMBRELLA_TILT_Z = -0.035;
const UMBRELLA_POLE = PORCH.umbrella.canopyY - DECK.topY;
const CANOPY_X = PORCH.umbrella.x - Math.sin(UMBRELLA_TILT_Z) * UMBRELLA_POLE;
const CANOPY_Z = PORCH.umbrella.z + Math.sin(UMBRELLA_TILT_X) * UMBRELLA_POLE;
const CANOPY_R = PORCH.umbrella.radius;
const UMBRELLA_RIM_R = CANOPY_R * 0.97;

// Railing: top rail centred at deck + 1.06, 0.11 tall (see hut.js buildRailing).
const RAIL_TOP_Y = DECK.topY + 1.115 + CABIN_LIFT;
const RAIL_FRONT_Z = DECK.maxZ - 0.08;
const RAIL_SIDE_X = DECK.maxX - 0.08;

// Warm light volumes. The API's setLampPosition() supplies the primary anchor
// (the little lantern under the umbrella); the hanging porch lantern is the
// strong fixture and is derived here from layout.
const TABLE_LAMP = new THREE.Vector3(
  PORCH.smallLamp.x,
  PORCH.smallLamp.y + 0.06 + CABIN_LIFT,
  PORCH.smallLamp.z
);
const PORCH_LAMP = new THREE.Vector3(
  PORCH.hangingLamp.x,
  PORCH.hangingLamp.y + 0.05 + CABIN_LIFT,
  PORCH.hangingLamp.z
);

// ---------------------------------------------------------------------------
// Animation clocks
// ---------------------------------------------------------------------------
// Nothing in this module may multiply a *time-varying* speed by absolute
// elapsed time: that is not an integral, and any change of the multiplier
// teleports every instance proportionally to how long the scene has been
// running. That bug used to make the whole rain field march backwards whenever
// a gust eased (and produced a hard synchronized wrap pulse), so each animated
// group is now driven by a CPU-integrated, strictly monotone clock. Every clock
// is wrapped over a period in which each instance completes an INTEGER number
// of cycles, so the wrap is visually seamless and motion can only go forward.
const DROP_CYCLE = 24.0; // seconds of integrated fall per streak loop
const SHEET_CYCLE = 6.0; // seconds per gust-curtain scroll loop
const VEIL_CYCLE = 12.0; // seconds per curtain turbulence / veil drift loop
const SPLASH_CYCLE = 16.0; // seconds per splash ring / crown loop
const DRIP_CYCLE = 24.0; // seconds per heavy drip loop

// Quad corner tables. Six vertices per billboard, no index buffer.
const CORNERS_STREAK = [
  [-1, 0],
  [1, 0],
  [1, 1],
  [-1, 0],
  [1, 1],
  [-1, 1],
];
const CORNERS_PLANE = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, -1],
  [1, 1],
  [-1, 1],
];

const f = (v) => v.toFixed(4);

// ---------------------------------------------------------------------------
// Shared shader toolkit
// ---------------------------------------------------------------------------

const RAIN_COMMON = /* glsl */ `
  uniform float uTime;
  // Monotone integrated clocks (see note above). Clocks are wrapped on the CPU
  // to the period their shader defines, and each instance's per-loop rate is an
  // integer number of cycles per wrap, so wrapping is invisible.
  uniform float uDropClock;   // integrated fall distance clock for rain streaks
  uniform float uDropSpeed;   // current global fall-rate multiplier (gust)
  uniform float uSheetClock;  // rain-curtain column scroll clock
  uniform float uVeilClock;   // slow mist-veil drift clock
  uniform float uSplashClock; // splash ring / crown clock
  uniform float uDripClock;   // heavy drip fall clock
  uniform float uRain;
  uniform vec2 uWind;
  uniform float uGust;
  uniform float uFlash;
  uniform vec3 uCamPos;
  uniform float uPointScale;
  uniform vec3 uDropColor;
  uniform vec3 uSplashColor;
  uniform vec3 uLampColor;
  uniform vec3 uFlashColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunTint;
  uniform float uSunRimGain;
  uniform vec3 uLampPos;
  uniform vec3 uLampPos2;
  uniform vec3 uLampPos3;
  uniform vec3 uLampPos4;
  uniform vec3 uLampGain;
  uniform vec4 uCanopy;      // canopy x, canopy apex y, canopy z, radius
  uniform vec4 uRoofBounds;  // roof min x, max x, front eave z, back eave z
  uniform vec4 uRoofHeights; // eave y, ridge y, ridge z, unused
  uniform vec4 uRefugeXZ;    // refuge roof min x, max x, min z, max z
  uniform vec4 uRefugeY;     // refuge eave x/y, ridge x/y
  uniform vec4 uCaveXZ;      // cave min x, max x, min z, max z
  uniform vec4 uCaveY;       // cave floor y, ceiling y, unused, unused
  uniform vec4 uNookXZ;      // mid leaf-awning min x, max x, min z, max z
  uniform vec4 uNookY;       // awning ceiling y, unused, unused, unused
  uniform vec4 uGlassXZ;     // 2nd-floor glass skylight min x, max x, min z, max z
  uniform vec4 uGlassY;      // glass skylight backY, frontY, minZ, maxZ
  uniform vec4 uTinXZ;       // 2nd-floor corrugated tin min x, max x, min z, max z
  uniform vec4 uTinY;        // tin roof backY, frontY, minZ, maxZ
  uniform vec4 uUnderDeckXZ; // under-deck sandy shelter min x, max x, min z, max z
  uniform float uUnderDeckY; // underside of cabin deck planks (world Y)
  uniform vec4 uBurlapXZ;    // refuge 2nd-floor woven burlap canopy min x, max x, min z, max z
  uniform vec4 uBurlapY;     // burlap canopy ridgeY, eaveY, midX, halfW
  uniform vec4 uRaftXZ;      // moored fishing raft canvas canopy min x, max x, min z, max z
  uniform vec4 uRaftY;       // raft canopy ridgeY, eaveY, midX, halfW
  uniform vec4 uRefugeCoveXZ;// dry fine-sand cove underneath overhanging banana-leaf ledge
  uniform float uRefugeCoveY;// underside ceiling of overhanging refuge ledge (~5.45)
  uniform vec4 uTentXZ;      // Chapter XI storm camp tent minX, maxX, minZ, maxZ
  uniform vec4 uTentY;       // tent ridgeY, eaveY, centerZ, halfZ
  uniform vec4 uLighthouseXZ;// Chapter XI modern lighthouse center x, z, innerRadius, unused
  uniform vec2 uLighthouseY; // lighthouse plinthY, lanternRoofY
  // Coherent gust front. uGustFront = (dirX, dirZ, front distance along dir,
  // front width). uGust is the burst envelope, uGustArrival is the local
  // 0..1 "the front has passed the camera" factor and uGustMist thickens the
  // curtain/mist volume during a surge.
  uniform vec4 uGustFront;
  uniform float uGustArrival;
  uniform float uGustMist;
  // Hand-held umbrella dry pocket. xy=world xz, z=world apex y, w=effective
  // radius (<= 0 means folded/absent).
  uniform vec4 uPersonalCanopy;

  float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
  }

  // A gust is a wave travelling along the wind: behind the front the air is
  // already moving hard, just at the leading edge it surges hardest.
  float gustAt(vec3 p) {
    float along = dot(p.xz, uGustFront.xy);
    float d = uGustFront.z - along;
    float passed = smoothstep(-uGustFront.w, uGustFront.w, d);
    float surge = exp(-pow(d / max(0.5, uGustFront.w * 1.15), 2.0));
    return clamp(uGust * (0.28 + 0.72 * passed) + uGust * surge * 0.95, 0.0, 2.3);
  }

  // Height of the roof plane at a given z (two slopes meeting at the ridge).
  float roofPlaneY(float z) {
    float front = mix(
      uRoofHeights.y,
      uRoofHeights.x,
      clamp((z - uRoofHeights.z) / (uRoofBounds.z - uRoofHeights.z), 0.0, 1.0)
    );
    float back = mix(
      uRoofHeights.y,
      uRoofHeights.x,
      clamp((uRoofHeights.z - z) / (uRoofHeights.z - uRoofBounds.w), 0.0, 1.0)
    );
    return max(front, back);
  }

  // Soft, ruffled dry volume under the cabin roof / porch overhang.
  float roofShield(vec3 p) {
    float ruffle = 0.10 * sin(p.z * 3.1 + p.x * 1.7) + 0.05 * sin(p.z * 8.3 - p.x * 4.1 + 1.3);
    float x0 = uRoofBounds.x + ruffle;
    float x1 = uRoofBounds.y - ruffle * 0.8;
    float z0 = uRoofBounds.w + ruffle * 0.7;
    float z1 = uRoofBounds.z - ruffle * 0.5;
    float inside = smoothstep(x0 - 0.68, x0 + 0.24, p.x) * (1.0 - smoothstep(x1 - 0.24, x1 + 0.68, p.x));
    inside *= smoothstep(z0 - 0.68, z0 + 0.24, p.z) * (1.0 - smoothstep(z1 - 0.24, z1 + 0.68, p.z));
    float below = smoothstep(-0.12, 0.85, roofPlaneY(p.z) - p.y);
    return inside * below;
  }

  // Soft, slightly scalloped dry volume under the umbrella canopy. The canopy
  // droops with radius and is tilted with the rig, so the roof of the pocket is
  // a cone, not a disc.
  float canopyShield(vec3 p) {
    vec2 d = p.xz - uCanopy.xz;
    float r = length(d);
    float ang = atan(d.y, d.x);
    float ruffle = 0.11 * sin(ang * 5.0 + 2.1) + 0.07 * sin(ang * 9.0 - 0.7);
    float edge = uCanopy.w * 0.95 + ruffle;
    float inside = 1.0 - smoothstep(edge - 0.62, edge + 0.2, r);
    float t = clamp(r / uCanopy.w, 0.0, 1.3);
    float surface = uCanopy.y - 0.66 * pow(t, 1.38) - 0.035 * d.x - 0.0998 * d.y;
    float below = smoothstep(-0.14, 0.6, surface - p.y);
    return inside * below;
  }

  // Soft dry volume under the natural lean-to on the far boulder. The roof is a
  // single slope along +x; the front and sides stay open to the storm, but the
  // sleeping/table area under the leaves should not have rain streaking through.
  float shelterShield(vec3 p) {
    float ruffle = 0.07 * sin(p.z * 3.9 + p.x * 1.3) + 0.035 * sin(p.z * 9.1 - p.x * 3.6 + 0.8);
    float inside = smoothstep(uRefugeXZ.x - 0.36, uRefugeXZ.x + 0.08, p.x);
    inside *= 1.0 - smoothstep(uRefugeXZ.y - 0.16, uRefugeXZ.y + 0.4, p.x);
    inside *= smoothstep(uRefugeXZ.z - 0.38, uRefugeXZ.z + 0.08, p.z);
    inside *= 1.0 - smoothstep(uRefugeXZ.w - 0.08, uRefugeXZ.w + 0.38, p.z);
    float roofY = mix(
      uRefugeY.y,
      uRefugeY.w,
      clamp((p.x - uRefugeY.x) / max(0.001, uRefugeY.z - uRefugeY.x), 0.0, 1.0)
    ) + ruffle;
    float below = smoothstep(-0.22, 0.85, roofY - p.y);
    return inside * below;
  }

  // Dry pocket under the hand-held umbrella. The caller passes the canopy's rim
  // height as uPersonalCanopy.z; cloth domes up to the apex above it. A zero or
  // negative radius means the umbrella is folded/absent.
  float personalShield(vec3 p) {
    if (uPersonalCanopy.w <= 0.02) return 0.0;
    vec2 d = p.xz - uPersonalCanopy.xz;
    float r = length(d);
    float ang = atan(d.y, d.x);
    float ruffle = 0.05 * sin(ang * 7.0 + 1.3) + 0.03 * sin(ang * 11.0 - 0.4);
    float edge = uPersonalCanopy.w * 0.9 + ruffle;
    float inside = 1.0 - smoothstep(edge - 0.32, edge + 0.12, r);
    float t = clamp(r / uPersonalCanopy.w, 0.0, 1.2);
    float surface = uPersonalCanopy.z + 0.32 * (1.0 - pow(t, 1.5));
    float below = smoothstep(-0.12, 0.42, surface - p.y);
    return inside * below;
  }

  // Sealed rock cave inside the boulder. Soft edges inside, crisp cutoff at the
  // south stone lip (z ≈ 5.85) so torrential rain pours visibly right outside the mouth.
  float caveShield(vec3 p) {
    float inside = smoothstep(uCaveXZ.x - 0.16, uCaveXZ.x + 0.06, p.x);
    inside *= 1.0 - smoothstep(uCaveXZ.y - 0.06, uCaveXZ.y + 0.16, p.x);
    inside *= smoothstep(uCaveXZ.z - 0.16, uCaveXZ.z + 0.06, p.z);
    inside *= 1.0 - smoothstep(uCaveXZ.w - 0.04, uCaveXZ.w + 0.09, p.z);
    float below = smoothstep(-0.12, 0.55, uCaveY.y - p.y);
    return inside * below;
  }

  // Mid-level sailcloth/leaf awning over the sitting nook.
  float nookShield(vec3 p) {
    float inside = smoothstep(uNookXZ.x - 0.25, uNookXZ.x + 0.08, p.x);
    inside *= 1.0 - smoothstep(uNookXZ.y - 0.08, uNookXZ.y + 0.25, p.x);
    inside *= smoothstep(uNookXZ.z - 0.25, uNookXZ.z + 0.08, p.z);
    inside *= 1.0 - smoothstep(uNookXZ.w - 0.08, uNookXZ.w + 0.25, p.z);
    float below = smoothstep(-0.1, 0.6, uNookY.x - p.y);
    return inside * below;
  }

  // 2nd-floor Glass Skylight Pavilion dry pocket.
  float glassRoofShield(vec3 p) {
    float inside = smoothstep(uGlassXZ.x - 0.2, uGlassXZ.x + 0.08, p.x);
    inside *= 1.0 - smoothstep(uGlassXZ.y - 0.08, uGlassXZ.y + 0.2, p.x);
    inside *= smoothstep(uGlassXZ.z - 0.2, uGlassXZ.z + 0.08, p.z);
    inside *= 1.0 - smoothstep(uGlassXZ.w - 0.08, uGlassXZ.w + 0.2, p.z);
    float tz = clamp((p.z - uGlassY.z) / max(0.001, uGlassY.w - uGlassY.z), 0.0, 1.0);
    float roofY = mix(uGlassY.x, uGlassY.y, tz);
    float below = smoothstep(-0.08, 0.45, roofY - p.y);
    return inside * below;
  }

  // 2nd-floor Corrugated Tin Roof Pavilion dry pocket.
  float tinRoofShield(vec3 p) {
    float inside = smoothstep(uTinXZ.x - 0.2, uTinXZ.x + 0.08, p.x);
    inside *= 1.0 - smoothstep(uTinXZ.y - 0.08, uTinXZ.y + 0.2, p.x);
    inside *= smoothstep(uTinXZ.z - 0.2, uTinXZ.z + 0.08, p.z);
    inside *= 1.0 - smoothstep(uTinXZ.w - 0.08, uTinXZ.w + 0.2, p.z);
    float tz = clamp((p.z - uTinY.z) / max(0.001, uTinY.w - uTinY.z), 0.0, 1.0);
    float roofY = mix(uTinY.x, uTinY.y, tz);
    float below = smoothstep(-0.08, 0.45, roofY - p.y);
    return inside * below;
  }

  // Dry sandy cove directly beneath the stilt cabin's wooden deck planks.
  float underDeckShield(vec3 p) {
    float inside = smoothstep(uUnderDeckXZ.x - 0.35, uUnderDeckXZ.x + 0.15, p.x);
    inside *= 1.0 - smoothstep(uUnderDeckXZ.y - 0.15, uUnderDeckXZ.y + 0.35, p.x);
    inside *= smoothstep(uUnderDeckXZ.z - 0.35, uUnderDeckXZ.z + 0.15, p.z);
    inside *= 1.0 - smoothstep(uUnderDeckXZ.w - 0.18, uUnderDeckXZ.w + 0.28, p.z);
    float below = smoothstep(-0.08, 0.55, uUnderDeckY - p.y);
    return inside * below;
  }

  // Dry pocket beneath the stretched woven burlap canopy on the boulder's 2nd-floor terrace.
  float burlapShield(vec3 p) {
    float ruffle = 0.06 * sin(p.z * 3.4 + p.x * 1.9) + 0.03 * sin(p.x * 6.8 - p.z * 2.5);
    float inside = smoothstep(uBurlapXZ.x - 0.22, uBurlapXZ.x + 0.10, p.x);
    inside *= 1.0 - smoothstep(uBurlapXZ.y - 0.10, uBurlapXZ.y + 0.22, p.x);
    inside *= smoothstep(uBurlapXZ.z - 0.22, uBurlapXZ.z + 0.10, p.z);
    inside *= 1.0 - smoothstep(uBurlapXZ.w - 0.10, uBurlapXZ.w + 0.22, p.z);
    float u = clamp(abs(p.x - uBurlapY.z) / max(0.1, uBurlapY.w), 0.0, 1.0);
    float roofY = mix(uBurlapY.x, uBurlapY.y, u) + ruffle;
    float below = smoothstep(-0.10, 0.45, roofY - p.y);
    return inside * below;
  }

  // Dry pocket beneath the curved arched bamboo-ribbed dark oilcloth hood on the moored fishing boat.
  float raftShield(vec3 p) {
    float ruffle = 0.035 * sin(p.z * 4.2 + p.x * 2.1) + 0.018 * sin(p.x * 7.2 - p.z * 2.9);
    float inside = smoothstep(uRaftXZ.x - 0.14, uRaftXZ.x + 0.08, p.x);
    inside *= 1.0 - smoothstep(uRaftXZ.y - 0.08, uRaftXZ.y + 0.14, p.x);
    inside *= smoothstep(uRaftXZ.z - 0.16, uRaftXZ.z + 0.08, p.z);
    inside *= 1.0 - smoothstep(uRaftXZ.w - 0.08, uRaftXZ.w + 0.16, p.z);
    float u = clamp(abs(p.x - uRaftY.z) / max(0.1, uRaftY.w), 0.0, 1.0);
    float arch = sqrt(max(0.0, 1.0 - u * u));
    float roofY = mix(uRaftY.y, uRaftY.x, arch) + ruffle;
    float below = smoothstep(-0.08, 0.34, roofY - p.y);
    return inside * below;
  }

  // Dry fine-sand cove tucked beneath the overhanging banana-leaf refuge rock slab.
  float refugeCoveShield(vec3 p) {
    float inside = smoothstep(uRefugeCoveXZ.x - 0.35, uRefugeCoveXZ.x + 0.2, p.x);
    inside *= 1.0 - smoothstep(uRefugeCoveXZ.y - 0.2, uRefugeCoveXZ.y + 0.35, p.x);
    inside *= smoothstep(uRefugeCoveXZ.z - 0.35, uRefugeCoveXZ.z + 0.2, p.z);
    inside *= 1.0 - smoothstep(uRefugeCoveXZ.w - 0.2, uRefugeCoveXZ.w + 0.35, p.z);
    float below = smoothstep(-0.1, 0.55, uRefugeCoveY - p.y);
    return inside * below;
  }

  // Chapter XI: Dry expedition rain-fly storm tent & campfire shelter directly below the lighthouse.
  float tentShield(vec3 p) {
    float inside = smoothstep(uTentXZ.x - 0.18, uTentXZ.x + 0.10, p.x);
    inside *= 1.0 - smoothstep(uTentXZ.y - 0.10, uTentXZ.y + 0.16, p.x);
    inside *= smoothstep(uTentXZ.z - 0.18, uTentXZ.z + 0.10, p.z);
    inside *= 1.0 - smoothstep(uTentXZ.w - 0.10, uTentXZ.w + 0.18, p.z);
    float u = clamp(abs(p.z - uTentY.z) / max(0.1, uTentY.w), 0.0, 1.0);
    float roofY = mix(uTentY.x, uTentY.y, pow(u, 1.45));
    float below = smoothstep(-0.08, 0.38, roofY - p.y);
    float aboveFloor = smoothstep(uTentY.y - 2.2, uTentY.y - 1.4, p.y);
    return inside * below * aboveFloor;
  }

  // Chapter XI: Dry interior spiral stairwell & panoramic glass lantern room inside the modern lighthouse.
  float lighthouseShield(vec3 p) {
    float d = length(p.xz - uLighthouseXZ.xy);
    float inside = 1.0 - smoothstep(uLighthouseXZ.z - 0.25, uLighthouseXZ.z + 0.18, d);
    float band = smoothstep(uLighthouseY.x - 0.5, uLighthouseY.x + 0.3, p.y)
      * (1.0 - smoothstep(uLighthouseY.y - 0.4, uLighthouseY.y + 0.2, p.y));
    return inside * band;
  }

  float rainShield(vec3 p) {
    return clamp(
      roofShield(p) + canopyShield(p) + shelterShield(p) + caveShield(p) + nookShield(p) +
      glassRoofShield(p) + tinRoofShield(p) + underDeckShield(p) + burlapShield(p) +
      raftShield(p) + refugeCoveShield(p) + tentShield(p) + lighthouseShield(p) + personalShield(p),
      0.0,
      1.0
    );
  }

  // How much warm lantern light reaches this point. Two physical fixtures plus
  // a forward-scatter boost when the drop sits between the eye and the fire.
  // A lantern lights the rain below it far more than the sky above it, so the
  // glow falls off vertically as well as radially.
  float lampGlow(vec3 p) {
    float d1 = distance(p, uLampPos);
    float d2 = distance(p, uLampPos2);
    float d3 = distance(p, uLampPos3);
    float d4 = distance(p, uLampPos4);
    float g =
      uLampGain.x / (1.0 + d1 * d1 * 0.16) +
      uLampGain.y / (1.0 + d2 * d2 * 0.12) +
      2.25 / (1.0 + d3 * d3 * 0.055) +
      1.45 / (1.0 + d4 * d4 * 0.095);
    float above = smoothstep(3.0, -0.5, p.y - max(max(uLampPos.y, uLampPos2.y), max(uLampPos3.y, uLampPos4.y)));
    g *= 0.42 + 0.58 * above;
    vec3 toEye = normalize(uCamPos - p);
    vec3 toLamp = normalize(uLampPos - p);
    float forward = pow(max(dot(toEye, toLamp), 0.0), 3.0);
    g *= 0.88 + 0.65 * forward;
    g *= 0.94 + 0.06 * sin(uTime * 8.7) + 0.04 * sin(uTime * 19.3 + 0.6);
    return clamp(g, 0.0, 2.2);
  }

  // Expand a world-space head/tail pair into a screen-facing ribbon and project
  // it. Width is physical in world units, but never thinner than minPx pixels,
  // so the streak is crisp at any distance instead of dissolving into aliasing.
  vec4 streakQuad(vec3 head, vec3 tail, float width, float minPx, vec2 corner) {
    vec4 vHead = viewMatrix * vec4(head, 1.0);
    vec4 vTail = viewMatrix * vec4(tail, 1.0);
    vec3 vPos = mix(vTail.xyz, vHead.xyz, corner.y);
    vec3 axis = vHead.xyz - vTail.xyz;
    float axisLen = length(axis);
    axis = axisLen > 1e-5 ? axis / axisLen : vec3(0.0, -1.0, 0.0);
    vec3 toEye = normalize(-vPos);
    vec3 side = cross(axis, toEye);
    float sideLen = length(side);
    side = sideLen > 1e-5 ? side / sideLen : vec3(1.0, 0.0, 0.0);
    float depth = max(0.05, -vPos.z);
    float widthNow = max(width, (minPx * depth) / max(1.0, uPointScale));
    float taper = mix(0.32, 1.0, smoothstep(0.0, 0.42, corner.y));
    return projectionMatrix * vec4(vPos + side * (corner.x * widthNow * 0.5 * taper), 1.0);
  }
`;

// ---------------------------------------------------------------------------
// Rain streaks
// ---------------------------------------------------------------------------

const RAIN_VERT = /* glsl */ `
  precision highp float;

  attribute vec3 aBase;   // world-anchored x/z, phase in y
  attribute vec2 aSeed;   // speed seed, brightness / density seed
  attribute vec2 aCorner; // x: across (-1..1), y: along the streak (0 tail, 1 head)

  ${RAIN_COMMON}

  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    // Each drop owns a CONSTANT fall speed: an integer number of fall cycles
    // per DROP_CYCLE, so the integrated clock can wrap without a pop. Position
    // is distance = speed * clock, and the clock only ever advances, therefore
    // the drop can never reverse direction. Gusts change the clock rate (below)
    // rather than being multiplied into the absolute time.
    float cycles = floor(mix(CYCLES_MIN, CYCLES_MAX, aSeed.x) + 0.5);
    float speed = HEIGHT * cycles / DROP_CYCLE;
    float fall = mod(aBase.y * HEIGHT + uDropClock * speed, HEIGHT);
    float y = uCamPos.y + TOP - fall;

    // World-anchored cells wrapped around the camera: drops stay still in the
    // world while the camera moves, so no visible "rain follows the player" pop.
    vec2 rel = mod(aBase.xz - uCamPos.xz + BOX, 2.0 * BOX) - BOX;
    vec3 head = vec3(uCamPos.x + rel.x, y, uCamPos.z + rel.y);

    // Gusts shear the fall direction, and each drop feels a slightly different
    // gust so the rain does not look like a rigid comb. gustAt() is the same
    // travelling front the curtains use, so the whole storm leans together as
    // the gust sweeps past.
    float gustLocal = gustAt(head);
    float gustNow = clamp(0.52 + 0.48 * clamp(uGust, 0.0, 1.8), 0.2, 1.35);
    // Per-drop turbulence: in a squall the drops are not a rigid comb, they
    // jostle and swirl, so each one gets its own slant/speed wobble.
    float wobble = 0.80 + 0.20 * sin(uTime * 0.43 + aSeed.y * 6.2831 + aBase.y * 2.7)
      + 0.10 * sin(uTime * 1.9 + aSeed.x * 17.0);
    float localGust = gustNow * wobble;
    float slantBoost = 1.0 + 0.34 * gustLocal;
    float vSpeed = speed * uDropSpeed * (1.0 + 0.10 * min(gustLocal, 1.6));
    vec2 boil = vec2(
      sin(uTime * 0.37 + aSeed.y * 21.0),
      sin(uTime * 0.53 + aSeed.x * 13.0 + 2.4)
    ) * (0.30 * gustLocal);
    vec3 fallDir = normalize(vec3(
      (uWind.x * localGust + boil.x) * slantBoost,
      -vSpeed,
      (uWind.y * localGust + boil.y) * slantBoost
    ));
    float len = vSpeed * EXPOSURE * (0.72 + 0.62 * aSeed.y) * (0.82 + 0.3 * uRain)
      * (0.88 + 0.32 * min(gustLocal, 1.8));
    vec3 tail = head - fallDir * len;

    float along = aCorner.y;
    vec3 worldPos = mix(tail, head, along);
    vec4 vHead = viewMatrix * vec4(head, 1.0);
    vec4 vTail = viewMatrix * vec4(tail, 1.0);
    // Cull streaks that would cross the near plane: they would fill the screen
    // with a single ribbon and are not readable anyway.
    if (vHead.z > -0.12 || vTail.z > -0.12) {
      vAlpha = 0.0;
      vUv = aCorner;
      vColor = vec3(0.0);
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float depth = max(0.06, -mix(vTail.z, vHead.z, along));

    vec4 clip = streakQuad(head, tail, WIDTH, MIN_PX, aCorner);

    float density = smoothstep(aSeed.y - 0.16, aSeed.y + 0.16, uRain * 1.06)
      * (0.82 + 0.34 * min(gustLocal, 1.7));
    float shield = rainShield(worldPos);
    float warm = lampGlow(worldPos);

    // Keep the layer edges (box wrap and vertical band) invisible.
    float verticalEdge = smoothstep(0.0, 1.6, fall) * (1.0 - smoothstep(HEIGHT - 2.2, HEIGHT - 0.2, fall));
    float lateralEdge = 1.0 - smoothstep(BOX * 0.84, BOX * 0.99, max(abs(rel.x), abs(rel.y)));
    float radial = length(vec3(rel.x, y - uCamPos.y, rel.y));
    float radialFade = 1.0 - smoothstep(RADIAL_IN, RADIAL_OUT, radial);
    float nearFade = smoothstep(NEAR_IN, NEAR_OUT, depth);

    float twinkle = 0.84 + 0.16 * sin(uTime * (2.6 + aSeed.x * 5.2) + aSeed.y * 37.0);
    float brightness = (0.44 + warm * 1.72) * twinkle * (0.78 + uFlash * 2.5)
      * (0.90 + 0.18 * min(gustLocal, 1.8)) * (1.0 - 0.10 * uGustMist);

    vAlpha = LAYER_ALPHA * density * brightness * (1.0 - shield) * verticalEdge * lateralEdge * radialFade * nearFade;

    vec3 col = uDropColor * (0.52 + 0.78 * aSeed.y);
    // Low-angle twilight / daylight sky-scatter rim light on rain streaks looking toward the sun!
    vec3 toDrop = normalize(worldPos - uCamPos + vec3(0.0001));
    float sunRim = pow(max(dot(toDrop, uSunDir), 0.0), 2.8) * uSunRimGain;
    col = mix(col, uSunTint * (0.85 + 0.45 * aSeed.y), clamp(sunRim * 0.65, 0.0, 0.62));
    col += uSunTint * sunRim * 0.24;
    col = mix(col, uLampColor * 1.28, clamp(warm * 1.15, 0.0, 0.90));
    col += uFlashColor * uFlash * (0.40 + 1.15 * aSeed.y);
    vColor = col;
    vUv = aCorner;
    if (vAlpha < 0.0015) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    gl_Position = clip;
  }
`;

const RAIN_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    // Silky Gaussian filament cross-section: eliminates flat white "chalk stick"
    // edges and reads as real motion-blurred silver/amber rain streaks.
    float across = abs(vUv.x);
    float core = exp(-across * across * 4.8) * (1.0 - smoothstep(0.72, 1.0, across));
    float body = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.84, 1.0, vUv.y));
    float head = smoothstep(0.76, 0.92, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));
    float a = vAlpha * core * (body * 0.85 + head * 0.42);
    if (a < 0.002) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

// ---------------------------------------------------------------------------
// Gust curtains: wind-bent, turbulent, tapered rain veils + mist banks
// ---------------------------------------------------------------------------
// The old "sheets" were flat cards with fixed vertical columns, which read as
// dead strips of texture hanging over the sea. These cards are ribbons
// subdivided into segments so the vertex shader can actually bend them in the
// wind, and the fragment grows a procedural field of slanted, tapered streaks
// (or roiling mist) that evolves with a seamless wrapped clock. Per-card
// envelopes fade them in and out, and the world-space gust front lights each
// card as it sweeps past, so the whole curtain volume breathes with the squall.

const CURTAIN_VERT = /* glsl */ `
  precision highp float;

  attribute vec3 aBase;   // world-anchored x/z, height phase in y
  attribute vec4 aSeed;   // half width, half height, brightness, kind (0 rain, 1 mist)
  attribute vec2 aCorner; // x: side -1..1, y: 0 bottom .. 1 top

  ${RAIN_COMMON}

  varying vec2 vUv;
  varying vec4 vInfo;   // card seed, kind, base alpha, local gust
  varying float vSlant; // screen-space wind shear for this card
  varying float vWarm;

  void main() {
    float kind = aSeed.w;
    float cardSeed = hash11(aBase.x * 3.71 + aBase.z * 9.13 + kind * 17.0);
    vec2 rel = mod(aBase.xz - uCamPos.xz + SHEET_BOX, 2.0 * SHEET_BOX) - SHEET_BOX;
    float heightSpan = kind < 0.5 ? SHEET_HEIGHT : SHEET_HEIGHT + 10.0;
    float camFloor = max(0.75, min(SHEET_BASE_Y, uCamPos.y - 1.8));
    float baseY = kind < 0.5 ? camFloor : max(0.15, camFloor - 3.6);
    float anchorY = baseY + aBase.y * heightSpan;
    vec3 anchor = vec3(uCamPos.x + rel.x, anchorY, uCamPos.z + rel.y);

    float gustLocal = gustAt(anchor);
    float depth = max(1.0, -(viewMatrix * vec4(anchor, 1.0)).z);
    float nearFade = kind < 0.5 ? smoothstep(5.0, 12.0, depth) : smoothstep(16.0, 30.0, depth);
    float farFade = 1.0 - 0.55 * smoothstep(45.0, 105.0, depth);

    // Per-card envelope: fade in, swell, fade out. Frequencies are integer
    // multiples of the wrapped evolution clock, so the loop is seamless.
    float envClock = uVeilClock * (6.2831853 / VEIL_CYCLE);
    float envRate = 1.0 + floor(cardSeed * 2.0);
    float env = 0.5 + 0.5 * sin(envClock * envRate + cardSeed * 37.0);
    env = smoothstep(0.06, 0.7, env);

    float gustGate = mix(0.4, 1.0, uGustArrival);
    float kindGain = kind < 0.5 ? (0.12 + 0.38 * uRain) : (0.08 + 0.32 * uGustMist);
    float alpha0 = aSeed.z * nearFade * farFade * env * gustGate * kindGain
      * (0.28 + 0.62 * min(gustLocal, 1.7));

    // Wind-bent ribbon: taper both ends, bend the whole card, add gust flutter.
    float t = aCorner.y;
    float side = aCorner.x;
    float taper = mix(0.4, 1.0, sin(3.14159265 * t));
    float halfW = aSeed.x * taper * (0.9 + 0.16 * min(gustLocal, 1.7));
    float halfH = aSeed.y * (1.0 + 0.08 * min(gustLocal, 1.7));
    float leanGain = (0.10 + 0.30 * clamp(uGust, 0.0, 1.6)) * (0.55 + 0.45 * uGustArrival);
    float bend = leanGain * halfH * (t * 2.0 - 1.0);
    bend += 0.055 * halfH * sin(t * 4.7 + envClock * 2.0 + cardSeed * 11.0);
    bend += 0.075 * halfH * sin(t * 8.3 - envClock * 3.0 + cardSeed * 23.0)
      * clamp(uGust, 0.0, 1.6);

    vec4 va = viewMatrix * vec4(anchor, 1.0);
    va.x += side * halfW + bend;
    va.y += (t * 2.0 - 1.0) * halfH;

    // Screen-space wind shear for the streak field: project the world wind onto
    // the camera's right axis so the slant follows the view, not world x only.
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 worldWind = vec3(uWind.x, 0.0, uWind.y);
    float windScreenX = dot(worldWind, camRight);
    vSlant = clamp(windScreenX / 17.0, -0.95, 0.95) * 0.62 * (2.0 * halfH) / max(0.7, halfW);

    vUv = vec2(side, t);
    vInfo = vec4(cardSeed, kind, alpha0, gustLocal);
    vWarm = clamp(lampGlow(anchor), 0.0, 1.2);
    gl_Position = projectionMatrix * va;
  }
`;

const CURTAIN_FRAG = /* glsl */ `
  precision highp float;

  uniform float uSheetClock;
  uniform float uVeilClock;
  uniform float uRain;
  uniform float uGust;
  uniform float uGustMist;
  uniform float uFlash;
  uniform vec3 uSheetColor;
  uniform vec3 uLampColor;
  uniform vec3 uFlashColor;

  varying vec2 vUv;
  varying vec4 vInfo;
  varying float vSlant;
  varying float vWarm;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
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
    float v = 0.5 * vnoise(p);
    p = p * 2.04 + vec2(11.3, 7.1);
    v += 0.25 * vnoise(p);
    p = p * 2.02 + vec2(5.7, 13.9);
    v += 0.125 * vnoise(p);
    return v / 0.875;
  }

  void main() {
    float seed = vInfo.x;
    float kind = vInfo.y;
    float alpha0 = vInfo.z;
    float gustLocal = vInfo.w;
    if (alpha0 < 0.0025) discard;

    float side = vUv.x;
    float t = vUv.y;
    float yDown = 1.0 - t;
    float envClock = uVeilClock * (6.2831853 / VEIL_CYCLE);
    // Soft bell-curve horizontal & vertical feather so billboard edges are invisible.
    float sideFade = pow(max(0.0, 1.0 - side * side), 1.75);
    float edge = sideFade
      * smoothstep(0.0, 0.20, t)
      * (1.0 - smoothstep(0.76, 1.0, t));

    float a;
    if (kind < 0.5) {
      // --- organic volumetric rain-squall veil (NO parallel barcode stripes!) ---
      float scrollY = -uSheetClock * (14.0 / SHEET_CYCLE);
      float driftX = sin(envClock + seed * 19.0) * 0.22;
      vec2 baseUv = vec2((side - yDown * vSlant * 0.65) * 2.8 + driftX, yDown * 1.45 + scrollY * 0.14);
      float warp = fbm3(baseUv * 0.85 + vec2(seed * 17.0, 3.1)) - 0.5;
      // Stretched soft rain wisps + misty downpour body.
      float wispA = fbm3(vec2(baseUv.x * 2.6 + warp * 1.4, baseUv.y * 0.55 + scrollY * 0.42 + seed * 9.0));
      float wispB = fbm3(vec2(baseUv.x * 4.8 - warp * 0.9, baseUv.y * 0.95 + scrollY * 0.65 + seed * 23.0));
      float veilBody = smoothstep(0.32, 0.78, wispA * 0.68 + wispB * 0.32);
      float fineRain = smoothstep(0.44, 0.84, wispB);
      a = (veilBody * 0.032 + fineRain * 0.022) * alpha0 * edge * (0.45 + 0.55 * min(gustLocal, 1.8));
    } else {
      // --- drifting sea mist bank --------------------------------------------
      vec2 mUv = vec2(side * 1.65 + sin(envClock + seed * 7.0) * 0.3, yDown * 1.8 - uVeilClock * 0.06);
      float m1 = fbm3(mUv + vec2(seed * 13.0, 5.2));
      float m2 = fbm3(mUv * 2.1 - vec2(m1 * 0.9, seed * 21.0));
      float mist = smoothstep(0.32, 0.82, m1 * 0.62 + m2 * 0.38);
      mist *= smoothstep(0.0, 0.28, t) * (1.0 - smoothstep(0.68, 1.0, t));
      a = mist * alpha0 * edge * 0.030;
    }

    vec3 col = mix(uSheetColor, uLampColor, clamp(vWarm * 0.75, 0.0, 0.8));
    col += uFlashColor * uFlash * 0.55;
    col *= 0.86 + 0.28 * min(gustLocal, 1.6);
    if (a < 0.0012) discard;
    gl_FragColor = vec4(col, a);
  }
`;

// ---------------------------------------------------------------------------
// Splash rings on the deck and rail tops
// ---------------------------------------------------------------------------

const SPLASH_VERT = /* glsl */ `
  precision highp float;

  attribute vec3 aBase;
  attribute vec4 aSeed;   // phase, rate seed, size, visibility threshold
  attribute vec2 aCorner;

  ${RAIN_COMMON}

  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;
  varying float vPhase;
  varying float vSeed;

  void main() {
    // Integer splash loops per SPLASH_CYCLE: random per site, wrapped clock, so
    // rings pop and expand forward only and their resets are spread out.
    float loops = floor(9.6 + aSeed.y * 22.4 + 0.5);
    float phase = fract(uSplashClock * (loops / SPLASH_CYCLE) + aSeed.x);
    float size = aSeed.z * (0.55 + 0.6 * uRain);
    float presence = smoothstep(aSeed.w - 0.12, aSeed.w + 0.12, uRain * 1.04) * (0.72 + 0.45 * clamp(uGust, 0.0, 1.7));
    vec3 p = aBase + vec3(aCorner.x * size, 0.0, aCorner.y * size);
    float shield = rainShield(aBase + vec3(0.0, 0.02, 0.0));
    float warm = lampGlow(aBase + vec3(0.0, 0.06, 0.0));
    float fade = smoothstep(0.0, 0.05, phase) * (1.0 - smoothstep(0.35, 0.95, phase));
    vAlpha = presence * fade * (1.0 - shield) * (0.2 + warm * 1.6) * (0.8 + uFlash * 1.7)
      * (0.5 + 0.5 * uRain) * (0.85 + 0.3 * clamp(uGust, 0.0, 1.7));
    vColor = mix(uSplashColor, uLampColor * 1.35, clamp(warm * 1.05, 0.0, 0.9)) + uFlashColor * uFlash * 0.45;
    vUv = aCorner;
    vPhase = phase;
    vSeed = aSeed.x;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const SPLASH_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;
  varying float vPhase;
  varying float vSeed;

  void main() {
    float rr = length(vUv);
    if (rr > 1.0) discard;
    float ringR = mix(0.08, 0.84, pow(vPhase, 0.42));
    float thick = mix(0.09, 0.028, vPhase) * (0.7 + 0.6 * vSeed);
    float ang = atan(vUv.y, vUv.x);
    float wobble = 0.016 * sin(ang * 6.0 + vSeed * 23.0) + 0.01 * sin(ang * 11.0 - vSeed * 7.0);
    float band = 1.0 - smoothstep(0.0, thick, abs(rr - ringR + wobble));
    float angular = 0.5 + 0.5 * sin(ang * 3.0 + vSeed * 17.0 + vPhase * 4.0);
    float ring = band * (0.55 + 0.45 * angular);
    float innerR = mix(0.04, 0.5, pow(vPhase, 0.42));
    float inner = (1.0 - smoothstep(0.0, thick * 0.7, abs(rr - innerR))) * 0.2 * (1.0 - vPhase);
    float impact = pow(1.0 - vPhase, 10.0) * (1.0 - smoothstep(0.0, 0.2, rr));
    float spray = (1.0 - smoothstep(0.0, 1.0, rr)) * pow(1.0 - vPhase, 2.0) * 0.09;
    float spikes = pow(max(0.0, sin(ang * 7.0 + vSeed * 41.0)), 6.0)
      * (1.0 - smoothstep(ringR - 0.05, ringR + 0.3, rr)) * (1.0 - vPhase) * 0.3;
    float a = (ring * 0.9 + inner + impact * 2.6 + spray + spikes) * vAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

// ---------------------------------------------------------------------------
// Crown droplets thrown up by a splash
// ---------------------------------------------------------------------------

const CROWN_VERT = /* glsl */ `
  precision highp float;

  attribute vec3 aBase;
  attribute vec4 aSeed;   // phase, rate seed, size, visibility threshold
  attribute vec3 aCorner; // x: across, y: along, z: droplet index

  ${RAIN_COMMON}

  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    // Same clock and loops as the ring shader, so crowns stay in step with the
    // impact that threw them up.
    float loops = floor(9.6 + aSeed.y * 22.4 + 0.5);
    float phase = fract(uSplashClock * (loops / SPLASH_CYCLE) + aSeed.x);
    float life = smoothstep(0.0, 0.035, phase) * (1.0 - smoothstep(0.15, 0.3, phase));

    float id = aCorner.z;
    float h1 = hash11(id * 7.7 + aSeed.x * 41.0 + 1.0);
    float h2 = hash11(id * 3.3 + aSeed.y * 23.0 + 5.0);
    float h3 = hash11(id * 1.9 + aSeed.x * 13.0 + 9.0);
    float ang = h1 * 6.2831853;
    vec3 launch = vec3(cos(ang) * (0.1 + h2 * 0.22), 0.38 + h3 * 0.55, sin(ang) * (0.1 + h2 * 0.22));
    vec3 gravity = vec3(0.0, -9.8, 0.0);
    float t = phase * 0.55;
    vec3 p = aBase + launch * t + gravity * (0.5 * t * t);
    vec3 vel = launch + gravity * t;
    float vlen = length(vel);
    vec3 dir = vlen > 0.02 ? vel / vlen : vec3(0.0, 1.0, 0.0);
    vec3 tail = p - dir * 0.011;

    float presence = smoothstep(aSeed.w - 0.12, aSeed.w + 0.12, uRain * 1.04) * (0.72 + 0.45 * clamp(uGust, 0.0, 1.7));
    float shield = rainShield(aBase);
    float warm = lampGlow(aBase);
    vAlpha = presence * life * (1.0 - shield) * (0.55 + warm * 1.25) * (0.75 + uFlash * 1.8)
      * (0.85 + 0.35 * clamp(uGust, 0.0, 1.7));
    vColor = mix(uSplashColor, uLampColor, clamp(warm * 0.8, 0.0, 0.8)) + uFlashColor * uFlash * 0.4;
    vUv = aCorner.xy;
    gl_Position = streakQuad(p, tail, 0.004, 1.7, aCorner.xy);
  }
`;

const POINT_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    float across = abs(vUv.x);
    float core = 1.0 - smoothstep(0.2, 1.0, across);
    float along = smoothstep(0.0, 0.3, vUv.y) * (1.0 - smoothstep(0.7, 1.0, vUv.y));
    float a = vAlpha * core * along;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

// ---------------------------------------------------------------------------
// Heavy drips off the eaves and the umbrella rim
// ---------------------------------------------------------------------------

const DRIP_VERT = /* glsl */ `
  precision highp float;

  attribute vec4 aBase;   // x, start y, z, phase
  attribute vec3 aSeed;   // rate seed, width seed, brightness seed
  attribute vec2 aCorner;

  ${RAIN_COMMON}

  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    // Integer drip loops per DRIP_CYCLE; the wrapped integrated clock makes the
    // drip fall monotonically and its (invisible) reset seamless.
    float loops = floor(DRIP_CYCLE / (1.1 + aSeed.x * 1.1) + 0.5);
    float period = DRIP_CYCLE / loops;
    float t = fract(uDripClock / period + aBase.w);
    float ease = t * t;
    float speed = (aBase.y - DRIP_FLOOR) * 2.0 * t / period;
    vec3 head = vec3(aBase.x, mix(aBase.y, DRIP_FLOOR, ease), aBase.z);
    vec3 tail = head + vec3(0.0, 0.014 + speed * 0.012, 0.0);

    float depth = max(0.06, -(viewMatrix * vec4(head, 1.0)).z);
    float warm = lampGlow(head);
    float fade = smoothstep(0.0, 0.07, t) * (1.0 - smoothstep(0.84, 0.98, t));
    float nearFade = smoothstep(0.35, 1.3, depth);

    vAlpha = fade * nearFade * (0.11 + warm * 0.68) * (0.75 + uFlash * 0.8)
      * (0.55 + aSeed.z * 0.45) * (0.8 + 0.4 * clamp(uGust, 0.0, 1.7));
    vColor = mix(uDropColor * 1.02, uLampColor * 1.15, clamp(warm * 0.72, 0.0, 0.9)) + uFlashColor * uFlash * 0.3;
    vUv = aCorner;
    gl_Position = streakQuad(head, tail, 0.0032 + aSeed.y * 0.0026, 1.15, aCorner);
  }
`;

const DRIP_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    float across = abs(vUv.x);
    float body = exp(-across * across * 5.2);
    float along = smoothstep(0.0, 0.5, vUv.y) * (1.0 - smoothstep(0.68, 1.0, vUv.y));
    float head = smoothstep(0.6, 0.92, vUv.y) * (1.0 - smoothstep(0.93, 1.0, vUv.y));
    float a = (body * along * 0.48 + head * body * 0.78) * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

// ---------------------------------------------------------------------------
// CPU-side helpers
// ---------------------------------------------------------------------------

/** Soft 0..1 weight: is this deck point actually exposed to the sky? */
function exposedAt(x, z) {
  const roofDx = Math.max(HUT.roofMinX - x, 0, x - HUT.roofMaxX);
  const roofDz = Math.max(HUT.eaveBackZ - z, 0, z - HUT.eaveFrontZ);
  const outsideRoof = Math.hypot(roofDx, roofDz);
  const canopyDist = Math.hypot(x - CANOPY_X, z - CANOPY_Z);
  const outsideCanopy = Math.max(0, canopyDist - CANOPY_R * 0.94);
  return clamp(Math.min(outsideRoof, outsideCanopy) / 0.55, 0, 1);
}

/** Y of the umbrella fabric at a given world x/z (matches canopyShield()). */
function canopySurfaceY(x, z) {
  const dx = x - CANOPY_X;
  const dz = z - CANOPY_Z;
  const r = Math.hypot(dx, dz);
  const t = clamp(r / CANOPY_R, 0, 1.25);
  return CANOPY_Y - 0.66 * Math.pow(t, 1.38) - 0.035 * dx - 0.0998 * dz;
}

// ---------------------------------------------------------------------------
// StormRain
// ---------------------------------------------------------------------------

export class StormRain {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'rain';
    scene.add(this.group);

    this.time = 0;
    // Integrated monotone clocks, all wrapped by their shader's cycle period.
    this.dropClock = 0;
    this.sheetClock = 0;
    this.veilClock = 0;
    this.splashClock = 0;
    this.dripClock = 0;
    this.splashTime = 0; // legacy mirror of splashClock for older debug tools
    this.gustSpeed = 1;
    this.umbrellaOpen = true;
    this.targetRain = 0.8;
    this.rainLevel = 0.8;
    this.gust = 1;
    this.rng = mulberry32(771);

    // Coherent gust schedule: calm periods, then a front that sweeps downwind
    // with an attack / hold / decay envelope. The front is a *travelling* wave,
    // so the rain visibly arrives at the camera and eases after it passes.
    this.gustEnv = 0.1;
    this.gustPhase = 'calm';
    this.gustTimer = 1.4;
    this.gustAttack = 0.8;
    this.gustHold = 1.6;
    this.gustDecay = 2.2;
    this.gustPeak = 0.9;
    this.gustFrontPos = -30;
    this.gustFrontSpeed = 18;
    this.gustFrontWidth = 11.0;
    this.gustDirX = 0.96;
    this.gustDirZ = 0.30;
    this.gustTargetDirX = 0.96;
    this.gustTargetDirZ = 0.30;
    this.gustArrival = 0;
    this.gustMist = 0;
    this.gustCount = 0;
    this.gustRng = mulberry32(9187);
    this.personalCanopy = { x: 0, y: -1000, z: 0, radius: 0, open: false };

    this.shared = {
      uTime: { value: 0 },
      uDropClock: { value: 0 },
      uDropSpeed: { value: 1 },
      uSheetClock: { value: 0 },
      uVeilClock: { value: 0 },
      uSplashClock: { value: 0 },
      uDripClock: { value: 0 },
      uRain: { value: this.rainLevel },
      uWind: { value: new THREE.Vector2(4.2, 1.4) },
      uGust: { value: 1 },
      uGustFront: { value: new THREE.Vector4(0.96, 0.3, -1000, 11.0) },
      uGustArrival: { value: 0 },
      uGustMist: { value: 0 },
      uPersonalCanopy: { value: new THREE.Vector4(0, -1000, 0, 0) },
      uFlash: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uPointScale: { value: 760 },
      uDropColor: { value: new THREE.Color('#9db9c7') },
      uSplashColor: { value: new THREE.Color('#b7c8ce') },
      uSheetColor: { value: new THREE.Color('#8ea6b4') },
      uLampColor: { value: new THREE.Color('#ffc386') },
      uFlashColor: { value: new THREE.Color('#d7e6ff') },
      uLampPos: { value: TABLE_LAMP.clone() },
      uLampPos2: { value: PORCH_LAMP.clone() },
      uLampPos3: { value: new THREE.Vector3(22.46, DECK_Y + 2.85, 7.18) },
      uLampPos4: { value: new THREE.Vector3(18.6, DECK_Y + 3.05, 5.2) },
      uLampGain: { value: new THREE.Vector3(1.35, 1.55, 0) },
      uCanopy: { value: new THREE.Vector4(CANOPY_X, CANOPY_Y, CANOPY_Z, CANOPY_R) },
      uRoofBounds: { value: new THREE.Vector4(HUT.roofMinX, HUT.roofMaxX, HUT.eaveFrontZ, HUT.eaveBackZ) },
      uRoofHeights: { value: new THREE.Vector4(EAVE_Y, RIDGE_Y, HUT.ridgeZ, 0) },
      uRefugeXZ: {
        value: new THREE.Vector4(REFUGE_ROOF.minX, REFUGE_ROOF.maxX, REFUGE_ROOF.minZ, REFUGE_ROOF.maxZ),
      },
      uRefugeY: {
        value: new THREE.Vector4(REFUGE_ROOF.eaveX, REFUGE_ROOF.eaveY, REFUGE_ROOF.ridgeX, REFUGE_ROOF.ridgeY),
      },
      uCaveXZ: {
        value: new THREE.Vector4(REFUGE_CAVE.minX, REFUGE_CAVE.maxX, REFUGE_CAVE.minZ, REFUGE_CAVE.maxZ),
      },
      uCaveY: { value: new THREE.Vector4(REFUGE_CAVE.floorY, REFUGE_CAVE.ceilingY, 0, 0) },
      uNookXZ: {
        value: new THREE.Vector4(REFUGE_NOOK.minX, REFUGE_NOOK.maxX, REFUGE_NOOK.minZ, REFUGE_NOOK.maxZ),
      },
      uNookY: { value: new THREE.Vector4(REFUGE_NOOK.ceilingY, 0, 0, 0) },
      uGlassXZ: {
        value: new THREE.Vector4(GLASS_CANOPY.minX - 0.08, GLASS_CANOPY.maxX + 0.08, GLASS_CANOPY.minZ - 0.08, GLASS_CANOPY.maxZ + 0.08),
      },
      uGlassY: {
        value: new THREE.Vector4(GLASS_CANOPY.backY + CABIN_LIFT, GLASS_CANOPY.frontY + CABIN_LIFT, GLASS_CANOPY.minZ, GLASS_CANOPY.maxZ),
      },
      uTinXZ: {
        value: new THREE.Vector4(TIN_CANOPY.minX - 0.1, TIN_CANOPY.maxX + 0.1, TIN_CANOPY.minZ - 0.1, TIN_CANOPY.maxZ + 0.1),
      },
      uTinY: {
        value: new THREE.Vector4(TIN_CANOPY.backY + CABIN_LIFT, TIN_CANOPY.frontY + CABIN_LIFT, TIN_CANOPY.minZ, TIN_CANOPY.maxZ),
      },
      uUnderDeckXZ: {
        value: new THREE.Vector4(DECK.minX, DECK.maxX, DECK.minZ, DECK.maxZ),
      },
      uUnderDeckY: {
        value: DECK_Y - DECK.thickness,
      },
      uBurlapXZ: {
        value: new THREE.Vector4(BURLAP_CANOPY.minX - 0.05, BURLAP_CANOPY.maxX + 0.05, BURLAP_CANOPY.minZ - 0.05, BURLAP_CANOPY.maxZ + 0.05),
      },
      uBurlapY: {
        value: new THREE.Vector4(
          BURLAP_CANOPY.ridgeY,
          BURLAP_CANOPY.eaveY,
          (BURLAP_CANOPY.minX + BURLAP_CANOPY.maxX) * 0.5,
          (BURLAP_CANOPY.maxX - BURLAP_CANOPY.minX) * 0.5
        ),
      },
      uRaftXZ: {
        value: new THREE.Vector4(
          REFUGE_RAFT_COVE.raft.minX - 0.04,
          REFUGE_RAFT_COVE.raft.maxX + 0.04,
          (REFUGE_RAFT_COVE.raft.canopyMinZ ?? REFUGE_RAFT_COVE.raft.minZ) - 0.14,
          (REFUGE_RAFT_COVE.raft.canopyMaxZ ?? REFUGE_RAFT_COVE.raft.maxZ) + 0.14
        ),
      },
      uRaftY: {
        value: new THREE.Vector4(
          REFUGE_RAFT_COVE.raft.ridgeY,
          REFUGE_RAFT_COVE.raft.baseY + (REFUGE_RAFT_COVE.raft.deckOffset ?? 0.50) + 0.36,
          REFUGE_RAFT_COVE.raft.x,
          (REFUGE_RAFT_COVE.raft.maxX - REFUGE_RAFT_COVE.raft.minX) * 0.5
        ),
      },
      uRefugeCoveXZ: {
        value: new THREE.Vector4(15.55, 21.2, 4.8, 9.65),
      },
      uRefugeCoveY: {
        value: 5.55,
      },
      uTentXZ: {
        value: new THREE.Vector4(HEADLAND.tent.minX, HEADLAND.tent.maxX, HEADLAND.tent.minZ, HEADLAND.tent.maxZ),
      },
      uTentY: {
        value: new THREE.Vector4(
          HEADLAND.tent.ridgeY + 0.08,
          HEADLAND.tent.eaveY,
          HEADLAND.tent.z,
          (HEADLAND.tent.maxZ - HEADLAND.tent.minZ) * 0.5
        ),
      },
      uLighthouseXZ: {
        value: new THREE.Vector4(HEADLAND.lighthouse.x, HEADLAND.lighthouse.z, HEADLAND.lighthouse.catwalkInnerR - 0.05, 0),
      },
      uLighthouseY: {
        value: new THREE.Vector2(HEADLAND.lighthouse.plinthY - 0.3, HEADLAND.lighthouse.galleryY + HEADLAND.lighthouse.lanternHeight + 0.2),
      },
      uSunDir: { value: new THREE.Vector3(-0.22, 0.34, 0.91).normalize() },
      uSunTint: { value: new THREE.Color('#8cb4cc') },
      uSunRimGain: { value: 0.14 },
    };
    // Kept for callers that used to reach into the material uniforms.
    this.uniforms = this.shared;
    this.materials = [];
    this.geometries = [];

    this.layers = [
      this.#buildStreakLayer({
        name: 'rain-near',
        count: 2600,
        box: 6.4,
        top: 8.0,
        height: 17.0,
        speedMin: 15.0,
        speedMax: 24.0,
        exposure: 0.031,
        width: 0.0044,
        minPx: 1.12,
        alpha: 0.34,
        radialIn: 4.4,
        radialOut: 6.4,
        nearIn: 1.35,
        nearOut: 2.8,
        order: 7,
      }),
      this.#buildStreakLayer({
        name: 'rain-mid',
        count: 11200,
        box: 18.0,
        top: 10.0,
        height: 24.0,
        speedMin: 13.0,
        speedMax: 20.0,
        exposure: 0.032,
        width: 0.0038,
        minPx: 0.85,
        alpha: 0.42,
        radialIn: 1000.0,
        radialOut: 1001.0,
        nearIn: 0.9,
        nearOut: 2.2,
        order: 6,
      }),
      this.#buildStreakLayer({
        name: 'rain-far',
        count: 5400,
        box: 55.0,
        top: 24.0,
        height: 52.0,
        speedMin: 12.0,
        speedMax: 19.0,
        exposure: 0.052,
        width: 0.022,
        minPx: 0.75,
        alpha: 0.22,
        radialIn: 1000.0,
        radialOut: 1001.0,
        nearIn: 4.5,
        nearOut: 10.0,
        order: 5,
      }),
    ];

    this.sheets = this.#buildCurtains();
    this.#buildSplashes();
    this.#buildDrips();
  }

  // -- construction ---------------------------------------------------------

  #register(name, object, order) {
    object.name = name;
    object.frustumCulled = false;
    object.renderOrder = order;
    this.group.add(object);
    return object;
  }

  #makeMaterial(name, vertexShader, fragmentShader, defines = {}) {
    const material = new THREE.ShaderMaterial({
      name,
      defines,
      uniforms: this.shared,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    this.materials.push(material);
    return material;
  }

  #buildStreakLayer(opts) {
    const rng = this.rng;
    const count = opts.count;
    const verts = count * 6;
    const base = new Float32Array(verts * 3);
    const seed = new Float32Array(verts * 2);
    const corner = new Float32Array(verts * 2);

    for (let i = 0; i < count; i++) {
      const bx = randRange(rng, -opts.box, opts.box);
      const bz = randRange(rng, -opts.box, opts.box);
      const phase = rng();
      const speedSeed = rng();
      const brightSeed = rng();
      for (let k = 0; k < 6; k++) {
        const v = i * 6 + k;
        base[v * 3] = bx;
        base[v * 3 + 1] = phase;
        base[v * 3 + 2] = bz;
        seed[v * 2] = speedSeed;
        seed[v * 2 + 1] = brightSeed;
        corner[v * 2] = CORNERS_STREAK[k][0];
        corner[v * 2 + 1] = CORNERS_STREAK[k][1];
      }
    }

    const geometry = new THREE.BufferGeometry();
    // The base buffer doubles as position so the renderer knows the draw count
    // without allocating a second, unused position array.
    const baseAttribute = new THREE.BufferAttribute(base, 3);
    geometry.setAttribute('position', baseAttribute);
    geometry.setAttribute('aBase', baseAttribute);
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 2));
    geometry.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
    this.geometries.push(geometry);

    const material = this.#makeMaterial(`storm-rain-${opts.name}`, RAIN_VERT, RAIN_FRAG, {
      BOX: f(opts.box),
      TOP: f(opts.top),
      HEIGHT: f(opts.height),
      DROP_CYCLE: f(DROP_CYCLE),
      // The old per-drop speed range is preserved, quantised so that every drop
      // crosses an integer number of fall heights per DROP_CYCLE. Emitted as
      // float literals so GLSL mix() resolves to the float overload.
      CYCLES_MIN: f(Math.max(1, Math.round((opts.speedMin * DROP_CYCLE) / opts.height))),
      CYCLES_MAX: f(Math.max(2, Math.round((opts.speedMax * DROP_CYCLE) / opts.height))),
      EXPOSURE: f(opts.exposure),
      WIDTH: f(opts.width),
      MIN_PX: f(opts.minPx),
      LAYER_ALPHA: f(opts.alpha),
      RADIAL_IN: f(opts.radialIn),
      RADIAL_OUT: f(opts.radialOut),
      NEAR_IN: f(opts.nearIn),
      NEAR_OUT: f(opts.nearOut),
    });

    return this.#register(opts.name, new THREE.Mesh(geometry, material), opts.order);
  }

  // Gust curtains: segmented billboards that bend in the wind. Placement is
  // polar so every card sits at a useful distance from the camera; the box wrap
  // used by the vertex shader keeps them around the player as they move.
  #buildCurtains() {
    const rng = this.rng;
    const SEGMENTS = 6;
    const cards = [];
    const pushCard = (kind, halfW, halfH, bright, rMin, rMax, yMin = 0.0, yMax = 1.0) => {
      const ang = randRange(rng, 0, TAU);
      const rad = randRange(rng, rMin, rMax);
      cards.push({
        x: Math.cos(ang) * rad,
        z: Math.sin(ang) * rad,
        y: randRange(rng, yMin, yMax),
        halfW,
        halfH,
        bright,
        kind,
      });
    };

    // Near-mid curtains: these are what make a gust read up close.
    for (let i = 0; i < 9; i++) {
      pushCard(
        0,
        randRange(rng, 1.5, 3.2),
        randRange(rng, 3.6, 7.0),
        randRange(rng, 0.26, 0.5),
        7,
        18,
        0.12,
        0.86
      );
    }
    // Main rain curtains across the sea.
    for (let i = 0; i < 15; i++) {
      pushCard(
        0,
        randRange(rng, 2.6, 5.6),
        randRange(rng, 6.5, 13.0),
        randRange(rng, 0.42, 0.9),
        16,
        48,
        0.0,
        1.0
      );
    }
    // Mist banks: wider, lower, softer; they thicken with every gust.
    for (let i = 0; i < 11; i++) {
      pushCard(
        1,
        randRange(rng, 5.5, 11.0),
        randRange(rng, 4.5, 9.5),
        randRange(rng, 0.4, 0.95),
        22,
        58,
        0.0,
        1.0
      );
    }

    const vertsPerCard = SEGMENTS * 6;
    const total = cards.length * vertsPerCard;
    const base = new Float32Array(total * 3);
    const seed = new Float32Array(total * 4);
    const corner = new Float32Array(total * 2);
    let v = 0;
    for (const card of cards) {
      for (let s = 0; s < SEGMENTS; s++) {
        const t0 = s / SEGMENTS;
        const t1 = (s + 1) / SEGMENTS;
        const quad = [
          [-1, t0],
          [1, t0],
          [1, t1],
          [-1, t0],
          [1, t1],
          [-1, t1],
        ];
        for (const [side, tt] of quad) {
          base[v * 3] = card.x;
          base[v * 3 + 1] = card.y;
          base[v * 3 + 2] = card.z;
          seed[v * 4] = card.halfW;
          seed[v * 4 + 1] = card.halfH;
          seed[v * 4 + 2] = card.bright;
          seed[v * 4 + 3] = card.kind;
          corner[v * 2] = side;
          corner[v * 2 + 1] = tt;
          v++;
        }
      }
    }

    const geometry = new THREE.BufferGeometry();
    const baseAttribute = new THREE.BufferAttribute(base, 3);
    geometry.setAttribute('position', baseAttribute);
    geometry.setAttribute('aBase', baseAttribute);
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    geometry.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
    this.geometries.push(geometry);

    const material = this.#makeMaterial('storm-rain-curtains', CURTAIN_VERT, CURTAIN_FRAG, {
      SHEET_BOX: '62.0',
      SHEET_BASE_Y: f(DECK_Y + 1.0),
      SHEET_HEIGHT: '15.0',
      SHEET_CYCLE: f(SHEET_CYCLE),
      VEIL_CYCLE: f(VEIL_CYCLE),
    });
    const mesh = this.#register('rain-sheets', new THREE.Mesh(geometry, material), 4);
    mesh.userData.cards = cards.length;
    return mesh;
  }

  // Splash sites: the exposed deck strips, the rail tops, and the drip lines
  // along the eave and the umbrella rim. Sites under cover are rejected with a
  // soft probability so the dry pocket never has a hard density edge.
  #splashSites() {
    const rng = this.rng;
    const sites = [];
    const accept = (x, z) => rng() < exposedAt(x, z);

    // Exposed deck boards.
    let guard = 0;
    while (sites.length < 780 && guard < 110000) {
      guard++;
      const x = randRange(rng, -5.25, 5.25);
      const z = randRange(rng, -5.05, 5.05);
      if (!accept(x, z)) continue;
      sites.push({
        x,
        y: DECK_Y + 0.006,
        z,
        size: randRange(rng, 0.014, 0.042),
      });
    }

    // Railing tops: a thin line of impacts, very readable up close.
    for (let i = 0; i < 230; i++) {
      let x;
      let z;
      const pick = rng();
      if (pick < 0.56) {
        x = randRange(rng, -5.26, 5.26);
        z = RAIL_FRONT_Z;
      } else if (pick < 0.78) {
        x = -RAIL_SIDE_X;
        z = randRange(rng, -5.06, 5.06);
      } else {
        x = RAIL_SIDE_X;
        z = randRange(rng, -5.06, 5.06);
      }
      if (!accept(x, z)) continue;
      sites.push({ x, y: RAIL_TOP_Y + 0.004, z, size: randRange(rng, 0.009, 0.024) });
    }

    // The eave drip line, just beyond the porch overhang.
    for (let i = 0; i < 110; i++) {
      const x = randRange(rng, -4.15, 4.15);
      const z = randRange(rng, HUT.eaveFrontZ + 0.06, HUT.eaveFrontZ + 0.6);
      if (!accept(x, z)) continue;
      sites.push({ x, y: DECK_Y + 0.007, z, size: randRange(rng, 0.016, 0.042) });
    }

    // The umbrella rim drip circle.
    for (let i = 0; i < 110; i++) {
      const a = rng() * TAU;
      const r = UMBRELLA_RIM_R * randRange(rng, 1.0, 1.3);
      const x = CANOPY_X + Math.cos(a) * r;
      const z = CANOPY_Z + Math.sin(a) * r;
      if (x < -5.25 || x > 5.25 || z < -5.05 || z > 5.05) continue;
      if (!accept(x, z)) continue;
      sites.push({ x, y: DECK_Y + 0.007, z, size: randRange(rng, 0.016, 0.042) });
    }

    // Exposed 2nd-floor open terrace boards (outside the Glass & Tin pavilions).
    let upperGuard = 0;
    let upperCount = 0;
    while (upperCount < 240 && upperGuard < 8000) {
      upperGuard++;
      const x = randRange(rng, UPPER_DECK.minX + 0.15, UPPER_DECK.maxX - 0.15);
      const z = randRange(rng, UPPER_DECK.minZ + 0.15, UPPER_DECK.maxZ - 0.15);
      const underGlass = x > GLASS_CANOPY.minX - 0.1 && x < GLASS_CANOPY.maxX + 0.1 && z > GLASS_CANOPY.minZ - 0.1 && z < GLASS_CANOPY.maxZ + 0.1;
      const underTin = x > TIN_CANOPY.minX - 0.1 && x < TIN_CANOPY.maxX + 0.1 && z > TIN_CANOPY.minZ - 0.1 && z < TIN_CANOPY.maxZ + 0.1;
      if (underGlass || underTin) continue;
      sites.push({ x, y: UPPER_DECK_Y + 0.007, z, size: randRange(rng, 0.014, 0.038) });
      upperCount++;
    }

    // Beach drip-line puddles (just outside the wooden cabin deck overhang z ≈ 5.1..5.8)
    // and glistening wet tidal shoreline / shallow ocean surface (z ≈ 5.6..14.5).
    for (let i = 0; i < 150; i++) {
      const x = randRange(rng, -5.2, 5.2);
      const z = randRange(rng, 5.06, 5.82);
      const y = Math.max(0.05, beachHeightAt(x, z) + 0.014);
      sites.push({ x, y, z, size: randRange(rng, 0.022, 0.056) });
    }
    for (let i = 0; i < 420; i++) {
      const x = randRange(rng, -9.2, 9.2);
      const z = randRange(rng, 5.6, 14.6);
      const y = Math.max(0.04, beachHeightAt(x, z) + 0.014);
      sites.push({ x, y, z, size: randRange(rng, 0.018, 0.054) });
    }

    // Wet boulder ledges & exposed rim planks surrounding the 2nd-floor burlap canopy.
    for (let i = 0; i < 95; i++) {
      const x = randRange(rng, 17.1, 21.4);
      const z = randRange(rng, 4.9, 6.22);
      const y = BURLAP_CANOPY.floorY + randRange(rng, 0.14, 1.85);
      sites.push({ x, y, z, size: randRange(rng, 0.014, 0.036) });
    }
    for (let i = 0; i < 95; i++) {
      const southEdge = rng() < 0.62;
      const x = southEdge ? randRange(rng, 16.25, 20.4) : randRange(rng, 16.22, 16.58);
      const z = southEdge ? randRange(rng, 10.32, 11.12) : randRange(rng, 6.1, 10.6);
      sites.push({ x, y: BURLAP_CANOPY.floorY + 0.012, z, size: randRange(rng, 0.014, 0.036) });
    }

    // Exposed cave-mouth wooden balcony deck & ascending cave stairs (so P09 sees crisp splashes right outside the cave!)
    for (let i = 0; i < 85; i++) {
      const x = randRange(rng, 21.02, 22.56);
      const z = randRange(rng, 5.98, 7.92);
      sites.push({ x, y: REFUGE_CAVE.floorY + 0.012, z, size: randRange(rng, 0.016, 0.042) });
    }
    for (let i = 0; i < 40; i++) {
      const t = rng();
      const x = randRange(rng, 21.22, 22.34);
      const z = 7.95 + t * 1.42;
      const y = REFUGE_CAVE.floorY + t * 1.1 + 0.04;
      sites.push({ x, y, z, size: randRange(rng, 0.014, 0.036) });
    }

    // Raindrop splashes across the reef cove water, wet tidal sand & around the moored raft.
    for (let i = 0; i < 260; i++) {
      const x = randRange(rng, 7.2, 18.6);
      const z = randRange(rng, 7.2, 16.8);
      if (
        x > REFUGE_RAFT_COVE.raft.minX - 0.15 &&
        x < REFUGE_RAFT_COVE.raft.maxX + 0.15 &&
        z > REFUGE_RAFT_COVE.raft.minZ - 0.15 &&
        z < REFUGE_RAFT_COVE.raft.maxZ + 0.15
      ) {
        continue;
      }
      const y = Math.max(0.05, refugeSandHeightAt(x, z) + 0.016);
      sites.push({ x, y, z, size: randRange(rng, 0.018, 0.052) });
    }

    // Harden the seeds once.
    for (const s of sites) {
      s.phase = rng();
      s.rate = rng();
      s.threshold = rng();
    }
    return sites;
  }

  #buildSplashes() {
    const sites = this.#splashSites();

    // --- rings -------------------------------------------------------------
    {
      const verts = sites.length * 6;
      const base = new Float32Array(verts * 3);
      const seed = new Float32Array(verts * 4);
      const corner = new Float32Array(verts * 2);
      for (let i = 0; i < sites.length; i++) {
        const s = sites[i];
        for (let k = 0; k < 6; k++) {
          const v = i * 6 + k;
          base[v * 3] = s.x;
          base[v * 3 + 1] = s.y;
          base[v * 3 + 2] = s.z;
          seed[v * 4] = s.phase;
          seed[v * 4 + 1] = s.rate;
          seed[v * 4 + 2] = s.size;
          seed[v * 4 + 3] = s.threshold;
          corner[v * 2] = CORNERS_PLANE[k][0];
          corner[v * 2 + 1] = CORNERS_PLANE[k][1];
        }
      }
      const geometry = new THREE.BufferGeometry();
      const baseAttribute = new THREE.BufferAttribute(base, 3);
      geometry.setAttribute('position', baseAttribute);
      geometry.setAttribute('aBase', baseAttribute);
      geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
      geometry.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
      this.geometries.push(geometry);
      const material = this.#makeMaterial('storm-rain-splash-rings', SPLASH_VERT, SPLASH_FRAG, {
        SPLASH_CYCLE: f(SPLASH_CYCLE),
      });
      this.#register('rain-splash-rings', new THREE.Mesh(geometry, material), 9);
    }

    // --- crowns ------------------------------------------------------------
    {
      const perSite = 3;
      const verts = sites.length * perSite * 6;
      const base = new Float32Array(verts * 3);
      const seed = new Float32Array(verts * 4);
      const corner = new Float32Array(verts * 3);
      let v = 0;
      for (let i = 0; i < sites.length; i++) {
        const s = sites[i];
        for (let d = 0; d < perSite; d++) {
          for (let k = 0; k < 6; k++) {
            base[v * 3] = s.x;
            base[v * 3 + 1] = s.y;
            base[v * 3 + 2] = s.z;
            seed[v * 4] = s.phase;
            seed[v * 4 + 1] = s.rate;
            seed[v * 4 + 2] = s.size;
            seed[v * 4 + 3] = s.threshold;
            corner[v * 3] = CORNERS_STREAK[k][0];
            corner[v * 3 + 1] = CORNERS_STREAK[k][1];
            corner[v * 3 + 2] = d;
            v++;
          }
        }
      }
      const geometry = new THREE.BufferGeometry();
      const baseAttribute = new THREE.BufferAttribute(base, 3);
      geometry.setAttribute('position', baseAttribute);
      geometry.setAttribute('aBase', baseAttribute);
      geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
      geometry.setAttribute('aCorner', new THREE.BufferAttribute(corner, 3));
      this.geometries.push(geometry);
      const material = this.#makeMaterial('storm-rain-splash-crowns', CROWN_VERT, POINT_FRAG, {
        SPLASH_CYCLE: f(SPLASH_CYCLE),
      });
      this.#register('rain-splash-crowns', new THREE.Mesh(geometry, material), 10);
    }
  }

  #buildDrips() {
    const rng = this.rng;
    const sources = [];

    // The eave fascia, just outside where the roof shield fades out.
    for (let i = 0; i < 22; i++) {
      sources.push({
        x: -4.15 + (i / 21) * 8.3 + randRange(rng, -0.08, 0.08),
        y: EAVE_Y - 0.16,
        z: HUT.eaveFrontZ + 0.12,
      });
    }
    // The umbrella rim, but only where the landing point is over the deck.
    for (let i = 0; i < 26; i++) {
      const a = randRange(rng, 0, TAU);
      const r = UMBRELLA_RIM_R;
      const x = CANOPY_X + Math.cos(a) * r;
      const z = CANOPY_Z + Math.sin(a) * r;
      if (x < -5.1 || x > 5.1 || z < -4.9 || z > 5.1) continue;
      sources.push({ x, y: canopySurfaceY(x, z) - 0.05, z });
    }

    const verts = sources.length * 6;
    const base = new Float32Array(verts * 4);
    const seed = new Float32Array(verts * 3);
    const corner = new Float32Array(verts * 2);
    for (let i = 0; i < sources.length; i++) {
      const s = sources[i];
      const rate = rng();
      const width = rng();
      const bright = rng();
      const phase = rng();
      for (let k = 0; k < 6; k++) {
        const v = i * 6 + k;
        base[v * 4] = s.x;
        base[v * 4 + 1] = s.y;
        base[v * 4 + 2] = s.z;
        base[v * 4 + 3] = phase;
        seed[v * 3] = rate;
        seed[v * 3 + 1] = width;
        seed[v * 3 + 2] = bright;
        corner[v * 2] = CORNERS_STREAK[k][0];
        corner[v * 2 + 1] = CORNERS_STREAK[k][1];
      }
    }
    const geometry = new THREE.BufferGeometry();
    const baseAttribute = new THREE.BufferAttribute(base, 4);
    geometry.setAttribute('position', baseAttribute);
    geometry.setAttribute('aBase', baseAttribute);
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    geometry.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
    this.geometries.push(geometry);

    const material = this.#makeMaterial('storm-rain-drips', DRIP_VERT, DRIP_FRAG, {
      DRIP_FLOOR: f(DECK_Y + 0.01),
      DRIP_CYCLE: f(DRIP_CYCLE),
    });
    this.#register('rain-drips', new THREE.Mesh(geometry, material), 8);
  }

  // Coherent gust scheduler. Returns the current world wind vector (x, z).
  // The gust is a front travelling downwind: it launches upwind of the camera,
  // the envelope eases in / holds / eases out, and the spatial factor in the
  // shaders makes the wave visibly sweep across the sea and the deck.
  #updateGusts(step, time, wind, camera) {
    const rng = this.gustRng;
    const camX = camera ? camera.position.x : 0;
    const camZ = camera ? camera.position.z : 0;
    this.gustTimer -= step;

    const alongCam = camX * this.gustDirX + camZ * this.gustDirZ;
    if (this.gustPhase === 'calm' && this.gustTimer <= 0) {
      this.gustPhase = 'attack';
      this.gustAttack = randRange(rng, 0.55, 1.15);
      this.gustHold = randRange(rng, 0.9, 2.5);
      this.gustDecay = randRange(rng, 1.8, 3.3);
      this.gustTimer = this.gustAttack;
      this.gustPeak = randRange(rng, 0.72, 1.15);
      this.gustFrontPos = alongCam + randRange(rng, -34, -23);
      this.gustFrontSpeed = randRange(rng, 15, 22);
      this.gustFrontWidth = randRange(rng, 9.0, 14.0);
      const baseAngle = Math.atan2(0.3, 0.96);
      const ang = baseAngle + randRange(rng, -0.28, 0.28);
      this.gustTargetDirX = Math.cos(ang);
      this.gustTargetDirZ = Math.sin(ang);
      this.gustCount++;
    }

    let env = 0;
    if (this.gustPhase === 'attack') {
      const k = clamp(1 - this.gustTimer / Math.max(0.001, this.gustAttack), 0, 1);
      env = this.gustPeak * k * k * (3 - 2 * k);
      if (this.gustTimer <= 0) {
        this.gustPhase = 'hold';
        this.gustTimer = this.gustHold;
      }
    } else if (this.gustPhase === 'hold') {
      env = this.gustPeak * (0.84 + 0.16 * Math.sin(time * 3.3));
      if (this.gustTimer <= 0) {
        this.gustPhase = 'decay';
        this.gustTimer = this.gustDecay;
      }
    } else if (this.gustPhase === 'decay') {
      const k = clamp(this.gustTimer / Math.max(0.001, this.gustDecay), 0, 1);
      env = this.gustPeak * k * k;
      if (this.gustTimer <= 0) {
        this.gustPhase = 'calm';
        this.gustTimer = randRange(rng, 2.2, 5.6);
      }
    } else {
      // Between gusts: a gentle breathing baseline. Rain never stops, it just
      // stands up straighter and thins out.
      env = 0.07 + 0.05 * (0.5 + 0.5 * Math.sin(time * 0.41 + 1.7));
    }

    this.gustEnv = env;
    this.gust = 0.22 + env * 1.45; // shader envelope (0.22 calm .. ~1.8 peak)
    this.gustSpeed = clamp(0.9 + 0.22 * env, 0.9, 1.16);

    // Smooth the wind direction: a new gust may pick a slightly different
    // heading, but the whole rain field must not snap sideways in one frame.
    this.gustDirX = damp(this.gustDirX, this.gustTargetDirX, 1.35, step);
    this.gustDirZ = damp(this.gustDirZ, this.gustTargetDirZ, 1.35, step);
    const dirLen = Math.hypot(this.gustDirX, this.gustDirZ) || 1;
    this.gustDirX /= dirLen;
    this.gustDirZ /= dirLen;

    // The front always travels downwind; a new gust relaunches it upwind.
    this.gustFrontPos += this.gustFrontSpeed * step;
    const alongCamNow = camX * this.gustDirX + camZ * this.gustDirZ;
    const dCam = this.gustFrontPos - alongCamNow;
    this.gustArrival = clamp((dCam + 15.0) / 27.0, 0, 1);
    this.gustMist = clamp(env * (0.32 + 0.8 * this.gustArrival), 0, 1.3);

    const windSpeed = (1.9 + 5.4 * wind) * (1.0 + 0.18 * env);
    return {
      x: this.gustDirX * windSpeed,
      z: this.gustDirZ * windSpeed,
    };
  }

  // -- public API -----------------------------------------------------------

  setPalette(p = {}) {
    const u = this.shared;
    if (p.dropColor) u.uDropColor.value.set(p.dropColor);
    if (p.splashColor) u.uSplashColor.value.set(p.splashColor);
    if (p.lampColor) u.uLampColor.value.set(p.lampColor);
    if (p.flashColor) u.uFlashColor.value.set(p.flashColor);
    if (p.mistColor || p.sheetColor) u.uSheetColor.value.set(p.mistColor || p.sheetColor);
    if (p.rain !== undefined && Number.isFinite(p.rain)) this.targetRain = p.rain;
  }

  setLampPosition(pos) {
    if (!pos) return;
    this.shared.uLampPos.value.set(pos.x, pos.y, pos.z);
  }

  setSecondaryLampPosition(pos) {
    if (!pos) return;
    this.shared.uLampPos2.value.set(pos.x, pos.y, pos.z);
  }

  setPointScale(scale) {
    if (Number.isFinite(scale) && scale > 1) this.shared.uPointScale.value = scale;
  }

  // Shift the curved boat canopy's dry pocket vertically as the boat floats up & down with the tide.
  setRaftHeightOffset(dy = 0) {
    const off = Number.isFinite(dy) ? dy : 0;
    this.shared.uRaftY.value.x = REFUGE_RAFT_COVE.raft.ridgeY + off;
    this.shared.uRaftY.value.y =
      REFUGE_RAFT_COVE.raft.baseY + (REFUGE_RAFT_COVE.raft.deckOffset ?? 0.50) + 0.36 + off;
  }

  // Fold/raise the parasol's dry pocket. The visual canopy is animated by the
  // porch; the rain field only needs the effective shield radius.
  setUmbrellaOpen(open) {
    this.umbrellaOpen = !!open;
    // Collapsing the pocket to an empty, below-world cone is safer than a
    // zero radius, which leaves a tiny ruffle-shaped dry disc around the pole.
    this.shared.uCanopy.value.w = this.umbrellaOpen ? CANOPY_R : 0.0001;
    this.shared.uCanopy.value.y = this.umbrellaOpen ? CANOPY_Y : -1000;
  }

  // Hand-held umbrella dry pocket. Root calls this every frame with the canopy's
  // world position (x/z centre, y = rim height above the head) and its effective
  // radius; setPersonalCanopy(x, y, z, radius, open). A closed/folded umbrella
  // (open === false or radius <= 0) removes the pocket immediately. Safe to call
  // before the first update, and safe to omit entirely.
  setPersonalCanopy(x = 0, y = -1000, z = 0, radius = 1.05, open = true) {
    // Also accept an object or Vector3-like first argument for convenience:
    // setPersonalCanopy({ x, y, z, radius, open }) or a position + radius + open.
    if (x !== null && typeof x === 'object') {
      const o = x;
      this.setPersonalCanopy(
        Number.isFinite(o.x) ? o.x : 0,
        Number.isFinite(o.y) ? o.y : -1000,
        Number.isFinite(o.z) ? o.z : 0,
        Number.isFinite(o.radius) ? o.radius : Number.isFinite(o.r) ? o.r : 1.05,
        o.open !== undefined ? o.open : true
      );
      return;
    }
    const px = Number.isFinite(x) ? x : 0;
    const py = Number.isFinite(y) ? y : -1000;
    const pz = Number.isFinite(z) ? z : 0;
    const pr = Number.isFinite(radius) && radius > 0 ? radius : 0;
    const isOpen = open !== false && pr > 0;
    this.shared.uPersonalCanopy.value.set(px, py, pz, isOpen ? pr : 0);
    this.personalCanopy = { x: px, y: py, z: pz, radius: isOpen ? pr : 0, open: isOpen };
  }

  update(dt, { camera, flash = 0, wind = 0.7, rain = null } = {}) {
    if (rain !== null && Number.isFinite(rain)) this.targetRain = rain;
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.time += step;
    this.rainLevel += (this.targetRain - this.rainLevel) * Math.min(1, step * 1.3);

    // Gust scheduler: coherent wind gusts with travelling fronts, easing and
    // response across every rain element.
    const t = this.time;
    const gustWind = this.#updateGusts(step, t, wind, camera);

    // Strictly monotone clocks. Gusts only change how fast they advance; they
    // are never multiplied by absolute elapsed time, so motion can never
    // reverse and a long session cannot produce a rewind.
    this.dropClock = (this.dropClock + step * this.gustSpeed) % DROP_CYCLE;
    this.sheetClock = (this.sheetClock + step * (0.85 + 0.35 * this.gustEnv)) % SHEET_CYCLE;
    this.veilClock = (this.veilClock + step * (0.85 + 0.3 * this.gustEnv)) % VEIL_CYCLE;
    // Splash clocks run a little slower in light rain, a little faster in a
    // squall; the shader also thins the visible sites, so both rate and count
    // follow intensity.
    this.splashClock =
      (this.splashClock + step * (0.5 + 0.85 * this.rainLevel) * (1.0 + 0.3 * this.gustEnv)) % SPLASH_CYCLE;
    this.dripClock = (this.dripClock + step * (1.0 + 0.25 * this.gustEnv)) % DRIP_CYCLE;
    this.splashTime = this.splashClock;

    const u = this.shared;
    u.uTime.value = t;
    u.uDropClock.value = this.dropClock;
    u.uDropSpeed.value = this.gustSpeed;
    u.uSheetClock.value = this.sheetClock;
    u.uVeilClock.value = this.veilClock;
    u.uSplashClock.value = this.splashClock;
    u.uDripClock.value = this.dripClock;
    u.uRain.value = this.rainLevel;
    u.uGust.value = this.gust;
    u.uGustFront.value.set(this.gustDirX, this.gustDirZ, this.gustFrontPos, this.gustFrontWidth);
    u.uGustArrival.value = this.gustArrival;
    u.uGustMist.value = this.gustMist;
    u.uFlash.value = flash;
    u.uCamPos.value.copy(camera.position);
    u.uWind.value.set(gustWind.x, gustWind.z);
    // Lantern flicker is folded into lampGlow() using uTime, so the warm rain
    // pulse stays in step with the rest of the porch lighting.
  }

  dispose() {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.group.clear();
  }
}
