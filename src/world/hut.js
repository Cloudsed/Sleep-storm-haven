// The cabin itself: deck, stilts, plank walls with real cut-outs, shingled
// gable roof, the warm interior, the stove, the bed, and all the small evidence
// of someone living far out at sea.

import * as THREE from 'three';
import { box, cylinder, meshFrom, GeometryBag, attachColor } from './materials.js';
import { createWindowMaterial, createGlassRoofMaterial } from './shaders.js';
import {
  DECK,
  HUT,
  UPPER_DECK,
  STAIRS_UP,
  BEACH_COVE,
  STAIRS_BEACH,
  GLASS_CANOPY,
  TIN_CANOPY,
  DOOR,
  WINDOWS,
  FURNITURE,
  PORCH,
  INTERIOR_LAMP,
  STOVE_LIGHT,
  CABIN_LIFT,
  beachHeightAt,
} from './layout.js';
import { buildLantern, Steam, DripCurtain } from './porch.js';
import { mulberry32, randRange, TAU, damp } from '../util/math.js';

// ---------------------------------------------------------------------------
// utilities
// ---------------------------------------------------------------------------

function strut(a, b, r, color, segments = 6) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r, r, len, segments);
  attachColor(geo, color, 0.03);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  geo.applyQuaternion(q);
  geo.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return geo;
}

function subtractSpan(span, cuts) {
  let parts = [{ a: span[0], b: span[1] }];
  for (const [a, b] of cuts) {
    const next = [];
    for (const p of parts) {
      if (b <= p.a || a >= p.b) {
        next.push(p);
        continue;
      }
      if (a > p.a) next.push({ a: p.a, b: a });
      if (b < p.b) next.push({ a: b, b: p.b });
    }
    parts = next;
  }
  return parts.filter((p) => p.b - p.a > 0.02);
}

/**
 * Plank a whole wall with door/window cut-outs.
 * axis 'x': wall plane along X at a fixed Z. axis 'z': along Z at fixed X.
 */
function addPlankedWall(
  bag,
  materialName,
  { axis, fixed, from, to, bottom, top, thickness, openings = [], color, seed = 1, maxBoard = 2.7, inward = 0, jitter = 0.012 }
) {
  const rng = mulberry32(seed);
  const rowH = 0.195;
  const gap = 0.028;
  const dirSign = inward;
  for (let y = bottom; y < top - 0.01; y += rowH + gap) {
    const y0 = y;
    const y1 = Math.min(y + rowH, top);
    const rowCuts = openings
      .filter((o) => y1 > o.minY + 0.035 && y0 < o.maxY - 0.035)
      .map((o) => [o.a, o.b]);
    const spans = subtractSpan([from, to], rowCuts);
    for (const span of spans) {
      let cursor = span.a;
      while (cursor < span.b - 0.025) {
        const remain = span.b - cursor;
        const len = Math.min(remain, randRange(rng, 1.0, maxBoard));
        const mid = cursor + len / 2;
        const yy = (y0 + y1) / 2;
        if (axis === 'x') {
          bag.add(
            materialName,
            box(len - 0.02, y1 - y0, thickness, mid, yy, fixed + dirSign, 0, 0, 0, color, jitter)
          );
        } else {
          bag.add(
            materialName,
            box(thickness, y1 - y0, len - 0.02, fixed + dirSign, yy, mid, 0, 0, 0, color, jitter)
          );
        }
        cursor += len;
      }
    }
  }
}

function addOpeningFrame(bag, material, { axis, fixed, min, max, minY, maxY, depth = 0.26, jamb = 0.085, sill = true, mullion = true }) {
  const w = max - min;
  const h = maxY - minY;
  const cy = (minY + maxY) / 2;
  if (axis === 'x') {
    bag.add(material, box(jamb, h + 0.12, depth, min - jamb / 2, cy, fixed, 0, 0, 0, '#b29c80', 0.04));
    bag.add(material, box(jamb, h + 0.12, depth, max + jamb / 2, cy, fixed, 0, 0, 0, '#b29c80', 0.04));
    bag.add(material, box(w + jamb * 2, 0.1, depth, (min + max) / 2, maxY + 0.05, fixed, 0, 0, 0, '#a28b6f', 0.03));
    if (sill) bag.add(material, box(w + jamb * 2.5, 0.09, depth + 0.08, (min + max) / 2, minY - 0.02, fixed, 0, 0, 0, '#8f775c', 0.03));
    if (mullion) {
      bag.add(material, box(0.045, h, depth * 0.8, (min + max) / 2, cy, fixed, 0, 0, 0, '#9a846a', 0.03));
      bag.add(material, box(w, 0.045, depth * 0.8, (min + max) / 2, cy, fixed, 0, 0, 0, '#9a846a', 0.03));
    }
  } else {
    bag.add(material, box(depth, h + 0.12, jamb, fixed, cy, min - jamb / 2, 0, 0, 0, '#b29c80', 0.04));
    bag.add(material, box(depth, h + 0.12, jamb, fixed, cy, max + jamb / 2, 0, 0, 0, '#b29c80', 0.04));
    bag.add(material, box(depth, 0.1, w + jamb * 2, fixed, maxY + 0.05, (min + max) / 2, 0, 0, 0, '#a28b6f', 0.03));
    if (sill) bag.add(material, box(depth + 0.08, 0.09, w + jamb * 2.5, fixed, minY - 0.02, (min + max) / 2, 0, 0, 0, '#8f775c', 0.03));
    if (mullion) {
      bag.add(material, box(depth * 0.8, h, 0.045, fixed, cy, (min + max) / 2, 0, 0, 0, '#9a846a', 0.03));
      bag.add(material, box(depth * 0.8, 0.045, w, fixed, cy, (min + max) / 2, 0, 0, 0, '#9a846a', 0.03));
    }
  }
}

function addTorus(bag, material, radius, tube, x, y, z, rx = 0, ry = 0, rz = 0, color = '#8b775a') {
  const geo = new THREE.TorusGeometry(radius, tube, 5, 18);
  attachColor(geo, color, 0.03);
  geo.rotateX(rx);
  geo.rotateY(ry);
  geo.rotateZ(rz);
  geo.translate(x, y, z);
  bag.add(material, geo);
}

// ---------------------------------------------------------------------------
// deck, stilts, railing
// ---------------------------------------------------------------------------

function buildDeck(bag) {
  const rng = mulberry32(51);
  const plankW = 0.355;
  const gap = 0.042;
  const count = Math.floor((DECK.maxX - DECK.minX) / (plankW + gap));
  const usable = count * (plankW + gap) - gap;
  const startX = -(usable / 2) + plankW / 2;
  for (let i = 0; i < count; i++) {
    const x = startX + i * (plankW + gap);
    const len = DECK.maxZ - DECK.minZ - randRange(rng, 0, 0.22);
    const z = (DECK.minZ + DECK.maxZ) / 2 + randRange(rng, -0.08, 0.08);
    const tilt = randRange(rng, -0.004, 0.004);
    const y = DECK.topY - DECK.thickness / 2 - randRange(rng, 0, 0.008);
    bag.add(
      'deck',
      box(plankW - 0.012, DECK.thickness, len, x, y, z, tilt, 0, randRange(rng, -0.006, 0.006), '#eee8dc', 0.085)
    );
  }

  // Rim joist and fascia, so the platform reads as a structure from below.
  bag.add('timberDark', box(DECK.maxX - DECK.minX + 0.3, 0.26, 0.2, 0, DECK.topY - 0.29, DECK.maxZ + 0.04, 0, 0, 0, '#a18d76', 0.02));
  bag.add('timberDark', box(DECK.maxX - DECK.minX + 0.3, 0.26, 0.2, 0, DECK.topY - 0.29, DECK.minZ - 0.04, 0, 0, 0, '#9c8870', 0.02));
  for (const sx of [-1, 1]) {
    bag.add('timberDark', box(0.2, 0.26, DECK.maxZ - DECK.minZ + 0.3, sx * (DECK.maxX + 0.04), DECK.topY - 0.29, 0, 0, 0, 0, '#a18d76', 0.02));
  }

  // Joists across the underside.
  for (let z = DECK.minZ + 0.9; z < DECK.maxZ; z += 1.22) {
    bag.add('timberDark', box(DECK.maxX - DECK.minX + 0.1, 0.22, 0.16, 0, DECK.topY - 0.34, z, 0, 0, 0, '#6d5c48', 0.04));
  }
  // Long carrying beams under the joists.
  for (const x of [-3.9, 0, 3.9]) {
    bag.add('timberDark', box(0.18, 0.3, DECK.maxZ - DECK.minZ, x, DECK.topY - 0.52, 0, 0, 0, 0, '#5f4f3d', 0.04));
  }
}

function buildStilts(bag) {
  const rng = mulberry32(88);
  // Inner front/mid stilts widened to ±2.95 so the sandy cove directly under
  // the cabin opens onto a wide, natural, unobstructed ocean panorama.
  const posts = [
    [-4.65, 4.75], [-2.95, 4.75], [2.95, 4.75], [4.65, 4.75],
    [-4.65, 0.5], [-2.95, 0.5], [2.95, 0.5], [4.65, 0.5],
    [-4.65, -4.35], [-2.25, -4.35], [2.25, -4.35], [4.65, -4.35],
  ];
  const bottoms = [];
  for (let i = 0; i < posts.length; i++) {
    const [x, z] = posts[i];
    const top = DECK.topY - 0.38;
    // Keep west outer stilts strictly vertical (no outward flare) so the wide
    // coastal staircase descending to the beach has 100% unobstructed clearance!
    const isWestOuter = x < -4.0 && z > -2.0;
    const flare = isWestOuter ? 1.0 : Math.abs(x) < 3.5 && z > -2 ? 1.04 : 1.11;
    const leanX = isWestOuter ? 0 : randRange(rng, -0.18, 0.18);
    const leanZ = isWestOuter ? 0 : randRange(rng, -0.18, 0.18);
    const footX = x * flare + leanX;
    const footZ = z * flare + leanZ;
    // Drive EVERY stilt deeply into the sandy beach / seabed (never floating above troughs!)
    const groundY = beachHeightAt(footX, footZ);
    const bottomWorld = Math.min(groundY - 0.65, -1.55);
    const bottom = bottomWorld - CABIN_LIFT;
    const stiltR = randRange(rng, 0.2, 0.245);
    const topPos = new THREE.Vector3(x, top, z);
    const bottomPos = new THREE.Vector3(footX, bottom, footZ);
    bag.add('timberDark', strut(topPos, bottomPos, stiltR, '#756149', 8));
    bottoms.push(bottomPos);
    // Snug rope lashing where the post meets the rim beam
    addTorus(bag, 'rope', stiltR + 0.018, 0.024, x, DECK.topY - 0.55, z, Math.PI / 2, 0, 0, '#807054');
    // Subtle weathered tide moss ring aligned cleanly on the leaning stilt centerline
    if (Math.abs(x) > 3.5 && i % 2 === 0) {
      const ringLocalY = -CABIN_LIFT + randRange(rng, 1.25, 1.65);
      const frac = Math.max(0.05, Math.min(0.95, (top - ringLocalY) / Math.max(0.5, top - bottom)));
      const ringPos = new THREE.Vector3().lerpVectors(topPos, bottomPos, frac);
      addTorus(bag, 'moss', stiltR + 0.016, 0.026, ringPos.x, ringPos.y, ringPos.z, Math.PI / 2, 0, 0, '#4c5a38');
    }
  }

  // Diagonal cross bracing kept on the east side and back bays (west side [0,4]
  // omitted completely so the 2-flight beach staircase stays 100% open!).
  const sidePairs = [
    [3, 7],
    [4, 8], [5, 9], [6, 10], [7, 11],
  ];
  for (let i = 0; i < sidePairs.length; i++) {
    const [a, b] = sidePairs[i];
    const pa = new THREE.Vector3(posts[a][0] * 1.03, DECK.topY - 1.1, posts[a][1] * 1.03);
    const pb = new THREE.Vector3(posts[b][0] * 1.09, -CABIN_LIFT + 1.5, posts[b][1] * 1.09);
    bag.add('timber', strut(pa, pb, 0.072, '#7f6b52', 5));
    if (i % 2 === 0) {
      bag.add('timber', strut(
        new THREE.Vector3(posts[b][0] * 1.03, DECK.topY - 1.3, posts[b][1] * 1.03),
        new THREE.Vector3(posts[a][0] * 1.08, -CABIN_LIFT + 1.85, posts[a][1] * 1.08),
        0.058,
        '#6f5d47',
        5
      ));
    }
  }

  // Overhead horizontal header ties kept at mid & back bays (z = 0.5, -4.35)
  // so the front sea view has ZERO dark horizontal bar cutting across the sky!
  for (const z of [0.5, -4.35]) {
    bag.add('timber', box(9.7, 0.13, 0.13, 0, 6.55 - CABIN_LIFT, z, 0, 0, 0.006, '#6d5b45', 0.03));
  }
  for (const localY of [5.45 - CABIN_LIFT, 6.55 - CABIN_LIFT]) {
    for (const x of [-4.65, 4.65]) {
      bag.add('timber', box(0.12, 0.12, 9.5, x, localY, 0.2, 0, 0, 0, '#6a5842', 0.03));
    }
  }
  // Angled timber knee-braces framing the warm wooden deck ceiling overhead.
  for (const sx of [-1, 1]) {
    bag.add(
      'timberDark',
      strut(
        new THREE.Vector3(sx * 2.95, 6.45 - CABIN_LIFT, 4.75),
        new THREE.Vector3(sx * 2.12, DECK.topY - 0.48, 4.75),
        0.078,
        '#7b6750',
        6
      )
    );
    bag.add(
      'timberDark',
      strut(
        new THREE.Vector3(sx * 2.95, 6.48 - CABIN_LIFT, 4.75),
        new THREE.Vector3(sx * 2.95, DECK.topY - 0.48, 3.88),
        0.072,
        '#76624b',
        6
      )
    );
  }

  // Tall splintered stumps of older pilings flanking the outer sides (avoiding
  // the open front-south ocean sightline and west beach staircase corridor).
  const stumpAngles = [0.22, 0.68, 4.45, 5.45];
  for (let i = 0; i < stumpAngles.length; i++) {
    const angle = stumpAngles[i];
    const x = Math.cos(angle) * randRange(rng, 6.6, 8.2);
    const z = Math.sin(angle) * randRange(rng, 6.2, 7.8);
    if (Math.abs(x) < 4.5 && z > 2.5) continue;
    const top = randRange(rng, DECK.topY + 0.2, DECK.topY + 0.9);
    const bottom = -2.0 - CABIN_LIFT;
    bag.add('timberDark', strut(
      new THREE.Vector3(x, top, z),
      new THREE.Vector3(x + randRange(rng, -1.4, 1.4), bottom, z + randRange(rng, -1.4, 1.4)),
      randRange(rng, 0.12, 0.19),
      '#6a5844',
      6
    ));
  }
}

