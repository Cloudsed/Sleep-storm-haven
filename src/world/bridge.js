// The rope bridge: a hand-made span between the cabin deck and the rock
// landing across open water. Nothing here is square. The walking surface is a
// run of driftwood offcuts and split bamboo tied across two sagging load ropes,
// of uneven length, thickness, tone and angle. The handrails are more rope, a
// slack net hangs between the rail and the lower side lines, and the whole
// thing is lashed to crooked end posts sunk into the deck and the rock.
//
// Motion lives in one analytic wind field: a low-frequency heave, a lateral
// sway and a roll, each shaped by sin(PI t) so both ends stay nailed down, with
// gust modulation and a travelling second mode on top. The SAME field drives
// three things and nothing else:
//
//   1. plank instance matrices  (one InstancedMesh per plank family, a few
//      hundred bytes of matrix writes per frame, no allocations),
//   2. the merged rope geometry (per-vertex offsets written straight into the
//      position attribute, so there are no geometry rebuilds),
//   3. sample(x, z), which the player camera reads to ride the deck: lift is
//      relative to BRIDGE.deckY (sag + wind), roll is in radians.
//
// The module owns no lights and no audio and does not touch shared materials,
// so the root can add it to the scene as-is. Its group sits in world
// coordinates with no offset.

import * as THREE from 'three';
import { DECK, CABIN_LIFT } from './layout.js';
import { attachColor, box, cylinder, merge, GeometryBag } from './materials.js';
import { clamp, lerp, mulberry32, randRange, TAU } from '../util/math.js';

// ---------------------------------------------------------------------------
// geometry contract (world space)
// ---------------------------------------------------------------------------

export const BRIDGE = {
  startX: 4.85,
  endX: 15.2,
  z: 3.0,
  width: 1.35,
  deckY: DECK.topY + CABIN_LIFT,
};

const START_X = BRIDGE.startX;
const END_X = BRIDGE.endX;
const SPAN = END_X - START_X;
const Z0 = BRIDGE.z;
const DECK_Y = BRIDGE.deckY;
const HALF_W = BRIDGE.width * 0.5;

// Static sag. The walking surface reaches deckY at both ends and hangs SAG
// below it at midspan. The catenary parameter makes the bottom of the belly a
// little flatter than a parabola, which is what a loaded rope actually does.
const SAG = 0.22;
const CAT_K = 0.85;
const CAT_DEN = Math.cosh(CAT_K) - 1;

// Handrail / side lines.
const HAND_END = 1.12; // rope height above deckY at the end posts
const HAND_SAG = 0.57; // extra drop at midspan
const RAIL_Z = HALF_W + 0.075; // handrail / net plane, 0.75 m off centre
const LOAD_Z = 0.5; // the two load ropes the planks are lashed to
const LOWER_DROP = 0.17; // lower side line, below the walking surface

// The visible plank run starts just past the deck edge (the deck is 0.16 m
// thick and ends at x = 5.4) and stops at the lip of the rock landing.
const PLANK_FROM = 5.42;
const PLANK_TO = 15.1;

// Wind field amplitudes (metres, radians) at amp = 1.
const HEAVE_AMP = 0.08;
const SWAY_AMP = 0.12;
const ROLL_AMP = 0.038;

const TMP_COLOR = new THREE.Color();
const TMP_VEC = new THREE.Vector3();

// ---------------------------------------------------------------------------
// the sag and the wind field
// ---------------------------------------------------------------------------

/** 0 at the end posts, 1 at midspan. */
function sagNorm(t) {
  return 1 - (Math.cosh(CAT_K * (2 * t - 1)) - 1) / CAT_DEN;
}

/** World Y of the walking surface at t (0 = deck side, 1 = rock side). */
function surfaceY(t) {
  return DECK_Y - SAG * sagNorm(t);
}

/** dy/dx of the walking surface at t. */
function surfaceSlope(t) {
  return (SAG * 2 * CAT_K * Math.sinh(CAT_K * (2 * t - 1))) / (CAT_DEN * SPAN);
}

/** Bridge parameter t for a world x, clamped so the anchors never move. */
function tAt(x) {
  return clamp((x - START_X) / SPAN, 0, 1);
}

/** World x for a bridge parameter. */
function xAt(t) {
  return START_X + t * SPAN;
}

const FIELD = { heave: 0, sway: 0, roll: 0 };

/**
 * Evaluate the bridge wind field. Writes into `out` so the animation loop can
 * call it hundreds of times per frame without allocating.
 *
 * m1 = sin(PI t) is the first mode (both ends fixed); m2 is a small travelling
 * second mode that keeps the two halves from breathing in lockstep.
 */
