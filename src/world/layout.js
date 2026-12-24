// Single source of truth for the cabin's dimensions and the places the player
// can walk or sit. Kept layout-like so geometry, collisions and camera presets
// cannot drift apart.

export const DECK = {
  minX: -5.4,
  maxX: 5.4,
  minZ: -5.2,
  maxZ: 5.2,
  topY: 4.2,
  thickness: 0.16,
};

// The cabin is authored around a convenient local deck height (4.2) and then
// the whole structure is lifted above the waves. This is the covenant that
// makes it feel dangerously high: the water is a long fall below the planks.
// Cabin-relative Y values + CABIN_LIFT = world Y.
export const CABIN_LIFT = 3.55;
export const WORLD_DECK_Y = DECK.topY + CABIN_LIFT;
export const WORLD_EYE_Y = WORLD_DECK_Y + 1.64;

export const HUT = {
  minX: -3.3,
  maxX: 3.3,
  minZ: -4.6,
  maxZ: 0.62,
  floorY: 4.2,
  wallTop: 6.62,
  ridgeY: 6.95,
  ridgeZ: -1.5,
  eaveY: 6.95,
  eaveFrontZ: 1.85,
  eaveBackZ: -4.85,
  roofMinX: -4.35,
  roofMaxX: 4.35,
  overhangX: 1.05,
};

// Walkable 2nd-floor open terrace sitting atop the 1st-floor cabin, hosting a
// western Glass Roof pavilion and an eastern Corrugated Tin Roof pavilion.
// West edge set to -3.65 so the widened 1.26 m exterior west staircase has
// 100% open headroom with zero overhanging plank obstruction!
export const UPPER_DECK = {
  minX: -3.65,
  maxX: 4.35,
  minZ: -4.85,
  maxZ: 1.85,
  topY: 6.95,
  thickness: 0.16,
};
export const UPPER_DECK_Y = UPPER_DECK.topY + CABIN_LIFT; // 10.50

// Wide, unobstructed exterior wooden staircase along the west side of the cabin (1.26 m wide!).
export const STAIRS_UP = {
  minX: -4.92,
  maxX: -3.66,
  startZ: 1.52,
  endZ: -3.32,
  landingMinZ: -4.72,
};

// Sandy beach cove directly beneath the stilt cabin & walkable coastal stairs
// descending from the south-west deck gate down to the dry sheltered sand.
export const BEACH_COVE = {
  floorY: 1.56,
  chair: { x: -0.16, z: -0.34, rotation: 0.04 },
  sideTable: { x: 0.88, z: 0.62 },
  lamp: { x: 0.94, y: 2.20, z: 0.56 },
  eaveLamp: { x: 1.85, y: 6.52, z: 3.48 },
  seatEye: { x: -0.22, y: 2.74, z: -0.46 },
  seatLook: { x: 0.14, y: 3.06, z: 12.0 },
  dryMinX: -4.95,
  dryMaxX: 4.95,
  dryMinZ: -2.0,
  dryMaxZ: 4.9,
};

/**
 * Shared smooth coastal sandy-beach heightfield beneath the stilt cabin.
 * Flat dry-sand floor under the chair/stairs (y = 1.56 m), sloping smoothly
 * with strictly visible concave beach sightlines through the deck drip-line
 * (z ≈ 5.1, y ≈ 0.91 m) and wet tidal sand (z ≈ 7.2, y ≈ 0.47 m) into the
 * lapping ocean waterline at z ≈ 9.4 m (y = 0).
 */
export function beachHeightAt(x, z) {
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  // Keep a level dry-sand landing pad at the foot of the west beach stairs (x ≈ -5.0, z ≤ 4.1)
  const stairPad =
    clamp01((-3.7 - x) / 1.05) *
    clamp01((4.45 - z) / 0.85) *
    clamp01((z + 0.6) / 0.8);
  // Organic natural bay curvature along the shoreline (breaks up ruler-straight waterline!)
  const shoreCurve =
    Math.sin(x * 0.34 + 0.7) * 0.58 +
    Math.sin(x * 0.88 - 1.2) * 0.28 +
    Math.cos(x * 1.65 + 0.4) * 0.12;
  const zSlopeStart = 1.35 + 2.75 * stairPad + shoreCurve * (1 - 0.7 * stairPad);
  const dz = Math.max(0, z - zSlopeStart);
  const u = dz / 8.05;
  let y = 1.56 - 1.56 * ((Math.sqrt(u * u + 0.01) - 0.1) / 0.905);
  if (u > 1) {
    y -= (u - 1) * (u - 1) * 0.65;
  }
  const dxSide = Math.max(0, Math.abs(x) - (x < 0 ? 6.35 : 4.85));
  if (dxSide > 0) {
    const tx = clamp01(dxSide / 5.0);
    y -= tx * tx * 3.1;
  }
  const dzBack = Math.max(0, -1.85 - z);
  if (dzBack > 0) {
    y += clamp01(dzBack / 3.4) * 0.42 - Math.max(0, dzBack - 2.9) * 0.85;
  }
  return y;
}

export const STAIRS_BEACH = {
  gateMinZ: 3.65,
  gateMaxZ: 4.75,
  upperMinX: -7.05,
  upperMaxX: -6.02,
  upperStartZ: 3.72,
  upperEndZ: -0.22,
  midY: 4.65,
  midMinX: -7.05,
  midMaxX: -5.06,
  midMinZ: -1.24,
  midMaxZ: -0.18,
  lowerMinX: -6.00,
  lowerMaxX: -5.06,
  lowerStartZ: -0.18,
  lowerEndZ: 3.65,
};

export const GLASS_CANOPY = {
  minX: -3.60,
  maxX: -0.80,
  minZ: -2.20,
  maxZ: 0.85,
  backY: 9.48,
  frontY: 9.05,
  chair: { x: -2.26, z: -0.65, rotation: 0.14 },
  sideTable: { x: -1.36, z: -0.58 },
  lamp: { x: -1.36, y: 7.72, z: -0.58 },
  seatEye: { x: -2.26, y: 8.38, z: -0.60 },
};

export const TIN_CANOPY = {
  minX: 0.80,
  maxX: 3.80,
  minZ: -2.20,
  maxZ: 0.85,
  backY: 9.44,
  frontY: 8.96,
  chair: { x: 2.32, z: -0.65, rotation: -0.14 },
  sideTable: { x: 1.38, z: -0.58 },
  lamp: { x: 1.38, y: 7.72, z: -0.58 },
  seatEye: { x: 2.32, y: 8.38, z: -0.60 },
};

// Expanded 2nd-floor rain-viewing terrace on the far refuge boulder, stretched
// right up against the giant mossy rock face with a woven burlap/linen canopy,
// low wooden railings, central driftwood tea table, and twin panoramic seats
// (View 1: full original stilt cabin panorama; View 2: wide open stormy sea).
const BURLAP_FLOOR_Y = DECK.topY + CABIN_LIFT + 3.55; // 11.30 (TOP_Y)
export const BURLAP_CANOPY = {
  floorY: BURLAP_FLOOR_Y,
  minX: 16.55,
  maxX: 20.65,
  minZ: 6.25,
  maxZ: 10.35,
  ridgeY: BURLAP_FLOOR_Y + 2.68, // 13.98
  eaveY: BURLAP_FLOOR_Y + 2.34,  // 13.64
  table: { x: 18.55, z: 8.35 },
  lamp: { x: 18.58, y: BURLAP_FLOOR_Y + 0.72, z: 8.28 },
  cabinSeat: {
    x: 19.62,
    z: 8.22,
    eye: [19.62, BURLAP_FLOOR_Y + 1.18, 8.22],
    look: [0.0, 9.6, 1.0],
    fov: 80,
  },
  seaSeat: {
    x: 18.45,
    z: 7.22,
    eye: [18.45, BURLAP_FLOOR_Y + 1.18, 7.22],
    look: [17.4, BURLAP_FLOOR_Y + 0.15, 28.0],
    fov: 82,
  },
};