function buildRailing(bag) {
  const y0 = DECK.topY;
  const railH = 1.06;
  const frontZ = DECK.maxZ - 0.08;
  const backZ = DECK.minZ + 0.08;
  const sideX = DECK.maxX - 0.08;

  const post = (x, z) => {
    bag.add('timberDark', box(0.14, railH, 0.14, x, y0 + railH / 2, z, 0, 0, 0, '#b09a7f', 0.06));
    bag.add('timberDark', box(0.18, 0.06, 0.18, x, y0 + railH + 0.03, z, 0, 0, 0, '#8d775e', 0.03));
    addTorus(bag, 'rope', 0.098, 0.017, x, y0 + 0.28, z, Math.PI / 2, 0, 0, '#77664c');
  };

  // Front rail.
  const frontPosts = 9;
  for (let i = 0; i < frontPosts; i++) {
    const x = -sideX + (i / (frontPosts - 1)) * sideX * 2;
    post(x, frontZ);
  }
  bag.add('timberDark', box(sideX * 2 + 0.2, 0.11, 0.16, 0, y0 + railH, frontZ, 0, 0, 0, '#b29a7d', 0.03));
  bag.add('timberDark', box(sideX * 2 + 0.1, 0.07, 0.09, 0, y0 + 0.56, frontZ, 0, 0, 0, '#988066', 0.03));
  const frontGap = (sideX * 2) / 40;
  for (let i = 0; i < 41; i++) {
    const x = -sideX + i * frontGap;
    if (i % 5 === 0) continue;
    bag.add('timber', box(0.045, 0.86, 0.045, x, y0 + 0.46, frontZ, 0, 0, 0, '#a58e73', 0.06));
  }

  // Side rails. The right side has a gated gap for the rope bridge; the left
  // side has a matching gated gap leading down the coastal stairs to the beach.
  const bridgeGapMin = 2.05;
  const bridgeGapMax = 3.95;
  const beachGapMin = STAIRS_BEACH.gateMinZ;
  const beachGapMax = STAIRS_BEACH.gateMaxZ;
  const sideSegments = 9;
  for (const sx of [-1, 1]) {
    const right = sx > 0;
    const gapMin = right ? bridgeGapMin : beachGapMin;
    const gapMax = right ? bridgeGapMax : beachGapMax;
    const railX = sx * sideX;
    for (let i = 0; i < sideSegments; i++) {
      const z = backZ + (i / (sideSegments - 1)) * (frontZ - backZ);
      if (z > gapMin && z < gapMax) continue;
      if (i > 0 && i < sideSegments - 1) post(railX, z);
    }
    const segA = gapMin - backZ;
    const segB = frontZ - gapMax;
    if (segA > 0.15) {
      bag.add('timberDark', box(0.16, 0.11, segA, railX, y0 + railH, backZ + segA / 2, 0, 0, 0, '#ad977b', 0.03));
      bag.add('timberDark', box(0.09, 0.07, segA, railX, y0 + 0.56, backZ + segA / 2, 0, 0, 0, '#947d63', 0.03));
    }
    if (segB > 0.15) {
      bag.add('timberDark', box(0.16, 0.11, segB, railX, y0 + railH, frontZ - segB / 2, 0, 0, 0, '#ad977b', 0.03));
      bag.add('timberDark', box(0.09, 0.07, segB, railX, y0 + 0.56, frontZ - segB / 2, 0, 0, 0, '#947d63', 0.03));
    }
    post(railX, gapMin);
    post(railX, gapMax);
    addTorus(bag, 'rope', 0.16, 0.02, railX, y0 + 0.82, gapMin, 0, Math.PI / 2, 0, '#7b6a50');
    addTorus(bag, 'rope', 0.16, 0.02, railX, y0 + 0.82, gapMax, 0, Math.PI / 2, 0, '#7b6a50');

    const count = 26;
    for (let i = 0; i < count; i++) {
      const z = backZ + (i / (count - 1)) * (frontZ - backZ);
      if (i % 3 === 0) continue;
      if (z > gapMin && z < gapMax) continue;
      bag.add('timber', box(0.045, 0.86, 0.045, railX, y0 + 0.46, z, 0, 0, 0, '#9c856c', 0.06));
    }
  }

  // Back rail (mostly hidden by the cabin).
  bag.add('timberDark', box(sideX * 2 + 0.2, 0.11, 0.15, 0, y0 + railH, backZ, 0, 0, 0, '#a28b71', 0.03));
  for (let i = 0; i < 15; i++) {
    const x = -sideX + (i / 14) * sideX * 2;
    bag.add('timber', box(0.04, 0.86, 0.04, x, y0 + 0.46, backZ, 0, 0, 0, '#998268', 0.05));
  }
}

// ---------------------------------------------------------------------------
// walls, windows, roof
// ---------------------------------------------------------------------------

function buildWalls(bag) {
  const wallBottom = HUT.floorY;
  const wallTop = HUT.wallTop;

  const frontOpenings = [
    { a: DOOR.minX, b: DOOR.maxX, minY: DOOR.minY, maxY: DOOR.maxY },
    { a: WINDOWS.front.minX, b: WINDOWS.front.maxX, minY: WINDOWS.front.minY, maxY: WINDOWS.front.maxY },
  ];
  const backOpenings = [
    { a: WINDOWS.back.minX, b: WINDOWS.back.maxX, minY: WINDOWS.back.minY, maxY: WINDOWS.back.maxY },
  ];
  const leftOpenings = [
    { a: WINDOWS.left.minZ, b: WINDOWS.left.maxZ, minY: WINDOWS.left.minY, maxY: WINDOWS.left.maxY },
  ];

  // Outer cladding.
  addPlankedWall(bag, 'wall', {
    axis: 'x',
    fixed: HUT.maxZ,
    from: HUT.minX,
    to: HUT.maxX,
    bottom: wallBottom,
    top: wallTop,
    thickness: 0.16,
    openings: frontOpenings,
    color: '#d3c2ab',
    seed: 12,
  });
  addPlankedWall(bag, 'wall', {
    axis: 'x',
    fixed: HUT.minZ,
    from: HUT.minX,
    to: HUT.maxX,
    bottom: wallBottom,
    top: wallTop,
    thickness: 0.16,
    openings: backOpenings,
    color: '#cab9a2',
    seed: 13,
  });
  addPlankedWall(bag, 'wall', {
    axis: 'z',
    fixed: HUT.minX,
    from: HUT.minZ,
    to: HUT.maxZ,
    bottom: wallBottom,
    top: wallTop,
    thickness: 0.16,
    openings: leftOpenings,
    color: '#cdbca5',
    seed: 14,
  });
  addPlankedWall(bag, 'wall', {
    axis: 'z',
    fixed: HUT.maxX,
    from: HUT.minZ,
    to: HUT.maxZ,
    bottom: wallBottom,
    top: wallTop,
    thickness: 0.16,
    openings: [],
    color: '#d0bfa9',
    seed: 15,
  });

  // Warm interior lining.
  addPlankedWall(bag, 'interior', {
    axis: 'x',
    fixed: HUT.maxZ - 0.1,
    from: HUT.minX + 0.08,
    to: HUT.maxX - 0.08,
    bottom: wallBottom,
    top: wallTop - 0.06,
    thickness: 0.025,
    openings: frontOpenings,
    color: '#f0d6b1',
    seed: 22,
    maxBoard: 3.2,
    jitter: 0.05,
  });
  addPlankedWall(bag, 'interior', {
    axis: 'x',
    fixed: HUT.minZ + 0.1,
    from: HUT.minX + 0.08,
    to: HUT.maxX - 0.08,
    bottom: wallBottom,
    top: wallTop - 0.06,
    thickness: 0.025,
    openings: backOpenings,
    color: '#efd4af',
    seed: 23,
    maxBoard: 3.2,
    jitter: 0.05,
  });
  addPlankedWall(bag, 'interior', {
    axis: 'z',
    fixed: HUT.minX + 0.1,
    from: HUT.minZ + 0.08,
    to: HUT.maxZ - 0.08,
    bottom: wallBottom,
    top: wallTop - 0.06,
    thickness: 0.025,
    openings: leftOpenings,
    color: '#eed2ad',
    seed: 24,
    maxBoard: 3.2,
    jitter: 0.05,
  });
  addPlankedWall(bag, 'interior', {
    axis: 'z',
    fixed: HUT.maxX - 0.1,
    from: HUT.minZ + 0.08,
    to: HUT.maxZ - 0.08,
    bottom: wallBottom,
    top: wallTop - 0.06,
    thickness: 0.025,
    openings: [],
    color: '#f0d5b0',
    seed: 25,
    maxBoard: 3.2,
    jitter: 0.05,
  });

  // Structural corner posts and exposed interior studs.
  const corners = [
    [HUT.minX + 0.03, HUT.maxZ - 0.02],
    [HUT.maxX - 0.03, HUT.maxZ - 0.02],
    [HUT.minX + 0.03, HUT.minZ + 0.03],
    [HUT.maxX - 0.03, HUT.minZ + 0.03],
  ];
  for (const [x, z] of corners) {
    bag.add('timberDark', box(0.19, wallTop - wallBottom + 0.08, 0.19, x, (wallBottom + wallTop) / 2, z, 0, 0, 0, '#9a8061', 0.04));
  }
  for (const x of [-1.18, 1.1]) {
    bag.add('timberDark', box(0.1, wallTop - wallBottom, 0.1, x, (wallBottom + wallTop) / 2, HUT.minZ + 0.13, 0, 0, 0, '#9b8265', 0.03));
  }
  for (const x of [-1.18, 1.1]) {
    bag.add('timberDark', box(0.1, wallTop - wallBottom, 0.1, x, (wallBottom + wallTop) / 2, HUT.maxZ - 0.13, 0, 0, 0, '#9b8265', 0.03));
  }
  // Horizontal exterior belt rail.
  bag.add('timberDark', box(HUT.maxX - HUT.minX + 0.12, 0.11, 0.08, 0, 4.52, HUT.maxZ + 0.07, 0, 0, 0, '#a98d6c', 0.03));
  bag.add('timberDark', box(HUT.maxX - HUT.minX + 0.12, 0.11, 0.08, 0, 4.52, HUT.minZ - 0.07, 0, 0, 0, '#a98d6c', 0.03));

  // Upper-terrace front support posts on the porch, with diagonal braces.
  // The west post sits aligned with the cabin corner (-3.36) so the exterior
  // staircase along the west corridor stays completely unobstructed.
  for (const px of [-3.36, 4.15]) {
    const sx = px > 0 ? 1 : -1;
    bag.add('timberDark', box(0.16, 2.66, 0.16, px, DECK.topY + 1.33, 1.66, 0, 0, 0.012 * sx, '#a58c6f', 0.03));
    bag.add('timber', box(0.2, 0.06, 0.22, px, DECK.topY + 0.04, 1.66, 0, 0, 0, '#8e765a', 0.02));
    bag.add('timber', strut(
      new THREE.Vector3(px, DECK.topY + 2.35, 1.66),
      new THREE.Vector3(px, 6.72, 0.9),
      0.055,
      '#8c7356',
      5
    ));
    addTorus(bag, 'rope', 0.2, 0.022, px, DECK.topY + 1.72, 1.66, Math.PI / 2, 0, 0, '#7d6b50');
  }
  // Rear corner posts supporting the cantilevered 2nd-floor terrace wings (west post aligned cleanly with UPPER_DECK.minX).
  for (const px of [-3.58, 4.22]) {
    bag.add('timberDark', box(0.15, 2.66, 0.15, px, DECK.topY + 1.33, -4.68, 0, 0, 0, '#917a5f', 0.03));
  }

  // Frames around the openings.
  addOpeningFrame(bag, 'timberDark', { axis: 'x', fixed: HUT.maxZ, min: DOOR.minX, max: DOOR.maxX, minY: DOOR.minY, maxY: DOOR.maxY, sill: false, mullion: false, depth: 0.3, jamb: 0.1 });
  addOpeningFrame(bag, 'timberDark', { axis: 'x', fixed: HUT.maxZ, min: WINDOWS.front.minX, max: WINDOWS.front.maxX, minY: WINDOWS.front.minY, maxY: WINDOWS.front.maxY });
  addOpeningFrame(bag, 'timberDark', { axis: 'x', fixed: HUT.minZ, min: WINDOWS.back.minX, max: WINDOWS.back.maxX, minY: WINDOWS.back.minY, maxY: WINDOWS.back.maxY, mullion: false });
  addOpeningFrame(bag, 'timberDark', { axis: 'z', fixed: HUT.minX, min: WINDOWS.left.minZ, max: WINDOWS.left.maxZ, minY: WINDOWS.left.minY, maxY: WINDOWS.left.maxY });

  // Threshold, door step, doormats.
  bag.add('timberDark', box(DOOR.maxX - DOOR.minX + 0.2, 0.08, 0.46, (DOOR.minX + DOOR.maxX) / 2, DECK.topY + 0.04, HUT.maxZ + 0.08, 0, 0, 0, '#7d654c', 0.02));
  bag.add('timber', box(1.15, 0.045, 0.5, (DOOR.minX + DOOR.maxX) / 2, DECK.topY + 0.02, HUT.maxZ + 0.72, 0, 0, 0, '#857057', 0.02));
}