function evalField(t, time, wind, out) {
  const w = wind < 0 ? 0 : wind > 1.4 ? 1.4 : wind;
  const gust = 0.86 + 0.14 * Math.sin(time * 0.19 + 1.1);
  const amp = (0.45 + 0.55 * w) * gust;
  const m1 = Math.sin(Math.PI * t);
  const m2 = Math.sin(TAU * t) * 0.22;

  out.heave = HEAVE_AMP * amp * (m1 * Math.sin(time * 0.73 + 0.4) + m2 * 0.6 * Math.sin(time * 1.31 + 2.2));
  out.sway = SWAY_AMP * amp * (m1 * Math.sin(time * 0.41 + 1.7) + m2 * 0.55 * Math.sin(time * 0.97 + 0.3));
  out.roll = ROLL_AMP * amp * (m1 * Math.sin(time * 0.53 + 0.9) + m2 * 0.55 * Math.sin(time * 1.19 + 2.7));
  return out;
}

// ---------------------------------------------------------------------------
// rope builder: one merged geometry, cheap per-vertex animation
// ---------------------------------------------------------------------------

/**
 * Accumulates tapered tubes (rope segments) into a single indexed geometry and
 * remembers, per vertex, which spine sample it belongs to and its offset from
 * that sample. Updating a frame is then: move each spine sample by the wind
 * field, then copy `sample + offset` into the position attribute. Radial
 * normals are baked at rest, which is fine for the few centimetres of motion
 * a rope sees here.
 */
