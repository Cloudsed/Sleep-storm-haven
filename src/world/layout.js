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
export const UPPER_DECK = {
  minX: -4.35,
  maxX: 4.35,
  minZ: -4.85,
  maxZ: 1.85,
  topY: 6.95,
  thickness: 0.16,
};
export const UPPER_DECK_Y = UPPER_DECK.topY + CABIN_LIFT; // 10.50

// Exterior wooden staircase along the west side of the cabin.
export const STAIRS_UP = {
  minX: -5.06,
  maxX: -4.22,
  startZ: 1.48,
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
  const zSlopeStart = 1.35 + 2.75 * stairPad;
  const dz = Math.max(0, z - zSlopeStart);
  const u = dz / 8.05;
  let y = 1.56 - 1.56 * ((Math.sqrt(u * u + 0.01) - 0.1) / 0.905);
  if (u > 1) {
    y -= (u - 1) * (u - 1) * 0.65;
  }
  const dxSide = Math.max(0, Math.abs(x) - (x < 0 ? 5.35 : 4.85));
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
  upperMinX: -6.45,
  upperMaxX: -5.48,
  upperStartZ: 3.72,
  upperEndZ: -0.22,
  midY: 4.65,
  midMinX: -6.45,
  midMaxX: -4.58,
  midMinZ: -1.18,
  midMaxZ: -0.18,
  lowerMinX: -5.42,
  lowerMaxX: -4.58,
  lowerStartZ: -0.18,
  lowerEndZ: 3.65,
};