function buildWindows(materials, group) {
  const { material, uniforms } = createWindowMaterial();
  const windows = [];
  const sashes = [];

  const addWindow = (kind) => {
    let w;
    let h;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    let ry = 0;
    if (kind === 'back') {
      const win = WINDOWS.back;
      w = win.maxX - win.minX - 0.04;
      h = win.maxY - win.minY - 0.04;
      cx = (win.minX + win.maxX) / 2;
      cy = (win.minY + win.maxY) / 2;
      cz = win.z + 0.05;
      ry = 0;
    } else if (kind === 'front') {
      const win = WINDOWS.front;
      w = win.maxX - win.minX - 0.04;
      h = win.maxY - win.minY - 0.04;
      cx = (win.minX + win.maxX) / 2;
      cy = (win.minY + win.maxY) / 2;
      cz = win.z - 0.05;
      ry = Math.PI;
    } else {
      const win = WINDOWS.left;
      w = win.maxZ - win.minZ - 0.04;
      h = win.maxY - win.minY - 0.04;
      cx = win.x + 0.05;
      cy = (win.minY + win.maxY) / 2;
      cz = (win.minZ + win.maxZ) / 2;
      ry = Math.PI / 2;
    }
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    mesh.position.set(cx, cy, cz);
    mesh.rotation.y = ry;
    mesh.renderOrder = 4;
    mesh.userData.kind = kind;
    group.add(mesh);
    windows.push(mesh);
  };

  addWindow('front');
  addWindow('left');

  // The big back window is two outward-swinging casement sashes. The wall
  // opening is clean behind them, so when they open the storm itself becomes
  // the view and the rain-sound changes with it.
  const back = WINDOWS.back;
  const totalW = back.maxX - back.minX - 0.045;
  const sashW = totalW / 2 - 0.012;
  const sashH = back.maxY - back.minY - 0.045;
  const cy = (back.minY + back.maxY) / 2;
  const addSash = (side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side < 0 ? back.minX + 0.022 : back.maxX - 0.022, cy, back.z + 0.065);
    pivot.userData.kind = 'back-sash';
    const panel = new THREE.Group();
    panel.position.x = side < 0 ? sashW / 2 : -sashW / 2;
    const bag = new GeometryBag();
    const rail = 0.052;
    const depth = 0.06;
    bag.add('timberDark', box(sashW, rail, depth, 0, sashH / 2 - rail / 2, 0, 0, 0, 0, '#8c7255', 0.03));
    bag.add('timberDark', box(sashW, rail, depth, 0, -sashH / 2 + rail / 2, 0, 0, 0, 0, '#8c7255', 0.03));
    bag.add('timber', box(rail, sashH - rail * 2, depth, -sashW / 2 + rail / 2, 0, 0, 0, 0, 0, '#a18664', 0.03));
    bag.add('timber', box(rail, sashH - rail * 2, depth, sashW / 2 - rail / 2, 0, 0, 0, 0, 0, '#a18664', 0.03));
    // A lighter cross that reads as a six-pane sash.
    bag.add('timber', box(0.026, sashH - rail * 2, 0.035, 0, 0, 0.035, 0, 0, 0, '#9a7f60', 0.03));
    bag.add('timber', box(sashW - rail * 2, 0.026, 0.035, 0, 0, 0.035, 0, 0, 0, '#9a7f60', 0.03));
    // Handle on the free edge, plus two brass hinge plates.
    bag.add('brass', box(0.055, 0.035, 0.075, side < 0 ? sashW / 2 - 0.12 : -sashW / 2 + 0.12, -0.12, -0.06, 0, 0, 0, '#a98a55', 0.02));
    for (const hy of [-0.28, 0.28]) {
      bag.add('brass', box(0.08, 0.045, 0.09, side < 0 ? -sashW / 2 + 0.06 : sashW / 2 - 0.06, hy, 0.055, 0, 0, 0, '#967747', 0.02));
    }
    bag.build(materials, panel, { cast: true, receive: true });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(sashW - 0.085, sashH - 0.085), material);
    glass.position.z = -0.012;
    glass.renderOrder = 4;
    glass.userData.kind = 'back-sash-glass';
    panel.add(glass);
    pivot.add(panel);
    group.add(pivot);
    sashes.push({ pivot, panel, side, baseRot: 0, openAngle: side < 0 ? 1.16 : -1.16 });
  };
  addSash(-1);
  addSash(1);

  return { windows, uniforms, material, sashes };
}

/** Genuine 3D sinusoidal corrugated sheet-metal roof geometry. */
function buildCorrugatedTinSheet(width, depth, waves = 30, amp = 0.032) {
  const segX = waves * 4;
  const segZ = 6;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const c = new THREE.Color();

  for (let iz = 0; iz <= segZ; iz++) {
    const vz = iz / segZ;
    const z = (vz - 0.5) * depth;
    for (let ix = 0; ix <= segX; ix++) {
      const ux = ix / segX;
      const x = (ux - 0.5) * width;
      const wave = Math.sin(ux * waves * TAU) * amp;
      positions.push(x, wave, z);
      uvs.push(x * 0.55, z * 0.55);
      // Subtle zinc-steel weathering variation along panels and toward front eave
      const seam = Math.abs(Math.sin(ux * Math.PI * 3)) < 0.06 ? 0.86 : 1.0;
      const patina = (0.86 + 0.14 * Math.sin(ux * 11.3 + vz * 4.7)) * seam * (0.94 + 0.08 * (1 - vz));
      c.setRGB(0.84 * patina, 0.89 * patina, 0.92 * patina);
      colors.push(c.r, c.g, c.b);
    }
  }
  const stride = segX + 1;
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * stride + ix;
      const b = a + stride;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Cozy handcrafted wooden armchair for the 2nd-floor listening pavilions. */
function buildTerraceChair(materials, { x, y, z, rotation = 0 }) {
  const chairGroup = new THREE.Group();
  chairGroup.position.set(x, y, z);
  chairGroup.rotation.y = rotation;

  const cbag = new GeometryBag();
  const wood = '#c7a47a';
  const woodDark = '#8f7050';
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const h = sz > 0 ? 0.48 : 1.02;
      cbag.add('chair', box(0.068, h, 0.068, sx * 0.3, h / 2, sz * 0.22 + (sz > 0 ? 0 : -0.05), sz > 0 ? 0 : -0.06, 0, 0, wood, 0.05));
    }
  }
  cbag.add('chair', box(0.66, 0.058, 0.058, 0, 0.44, 0.23, 0, 0, 0, woodDark, 0.04));
  cbag.add('chair', box(0.66, 0.058, 0.058, 0, 0.44, -0.26, 0, 0, 0, woodDark, 0.04));
  for (let i = 0; i < 5; i++) {
    cbag.add('chair', box(0.61, 0.034, 0.088, 0, 0.485, -0.23 + i * 0.112, 0, 0, 0, wood, 0.06));
  }
  for (const sx of [-1, 1]) {
    cbag.add('chair', box(0.068, 0.6, 0.068, sx * 0.3, 0.72, -0.28, -0.14, 0, 0, wood, 0.05));
    cbag.add('chair', box(0.058, 0.044, 0.5, sx * 0.35, 0.7, -0.02, 0, 0, 0, woodDark, 0.03));
    cbag.add('chair', box(0.044, 0.22, 0.044, sx * 0.33, 0.58, 0.2, 0, 0, 0, woodDark, 0.03));
  }
  for (let i = 0; i < 4; i++) {
    cbag.add('chair', box(0.6, 0.072, 0.034, 0, 0.6 + i * 0.112, -0.28 - i * 0.015, -0.14, 0, 0, i === 3 ? woodDark : wood, 0.05));
  }
  cbag.add('chair', box(0.54, 0.034, 0.038, 0, 0.2, 0.19, 0, 0, 0, woodDark, 0.03));
  cbag.add('chair', box(0.54, 0.034, 0.038, 0, 0.2, -0.21, 0, 0, 0, woodDark, 0.03));
  cbag.build(materials, chairGroup, { cast: true, receive: true });

  const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.068, 0.42), materials.blanket);
  cushion.position.set(0, 0.545, 0.02);
  cushion.rotation.x = -0.05;
  cushion.castShadow = true;
  cushion.receiveShadow = true;
  chairGroup.add(cushion);

  const throwBlanket = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.1, 0.3), materials.blanket);
  throwBlanket.position.set(0.02, 0.87, -0.32);
  throwBlanket.rotation.set(-0.18, -0.04, -0.05);
  throwBlanket.castShadow = true;
  chairGroup.add(throwBlanket);

  return chairGroup;
}

/**
 * Walkable 2nd-floor open timber terrace replacing the old gable roof:
 * - Heavy planked deck & underside rafters protecting the 1st-floor cabin
 * - Exterior west wooden staircase & upper landing
 * - West Pavilion: Glass Skylight Roof (transparent rain-beaded shader) + chair
 * - East Pavilion: 3D Corrugated Tin Roof + rain chain + chair
 * - Open central & front sky terrace overlooking the big umbrella & storm sea
 */