class RopeBuilder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.index = [];
    this.vertexSample = [];
    this.vertexOffset = [];
    this.sample = [];
    this._tan = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._bin = new THREE.Vector3();
    this._nor = new THREE.Vector3();
  }

  /**
   * @param {Array<{x:number,y:number,z:number,t:number}>} points spine
   * @param {number} radius
   * @param {number} radialSegments
   */
  addTube(points, radius, radialSegments = 6) {
    const n = points.length;
    if (n < 2) return;
    const baseSample = this.sample.length;
    const baseVertex = this.pos.length / 3;
    let run = 0;
    let prev = points[0];

    for (let i = 0; i < n; i++) {
      const p = points[i];
      const a = points[i === 0 ? 0 : i - 1];
      const b = points[i === n - 1 ? n - 1 : i + 1];
      this._tan.set(b.x - a.x, b.y - a.y, b.z - a.z);
      if (this._tan.lengthSq() < 1e-10) this._tan.set(1, 0, 0);
      this._tan.normalize();
      this._up.set(0, 1, 0);
      if (Math.abs(this._tan.y) > 0.94) this._up.set(1, 0, 0);
      this._bin.crossVectors(this._tan, this._up).normalize();
      this._nor.crossVectors(this._bin, this._tan).normalize();

      if (i > 0) run += Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
      prev = p;

      this.sample.push({
        x: p.x,
        y: p.y,
        z: p.z,
        t: p.t,
        h: p.y - surfaceY(p.t),
        u: p.z - Z0,
      });

      for (let k = 0; k < radialSegments; k++) {
        const ang = (k / radialSegments) * TAU;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const ox = this._nor.x * ca + this._bin.x * sa;
        const oy = this._nor.y * ca + this._bin.y * sa;
        const oz = this._nor.z * ca + this._bin.z * sa;
        const vx = ox * radius;
        const vy = oy * radius;
        const vz = oz * radius;
        this.pos.push(p.x + vx, p.y + vy, p.z + vz);
        this.nor.push(ox, oy, oz);
        this.uv.push(k / radialSegments, run * 0.8);
        this.vertexSample.push(baseSample + i);
        this.vertexOffset.push(vx, vy, vz);
      }
    }

    for (let i = 0; i < n - 1; i++) {
      for (let k = 0; k < radialSegments; k++) {
        const a = baseVertex + i * radialSegments + k;
        const b = baseVertex + i * radialSegments + ((k + 1) % radialSegments);
        const c = a + radialSegments;
        const d = b + radialSegments;
        this.index.push(a, b, c, b, d, c);
      }
    }
  }

  /** Bake the accumulated tubes into a geometry with a live post attribute. */
  createGeometry() {
    const geometry = new THREE.BufferGeometry();
    const position = new Float32Array(this.pos);
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();

    const count = this.sample.length;
    this._sampleRest = new Float32Array(count * 3);
    this._sampleT = new Float32Array(count);
    this._sampleH = new Float32Array(count);
    this._sampleU = new Float32Array(count);
    this._sampleLive = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const s = this.sample[i];
      this._sampleRest[i * 3] = s.x;
      this._sampleRest[i * 3 + 1] = s.y;
      this._sampleRest[i * 3 + 2] = s.z;
      this._sampleT[i] = s.t;
      this._sampleH[i] = s.h;
      this._sampleU[i] = s.u;
    }
    this._vertexSample = Uint16Array.from(this.vertexSample);
    this._vertexOffset = new Float32Array(this.vertexOffset);
    this._position = position;
    this._geometry = geometry;

    // Rope tubes are baked at rest; move them onto the field once so the first
    // rendered frame already agrees with what sample() reports.
    this.update(0, 0.7);

    // Free the build-time arrays; only the typed arrays are used from here.
    this.sample = null;
    this.pos = null;
    this.nor = null;
    this.uv = null;
    this.index = null;
    this.vertexSample = null;
    this.vertexOffset = null;
    return geometry;
  }

  update(time, wind) {
    const rest = this._sampleRest;
    const live = this._sampleLive;
    const count = this._sampleT.length;
    for (let i = 0; i < count; i++) {
      evalField(this._sampleT[i], time, wind, FIELD);
      const roll = FIELD.roll;
      const c = Math.cos(roll);
      const s = Math.sin(roll);
      const h = this._sampleH[i];
      const u = this._sampleU[i];
      live[i * 3] = rest[i * 3];
      live[i * 3 + 1] = rest[i * 3 + 1] + FIELD.heave + (h * (c - 1) - u * s);
      live[i * 3 + 2] = rest[i * 3 + 2] + FIELD.sway + (h * s + u * (c - 1));
    }

    const vSample = this._vertexSample;
    const vOffset = this._vertexOffset;
    const pos = this._position;
    for (let v = 0; v < vSample.length; v++) {
      const si = vSample[v] * 3;
      const oi = v * 3;
      pos[oi] = live[si] + vOffset[oi];
      pos[oi + 1] = live[si + 1] + vOffset[oi + 1];
      pos[oi + 2] = live[si + 2] + vOffset[oi + 2];
    }
    this._geometry.attributes.position.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// ropework
// ---------------------------------------------------------------------------

function samplePoint(x, y, z) {
  return { x, y, z, t: tAt(x) };
}

function handrailY(t) {
  return DECK_Y + HAND_END - HAND_SAG * sagNorm(t);
}

function lowerY(t) {
  return surfaceY(t) - LOWER_DROP;
}

function loadY(t) {
  return surfaceY(t) - 0.077;
}

/**
 * Two load ropes, two handrails, two lower side lines, the net between them and
 * a couple of loose tails. Everything shares the sag and the wind field.
 */
function buildRopeWork(ropes) {
  // --- the two load ropes the planks are tied to -------------------------
  for (const side of [-1, 1]) {
    const z = Z0 + side * LOAD_Z;
    const points = [];
    // The near end dives under the deck edge and is tied to the deck frame,
    // out of sight. Kept below the underside of the deck planks.
    points.push(samplePoint(PLANK_FROM - 0.55, DECK_Y - 0.30, z));
    points.push(samplePoint(PLANK_FROM - 0.24, DECK_Y - 0.17, z));
    points.push(samplePoint(PLANK_FROM - 0.06, DECK_Y - 0.085, z));
    const segments = 40;
    for (let i = 0; i <= segments; i++) {
      const x = lerp(PLANK_FROM, PLANK_TO, i / segments);
      points.push(samplePoint(x, loadY(tAt(x)), z));
    }
    // The far end comes up over the rock landing and is lashed under the
    // anchor log at the ledge lip.
    points.push(samplePoint(END_X + 0.07, DECK_Y - 0.045, z));
    points.push(samplePoint(END_X + 0.16, DECK_Y - 0.005, z));
    ropes.addTube(points, 0.048, 6);
  }

  // --- handrails ----------------------------------------------------------
  for (const side of [-1, 1]) {
    const z = Z0 + side * RAIL_Z;
    const points = [];
    const segments = 36;
    for (let i = 0; i <= segments; i++) {
      const x = lerp(START_X - 0.05, END_X + 0.10, i / segments);
      const t = tAt(x);
      points.push(samplePoint(x, handrailY(t), z));
    }
    ropes.addTube(points, 0.042, 6);
  }

  // --- lower side lines ---------------------------------------------------
  for (const side of [-1, 1]) {
    const z = Z0 + side * RAIL_Z;
    const points = [];
    const segments = 28;
    for (let i = 0; i <= segments; i++) {
      const x = lerp(PLANK_FROM - 0.02, PLANK_TO, i / segments);
      const t = tAt(x);
      points.push(samplePoint(x, lowerY(t), z));
    }
    ropes.addTube(points, 0.032, 5);
  }

  // --- the side net: verticals plus crossed diagonals ---------------------
  const verticals = 9;
  const steps = verticals + 1;
  const nodeX = [];
  for (let k = 0; k <= steps; k++) {
    nodeX.push(lerp(PLANK_FROM - 0.02, PLANK_TO, k / steps));
  }

  for (const side of [-1, 1]) {
    const z = Z0 + side * RAIL_Z;
    const tops = [];
    const bots = [];
    for (let k = 0; k <= steps; k++) {
      const x = nodeX[k];
      const t = tAt(x);
      tops.push({ x, y: handrailY(t) });
      bots.push({ x, y: lowerY(t) });
    }

    // Verticals, with a slack little bow outboard and a drift in length so
    // they do not read as a grid.
    for (let k = 1; k < steps; k++) {
      const x = nodeX[k];
      const top = tops[k];
      const bot = bots[k];
      const midX = x + Math.sin(k * 2.3) * 0.03;
      const midY = (top.y + bot.y) * 0.5 - 0.02;
      ropes.addTube(
        [samplePoint(x, top.y, z), samplePoint(midX, midY, z + side * 0.022), samplePoint(x, bot.y, z)],
        0.012,
        4
      );
    }

    // Diagonals: two per bay, each with a little slack.
    for (let k = 0; k < steps; k++) {
      const pairs = [
        [tops[k], bots[k + 1], 1],
        [bots[k], tops[k + 1], -1],
      ];
      for (let p = 0; p < 2; p++) {
        const from = pairs[p][0];
        const to = pairs[p][1];
        const bias = pairs[p][2];
        const points = [];
        const segments = 4;
        for (let i = 0; i <= segments; i++) {
          const f = i / segments;
          const x = lerp(from.x, to.x, f);
          const bow = Math.sin(f * Math.PI);
          points.push(
            samplePoint(
              x,
              lerp(from.y, to.y, f) - bow * (0.014 + 0.008 * Math.sin(k * 1.7 + p)),
              z + side * bow * 0.026 * bias
            )
          );
        }
        ropes.addTube(points, 0.0105, 4);
      }
    }
  }

  // --- loose tails hanging off the handrails ------------------------------
  const tails = [
    { t: 0.38, side: 1, drop: 0.55 },
    { t: 0.64, side: -1, drop: 0.42 },
    { t: 0.83, side: 1, drop: 0.3 },
  ];
  for (const tail of tails) {
    const t = tail.t;
    const x = xAt(t);
    const z = Z0 + tail.side * RAIL_Z;
    const points = [];
    const segments = 5;
    for (let i = 0; i <= segments; i++) {
      const f = i / segments;
      points.push(
        samplePoint(
          x + f * 0.09 * Math.sin(t * 9.0 + 1.3),
          handrailY(t) - tail.drop * f - 0.02 * f * f,
          z + tail.side * (0.02 + 0.035 * f * f)
        )
      );
    }
    ropes.addTube(points, 0.019, 4);
  }
}

// ---------------------------------------------------------------------------
// timber: crooked end posts and lashings
// ---------------------------------------------------------------------------

/** A cylinder between two world points (build time only). */
function strutGeo(a, b, radius, color, variation = 0.04, segments = 5) {
  TMP_VEC.subVectors(b, a);
  const length = TMP_VEC.length();
  if (length < 1e-5) return null;
  const geometry = new THREE.CylinderGeometry(radius, radius * 1.08, length, segments);
  attachColor(geometry, color, variation);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), TMP_VEC.clone().normalize());
  geometry.applyQuaternion(q);
  geometry.translate((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5);
  return geometry;
}

