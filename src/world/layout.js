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
  // Exterior wooden staircase along the west side of the cabin up to the 2nd-floor terrace.
  {
    minX: -4.88, maxX: -4.16, minZ: -3.38, maxZ: 1.54,
    ground: (x, z) => lerpY(GROUND_Y, UPPER_DECK_Y, (STAIRS_UP.startZ - z) / (STAIRS_UP.startZ - STAIRS_UP.endZ)),
    tag: 'cabinStairs',
  },
  { minX: -4.88, maxX: -3.95, minZ: -4.62, maxZ: -3.26, groundY: UPPER_DECK_Y, tag: 'cabinStairLanding' },
  { minX: -4.05, maxX: 4.05, minZ: -4.62, maxZ: 1.58, groundY: UPPER_DECK_Y, tag: 'upperTerrace' },
  { minX: 4.5, maxX: 15.4, minZ: 2.3, maxZ: 3.7, groundY: GROUND_Y, tag: 'bridge' },
  // Lower rock ledge + the new southern shelf.
  { minX: 14.5, maxX: 21.6, minZ: 0.3, maxZ: 6.3, groundY: GROUND_Y, tag: 'ledge' },
  { minX: 15.72, maxX: 16.35, minZ: 5.5, maxZ: 9.0, groundY: GROUND_Y, tag: 'lowerWestCorridor' },
  { minX: 16.35, maxX: 18.75, minZ: 7.4, maxZ: 9.0, groundY: GROUND_Y, tag: 'lowerSouthDeck' },
  { minX: 18.75, maxX: 20.5, minZ: 7.95, maxZ: 9.0, groundY: GROUND_Y, tag: 'lowerSouthDeckEast' },
  { minX: 20.5, maxX: 21.25, minZ: 7.95, maxZ: 8.3, groundY: GROUND_Y, tag: 'lowerSouthDeckTip' },
  // Bamboo shelter floor (negligible +7.5 cm; kept explicit for future props).
  { minX: 16.3, maxX: 19.95, minZ: 0.42, maxZ: 5.75, groundY: SHELTER_FLOOR_Y, tag: 'shelterFloor' },
  // Stair from the south shelf up to the mid nook.
  {
    minX: 16.25, maxX: 18.9, minZ: 6.45, maxZ: 7.62,
    ground: (x) => lerpY(GROUND_Y + 0.02, MID_Y, (x - 16.3) / 2.55),
    tag: 'stairsLowerMid',
  },
  // Mid nook / balcony / cave mouth.
  { minX: 18.8, maxX: 20.95, minZ: 6.05, maxZ: 7.85, groundY: MID_Y, tag: 'midNook' },
  { minX: 20.95, maxX: 22.65, minZ: 5.55, maxZ: 7.25, groundY: MID_Y, tag: 'midBalcony' },
  { minX: 20.95, maxX: 22.65, minZ: 7.25, maxZ: 7.95, groundY: MID_Y, tag: 'midEastLink' },
  // Cave passages at mid height.
  { minX: 20.95, maxX: 22.7, minZ: 4.45, maxZ: 5.75, groundY: MID_Y, tag: 'cavePassage' },
  { minX: 20.65, maxX: 22.85, minZ: 2.85, maxZ: 4.55, groundY: MID_Y, tag: 'caveChamber' },
  // Stair from mid balcony up to the switchback landing.
  {
    minX: 21.4, maxX: 22.25, minZ: 7.9, maxZ: 9.45,
    ground: (x, z) => lerpY(MID_Y, LANDING_MID_Y, (z - 7.95) / 1.45),
    tag: 'stairsMidLanding',
  },
  { minX: 21.4, maxX: 22.25, minZ: 9.35, maxZ: 10.25, groundY: LANDING_MID_Y, tag: 'midLanding' },
  // Switchback stair up to the exposed top terrace: x 21.45 -> 20.2.
  {
    minX: 20.15, maxX: 21.5, minZ: 9.4, maxZ: 10.2,
    ground: (x) => lerpY(LANDING_MID_Y, TOP_Y, (21.45 - x) / 1.25),
    tag: 'stairsTop',
  },
  { minX: 17.05, maxX: 20.95, minZ: 8.35, maxZ: 9.4, groundY: TOP_Y, tag: 'topTerrace' },
  { minX: 17.05, maxX: 20.2, minZ: 9.4, maxZ: 10.85, groundY: TOP_Y, tag: 'topTerraceSouth' },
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
// 1st-floor blockers carry maxY so they never obstruct movement on the 2nd floor.
const FLOOR1_MAX_Y = GROUND_Y + 2.5;
const FLOOR2_MIN_Y = UPPER_DECK_Y - 0.15;