function buildUpperTerrace(bag, materials, group, textureBundle) {
  const rng = mulberry32(417);
  const yTop = UPPER_DECK.topY;
  const w = UPPER_DECK.maxX - UPPER_DECK.minX;
  const d = UPPER_DECK.maxZ - UPPER_DECK.minZ;
  const midZ = (UPPER_DECK.minZ + UPPER_DECK.maxZ) / 2;

  // --- 1. 2nd-floor deck planks, rim fascia & underside joists ---
  const plankW = 0.34;
  const gap = 0.035;
  const count = Math.floor(w / (plankW + gap));
  const usable = count * (plankW + gap) - gap;
  const midX = (UPPER_DECK.minX + UPPER_DECK.maxX) / 2;
  const startX = midX - usable / 2 + plankW / 2;
  for (let i = 0; i < count; i++) {
    const x = startX + i * (plankW + gap);
    const len = d - randRange(rng, 0, 0.08);
    const z = midZ + randRange(rng, -0.03, 0.03);
    const y = yTop - UPPER_DECK.thickness / 2 - randRange(rng, 0, 0.005);
    bag.add('deck', box(plankW - 0.01, UPPER_DECK.thickness, len, x, y, z, 0, 0, 0, '#e5dfd2', 0.075));
  }
  // Rim fascia & carrying joists (also forms the protective porch ceiling below)
  bag.add('timberDark', box(w + 0.24, 0.24, 0.18, midX, yTop - 0.18, UPPER_DECK.maxZ + 0.05, 0, 0, 0, '#8d785f', 0.03));
  bag.add('timberDark', box(w + 0.24, 0.24, 0.18, midX, yTop - 0.18, UPPER_DECK.minZ - 0.05, 0, 0, 0, '#86725a', 0.03));
  bag.add('timberDark', box(0.18, 0.24, d + 0.2, UPPER_DECK.minX - 0.04, yTop - 0.18, midZ, 0, 0, 0, '#8b765d', 0.03));
  bag.add('timberDark', box(0.18, 0.24, d + 0.2, UPPER_DECK.maxX + 0.04, yTop - 0.18, midZ, 0, 0, 0, '#8b765d', 0.03));
  for (let i = 0; i < 8; i++) {
    const x = UPPER_DECK.minX + 0.22 + (i / 7) * (w - 0.44);
    bag.add('timberDark', box(0.11, 0.16, d - 0.05, x, yTop - 0.24, midZ, 0, 0, 0, '#6b5843', 0.04));
  }
  // Watertight dark membrane sheet under the 2nd-floor planks so 1st-floor
  // lantern light never leaks upward through plank gaps.
  const underUpper = new THREE.Mesh(
    new THREE.PlaneGeometry(w - 0.06, d - 0.06),
    new THREE.MeshBasicMaterial({ color: '#030405', side: THREE.DoubleSide })
  );
  underUpper.rotation.x = -Math.PI / 2;
  underUpper.position.set(midX, yTop - 0.175, midZ);
  group.add(underUpper);

  // --- 2. 2nd-floor perimeter railings (open on west-north for stair landing) ---
  const railH = 1.02;
  const frontZ = UPPER_DECK.maxZ - 0.08;
  const backZ = UPPER_DECK.minZ + 0.08;
  const eastX = UPPER_DECK.maxX - 0.08;
  const westX = UPPER_DECK.minX + 0.08;
  const spanX = eastX - westX;
  const addUpperPost = (x, z) => {
    bag.add('timberDark', box(0.12, railH, 0.12, x, yTop + railH / 2, z, 0, 0, 0, '#a89277', 0.05));
    bag.add('timberDark', box(0.16, 0.05, 0.16, x, yTop + railH + 0.025, z, 0, 0, 0, '#867058', 0.03));
  };
  // Front & back rails
  for (const rz of [frontZ, backZ]) {
    for (let i = 0; i < 7; i++) {
      addUpperPost(westX + (i / 6) * spanX, rz);
    }
    bag.add('timberDark', box(spanX + 0.16, 0.095, 0.14, midX, yTop + railH, rz, 0, 0, 0, '#ab9478', 0.03));
    bag.add('timberDark', box(spanX + 0.08, 0.06, 0.075, midX, yTop + 0.52, rz, 0, 0, 0, '#917a61', 0.03));
    for (let i = 1; i < 28; i++) {
      if (i % 5 === 0) continue;
      const bx = westX + (i / 28) * spanX;
      bag.add('timber', box(0.038, 0.84, 0.038, bx, yTop + 0.44, rz, 0, 0, 0, '#9c866b', 0.05));
    }
  }
  // East full rail
  for (let i = 1; i < 5; i++) {
    addUpperPost(eastX, backZ + (i / 5) * (frontZ - backZ));
  }
  bag.add('timberDark', box(0.14, 0.095, frontZ - backZ + 0.12, eastX, yTop + railH, midZ, 0, 0, 0, '#ab9478', 0.03));
  bag.add('timberDark', box(0.075, 0.06, frontZ - backZ, eastX, yTop + 0.52, midZ, 0, 0, 0, '#917a61', 0.03));
  for (let i = 1; i < 22; i++) {
    if (i % 4 === 0) continue;
    const bz = backZ + (i / 22) * (frontZ - backZ);
    bag.add('timber', box(0.038, 0.84, 0.038, eastX, yTop + 0.44, bz, 0, 0, 0, '#9c866b', 0.05));
  }
  // West rail (only south of stair entry: z = -3.32 .. frontZ)
  const westStartZ = STAIRS_UP.endZ;
  const westSpan = frontZ - westStartZ;
  for (let i = 0; i <= 3; i++) {
    addUpperPost(westX, westStartZ + (i / 3) * westSpan);
  }
  bag.add('timberDark', box(0.14, 0.095, westSpan + 0.1, westX, yTop + railH, (westStartZ + frontZ) / 2, 0, 0, 0, '#ab9478', 0.03));
  bag.add('timberDark', box(0.075, 0.06, westSpan, westX, yTop + 0.52, (westStartZ + frontZ) / 2, 0, 0, 0, '#917a61', 0.03));
  for (let i = 1; i < 16; i++) {
    if (i % 5 === 0) continue;
    const bz = westStartZ + (i / 16) * westSpan;
    bag.add('timber', box(0.038, 0.84, 0.038, westX, yTop + 0.44, bz, 0, 0, 0, '#9c866b', 0.05));
  }

  // --- 3. Exterior west wooden staircase + upper landing ---
  const stMidX = (STAIRS_UP.minX + STAIRS_UP.maxX) / 2;
  const stW = STAIRS_UP.maxX - STAIRS_UP.minX;
  const stSteps = 15;
  const riseTotal = yTop - DECK.topY;
  const runTotal = STAIRS_UP.startZ - STAIRS_UP.endZ;
  for (const sx of [STAIRS_UP.minX + 0.04, STAIRS_UP.maxX - 0.04]) {
    bag.add('timberDark', strut(
      new THREE.Vector3(sx, DECK.topY + 0.04, STAIRS_UP.startZ + 0.08),
      new THREE.Vector3(sx, yTop - 0.06, STAIRS_UP.endZ),
      0.072,
      '#78634c',
      6
    ));
  }
  for (let i = 0; i < stSteps; i++) {
    const t = (i + 0.5) / stSteps;
    const ty = DECK.topY + t * riseTotal;
    const tz = STAIRS_UP.startZ - t * runTotal;
    bag.add('deck', box(stW + 0.02, 0.065, 0.34, stMidX, ty - 0.02, tz, 0, 0, 0, '#dfd6c6', 0.06));
  }
  // Upper landing platform connecting staircase top to the 2nd-floor terrace
  const landD = STAIRS_UP.endZ - STAIRS_UP.landingMinZ;
  const landMidZ = (STAIRS_UP.endZ + STAIRS_UP.landingMinZ) / 2;
  bag.add('deck', box(stW + 0.14, 0.15, landD + 0.1, stMidX + 0.03, yTop - 0.075, landMidZ, 0, 0, 0, '#e2dacb', 0.05));
  // Supporting legs under landing & stair midpoint down to 1st-floor deck + diagonal knee braces
  for (const lz of [STAIRS_UP.landingMinZ + 0.08, STAIRS_UP.endZ - 0.05]) {
    bag.add('timberDark', box(0.14, riseTotal, 0.14, STAIRS_UP.minX + 0.05, DECK.topY + riseTotal / 2, lz, 0, 0, 0, '#856e56', 0.03));
    bag.add('timberDark', strut(
      new THREE.Vector3(STAIRS_UP.minX + 0.08, yTop - 0.72, lz),
      new THREE.Vector3(STAIRS_UP.minX + 0.62, yTop - 0.14, lz),
      0.048,
      '#78634c',
      5
    ));
  }
  bag.add('timberDark', box(0.12, riseTotal * 0.52, 0.12, STAIRS_UP.minX + 0.05, DECK.topY + riseTotal * 0.26, -0.92, 0, 0, 0, '#7c6750', 0.03));
  bag.add('timberDark', box(0.12, riseTotal * 0.52, 0.12, STAIRS_UP.maxX - 0.05, DECK.topY + riseTotal * 0.26, -0.92, 0, 0, 0, '#7c6750', 0.03));
  // Stair outer handrail (west side) + landing north/west safety railings
  const outerRailX = STAIRS_UP.minX + 0.04;
  bag.add('timberDark', strut(
    new THREE.Vector3(outerRailX, DECK.topY + 0.96, STAIRS_UP.startZ),
    new THREE.Vector3(outerRailX, yTop + railH, STAIRS_UP.endZ),
    0.045,
    '#a38c70',
    6
  ));
  bag.add('timberDark', strut(
    new THREE.Vector3(outerRailX, DECK.topY + 0.5, STAIRS_UP.startZ),
    new THREE.Vector3(outerRailX, yTop + 0.54, STAIRS_UP.endZ),
    0.03,
    '#8f785f',
    5
  ));
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    const py = DECK.topY + t * riseTotal;
    const pz = STAIRS_UP.startZ - t * runTotal;
    bag.add('timberDark', box(0.08, 0.98, 0.08, outerRailX, py + 0.49, pz, 0, 0, 0, '#967f65', 0.04));
  }
  // Landing north safety rail (west side stays open as the high suspension bridge gateway!)
  addUpperPost(outerRailX, STAIRS_UP.landingMinZ + 0.06);
  addUpperPost(outerRailX, STAIRS_UP.endZ - 0.04);
  bag.add('timberDark', box(stW + 0.22, 0.09, 0.12, stMidX + 0.06, yTop + railH, STAIRS_UP.landingMinZ + 0.06, 0, 0, 0, '#ab9478', 0.03));
  bag.add('timberDark', box(stW + 0.14, 0.055, 0.07, stMidX + 0.06, yTop + 0.52, STAIRS_UP.landingMinZ + 0.06, 0, 0, 0, '#917a61', 0.03));
  // Overhead timber gateway arch header marking the ascending bridge to the Cliff Lighthouse Island
  bag.add('timberDark', box(0.14, 1.48, 0.14, outerRailX, yTop + railH + 0.72, STAIRS_UP.landingMinZ + 0.06, 0, 0, 0, '#8d755a', 0.03));
  bag.add('timberDark', box(0.14, 1.48, 0.14, outerRailX, yTop + railH + 0.72, STAIRS_UP.endZ - 0.04, 0, 0, 0, '#8d755a', 0.03));
  bag.add('timberDark', box(0.18, 0.14, landD + 0.34, outerRailX, yTop + railH + 1.44, landMidZ, 0, 0, 0, '#7c664e', 0.03));
  // Warm brass lantern on the upper landing post
  const stairLantern = buildLantern(materials, 0.72, textureBundle.softGlowMap);
  stairLantern.position.set(outerRailX + 0.08, yTop + railH + 0.22, STAIRS_UP.landingMinZ + 0.14);
  group.add(stairLantern);

  // --- 4. West Pavilion: Glass Skylight Roof + Chair + Lantern ---
  const gMinX = GLASS_CANOPY.minX;
  const gMaxX = GLASS_CANOPY.maxX;
  const gMinZ = GLASS_CANOPY.minZ;
  const gMaxZ = GLASS_CANOPY.maxZ;
  const gMidX = (gMinX + gMaxX) / 2;
  const gMidZ = (gMinZ + gMaxZ) / 2;
  const gW = gMaxX - gMinX;
  const gD = gMaxZ - gMinZ;
  const gAngle = Math.atan2(GLASS_CANOPY.backY - GLASS_CANOPY.frontY, gD);
  const gSlopeLen = Math.hypot(gD, GLASS_CANOPY.backY - GLASS_CANOPY.frontY);
  const gRoofMidY = (GLASS_CANOPY.backY + GLASS_CANOPY.frontY) / 2;

  for (const px of [gMinX + 0.08, gMaxX - 0.08]) {
    for (const [pz, topY] of [[gMinZ + 0.08, GLASS_CANOPY.backY], [gMaxZ - 0.08, GLASS_CANOPY.frontY]]) {
      const h = topY - yTop;
      bag.add('timberDark', box(0.13, h, 0.13, px, yTop + h / 2, pz, 0, 0, 0, '#6e5c4a', 0.04));
      bag.add('darkIron', box(0.16, 0.08, 0.16, px, yTop + 0.04, pz, 0, 0, 0, '#2a2e33', 0.02));
      bag.add('darkIron', box(0.16, 0.07, 0.16, px, topY - 0.03, pz, 0, 0, 0, '#2a2e33', 0.02));
    }
    // Side iron rafters + subtle timber knee braces
    bag.add('darkIron', box(0.085, 0.1, gSlopeLen + 0.18, px, gRoofMidY, gMidZ, gAngle, 0, 0, '#282c31', 0.02));
    bag.add('timberDark', strut(
      new THREE.Vector3(px, GLASS_CANOPY.frontY - 0.56, gMaxZ - 0.08),
      new THREE.Vector3(px, GLASS_CANOPY.frontY - 0.06, gMaxZ - 0.58),
      0.04,
      '#6d5b49',
      5
    ));
  }
  // Wrought-iron skylight perimeter beams & inner mullions framing 6 transparent glass panes
  bag.add('darkIron', box(gW + 0.16, 0.1, 0.09, gMidX, GLASS_CANOPY.backY, gMinZ + 0.04, 0, 0, 0, '#262a2f', 0.02));
  bag.add('darkIron', box(gW + 0.16, 0.1, 0.09, gMidX, GLASS_CANOPY.frontY, gMaxZ - 0.04, 0, 0, 0, '#262a2f', 0.02));
  for (const mx of [gMinX + gW * 0.34, gMinX + gW * 0.66]) {
    bag.add('darkIron', box(0.055, 0.075, gSlopeLen + 0.08, mx, gRoofMidY, gMidZ, gAngle, 0, 0, '#2d3238', 0.02));
  }
  bag.add('darkIron', box(gW + 0.04, 0.06, 0.055, gMidX, gRoofMidY, gMidZ, gAngle, 0, 0, '#2d3238', 0.02));

  // Sloped transparent skylight glass panel with live raindrop ripples & beads
  const { material: glassRoofMat, uniforms: glassRoofUniforms } = createGlassRoofMaterial();
  const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(gW + 0.12, gSlopeLen + 0.14), glassRoofMat);
  glassPane.position.set(gMidX, gRoofMidY + 0.048, gMidZ);
  glassPane.rotation.x = -Math.PI / 2 + gAngle;
  glassPane.renderOrder = 5;
  glassPane.name = 'upper-glass-roof';
  group.add(glassPane);

  // Chair, rug, side table & brass lantern under the Glass Roof
  const glassChair = buildTerraceChair(materials, {
    x: GLASS_CANOPY.chair.x,
    y: yTop,
    z: GLASS_CANOPY.chair.z,
    rotation: GLASS_CANOPY.chair.rotation,
  });
  group.add(glassChair);
  const glassRug = new THREE.Mesh(new THREE.PlaneGeometry(1.95, 1.55), materials.rug);
  glassRug.rotation.x = -Math.PI / 2;
  glassRug.rotation.z = 0.04;
  glassRug.position.set(gMidX - 0.1, yTop + 0.014, gMidZ + 0.05);
  glassRug.receiveShadow = true;
  group.add(glassRug);
  // Small wooden side table + mug + notebook + lantern
  const gt = GLASS_CANOPY.sideTable;
  const gtH = 0.56;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      bag.add('chair', box(0.046, gtH, 0.046, gt.x + sx * 0.19, yTop + gtH / 2, gt.z + sz * 0.19, 0, 0, 0, '#9b7b59', 0.04));
    }
  }
  bag.add('chair', box(0.5, 0.046, 0.5, gt.x, yTop + gtH, gt.z, 0, 0, 0, '#bfa07a', 0.03));
  bag.add('ceramic', cylinder(0.048, 0.04, 0.088, 10, gt.x + 0.11, yTop + gtH + 0.068, gt.z + 0.11, 0, 0, 0, '#989a90', 0.02));
  bag.add('paper', box(0.18, 0.012, 0.24, gt.x - 0.1, yTop + gtH + 0.029, gt.z + 0.08, 0, 0.25, 0, '#d8c9a8', 0.02));
  const glassLantern = buildLantern(materials, 0.78, textureBundle.softGlowMap);
  glassLantern.position.set(GLASS_CANOPY.lamp.x - 0.03, GLASS_CANOPY.lamp.y, GLASS_CANOPY.lamp.z - 0.09);
  group.add(glassLantern);

  // --- 5. East Pavilion: Corrugated Tin Roof + Rain Chain + Chair + Lantern ---
  const tMinX = TIN_CANOPY.minX;
  const tMaxX = TIN_CANOPY.maxX;
  const tMinZ = TIN_CANOPY.minZ;
  const tMaxZ = TIN_CANOPY.maxZ;
  const tMidX = (tMinX + tMaxX) / 2;
  const tMidZ = (tMinZ + tMaxZ) / 2;
  const tW = tMaxX - tMinX;
  const tD = tMaxZ - tMinZ;
  const tAngle = Math.atan2(TIN_CANOPY.backY - TIN_CANOPY.frontY, tD);
  const tSlopeLen = Math.hypot(tD, TIN_CANOPY.backY - TIN_CANOPY.frontY);
  const tRoofMidY = (TIN_CANOPY.backY + TIN_CANOPY.frontY) / 2;

  for (const px of [tMinX + 0.08, tMaxX - 0.08]) {
    for (const [pz, topY] of [[tMinZ + 0.08, TIN_CANOPY.backY], [tMaxZ - 0.08, TIN_CANOPY.frontY]]) {
      const h = topY - yTop;
      bag.add('timberDark', box(0.14, h, 0.14, px, yTop + h / 2, pz, 0, 0, 0, '#8d755b', 0.05));
    }
    bag.add('timberDark', box(0.095, 0.12, tSlopeLen + 0.26, px, tRoofMidY - 0.07, tMidZ, tAngle, 0, 0, '#7c654d', 0.04));
    bag.add('timber', strut(
      new THREE.Vector3(px, TIN_CANOPY.frontY - 0.56, tMaxZ - 0.08),
      new THREE.Vector3(px, TIN_CANOPY.frontY - 0.08, tMaxZ - 0.58),
      0.042,
      '#806a52',
      5
    ));
  }
  // Wooden purlins supporting the corrugated sheet metal
  for (let i = 0; i < 4; i++) {
    const f = i / 3;
    const pz = tMinZ + 0.1 + f * (tD - 0.2);
    const py = TIN_CANOPY.backY - f * (TIN_CANOPY.backY - TIN_CANOPY.frontY) - 0.045;
    bag.add('timber', box(tW + 0.2, 0.075, 0.085, tMidX, py, pz, tAngle, 0, 0, '#8c745a', 0.04));
  }
  // Genuine 3D sinusoidal corrugated galvanized sheet-metal roof mesh
  const tinGeo = buildCorrugatedTinSheet(tW + 0.26, tSlopeLen + 0.28, 30, 0.032);
  const tinMesh = new THREE.Mesh(tinGeo, materials.tinRoof);
  tinMesh.position.set(tMidX, tRoofMidY + 0.042, tMidZ);
  tinMesh.rotation.x = tAngle;
  tinMesh.castShadow = true;
  tinMesh.receiveShadow = true;
  tinMesh.name = 'upper-tin-roof';
  group.add(tinMesh);
  // Front galvanized rain gutter lip + copper/iron rain-chain at front-east corner
  bag.add('iron', box(tW + 0.28, 0.075, 0.085, tMidX, TIN_CANOPY.frontY - 0.04, tMaxZ + 0.12, 0, 0, 0, '#4c5255', 0.02));
  for (let i = 0; i < 11; i++) {
    const ry = TIN_CANOPY.frontY - 0.18 - i * 0.17;
    addTorus(bag, 'iron', 0.042, 0.009, tMaxX + 0.06, ry, tMaxZ + 0.11, i % 2 === 0 ? 0 : Math.PI / 2, Math.PI / 4, 0, '#5a5f61');
  }
  bag.add('metal', cylinder(0.19, 0.14, 0.22, 14, tMaxX + 0.06, yTop + 0.11, tMaxZ + 0.11, 0, 0, 0, '#424749', 0.02));

  // Chair, rug, side table & storm lantern under the Tin Roof
  const tinChair = buildTerraceChair(materials, {
    x: TIN_CANOPY.chair.x,
    y: yTop,
    z: TIN_CANOPY.chair.z,
    rotation: TIN_CANOPY.chair.rotation,
  });
  group.add(tinChair);
  const tinRug = new THREE.Mesh(new THREE.PlaneGeometry(1.95, 1.55), materials.rug);
  tinRug.rotation.x = -Math.PI / 2;
  tinRug.rotation.z = -0.05;
  tinRug.position.set(tMidX + 0.1, yTop + 0.014, tMidZ + 0.05);
  tinRug.receiveShadow = true;
  group.add(tinRug);
  const tt = TIN_CANOPY.sideTable;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      bag.add('chair', box(0.046, gtH, 0.046, tt.x + sx * 0.19, yTop + gtH / 2, tt.z + sz * 0.19, 0, 0, 0, '#9b7b59', 0.04));
    }
  }
  bag.add('chair', box(0.5, 0.046, 0.5, tt.x, yTop + gtH, tt.z, 0, 0, 0, '#bfa07a', 0.03));
  bag.add('ceramicDark', cylinder(0.048, 0.04, 0.088, 10, tt.x - 0.11, yTop + gtH + 0.068, tt.z + 0.11, 0, 0, 0, '#6a6558', 0.02));
  const tinLantern = buildLantern(materials, 0.78, textureBundle.softGlowMap);
  tinLantern.position.set(TIN_CANOPY.lamp.x + 0.03, TIN_CANOPY.lamp.y, TIN_CANOPY.lamp.z - 0.09);
  group.add(tinLantern);

  // --- 6. Stove chimney pipe rising cleanly through the back-east terrace ---
  const cx = FURNITURE.stove.x;
  const cz = FURNITURE.stove.z;
  bag.add('iron', cylinder(0.115, 0.125, 3.15, 12, cx, 8.15, cz, 0, 0, 0, '#36332d', 0.02));
  bag.add('iron', cylinder(0.24, 0.26, 0.12, 12, cx, yTop + 0.06, cz, 0, 0, 0, '#3e3a33', 0.02));
  bag.add('iron', cylinder(0.2, 0.1, 0.16, 12, cx, 9.75, cz, 0, 0, 0, '#3e3a33', 0.02));
  bag.add('iron', cylinder(0.04, 0.18, 0.13, 10, cx, 9.88, cz, 0, 0, 0, '#312f2a', 0.02));

  // --- 7. Falling rain drips off BOTH 2nd-floor pavilion front eaves ---
  const upperDripOrigins = [];
  for (let i = 0; i < 16; i++) {
    upperDripOrigins.push(new THREE.Vector3(gMinX + 0.06 + (i / 15) * (gW - 0.12), GLASS_CANOPY.frontY - 0.03, gMaxZ + 0.12));
  }
  for (let i = 0; i < 16; i++) {
    upperDripOrigins.push(new THREE.Vector3(tMinX + 0.06 + (i / 15) * (tW - 0.12), TIN_CANOPY.frontY - 0.06, tMaxZ + 0.14));
  }
  const upperDrips = new DripCurtain(upperDripOrigins, { intensity: 0.85 });
  group.add(upperDrips.object);

  return {
    angle: gAngle,
    width: w,
    glassRoofUniforms,
    glassLantern,
    tinLantern,
    stairLantern,
    upperDrips,
  };
}