/** A rope wrap ring; `axis` 'y' wraps a vertical post, 'z' a crossbeam. */
function wrapGeo(radius, tube, x, y, z, axis, color = '#8d7b5c', variation = 0.06, euler = null) {
  const geometry = new THREE.TorusGeometry(radius, tube, 4, 10);
  attachColor(geometry, color, variation);
  if (axis === 'y') geometry.rotateX(Math.PI / 2);
  if (euler) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(euler));
  geometry.translate(x, y, z);
  return geometry;
}

/**
 * One crooked end post plus the rope lashings that actually hug its taper.
 * Returns a function that maps a world height to the point on the post axis, so
 * knots, stubs and knobs can all sit on the leaning pole instead of floating
 * beside it.
 */
function addEndPost(bag, x, z, height, tiltX, tiltZ, tone) {
  const rTop = 0.054;
  const rBottom = 0.09;
  const centerY = DECK_Y + height * 0.5 - 0.02;
  bag.add('timberDark', cylinder(rTop, rBottom, height, 7, x, centerY, z, tiltX, 0, tiltZ, tone, 0.08));

  const euler = new THREE.Euler(tiltX, 0, tiltZ, 'YXZ');
  const dir = new THREE.Vector3(0, 1, 0).applyEuler(euler);
  const axisAt = (yWorld, out = new THREE.Vector3()) =>
    out.set(x + dir.x * (yWorld - centerY), yWorld, z + dir.z * (yWorld - centerY));

  const wrapAt = (yWorld, tube, color) => {
    const local = yWorld - centerY;
    const radius = rBottom + (rTop - rBottom) * (local / height + 0.5);
    const p = axisAt(yWorld, new THREE.Vector3());
    // Ring centre sits one tube radius off the pole so the rope lies on the
    // surface instead of being buried in it.
    bag.add('rope', wrapGeo(radius + tube + 0.002, tube, p.x, p.y, p.z, 'y', color, 0.05, euler));
  };
  wrapAt(DECK_Y + 0.3, 0.017, '#93805f');
  wrapAt(DECK_Y + 0.362, 0.014, '#8a7857');
  // The handrail rope ties off here, so this is the heaviest lashing.
  wrapAt(DECK_Y + 1.08, 0.021, '#93805f');
  wrapAt(DECK_Y + 1.13, 0.017, '#8a7857');
  wrapAt(DECK_Y + 1.185, 0.012, '#7f6e4f');

  // Wrapped top knob, sitting on the leaning axis.
  const knob = axisAt(DECK_Y + height + 0.035, new THREE.Vector3());
  bag.add('timberDark', cylinder(0.028, 0.05, 0.17, 6, knob.x, knob.y, knob.z, tiltX, 0, tiltZ, '#7d6b54', 0.06));

  return axisAt;
}