export const COLLIDERS = [
  // Front wall, either side of the doorway.
  { minX: -3.42, maxX: -2.03, minZ: 0.44, maxZ: 0.82, maxY: FLOOR1_MAX_Y, tag: 'wall' },
  { minX: -0.76, maxX: 3.42, minZ: 0.44, maxZ: 0.82, maxY: FLOOR1_MAX_Y, tag: 'wall' },
  // Side + back walls.
  { minX: -3.46, maxX: -3.16, minZ: -4.78, maxZ: 0.82, maxY: FLOOR1_MAX_Y, tag: 'wall' },
  { minX: 3.16, maxX: 3.46, minZ: -4.78, maxZ: 0.82, maxY: FLOOR1_MAX_Y, tag: 'wall' },
  { minX: -3.46, maxX: 3.46, minZ: -4.78, maxZ: -4.42, maxY: FLOOR1_MAX_Y, tag: 'wall' },
  // The cabin door, opened inward against the left wall.
  { minX: -2.12, maxX: -1.9, minZ: -1.55, maxZ: 0.6, maxY: FLOOR1_MAX_Y, tag: 'door' },
  // Interior furniture.
  { minX: -0.62, maxX: 1.12, minZ: -2.62, maxZ: -1.58, maxY: FLOOR1_MAX_Y, tag: 'table' },
  { minX: -3.18, maxX: -1.53, minZ: -3.9, maxZ: -1.58, maxY: FLOOR1_MAX_Y, tag: 'bed' },
  { minX: 1.8, maxX: 2.9, minZ: -4.15, maxZ: -2.9, maxY: FLOOR1_MAX_Y, tag: 'stove' },
  { minX: 1.95, maxX: 2.92, minZ: -1.6, maxZ: -0.94, maxY: FLOOR1_MAX_Y, tag: 'chest' },
  // Porch furniture.
  { minX: 1.36, maxX: 2.3, minZ: 3.56, maxZ: 4.48, maxY: FLOOR1_MAX_Y, tag: 'chair' },
  { minX: 2.98, maxX: 3.72, minZ: 3.54, maxZ: 4.3, maxY: FLOOR1_MAX_Y, tag: 'sideTable' },
  { minX: 0.78, maxX: 1.02, minZ: 4.38, maxZ: 4.62, maxY: FLOOR1_MAX_Y, tag: 'umbrellaPole' },
  // A crate (shifted south of the stair foot) and a rope coil on the porch.
  { minX: -4.72, maxX: -3.96, minZ: 2.96, maxZ: 3.74, maxY: FLOOR1_MAX_Y, tag: 'crate' },
  { minX: 4.1, maxX: 4.75, minZ: 1.4, maxZ: 2.15, maxY: FLOOR1_MAX_Y, tag: 'coil' },
  // Porch roof posts (west post tucked inward to keep the stair entrance wide open).
  { minX: 4.03, maxX: 4.27, minZ: 1.54, maxZ: 1.78, maxY: FLOOR1_MAX_Y, tag: 'porchPost' },
  { minX: -3.48, maxX: -3.24, minZ: 1.54, maxZ: 1.78, maxY: FLOOR1_MAX_Y, tag: 'porchPost' },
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