// ---------------------------------------------------------------------------
// open door
// ---------------------------------------------------------------------------

function buildDoor(materials) {
  const group = new THREE.Group();
  group.position.set(DOOR.minX, HUT.floorY, DOOR.maxZ);
  group.rotation.y = 1.78;

  const leaf = new GeometryBag();
  const leafH = DOOR.maxY - DOOR.minY - 0.06;
  const leafW = DOOR.maxX - DOOR.minX - 0.05;
  // four vertical boards, z = thickness
  for (let i = 0; i < 4; i++) {
    const w = leafW / 4;
    leaf.add('timberDark', box(w - 0.01, leafH, 0.055, 0.03 + w * (i + 0.5), leafH / 2 + 0.02, 0, 0, 0, 0, '#8f7353', 0.06));
  }
  leaf.add('timberDark', box(leafW, 0.12, 0.03, 0.03 + leafW / 2, 0.38, 0.05, 0, 0, 0, '#6e563e', 0.03));
  leaf.add('timberDark', box(leafW, 0.12, 0.03, 0.03 + leafW / 2, leafH - 0.36, 0.05, 0, 0, 0, '#6e563e', 0.03));
  // diagonal brace
  leaf.add('timber', box(Math.hypot(leafW - 0.2, leafH - 0.8), 0.09, 0.035, 0.03 + leafW / 2, leafH / 2, 0.045, 0, 0, 0.34, '#7d654c', 0.04));
  // hinges and handle
  leaf.add('metal', box(0.11, 0.16, 0.06, 0.02, 0.36, 0.06, 0, 0, 0, '#565144', 0.02));
  leaf.add('metal', box(0.11, 0.16, 0.06, 0.02, leafH - 0.35, 0.06, 0, 0, 0, '#565144', 0.02));
  leaf.add('brass', cylinder(0.028, 0.028, 0.1, 8, leafW - 0.14, 1.0, 0.06, 0, 0, Math.PI / 2, '#8f744a', 0.02));
  leaf.build(materials, group, { cast: true, receive: true });
  return group;
}

// ---------------------------------------------------------------------------
// interior
// ---------------------------------------------------------------------------

function buildCeiling(bag) {
  // Planked ceiling, slightly cool-warm, with heavy beams beneath.
  const y = HUT.wallTop - 0.08;
  const rng = mulberry32(71);
  for (let i = 0; i < 20; i++) {
    const z = HUT.minZ + 0.08 + i * ((HUT.maxZ - HUT.minZ - 0.16) / 20);
    bag.add('interior', box(HUT.maxX - HUT.minX - 0.12, 0.055, (HUT.maxZ - HUT.minZ - 0.16) / 20 - 0.02, 0, y, z, 0, 0, 0, '#e4c6a0', 0.025));
  }
  for (const z of [-3.35, -1.55, 0.25]) {
    bag.add('timberDark', box(HUT.maxX - HUT.minX - 0.08, 0.17, 0.14, 0, y - 0.12, z, 0, 0, 0, '#7b6248', 0.025));
  }
  bag.add('timberDark', box(0.14, 0.17, HUT.maxZ - HUT.minZ - 0.15, 0, y - 0.12, (HUT.minZ + HUT.maxZ) / 2, 0, 0, 0, '#795f45', 0.025));
}

function buildBed(bag, materials) {
  const { x, z, w, d, topY } = FURNITURE.bed;
  const y0 = HUT.floorY;
  // Corner posts
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const h = sz < 0 ? 1.15 : 0.78;
      bag.add('furnitureDark', box(0.11, h, 0.11, x + sx * (w / 2), y0 + h / 2, z + sz * (d / 2), 0, 0, 0, '#a17c58', 0.03));
      bag.add('timber', cylinder(0.06, 0.075, 0.14, 8, x + sx * (w / 2), y0 + h + 0.05, z + sz * (d / 2), 0, 0, 0, '#b89b75', 0.03));
    }
  }
  bag.add('furnitureDark', box(w + 0.14, 0.2, 0.12, x, y0 + 0.34, z - d / 2, 0, 0, 0, '#8f6c4b', 0.02));
  bag.add('furnitureDark', box(w + 0.14, 0.2, 0.12, x, y0 + 0.34, z + d / 2, 0, 0, 0, '#8f6c4b', 0.02));
  bag.add('furnitureDark', box(0.12, 0.24, d, x - w / 2, y0 + 0.3, z, 0, 0, 0, '#8f6c4b', 0.02));
  bag.add('furnitureDark', box(0.12, 0.24, d, x + w / 2, y0 + 0.3, z, 0, 0, 0, '#8f6c4b', 0.02));
  // slats & mattress
  for (let i = 0; i < 5; i++) {
    bag.add('furniture', box(w - 0.1, 0.045, 0.13, x, y0 + 0.41, z - d / 2 + 0.3 + i * (d - 0.55) / 4, 0, 0, 0, '#bc9c73', 0.03));
  }
  bag.add('fabricDark', box(w - 0.16, 0.22, d - 0.22, x, y0 + 0.56, z, 0, 0, 0, '#6c5949', 0.03));
  // blanket over the mattress
  bag.add('blanket', box(w - 0.06, 0.075, d - 0.3, x, y0 + 0.69, z + 0.03, 0, 0, 0, '#d0c2ad', 0.02));
  bag.add('blanket', box(w - 0.03, 0.12, 0.5, x, y0 + 0.66, z + d / 2 - 0.36, 0.08, 0.03, 0.02, '#c3b49f', 0.03));
  // pillow
  bag.add('blanket', box(w - 0.3, 0.16, 0.42, x - 0.04, y0 + 0.76, z - d / 2 + 0.4, -0.08, 0.04, 0.03, '#ddd0bb', 0.02));
  // folded wool at the foot
  bag.add('blanket', box(w - 0.2, 0.12, 0.34, x + 0.04, y0 + 0.79, z + d / 2 - 0.27, 0, -0.12, 0, '#b4a48f', 0.02));
  // books stacked beneath
  bag.add('paper', box(0.3, 0.09, 0.22, x + 0.2, y0 + 0.53, z + 0.2, 0, 0.12, 0, '#c9b895', 0.02));
}

function buildTable(bag, materials) {
  const { x, z, w, d, topY } = FURNITURE.table;
  const y0 = HUT.floorY;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      bag.add('furnitureDark', box(0.09, topY - y0 - 0.08, 0.09, x + sx * (w / 2 - 0.12), y0 + (topY - y0) / 2 - 0.04, z + sz * (d / 2 - 0.1), 0, 0, 0, '#a07e59', 0.03));
    }
  }
  bag.add('furniture', box(w, 0.09, d, x, topY - 0.045, z, 0, 0, 0, '#caa87d', 0.03));
  bag.add('furnitureDark', box(w - 0.14, 0.12, 0.08, x, topY - 0.17, z + d / 2 - 0.11, 0, 0, 0, '#9b7955', 0.03));
  bag.add('furnitureDark', box(w - 0.14, 0.12, 0.08, x, topY - 0.17, z - d / 2 + 0.11, 0, 0, 0, '#9b7955', 0.03));
  bag.add('furnitureDark', box(0.08, 0.12, d - 0.22, x - w / 2 + 0.11, topY - 0.17, z, 0, 0, 0, '#9b7955', 0.03));
  bag.add('furnitureDark', box(0.08, 0.12, d - 0.22, x + w / 2 - 0.11, topY - 0.17, z, 0, 0, 0, '#9b7955', 0.03));

  // A plate, cup and chart on the table.
  bag.add('ceramicDark', cylinder(0.13, 0.13, 0.015, 15, x - 0.38, topY + 0.008, z + 0.12, 0, 0, 0, '#7d7462', 0.02));
  bag.add('ceramic', cylinder(0.05, 0.04, 0.09, 10, x - 0.12, topY + 0.05, z + 0.2, 0, 0, 0, '#89897b', 0.02));
  bag.add('paper', box(0.4, 0.008, 0.28, x + 0.26, topY + 0.008, z - 0.04, 0, 0.3, 0, '#d9c9aa', 0.02));
  // A bowl put under the roof leak above the table.
  bag.add('ceramic', cylinder(0.15, 0.09, 0.075, 16, x, topY + 0.038, z - 0.27, 0, 0, 0, '#8b806c', 0.025));
  bag.add('ceramicDark', cylinder(0.115, 0.115, 0.008, 16, x, topY + 0.071, z - 0.27, 0, 0, 0, '#3f4b47', 0.03));

  // A simple stool.
  const st = FURNITURE.stool;
  bag.add('furniture', cylinder(0.23, 0.2, 0.055, 12, st.x, HUT.floorY + 0.47, st.z, 0, 0, 0, '#bea07a', 0.04));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.4;
    bag.add('furnitureDark', cylinder(0.022, 0.032, 0.46, 6, st.x + Math.cos(a) * 0.14, HUT.floorY + 0.23, st.z + Math.sin(a) * 0.14, Math.sin(a) * 0.09, 0, -Math.cos(a) * 0.09, '#a17e58', 0.02));
  }

  return {
    lanternAnchor: new THREE.Vector3(x + 0.44, topY + 0.22, z - 0.22),
  };
}