function buildEndFrame(bag, near) {
  const px = near ? START_X - 0.02 : END_X + 0.06;
  // Posts stand just outboard of the handrail line (0.75) so the rail rope
  // passes against them; the walkway itself stays clear between them.
  const postZ = [Z0 - 0.79, Z0 + 0.79];
  const heights = near ? [1.42, 1.34] : [1.37, 1.46];
  const postX = [px - 0.02, px + 0.02];
  const axes = [];

  for (let i = 0; i < 2; i++) {
    const z = postZ[i];
    const tiltX = i === 0 ? 0.028 : -0.022;
    const tiltZ = i === 0 ? 0.032 : -0.046;
    axes.push(addEndPost(bag, postX[i], z, heights[i], tiltX, tiltZ, i === 0 ? '#8a7a63' : '#847358'));

    // A split, splintered foot block lashed to the post base.
    bag.add('timberDark', box(0.2, 0.15, 0.2, postX[i], DECK_Y + 0.055, z, 0.04, i * 0.3, 0.03, '#77674f', 0.08));

    // A short branch stub, one per post, growing off the pole.
    const from = axes[i](DECK_Y + heights[i] - 0.34, new THREE.Vector3());
    const to = new THREE.Vector3(
      from.x + (i === 0 ? -0.26 : 0.22),
      from.y + (i === 0 ? 0.1 : 0.06),
      from.z + (i === 0 ? -0.1 : 0.08)
    );
    bag.add('timberDark', strutGeo(from, to, 0.026, '#6f6049', 0.06, 5));

    // Knot ball where the handrail / net lines come in, tucked against the pole.
    const knot = axes[i](DECK_Y + 1.06, new THREE.Vector3());
    bag.add('rope', cylinder(0.052, 0.034, 0.2, 5, knot.x, knot.y, knot.z, 0.3, i * 0.6, 0.4, '#8d7a58', 0.05));

    // Diagonal braces anchored BACK onto the solid cabin deck (near) or refuge rock ledge (far) — never over the ocean gap!
    const braceX = near ? px - 0.44 : px + 0.44;
    const braceTop = axes[i](DECK_Y + heights[i] - 0.14, new THREE.Vector3());
    bag.add(
      'timberDark',
      strutGeo(
        braceTop,
        new THREE.Vector3(braceX, DECK_Y + 0.03, postZ[i] + (i === 0 ? -0.14 : 0.14)),
        0.034,
        '#7b6a53',
        0.06,
        5
      )
    );
  }

  if (near) {
    // A rope tail hanging off the deck-side post, drooping over the deck.
    for (let i = 0; i < 2; i++) {
      const p = axes[1](DECK_Y + 1.05 - i * 0.1, new THREE.Vector3());
      const a = new THREE.Vector3(p.x, p.y, p.z - 0.02);
      const b = new THREE.Vector3(p.x - 0.05, p.y - 0.3, p.z - 0.02);
      const c = new THREE.Vector3(p.x - 0.1, p.y - 0.52, p.z + 0.02);
      bag.add('rope', strutGeo(a, b, 0.017, '#877553', 0.05, 4));
      bag.add('rope', strutGeo(b, c, 0.013, '#7f6e4f', 0.05, 4));
    }
  } else {
    // Snug spare line knotted tightly round the rock-side post.
    for (let i = 0; i < 2; i++) {
      const p = axes[0](DECK_Y + 0.72 - i * 0.10, new THREE.Vector3());
      bag.add('rope', wrapGeo(0.072 + i * 0.006, 0.014, p.x, p.y, p.z, 'y', '#8b7856', 0.05));
    }
  }
}

function buildTiedDetails(bag) {
  // Anchor log on the rock landing at the far end: the load ropes are tied
  // under it, and two heavy wraps show it.
  bag.add('timberDark', cylinder(0.076, 0.082, 1.86, 7, END_X + 0.16, DECK_Y + 0.055, Z0, Math.PI / 2, 0, 0, '#7f6e57', 0.06));
  bag.add('rope', wrapGeo(0.104, 0.022, END_X + 0.16, DECK_Y + 0.055, Z0 - 0.5, 'z', '#8d7a58', 0.05));
  bag.add('rope', wrapGeo(0.104, 0.022, END_X + 0.16, DECK_Y + 0.055, Z0 + 0.5, 'z', '#8d7a58', 0.05));
  bag.add('rope', wrapGeo(0.101, 0.019, END_X + 0.16, DECK_Y + 0.055, Z0 - 0.92, 'z', '#857151', 0.05));
  bag.add('rope', wrapGeo(0.101, 0.019, END_X + 0.16, DECK_Y + 0.055, Z0 + 0.92, 'z', '#857151', 0.05));

  // Sill under the deck edge on the cabin side. Keeps the bridge from looking
  // pasted onto the deck: the ropes visibly pass under this beam.
  bag.add('timberDark', box(0.16, 0.1, 1.72, 5.38, DECK_Y - 0.15, Z0, 0, 0.03, 0.02, '#7a6a53', 0.06));
  bag.add('rope', wrapGeo(0.11, 0.016, 5.38, DECK_Y - 0.15, Z0 - 0.55, 'z', '#877553'));
  bag.add('rope', wrapGeo(0.11, 0.016, 5.38, DECK_Y - 0.15, Z0 + 0.55, 'z', '#877553'));

  // A coil of spare rope dropped by the deck-side post, because someone always
  // leaves rope lying around at the end of a bridge.
  const coil = { x: 4.62, y: DECK_Y + 0.045, z: 2.42 };
  for (let i = 0; i < 3; i++) {
    const geometry = new THREE.TorusGeometry(0.2 - i * 0.025, 0.026, 4, 12);
    attachColor(geometry, i === 1 ? '#8e7c5b' : '#7f6e51', 0.05);
    geometry.rotateX(Math.PI / 2);
    geometry.rotateZ(i * 0.6);
    geometry.translate(coil.x + i * 0.012, coil.y + i * 0.042, coil.z + i * 0.02);
    bag.add('rope', geometry);
  }
  bag.add('rope', cylinder(0.024, 0.02, 0.5, 5, coil.x + 0.16, coil.y + 0.1, coil.z + 0.06, 0.5, 0.4, 1.15, '#8a7857', 0.05));
}