// Redesigned wide unobstructed 2-flight coastal staircase from the widened west
// boardwalk down to the expanded fine-sand cove & big wooden boarding dock.
export const STAIRS_REFUGE_COVE = {
  gateMinZ: 6.45,
  gateMaxZ: 7.55,
  upperMinX: 14.20,
  upperMaxX: 15.50,
  upperStartZ: 7.55,
  upperEndZ: 11.45,
  midY: 4.35,
  midMinX: 14.15,
  midMaxX: 15.85,
  midMinZ: 11.40,
  midMaxZ: 12.85,
  lowerMinZ: 11.50,
  lowerMaxZ: 12.75,
  lowerStartX: 15.80,
  lowerEndX: 19.35,
};

export const REFUGE_RAFT_COVE = {
  floorY: 1.24,
  shoreLamp: { x: 16.05, y: 1.92, z: 12.95 },
  mooringRock: { x: 14.85, y: 0.56, z: 8.20 },
  pier: {
    minX: 13.06,
    maxX: 15.76,
    minZ: 8.45,
    maxZ: 10.75,
    y: 0.92,
    stepsMaxX: 16.65,
  },
  raft: {
    x: 11.45,
    baseY: 0.04,
    deckOffset: 0.80,
    deckY: 0.84,
    z: 11.25,
    minX: 9.82,
    maxX: 13.08,
    minZ: 9.02,
    maxZ: 13.48,
    canopyMinZ: 10.25,
    canopyMaxZ: 13.00,
    eaveY: 1.86,
    ridgeY: 2.50,
    lamp: { x: 11.50, y: 2.16, z: 11.62 },
  },
  coveSeat: {
    x: 15.65,
    z: 14.85,
    eye: [15.65, 2.04, 14.85],
    look: [11.45, 1.48, 11.25],
    fov: 84,
    stand: [17.15, 1.24, 14.15],
  },
  raftSeaSeat: {
    x: 11.45,
    z: 11.00,
    eye: [11.45, 1.74, 11.00],
    look: [11.25, 1.50, 30.0],
    fov: 88,
    stand: [12.15, 0.84, 10.55],
  },
  raftCabinSeat: {
    x: 12.18,
    z: 10.42,
    eye: [12.18, 1.66, 10.42],
    look: [0.0, 6.2, 0.8],
    fov: 88,
    stand: [12.15, 0.84, 10.55],
  },
};

/**
 * Spacious crescent fine-sand cove heightfield tucked beneath the banana-leaf
 * refuge ledge and extending generously south/east, while dropping cleanly into
 * a deep -1.85 m natural boat mooring basin west of x = 14.2 so the floating boat
 * NEVER touches sand or looks beached even at low tide.
 */
export function refugeSandHeightAt(x, z) {
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const smoothstep = (e0, e1, v) => {
    const t = clamp01((v - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  };
  // Organic scalloped coastal cove beach contour (replaces smooth oval "egg" shape!)
  // Flat walkable dry core (x ~ 16.0..21.2, z ~ 7.8..14.4), scalloped natural inlets & sand bars at edges.
  const cx = 18.95;
  const cz = 11.15;
  const nx = (x - cx) / 3.45;
  const nz = (z - cz) / 4.45;
  const ang = Math.atan2(nz, nx);
  const organicRim =
    1.0 +
    0.13 * Math.sin(ang * 3.0 + 0.85) +
    0.09 * Math.cos(ang * 5.0 - 1.35) +
    0.055 * Math.sin(ang * 7.0 + 2.2) +
    0.04 * Math.sin(x * 0.65 - z * 0.55);
  const rEll = Math.hypot(nx, nz) / organicRim;
  const dOut = Math.max(0, (rEll - 0.86) * 4.15);
  const u = dOut / 2.85;
  let y = 1.24 - 1.68 * ((Math.sqrt(u * u + 0.018) - 0.134) / 0.89);
  if (u > 1) {
    y -= (u - 1) * (u - 1) * 1.12;
  }
  // Natural subtle coastal sand undulations & shallow runoff rills (kept gentle inside walkable pad)
  const rimBlend = smoothstep(0.42, 0.96, rEll);
  y += (Math.sin(x * 1.15 + z * 0.78) * 0.055 + Math.cos(x * 2.1 - z * 1.6) * 0.028) * (0.25 + 0.75 * rimBlend);
  // Smooth shore shelf right behind the wide wooden boarding pier steps (x ~ 15.6..17.0, z ~ 8.6..10.8)
  const pierPad =
    clamp01(1 - Math.abs(x - 16.35) / 1.45) *
    clamp01(1 - Math.abs(z - 9.65) / 1.45);
  y = Math.max(y, 1.18 * pierPad - 0.25 * (1 - pierPad));
  // Carve a deep natural boat mooring basin (y <= -1.85 m) under the entire boat & outer bay (x < 14.5)
  // with organic shoreline meander so water NEVER retreats completely beneath the boat!
  const basinJitter = Math.sin(z * 0.62 + 1.1) * 0.36 + Math.cos(z * 1.45 - 0.4) * 0.16;
  const basinMask = 1 - smoothstep(13.25 + basinJitter, 15.35 + basinJitter, x);
  y = y * (1 - basinMask) + (-1.85) * basinMask;
  return y;
}

export const DOOR = {
  minX: -2.03,
  maxX: -0.76,
  minY: 4.2,
  maxY: 6.28,
  z: 0.62,
};

export const WINDOWS = {
  back: { minX: -1.35, maxX: 1.35, minY: 5.36, maxY: 6.3, z: -4.6 },
  front: { minX: 1.12, maxX: 2.56, minY: 5.4, maxY: 6.3, z: 0.62 },
  left: { minZ: -2.85, maxZ: -1.16, minY: 5.34, maxY: 6.2, x: -3.3 },
};

export const FURNITURE = {
  table: { x: 0.25, z: -2.1, w: 1.5, d: 0.88, topY: 4.96 },
  bed: { x: -2.28, z: -2.72, w: 1.3, d: 2.15, topY: 4.78 },
  stove: { x: 2.35, z: -3.55, y: 4.2, r: 0.38 },
  chest: { x: 2.45, z: -1.28, w: 0.82, d: 0.46, topY: 4.84 },
  stool: { x: 1.45, z: -1.8 },
};

export const PORCH = {
  chair: { x: 1.82, z: 4.02, rotation: -0.16 },
  umbrella: { x: 0.9, z: 4.5, canopyY: 7.42, radius: 2.35 },
  sideTable: { x: 3.35, z: 3.92, w: 0.56, d: 0.56, topY: 4.92 },
  hangingLamp: { x: 2.62, y: 6.34, z: 1.38 },
  smallLamp: { x: 3.35, y: 5.19, z: 3.92 },
  seatEye: { x: 1.82, y: 5.66, z: 4.0 },
};

export const INTERIOR_LAMP = { x: 0.12, z: -2.0, y: 6.08 };
export const STOVE_LIGHT = { x: 2.35, y: 4.75, z: -3.48 };

// Walkable deck area (inside the railing). The player cannot fall into the sea.
export const WALK_BOUNDS = {
  minX: -4.88,
  maxX: 4.88,
  minZ: -4.3,
  maxZ: 4.88,
};

export const GROUND_Y = DECK.topY + CABIN_LIFT;
const SHELTER_FLOOR_Y = GROUND_Y + 0.075;
const MID_Y = GROUND_Y + 1.6;
const LANDING_MID_Y = GROUND_Y + 2.7;
const TOP_Y = GROUND_Y + 3.55;
const lerpY = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t));