function buildStove(bag, materials) {
  const { x, z } = FURNITURE.stove;
  const y0 = HUT.floorY;
  // Legs and body.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4;
    bag.add('iron', cylinder(0.035, 0.05, 0.18, 6, x + Math.cos(a) * 0.26, y0 + 0.09, z + Math.sin(a) * 0.26, 0, 0, 0, '#26251f', 0.02));
  }
  bag.add('iron', cylinder(0.35, 0.37, 0.7, 16, x, y0 + 0.53, z, 0, 0, 0, '#2a2922', 0.02));
  bag.add('metal', cylinder(0.37, 0.37, 0.05, 16, x, y0 + 0.91, z, 0, 0, 0, '#3b3730', 0.02));
  bag.add('iron', cylinder(0.075, 0.085, 2.4, 10, x, y0 + 2.1, z, 0, 0, 0, '#36332b', 0.02));
  bag.add('iron', cylinder(0.3, 0.24, 0.08, 14, x, y0 + 0.95, z, 0, 0, 0, '#3a3630', 0.02));
  // Little door + vents on the front (toward the room).
  bag.add('iron', box(0.36, 0.32, 0.035, x, y0 + 0.48, z + 0.365, 0, 0, 0, '#1d1c18', 0.02));
  bag.add('metal', box(0.33, 0.025, 0.045, x, y0 + 0.35, z + 0.372, 0, 0, 0, '#4c4437', 0.02));
  bag.add('metal', box(0.33, 0.025, 0.045, x, y0 + 0.49, z + 0.372, 0, 0, 0, '#4c4437', 0.02));
  bag.add('metal', box(0.33, 0.025, 0.045, x, y0 + 0.63, z + 0.372, 0, 0, 0, '#4c4437', 0.02));
  bag.add('brass', cylinder(0.018, 0.018, 0.11, 6, x + 0.19, y0 + 0.49, z + 0.4, 0, 0, Math.PI / 2, '#8d6c40', 0.02));
  // Kettle on top.
  bag.add('iron', cylinder(0.16, 0.14, 0.2, 12, x, y0 + 1.07, z, 0, 0, 0, '#34312a', 0.02));
  bag.add('metal', cylinder(0.06, 0.09, 0.04, 10, x, y0 + 1.19, z, 0, 0, 0, '#4b4438', 0.02));
  bag.add('metal', cylinder(0.025, 0.018, 0.24, 6, x + 0.2, y0 + 1.16, z + 0.04, 0, 0, -0.9, '#4b4438', 0.02));
  const handle = new THREE.TorusGeometry(0.13, 0.012, 5, 12, Math.PI);
  attachColor(handle, '#4b4438');
  handle.rotateZ(Math.PI / 2);
  handle.translate(x, y0 + 1.26, z);
  bag.add('metal', handle);
  // A stack of logs and a bucket of kindling.
  for (let i = 0; i < 4; i++) {
    bag.add('timber', cylinder(0.055, 0.06, 0.7, 6, x - 0.55, y0 + 0.08 + i * 0.08, z - 0.15 + (i % 2) * 0.1, 0, 0, Math.PI / 2 + 0.04 * (i - 1), '#a98b69', 0.03));
  }
  bag.add('metal', cylinder(0.13, 0.1, 0.2, 10, x - 0.52, y0 + 0.1, z - 1.0, 0, 0, 0, '#49463d', 0.02));
  return {
    fireAnchor: new THREE.Vector3(x + 0.02, y0 + 0.49, z + 0.39),
    kettleAnchor: new THREE.Vector3(x, y0 + 1.28, z),
  };
}

function buildShelfAndChest(bag, materials) {
  const { x, z, w, d, topY } = FURNITURE.chest;
  bag.add('furnitureDark', box(w, 0.38, d, x, HUT.floorY + 0.23, z, 0, 0, 0, '#8f6d4b', 0.03));
  bag.add('furniture', box(w + 0.04, 0.05, d + 0.04, x, HUT.floorY + 0.44, z, 0, 0, 0, '#c5a47a', 0.03));
  bag.add('metal', box(w - 0.1, 0.05, 0.03, x, HUT.floorY + 0.3, z - d / 2 - 0.01, 0, 0, 0, '#4d493f', 0.02));
  bag.add('metal', box(w - 0.1, 0.05, 0.03, x, HUT.floorY + 0.3, z + d / 2 + 0.01, 0, 0, 0, '#4d493f', 0.02));
  bag.add('brass', box(0.07, 0.09, 0.035, x, HUT.floorY + 0.3, z + d / 2 + 0.025, 0, 0, 0, '#8f7447', 0.02));
  bag.add('blanket', box(w - 0.08, 0.12, d - 0.06, x - 0.02, HUT.floorY + 0.51, z, -0.03, 0.06, 0.02, '#c6b7a2', 0.02));

  // Shelf above the chest, right wall.
  const sy = 5.52;
  bag.add('furniture', box(0.26, 0.045, 1.3, HUT.maxX - 0.2, sy, z + 0.1, 0, 0, 0, '#bb9a73', 0.02));
  for (const sz of [-1, 1]) {
    bag.add('furnitureDark', box(0.2, 0.25, 0.045, HUT.maxX - 0.24, sy - 0.15, z + 0.1 + sz * 0.56, 0, 0, 0.4, '#927252', 0.02));
  }
  // books and jars
  for (let i = 0; i < 5; i++) {
    bag.add('paper', box(0.06 + i * 0.008, 0.2 + (i % 2) * 0.04, 0.17, HUT.maxX - 0.19, sy + 0.12, z - 0.45 + i * 0.12, 0, -0.1 + i * 0.04, 0, i % 2 ? '#b9a886' : '#8d654e', 0.03));
  }
  for (let i = 0; i < 2; i++) {
    bag.add('ceramicDark', cylinder(0.055, 0.05, 0.15, 10, HUT.maxX - 0.2, sy + 0.1, z + 0.42 + i * 0.13, 0, 0, 0, '#6e695b', 0.03));
  }
  // Hanging herb bundles from a ceiling beam.
  const herbX = -0.9;
  for (let i = 0; i < 3; i++) {
    const hx = herbX + i * 0.16;
    bag.add('rope', cylinder(0.006, 0.006, 0.22, 4, hx, 6.18, -1.55, 0, 0, 0, '#8b7857', 0.02));
    bag.add('moss', cylinder(0.04, 0.015, 0.34, 5, hx, 5.95, -1.55, 0.06, 0.2, 0.02, '#66734c', 0.08));
  }
}

function buildCurtains(materials, group) {
  // Two heavy curtains either side of the big back window.
  const panels = [];
  const makePanel = (side) => {
    const w = 0.38;
    const h = 0.92;
    const seg = 12;
    const positions = [];
    const uvs = [];
    const indices = [];
    for (let iy = 0; iy <= 4; iy++) {
      for (let ix = 0; ix <= seg; ix++) {
        const u = ix / seg;
        const v = iy / 4;
        const wave = Math.sin(u * 9.0 + side * 1.7) * 0.035 * (0.4 + v);
        positions.push((u - 0.5) * w, (0.5 - v) * h, wave);
        uvs.push(u, v);
      }
    }
    for (let iy = 0; iy < 4; iy++) {
      for (let ix = 0; ix < seg; ix++) {
        const a = iy * (seg + 1) + ix;
        const b = a + seg + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, materials.fabricDark);
    mesh.position.set(side < 0 ? WINDOWS.back.minX + 0.12 : WINDOWS.back.maxX - 0.12, 5.86, WINDOWS.back.z + 0.12);
    mesh.rotation.y = side * 0.06;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    panels.push({ mesh, side, baseRot: mesh.rotation.y, baseZ: mesh.position.z, baseX: mesh.position.x });
  };
  makePanel(-1);
  makePanel(1);

  // Curtain tie-backs.
  const tie = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.008, 4, 10), materials.brass);
  tie.position.set(WINDOWS.back.minX + 0.08, 5.6, WINDOWS.back.z + 0.18);
  tie.rotation.x = Math.PI / 2;
  group.add(tie);
  const tie2 = tie.clone();
  tie2.position.x = WINDOWS.back.maxX - 0.08;
  group.add(tie2);
  return panels;
}

function buildRug(materials, group) {
  const geo = new THREE.PlaneGeometry(2.6, 2.05);
  const rug = new THREE.Mesh(geo, materials.rug);
  rug.rotation.x = -Math.PI / 2;
  rug.rotation.z = 0.06;
  rug.position.set(0.15, HUT.floorY + 0.018, -1.6);
  rug.receiveShadow = true;
  group.add(rug);

  const mat = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.52), materials.rug);
  mat.rotation.x = -Math.PI / 2;
  mat.position.set((DOOR.minX + DOOR.maxX) / 2, HUT.floorY + 0.02, 0.98);
  mat.receiveShadow = true;
  group.add(mat);
}

function buildSmallInteriorDetails(materials, group, bag) {
  // boots by the door
  for (let i = 0; i < 2; i++) {
    bag.add('fabricDark', box(0.13, 0.25, 0.26, -2.72 + i * 0.18, HUT.floorY + 0.125, 0.88, 0, 0.2, 0, '#3f352e', 0.02));
    bag.add('fabricDark', box(0.15, 0.08, 0.12, -2.7 + i * 0.18, HUT.floorY + 0.04, 1.0, 0, 0.2, 0, '#332b25', 0.02));
  }
  // Coat on a peg by the door.
  bag.add('fabricDark', box(0.32, 0.62, 0.09, -2.86, 5.58, 0.35, 0, 0.2, 0.03, '#4a3e33', 0.02));
  bag.add('furnitureDark', cylinder(0.018, 0.018, 0.16, 5, -2.86, 5.95, 0.3, Math.PI / 2, 0, 0, '#8e7452', 0.02));
  // candles / bottles on the back sill
  bag.add('ceramicDark', cylinder(0.045, 0.035, 0.12, 8, WINDOWS.back.minX + 0.18, 5.32, WINDOWS.back.z + 0.08, 0, 0, 0, '#5c584d', 0.03));
  bag.add('candle', cylinder(0.024, 0.028, 0.16, 8, WINDOWS.back.minX + 0.18, 5.46, WINDOWS.back.z + 0.08, 0, 0, 0, '#d4c39c', 0.02));
  bag.add('ceramic', cylinder(0.05, 0.04, 0.09, 8, WINDOWS.back.maxX - 0.2, 5.31, WINDOWS.back.z + 0.08, 0, 0, 0, '#77766a', 0.03));
  // An old chart pinned to the wall.
  bag.add('paper', box(0.52, 0.012, 0.38, 1.35, 5.7, HUT.minZ + 0.14, 0, 0, 0.03, '#cdbb9b', 0.02));
}

// ---------------------------------------------------------------------------
// assembly
// ---------------------------------------------------------------------------

/**
 * Builds the 2-flight coastal wooden staircase descending from the west deck
 * gate down to the dry sandy beach cove beneath the stilt cabin, plus the
 * cozy sheltered chair, dry woven mat, driftwood table, lantern & eave drips.
 * All coordinates are converted to hut-local Y by subtracting CABIN_LIFT.
 */