export const GLASS_CANOPY = {
  minX: -3.80,
  maxX: -0.80,
  minZ: -2.20,
  maxZ: 0.85,
  backY: 9.48,
  frontY: 9.05,
  chair: { x: -2.32, z: -0.65, rotation: 0.14 },
  sideTable: { x: -1.38, z: -0.58 },
  lamp: { x: -1.38, y: 7.72, z: -0.58 },
  seatEye: { x: -2.32, y: 8.38, z: -0.60 },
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
  // Generous wide crescent dry fine-sand pad (x ~ 15.8..22.2, z ~ 7.0..15.2)
  const cx = 18.95;
  const cz = 11.15;
  const nx = (x - cx) / 3.45;
  const nz = (z - cz) / 4.45;
  const rEll = Math.hypot(nx, nz);
  const dOut = Math.max(0, (rEll - 0.90) * 4.15);
  const u = dOut / 2.65;
  let y = 1.24 - 1.65 * ((Math.sqrt(u * u + 0.015) - 0.122) / 0.89);
  if (u > 1) {
    y -= (u - 1) * (u - 1) * 1.15;
  }
  // Smooth shore shelf right behind the wide wooden boarding pier steps (x ~ 15.6..17.0, z ~ 8.6..10.8)
  const pierPad =
    clamp01(1 - Math.abs(x - 16.35) / 1.45) *
    clamp01(1 - Math.abs(z - 9.65) / 1.45);
  y = Math.max(y, 1.18 * pierPad - 0.25 * (1 - pierPad));
  // Carve a deep natural boat mooring basin (y <= -1.85 m) under the entire boat & outer bay (x < 14.5)
  // so water NEVER retreats completely beneath the boat!
  const basinMask = 1 - smoothstep(13.25, 15.35, x);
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
export const WALK_AREAS = [
  { minX: -4.88, maxX: 4.88, minZ: -4.3, maxZ: 4.88, groundY: GROUND_Y, tag: 'deck' },
  // West deck gate -> 2-flight coastal wooden staircase down to the sandy beach cove.
  {
    minX: -6.42, maxX: -4.82, minZ: STAIRS_BEACH.gateMinZ + 0.06, maxZ: STAIRS_BEACH.gateMaxZ - 0.06,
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
    minX: -5.15, maxX: 4.35, minZ: -1.15, maxZ: 8.45,
    ground: (x, z) => Math.max(0.14, beachHeightAt(x, z)),
    tag: 'beachDrySand',
  },
  // Exterior wooden staircase along the west side of the cabin up to the 2nd-floor terrace.
  {
    minX: -4.88, maxX: -4.16, minZ: -3.38, maxZ: 1.54,
    ground: (x, z) => lerpY(GROUND_Y, UPPER_DECK_Y, (STAIRS_UP.startZ - z) / (STAIRS_UP.startZ - STAIRS_UP.endZ)),
    tag: 'cabinStairs',
  },
  { minX: -4.88, maxX: -3.95, minZ: -4.62, maxZ: -3.26, groundY: UPPER_DECK_Y, tag: 'cabinStairLanding' },
  { minX: -4.05, maxX: 4.05, minZ: -4.62, maxZ: 1.58, groundY: UPPER_DECK_Y, tag: 'upperTerrace' },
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
];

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
  const step = 0.74;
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
  // Interior furniture.
  { minX: -0.62, maxX: 1.12, minZ: -2.62, maxZ: -1.58, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'table' },
  { minX: -3.18, maxX: -1.53, minZ: -3.9, maxZ: -1.58, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'bed' },
  { minX: 1.8, maxX: 2.9, minZ: -4.15, maxZ: -2.9, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'stove' },
  { minX: 1.95, maxX: 2.92, minZ: -1.6, maxZ: -0.94, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'chest' },
  // Porch furniture.
  { minX: 1.36, maxX: 2.3, minZ: 3.56, maxZ: 4.48, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'chair' },
  { minX: 2.98, maxX: 3.72, minZ: 3.54, maxZ: 4.3, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'sideTable' },
  { minX: 0.78, maxX: 1.02, minZ: 4.38, maxZ: 4.62, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'umbrellaPole' },
  // A crate (kept north of the beach stair gate) and a rope coil on the porch.
  { minX: -4.72, maxX: -3.96, minZ: 2.15, maxZ: 2.92, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'crate' },
  { minX: 4.1, maxX: 4.75, minZ: 1.4, maxZ: 2.15, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'coil' },
  // Porch roof posts (west post tucked inward to keep the stair entrance wide open).
  { minX: 4.03, maxX: 4.27, minZ: 1.54, maxZ: 1.78, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'porchPost' },
  { minX: -3.48, maxX: -3.24, minZ: 1.54, maxZ: 1.78, minY: FLOOR1_MIN_Y, maxY: FLOOR1_MAX_Y, tag: 'porchPost' },
  // Under-deck sandy beach chair, driftwood table & inner framing stilts.
  { minX: -0.62, maxX: 0.32, minZ: -0.80, maxZ: 0.18, maxY: BEACH_MAX_Y, tag: 'beachChair' },
  { minX: 0.52, maxX: 1.28, minZ: 0.26, maxZ: 0.98, maxY: BEACH_MAX_Y, tag: 'beachTable' },
  { minX: -3.45, maxX: -2.65, minZ: 4.75, maxZ: 5.55, maxY: BEACH_MAX_Y, tag: 'beachStilt' },
  { minX: 2.65, maxX: 3.45, minZ: 4.75, maxZ: 5.55, maxY: BEACH_MAX_Y, tag: 'beachStilt' },
  // 2nd-floor terrace furniture & chimney.
  { minX: -2.74, maxX: -1.90, minZ: -1.08, maxZ: -0.22, minY: FLOOR2_MIN_Y, tag: 'glassChair' },
  { minX: -1.68, maxX: -1.08, minZ: -0.88, maxZ: -0.28, minY: FLOOR2_MIN_Y, tag: 'glassTable' },
  { minX: 1.90, maxX: 2.74, minZ: -1.08, maxZ: -0.22, minY: FLOOR2_MIN_Y, tag: 'tinChair' },
  { minX: 1.08, maxX: 1.68, minZ: -0.88, maxZ: -0.28, minY: FLOOR2_MIN_Y, tag: 'tinTable' },
  { minX: 2.12, maxX: 2.58, minZ: -3.78, maxZ: -3.32, minY: FLOOR2_MIN_Y, tag: 'chimney' },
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