// ---------------------------------------------------------------------------
// planks
// ---------------------------------------------------------------------------

const WOOD_TONES = [
  [0.9, 0.88, 0.81], // bleached bone driftwood
  [0.72, 0.69, 0.62], // grey, long in the weather
  [0.98, 0.88, 0.71], // warm cut end
  [0.58, 0.55, 0.5], // dark, soaked through
  [0.84, 0.8, 0.72],
  [0.76, 0.68, 0.56],
];

const BAMBOO_TONES = [
  [0.88, 0.85, 0.66],
  [0.74, 0.72, 0.54],
  [0.62, 0.61, 0.47],
];

/**
 * Lay out an uneven run of cross planks. Gaps, widths, thicknesses, lengths,
 * lateral offsets, roll and yaw are all jittered from a fixed seed so the
 * bridge looks the same every load but nothing lines up.
 */
function makePlankLayout() {
  const rng = mulberry32(0x5b1d9c);
  const wood = [];
  const bamboo = [];
  let cursor = PLANK_FROM;

  while (cursor < PLANK_TO - 0.03) {
    const isBamboo = rng() < 0.24;
    // Uneven widths: a real deck of offcuts, not a planked walkway. The run is
    // closed flush against the rock lip so there is no hole at the landing.
    let width = isBamboo ? randRange(rng, 0.085, 0.16) : randRange(rng, 0.1, 0.225);
    if (cursor + width > PLANK_TO) width = PLANK_TO - cursor;
    if (width < 0.055) break;
    const cx = cursor + width * 0.5;

    const length = randRange(rng, 1.12, 1.52);
    const sy = isBamboo ? randRange(rng, 0.86, 1.1) : randRange(rng, 0.78, 1.46);
    const entry = {
      x: cx,
      t: tAt(cx),
      sx: isBamboo ? randRange(rng, 0.88, 1.1) : width / 0.19,
      sy,
      sz: length / (isBamboo ? 1.32 : 1.34),
      halfH: (isBamboo ? 0.047 : 0.0225) * sy,
      // Each plank is dropped in by hand: it sits a little off centre, a little
      // skewed, and a little out of level.
      lat: randRange(rng, -0.05, 0.05),
      drop: randRange(rng, -0.012, 0.016),
      roll: randRange(rng, -0.05, 0.05),
      yaw: randRange(rng, -0.09, 0.09),
      phase: rng() * TAU,
      tone: rng(),
      shade: randRange(rng, 0.66, 1.14),
      flutter: randRange(rng, 0.7, 1.3),
    };
    if (isBamboo) bamboo.push(entry);
    else wood.push(entry);

    cursor += width + randRange(rng, 0.012, 0.115);
  }

  return { wood, bamboo };
}

function plankGeometryWood() {
  // One driftwood plank: the grain runs across the bridge (along local +Z),
  // which is where the wood texture's length axis lands after the helper's
  // world-metre UV remap.
  return box(0.19, 0.045, 1.34, 0, 0, 0, 0, 0, 0, '#ffffff', 0);
}

function plankGeometryBamboo() {
  const parts = [
    cylinder(0.047, 0.051, 1.32, 7, 0, 0, 0, Math.PI / 2, 0, 0, '#ffffff', 0),
  ];
  for (const dz of [-0.38, 0.1, 0.45]) {
    const node = new THREE.TorusGeometry(0.0505, 0.006, 3, 7);
    attachColor(node, '#ffffff', 0);
    node.translate(0, 0, dz);
    parts.push(node);
  }
  return merge(parts);
}