function buildBeachStairsAndCove(bag, materials, group, textureBundle) {
  const yTop = DECK.topY; // 4.20 local (= 7.75 world)
  const yMid = STAIRS_BEACH.midY - CABIN_LIFT; // 1.10 local (= 4.65 world)
  const yBot = BEACH_COVE.floorY - CABIN_LIFT; // -1.93 local (= 1.62 world)
  const railH = 0.94;

  // --- 1. Upper entry balcony outside west deck gate ---
  const gateMidX = (STAIRS_BEACH.upperMinX + -4.95) / 2;
  const gateW = -4.95 - STAIRS_BEACH.upperMinX;
  const gateMidZ = (STAIRS_BEACH.gateMinZ + STAIRS_BEACH.gateMaxZ) / 2;
  const gateD = STAIRS_BEACH.gateMaxZ - STAIRS_BEACH.gateMinZ;
  bag.add('deck', box(gateW, 0.14, gateD, gateMidX, yTop - 0.07, gateMidZ, 0, 0, 0, '#d8cfb8', 0.06));
  // Safety railing on south & west edges of the gate balcony
  const gWestX = STAIRS_BEACH.upperMinX + 0.05;
  const gSouthZ = STAIRS_BEACH.gateMaxZ - 0.04;
  bag.add('timberDark', box(0.11, railH, 0.11, gWestX, yTop + railH / 2, gSouthZ, 0, 0, 0, '#9f876c', 0.04));
  bag.add('timberDark', box(0.11, railH, 0.11, gWestX, yTop + railH / 2, STAIRS_BEACH.gateMinZ + 0.04, 0, 0, 0, '#9f876c', 0.04));
  bag.add('timberDark', box(gateW + 0.12, 0.09, 0.11, gateMidX, yTop + railH, gSouthZ, 0, 0, 0, '#ad967a', 0.03));
  bag.add('timberDark', box(0.11, 0.09, gateD + 0.08, gWestX, yTop + railH, gateMidZ, 0, 0, 0, '#ad967a', 0.03));
  bag.add('timberDark', box(0.08, 0.06, gateD, gWestX, yTop + 0.5, gateMidZ, 0, 0, 0, '#927c62', 0.03));
  // Supporting timber piling under outer corner down to sand
  bag.add('timberDark', strut(
    new THREE.Vector3(gWestX, yTop - 0.1, gSouthZ),
    new THREE.Vector3(gWestX - 0.12, yBot - 0.7, gSouthZ + 0.1),
    0.11,
    '#6a5844',
    6
  ));

  // --- 2. Flight 1: upper stair running north (z: 3.72 -> -0.22) ---
  const uMidX = (STAIRS_BEACH.upperMinX + STAIRS_BEACH.upperMaxX) / 2;
  const uW = STAIRS_BEACH.upperMaxX - STAIRS_BEACH.upperMinX;
  const uSteps = 16;
  for (const sx of [STAIRS_BEACH.upperMinX + 0.06, STAIRS_BEACH.upperMaxX - 0.06]) {
    bag.add('timberDark', strut(
      new THREE.Vector3(sx, yTop - 0.08, STAIRS_BEACH.upperStartZ + 0.04),
      new THREE.Vector3(sx, yMid - 0.08, STAIRS_BEACH.upperEndZ - 0.04),
      0.075,
      '#6b5743',
      6
    ));
  }
  for (let i = 0; i < uSteps; i++) {
    const t = (i + 0.5) / uSteps;
    const ty = yTop + (yMid - yTop) * t;
    const tz = STAIRS_BEACH.upperStartZ + (STAIRS_BEACH.upperEndZ - STAIRS_BEACH.upperStartZ) * t;
    bag.add('deck', box(uW - 0.06, 0.065, 0.27, uMidX, ty - 0.03, tz, 0, 0, 0, '#d5ccb8', 0.07));
  }
  // Outer west handrail on Flight 1
  bag.add('timberDark', strut(
    new THREE.Vector3(gWestX, yTop + railH, STAIRS_BEACH.upperStartZ),
    new THREE.Vector3(gWestX, yMid + railH, STAIRS_BEACH.upperEndZ),
    0.048,
    '#a38c70',
    6
  ));
  bag.add('timberDark', strut(
    new THREE.Vector3(gWestX, yTop + 0.5, STAIRS_BEACH.upperStartZ),
    new THREE.Vector3(gWestX, yMid + 0.5, STAIRS_BEACH.upperEndZ),
    0.032,
    '#8c765d',
    5
  ));
  for (let i = 1; i <= 3; i++) {
    const t = i / 4;
    const py = yTop + (yMid - yTop) * t;
    const pz = STAIRS_BEACH.upperStartZ + (STAIRS_BEACH.upperEndZ - STAIRS_BEACH.upperStartZ) * t;
    bag.add('timberDark', box(0.09, railH, 0.09, gWestX, py + railH / 2, pz, 0, 0, 0, '#967e63', 0.04));
  }

  // --- 3. Mid-Landing Platform (y = 4.65 world) ---
  const mMidX = (STAIRS_BEACH.midMinX + STAIRS_BEACH.midMaxX) / 2;
  const mW = STAIRS_BEACH.midMaxX - STAIRS_BEACH.midMinX;
  const mMidZ = (STAIRS_BEACH.midMinZ + STAIRS_BEACH.midMaxZ) / 2;
  const mD = STAIRS_BEACH.midMaxZ - STAIRS_BEACH.midMinZ;
  bag.add('deck', box(mW, 0.14, mD, mMidX, yMid - 0.07, mMidZ, 0, 0, 0, '#cfc5b0', 0.07));
  // Mid-landing railings (west & north sides) + sturdy support posts to sand
  const mNorthZ = STAIRS_BEACH.midMinZ + 0.05;
  bag.add('timberDark', box(0.11, railH, 0.11, gWestX, yMid + railH / 2, mNorthZ, 0, 0, 0, '#967e63', 0.04));
  bag.add('timberDark', box(0.11, railH, 0.11, STAIRS_BEACH.midMaxX - 0.05, yMid + railH / 2, mNorthZ, 0, 0, 0, '#967e63', 0.04));
  bag.add('timberDark', box(mW + 0.1, 0.09, 0.11, mMidX, yMid + railH, mNorthZ, 0, 0, 0, '#a89074', 0.03));
  bag.add('timberDark', box(0.11, 0.09, mD + 0.1, gWestX, yMid + railH, mMidZ, 0, 0, 0, '#a89074', 0.03));
  for (const [px, pz] of [
    [gWestX, mNorthZ],
    [STAIRS_BEACH.midMaxX - 0.06, mNorthZ],
    [gWestX, STAIRS_BEACH.midMaxZ],
  ]) {
    bag.add('timberDark', strut(
      new THREE.Vector3(px, yMid - 0.1, pz),
      new THREE.Vector3(px, yBot - 0.7, pz),
      0.1,
      '#64523f',
      6
    ));
  }

  // --- 4. Flight 2: lower stair running south onto dry sandy beach (z: -0.18 -> 3.65) ---
  const lMidX = (STAIRS_BEACH.lowerMinX + STAIRS_BEACH.lowerMaxX) / 2;
  const lW = STAIRS_BEACH.lowerMaxX - STAIRS_BEACH.lowerMinX;
  const lSteps = 16;
  for (const sx of [STAIRS_BEACH.lowerMinX + 0.06, STAIRS_BEACH.lowerMaxX - 0.06]) {
    bag.add('timberDark', strut(
      new THREE.Vector3(sx, yMid - 0.08, STAIRS_BEACH.lowerStartZ - 0.04),
      new THREE.Vector3(sx, yBot - 0.04, STAIRS_BEACH.lowerEndZ + 0.06),
      0.072,
      '#6b5743',
      6
    ));
  }
  for (let i = 0; i < lSteps; i++) {
    const t = (i + 0.5) / lSteps;
    const ty = yMid + (yBot - yMid) * t;
    const tz = STAIRS_BEACH.lowerStartZ + (STAIRS_BEACH.lowerEndZ - STAIRS_BEACH.lowerStartZ) * t;
    bag.add('deck', box(lW - 0.06, 0.065, 0.26, lMidX, ty - 0.03, tz, 0, 0, 0, '#d5ccb8', 0.07));
  }
  // Inner handrail on Flight 2 (guides you smoothly down to the dry sand)
  const lRailX = STAIRS_BEACH.lowerMaxX - 0.04;
  bag.add('timberDark', strut(
    new THREE.Vector3(lRailX, yMid + railH, STAIRS_BEACH.lowerStartZ),
    new THREE.Vector3(lRailX, yBot + railH, STAIRS_BEACH.lowerEndZ),
    0.045,
    '#a38c70',
    6
  ));
  for (let i = 0; i <= 3; i++) {
    const t = i / 3;
    const py = yMid + (yBot - yMid) * t;
    const pz = STAIRS_BEACH.lowerStartZ + (STAIRS_BEACH.lowerEndZ - STAIRS_BEACH.lowerStartZ) * t;
    bag.add('timberDark', box(0.085, railH, 0.085, lRailX, py + railH / 2, pz, 0, 0, 0, '#967e63', 0.04));
  }
  // Small weathered landing board on the sand at the bottom of the stairs
  bag.add('deck', box(1.15, 0.07, 0.68, lMidX, yBot + 0.02, STAIRS_BEACH.lowerEndZ + 0.36, 0, 0.04, 0, '#c8beaa', 0.08));

  // --- 5. Cozy under-deck beach armchair resting on dry sand ---
  const cx = BEACH_COVE.chair.x;
  const cz = BEACH_COVE.chair.z;
  // Dry woven hemp/straw floor mat under the chair & feet (reads unmistakably dry!)
  const mat = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.028, 1.85), materials.rug);
  mat.position.set(cx, yBot + 0.016, cz + 0.28);
  mat.rotation.y = 0.03;
  mat.receiveShadow = true;
  group.add(mat);

  const chairGroup = new THREE.Group();
  chairGroup.position.set(cx, yBot, cz);
  chairGroup.rotation.y = BEACH_COVE.chair.rotation;
  const chBag = new GeometryBag();
  // Sturdy splayed legs slightly settled into the dry sand
  const legPos = [
    [-0.32, 0.23, -0.3],
    [0.32, 0.23, -0.3],
    [-0.32, 0.26, 0.28],
    [0.32, 0.26, 0.28],
  ];
  for (const [lx, ly, lz] of legPos) {
    chBag.add('timberDark', box(0.068, ly * 2, 0.068, lx, ly, lz, lz < 0 ? -0.06 : 0.04, 0, 0, '#8d755b', 0.05));
  }
  // Cross stretchers
  chBag.add('timberDark', box(0.66, 0.045, 0.05, 0, 0.18, -0.28, 0, 0, 0, '#7c664e', 0.04));
  chBag.add('timberDark', box(0.66, 0.045, 0.05, 0, 0.20, 0.26, 0, 0, 0, '#7c664e', 0.04));
  // Slatted reclining seat
  for (let i = 0; i < 6; i++) {
    const z = -0.26 + i * 0.11;
    const y = 0.43 + i * 0.008;
    chBag.add('timber', box(0.64, 0.035, 0.092, 0, y, z, -0.08, 0, 0, '#b89f81', 0.06));
  }
  // Wide coastal lounge armrests
  for (const sx of [-1, 1]) {
    chBag.add('timber', box(0.095, 0.042, 0.72, sx * 0.35, 0.68, 0.01, -0.04, 0, 0, '#bfa78a', 0.05));
    chBag.add('timberDark', box(0.058, 0.28, 0.058, sx * 0.34, 0.54, 0.28, 0, 0, 0, '#877058', 0.04));
    // Recline back stiles
    chBag.add('timberDark', box(0.06, 0.78, 0.06, sx * 0.31, 0.78, -0.34, -0.24, 0, 0, '#8b7359', 0.04));
  }
  // Curved slatted backrest
  for (let i = 0; i < 4; i++) {
    chBag.add('timber', box(0.58, 0.11, 0.032, 0, 0.62 + i * 0.145, -0.31 - i * 0.035, -0.24, 0, 0, '#c0a88b', 0.05));
  }
  chBag.build(materials, chairGroup, { cast: true, receive: true });

  // Soft dry plaid cushion & draped wool throw blanket on the beach chair
  const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.07, 0.52), materials.blanket);
  cushion.position.set(0, 0.50, 0.02);
  cushion.rotation.x = -0.07;
  cushion.castShadow = true;
  cushion.receiveShadow = true;
  chairGroup.add(cushion);

  const throwBlanket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.085, 0.48), materials.blanket);
  throwBlanket.position.set(-0.34, 0.72, 0.03);
  throwBlanket.rotation.set(-0.04, 0.02, 0.18);
  throwBlanket.castShadow = true;
  chairGroup.add(throwBlanket);
  group.add(chairGroup);

  // --- 6. Handcrafted driftwood slat table + lantern + steaming mug + coastal props ---
  const tx = BEACH_COVE.sideTable.x;
  const tz = BEACH_COVE.sideTable.z;
  const tRot = -0.24;
  const cosT = Math.cos(tRot);
  const sinT = Math.sin(tRot);
  const tLocal = (lx, lz) => [tx + lx * cosT - lz * sinT, tz + lx * sinT + lz * cosT];

  // Four weathered driftwood legs + lower stretcher shelf
  for (const sx of [-0.22, 0.22]) {
    for (const sz of [-0.19, 0.19]) {
      const [wx, wz] = tLocal(sx, sz);
      bag.add('timberDark', cylinder(0.032, 0.038, 0.46, 7, wx, yBot + 0.23, wz, sz * 0.08, 0, -sx * 0.08, '#7a634b', 0.06));
    }
  }
  bag.add('timberDark', box(0.48, 0.036, 0.38, tx, yBot + 0.18, tz, 0, tRot, 0, '#816a51', 0.05));
  // Open weathered rain journal resting on the lower driftwood shelf
  bag.add('paper', box(0.24, 0.024, 0.18, tx - 0.03, yBot + 0.21, tz + 0.02, 0, tRot + 0.18, 0, '#d6c6a5', 0.03));
  // Three weathered driftwood top planks with natural gaps
  for (let p = -1; p <= 1; p++) {
    const [px, pz] = tLocal(0, p * 0.175);
    bag.add('timber', box(0.64, 0.048, 0.16, px, yBot + 0.475 + (p === 0 ? 0.003 : 0), pz, 0, tRot + p * 0.012, 0, '#b39878', 0.06));
  }

  // Ceramic tea mug with handle & live rising warm steam
  const [mx, mz] = tLocal(-0.18, 0.14);
  bag.add('ceramic', cylinder(0.044, 0.039, 0.098, 12, mx, yBot + 0.55, mz, 0, 0, 0, '#9d988a', 0.04));
  addTorus(bag, 'ceramic', 0.028, 0.007, mx - 0.044, yBot + 0.55, mz, 0, 0.4, 0, '#938e80');
  const coveMugSteam = new Steam(new THREE.Vector3(mx, yBot + 0.62, mz), 14, {
    color: '#cfc4b4',
    scale: 0.75,
  });
  group.add(coveMugSteam.object);

  // Coiled dry mooring rope + woven wicker creel basket + driftwood footrest plank
  for (let k = 0; k < 4; k++) {
    addTorus(bag, 'rope', 0.23 - k * 0.026, 0.028, -1.18, yBot + 0.028 + k * 0.042, 0.62, Math.PI / 2, 0, 0, '#917d5f');
  }
  // Woven wicker fisherman's creel basket beside the rope coil
  const bx = -1.68;
  const bz = 1.05;
  bag.add('timber', cylinder(0.21, 0.17, 0.28, 12, bx, yBot + 0.14, bz, 0.04, 0.3, -0.05, '#9d825f', 0.07));
  bag.add('rope', cylinder(0.22, 0.22, 0.035, 12, bx, yBot + 0.28, bz, 0.04, 0.3, -0.05, '#7e684b', 0.04));
  // Netted antique sea-green glass fishing float resting in the sand beside the creel
  const floatGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#1e4d48',
    roughness: 0.14,
    metalness: 0.05,
    transparent: true,
    opacity: 0.78,
    envMapIntensity: 1.3,
  });
  const glassFloat = new THREE.Mesh(
    new THREE.SphereGeometry(0.115, 14, 12),
    floatGlassMat
  );
  glassFloat.position.set(-1.38, yBot + 0.11, 1.24);
  group.add(glassFloat);
  addTorus(bag, 'rope', 0.118, 0.012, -1.38, yBot + 0.11, 1.24, 0.4, 0.2, 0, '#857154');
  addTorus(bag, 'rope', 0.118, 0.012, -1.38, yBot + 0.11, 1.24, 1.9, 0.5, 0, '#857154');

  // Weathered driftwood stepping/footrest plank on dry sand toward the water
  bag.add('deck', box(0.92, 0.045, 0.26, -0.14, yBot + 0.018, 1.15, 0, -0.09, 0, '#b5a489', 0.08));

  // Warm brass storm lantern on the driftwood table (hero lighting for dry sand)
  const [lx, lz] = tLocal(0.08, -0.04);
  const coveLantern = buildLantern(materials, 0.90, textureBundle.softGlowMap);
  coveLantern.position.set(lx, yBot + 0.64, lz);
  group.add(coveLantern);

  // Overhead hanging brass eave lantern suspended from a wooden deck joist:
  // casts warm golden light across the real 3D wooden planks overhead AND
  // rakes warm amber rim-light directly through the falling rain curtain!
  const eaveLampLocalY = BEACH_COVE.eaveLamp.y - CABIN_LIFT;
  const eaveChainLen = (DECK.topY - 0.32) - (eaveLampLocalY + 0.26);
  if (eaveChainLen > 0.05) {
    bag.add(
      'iron',
      cylinder(
        0.012,
        0.012,
        eaveChainLen,
        6,
        BEACH_COVE.eaveLamp.x,
        eaveLampLocalY + 0.26 + eaveChainLen / 2,
        BEACH_COVE.eaveLamp.z,
        0,
        0,
        0,
        '#3a352e',
        0.02
      )
    );
  }
  const coveEaveLantern = buildLantern(materials, 0.82, textureBundle.softGlowMap);
  coveEaveLantern.position.set(BEACH_COVE.eaveLamp.x, eaveLampLocalY, BEACH_COVE.eaveLamp.z);
  group.add(coveEaveLantern);

  // Wayfinding stair lantern on the beach-stair mid-landing post + deck gate post
  const beachStairLantern = buildLantern(materials, 0.72, textureBundle.softGlowMap);
  beachStairLantern.position.set(STAIRS_BEACH.midMaxX - 0.05, yMid + railH + 0.16, STAIRS_BEACH.midMinZ + 0.05);
  group.add(beachStairLantern);

  const beachGateLantern = buildLantern(materials, 0.72, textureBundle.softGlowMap);
  beachGateLantern.position.set(DECK.minX + 0.08, yTop + 1.26, STAIRS_BEACH.gateMinZ);
  group.add(beachGateLantern);

  // Dense eave rain drips falling off the front wooden cabin deck onto the wet sand puddles!
  const deckEaveDrops = [];
  const eaveRng = mulberry32(819);
  for (let i = 0; i < 64; i++) {
    const dx = -5.1 + (i / 63) * 10.2 + randRange(eaveRng, -0.08, 0.08);
    const dz = DECK.maxZ + 0.08 + randRange(eaveRng, -0.04, 0.09);
    deckEaveDrops.push(new THREE.Vector3(dx, DECK.topY - 0.34, dz));
  }
  const underDeckDrips = new DripCurtain(deckEaveDrops, DECK.topY - 0.34 - (yBot - 0.68), {
    color: '#cce0ea',
    rate: 0.92,
  });
  group.add(underDeckDrips.object);

  return {
    coveLantern,
    coveEaveLantern,
    coveMugSteam,
    beachStairLantern,
    beachGateLantern,
    underDeckDrips,
  };
}