// The explorable route is now a union of the old deck, the rope bridge, the
// natural refuge at three heights and the cave. Movement is clamped to this
// union instead of a single rectangle, so the player can walk out over the sea
// and climb the rock without a teleport.
export const HEADLAND = {
  // Ascending high-altitude suspension bridge launched from initial cabin 2nd-floor west landing
  bridge: {
    startX: -4.88,
    endX: -130.0,
    z: -3.94,
    width: 1.72,
    startY: UPPER_DECK_Y,
    endY: 88.0,
    pylons: [
      { x: -46.0, deckY: 35.8, towerTopY: 50.5, rockTopY: 32.5 },
      { x: -88.0, deckY: 62.6, towerTopY: 77.5, rockTopY: 59.0 },
    ],
  },
  // Walkable uneven coastal cliff headland plateau (88–112 m above sea level)
  plateau: {
    minX: -196.0,
    maxX: -129.6,
    minZ: -56.0,
    maxZ: 54.0,
    baseY: 88.0,
  },
  // Storm-rain camp tent & crackling campfire sheltered right beneath the lighthouse
  tent: {
    x: -142.0,
    z: 2.5,
    floorY: 89.2,
    minX: -144.6,
    maxX: -139.4,
    minZ: 0.4,
    maxZ: 4.6,
    eaveY: 90.45,
    ridgeY: 91.68,
    firePos: [-140.95, 89.2, 2.55],
    lampPos: [-142.35, 90.95, 2.5],
  },
  // Grand climbable modern concrete-and-steel coastal lighthouse
  lighthouse: {
    x: -153.0,
    z: 14.0,
    baseY: 90.0,
    plinthY: 91.2,
    plinthRadius: 9.2,
    towerOuterRBottom: 5.4,
    towerOuterRTop: 4.45,
    towerInnerR: 3.92,
    coreR: 1.08,
    stairMinR: 1.18,
    stairMaxR: 3.86,
    stairTurns: 3.659,
    stairStartAngle: -Math.PI * 0.5 + 0.48, // shifted right of -Z doorway so entrance is wide open
    stairCutoutSpan: 2.50, // ~143° wide open skylight stairwell atrium (2.18 m clear headroom — ZERO ceiling clip!)
    galleryY: 114.2,
    lanternHeight: 4.6,
    catwalkInnerR: 4.24,
    catwalkOuterR: 6.35, // Spacious 2.11 m wide 360° wrap-around storm balcony outside the glass observatory!
    pedestalTopY: 114.2 + 0.88, // Jumpable circular central viewing dais (Space hop straight up!)
    spireTopY: 127.6,
    beaconSwitchPos: [-153.0 + 1.15, 114.2 + 0.82, 14.0],
  },
  // Interactive sit spots & scenic vantages
  tentFireSeat: {
    x: -142.55,
    z: 2.55,
    eye: [-142.55, 90.30, 2.55],
    look: [-131.5, 89.45, 3.65],
    fov: 82,
    stand: [-142.05, 89.2, 1.75],
  },
  lighthouseGallerySeat: {
    x: -149.15,
    z: 14.0,
    eye: [-149.15, 116.22, 14.0],
    look: [6.0, 14.0, 4.0],
    fov: 76,
    stand: [-150.2, 114.2, 14.0],
  },
  // Exterior 360° storm balcony benches (East ocean vista & West craggy mountain vista)
  lighthouseBalconyEastSeat: {
    x: -153.0 + Math.cos(0.28) * 5.42,
    z: 14.0 + Math.sin(0.28) * 5.42,
    eye: [-153.0 + Math.cos(0.28) * 5.42, 115.46, 14.0 + Math.sin(0.28) * 5.42],
    look: [6.0, 18.0, 18.0],
    fov: 78,
    stand: [-153.0 + Math.cos(0.28) * 4.82, 114.2, 14.0 + Math.sin(0.28) * 4.82],
  },
  lighthouseBalconyWestSeat: {
    x: -153.0 + Math.cos(Math.PI - 0.22) * 5.42,
    z: 14.0 + Math.sin(Math.PI - 0.22) * 5.42,
    eye: [-153.0 + Math.cos(Math.PI - 0.22) * 5.42, 115.46, 14.0 + Math.sin(Math.PI - 0.22) * 5.42],
    look: [-295.0, 152.0, 28.0],
    fov: 76,
    stand: [-153.0 + Math.cos(Math.PI - 0.22) * 4.82, 114.2, 14.0 + Math.sin(Math.PI - 0.22) * 4.82],
  },
  cliffLookoutSeat: {
    x: -131.6,
    z: 6.2,
    eye: [-131.6, 89.95, 6.2],
    look: [0.0, 14.0, 3.5],
    fov: 78,
    stand: [-132.4, 88.85, 6.2],
  },
};

/** Continuous elevation along the soaring single-span swaying rope-and-plank sky bridge (x = -4.92 -> -130.0). */
export function headlandBridgeHeightAt(x) {
  const b = HEADLAND.bridge;
  const u = Math.max(0, Math.min(1, (b.startX - x) / (b.startX - b.endX)));
  const lin = b.startY + (b.endY - b.startY) * u;
  // Natural suspension-rope catenary sag (dips gently ~3.2 m in the middle over the dark stormy ocean!)
  const sag = Math.sin(u * Math.PI) * 3.2;
  return lin - sag;
}

/**
 * Deterministic multi-tiered coastal cliff headland heightfield (world metres).
 * - East/North/South sheer 88–112 m basalt sea cliffs plunging to -10 m seabed
 * - Organic uneven rocky meadow & muddy cliff trail on the walkable plateau
 * - Smoothly graded pads for the bridge landing, storm tent & lighthouse plinth
 * - Towering 155–238 m forested coastal mountain ridges inland (x < -190)
 */