/** Two rope rings per plank, at the load ropes; baked into one instance mesh. */
function lashingGeometry(zOffset, radius) {
  const parts = [];
  for (const dz of [-zOffset, zOffset]) {
    const ring = new THREE.TorusGeometry(radius, 0.011, 3, 8);
    attachColor(ring, '#9a8767', 0);
    ring.rotateY(Math.PI / 2);
    ring.translate(0, -0.03, dz);
    parts.push(ring);
  }
  return merge(parts);
}

function makeInstanced(geometry, material, count, name) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.name = name;
  return mesh;
}

// ---------------------------------------------------------------------------
// module factory
// ---------------------------------------------------------------------------

export function createBridge(materials, textureBundle) {
  // `textureBundle` is accepted for symmetry with the other builders; the
  // bridge deliberately reuses the cabin's shared timber/rope/fabric materials
  // so it costs no extra shader programs. Nothing here writes to them.
  void textureBundle;

  const group = new THREE.Group();
  group.name = 'rope-bridge';

  // --- crooked end frames -------------------------------------------------
  const timber = new GeometryBag();
  buildEndFrame(timber, true);
  buildEndFrame(timber, false);
  buildTiedDetails(timber);
  const frameGroup = new THREE.Group();
  frameGroup.name = 'bridge-frames';
  timber.build(materials, frameGroup, { cast: true, receive: true });
  group.add(frameGroup);

  // --- animated ropework --------------------------------------------------
  const ropes = new RopeBuilder();
  buildRopeWork(ropes);
  const ropeGeometry = ropes.createGeometry();
  const ropeMesh = new THREE.Mesh(ropeGeometry, materials.rope);
  ropeMesh.name = 'bridge-ropes';
  ropeMesh.castShadow = true;
  ropeMesh.receiveShadow = true;
  ropeMesh.frustumCulled = false;
  group.add(ropeMesh);

  // --- planks -------------------------------------------------------------
  const layout = makePlankLayout();
  const woodMesh = makeInstanced(plankGeometryWood(), materials.timber, layout.wood.length, 'bridge-planks');
  const woodLash = makeInstanced(lashingGeometry(0.5, 0.075), materials.rope, layout.wood.length, 'bridge-plank-lashings');
  const bambooMesh = makeInstanced(plankGeometryBamboo(), materials.timber, layout.bamboo.length, 'bridge-bamboo');
  const bambooLash = makeInstanced(lashingGeometry(0.46, 0.063), materials.rope, layout.bamboo.length, 'bridge-bamboo-lashings');
  group.add(woodMesh, woodLash, bambooMesh, bambooLash);

  const tint = (tone, shade, palette) => {
    const idx = Math.min(palette.length - 1, Math.floor(tone * palette.length));
    const base = palette[idx];
    return TMP_COLOR.setRGB(base[0] * shade, base[1] * shade, base[2] * shade);
  };
  const colorPlanks = (mesh, list, palette) => {
    for (let i = 0; i < list.length; i++) {
      mesh.setColorAt(i, tint(list[i].tone, list[i].shade, palette));
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  colorPlanks(woodMesh, layout.wood, WOOD_TONES);
  colorPlanks(bambooMesh, layout.bamboo, BAMBOO_TONES);

  // --- tattered cloth ties on the handrail --------------------------------
  // A torn strip of cloth: straight at the rail, ragged at the bottom. The
  // strip hangs facing along the bridge, so it catches the wind sideways.
  const clothGeometry = (() => {
    const w = 0.115;
    const h = 0.32;
    const vertices = [
      0, 0, -w * 0.5, // 0 top left
      0, 0, w * 0.5, // 1 top right
      0, -h * 0.62, -w * 0.46, // 2
      0, -h * 0.6, w * 0.47, // 3
      0, -h, -w * 0.4, // 4
      0, -h * 0.82, w * 0.08, // 5
      0, -h * 0.97, w * 0.34, // 6
    ];
    const uv = [];
    for (let i = 0; i < vertices.length; i += 3) {
      uv.push(vertices[i + 2] / w + 0.5, -vertices[i + 1] / h);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 5, 2, 5, 4, 3, 6, 5]);
    geometry.computeVertexNormals();
    return geometry;
  })();
  const clothMaterial = materials.fabricDark.clone();
  clothMaterial.color.set('#8a6a51');
  const cloth = makeInstanced(clothGeometry, clothMaterial, 8, 'bridge-cloth-ties');
  cloth.castShadow = false;
  const clothTies = [];
  const clothT = [0.11, 0.24, 0.36, 0.47, 0.58, 0.69, 0.79, 0.9];
  const clothRng = mulberry32(0xc10b);
  for (let i = 0; i < clothT.length; i++) {
    const t = clothT[i];
    clothTies.push({
      x: xAt(t),
      t,
      side: i % 2 === 0 ? -1 : 1,
      phase: i * 1.7 + 0.4,
      yaw: (i % 2 === 0 ? -1 : 1) * (0.35 + (i % 3) * 0.22),
      width: randRange(clothRng, 0.8, 1.25),
      height: randRange(clothRng, 0.75, 1.3),
    });
  }
  group.add(cloth);

  // -------------------------------------------------------------------------
  // animation
  // -------------------------------------------------------------------------

  const state = { time: 0, wind: 0.7, rain: 0.8 };
  const dummy = new THREE.Object3D();

  const writePlankMatrices = (mesh, lashMesh, list, time, wind) => {
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      evalField(p.t, time, wind, FIELD);
      const amp = 0.45 + 0.55 * Math.min(Math.max(wind, 0), 1.4);
      const flutter = Math.sin(time * 2.1 + p.phase) * 0.006 * amp * p.flutter;
      const jitterRoll = Math.sin(time * 2.9 + p.phase * 1.7) * 0.01 * amp;
      dummy.position.set(
        p.x,
        surfaceY(p.t) - p.halfH + p.drop + FIELD.heave - p.lat * Math.sin(FIELD.roll) + flutter,
        Z0 + p.lat + FIELD.sway
      );
      dummy.rotation.set(FIELD.roll + p.roll + jitterRoll, p.yaw, Math.atan(surfaceSlope(p.t)), 'XYZ');
      dummy.scale.set(p.sx, p.sy, p.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      lashMesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    lashMesh.instanceMatrix.needsUpdate = true;
  };

  const writeClothMatrices = (time, wind) => {
    const amp = 0.3 + 0.7 * Math.min(Math.max(wind, 0), 1.4);
    for (let i = 0; i < clothTies.length; i++) {
      const c = clothTies[i];
      const swing = Math.sin(time * 3.1 + c.phase) * 0.34 * amp + Math.sin(time * 7.9 + c.phase * 2.1) * 0.07 * amp;
      const twist = Math.sin(time * 1.7 + c.phase) * 0.26 * amp;
      dummy.position.set(
        c.x + Math.sin(time * 1.1 + c.phase) * 0.02,
        handrailY(c.t) - 0.015,
        Z0 + c.side * (RAIL_Z + 0.035)
      );
      dummy.rotation.set(swing, c.yaw + twist, Math.sin(time * 2.4 + c.phase) * 0.22 * amp, 'XYZ');
      dummy.scale.set(1, c.height, c.width);
      dummy.updateMatrix();
      cloth.setMatrixAt(i, dummy.matrix);
    }
    cloth.instanceMatrix.needsUpdate = true;
  };

  const syncMotion = (time, wind) => {
    ropes.update(time, wind);
    writePlankMatrices(woodMesh, woodLash, layout.wood, time, wind);
    writePlankMatrices(bambooMesh, bambooLash, layout.bamboo, time, wind);
    writeClothMatrices(time, wind);
  };

  /**
   * @param {number} dt seconds since the last call
   * @param {{time?:number, wind?:number, rain?:number}} options
   */
  const update = (dt, options = {}) => {
    const { time, wind = 0.7, rain = 0.8 } = options;
    if (time !== undefined) state.time = time;
    else state.time += dt || 0;
    state.wind = wind;
    state.rain = rain;
    syncMotion(state.time, wind);
  };

  /**
   * Walking-surface query for the player camera.
   *
   * `lift` is metres relative to BRIDGE.deckY (the sag plus the wind heave,
   * plus the small extra rise/fall of the point you are standing on when the
   * bridge rolls), so world surface Y = BRIDGE.deckY + lift.
   * `roll` is radians about the bridge axis; apply it to the camera roll.
   * `amount` is progress along the bridge, 0 at the deck end and 1 at the rock
   * end. `fade` is the companion value to use when the lift and roll are applied
   * with a weight: it is 1 out on the span and ramps to 0 over the last half
   * metre at each end, so the player's eye settles onto the bridge instead of
   * popping. The returned object is fresh each call, so it can be stored.
   */
  const sample = (x, z) => {
    const raw = (x - START_X) / SPAN;
    const t = clamp(raw, 0, 1);
    const u = z - Z0;
    const on = x >= START_X - 0.12 && x <= END_X + 0.06 && Math.abs(u) <= HALF_W + 0.18;
    evalField(t, state.time, state.wind, FIELD);
    const fadeIn = clamp((x - (START_X - 0.12)) / 0.55, 0, 1);
    const fadeOut = clamp((END_X + 0.06 - x) / 0.55, 0, 1);
    return {
      on,
      amount: t,
      fade: on ? Math.min(fadeIn, fadeOut) : 0,
      lift: -SAG * sagNorm(t) + FIELD.heave - u * Math.sin(FIELD.roll),
      roll: FIELD.roll,
    };
  };

  const dispose = () => {
    group.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
    });
    clothMaterial.dispose();
  };

  // Put the first frame on the same state sample() will report.
  syncMotion(state.time, state.wind);

  return {
    group,
    update,
    sample,
    // Integration extras (the contract above is unchanged).
    length: SPAN,
    halfWidth: HALF_W,
    walkFrom: START_X,
    walkTo: END_X,
    plankStartX: PLANK_FROM,
    plankEndX: PLANK_TO,
    deckTopY: DECK_Y,
    /** Height of the walking surface (world Y) at a world x, sag only. */
    surfaceAt: (x) => surfaceY(tAt(x)),
    dispose,
  };
}