export function createHut(materials, textureBundle) {
  const group = new THREE.Group();
  group.name = 'stilt-cabin';
  const bag = new GeometryBag();

  buildDeck(bag);
  buildStilts(bag);
  buildRailing(bag);
  buildWalls(bag);
  const roofInfo = buildUpperTerrace(bag, materials, group, textureBundle);
  const beachInfo = buildBeachStairsAndCove(bag, materials, group, textureBundle);
  buildCeiling(bag);
  buildBed(bag, materials);
  const tableAnchors = buildTable(bag, materials);
  const stoveAnchors = buildStove(bag, materials);
  buildShelfAndChest(bag, materials);
  buildSmallInteriorDetails(materials, group, bag);

  bag.build(materials, group, { cast: true, receive: true });

  // A dark backer just under the planks: at night the gaps should read as
  // depth, not as red light leaking up from the sea.
  const underDeck = new THREE.Mesh(
    new THREE.PlaneGeometry(DECK.maxX - DECK.minX - 0.1, DECK.maxZ - DECK.minZ - 0.1),
    new THREE.MeshBasicMaterial({ color: '#010203' })
  );
  underDeck.rotation.x = -Math.PI / 2;
  underDeck.position.y = DECK.topY - 0.19;
  group.add(underDeck);

  const windows = buildWindows(materials, group);

  const door = buildDoor(materials);
  group.add(door);

  const curtains = buildCurtains(materials, group);
  buildRug(materials, group);

  // Hanging lamp above the table.
  const interiorLampGroup = new THREE.Group();
  interiorLampGroup.position.set(INTERIOR_LAMP.x, HUT.wallTop - 0.22, INTERIOR_LAMP.z);
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 5), materials.iron);
  chain.position.y = -0.15;
  interiorLampGroup.add(chain);
  const interiorLamp = buildLantern(materials, 1.05, textureBundle.softGlowMap);
  interiorLamp.position.y = -0.42;
  interiorLampGroup.add(interiorLamp);
  group.add(interiorLampGroup);

  const lampHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textureBundle.softGlowMap,
      color: '#ffb46e',
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  lampHalo.scale.set(1.25, 1.25, 1);
  lampHalo.position.y = -0.42;
  lampHalo.visible = false;
  interiorLampGroup.add(lampHalo);

  // Table lantern.
  const tableLantern = buildLantern(materials, 0.85, textureBundle.softGlowMap);
  tableLantern.position.copy(tableAnchors.lanternAnchor);
  group.add(tableLantern);

  // Stove fire glow + halo.
  const fire = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), materials.ember);
  fire.position.copy(stoveAnchors.fireAnchor);
  fire.scale.set(1.5, 0.8, 0.5);
  group.add(fire);
  const fireHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textureBundle.softGlowMap,
      color: '#ff7b3f',
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  fireHalo.scale.set(0.85, 0.85, 1);
  fireHalo.position.copy(stoveAnchors.fireAnchor).z += 0.08;
  fireHalo.visible = false;
  group.add(fireHalo);

  // Kettle steam.
  const kettleSteam = new Steam(stoveAnchors.kettleAnchor, 22, { color: '#bdb3a4', scale: 1.3 });
  group.add(kettleSteam.object);

  // The roof is not perfect. A cluster of thin leaks falls into a tin bucket
  // someone put out a long time ago, plus two smaller drips elsewhere.
  const leakOrigins = [
    new THREE.Vector3(0.25, 6.48, -2.37),
    new THREE.Vector3(2.0, 6.48, -2.95),
    new THREE.Vector3(2.16, 6.48, -3.1),
    new THREE.Vector3(2.07, 6.48, -2.84),
    new THREE.Vector3(2.22, 6.48, -2.99),
    new THREE.Vector3(-0.55, 6.48, -3.08),
    new THREE.Vector3(1.42, 6.48, -2.55),
  ];
  const leakDrips = new DripCurtain(leakOrigins, { intensity: 1.25 });
  group.add(leakDrips.object);

  // Bucket under the worst leak.
  const bucket = new THREE.Group();
  bucket.position.set(2.1, HUT.floorY, -3.02);
  const bucketBody = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.16, 0.31, 16, 1, true), materials.metal);
  bucketBody.position.y = 0.155;
  bucketBody.castShadow = true;
  bucketBody.receiveShadow = true;
  bucket.add(bucketBody);
  const bucketBottom = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 16), materials.iron);
  bucketBottom.position.y = 0.015;
  bucket.add(bucketBottom);
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(0.155, 16),
    new THREE.MeshPhysicalMaterial({
      color: '#071014',
      roughness: 0.04,
      metalness: 0.05,
      envMapIntensity: 1.6,
      transparent: true,
      opacity: 0.8,
    })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.22;
  bucket.add(water);
  const bucketHandle = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.009, 5, 16, Math.PI), materials.metal);
  bucketHandle.rotation.x = 0;
  bucketHandle.position.y = 0.34;
  bucket.add(bucketHandle);
  group.add(bucket);

  // A dark wet patch around the bucket, seeping into the floorboards.
  const leakPuddle = new THREE.Mesh(
    new THREE.CircleGeometry(0.62, 26),
    new THREE.MeshPhysicalMaterial({
      color: '#04090b',
      roughness: 0.08,
      metalness: 0.02,
      envMapIntensity: 1.2,
      transparent: true,
      opacity: 0.48,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  leakPuddle.scale.set(1, 0.55, 1);
  leakPuddle.rotation.x = -Math.PI / 2;
  leakPuddle.position.set(2.28, HUT.floorY + 0.015, -2.7);
  group.add(leakPuddle);

  // Chimney smoke rising cleanly above the 2nd-floor chimney cap.
  const chimneySmoke = new Steam(new THREE.Vector3(FURNITURE.stove.x, 9.95, FURNITURE.stove.z), 18, {
    color: '#6d7477',
    scale: 1.8,
  });
  group.add(chimneySmoke.object);

  // Front window shutters, opened into the wind.
  const shutterBagL = new GeometryBag();
  const shutterBagR = new GeometryBag();
  const makeShutter = (bag) => {
    const sw = 0.66;
    const sh = WINDOWS.front.maxY - WINDOWS.front.minY - 0.02;
    bag.add('timberDark', box(sw, sh, 0.035, 0, 0, 0, 0, 0, 0, '#a78d6d', 0.03));
    for (let i = 0; i < 5; i++) {
      bag.add('timber', box(sw - 0.09, 0.07, 0.06, 0, -sh / 2 + 0.13 + i * 0.2, 0.03, 0, 0, 0, '#bba181', 0.04));
    }
  };
  makeShutter(shutterBagL);
  makeShutter(shutterBagR);
  const leftShutter = new THREE.Group();
  shutterBagL.build(materials, leftShutter, { cast: true, receive: true });
  leftShutter.position.set(WINDOWS.front.minX, (WINDOWS.front.minY + WINDOWS.front.maxY) / 2, HUT.maxZ + 0.12);
  leftShutter.rotation.y = -1.05;
  group.add(leftShutter);
  const rightShutter = new THREE.Group();
  shutterBagR.build(materials, rightShutter, { cast: true, receive: true });
  rightShutter.position.set(WINDOWS.front.maxX, (WINDOWS.front.minY + WINDOWS.front.maxY) / 2, HUT.maxZ + 0.12);
  rightShutter.rotation.y = 1.05;
  group.add(rightShutter);

  // Weather vane mounted on the back-east corner of the Tin Pavilion ridge.
  const weatherVane = new THREE.Group();
  weatherVane.position.set(TIN_CANOPY.maxX - 0.1, TIN_CANOPY.backY + 0.34, TIN_CANOPY.minZ + 0.05);
  const vaneBag = new GeometryBag();
  vaneBag.add('iron', cylinder(0.02, 0.025, 0.6, 6, 0, 0, 0, 0, 0, 0, '#34322c', 0.02));
  vaneBag.add('iron', box(0.5, 0.025, 0.025, 0.1, 0.2, 0, 0, 0, 0, '#3b3830', 0.02));
  vaneBag.add('iron', box(0.13, 0.12, 0.012, 0.33, 0.2, 0, 0, 0, 0, '#3b3830', 0.02));
  vaneBag.build(materials, weatherVane, { cast: true, receive: false });
  group.add(weatherVane);

  let time = 0;
  let flicker = 1;
  let lampLevel = 1;
  let stoveLevel = 1;
  let windowTarget = 0;
  let windowAmount = 0;

  const update = (dt, { wind = 0.7, lamp = 1, stove = 1, rain = 0.85, flash = 0, day = 0 } = {}) => {
    time += dt;
    lampLevel += (lamp - lampLevel) * Math.min(1, dt * 3);
    stoveLevel += (stove - stoveLevel) * Math.min(1, dt * 2);
    flicker = 0.82 + Math.sin(time * 9.7) * 0.07 + Math.sin(time * 17.3 + 0.7) * 0.05 + Math.random() * 0.04;
    windowAmount += (windowTarget - windowAmount) * Math.min(1, dt * 2.6);
    const wEase = windowAmount * windowAmount * (3 - 2 * windowAmount);
    for (const sash of windows.sashes) {
      const sway = wEase * Math.sin(time * 1.35 + sash.side) * 0.012 * (0.4 + wind);
      sash.pivot.rotation.y = wEase * sash.openAngle + sway;
    }
    for (let i = 0; i < curtains.length; i++) {
      const c = curtains[i];
      const gust = Math.sin(time * 1.25 + i * 2.4 + 0.6) * 0.016 * (0.3 + wind);
      c.mesh.rotation.y = c.baseRot + gust + wEase * Math.sin(time * 1.9 + i) * 0.08;
      c.mesh.position.z = c.baseZ + wEase * (0.02 + Math.sin(time * 2.7 + i) * 0.025);
      c.mesh.position.x = c.baseX + Math.sin(time * 0.7 + i * 1.1) * 0.006 * wind;
    }

    interiorLamp.userData.flame.scale.setScalar(0.85 + Math.sin(time * 8.4) * 0.12);
    interiorLamp.userData.halo.material.opacity = (0.2 + Math.sin(time * 2.7) * 0.025) * lampLevel;
    tableLantern.userData.flame.scale.setScalar(0.8 + Math.sin(time * 7.1 + 1.2) * 0.14);
    tableLantern.userData.halo.material.opacity = 0.2 * lampLevel * flicker;
    for (const [idx, ln] of [
      roofInfo.glassLantern,
      roofInfo.tinLantern,
      roofInfo.stairLantern,
      beachInfo.coveLantern,
      beachInfo.coveEaveLantern,
      beachInfo.beachStairLantern,
      beachInfo.beachGateLantern,
    ].entries()) {
      if (!ln) continue;
      ln.userData.flame.scale.setScalar(0.76 + Math.sin(time * (7.4 + idx) + idx * 1.7) * 0.14);
      ln.userData.halo.material.opacity = 0.18 * lampLevel;
    }
    if (beachInfo.coveEaveLantern) {
      beachInfo.coveEaveLantern.rotation.z = Math.sin(time * 1.15 + 0.4) * 0.04 * wind;
      beachInfo.coveEaveLantern.rotation.x = Math.cos(time * 0.85 + 1.1) * 0.03 * wind;
    }
    fire.scale.set(1.4 + Math.sin(time * 11.2) * 0.18, 0.85 + Math.sin(time * 13.7) * 0.15, 0.5);
    fireHalo.material.opacity = (0.25 + Math.sin(time * 10.3) * 0.05) * stoveLevel;
    fire.visible = stoveLevel > 0.05;

    kettleSteam.update(dt);
    chimneySmoke.update(dt);
    beachInfo.coveMugSteam?.update(dt);
    leakDrips.update(dt, 1.15 + Math.min(0.35, lampLevel * 0.15));
    roofInfo.upperDrips?.update(dt, (0.6 + wind * 0.45) * rain);
    beachInfo.underDeckDrips?.update(dt, (0.85 + wind * 0.5) * rain);
    weatherVane.rotation.y = Math.sin(time * 0.11) * 1.2 + Math.sin(time * 0.37) * 0.18;
    windows.uniforms.uTime.value += dt;
    windows.uniforms.uFlash.value = 0; // set by the world each frame
    if (roofInfo.glassRoofUniforms) {
      roofInfo.glassRoofUniforms.uTime.value += dt;
      roofInfo.glassRoofUniforms.uRain.value = rain;
      roofInfo.glassRoofUniforms.uFlash.value = flash;
      roofInfo.glassRoofUniforms.uWarmth.value = 0.2 + 0.8 * lampLevel;
      roofInfo.glassRoofUniforms.uDay.value = day;
    }
  };

  return {
    group,
    windows,
    glassRoofUniforms: roofInfo.glassRoofUniforms,
    curtains,
    windowAmount: () => windowAmount,
    setWindow(open) {
      windowTarget = open ? 1 : 0;
    },
    door,
    interiorLamp,
    interiorLampGroup,
    lampHalo,
    tableLantern,
    fire,
    fireHalo,
    kettleSteam,
    chimneySmoke,
    weatherVane,
    update,
    roofAngle: roofInfo.angle,
    anchors: {
      porchLamp: new THREE.Vector3(PORCH.hangingLamp.x, PORCH.hangingLamp.y, PORCH.hangingLamp.z),
      tableLamp: tableAnchors.lanternAnchor,
      interiorLamp: new THREE.Vector3(INTERIOR_LAMP.x, 5.96, INTERIOR_LAMP.z),
      stove: STOVE_LIGHT,
    },
    setWindowFlash(flash) {
      windows.uniforms.uFlash.value = flash;
      if (roofInfo.glassRoofUniforms) roofInfo.glassRoofUniforms.uFlash.value = flash;
    },
    setLampVisual(level) {
      lampLevel = level;
    },
  };
}