export function headlandHeightAt(x, z) {
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const sstep = (e0, e1, v) => {
    const t = clamp01((v - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  };
  const mix = (a, b, t) => a + (b - a) * t;

  // Organic multi-octave uneven plateau undulations ("路面不是很平整")
  const n1 = Math.sin(x * 0.055 + z * 0.042) * 1.45 + Math.cos(x * 0.038 - z * 0.068 + 0.7) * 1.15;
  const n2 = Math.sin(x * 0.145 - z * 0.125 + 1.4) * 0.52 + Math.cos(x * 0.19 + z * 0.165) * 0.38;
  const n3 = Math.sin(x * 0.42 + z * 0.37) * 0.16 + Math.cos(x * 0.58 - z * 0.49) * 0.12;
  let y = 89.4 + n1 + n2 + n3;

  // Gentle rise toward the north-west rocky bluff (+0..+12 m)
  const nwRise = sstep(-142, -184, x) * 6.8 + sstep(8, -34, z) * 4.2;
  y += nwRise;

  // Graded bridge abutment landing pad (x = -130..-134.5, z = -3.94)
  const dBridge = Math.hypot((x - -131.0) / 4.2, (z - HEADLAND.bridge.z) / 3.8);
  y = mix(y, HEADLAND.bridge.endY, 1 - sstep(0.65, 1.55, dBridge));

  // Graded storm tent & campfire shelf right beneath the lighthouse
  const dTent = Math.hypot((x - HEADLAND.tent.x) / 4.2, (z - HEADLAND.tent.z) / 3.6);
  y = mix(y, HEADLAND.tent.floorY, 1 - sstep(0.75, 1.65, dTent));

  // Graded wide lighthouse plinth terrace (extended to r=12.8 so exterior north stairs land cleanly on level ground)
  const dLh = Math.hypot(x - HEADLAND.lighthouse.x, z - HEADLAND.lighthouse.z);
  y = mix(y, HEADLAND.lighthouse.baseY, 1 - sstep(12.8, 17.6, dLh));

  // Worn natural cliffside footpath linking bridge -> tent -> lighthouse -> south lookout
  // (slightly recessed & smoother than raw rocky ground, still organically uneven)
  const path1 = Math.abs((z - HEADLAND.bridge.z) - (x - -130.0) * ((2.5 - HEADLAND.bridge.z) / (-142.0 - -130.0)));
  if (x <= -129.5 && x >= -144.0 && path1 < 3.2) {
    const t = clamp01((-130.0 - x) / 12.0);
    const pTarget = mix(HEADLAND.bridge.endY, HEADLAND.tent.floorY, t) + Math.sin(x * 0.6) * 0.08;
    y = mix(y, pTarget, (1 - sstep(1.1, 3.0, path1)) * 0.72);
  }
  const path2 = Math.abs((z - 2.5) - (x - -142.0) * ((5.8 - 2.5) / (-153.0 - -142.0)));
  if (x <= -141.5 && x >= -154.5 && path2 < 3.2) {
    const t = clamp01((-142.0 - x) / 11.0);
    const pTarget = mix(HEADLAND.tent.floorY, HEADLAND.lighthouse.baseY, t) + Math.sin(x * 0.5) * 0.08;
    y = mix(y, pTarget, (1 - sstep(1.1, 3.0, path2)) * 0.72);
  }

  // Towering 3-tier Musgrave Hybrid Ridged Multifractal alpine basalt massif west of x = -194
  // Uses 2D domain-warping + 5-octave sharp eroded arêtes & branching gullies (ZERO smooth hillslopes!)
  const mtnMask = sstep(-192, -242, x);
  if (mtnMask > 0) {
    const cragMask = sstep(-196, -232, x);
    // 2D domain warp breaks regular grid symmetry into natural twisting alpine mountain ridges
    const wx = x + Math.sin(z * 0.028 + x * 0.017) * 19.0 + Math.cos(z * 0.064 - x * 0.041) * 7.5;
    const wz = z + Math.cos(x * 0.026 - z * 0.021) * 19.0 + Math.sin(x * 0.059 + z * 0.047) * 7.5;

    // 5-octave Musgrave Ridged Multifractal (each higher octave weighted by previous ridge height = sharp peaks & rocky spurs!)
    const o1 = Math.pow(1 - Math.abs(Math.sin(wx * 0.024 + wz * 0.019 + 0.45)), 1.85);
    const o2 = Math.pow(1 - Math.abs(Math.sin(wx * 0.051 - wz * 0.043 + 1.85)), 1.9) * (0.45 + 0.55 * o1);
    const o3 = Math.pow(1 - Math.abs(Math.cos(wx * 0.108 + wz * 0.094 + 0.35)), 1.8) * (0.35 + 0.65 * o2);
    const o4 = Math.pow(1 - Math.abs(Math.sin(wx * 0.215 - wz * 0.192 + 2.4)), 1.6) * (0.3 + 0.7 * o3);
    const o5 = (1 - Math.abs(Math.cos(x * 0.38 + z * 0.34))) * 2.2;
    const ridgedMassif = o1 * 34 + o2 * 22 + o3 * 12.5 + o4 * 6.2 + o5;

    // 4 sculpted craggy alpine peaks with asymmetric rocky shoulders framed against the storm sky
    const rS = Math.hypot((wx + 252) / 46, (wz - 52) / 54);
    const rN = Math.hypot((wx + 260) / 48, (wz + 56) / 52);
    const rW = Math.hypot((wx + 328) / 68, (wz - 6) / 76);
    const rSW = Math.hypot((wx + 306) / 50, (wz - 94) / 56);
    const peakS = Math.exp(-Math.pow(rS, 1.38)) * 52;
    const peakN = Math.exp(-Math.pow(rN, 1.38)) * 56;
    const peakW = Math.exp(-Math.pow(rW, 1.32)) * 84;
    const peakSW = Math.exp(-Math.pow(rSW, 1.38)) * 62;

    // Deep misty canyon trough between mid-range (-260) and far skyline (-328)
    const valleyDip = Math.exp(-Math.pow((x + 286) / 21, 2)) * 25;
    // Branching eroded alpine couloirs (rocky drainage chutes carving down cliff flanks)
    const gully = Math.pow(Math.abs(Math.sin(wz * 0.068 + wx * 0.025 + 0.6)), 0.75) * 10.5;
    let rawRise = mtnMask * (8 + peakS + peakN + peakW + peakSW - valleyDip) + cragMask * (ridgedMassif - gully);
    // Subtle natural basalt cliff shelf modulation (organic rocky steps, zero artificial banding)
    const stepH = 14.0;
    const stepIdx = Math.floor(rawRise / stepH);
    const stepFrac = rawRise / stepH - stepIdx;
    const terraced = (stepIdx + sstep(0.14, 0.86, stepFrac)) * stepH;
    rawRise = mix(rawRise, terraced, cragMask * 0.22);
    y += rawRise;
  }

  // Broad majestic coastal headland perimeter (150 m wide sheer east cliff wall, 360 m wide inland landmass!)
  const rimRippleE = Math.sin(z * 0.055 + 0.5) * 4.8 + Math.cos(z * 0.14) * 2.1;
  // Pull east rim flush to x = -129.2 right at the bridge landing so the abutment embeds solidly
  const bridgePin = 1 - sstep(2.5, 9.5, Math.abs(z - HEADLAND.bridge.z));
  const eastRimX = mix(-129.6 + rimRippleE, -129.2, bridgePin);
  // Broad south & north coastal cliff headlands expanding into the inland mountain peninsula
  const southRimZ = 58.0 + Math.sin(x * 0.042) * 7.5 + sstep(-172, -268, x) * 112;
  const northRimZ = -60.0 + Math.cos(x * 0.040 + 0.8) * 7.5 - sstep(-172, -268, x) * 114;
  const farWestRimX = -388.0 + Math.sin(z * 0.026) * 22.0;

  const insideE = 1 - sstep(eastRimX - 2.4, eastRimX + 19.0, x);
  const insideS = 1 - sstep(southRimZ - 2.6, southRimZ + 22.0, z);
  const insideN = sstep(northRimZ - 22.0, northRimZ + 2.6, z);
  const insideW = sstep(farWestRimX - 26.0, farWestRimX + 5.0, x);
  const islandMask = insideE * insideS * insideN * insideW;

  // Sheer basalt sea-cliff drop with natural wave-cut strata & sea-level rock bench
  const cliffProfile = Math.pow(clamp01(islandMask), 0.68);
  const seaFloor = -11.5;
  let finalY = mix(seaFloor, y, cliffProfile);
  if (islandMask > 0.05 && islandMask < 0.94) {
    finalY += Math.sin(finalY * 0.34 + x * 0.07 + z * 0.06) * 2.1;
  }
  return finalY;
}

/** True when (x, z) lies safely inside the fenced walkable cliff plateau (excluding steep cliff drop & inland mountain cliffs). */
export function isHeadlandWalkable(x, z) {
  if (x > -129.5 || x < -194.0 || z < -55.0 || z > 53.0) return false;
  const rimRippleE = Math.sin(z * 0.055 + 0.5) * 4.8 + Math.cos(z * 0.14) * 2.1;
  const bridgePin = 1 - Math.max(0, Math.min(1, (Math.abs(z - HEADLAND.bridge.z) - 2.5) / 7.0));
  const eastRimX = (-129.6 + rimRippleE) * (1 - bridgePin) + (-129.2) * bridgePin;
  if (x > eastRimX - 0.95) return false;
  const southRimZ = 56.0 + Math.sin(x * 0.042) * 6.5;
  const northRimZ = -58.0 + Math.cos(x * 0.040 + 0.8) * 6.5;
  if (z > southRimZ - 1.4 || z < northRimZ + 1.4) return false;
  return true;
}

export const WALK_AREAS = [
  { minX: -4.88, maxX: 4.88, minZ: -4.3, maxZ: 4.88, groundY: GROUND_Y, tag: 'deck' },
  // West deck gate -> wide unobstructed 2-flight coastal wooden staircase down to the sandy beach cove.
  {
    minX: -7.02, maxX: -4.82, minZ: STAIRS_BEACH.gateMinZ + 0.06, maxZ: STAIRS_BEACH.gateMaxZ - 0.06,
    groundY: GROUND_Y, tag: 'beachStairGate',
  },
  {
    minX: STAIRS_BEACH.upperMinX + 0.04, maxX: STAIRS_BEACH.upperMaxX - 0.04,
    minZ: STAIRS_BEACH.upperEndZ - 0.05, maxZ: STAIRS_BEACH.upperStartZ + 0.12,
    ground: (x, z) => lerpY(GROUND_Y, STAIRS_BEACH.midY, (STAIRS_BEACH.upperStartZ - z) / (STAIRS_BEACH.upperStartZ - STAIRS_BEACH.upperEndZ)),
    tag: 'beachStairUpper',
  },
  {
    minX: STAIRS_BEACH.midMinX + 0.04, maxX: STAIRS_BEACH.midMaxX - 0.04,
    minZ: STAIRS_BEACH.midMinZ + 0.05, maxZ: STAIRS_BEACH.midMaxZ + 0.06,
    groundY: STAIRS_BEACH.midY, tag: 'beachMidLanding',
  },
  {
    minX: STAIRS_BEACH.lowerMinX + 0.04, maxX: STAIRS_BEACH.lowerMaxX - 0.04,
    minZ: STAIRS_BEACH.lowerStartZ - 0.06, maxZ: STAIRS_BEACH.lowerEndZ + 0.14,
    ground: (x, z) => lerpY(STAIRS_BEACH.midY, BEACH_COVE.floorY, (z - STAIRS_BEACH.lowerStartZ) / (STAIRS_BEACH.lowerEndZ - STAIRS_BEACH.lowerStartZ)),
    tag: 'beachStairLower',
  },
  // Dry sheltered sandy cove directly underneath the stilt cabin + wet beach slope to waterline.
  {
    minX: -6.35, maxX: 4.35, minZ: -1.15, maxZ: 8.45,
    ground: (x, z) => Math.max(0.14, beachHeightAt(x, z)),
    tag: 'beachDrySand',
  },
  // Widened unobstructed exterior wooden staircase along the west side of the cabin up to the 2nd-floor terrace.
  {
    minX: -4.88, maxX: -3.66, minZ: -3.38, maxZ: 1.56,
    ground: (x, z) => lerpY(GROUND_Y, UPPER_DECK_Y, (STAIRS_UP.startZ - z) / (STAIRS_UP.startZ - STAIRS_UP.endZ)),
    tag: 'cabinStairs',
  },
  { minX: -4.92, maxX: -3.55, minZ: -4.68, maxZ: -3.26, groundY: UPPER_DECK_Y, tag: 'cabinStairLanding' },
  { minX: -3.64, maxX: 4.05, minZ: -4.62, maxZ: 1.58, groundY: UPPER_DECK_Y, tag: 'upperTerrace' },
  { minX: 4.5, maxX: 15.4, minZ: 2.3, maxZ: 3.7, groundY: GROUND_Y, tag: 'bridge' },
  // Lower rock ledge + widened railed west coastal boardwalk & shelter-to-stairs corridor.
  { minX: 14.5, maxX: 21.6, minZ: 0.3, maxZ: 6.3, groundY: GROUND_Y, tag: 'ledge' },
  { minX: 14.22, maxX: 16.65, minZ: 3.55, maxZ: 7.55, groundY: GROUND_Y, tag: 'westBoardwalk' },
  { minX: 15.15, maxX: 18.85, minZ: 5.2, maxZ: 9.0, groundY: GROUND_Y, tag: 'lowerWestCorridor' },
  { minX: 16.35, maxX: 18.75, minZ: 7.4, maxZ: 9.0, groundY: GROUND_Y, tag: 'lowerSouthDeck' },
  { minX: 18.75, maxX: 20.5, minZ: 7.95, maxZ: 9.0, groundY: GROUND_Y, tag: 'lowerSouthDeckEast' },
  { minX: 20.5, maxX: 21.25, minZ: 7.95, maxZ: 8.3, groundY: GROUND_Y, tag: 'lowerSouthDeckTip' },
  // Bamboo shelter floor (negligible +7.5 cm; kept explicit for future props).
  { minX: 16.3, maxX: 19.95, minZ: 0.42, maxZ: 5.75, groundY: SHELTER_FLOOR_Y, tag: 'shelterFloor' },
  // Widened stair from the shelter exit boardwalk up to the mid nook.
  {
    minX: 16.05, maxX: 18.9, minZ: 6.18, maxZ: 7.68,
    ground: (x) => lerpY(GROUND_Y + 0.02, MID_Y, (x - 16.12) / 2.72),
    tag: 'stairsLowerMid',
  },
  // Mid nook / balcony / cave mouth.
  { minX: 18.8, maxX: 20.95, minZ: 6.05, maxZ: 7.85, groundY: MID_Y, tag: 'midNook' },
  { minX: 20.95, maxX: 22.65, minZ: 5.55, maxZ: 7.25, groundY: MID_Y, tag: 'midBalcony' },
  { minX: 20.95, maxX: 22.65, minZ: 7.25, maxZ: 7.95, groundY: MID_Y, tag: 'midEastLink' },
  // Cave passages at mid height.
  { minX: 20.95, maxX: 22.7, minZ: 4.45, maxZ: 5.75, groundY: MID_Y, tag: 'cavePassage' },
  { minX: 20.65, maxX: 22.85, minZ: 2.85, maxZ: 4.55, groundY: MID_Y, tag: 'caveChamber' },
  // Widened stair from mid balcony up to the switchback landing.
  {
    minX: 21.1, maxX: 22.42, minZ: 7.85, maxZ: 9.5,
    ground: (x, z) => lerpY(MID_Y, LANDING_MID_Y, (z - 7.92) / 1.48),
    tag: 'stairsMidLanding',
  },
  { minX: 21.1, maxX: 22.42, minZ: 9.35, maxZ: 10.55, groundY: LANDING_MID_Y, tag: 'midLanding' },
  // Widened switchback stair up to the expanded boulder burlap terrace: x 21.18 -> 19.95.
  {
    minX: 19.92, maxX: 21.22, minZ: 9.35, maxZ: 10.55,
    ground: (x) => lerpY(LANDING_MID_Y, TOP_Y, (21.18 - x) / 1.24),
    tag: 'stairsTop',
  },
  // Expanded 2nd-floor boulder viewing terrace extending all the way north to the giant boulder face.
  { minX: 16.3, maxX: 20.92, minZ: 6.08, maxZ: 9.42, groundY: TOP_Y, tag: 'topTerrace' },
  { minX: 16.3, maxX: 20.05, minZ: 9.4, maxZ: 11.1, groundY: TOP_Y, tag: 'topTerraceSouth' },
  // Walkable 2-flight driftwood staircase from banana-leaf refuge boardwalk down to the fine-sand raft cove.
  {
    minX: STAIRS_REFUGE_COVE.upperMinX + 0.04, maxX: 15.42,
    minZ: STAIRS_REFUGE_COVE.gateMinZ + 0.04, maxZ: STAIRS_REFUGE_COVE.gateMaxZ - 0.04,
    groundY: GROUND_Y, tag: 'refugeCoveStairGate',
  },
  {
    minX: STAIRS_REFUGE_COVE.upperMinX + 0.04, maxX: STAIRS_REFUGE_COVE.upperMaxX - 0.04,
    minZ: STAIRS_REFUGE_COVE.upperStartZ - 0.08, maxZ: STAIRS_REFUGE_COVE.upperEndZ + 0.08,
    ground: (x, z) =>
      lerpY(
        GROUND_Y,
        STAIRS_REFUGE_COVE.midY,
        (z - STAIRS_REFUGE_COVE.upperStartZ) / (STAIRS_REFUGE_COVE.upperEndZ - STAIRS_REFUGE_COVE.upperStartZ)
      ),
    tag: 'refugeCoveStairUpper',
  },
  {
    minX: STAIRS_REFUGE_COVE.midMinX + 0.04, maxX: STAIRS_REFUGE_COVE.midMaxX - 0.04,
    minZ: STAIRS_REFUGE_COVE.midMinZ + 0.04, maxZ: STAIRS_REFUGE_COVE.midMaxZ - 0.04,
    groundY: STAIRS_REFUGE_COVE.midY, tag: 'refugeCoveMidLanding',
  },
  {
    minX: STAIRS_REFUGE_COVE.lowerStartX - 0.08, maxX: STAIRS_REFUGE_COVE.lowerEndX + 0.12,
    minZ: STAIRS_REFUGE_COVE.lowerMinZ + 0.04, maxZ: STAIRS_REFUGE_COVE.lowerMaxZ - 0.04,
    ground: (x) =>
      lerpY(
        STAIRS_REFUGE_COVE.midY,
        REFUGE_RAFT_COVE.floorY,
        (x - STAIRS_REFUGE_COVE.lowerStartX) / (STAIRS_REFUGE_COVE.lowerEndX - STAIRS_REFUGE_COVE.lowerStartX)
      ),
    tag: 'refugeCoveStairLower',
  },
  // Spacious dry & wet fine-sand crescent cove underneath & south of the banana-leaf refuge ledge.
  {
    minX: 15.25, maxX: 22.35, minZ: 6.45, maxZ: 16.20,
    ground: (x, z) => Math.max(0.32, refugeSandHeightAt(x, z)),
    tag: 'refugeSandCove',
  },
  // Wide wooden pier steps connecting the dry fine-sand beach down onto the big wooden boarding dock.
  {
    minX: 15.65, maxX: 16.75, minZ: 8.65, maxZ: 10.60,
    ground: (x) => lerpY(REFUGE_RAFT_COVE.pier.y, REFUGE_RAFT_COVE.floorY, (x - 15.72) / 0.92),
    tag: 'raftPierSteps',
  },
  // Big sturdy wooden boarding dock / platform jutting right up to the arched boat's starboard boarding entrance.
  {
    minX: REFUGE_RAFT_COVE.pier.minX - 0.10, maxX: REFUGE_RAFT_COVE.pier.maxX + 0.06,
    minZ: REFUGE_RAFT_COVE.pier.minZ + 0.08, maxZ: REFUGE_RAFT_COVE.pier.maxZ - 0.08,
    groundY: REFUGE_RAFT_COVE.pier.y,
    tag: 'raftPierDeck',
  },
  // Walkable high-freeboard arched fishing boat deck (seamless entry straight off the big boarding dock!).
  {
    minX: REFUGE_RAFT_COVE.raft.minX + 0.16, maxX: REFUGE_RAFT_COVE.raft.maxX + 0.08,
    minZ: REFUGE_RAFT_COVE.raft.minZ + 0.16, maxZ: REFUGE_RAFT_COVE.raft.maxZ - 0.16,
    groundY: REFUGE_RAFT_COVE.raft.deckY, tag: 'raftDeck',
  },
  // --- Chapter XI: Ascending 2nd-floor suspension bridge -> Cliff Lighthouse Headland ---
  {
    minX: HEADLAND.bridge.endX - 1.4,
    maxX: HEADLAND.bridge.startX + 0.35,
    minZ: HEADLAND.bridge.z - 0.78,
    maxZ: HEADLAND.bridge.z + 0.78,
    ground: (x) => headlandBridgeHeightAt(x),
    tag: 'headlandBridge',
  },
  // Walkable uneven coastal cliff plateau (bounded smoothly by the rough wooden cliff fence)
  {
    minX: HEADLAND.plateau.minX,
    maxX: HEADLAND.plateau.maxX,
    minZ: HEADLAND.plateau.minZ,
    maxZ: HEADLAND.plateau.maxZ,
    ground: (x, z) => (isHeadlandWalkable(x, z) ? headlandHeightAt(x, z) : NaN),
    tag: 'headlandPlateau',
  },
  // Lighthouse concrete plinth entry stairs (outside plinth perimeter: z = +1.4 .. +4.85 -> rises from 90.0 to 91.2 m)
  {
    minX: HEADLAND.lighthouse.x - 1.85,
    maxX: HEADLAND.lighthouse.x + 1.85,
    minZ: HEADLAND.lighthouse.z - 12.85,
    maxZ: HEADLAND.lighthouse.z - 8.75,
    ground: (x, z) => {
      const t = (z - (HEADLAND.lighthouse.z - 12.6)) / 3.45;
      return lerpY(HEADLAND.lighthouse.baseY, HEADLAND.lighthouse.plinthY, t);
    },
    tag: 'lighthousePlinthStairs',
  },
  // Lighthouse wide circular concrete base terrace & interior lobby floor (y = 91.2 m)
  {
    minX: HEADLAND.lighthouse.x - HEADLAND.lighthouse.plinthRadius,
    maxX: HEADLAND.lighthouse.x + HEADLAND.lighthouse.plinthRadius,
    minZ: HEADLAND.lighthouse.z - HEADLAND.lighthouse.plinthRadius,
    maxZ: HEADLAND.lighthouse.z + HEADLAND.lighthouse.plinthRadius,
    ground: (x, z) => {
      const r = Math.hypot(x - HEADLAND.lighthouse.x, z - HEADLAND.lighthouse.z);
      return r <= HEADLAND.lighthouse.plinthRadius - 0.35 ? HEADLAND.lighthouse.plinthY : NaN;
    },
    tag: 'lighthousePlinth',
  },
];

/**
 * Continuous multi-turn spiral staircase + top panoramic glass gallery +
 * 360° exterior steel catwalk surface solver inside the modern lighthouse.
 * Eliminates seam jumps at ±π by selecting the spiral turn closest to currentY.
 */
function lighthouseVerticalSurfaceAt(x, z, currentY) {
  const lh = HEADLAND.lighthouse;
  const dx = x - lh.x;
  const dz = z - lh.z;
  const r = Math.hypot(dx, dz);
  if (r > lh.catwalkOuterR + 0.15) return null;

  const candidates = [];

  // 1) Top panoramic glass lantern gallery floor + 360° exterior observation catwalk (y = 114.2 m)
  //    Respects the true open stairwell cutout sector so walking up/down never clips a sealed slab!
  const endAngleRaw = lh.stairStartAngle + lh.stairTurns * Math.PI * 2;
  const cutEnd = Math.atan2(Math.sin(endAngleRaw), Math.cos(endAngleRaw));
  const cutSpan = lh.stairCutoutSpan || 1.32;

  if (r <= lh.catwalkOuterR - 0.18) {
    const onPedestalArea = r <= lh.coreR + 0.24;
    const onInteriorGallery = r <= lh.towerInnerR + 0.16;
    const onCatwalk = r >= lh.catwalkInnerR - 0.10 && r <= lh.catwalkOuterR - 0.18;
    const ang = Math.atan2(dz, dx);
    const inDoorArc = Math.abs(ang + Math.PI * 0.5) < 0.46;

    // Angular distance behind cutEnd (0..2π); [0.06, cutSpan + 0.04] is the open stairwell atrium drop!
    let behindEnd = cutEnd - ang;
    while (behindEnd < 0) behindEnd += Math.PI * 2;
    while (behindEnd >= Math.PI * 2) behindEnd -= Math.PI * 2;
    const inStairwellHole = onInteriorGallery && r >= lh.coreR + 0.16 && r <= lh.towerInnerR + 0.04 && behindEnd > 0.06 && behindEnd < cutSpan + 0.04;

    if (!inStairwellHole && (onPedestalArea || onInteriorGallery || onCatwalk || inDoorArc)) {
      candidates.push({ y: lh.galleryY, area: { tag: onCatwalk ? 'lighthouseCatwalk' : 'lighthouseGallery' } });
    }
  }

  // 2) Continuous walkable interior spiral steel-and-oak staircase (r = 1.12 .. 3.92, y = 91.2 .. 114.2)
  if (r >= lh.stairMinR - 0.08 && r <= lh.stairMaxR + 0.06) {
    const theta = Math.atan2(dz, dx); // -PI..PI
    const totalAngle = lh.stairTurns * Math.PI * 2;
    const rise = lh.galleryY - lh.plinthY;
    const baseDelta = theta - lh.stairStartAngle;
    for (let k = -1; k <= Math.ceil(lh.stairTurns) + 1; k++) {
      const a = baseDelta + k * Math.PI * 2;
      if (a < -0.35 || a > totalAngle + 0.35) continue;
      const frac = Math.max(0, Math.min(1, a / totalAngle));
      const sy = lh.plinthY + frac * rise;
      candidates.push({ y: sy, area: { tag: 'lighthouseSpiral' } });
    }
  }

  if (!candidates.length) return null;
  let best = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    const d = Math.abs(c.y - currentY);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return bestDist <= 2.4 ? best : null;
}

/**
 * Walk-surface query for flat terraces and sloped ramps. Each area may carry a
 * fixed `groundY` or a `ground(x,z)` function. When walk areas overlap we pick
 * the surface closest to the player's current ground height; that lets ramps
 * join terraces without teleporting or snapping.
 */
export function surfaceAt(x, z, currentY = GROUND_Y) {
  let best = null;
  let bestDist = Infinity;
  let highest = null;
  const step = 0.85;

  // Check multi-story lighthouse spiral stairs / gallery / catwalk first
  const lhSurf = lighthouseVerticalSurfaceAt(x, z, currentY);
  if (lhSurf) {
    const d = Math.abs(lhSurf.y - currentY);
    best = lhSurf;
    bestDist = d;
    if (d <= step) highest = lhSurf;
  }

  for (const a of WALK_AREAS) {
    if (x < a.minX || x > a.maxX || z < a.minZ || z > a.maxZ) continue;
    const y = typeof a.ground === 'function' ? a.ground(x, z) : (a.groundY ?? GROUND_Y);
    if (!Number.isFinite(y)) continue;
    const d = Math.abs(y - currentY);
    if (d < bestDist) {
      bestDist = d;
      best = { y, area: a };
    }
    // A switchback stair may be stacked directly over the lower run. Prefer the
    // highest surface we can step onto; this is what lets the same z lane climb
    // instead of being pulled back down by the lower stair underneath.
    if (d <= step && y > (highest ? highest.y : -Infinity)) {
      highest = { y, area: a };
    }
  }
  return highest || best;
}

export const BRIDGE_PATH = {
  startX: 4.85,
  endX: 15.2,
  z: 3.0,
  width: 1.35,
};

// Axis-aligned blockers. The player is a circle with a small radius.
// 1st-floor blockers carry minY/maxY so they never obstruct movement on the
// 2nd floor OR down on the sandy beach cove directly underneath the cabin.
const FLOOR1_MIN_Y = GROUND_Y - 0.6;
const FLOOR1_MAX_Y = GROUND_Y + 2.5;
const FLOOR2_MIN_Y = UPPER_DECK_Y - 0.15;
const BEACH_MAX_Y = BEACH_COVE.floorY + 2.2;

export const COLLIDERS = [
  // Front wall, either side of the doorway.
  { minX: -3.42, maxX: -2.03, minZ: 0.44, maxZ: 0.82, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'wall' },
  { minX: -0.76, maxX: 3.42, minZ: 0.44, maxZ: 0.82, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'wall' },
  // Side + back walls.
  { minX: -3.46, maxX: -3.16, minZ: -4.78, maxZ: 0.82, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'wall' },
  { minX: 3.16, maxX: 3.46, minZ: -4.78, maxZ: 0.82, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'wall' },
  { minX: -3.46, maxX: 3.46, minZ: -4.78, maxZ: -4.42, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'wall' },
  // The cabin door, opened inward against the left wall.
  { minX: -2.12, maxX: -1.9, minZ: -1.55, maxZ: 0.6, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'door' },
  // Interior furniture (true physical maxY so Space jump cleanly clears low obstacles!).
  { minX: -0.62, maxX: 1.12, minZ: -2.62, maxZ: -1.58, minY: FLOOR1_MIN_Y, maxY: GROUND_Y + 0.78, jumpable: true, tag: 'table' },
  { minX: -3.18, maxX: -1.53, minZ: -3.9, maxZ: -1.58, minY: FLOOR1_MIN_Y, maxY: GROUND_Y + 0.62, jumpable: true, tag: 'bed' },
  { minX: 1.8, maxX: 2.9, minZ: -4.15, maxZ: -2.9, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'stove' },
  { minX: 1.95, maxX: 2.92, minZ: -1.6, maxZ: -0.94, minY: FLOOR1_MIN_Y, maxY: GROUND_Y + 0.66, jumpable: true, tag: 'chest' },
  // Porch furniture.
  { minX: 1.36, maxX: 2.3, minZ: 3.56, maxZ: 4.48, minY: FLOOR1_MIN_Y, maxY: GROUND_Y + 0.72, jumpable: true, tag: 'chair' },
  { minX: 2.98, maxX: 3.72, minZ: 3.54, maxZ: 4.3, minY: FLOOR1_MIN_Y, maxY: GROUND_Y + 0.68, jumpable: true, tag: 'sideTable' },
  { minX: 0.78, maxX: 1.02, minZ: 4.38, maxZ: 4.62, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'umbrellaPole' },
  // A crate (relocated to front-west corner so the widened 2nd-floor stair entrance is 100% open!) and a rope coil.
  { minX: -3.75, maxX: -2.95, minZ: 4.02, maxZ: 4.78, minY: FLOOR1_MIN_Y, maxY: GROUND_Y + 0.64, jumpable: true, tag: 'crate' },
  { minX: 4.1, maxX: 4.75, minZ: 1.4, maxZ: 2.15, minY: FLOOR1_MIN_Y, maxY: GROUND_Y + 0.42, jumpable: true, tag: 'coil' },
  // Porch roof posts (west post tucked inward to keep the stair entrance wide open).
  { minX: 4.03, maxX: 4.27, minZ: 1.54, maxZ: 1.78, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'porchPost' },
  { minX: -3.48, maxX: -3.24, minZ: 1.54, maxZ: 1.78, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'porchPost' },
  // Under-deck sandy beach chair, driftwood table & inner framing stilts.
  { minX: -0.62, maxX: 0.32, minZ: -0.80, maxZ: 0.18, minY: BEACH_COVE.floorY - 0.3, maxY: BEACH_COVE.floorY + 0.72, jumpable: true, tag: 'beachChair' },
  { minX: 0.52, maxX: 1.28, minZ: 0.26, maxZ: 0.98, minY: BEACH_COVE.floorY - 0.3, maxY: BEACH_COVE.floorY + 0.60, jumpable: true, tag: 'beachTable' },
  { minX: -3.45, maxX: -2.65, minZ: 4.75, maxZ: 5.55, maxY: BEACH_MAX_Y, tag: 'beachStilt' },
  { minX: 2.65, maxX: 3.45, minZ: 4.75, maxZ: 5.55, maxY: BEACH_MAX_Y, tag: 'beachStilt' },
  // 2nd-floor terrace furniture & chimney.
  { minX: -2.74, maxX: -1.90, minZ: -1.08, maxZ: -0.22, minY: FLOOR2_MIN_Y, maxY: UPPER_DECK_Y + 0.72, jumpable: true, tag: 'glassChair' },
  { minX: -1.68, maxX: -1.08, minZ: -0.88, maxZ: -0.28, minY: FLOOR2_MIN_Y, maxY: UPPER_DECK_Y + 0.60, jumpable: true, tag: 'glassTable' },
  { minX: 1.90, maxX: 2.74, minZ: -1.08, maxZ: -0.22, minY: FLOOR2_MIN_Y, maxY: UPPER_DECK_Y + 0.72, jumpable: true, tag: 'tinChair' },
  { minX: 1.08, maxX: 1.68, minZ: -0.88, maxZ: -0.28, minY: FLOOR2_MIN_Y, maxY: UPPER_DECK_Y + 0.60, jumpable: true, tag: 'tinTable' },
  { minX: 2.12, maxX: 2.58, minZ: -3.78, maxZ: -3.32, minY: FLOOR2_MIN_Y, maxY: UPPER_DECK_Y + 3.2, tag: 'chimney' },
  // Chapter XI: Modern Lighthouse central core column (top dais at galleryY + 0.88 is jumpable with Space!)
  {
    circle: true,
    x: HEADLAND.lighthouse.x,
    z: HEADLAND.lighthouse.z,
    r: HEADLAND.lighthouse.coreR + 0.12,
    minY: HEADLAND.lighthouse.plinthY - 0.2,
    maxY: HEADLAND.lighthouse.pedestalTopY,
    jumpable: true,
    tag: 'lighthouseCore',
  },
  {
    ring: true,
    x: HEADLAND.lighthouse.x,
    z: HEADLAND.lighthouse.z,
    innerR: HEADLAND.lighthouse.towerInnerR + 0.05,
    outerR: HEADLAND.lighthouse.towerOuterRBottom - 0.25,
    minY: HEADLAND.lighthouse.plinthY - 0.2,
    maxY: HEADLAND.lighthouse.galleryY - 0.25,
    doorArcs: [
      // Ground-floor wide modern arched vestibule entrance facing North (-Z -> toward tent & trail)
      { angle: -Math.PI * 0.5, halfWidth: 0.34, minY: HEADLAND.lighthouse.plinthY - 0.4, maxY: HEADLAND.lighthouse.plinthY + 3.4 },
    ],
    tag: 'lighthouseWall',
  },
  {
    ring: true,
    x: HEADLAND.lighthouse.x,
    z: HEADLAND.lighthouse.z,
    innerR: HEADLAND.lighthouse.catwalkInnerR - 0.14,
    outerR: HEADLAND.lighthouse.catwalkInnerR + 0.06,
    minY: HEADLAND.lighthouse.galleryY - 0.25,
    maxY: HEADLAND.lighthouse.galleryY + 4.6,
    doorArcs: [
      // Top panoramic rain-observatory wide North doorway out onto the spacious 360° exterior storm balcony!
      { angle: -Math.PI * 0.5, halfWidth: 0.46, minY: HEADLAND.lighthouse.galleryY - 0.5, maxY: HEADLAND.lighthouse.galleryY + 3.8 },
    ],
    tag: 'lighthouseGlassWall',
  },
  // Solid physical collider for the Lighthouse Observatory stairwell radial safety guardrail (impassable!)
  (() => {
    const lh = HEADLAND.lighthouse;
    const endRaw = lh.stairStartAngle + lh.stairTurns * Math.PI * 2;
    const cutEnd = Math.atan2(Math.sin(endRaw), Math.cos(endRaw));
    const cutStart = cutEnd - (lh.stairCutoutSpan || 2.50);
    return {
      segment: true,
      x1: lh.x + Math.cos(cutStart) * (lh.coreR - 0.02),
      z1: lh.z + Math.sin(cutStart) * (lh.coreR - 0.02),
      x2: lh.x + Math.cos(cutStart) * (lh.towerInnerR + 0.08),
      z2: lh.z + Math.sin(cutStart) * (lh.towerInnerR + 0.08),
      r: 0.14,
      minY: lh.galleryY - 0.25,
      maxY: lh.galleryY + 1.55,
      tag: 'lighthouseStairGuardrail',
    };
  })(),
  // Solid physical collider for the Lighthouse Control-Room Annex Wing at the base (prevents wall-clipping & corner trapping!)
  {
    minX: HEADLAND.lighthouse.x - 9.22,
    maxX: HEADLAND.lighthouse.x - 4.74,
    minZ: HEADLAND.lighthouse.z - 1.34,
    maxZ: HEADLAND.lighthouse.z + 4.94,
    minY: HEADLAND.lighthouse.baseY - 2.5,
    maxY: HEADLAND.lighthouse.plinthY + 4.8,
    tag: 'lighthouseAnnex',
  },
  // Solid plinth perimeter railing collider around the lighthouse base terrace (open cleanly at the wide North entry staircase!)
  {
    ring: true,
    x: HEADLAND.lighthouse.x,
    z: HEADLAND.lighthouse.z,
    innerR: HEADLAND.lighthouse.plinthRadius - 0.48,
    outerR: HEADLAND.lighthouse.plinthRadius + 0.35,
    minY: HEADLAND.lighthouse.baseY - 1.2,
    maxY: HEADLAND.lighthouse.plinthY + 1.35,
    doorArcs: [
      { angle: -Math.PI * 0.5, halfWidth: 0.26, minY: HEADLAND.lighthouse.baseY - 1.2, maxY: HEADLAND.lighthouse.plinthY + 2.4 },
    ],
    tag: 'lighthousePlinthRailing',
  },
  // Storm tent waterproof rear & side walls (open East storm vestibule remains 100% walkable!)
  {
    minX: HEADLAND.tent.minX - 0.16,
    maxX: HEADLAND.tent.minX + 0.16,
    minZ: HEADLAND.tent.minZ - 0.12,
    maxZ: HEADLAND.tent.maxZ + 0.12,
    minY: HEADLAND.tent.floorY - 0.5,
    maxY: HEADLAND.tent.ridgeY + 0.2,
    tag: 'tentBackWall',
  },
  {
    minX: HEADLAND.tent.minX - 0.12,
    maxX: HEADLAND.tent.x + 1.25,
    minZ: HEADLAND.tent.minZ - 0.16,
    maxZ: HEADLAND.tent.minZ + 0.16,
    minY: HEADLAND.tent.floorY - 0.5,
    maxY: HEADLAND.tent.eaveY + 0.4,
    tag: 'tentSideWallN',
  },
  {
    minX: HEADLAND.tent.minX - 0.12,
    maxX: HEADLAND.tent.x + 1.25,
    minZ: HEADLAND.tent.maxZ - 0.16,
    maxZ: HEADLAND.tent.maxZ + 0.16,
    minY: HEADLAND.tent.floorY - 0.5,
    maxY: HEADLAND.tent.eaveY + 0.4,
    tag: 'tentSideWallS',
  },
  // Lighthouse camp firepit low hearth ring (jumpable!)
  {
    minX: HEADLAND.tent.firePos[0] - 0.52,
    maxX: HEADLAND.tent.firePos[0] + 0.52,
    minZ: HEADLAND.tent.firePos[2] - 0.52,
    maxZ: HEADLAND.tent.firePos[2] + 0.52,
    minY: HEADLAND.tent.floorY - 0.2,
    maxY: HEADLAND.tent.floorY + 0.42,
    jumpable: true,
    tag: 'tentFirepit',
  },
];

export const INTERACTABLES = {
  chair: {
    type: 'sit',
    x: PORCH.chair.x,
    z: PORCH.chair.z,
    radius: 1.65,
    prompt: '坐下，听一会儿雨',
    seatedPrompt: '起身',
  },
};
