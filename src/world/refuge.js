// ---------------------------------------------------------------------------
// Natural boulder refuge
// ---------------------------------------------------------------------------
// A second, older camp on the seaward flank of the great storm boulder east of
// the cabin. Everything here was gathered over years rather than built: drift
// wood, split bamboo, banana-leaf thatch, woven palm, hides, clay and rope.
// There is no metal, no glass, no milled timber.
//
// The whole module is authored directly in WORLD coordinates. The walkable
// ledge is the main deck plane, DECK.topY + CABIN_LIFT (7.75 m above the sea),
// so the returned group must be added to the scene without any offset.
//
// The bridge (bridge.js) lands on the western lip of the ledge at
// x = 15.2, z = 3.0. The rectangle x 15.0..15.8, z 2.2..3.8 is kept clear.
//
// All textures are painted here into 2D canvases at boot; no external assets.

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { DECK, CABIN_LIFT, BURLAP_CANOPY, STAIRS_REFUGE_COVE, REFUGE_RAFT_COVE, refugeSandHeightAt } from './layout.js';
import { buildLantern, Steam, DripCurtain } from './porch.js';
import { mulberry32, randRange, clamp, lerp, TAU, fbm2 } from '../util/math.js';
import { box, cylinder, attachColor } from './materials.js';
import { tiled } from '../util/textures.js';

// ---------------------------------------------------------------------------
// Layout (world coordinates)
// ---------------------------------------------------------------------------

const LEDGE_Y = DECK.topY + CABIN_LIFT; // 7.75

const LEDGE = { cx: 18.3, cz: 3.3, rx: 3.4, rz: 3.0 };
const BOULDER = { x: 20.6, z: 3.2, topY: 18.2 };

// Three accessible levels plus the cave. Ground heights are exact walking
// surfaces (world Y); ramps interpolate between them.
const FLOOR_Y = DECK.topY + CABIN_LIFT + 0.075; // 7.825 bamboo shelter floor
const MID_Y = LEDGE_Y + 1.6; // 9.35 mid sitting nook / cave floor
const LANDING_MID_Y = LEDGE_Y + 2.7; // 10.45 stair landing between mid and top
const TOP_Y = LEDGE_Y + 3.55; // 11.3 exposed top terrace
const CAVE = {
  minX: 20.55,
  maxX: 22.95,
  minZ: 2.7,
  maxZ: 5.9,
  floorY: MID_Y,
  ceilingY: MID_Y + 2.2,
  mouthMinX: 21.0,
  mouthMaxX: 22.65,
};
const SOUTH_SHELF = { cx: 19.15, cz: 7.35, rx: 3.85, rz: 2.15 };

const EAVE_X = 16.18;
const EAVE_Y = LEDGE_Y + 2.52; // 10.27 鈥?clears a standing eye line from the bridge
const RIDGE_X = 20.12;
const RIDGE_Y = LEDGE_Y + 3.4; // 11.15
const ROOF_SLOPE = (RIDGE_Y - EAVE_Y) / (RIDGE_X - EAVE_X);
const SHELTER = {
  minZ: 0.16,
  maxZ: 5.85,
  floorY: LEDGE_Y + 0.075,
  westPosts: [
    [16.36, 0.56],
    [16.36, 4.92],
  ],
  midPosts: [
    [18.44, 0.34],
    [18.44, 5.18],
  ],
  eastPost: [19.96, 0.3],
};

const den = (x) => EAVE_Y + (x - EAVE_X) * ROOF_SLOPE;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const UP = new THREE.Vector3(0, 1, 0);
const _va = new THREE.Vector3();
const _vb = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _c = new THREE.Color();
const _m = new THREE.Matrix4();

function rngFor(seed) {
  return mulberry32(seed >>> 0);
}

/** Deterministic hash in [0,1). */
function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/** 2D value noise on world XZ, used for rock surfaces. */
function rockNoise(x, z, scale = 1) {
  return fbm2(x * scale + 13.7, z * scale - 4.1, 3);
}

/** A cylinder between two world points, ready for a merged batch. */
function strut(a, b, radius, color = '#ffffff', segments = 6, variation = 0.04, radiusB = null) {
  _va.subVectors(b, a);
  const len = _va.length();
  if (len < 1e-4) return null;
  const g = new THREE.CylinderGeometry(radiusB == null ? radius : radiusB, radius, len, segments, 1, false);
  attachColor(g, color, variation);
  _q.setFromUnitVectors(UP, _va.normalize());
  g.applyQuaternion(_q);
  g.translate((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5);
  return g;
}

/** A sculpted stratified coastal basalt boulder built from a welded icosahedron. */
function stoneBlob({ detail = 2, sx = 1, sy = 1, sz = 1, seed = 1, jag = 1, x = 0, y = 0, z = 0, ry = 0, rz = 0, color = '#8a8a82', moss = 0, wet = 0 }) {
  const useDetail = (sx > 2.0 || sy > 2.0 || sz > 2.0) ? Math.max(detail, 3) : detail;
  let geo = new THREE.IcosahedronGeometry(1, useDetail);
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  const pos = geo.getAttribute('position');
  const rng = rngFor(seed * 977 + 13);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const n1 = fbm2(v.x * 2.4 + seed, v.z * 2.2 - v.y * 1.8, 4);
    const n2 = Math.sin(v.x * 6.8 + seed * 2.3) * Math.sin(v.z * 5.9 - v.y * 3.1) * 0.5 + 0.5;
    const strata = Math.sin(v.y * 11.0 + n1 * 3.4 + seed) * 0.065;
    const ridge = (1 - Math.abs(Math.sin(v.x * 4.5 - v.z * 4.2 + seed))) * 0.08 * jag;
    const radial = 1 + (n1 - 0.5) * 0.60 + (n2 - 0.5) * 0.22 * jag + strata + ridge;
    pos.setXYZ(i, v.x * sx * radial, v.y * sy * radial, v.z * sz * radial);
  }
  // Weld first so the rock reads as one weathered mass instead of facets.
  const welded = mergeVertices(geo, 1e-4);
  geo.dispose();
  geo = welded;
  const wpos = geo.getAttribute('position');
  const uv = new Float32Array(wpos.count * 2);
  const col = new Float32Array(wpos.count * 3);
  const dir = new THREE.Vector3();
  for (let i = 0; i < wpos.count; i++) {
    dir.set(wpos.getX(i) / sx, wpos.getY(i) / sy, wpos.getZ(i) / sz).normalize();
    uv[i * 2] = (wpos.getX(i) + wpos.getZ(i)) * 0.24;
    uv[i * 2 + 1] = (wpos.getY(i) + wpos.getZ(i)) * 0.24;
    const n2 = Math.sin(dir.x * 6.8 + seed * 2.3) * Math.sin(dir.z * 5.9 - dir.y * 3.1) * 0.5 + 0.5;
    _c.set(color).multiplyScalar(0.86 + rng() * 0.3);
    if (moss > 0 && dir.y > 0.08 && n2 > 0.5 - moss * 0.3) _c.lerp(new THREE.Color('#4d6134'), moss * 0.8);
    if (wet > 0 && dir.y < -0.05) _c.lerp(new THREE.Color('#20262a'), wet * 0.35);
    col[i * 3] = _c.r;
    col[i * 3 + 1] = _c.g;
    col[i * 3 + 2] = _c.b;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  _e.set(0, ry, rz, 'YXZ');
  geo.applyMatrix4(_m.makeRotationFromEuler(_e));
  geo.translate(x, y, z);
  return geo;
}

// ---------------------------------------------------------------------------
// Canvas painting helpers
// ---------------------------------------------------------------------------

function makeCanvas(w, h = w) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext('2d')];
}

function rgba(hex, a) {
  const h = hex[0] === '#' ? hex.slice(1) : hex;
  const v = h.length === 3 ? h.split('').map((ch) => ch + ch).join('') : h;
  const r = parseInt(v.slice(0, 2), 16);
  const g = parseInt(v.slice(2, 4), 16);
  const b = parseInt(v.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

/** Draw a small feature at every wrapped position so the tile is seamless. */
function wrappedDraw(ctx, S, x, y, rx, ry, fn) {
  const xs = [0];
  if (x - rx < 0) xs.push(S);
  if (x + rx > S) xs.push(-S);
  const ys = [0];
  if (y - ry < 0) ys.push(S);
  if (y + ry > S) ys.push(-S);
  for (let i = 0; i < xs.length; i++) {
    for (let j = 0; j < ys.length; j++) {
      ctx.save();
      ctx.translate(xs[i], ys[j]);
      fn();
      ctx.restore();
    }
  }
}

function softBlob(ctx, S, x, y, r, hex, alpha) {
  wrappedDraw(ctx, S, x, y, r, r, () => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(hex, alpha));
    g.addColorStop(0.6, rgba(hex, alpha * 0.5));
    g.addColorStop(1, rgba(hex, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  });
}

function mottle(ctx, S, rng, count, palette, alpha, rMin, rMax) {
  for (let i = 0; i < count; i++) {
    softBlob(ctx, S, rng() * S, rng() * S, randRange(rng, rMin, rMax), palette[(rng() * palette.length) | 0], alpha);
  }
}

/** Grayscale detail (bump/roughness) derived from a painted colour tile. */
function detailFrom(colorCanvas, contrast = 1.3, brightness = 1.04, blur = 0) {
  const [canvas, ctx] = makeCanvas(colorCanvas.width, colorCanvas.height);
  ctx.filter = `grayscale(1) contrast(${contrast}) brightness(${brightness})${blur ? ` blur(${blur}px)` : ''}`;
  ctx.drawImage(colorCanvas, 0, 0);
  ctx.filter = 'none';
  return canvas;
}

// ---------------------------------------------------------------------------
// Texture tiles: banana-leaf thatch
// ---------------------------------------------------------------------------

function paintThatch() {
  const S = 512;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x71a7);
  ctx.fillStyle = '#36351e';
  ctx.fillRect(0, 0, S, S);
  mottle(ctx, S, rng, 46, ['#444326', '#514c2a', '#2e2f1b', '#5e5733'], 0.55, 40, 120);

  ctx.lineCap = 'round';
  const tones = ['#55522d', '#635e37', '#4a5029', '#706840', '#414722', '#7a7149', '#5a542f', '#665b33'];
  const ribs = ['#82784d', '#434123', '#8f8457'];
  for (let i = 0; i < 84; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const len = 150 + rng() * 280;
    const wid = 7 + rng() * 16;
    const droop = (rng() - 0.5) * 46;
    const tone = tones[(rng() * tones.length) | 0];
    const rib = ribs[(rng() * ribs.length) | 0];
    const dry = rng() < 0.4;
    const draw = (ox, oy) => {
      const x0 = x + ox;
      const y0 = y + oy;
      ctx.beginPath();
      ctx.moveTo(x0, y0 - wid * 0.5);
      ctx.bezierCurveTo(
        x0 + len * 0.32, y0 - wid * 0.55 + droop * 0.22,
        x0 + len * 0.68, y0 - wid * 0.35 + droop * 0.72,
        x0 + len, y0 + droop
      );
      ctx.bezierCurveTo(
        x0 + len * 0.68, y0 + wid * 0.35 + droop * 0.72,
        x0 + len * 0.32, y0 + wid * 0.55 + droop * 0.22,
        x0, y0 + wid * 0.5
      );
      ctx.closePath();
      ctx.fillStyle = tone;
      ctx.fill();
      ctx.strokeStyle = rgba('#2f2d1a', 0.4);
      ctx.lineWidth = 1;
      ctx.stroke();
      // central rib
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(x0 + len * 0.5, y0 + droop * 0.5, x0 + len, y0 + droop);
      ctx.strokeStyle = rgba(rib, 0.62);
      ctx.lineWidth = 1.7;
      ctx.stroke();
      // parallel veins
      ctx.strokeStyle = rgba('#3f3d22', 0.24);
      ctx.lineWidth = 0.9;
      for (let v = 1; v < 14; v++) {
        const t = v / 14;
        const px = x0 + len * t;
        const py = y0 + droop * t * 0.95;
        const half = wid * 0.5 * (1 - t * 0.85);
        const reach = 8 + t * 9;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + reach, py - half * 0.92);
        ctx.moveTo(px, py);
        ctx.lineTo(px + reach, py + half * 0.92);
        ctx.stroke();
      }
      if (dry) {
        ctx.strokeStyle = rgba('#a08d5c', 0.55);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x0 + len * 0.72, y0 + droop * 0.72 - wid * 0.2);
        ctx.quadraticCurveTo(x0 + len * 0.9, y0 + droop * 0.9 - wid * 0.4, x0 + len * 1.02, y0 + droop - wid * 0.2);
        ctx.stroke();
      }
    };
    for (let ox = -S; ox <= S; ox += S) {
      for (let oy = -S; oy <= S; oy += S) {
        if (x + ox + len < -12 || x + ox > S + 12) continue;
        if (y + oy < -130 || y + oy > S + 130) continue;
        draw(ox, oy);
      }
    }
  }

  // Loose fibres and torn leaf shards catch the lantern.
  for (let i = 0; i < 240; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const ang = -0.5 + rng() * 1.0;
    const len = 8 + rng() * 34;
    wrappedDraw(ctx, S, x, y, len, len, () => {
      ctx.strokeStyle = rgba(rng() > 0.5 ? '#a39663' : '#3c3a20', 0.28);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + len * 0.5, y + Math.sin(ang) * len * 0.4 + 2, x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();
    });
  }
  mottle(ctx, S, rng, 20, ['#b3a97f', '#8f9068'], 0.11, 30, 90);
  return color;
}

// ---------------------------------------------------------------------------
// Texture tile: woven palm / banana leaf
// ---------------------------------------------------------------------------

function paintWeave() {
  const S = 512;
  const cells = 12;
  const cell = S / cells;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x3e11);
  ctx.fillStyle = '#332f1d';
  ctx.fillRect(0, 0, S, S);
  const hTones = ['#8d8253', '#827a4c', '#94895a', '#88804f'];
  const vTones = ['#716d42', '#7b7447', '#6a663a', '#7f7549'];
  const inset = 1.7;
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const isH = ((i + j) & 1) === 0;
      const x = i * cell;
      const y = j * cell;
      ctx.fillStyle = isH ? hTones[(rng() * hTones.length) | 0] : vTones[(rng() * vTones.length) | 0];
      ctx.fillRect(x + inset, y + inset, cell - inset * 2, cell - inset * 2);

      // soft shading so the strip reads as a rounded ribbon
      const shade = ctx.createLinearGradient(x + inset, y + inset, x + cell - inset, y + cell - inset);
      shade.addColorStop(0, rgba('#e8d79f', 0.07));
      shade.addColorStop(0.45, rgba('#000000', 0));
      shade.addColorStop(1, rgba('#1d1a0c', 0.2));
      ctx.fillStyle = shade;
      ctx.fillRect(x + inset, y + inset, cell - inset * 2, cell - inset * 2);

      // fibres run along the visible strip
      const lines = 4;
      for (let k = 1; k < lines; k++) {
        const wobble = (rng() - 0.5) * 1.6;
        ctx.strokeStyle = rgba('#2c2917', 0.1 + rng() * 0.09);
        ctx.lineWidth = 0.7 + rng() * 0.6;
        ctx.beginPath();
        if (isH) {
          const yy = y + inset + ((cell - inset * 2) * k) / lines;
          ctx.moveTo(x + inset + 1, yy);
          ctx.quadraticCurveTo(x + cell * 0.5, yy + wobble, x + cell - inset - 1, yy - wobble * 0.6);
        } else {
          const xx = x + inset + ((cell - inset * 2) * k) / lines;
          ctx.moveTo(xx, y + inset + 1);
          ctx.quadraticCurveTo(xx + wobble, y + cell * 0.5, xx - wobble * 0.6, y + cell - inset - 1);
        }
        ctx.stroke();
      }
      // subtle highlight along the raised edge
      ctx.strokeStyle = rgba('#d8c98c', 0.1);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      if (isH) {
        ctx.moveTo(x + inset + 1, y + inset + 1.2);
        ctx.lineTo(x + cell - inset - 1, y + inset + 0.5);
      } else {
        ctx.moveTo(x + inset + 1.2, y + inset + 1);
        ctx.lineTo(x + inset + 0.5, y + cell - inset - 1);
      }
      ctx.stroke();
    }
  }

  // Worn patches where a strip has bleached in the sun.
  for (let i = 0; i < 20; i++) {
    softBlob(ctx, S, rng() * S, rng() * S, randRange(rng, 18, 70), '#bcab77', 0.08);
  }
  for (let i = 0; i < 14; i++) {
    softBlob(ctx, S, rng() * S, rng() * S, randRange(rng, 14, 50), '#2f2c18', 0.1);
  }
  return color;
}

// ---------------------------------------------------------------------------
// Texture tile: bamboo with nodes
// ---------------------------------------------------------------------------

function paintBamboo() {
  const W = 512;
  const H = 256;
  const [color, ctx] = makeCanvas(W, H);
  const rng = rngFor(0x1b0b);
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#7c7449');
  grad.addColorStop(0.35, '#9e9160');
  grad.addColorStop(0.7, '#8c8052');
  grad.addColorStop(1, '#6d6541');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // long fibres running with the culm
  for (let i = 0; i < 260; i++) {
    const y0 = rng() * H;
    const light = rng() > 0.44;
    const alpha = 0.05 + rng() * 0.12;
    const lineW = 0.6 + rng() * 1.5;
    const periods = 2 + ((rng() * 5) | 0);
    const phase = rng() * TAU;
    const amp = 0.5 + rng() * 2.2;
    const ys = [0];
    if (y0 < 4) ys.push(H);
    if (y0 > H - 4) ys.push(-H);
    for (const oy of ys) {
      ctx.strokeStyle = rgba(light ? '#cfbd82' : '#4b4428', alpha);
      ctx.lineWidth = lineW;
      ctx.beginPath();
      for (let k = 0; k <= 24; k++) {
        const x = (k / 24) * W;
        const y = y0 + oy + Math.sin((k / 24) * TAU * periods + phase) * amp;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  // Node: a raised collar with a dark ring and a pale lip.
  const nodes = [W * 0.52, W * 0.995];
  for (const nx of nodes) {
    ctx.fillStyle = rgba('#3e3a24', 0.85);
    ctx.fillRect(nx - 3.5, 0, 7, H);
    ctx.fillStyle = rgba('#b9a86d', 0.44);
    ctx.fillRect(nx - 8, 0, 4, H);
    ctx.fillStyle = rgba('#2f2b18', 0.52);
    ctx.fillRect(nx + 4, 0, 3.5, H);
    // pale ring / salt bloom around the joint
    for (let i = 0; i < 9; i++) {
      const yy = (i / 9) * H + randRange(rng, -6, 6);
      ctx.fillStyle = rgba('#d6c78f', 0.13);
      ctx.beginPath();
      ctx.ellipse(nx + (rng() - 0.5) * 22, yy, 10 + rng() * 16, 3 + rng() * 5, 0, 0, TAU);
      ctx.fill();
    }
    // fine split running out of the node
    ctx.strokeStyle = rgba('#332f1c', 0.5);
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(nx + (rng() - 0.5) * 8, rng() * H);
      ctx.quadraticCurveTo(nx + randRange(rng, -30, 30), rng() * H, nx + randRange(rng, -70, 70), rng() * H);
      ctx.stroke();
    }
  }

  // Weathering: lichen, stains, sun bleach.
  for (let i = 0; i < 26; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const r = randRange(rng, 6, 26);
    const hex = rng() > 0.5 ? '#8c9364' : '#4a4830';
    for (const ox of [-W, 0, W]) {
      for (const oy of [-H, 0, H]) {
        if (x + ox < -30 || x + ox > W + 30 || y + oy < -30 || y + oy > H + 30) continue;
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        g.addColorStop(0, rgba(hex, 0.14));
        g.addColorStop(1, rgba(hex, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, TAU);
        ctx.fill();
      }
    }
  }
  // lengthwise dark streaks (water run-off)
  for (let i = 0; i < 14; i++) {
    ctx.strokeStyle = rgba('#3b3822', 0.16 + rng() * 0.12);
    ctx.lineWidth = 1 + rng() * 3;
    const y = rng() * H;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(W * 0.3, y + rng() * 8, W * 0.7, y - rng() * 8, W, y + (rng() - 0.5) * 4);
    ctx.stroke();
  }
  return color;
}

// ---------------------------------------------------------------------------
// Texture tile: weathered driftwood
// ---------------------------------------------------------------------------

function paintDriftwood() {
  const S = 512;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x5d41);
  ctx.fillStyle = '#7a705e';
  ctx.fillRect(0, 0, S, S);
  mottle(ctx, S, rng, 40, ['#8b8069', '#6a6152', '#948a74', '#5f584a'], 0.5, 40, 130);

  // The grain runs along the local U axis (the long side of a plank).
  for (let i = 0; i < 190; i++) {
    const y0 = rng() * S;
    const amp = 1 + rng() * 4;
    const periods = 2 + ((rng() * 8) | 0);
    const phase = rng() * TAU;
    const light = rng() > 0.5;
    const alpha = 0.06 + rng() * 0.16;
    const ys = [0];
    if (y0 < 6) ys.push(S);
    if (y0 > S - 6) ys.push(-S);
    for (const oy of ys) {
      ctx.strokeStyle = rgba(light ? '#b5a78f' : '#4c4538', alpha);
      ctx.lineWidth = 0.7 + rng() * 1.7;
      ctx.beginPath();
      for (let k = 0; k <= 32; k++) {
        const x = (k / 32) * S;
        const y = y0 + oy + Math.sin((k / 32) * TAU * periods + phase) * amp;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  // Knots with growth rings.
  for (let i = 0; i < 5; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const rx = randRange(rng, 7, 17);
    const ry = rx * randRange(rng, 0.45, 0.8);
    const ang = (rng() - 0.5) * 0.5;
    wrappedDraw(ctx, S, x, y, rx * 2, ry * 2, () => {
      for (let r = 0; r < 4; r++) {
        ctx.strokeStyle = rgba(r === 0 ? '#3f382b' : '#5b5040', 0.45 - r * 0.07);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(x, y, rx + r * 4.5, ry + r * 3.2, ang, 0, TAU);
        ctx.stroke();
      }
      ctx.fillStyle = rgba('#3b3327', 0.8);
      ctx.beginPath();
      ctx.ellipse(x, y, rx * 0.45, ry * 0.45, ang, 0, TAU);
      ctx.fill();
    });
  }

  // Splits and checks.
  for (let i = 0; i < 12; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const len = randRange(rng, 26, 130);
    const ang = (rng() - 0.5) * 0.7;
    const pts = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      pts.push([x + Math.cos(ang) * len * t + (rng() - 0.5) * 4, y + Math.sin(ang) * len * t + (rng() - 0.5) * 4]);
    }
    wrappedDraw(ctx, S, x + len * 0.5, y, len, len, () => {
      ctx.strokeStyle = rgba('#2c2720', 0.5);
      ctx.lineWidth = 0.9 + rng() * 1.6;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.stroke();
      ctx.strokeStyle = rgba('#c0b29a', 0.18);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1] + 2);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1] + 2);
      ctx.stroke();
    });
  }

  // Sun bleached high spots and wet dark runs.
  mottle(ctx, S, rng, 22, ['#c3b59b', '#b0a38a'], 0.1, 24, 80);
  mottle(ctx, S, rng, 16, ['#3e3a31', '#4a4438'], 0.15, 30, 100);
  for (let i = 0; i < 5; i++) {
    ctx.strokeStyle = rgba('#3a352c', 0.12);
    ctx.lineWidth = 6 + rng() * 14;
    const x = rng() * S;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + randRange(rng, -20, 20), S * 0.4, x + randRange(rng, -24, 24), S * 0.7, x + randRange(rng, -16, 16), S);
    ctx.stroke();
  }
  return color;
}

// ---------------------------------------------------------------------------
// Texture tile: layered hide / fur
// ---------------------------------------------------------------------------

function paintHide() {
  const S = 512;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x77c3);
  const base = ctx.createLinearGradient(0, 0, 0, S);
  base.addColorStop(0, '#6b4c34');
  base.addColorStop(0.45, '#846146');
  base.addColorStop(1, '#5d402c');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);

  // Broad mottling: the uneven colour of a smoke-cured hide.
  mottle(ctx, S, rng, 46, ['#a2835f', '#6f5138', '#b89a74', '#523a28', '#8e6b4b'], 0.32, 40, 150);

  // Fur, short strokes biased along the lay of the coat.
  ctx.lineCap = 'round';
  const furTones = ['#3f2c1e', '#a8875f', '#c2a67e', '#6b4f36', '#d1b992', '#543c29'];
  for (let i = 0; i < 1100; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const len = 4 + rng() * 11;
    const a = -0.55 + (rng() - 0.5) * 1.15;
    const dx = Math.cos(a) * len;
    const dy = Math.sin(a) * len;
    const tone = furTones[(rng() * furTones.length) | 0];
    const alpha = 0.1 + rng() * 0.24;
    wrappedDraw(ctx, S, x, y, Math.abs(dx) + 2, Math.abs(dy) + 2, () => {
      ctx.strokeStyle = rgba(tone, alpha);
      ctx.lineWidth = 0.7 + rng() * 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + dx * 0.5 + (rng() - 0.5) * 3, y + dy * 0.5 + (rng() - 0.5) * 3, x + dx, y + dy);
      ctx.stroke();
    });
  }

  // Old scars and a stitched seam across one corner.
  for (let i = 0; i < 4; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const len = randRange(rng, 30, 110);
    ctx.strokeStyle = rgba('#c8ac84', 0.28);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + len * 0.5, y + 14, x + len, y + 2);
    ctx.stroke();
  }
  const seamX = S * 0.78;
  ctx.strokeStyle = rgba('#3c2b1e', 0.5);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(seamX, 0);
  ctx.bezierCurveTo(seamX + 8, S * 0.3, seamX - 8, S * 0.7, seamX + 4, S);
  ctx.stroke();
  for (let i = 0; i < 16; i++) {
    const y = (i / 16) * S;
    ctx.strokeStyle = rgba('#cbb08a', 0.42);
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(seamX - 8, y);
    ctx.lineTo(seamX + 10, y + 4);
    ctx.stroke();
  }

  // Grease-dark patches where heads and hands rest.
  mottle(ctx, S, rng, 10, ['#3a2a1d'], 0.18, 50, 130);
  return color;
}

// ---------------------------------------------------------------------------
// Texture tile: woven palm mat
// ---------------------------------------------------------------------------

function paintMat() {
  const S = 512;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x2fa9);
  // Warm aged woven-reed mat with fine 2-over-2 twill/herringbone texture
  // (replaces the old coarse 16x16 checkerboard squares).
  ctx.fillStyle = '#3b3320';
  ctx.fillRect(0, 0, S, S);

  const strips = 48;
  const step = S / strips;
  const warpTones = ['#8f7e54', '#7e6f48', '#9c8b5e', '#746743', '#88784e', '#a39264'];
  const weftTones = ['#786944', '#6d5f3c', '#85754d', '#655838', '#918056'];

  // Subtle horizontal weft fibers underneath
  for (let r = 0; r < strips; r++) {
    const y = r * step;
    const tone = weftTones[(rng() * weftTones.length) | 0];
    ctx.fillStyle = tone;
    ctx.fillRect(0, y + 0.6, S, step - 1.2);
    // Fine individual reed veins along the strip
    ctx.strokeStyle = rgba('#2d2616', 0.22);
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(0, y + step * 0.35);
    ctx.lineTo(S, y + step * 0.35 + (rng() - 0.5) * 1.2);
    ctx.moveTo(0, y + step * 0.7);
    ctx.lineTo(S, y + step * 0.7 + (rng() - 0.5) * 1.2);
    ctx.stroke();
  }

  // Twill 2-over-2 interlocking reed passes (creates organic diagonal grain)
  for (let r = 0; r < strips; r++) {
    for (let c = 0; c < strips; c++) {
      const phase = (c + r) % 4;
      const isWarp = phase < 2;
      if (!isWarp) continue;
      const x = c * step;
      const y = r * step;
      const base = warpTones[((c * 3 + r * 5 + ((rng() * 3) | 0)) % warpTones.length)];
      const grad = ctx.createLinearGradient(x, y, x, y + step);
      grad.addColorStop(0, rgba('#2b2414', 0.34));
      grad.addColorStop(0.22, base);
      grad.addColorStop(0.78, base);
      grad.addColorStop(1, rgba('#2b2414', 0.34));
      ctx.fillStyle = grad;
      ctx.fillRect(x + 0.5, y - 0.3, step - 1.0, step + 0.6);

      // Subtle highlight along center of reed strand
      ctx.strokeStyle = rgba('#c7b585', 0.16);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(x + step * 0.5, y);
      ctx.lineTo(x + step * 0.5 + (rng() - 0.5) * 0.9, y + step);
      ctx.stroke();
    }
  }

  // Organic sun-fade, dampness patina and natural reed wear across the whole mat
  mottle(ctx, S, rng, 28, ['#b8a675', '#5a5033', '#7a6d48'], 0.14, 28, 100);
  for (let i = 0; i < 10; i++) {
    softBlob(ctx, S, rng() * S, rng() * S, randRange(rng, 26, 75), '#352e1d', 0.15);
  }
  // Occasional loose straw fibers catching warm lantern light
  for (let i = 0; i < 90; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const horiz = rng() > 0.5;
    const len = 10 + rng() * 26;
    ctx.strokeStyle = rgba(rng() > 0.45 ? '#baa878' : '#3a321e', 0.22);
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (horiz ? len : (rng() - 0.5) * 3), y + (horiz ? (rng() - 0.5) * 3 : len));
    ctx.stroke();
  }
  return color;
}

// ---------------------------------------------------------------------------
// Texture tile: hand-thrown clay
// ---------------------------------------------------------------------------

function paintClay() {
  const S = 256;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x61d5);
  ctx.fillStyle = '#8c5a3e';
  ctx.fillRect(0, 0, S, S);
  mottle(ctx, S, rng, 26, ['#a06a49', '#7a4c33', '#b17a55', '#6b402b'], 0.4, 16, 70);

  // Throwing rings.
  for (let i = 0; i < 26; i++) {
    const y = (i / 26) * S + randRange(rng, -2, 2);
    ctx.strokeStyle = rgba(rng() > 0.5 ? '#c08a62' : '#5f3823', 0.16 + rng() * 0.12);
    ctx.lineWidth = 0.8 + rng() * 2.2;
    ctx.beginPath();
    for (let k = 0; k <= 16; k++) {
      const x = (k / 16) * S;
      const yy = y + Math.sin((k / 16) * TAU * 2 + i) * 1.5;
      if (k === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  // Finger smears.
  for (let i = 0; i < 12; i++) {
    const x = rng() * S;
    const y = rng() * S;
    ctx.strokeStyle = rgba('#c08f68', 0.14);
    ctx.lineWidth = 2 + rng() * 4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + randRange(rng, 8, 30), y + randRange(rng, -8, 8), x + randRange(rng, 16, 44), y + randRange(rng, -14, 14));
    ctx.stroke();
  }
  // Grog and sand grains.
  for (let i = 0; i < 420; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const r = 0.4 + rng() * 1.4;
    ctx.fillStyle = rgba(rng() > 0.6 ? '#d9b28a' : '#5a3622', 0.16 + rng() * 0.3);
    wrappedDraw(ctx, S, x, y, r, r, () => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    });
  }
  mottle(ctx, S, rng, 8, ['#d2ad86'], 0.1, 20, 60);
  return color;
}

// ---------------------------------------------------------------------------
// Texture tile: shell (mother-of-pearl ridges)
// ---------------------------------------------------------------------------

function paintShell() {
  const S = 256;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x9a13);
  const originX = S * 0.5;
  const originY = S * 1.18;
  const base = ctx.createRadialGradient(originX, originY, 10, originX, originY, S * 1.1);
  base.addColorStop(0, '#efe3ca');
  base.addColorStop(0.55, '#dccdb0');
  base.addColorStop(1, '#c6b093');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);

  // Radiating ribs.
  for (let i = 0; i < 26; i++) {
    const a = Math.PI + (i / 25) * Math.PI;
    const x2 = originX + Math.cos(a) * S * 1.4;
    const y2 = originY + Math.sin(a) * S * 1.4;
    ctx.strokeStyle = rgba(i % 2 ? '#a98f74' : '#f6ecd8', 0.22 + rng() * 0.1);
    ctx.lineWidth = 1.2 + rng() * 2.6;
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  // Growth bands.
  for (let r = 0.16; r < 1.15; r += 0.1) {
    ctx.strokeStyle = rgba('#b39a7d', 0.12);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(originX, originY, S * r, Math.PI, TAU);
    ctx.stroke();
  }
  // Pearlescent shimmer.
  for (let i = 0; i < 10; i++) {
    softBlob(ctx, S, rng() * S, rng() * S, randRange(rng, 20, 60), rng() > 0.5 ? '#e7d7f2' : '#d6eef0', 0.12);
  }
  for (let i = 0; i < 8; i++) {
    softBlob(ctx, S, rng() * S, rng() * S, randRange(rng, 14, 44), '#b3806b', 0.1);
  }
  return color;
}

// ---------------------------------------------------------------------------
// Texture tile: patchwork blanket
// ---------------------------------------------------------------------------

function paintPatchwork() {
  const S = 256;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x4c2d);
  ctx.fillStyle = '#4f4534';
  ctx.fillRect(0, 0, S, S);
  const palette = ['#7c6246', '#94805a', '#646e5a', '#84624c', '#a89a7c', '#5f6570', '#786a52', '#9c8664', '#6f6047'];
  const cells = 6;
  const cw = S / cells;
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const x = i * cw;
      const y = j * cw;
      const tone = palette[(rng() * palette.length) | 0];
      ctx.fillStyle = tone;
      ctx.fillRect(x + 1.5, y + 1.5, cw - 3, cw - 3);
      // weave
      for (let k = 0; k < cw; k += 3) {
        ctx.strokeStyle = rgba(k % 6 === 0 ? '#ffffff' : '#000000', 0.032);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 1.5, y + k + 1.5);
        ctx.lineTo(x + cw - 1.5, y + k + 1.5);
        ctx.moveTo(x + k + 1.5, y + 1.5);
        ctx.lineTo(x + k + 1.5, y + cw - 1.5);
        ctx.stroke();
      }
      // stitched seam around each patch
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = rgba('#d8c9a6', 0.2);
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 3, y + 3, cw - 6, cw - 6);
      ctx.setLineDash([]);
      // fabric fade and dirt
      const g = ctx.createLinearGradient(x, y, x + cw, y + cw);
      g.addColorStop(0, rgba('#ffffff', 0.05));
      g.addColorStop(1, rgba('#1e1a12', 0.16));
      ctx.fillStyle = g;
      ctx.fillRect(x + 1.5, y + 1.5, cw - 3, cw - 3);
    }
  }
  // frayed threads and stains
  for (let i = 0; i < 70; i++) {
    const x = rng() * S;
    const y = rng() * S;
    ctx.strokeStyle = rgba('#d8c9a8', 0.14);
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + randRange(rng, -9, 9), y + randRange(rng, -9, 9));
    ctx.stroke();
  }
  mottle(ctx, S, rng, 12, ['#3a3022', '#5c503a'], 0.13, 14, 46);
  return color;
}

// ---------------------------------------------------------------------------
// Texture tile: weathered canvas tarp
// ---------------------------------------------------------------------------

function paintTarp() {
  const S = 256;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x3a6b);
  ctx.fillStyle = '#7b7360';
  ctx.fillRect(0, 0, S, S);

  // Canvas weave: diagonal-ish crossings of warp and weft.
  for (let i = -S; i < S * 2; i += 4) {
    ctx.strokeStyle = rgba(i % 8 === 0 ? '#c2b898' : '#5d5647', 0.1);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + S, S);
    ctx.moveTo(i, S);
    ctx.lineTo(i + S, 0);
    ctx.stroke();
  }

  // Patched square with visible stitches.
  const px = S * 0.56;
  const py = S * 0.22;
  const pw = S * 0.32;
  const ph = S * 0.28;
  ctx.fillStyle = '#8c8269';
  ctx.fillRect(px, py, pw, ph);
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = rgba('#382f25', 0.5);
  ctx.lineWidth = 1.1;
  ctx.strokeRect(px + 2, py + 2, pw - 4, ph - 4);
  ctx.setLineDash([]);
  for (let i = 0; i < 18; i++) {
    const t = i / 18;
    ctx.strokeStyle = rgba('#d3c7a8', 0.4);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(px + t * pw, py + 1);
    ctx.lineTo(px + t * pw + 3, py - 3);
    ctx.moveTo(px + t * pw, py + ph - 1);
    ctx.lineTo(px + t * pw + 3, py + ph + 3);
    ctx.stroke();
  }

  // Mildew, rust-orange stains and salt marks.
  mottle(ctx, S, rng, 18, ['#4a4a38', '#8f8e6c', '#35352b'], 0.22, 14, 60);
  mottle(ctx, S, rng, 8, ['#9a6b42', '#b08a5a'], 0.12, 18, 50);
  mottle(ctx, S, rng, 10, ['#d6cdb2'], 0.14, 10, 34);
  // Seams.
  for (let i = 0; i < 3; i++) {
    const x = S * (0.15 + i * 0.3);
    ctx.strokeStyle = rgba('#403a2e', 0.3);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + 4, S * 0.35, x - 4, S * 0.7, x + 2, S);
    ctx.stroke();
  }
  return color;
}

// ---------------------------------------------------------------------------
// Cut-out tiles: fern frond, vine leaf, dried fish, glow
// ---------------------------------------------------------------------------

function paintFern() {
  const S = 256;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x6b21);
  // A whole clump of fronds fans out of the root, so one crossed card reads as
  // a fern bush rather than a single blade.
  const rootX = S * 0.5;
  const rootY = S * 0.995;
  const fronds = [
    { a: -2.3, len: 0.84 },
    { a: -1.98, len: 0.94 },
    { a: -1.66, len: 1.0 },
    { a: -1.34, len: 0.95 },
    { a: -1.04, len: 0.86 },
    { a: -0.76, len: 0.72 },
  ];
  for (let f = 0; f < fronds.length; f++) {
    const fr = fronds[f];
    const dx = Math.cos(fr.a);
    const dy = Math.sin(fr.a);
    const len = fr.len * S * 0.47;
    const tipX = rootX + dx * len;
    const tipY = rootY + dy * len;
    const stem = ctx.createLinearGradient(rootX, rootY, tipX, tipY);
    stem.addColorStop(0, '#40562c');
    stem.addColorStop(1, '#7b8e47');
    ctx.strokeStyle = stem;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(rootX, rootY);
    ctx.quadraticCurveTo(rootX + dx * len * 0.55 - dy * len * 0.1, rootY + dy * len * 0.55 + dx * len * 0.1, tipX, tipY);
    ctx.stroke();

    const steps = 14;
    for (let i = 0; i < steps; i++) {
      const t = 0.08 + (i / steps) * 0.88;
      const px = rootX + dx * len * t - dy * Math.sin(t * 2.6) * len * 0.05;
      const py = rootY + dy * len * t + dx * Math.sin(t * 2.6) * len * 0.05;
      const leafLen = (1 - t * 0.68) * S * 0.15 + 6;
      for (const side of [-1, 1]) {
        const ang = fr.a + side * (1.12 - t * 0.22);
        const ex = Math.cos(ang);
        const ey = Math.sin(ang);
        ctx.save();
        ctx.translate(px + ex * leafLen * 0.5, py + ey * leafLen * 0.5);
        ctx.rotate(ang);
        const lg = ctx.createLinearGradient(-leafLen * 0.5, 0, leafLen * 0.5, 0);
        lg.addColorStop(0, '#3d532b');
        lg.addColorStop(1, '#7e914b');
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.ellipse(0, 0, leafLen * 0.5, 6.4 - t * 2.6, 0, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = rgba('#2c3d20', 0.42);
        ctx.lineWidth = 0.8;
        ctx.stroke();
        ctx.strokeStyle = rgba('#a3b16c', 0.35);
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(-leafLen * 0.42, 0);
        ctx.lineTo(leafLen * 0.42, 0);
        ctx.stroke();
        ctx.restore();
      }
    }
    // dry, sun-scorched frond tips
    if (rng() < 0.5) {
      ctx.fillStyle = rgba('#a38445', 0.35);
      ctx.beginPath();
      ctx.ellipse(tipX, tipY, 5 + rng() * 4, 8 + rng() * 5, fr.a, 0, TAU);
      ctx.fill();
    }
  }
  // Speckle so alpha-tested edges do not read flat.
  for (let i = 0; i < 50; i++) {
    const x = rng() * S;
    const y = rng() * S;
    ctx.fillStyle = rgba(rng() > 0.5 ? '#3a4c28' : '#8a9a55', 0.35);
    ctx.beginPath();
    ctx.arc(x, y, 0.8 + rng() * 1.6, 0, TAU);
    ctx.fill();
  }
  return color;
}

function paintLeaf() {
  const S = 128;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x1f77);
  ctx.translate(S * 0.5, S * 0.94);
  ctx.rotate(-0.18);
  const g = ctx.createLinearGradient(0, 0, 0, -S * 0.9);
  g.addColorStop(0, '#3d5129');
  g.addColorStop(0.6, '#587038');
  g.addColorStop(1, '#7c8f4a');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-S * 0.34, -S * 0.32, -S * 0.05, -S * 0.88);
  ctx.quadraticCurveTo(0, -S * 0.94, S * 0.05, -S * 0.88);
  ctx.quadraticCurveTo(S * 0.34, -S * 0.32, 0, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rgba('#2c3d1f', 0.7);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.strokeStyle = rgba('#a7b372', 0.55);
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(0, -S * 0.5, 0, -S * 0.88);
  ctx.stroke();
  for (let i = 1; i < 7; i++) {
    const t = i / 7;
    const y = -S * 0.85 * t;
    const w = S * 0.16 * Math.sin(t * Math.PI * 0.9);
    ctx.strokeStyle = rgba('#2f4222', 0.32);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(-w, y - 6);
    ctx.moveTo(0, y);
    ctx.lineTo(w, y - 6);
    ctx.stroke();
  }
  // dry tip
  ctx.fillStyle = rgba('#a98d50', 0.4);
  ctx.beginPath();
  ctx.ellipse(0, -S * 0.82, 5, 9, 0, 0, TAU);
  ctx.fill();
  void rng;
  return color;
}

function paintFish() {
  const S = 128;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x8f31);
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#5b5a4e');
  g.addColorStop(0.4, '#8d8674');
  g.addColorStop(0.68, '#b3a98f');
  g.addColorStop(1, '#d6cbb0');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // scale rows
  for (let row = 0; row < 9; row++) {
    const y = 12 + row * 12;
    for (let col = 0; col < 13; col++) {
      const x = (row % 2) * 5 + col * 10;
      ctx.strokeStyle = rgba('#4d4a3d', 0.28);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      ctx.strokeStyle = rgba('#e2d7ba', 0.22);
      ctx.beginPath();
      ctx.arc(x, y + 1, 5.2, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();
    }
  }
  // lateral line and dark back
  ctx.strokeStyle = rgba('#3a3a31', 0.5);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, S * 0.52);
  ctx.bezierCurveTo(S * 0.3, S * 0.48, S * 0.7, S * 0.56, S, S * 0.5);
  ctx.stroke();
  ctx.fillStyle = rgba('#42433a', 0.3);
  ctx.fillRect(0, 0, S, 14);
  // salt crystals
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = rgba('#efe7d2', 0.16);
    ctx.beginPath();
    ctx.arc(rng() * S, rng() * S, 0.6 + rng() * 1.6, 0, TAU);
    ctx.fill();
  }
  return color;
}

function paintGlow() {
  const S = 128;
  const [color, ctx] = makeCanvas(S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,246,224,0.95)');
  g.addColorStop(0.25, 'rgba(255,220,168,0.5)');
  g.addColorStop(0.55, 'rgba(255,178,104,0.16)');
  g.addColorStop(1, 'rgba(255,150,70,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return color;
}

// ---------------------------------------------------------------------------
// Texture tile: coarse woven burlap / raw jute linen cloth (麻布 / 编织布)
// ---------------------------------------------------------------------------

function paintBurlap() {
  const S = 512;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x8b4a);
  ctx.fillStyle = '#5e4e38';
  ctx.fillRect(0, 0, S, S);

  const threads = 64;
  const step = S / threads;
  const warpTones = ['#b39c76', '#a48d69', '#bfa983', '#96805e', '#ac9570'];
  const weftTones = ['#9d8764', '#8e7957', '#ab9570', '#857151', '#b49e79'];

  for (let r = 0; r < threads; r++) {
    const y = r * step;
    const thick = step * (0.58 + rng() * 0.24);
    ctx.fillStyle = weftTones[(rng() * weftTones.length) | 0];
    ctx.fillRect(0, y + (step - thick) * 0.5, S, thick);
    ctx.strokeStyle = rgba('#493b28', 0.28);
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(0, y + step * 0.5);
    ctx.lineTo(S, y + step * 0.5 + (rng() - 0.5) * 1.1);
    ctx.stroke();
  }

  for (let r = 0; r < threads; r++) {
    for (let c = 0; c < threads; c++) {
      if (((r + c) & 1) !== 0) continue;
      const x = c * step;
      const y = r * step;
      const w = step * (0.60 + rng() * 0.22);
      const base = warpTones[((c * 5 + r * 3 + ((rng() * 3) | 0)) % warpTones.length)];
      const grad = ctx.createLinearGradient(x, y, x, y + step);
      grad.addColorStop(0, rgba('#413422', 0.36));
      grad.addColorStop(0.26, base);
      grad.addColorStop(0.74, base);
      grad.addColorStop(1, rgba('#413422', 0.36));
      ctx.fillStyle = grad;
      ctx.fillRect(x + (step - w) * 0.5, y - 0.3, w, step + 0.6);
      ctx.strokeStyle = rgba('#dac7a2', 0.17);
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(x + step * 0.5, y + 1);
      ctx.lineTo(x + step * 0.5, y + step - 1);
      ctx.stroke();
    }
  }

  mottle(ctx, S, rng, 30, ['#c8b48e', '#76644a', '#8c7758'], 0.14, 24, 95);
  mottle(ctx, S, rng, 14, ['#4a3f2f'], 0.16, 30, 85);
  ctx.strokeStyle = rgba('#3e3222', 0.42);
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(0, S * 0.5);
  ctx.lineTo(S, S * 0.5);
  ctx.stroke();
  ctx.setLineDash([7, 5]);
  ctx.strokeStyle = rgba('#d4c19a', 0.38);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, S * 0.5 - 4);
  ctx.lineTo(S, S * 0.5 - 4);
  ctx.moveTo(0, S * 0.5 + 4);
  ctx.lineTo(S, S * 0.5 + 4);
  ctx.stroke();
  ctx.setLineDash([]);
  return color;
}

// ---------------------------------------------------------------------------
// Fallback tiles used only when the caller does not pass the shared materials
// ---------------------------------------------------------------------------

function paintRopeFallback() {
  const S = 256;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x7c11);
  ctx.fillStyle = '#5c4d34';
  ctx.fillRect(0, 0, S, S);
  const bands = 8;
  const gap = S / bands;
  const tones = ['#98815a', '#7f6b48', '#a68d63', '#6d5c3f'];
  for (let k = -bands; k < bands * 2; k++) {
    const y = k * gap;
    ctx.strokeStyle = rgba(tones[(k + bands) % tones.length], 0.9);
    ctx.lineWidth = gap * 0.52;
    ctx.beginPath();
    ctx.moveTo(-S, y);
    for (let x = -S; x <= S * 2; x += S / 16) {
      ctx.lineTo(x, y - x + Math.sin((x / S) * TAU * 2) * 3);
    }
    ctx.stroke();
    ctx.strokeStyle = rgba('#c6b184', 0.18);
    ctx.lineWidth = gap * 0.14;
    ctx.beginPath();
    ctx.moveTo(-S, y - gap * 0.1);
    for (let x = -S; x <= S * 2; x += S / 16) {
      ctx.lineTo(x, y - x - gap * 0.1);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 90; i++) {
    ctx.strokeStyle = rgba('#3e3424', 0.22);
    ctx.lineWidth = 1;
    ctx.beginPath();
    const x = rng() * S;
    const y = rng() * S;
    ctx.moveTo(x, y);
    ctx.lineTo(x + randRange(rng, 6, 16), y - randRange(rng, 6, 16));
    ctx.stroke();
  }
  return color;
}

function paintRockFallback() {
  const S = 256;
  const [color, ctx] = makeCanvas(S);
  const rng = rngFor(0x0d1e);
  ctx.fillStyle = '#5f5c54';
  ctx.fillRect(0, 0, S, S);
  mottle(ctx, S, rng, 70, ['#6e6a60', '#524f48', '#7b766a', '#45433d', '#66645a'], 0.5, 10, 60);
  for (let i = 0; i < 24; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const len = randRange(rng, 12, 60);
    wrappedDraw(ctx, S, x, y, len, len, () => {
      ctx.strokeStyle = rgba('#33322d', 0.45);
      ctx.lineWidth = 0.8 + rng();
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + randRange(rng, -len, len), y + randRange(rng, -len, len));
      ctx.stroke();
    });
  }
  mottle(ctx, S, rng, 12, ['#7d8a60', '#8b8f6e'], 0.14, 16, 50);
  return color;
}

// ---------------------------------------------------------------------------
// Texture bundle (built once, shared by every refuge instance)
// ---------------------------------------------------------------------------

let textureBundle = null;

function getRefugeTextures() {
  if (textureBundle) return textureBundle;

  const src = {
    thatch: paintThatch(),
    weave: paintWeave(),
    bamboo: paintBamboo(),
    drift: paintDriftwood(),
    hide: paintHide(),
    mat: paintMat(),
    clay: paintClay(),
    shell: paintShell(),
    patch: paintPatchwork(),
    tarp: paintTarp(),
    burlap: paintBurlap(),
    fern: paintFern(),
    leaf: paintLeaf(),
    fish: paintFish(),
    glow: paintGlow(),
    rope: paintRopeFallback(),
    rock: paintRockFallback(),
  };

  const tex = (canvas, srgb = true) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };

  const detail = {
    thatch: detailFrom(src.thatch, 1.28, 1.02),
    weave: detailFrom(src.weave, 1.34, 1.0),
    bamboo: detailFrom(src.bamboo, 1.22, 1.06),
    drift: detailFrom(src.drift, 1.26, 1.02),
    hide: detailFrom(src.hide, 1.16, 1.06),
    mat: detailFrom(src.mat, 1.24, 1.02),
    clay: detailFrom(src.clay, 1.2, 1.04),
    shell: detailFrom(src.shell, 1.1, 1.06),
    patch: detailFrom(src.patch, 1.16, 1.02),
    tarp: detailFrom(src.tarp, 1.3, 1.02),
    burlap: detailFrom(src.burlap, 1.42, 1.02),
    fish: detailFrom(src.fish, 1.18, 1.02),
    rope: detailFrom(src.rope, 1.2, 1.02),
    rock: detailFrom(src.rock, 1.3, 1.02),
  };

  textureBundle = {
    thatchMap: tex(src.thatch),
    thatchDetail: tex(detail.thatch, false),
    weaveMap: tex(src.weave),
    weaveDetail: tex(detail.weave, false),
    bambooMap: tex(src.bamboo),
    bambooDetail: tex(detail.bamboo, false),
    driftMap: tex(src.drift),
    driftDetail: tex(detail.drift, false),
    hideMap: tex(src.hide),
    hideDetail: tex(detail.hide, false),
    matMap: tex(src.mat),
    matDetail: tex(detail.mat, false),
    clayMap: tex(src.clay),
    clayDetail: tex(detail.clay, false),
    shellMap: tex(src.shell),
    shellDetail: tex(detail.shell, false),
    patchMap: tex(src.patch),
    patchDetail: tex(detail.patch, false),
    tarpMap: tex(src.tarp),
    tarpDetail: tex(detail.tarp, false),
    burlapMap: tex(src.burlap),
    burlapDetail: tex(detail.burlap, false),
    fernMap: tex(src.fern),
    leafMap: tex(src.leaf),
    fishMap: tex(src.fish),
    fishDetail: tex(detail.fish, false),
    glowMap: tex(src.glow),
    ropeMap: tex(src.rope),
    ropeDetail: tex(detail.rope, false),
    rockMap: tex(src.rock),
    rockDetail: tex(detail.rock, false),
  };
  return textureBundle;
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------
// Rock, moss, rope and cabin timber are borrowed from the shared set when the
// caller passes them so the refuge belongs to the same island. Everything the
// cabin does not own (thatch, woven palm, bamboo, hides, clay, shells) is made
// here from the procedural tiles above.
// ---------------------------------------------------------------------------

function createRefugeMaterials(shared = {}) {
  const T = getRefugeTextures();
  const M = {};

  const rockBase = shared.rock
    ? shared.rock.clone()
    : new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: tiled(T.rockMap, 0.5, 0.5),
        bumpMap: tiled(T.rockDetail, 0.5, 0.5),
        bumpScale: 0.12,
        color: '#b9bab0',
        roughness: 0.72,
        metalness: 0.06,
        envMapIntensity: 0.75,
      });
  rockBase.color = new THREE.Color('#6b747a');
  rockBase.roughness = 0.68;
  rockBase.metalness = 0.08;
  rockBase.bumpScale = 0.24;
  rockBase.envMapIntensity = 0.72;
  // Screen-space dFdx/dFdy wet stratified basalt micro-normal perturbation + rain-slicked granite sheen!
  rockBase.customProgramCacheKey = () => 'refuge_wet_basalt_cliff_v2';
  rockBase.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRefRockWPos;\nvarying vec3 vRefRockWNorm;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 _rw = modelMatrix * vec4(transformed, 1.0);
        vRefRockWPos = _rw.xyz;
        vRefRockWNorm = normalize(mat3(modelMatrix) * objectNormal);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRefRockWPos;
        varying vec3 vRefRockWNorm;
        float _rfHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float _rfNoise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(_rfHash(i), _rfHash(i + vec2(1.0, 0.0)), f.x),
                     mix(_rfHash(i + vec2(0.0, 1.0)), _rfHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float _rfRockH(vec3 pw) {
          vec2 uv = vec2(pw.x * 0.48 + pw.z * 0.48, pw.y * 0.92);
          float n1 = _rfNoise(uv);
          float n2 = _rfNoise(uv * 2.8 + vec2(4.1, 2.3));
          float n3 = _rfNoise(uv * 7.2 + vec2(1.7, 5.9));
          float shelf = 1.0 - abs(sin(pw.y * 2.15 + n1 * 3.4));
          float crack = 1.0 - abs(sin((pw.x - pw.z) * 1.35 + n2 * 2.8));
          return shelf * shelf * 0.52 + crack * crack * 0.34 + n3 * 0.22;
        }`
      )
      .replace(
        '#include <fog_fragment>',
        `{
          vec3 vDir = normalize(cameraPosition - vRefRockWPos);
          vec3 bN = normalize(vRefRockWNorm);
          float rH = _rfRockH(vRefRockWPos);
          vec3 dPx = dFdx(vRefRockWPos);
          vec3 dPy = dFdy(vRefRockWPos);
          vec3 r1 = cross(dPy, bN);
          vec3 r2 = cross(bN, dPx);
          float det = dot(dPx, r1);
          vec3 nPert = normalize(abs(det) * bN - sign(det) * (dFdx(rH) * r1 + dFdy(rH) * r2) * 2.15);

          float steep = clamp(1.0 - bN.y, 0.0, 1.0);
          // Deep wet coastal basalt fissures & rain-darkened strata crevices (crisp sculpted detail!)
          float creviceAO = 0.34 + 0.84 * rH;
          gl_FragColor.rgb *= mix(1.0, creviceAO, 0.58 + 0.40 * steep);

          vec3 skyL = normalize(vec3(-0.25, 0.78, 0.58));
          vec3 hV = normalize(skyL + vDir);
          float ndl = clamp(dot(nPert, skyL), 0.0, 1.0);
          float wetSpec = pow(clamp(dot(nPert, hV), 0.0, 1.0), 26.0) * (0.35 + 0.65 * rH);
          float rim = pow(clamp(1.0 - max(0.0, dot(vDir, nPert)), 0.0, 1.0), 3.2);
          gl_FragColor.rgb += vec3(0.028, 0.052, 0.074) * (ndl * 0.22 * rH + wetSpec * 0.62 + rim * 0.26 * (0.4 + 0.6 * steep));
        }
        #include <fog_fragment>`
      );
  };
  M.rock = rockBase;
  M.moss =
    shared.moss ||
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: tiled(T.rockMap, 2.4, 2.4),
      bumpMap: tiled(T.rockDetail, 2.4, 2.4),
      bumpScale: 0.03,
      color: '#84945f',
      roughness: 1,
      envMapIntensity: 0.15,
    });
  M.rope =
    shared.rope ||
    new THREE.MeshStandardMaterial({
      map: tiled(T.ropeMap, 1 / 0.42, 1 / 0.42),
      bumpMap: tiled(T.ropeDetail, 1 / 0.42, 1 / 0.42),
      bumpScale: 0.05,
      color: '#b39a6d',
      roughness: 1,
      envMapIntensity: 0.25,
    });
  M.timber =
    shared.timber ||
    new THREE.MeshStandardMaterial({
      map: tiled(T.driftMap, 1 / 1.6, 1 / 1.6),
      bumpMap: tiled(T.driftDetail, 1 / 1.6, 1 / 1.6),
      bumpScale: 0.05,
      color: '#b39d80',
      roughness: 1,
      vertexColors: true,
      envMapIntensity: 0.5,
    });

  const thatchDetail = tiled(T.thatchDetail, 1 / 1.3, 1 / 1.3, 0.05);
  M.thatch = new THREE.MeshStandardMaterial({
    map: tiled(T.thatchMap, 1 / 1.3, 1 / 1.3, 0.05),
    bumpMap: thatchDetail,
    bumpScale: 0.14,
    roughness: 0.96,
    color: '#9c926c',
    vertexColors: true,
    side: THREE.DoubleSide,
    envMapIntensity: 0.22,
  });

  const weaveDetail = tiled(T.weaveDetail, 1 / 0.9, 1 / 0.9);
  M.weave = new THREE.MeshStandardMaterial({
    map: tiled(T.weaveMap, 1 / 0.9, 1 / 0.9),
    bumpMap: weaveDetail,
    bumpScale: 0.065,
    roughness: 0.96,
    color: '#a89c74',
    vertexColors: true,
    side: THREE.DoubleSide,
    envMapIntensity: 0.22,
  });

  const burlapDetail = tiled(T.burlapDetail, 1 / 0.72, 1 / 0.72);
  M.burlap = new THREE.MeshStandardMaterial({
    map: tiled(T.burlapMap, 1 / 0.72, 1 / 0.72),
    bumpMap: burlapDetail,
    bumpScale: 0.088,
    roughnessMap: burlapDetail,
    roughness: 0.95,
    color: '#c7b28e',
    emissive: '#3b240f',
    emissiveIntensity: 0.16,
    vertexColors: true,
    side: THREE.DoubleSide,
    envMapIntensity: 0.24,
  });

  // Dark rain-slicked waxed oilcloth / tarred boat-hood canvas for the arched fishing boat canopy
  // (visually & structurally distinct from the warm tan woven jute burlap pavilion upstairs).
  const oilCanvas = document.createElement('canvas');
  oilCanvas.width = 256;
  oilCanvas.height = 256;
  const oCtx = oilCanvas.getContext('2d');
  oCtx.fillStyle = '#41554e';
  oCtx.fillRect(0, 0, 256, 256);
  // Fine dense waxed-cloth cross-weave grain
  for (let y = 0; y < 256; y += 3) {
    oCtx.fillStyle = y % 6 === 0 ? 'rgba(22, 32, 29, 0.34)' : 'rgba(96, 118, 108, 0.20)';
    oCtx.fillRect(0, y, 256, 1.5);
  }
  for (let x = 0; x < 256; x += 4) {
    oCtx.fillStyle = x % 8 === 0 ? 'rgba(20, 28, 26, 0.26)' : 'rgba(104, 126, 116, 0.16)';
    oCtx.fillRect(x, 0, 1.5, 256);
  }
  // Traditional stitched waterproof tarred-canvas panel seams & weathered wax creases
  for (const sy of [64, 128, 192]) {
    oCtx.fillStyle = 'rgba(16, 24, 22, 0.58)';
    oCtx.fillRect(0, sy - 2, 256, 4);
    oCtx.fillStyle = 'rgba(146, 168, 156, 0.28)';
    oCtx.fillRect(0, sy + 2, 256, 1.5);
  }
  for (let i = 0; i < 42; i++) {
    const px = ((i * 73) % 240) + 8;
    const py = ((i * 47) % 240) + 8;
    const rad = 10 + (i % 5) * 8;
    const g = oCtx.createRadialGradient(px, py, 1, px, py, rad);
    g.addColorStop(0, i % 2 === 0 ? 'rgba(24, 34, 31, 0.24)' : 'rgba(110, 132, 122, 0.18)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    oCtx.fillStyle = g;
    oCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }
  const oilTex = new THREE.CanvasTexture(oilCanvas);
  oilTex.colorSpace = THREE.SRGBColorSpace;
  oilTex.wrapS = THREE.RepeatWrapping;
  oilTex.wrapT = THREE.RepeatWrapping;
  oilTex.repeat.set(2.2, 2.2);
  const raftCanvasDetail = tiled(T.tarpDetail, 1 / 0.65, 1 / 0.65);
  M.raftCanvas = new THREE.MeshStandardMaterial({
    map: oilTex,
    bumpMap: raftCanvasDetail,
    bumpScale: 0.052,
    roughnessMap: raftCanvasDetail,
    roughness: 0.50,
    metalness: 0.04,
    color: '#bdd0c8',
    emissive: '#1d2724',
    emissiveIntensity: 0.28,
    vertexColors: true,
    side: THREE.DoubleSide,
    envMapIntensity: 0.72,
  });

  M.sand =
    shared.sand ||
    new THREE.MeshStandardMaterial({
      color: '#d8c4a0',
      roughness: 0.92,
      metalness: 0.02,
      vertexColors: true,
      envMapIntensity: 0.45,
    });

  // Real knotted hemp fishing net alpha-cutout texture (zero solid flat grey board!)
  const netCanvas = document.createElement('canvas');
  netCanvas.width = 256;
  netCanvas.height = 256;
  const nCtx = netCanvas.getContext('2d');
  nCtx.clearRect(0, 0, 256, 256);
  nCtx.strokeStyle = 'rgba(132, 118, 88, 0.92)';
  nCtx.lineWidth = 3.2;
  const cell = 24;
  for (let i = -256; i <= 512; i += cell) {
    nCtx.beginPath();
    nCtx.moveTo(i, 0);
    nCtx.lineTo(i + 256, 256);
    nCtx.stroke();
    nCtx.beginPath();
    nCtx.moveTo(i, 256);
    nCtx.lineTo(i + 256, 0);
    nCtx.stroke();
  }
  nCtx.fillStyle = 'rgba(164, 146, 108, 0.96)';
  for (let y = 0; y <= 256; y += cell / 2) {
    for (let x = 0; x <= 256; x += cell / 2) {
      if (((x + y) / (cell / 2)) % 2 === 0) {
        nCtx.beginPath();
        nCtx.arc(x, y, 2.4, 0, TAU);
        nCtx.fill();
      }
    }
  }
  const netTex = new THREE.CanvasTexture(netCanvas);
  netTex.colorSpace = THREE.SRGBColorSpace;
  netTex.wrapS = THREE.RepeatWrapping;
  netTex.wrapT = THREE.RepeatWrapping;
  netTex.repeat.set(2.2, 1.8);
  M.net = new THREE.MeshStandardMaterial({
    map: netTex,
    alphaTest: 0.35,
    transparent: true,
    roughness: 0.94,
    metalness: 0.0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.18,
  });

  const bambooDetail = tiled(T.bambooDetail, 1 / 0.62, 1 / 0.62);
  M.bamboo = new THREE.MeshStandardMaterial({
    map: tiled(T.bambooMap, 1 / 0.62, 1 / 0.62),
    bumpMap: bambooDetail,
    bumpScale: 0.035,
    roughnessMap: bambooDetail,
    roughness: 1,
    color: '#c9b98a',
    vertexColors: true,
    envMapIntensity: 0.55,
  });

  const driftDetail = tiled(T.driftDetail, 1 / 1.55, 1 / 1.55);
  M.drift = new THREE.MeshStandardMaterial({
    map: tiled(T.driftMap, 1 / 1.55, 1 / 1.55),
    bumpMap: driftDetail,
    bumpScale: 0.065,
    roughnessMap: driftDetail,
    roughness: 1,
    color: '#c4b49b',
    vertexColors: true,
    envMapIntensity: 0.6,
  });

  const hideDetail = tiled(T.hideDetail, 1 / 1.15, 1 / 1.15);
  M.hide = new THREE.MeshStandardMaterial({
    map: tiled(T.hideMap, 1 / 1.15, 1 / 1.15),
    bumpMap: hideDetail,
    bumpScale: 0.075,
    roughness: 1,
    color: '#c3a582',
    vertexColors: true,
    side: THREE.DoubleSide,
    envMapIntensity: 0.12,
  });

  const matDetail = tiled(T.matDetail, 1 / 0.75, 1 / 0.75);
  M.mat = new THREE.MeshStandardMaterial({
    map: tiled(T.matMap, 1 / 0.75, 1 / 0.75),
    bumpMap: matDetail,
    bumpScale: 0.05,
    roughness: 1,
    color: '#c2b189',
    vertexColors: true,
    side: THREE.DoubleSide,
    envMapIntensity: 0.22,
  });

  const clayDetail = tiled(T.clayDetail, 1 / 0.5, 1 / 0.5);
  M.clay = new THREE.MeshStandardMaterial({
    map: tiled(T.clayMap, 1 / 0.5, 1 / 0.5),
    bumpMap: clayDetail,
    bumpScale: 0.025,
    roughnessMap: clayDetail,
    roughness: 1,
    color: '#b78a68',
    vertexColors: true,
    envMapIntensity: 0.22,
  });
  M.clayDark = new THREE.MeshStandardMaterial({
    map: tiled(T.clayMap, 1 / 0.5, 1 / 0.5, 0.7),
    bumpMap: clayDetail,
    bumpScale: 0.025,
    roughness: 1,
    color: '#7f5c48',
    vertexColors: true,
    envMapIntensity: 0.16,
  });

  const shellDetail = tiled(T.shellDetail, 1 / 0.3, 1 / 0.3);
  M.shell = new THREE.MeshPhysicalMaterial({
    map: tiled(T.shellMap, 1 / 0.3, 1 / 0.3),
    bumpMap: shellDetail,
    bumpScale: 0.012,
    roughnessMap: shellDetail,
    roughness: 1,
    color: '#e8dcc2',
    vertexColors: true,
    clearcoat: 0.55,
    clearcoatRoughness: 0.4,
    iridescence: 0.45,
    iridescenceIOR: 1.3,
    envMapIntensity: 0.9,
  });

  const patchDetail = tiled(T.patchDetail, 1 / 0.95, 1 / 0.95);
  M.patch = new THREE.MeshStandardMaterial({
    map: tiled(T.patchMap, 1 / 0.95, 1 / 0.95),
    bumpMap: patchDetail,
    bumpScale: 0.045,
    roughness: 1,
    color: '#c8b696',
    vertexColors: true,
    side: THREE.DoubleSide,
    envMapIntensity: 0.18,
  });

  const tarpDetail = tiled(T.tarpDetail, 1 / 0.8, 1 / 0.8);
  M.tarp = new THREE.MeshPhysicalMaterial({
    map: tiled(T.tarpMap, 1 / 0.8, 1 / 0.8),
    bumpMap: tarpDetail,
    bumpScale: 0.055,
    roughness: 1,
    color: '#c0b393',
    vertexColors: true,
    side: THREE.DoubleSide,
    sheen: 0.3,
    sheenColor: new THREE.Color('#c7b891'),
    sheenRoughness: 0.9,
    envMapIntensity: 0.3,
  });

  const fishDetail = tiled(T.fishDetail, 1 / 0.45, 1 / 0.45);
  M.fish = new THREE.MeshStandardMaterial({
    map: tiled(T.fishMap, 1 / 0.45, 1 / 0.45),
    bumpMap: fishDetail,
    bumpScale: 0.02,
    roughness: 0.72,
    color: '#c9c0a8',
    vertexColors: true,
    side: THREE.DoubleSide,
    envMapIntensity: 0.35,
  });

  M.fern = shared.fern || new THREE.MeshStandardMaterial({
    map: T.fernMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 1,
    color: '#b9c495',
    envMapIntensity: 0.2,
  });
  M.leaf = shared.leaf || new THREE.MeshStandardMaterial({
    map: T.leafMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 1,
    color: '#b2be8e',
    envMapIntensity: 0.3,
  });
  const vineDetail = tiled(T.bambooDetail, 1 / 0.4, 1 / 0.4);
  M.vine = shared.vine || new THREE.MeshStandardMaterial({
    map: tiled(T.bambooMap, 1 / 0.4, 1 / 0.4),
    bumpMap: vineDetail,
    bumpScale: 0.02,
    roughness: 1,
    color: '#77874f',
    vertexColors: true,
    envMapIntensity: 0.25,
  });

  // Shared card materials from the texture bundle; fall back locally when a key
  // is absent so the boulder life still renders on older material sets.
  M.flower = shared.flower || M.leaf;
  M.branch = shared.branch || M.leaf;

  M.ember = new THREE.MeshStandardMaterial({
    color: '#ffa24e',
    emissive: '#ff6a1c',
    emissiveIntensity: 2.6,
    roughness: 0.9,
  });
  M.candle = new THREE.MeshStandardMaterial({
    color: '#e7d4a8',
    emissive: '#ffb170',
    emissiveIntensity: 0.32,
    roughness: 0.8,
  });
  M.lanternShell = new THREE.MeshStandardMaterial({
    map: tiled(T.tarpMap, 3.2, 3.2, 0.4),
    color: '#d8a66d',
    emissive: '#ff8d3c',
    emissiveIntensity: 0.26,
    transparent: true,
    opacity: 0.42,
    roughness: 0.72,
    metalness: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
    envMapIntensity: 0.2,
  });
  M.lanternGlow = new THREE.SpriteMaterial({
    map: T.glowMap,
    color: '#ff9c4f',
    transparent: true,
    opacity: 0.2,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  M.fireGlow = new THREE.SpriteMaterial({
    map: T.glowMap,
    color: '#ff7a35',
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  return M;
}

// ---------------------------------------------------------------------------
// Batch helper
// ---------------------------------------------------------------------------
// Everything static is merged per material. The custom shelf/boulder meshes are
// non-indexed, so normalise every geometry before merging.
// ---------------------------------------------------------------------------

class RefugeBag {
  constructor() {
    this.groups = new Map();
  }

  add(material, geometry) {
    if (!geometry) return;
    let geo = geometry;
    // Give raw primitives their metre-scale UVs while the geometry still knows
    // what it is (toNonIndexed drops the primitive type/parameters).
    if (!geo.getAttribute('color')) attachColor(geo, '#ffffff', 0);
    if (geo.index) {
      const flat = geo.toNonIndexed();
      geo.dispose();
      geo = flat;
    }
    if (!geo.getAttribute('uv')) {
      const pos = geo.getAttribute('position');
      const uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        uv[i * 2] = pos.getX(i) * 0.3 + pos.getZ(i) * 0.11;
        uv[i * 2 + 1] = pos.getY(i) * 0.3 + pos.getZ(i) * 0.17;
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    for (const name of Object.keys(geo.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') geo.deleteAttribute(name);
    }
    if (!this.groups.has(material)) this.groups.set(material, []);
    this.groups.get(material).push(geo);
  }

  build(materials, parent, { cast = true, receive = true } = {}) {
    for (const [key, list] of this.groups) {
      const material = materials[key];
      if (!material) {
        list.forEach((g) => g.dispose());
        continue;
      }
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      mesh.name = 'refuge-' + key;
      parent.add(mesh);
    }
    this.groups.clear();
  }
}

function bagBox(bag, material, w, h, d, x, y, z, rx, ry, rz, color, variation = 0.04) {
  bag.add(material, box(w, h, d, x, y, z, rx || 0, ry || 0, rz || 0, color || '#ffffff', variation));
}

function bagCyl(bag, material, rt, rb, h, segments, x, y, z, rx, ry, rz, color, variation = 0.04, open = false) {
  bag.add(material, cylinder(rt, rb, h, segments, x, y, z, rx || 0, ry || 0, rz || 0, color || '#ffffff', variation, open));
}

function bagStrut(bag, material, a, b, radius, color, segments = 6, variation = 0.04) {
  bag.add(material, strut(a, b, radius, color, segments, variation));
}

// ---------------------------------------------------------------------------
// The giant sea boulder
// ---------------------------------------------------------------------------
// A hand-authored silhouette profile rather than a scaled sphere: it rises out
// of the surf, narrows at the ledge, then leans back out over the shelter before
// tapering to a storm-broken peak at ~18 m. The west flank is the cliff the
// lean-to is nested against; the ledge is a natural terrace at its foot.
// ---------------------------------------------------------------------------

const BOULDER_PROFILE = [
  // [y, centreX, centreZ, radiusX, radiusZ]
  [-4.4, 20.55, 3.2, 5.0, 4.9],
  [-2.6, 20.62, 3.2, 4.7, 4.6],
  [-0.6, 20.7, 3.2, 4.3, 4.15],
  [1.4, 20.82, 3.2, 3.85, 3.72],
  [3.4, 20.95, 3.2, 3.25, 3.25],
  [5.4, 21.18, 3.24, 2.65, 2.86],
  [7.0, 21.45, 3.26, 1.75, 2.55],
  [8.3, 21.5, 3.24, 1.55, 2.42],
  [9.6, 21.3, 3.2, 1.75, 2.44],
  [11.0, 21.05, 3.16, 2.05, 2.5],
  [12.4, 20.85, 3.12, 2.2, 2.5],
  [13.8, 20.68, 3.08, 1.95, 2.3],
  [15.1, 20.55, 3.06, 1.55, 1.9],
  [16.2, 20.45, 3.06, 1.2, 1.45],
  [17.1, 20.38, 3.08, 0.9, 1.05],
  [17.8, 20.34, 3.1, 0.55, 0.62],
  [18.15, 20.32, 3.12, 0.26, 0.3],
];

function sampleBoulderProfile(t) {
  const profile = BOULDER_PROFILE;
  const n = profile.length;
  const f = clamp(t, 0, 1) * (n - 1);
  const i = Math.min(n - 2, Math.floor(f));
  const u = f - i;
  const p0 = profile[Math.max(0, i - 1)];
  const p1 = profile[i];
  const p2 = profile[i + 1];
  const p3 = profile[Math.min(n - 1, i + 2)];
  const cr = (a, b, c, d) => {
    const u2 = u * u;
    const u3 = u2 * u;
    return 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3);
  };
  return {
    y: lerp(p1[0], p2[0], u),
    cx: cr(p0[1], p1[1], p2[1], p3[1]),
    cz: cr(p0[2], p1[2], p2[2], p3[2]),
    rx: Math.max(0.04, cr(p0[3], p1[3], p2[3], p3[3])),
    rz: Math.max(0.04, cr(p0[4], p1[4], p2[4], p3[4])),
  };
}

function buildBoulder(bag) {
  const segs = 88;
  const levels = 54;
  const positions = [];
  const uvs = [];
  const colors = [];
  const rings = [];

  for (let i = 0; i <= levels; i++) {
    const t = i / levels;
    const prof = sampleBoulderProfile(t);
    const ring = [];
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * TAU;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const n =
        (fbm2(ca * 2.2 + t * 3.9 + 4.3, sa * 2.2 - t * 3.1 - 2.1, 4) - 0.5) * 0.44 +
        Math.sin(a * 3 + t * 3.1 + 0.4) * 0.055 +
        Math.sin(a * 8 - t * 2.4) * 0.028 +
        Math.sin(a * 14 + t * 6.4) * 0.014;
      // Sculpted layered basalt cliff shelves & vertical fracture clefts (craggy, never smooth!)
      const shelf = Math.max(0, Math.sin(a * 4 + t * 11.4) - 0.78) * 0.36;
      const strataStep = Math.sin(prof.y * 2.4 + n * 4.2) * 0.032;
      const cleft = -Math.pow(1 - Math.abs(Math.sin(a * 5.0 + t * 2.2)), 4.0) * 0.065;
      const rx = prof.rx * (1 + n + shelf + strataStep + cleft);
      const rz = prof.rz * (1 + n * 0.86 + shelf * 0.58 + strataStep + cleft * 0.8);
      const x = prof.cx + ca * rx + Math.sin(t * 3.1) * 0.2;
      const z = prof.cz + sa * rz + Math.cos(t * 2.2 + 1.4) * 0.14;
      positions.push(x, prof.y, z);
      // Cylindrical-ish UV so the rock texture does not smear down the face.
      uvs.push((j / segs) * TAU * 0.95, prof.y * 0.22);
      const n2 = fbm2(x * 0.4 + 7.1, z * 0.4 + prof.y * 0.16, 3);
      const strata = Math.sin(prof.y * 1.7 + n2 * 3.2) * 0.5 + 0.5;
      _c.setRGB(0.3, 0.312, 0.296);
      _c.lerp(new THREE.Color('#63645a'), clamp((prof.y - 5) / 13, 0, 1) * 0.3 + n2 * 0.18);
      _c.lerp(new THREE.Color('#182226'), clamp((2.6 - prof.y) / 4.2, 0, 1) * 0.66);
      _c.lerp(new THREE.Color('#807d70'), clamp((prof.y - 14) / 4, 0, 1) * 0.25);
      const mossMask = clamp((n2 - 0.42) * 2.4, 0, 1) * clamp((prof.y - 7.2) / 4.5, 0, 1);
      _c.lerp(new THREE.Color('#43592b'), mossMask * 0.66);
      const streak = clamp((Math.sin(a * 9 + 1.3) * 0.5 + 0.5) * (n2 * 0.7 + 0.3), 0, 1);
      _c.multiplyScalar(0.9 + streak * 0.16 - strata * 0.04);
      colors.push(_c.r, _c.g, _c.b);
      ring.push(positions.length / 3 - 1);
    }
    rings.push(ring);
  }

  const topProfile = sampleBoulderProfile(1);
  const topIdx = positions.length / 3;
  positions.push(topProfile.cx + 0.1, topProfile.y + 0.24, topProfile.cz);
  uvs.push((topProfile.cx + topProfile.cz) * 0.13, (topProfile.y + topProfile.cz) * 0.13);
  colors.push(0.42, 0.43, 0.39);
  const botProfile = sampleBoulderProfile(0);
  const botIdx = positions.length / 3;
  positions.push(botProfile.cx, botProfile.y - 0.9, botProfile.cz);
  uvs.push((botProfile.cx + botProfile.cz) * 0.13, (botProfile.y + botProfile.cz) * 0.13);
  colors.push(0.08, 0.1, 0.11);

  const indices = [];
  const levelY = [];
  for (let i = 0; i <= levels; i++) levelY.push(sampleBoulderProfile(i / levels).y);
  for (let i = 0; i < levels; i++) {
    const yMid = (levelY[i] + levelY[i + 1]) * 0.5;
    for (let j = 0; j < segs; j++) {
      // Cut a doorway into the south-west flank for the cave chamber.
      const aMid = ((j + 0.5) / segs) * TAU;
      if (aMid > 0.9 && aMid < 1.75 && yMid > 9.12 && yMid < 12.02) continue;
      const j1 = (j + 1) % segs;
      const a0 = rings[i][j];
      const a1 = rings[i][j1];
      const b0 = rings[i + 1][j];
      const b1 = rings[i + 1][j1];
      indices.push(a0, b0, a1, a1, b0, b1);
    }
  }
  const topRing = rings[levels];
  for (let j = 0; j < segs; j++) indices.push(topIdx, topRing[(j + 1) % segs], topRing[j]);
  const bottomRing = rings[0];
  for (let j = 0; j < segs; j++) indices.push(botIdx, bottomRing[j], bottomRing[(j + 1) % segs]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  bag.add('rock', geo);
}

/** Broken shoulders and buttresses that carry the shelf and meet the sea. */
function buildBoulderShoulders(bag) {
  // Grounded buttresses under the northern/western ledge — deeply rooted below seabed, clear of the fine-sand cove & boat channel.
  bag.add(
    'rock',
    stoneBlob({ detail: 3, sx: 2.2, sy: 4.2, sz: 2.4, seed: 41.7, jag: 1.9, x: 16.2, y: 1.6, z: 3.4, ry: 0.5, color: '#4c4c45', moss: 0.35, wet: 0.5 })
  );
  bag.add(
    'rock',
    stoneBlob({ detail: 3, sx: 1.5, sy: 3.8, sz: 1.35, seed: 8.3, jag: 2.1, x: 17.4, y: 1.6, z: 5.2, ry: 1.2, color: '#474740', moss: 0.25, wet: 0.55 })
  );
  bag.add(
    'rock',
    stoneBlob({ detail: 3, sx: 1.35, sy: 3.6, sz: 1.25, seed: 57.1, jag: 2.0, x: 16.1, y: 1.4, z: 0.8, ry: 2.3, color: '#45453e', moss: 0.2, wet: 0.5 })
  );
  // Deeply rooted sea-level stacks around the giant's east/north foot (extending down below y = -2.5 so nothing floats).
  bag.add(
    'rock',
    stoneBlob({ detail: 3, sx: 2.6, sy: 3.2, sz: 2.3, seed: 12.9, jag: 2.4, x: 25.0, y: -0.35, z: 4.6, ry: 0.8, color: '#3f4039', moss: 0.1, wet: 0.75 })
  );
  bag.add(
    'rock',
    stoneBlob({ detail: 3, sx: 1.9, sy: 2.8, sz: 2.2, seed: 30.5, jag: 2.6, x: 23.6, y: -0.5, z: 0.2, ry: 1.6, color: '#3b3c36', moss: 0, wet: 0.8 })
  );
  // A broken spur on the north face, high enough to frame the peak.
  bag.add(
    'rock',
    stoneBlob({ detail: 2, sx: 1.5, sy: 2.9, sz: 1.3, seed: 44.2, jag: 2.1, x: 23.6, y: 9.4, z: 0.9, ry: 0.7, rz: 0.24, color: '#4f5047', moss: 0.45 })
  );
  bag.add(
    'rock',
    stoneBlob({ detail: 2, sx: 1.1, sy: 2.2, sz: 1.0, seed: 64.8, jag: 2.3, x: 22.8, y: 13.2, z: 5.4, ry: 1.9, rz: -0.18, color: '#55554b', moss: 0.35 })
  );
}

/** A point on the boulder face at profile parameter t and compass angle a. */
function boulderSurfacePoint(t, a, out = 0.02) {
  const prof = sampleBoulderProfile(t);
  return new THREE.Vector3(
    prof.cx + Math.cos(a) * (prof.rx + out) + Math.sin(t * 3.1) * 0.2,
    prof.y,
    prof.cz + Math.sin(a) * (prof.rz + out * 0.5) + Math.cos(t * 2.2 + 1.4) * 0.14
  );
}

/** Mossy ledges and weathered shelves on the great boulder's faces. */
function buildBoulderDressing(bag) {
  const rng = rngFor(0x71d3);
  // Flat, irregular moss / lichen crusts that follow the rock — no raised pads.
  const crusts = [
    [0.62, Math.PI * 1.12, 0.44, 'moss', ['#39452a', '#57663e', '#6c7c50']],
    [0.69, Math.PI * 0.92, 0.5, 'moss', ['#384429', '#55643d', '#6a7a4e']],
    [0.76, Math.PI * 1.05, 0.36, 'rock', ['#575b4d', '#6c705f', '#7e8271']],
    [0.84, Math.PI * 0.96, 0.3, 'moss', ['#3a462b', '#58673e', '#6d7d50']],
    [0.72, Math.PI * 1.22, 0.32, 'moss', ['#39452a', '#57663e', '#6c7c50']],
    [0.66, Math.PI * 0.84, 0.28, 'rock', ['#545848', '#696d5c', '#7b7f6e']],
    [0.8, 0.22, 0.4, 'rock', ['#575b4d', '#6c705f', '#7e8271']],
    [0.7, -0.52, 0.34, 'moss', ['#39452a', '#57663e', '#6c7c50']],
    [0.9, Math.PI * 1.02, 0.26, 'moss', ['#3b472c', '#596840', '#6e7e51']],
  ];
  for (let i = 0; i < crusts.length; i++) {
    const [t, a, size, mat, colors] = crusts[i];
    addLichenPatch(bag, t, a, size, 900 + i * 7.7, mat, colors);
    // Companion patch so each colony is irregular rather than one clean blob.
    if (i % 2 === 0) {
      addLichenPatch(bag, t - 0.02, a + 0.12, size * (0.35 + rng() * 0.25), 940 + i * 3.1, mat, colors);
    }
  }
}

// ---------------------------------------------------------------------------
// The natural shelf / walkable ledge
// ---------------------------------------------------------------------------
// A rough stone terrace cut into the boulder's western flank. The top is
// deliberately near-flat (it is walked on) while the silhouette, rim and
// underside stay irregular. Top surface is a polar grid so the outline can be
// ragged without straight texture seams.
// ---------------------------------------------------------------------------

function buildLedge(bag) {
  const segs = 60;
  const radialRings = 12;
  const positions = [];
  const uvs = [];
  const colors = [];

  // Most of the shelf is walked on, so the top stays within a few centimetres
  // of 7.75; only the last 14 % of the radius droops into the rim.
  const rimHeight = (a, t, n) => {
    if (t < 0.86) return LEDGE_Y + (n - 0.5) * 0.06 + Math.sin(a * 6 + 1.2) * 0.014;
    const edge = (t - 0.86) / 0.14;
    return LEDGE_Y + (n - 0.5) * 0.08 - edge * edge * 0.17;
  };

  const ledgePoint = (a, t) => {
    const n = fbm2(Math.cos(a) * 2.1 + 3.3, Math.sin(a) * 2.1 - 1.7, 3);
    const ragged =
      1 +
      (n - 0.5) * 0.3 +
      Math.sin(a * 5 + 0.9) * 0.035 +
      Math.sin(a * 9 - 1.3) * 0.02 +
      Math.sin(a * 13 + 0.2) * 0.012;
    const rr = t * ragged;
    const x = LEDGE.cx + Math.cos(a) * LEDGE.rx * rr;
    const z = LEDGE.cz + Math.sin(a) * LEDGE.rz * rr;
    const y = rimHeight(a, t, n);
    return new THREE.Vector3(x, y, z);
  };

  const pushVertex = (p, colorArr) => {
    positions.push(p.x, p.y, p.z);
    uvs.push(p.x * 0.16 + p.z * 0.05, p.z * 0.16 - p.y * 0.02);
    colors.push(colorArr[0], colorArr[1], colorArr[2]);
    return positions.length / 3 - 1;
  };

  const topColor = (p) => {
    const n = fbm2(p.x * 0.55 + 2.2, p.z * 0.55 - 5.1, 3);
    const rad = Math.hypot((p.x - LEDGE.cx) / LEDGE.rx, (p.z - LEDGE.cz) / LEDGE.rz);
    const wetRim = clamp((rad - 0.76) * 3.0, 0, 1);
    _c.setRGB(0.38, 0.385, 0.36);
    _c.lerp(new THREE.Color('#6f7063'), n * 0.24 + 0.05);
    _c.lerp(new THREE.Color('#3f463d'), wetRim * 0.55);
    _c.lerp(new THREE.Color('#2a3233'), wetRim * 0.3);
    const moss = clamp((n - 0.4) * 2.4, 0, 1) * (wetRim * 0.7 + 0.22);
    _c.lerp(new THREE.Color('#4c6330'), moss * 0.6);
    _c.multiplyScalar(0.9 + hash(p.x * 3.1 + p.z * 7.7) * 0.2);
    return [_c.r, _c.g, _c.b];
  };

  const underColor = (p) => {
    _c.setRGB(0.2, 0.21, 0.205);
    _c.lerp(new THREE.Color('#0e1416'), clamp((LEDGE_Y - p.y) / 1.8, 0, 1) * 0.75);
    return [_c.r, _c.g, _c.b];
  };

  const centre = new THREE.Vector3(LEDGE.cx, LEDGE_Y + 0.02, LEDGE.cz);
  const centreIdx = pushVertex(centre, topColor(centre));
  const topRings = [];
  for (let r = 1; r <= radialRings; r++) {
    const ring = [];
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * TAU;
      const p = ledgePoint(a, r / radialRings);
      ring.push(pushVertex(p, topColor(p)));
    }
    topRings.push(ring);
  }

  const indices = [];
  const firstRing = topRings[0];
  for (let j = 0; j < segs; j++) indices.push(centreIdx, firstRing[(j + 1) % segs], firstRing[j]);
  for (let r = 1; r < radialRings; r++) {
    const inner = topRings[r - 1];
    const outer = topRings[r];
    for (let j = 0; j < segs; j++) {
      const j1 = (j + 1) % segs;
      const a = inner[j];
      const b = outer[j];
      const c = outer[j1];
      const d = inner[j1];
      indices.push(a, d, b, d, c, b);
    }
  }

  // Rim skirt and dark underside so the shelf reads as a rock slab, not a float.
  const rimPts = [];
  for (let j = 0; j < segs; j++) rimPts.push(ledgePoint((j / segs) * TAU, 1));
  const rimIdx = topRings[radialRings - 1];
  const lowerIdx = [];
  const innerIdx = [];
  for (let j = 0; j < segs; j++) {
    const p = rimPts[j];
    const dx = p.x - LEDGE.cx;
    const dz = p.z - LEDGE.cz;
    const low = new THREE.Vector3(
      LEDGE.cx + dx * 0.93 + (hash(p.x) - 0.5) * 0.2,
      LEDGE_Y - 1.0 - fbm2(p.x * 0.5, p.z * 0.5, 2) * 0.45,
      LEDGE.cz + dz * 0.93 + (hash(p.z) - 0.5) * 0.2
    );
    lowerIdx.push(pushVertex(low, underColor(low)));
    const inn = new THREE.Vector3(LEDGE.cx + dx * 0.52, LEDGE_Y - 1.9 - hash(j * 3.7) * 0.3, LEDGE.cz + dz * 0.52);
    innerIdx.push(pushVertex(inn, underColor(inn)));
  }
  for (let j = 0; j < segs; j++) {
    const j1 = (j + 1) % segs;
    const r0 = rimIdx[j];
    const r1 = rimIdx[j1];
    const l0 = lowerIdx[j];
    const l1 = lowerIdx[j1];
    const m0 = innerIdx[j];
    const m1 = innerIdx[j1];
    indices.push(r0, r1, l0, r1, l1, l0);
    indices.push(l0, m0, l1, l1, m0, m1);
  }
  const bottomCentre = new THREE.Vector3(LEDGE.cx + 1.1, LEDGE_Y - 2.4, LEDGE.cz);
  const bottomIdx = pushVertex(bottomCentre, underColor(bottomCentre));
  for (let j = 0; j < segs; j++) indices.push(bottomIdx, innerIdx[j], innerIdx[(j + 1) % segs]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  bag.add('rock', geo);

  // Broken rock teeth hanging under the rim so the shelf reads as a weathered
  // slab rather than a wing. Mostly on the seaward (west/south) arc.
  const toothRng = rngFor(0x3c61);
  for (let i = 0; i < 9; i++) {
    const a = randRange(toothRng, 1.85, 4.45);
    const p = ledgePoint(a, 0.93);
    bag.add(
      'rock',
      stoneBlob({
        detail: 2,
        sx: randRange(toothRng, 0.18, 0.42),
        sy: randRange(toothRng, 0.45, 1.25),
        sz: randRange(toothRng, 0.18, 0.4),
        seed: 1010 + i * 6.1,
        jag: 2.3,
        x: p.x - Math.cos(a) * 0.12,
        y: LEDGE_Y - 0.3 - randRange(toothRng, 0.15, 0.95),
        z: p.z - Math.sin(a) * 0.12,
        ry: toothRng() * TAU,
        rz: (toothRng() - 0.5) * 0.4,
        color: '#4b4c44',
        moss: 0.15,
        wet: 0.3,
      })
    );
  }
  // A couple of broken slabs on the underside.
  for (let i = 0; i < 4; i++) {
    const a = randRange(toothRng, 2.1, 4.1);
    const p = ledgePoint(a, 0.78);
    bag.add(
      'rock',
      stoneBlob({
        detail: 1,
        sx: randRange(toothRng, 0.3, 0.6),
        sy: randRange(toothRng, 0.12, 0.24),
        sz: randRange(toothRng, 0.28, 0.5),
        seed: 1060 + i * 4.4,
        jag: 2.0,
        x: p.x,
        y: LEDGE_Y - randRange(toothRng, 0.55, 1.15),
        z: p.z,
        ry: toothRng() * TAU,
        rz: (toothRng() - 0.5) * 0.5,
        color: '#44453e',
        wet: 0.4,
      })
    );
  }

  // Cracks and slabs on the surface: dark seams plus a few raised stone plates.
  const crackRng = rngFor(0x2b91);
  for (let i = 0; i < 12; i++) {
    const a = crackRng() * TAU;
    const t = randRange(crackRng, 0.25, 0.9);
    const x = LEDGE.cx + Math.cos(a) * LEDGE.rx * t;
    const z = LEDGE.cz + Math.sin(a) * LEDGE.rz * t;
    const len = randRange(crackRng, 0.5, 1.6);
    const ang = crackRng() * TAU;
    bag.add(
      'rock',
      box(len, 0.012, 0.035, x, LEDGE_Y + 0.026, z, 0, ang, 0, '#262b26', 0.03)
    );
  }
  const plateRng = rngFor(0x6d27);
  for (let i = 0; i < 9; i++) {
    const a = plateRng() * TAU;
    const t = randRange(plateRng, 0.3, 0.82);
    bag.add(
      'rock',
      stoneBlob({
        detail: 1,
        sx: randRange(plateRng, 0.28, 0.7),
        sy: randRange(plateRng, 0.02, 0.045),
        sz: randRange(plateRng, 0.22, 0.55),
        seed: 3.1 + i * 9.7,
        jag: 1.8,
        x: LEDGE.cx + Math.cos(a) * LEDGE.rx * t,
        y: LEDGE_Y + 0.01,
        z: LEDGE.cz + Math.sin(a) * LEDGE.rz * t,
        ry: plateRng() * TAU,
        color: '#5d5d52',
        moss: 0.25,
      })
    );
  }
  // Moss rugs along the rim and under the lee of the boulder.
  const mossRng = rngFor(0x5c0d);
  const mossSpots = [
    [15.4, 1.0, 0.5, 0.34],
    [15.7, 5.7, 0.62, 0.32],
    [17.6, 6.0, 0.5, 0.26],
    [20.0, 5.8, 0.6, 0.3],
    [20.3, 0.7, 0.55, 0.3],
    [16.4, 0.35, 0.45, 0.2],
  ];
  for (let i = 0; i < mossSpots.length; i++) {
    const [x, z, rx, rz] = mossSpots[i];
    bag.add(
      'moss',
      stoneBlob({
        detail: 1,
        sx: rx,
        sy: 0.035,
        sz: rz,
        seed: 7.7 + i * 3.3,
        jag: 2.2,
        x,
        y: LEDGE_Y + 0.012,
        z,
        ry: mossRng() * TAU,
        color: '#5f7043',
        moss: 0.9,
      })
    );
  }
}

// ---------------------------------------------------------------------------
// Generic helpers for hand-built cloth / leaf / rock surfaces
// ---------------------------------------------------------------------------

/** Add a parametric quad grid (smooth-shaded, indexed) to a batch. */
/** Add a parametric quad grid. `flip` reverses the winding (for inside faces). */
function addQuadGrid(bag, material, nx, ny, pointFn, uvFn, colorFn, flip = false) {
  const stride = nx + 1;
  const positions = [];
  const uvs = [];
  const colors = [];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const p = pointFn(i, j);
      positions.push(p.x, p.y, p.z);
      const t = uvFn(i, j);
      uvs.push(t[0], t[1]);
      if (colorFn) {
        const c = colorFn(i, j);
        colors.push(c[0], c[1], c[2]);
      }
    }
  }
  const indices = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      if (flip) indices.push(a, b, c, b, d, c);
      else indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (colorFn) geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  bag.add(material, geo);
  return geo;
}

function tint(hex, mul = 1) {
  _c.set(hex);
  if (mul !== 1) _c.multiplyScalar(mul);
  return [_c.r, _c.g, _c.b];
}

function colorFnFrom(hexes, rng, jitter = 0.12) {
  return () => {
    const base = tint(hexes[(rng() * hexes.length) | 0]);
    const k = 1 + (rng() * 2 - 1) * jitter;
    return [base[0] * k, base[1] * k, base[2] * k];
  };
}

/** A tube following a curve with a ragged, natural radius. */
function vineTube(points, radius = 0.02, segments = 16, radialSegments = 5) {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, segments, radius, radialSegments, false);
  attachColor(geo, '#4c5a35', 0.06);
  return geo;
}

// ---------------------------------------------------------------------------
// The ledge floor: split bamboo deck over the raw rock
// ---------------------------------------------------------------------------

function buildShelterFloor(bag) {
  const floorY = SHELTER.floorY;
  const rng = rngFor(0x4d19);

  // Joists across the slope of the shelf.
  for (const z of [0.7, 2.1, 3.5, 4.9, 5.65]) {
    bagStrut(bag, 'timber', new THREE.Vector3(16.12, floorY - 0.1, z), new THREE.Vector3(20.16, floorY - 0.13, z), 0.065, '#8c7a5e', 6, 0.06);
  }
  // Edge logs.
  bagStrut(bag, 'timber', new THREE.Vector3(16.2, floorY - 0.02, 0.42), new THREE.Vector3(16.2, floorY - 0.02, 5.72), 0.115, '#8a795d', 7, 0.05);
  bagStrut(bag, 'timber', new THREE.Vector3(20.02, floorY - 0.03, 0.38), new THREE.Vector3(20.02, floorY - 0.03, 5.76), 0.1, '#7d6e54', 7, 0.05);

  // Split bamboo / driftwood floor poles laid along z. Each pole is a little
  // different: radius, height and wobble all vary.
  const poles = 15;
  for (let i = 0; i < poles; i++) {
    const t = i / (poles - 1);
    const x = 16.3 + t * 3.62 + (rng() - 0.5) * 0.035;
    const y = floorY + (rng() - 0.5) * 0.024;
    const len = 5.3 + (rng() - 0.5) * 0.16;
    const zc = 3.12 + (rng() - 0.5) * 0.04;
    const r = 0.062 + rng() * 0.028;
    const mat = i % 4 === 0 ? 'timber' : 'bamboo';
    bagCyl(bag, mat, r, r * (0.94 + rng() * 0.1), len, 6, x, y, zc, Math.PI / 2, 0, (rng() - 0.5) * 0.02, i % 3 ? '#b9a374' : '#9a8463', 0.06, false);
  }
  // Cross-ties holding the poles together.
  for (const z of [1.1, 3.3, 4.6, 5.55]) {
    bagCyl(bag, 'bamboo', 0.03, 0.03, 3.9, 5, 18.16, floorY + 0.09, z, 0, 0, Math.PI / 2 + (rng() - 0.5) * 0.03, '#a38f66', 0.05, true);
    for (let k = 0; k < 4; k++) {
      const tor = new THREE.TorusGeometry(0.045, 0.011, 4, 8);
      attachColor(tor, '#8a734c', 0.04);
      tor.rotateX(Math.PI / 2);
      tor.translate(16.6 + k * 1.0, floorY + 0.1, z);
      bag.add('rope', tor);
    }
  }

  // Loose end poles poking out over the ledge, a hand-made detail.
  for (let i = 0; i < 5; i++) {
    const z = randRange(rng, 0.6, 5.0);
    bagStrut(
      bag,
      'bamboo',
      new THREE.Vector3(20.0, floorY + 0.02, z),
      new THREE.Vector3(20.0 + randRange(rng, 0.25, 0.55), floorY - 0.05 - rng() * 0.12, z + randRange(rng, -0.18, 0.18)),
      0.055,
      '#a79066',
      5,
      0.06
    );
  }

  // Woven mats: one under the bed, one under the table, a small one at the fire.
  const matSpots = [
    [19.18, 1.42, 1.35, 1.9, 0.02],
    [17.35, 3.15, 1.55, 1.15, -0.05],
    [18.2, 4.55, 1.05, 0.95, 0.04],
  ];
  for (let s = 0; s < matSpots.length; s++) {
    const [mx, mz, rx, rz, rot] = matSpots[s];
    addQuadGrid(
      bag,
      'mat',
      6,
      6,
      (i, j) => {
        const u = i / 6 - 0.5;
        const v = j / 6 - 0.5;
        const ca = Math.cos(rot + s * 0.4);
        const sa = Math.sin(rot + s * 0.4);
        const x = mx + u * rx * 2 * ca - v * rz * 2 * sa;
        const z = mz + u * rx * 2 * sa + v * rz * 2 * ca;
        const edge = Math.max(Math.abs(u), Math.abs(v)) * 2;
        const lift = 0.012 + Math.sin(u * 14 + s) * 0.004 - Math.max(0, edge - 0.85) * 0.05;
        return new THREE.Vector3(x, LEDGE_Y + lift, z);
      },
      (i, j) => [(i / 6) * rx * 2, (j / 6) * rz * 2],
      colorFnFrom(['#b5a273', '#a4915f', '#c0ad7c'], rng, 0.1)
    );
  }

  // Hide rug in front of the bed, half over the woven mat.
  addQuadGrid(
    bag,
    'hide',
    7,
    7,
    (i, j) => {
      const u = i / 7 - 0.5;
      const v = j / 7 - 0.5;
      const edge = Math.max(Math.abs(u), Math.abs(v));
      const x = 18.0 + u * 1.5;
      const z = 2.1 + v * 1.25;
      const y = LEDGE_Y + 0.02 + Math.sin(u * 9 + v * 4) * 0.012 - Math.max(0, edge - 0.82) * 0.06;
      return new THREE.Vector3(x, y, z);
    },
    (i, j) => [(i / 7) * 1.5, (j / 7) * 1.25],
    colorFnFrom(['#8b6647', '#74543a'], rng, 0.08)
  );

  // Stepping stones from the bridge landing into the shelter.
  const pathRng = rngFor(0x9b3d);
  const path = [
    [15.35, 3.05, 0.42],
    [15.82, 2.78, 0.36],
    [16.24, 3.12, 0.4],
    [15.95, 3.62, 0.3],
  ];
  for (let i = 0; i < path.length; i++) {
    const [x, z, r] = path[i];
    bag.add(
      'rock',
      stoneBlob({ detail: 1, sx: r, sy: 0.035, sz: r * 0.82, seed: 11.2 + i * 7.7, jag: 1.7, x, y: LEDGE_Y + 0.02, z, ry: pathRng() * TAU, color: '#67675c', moss: 0.2 })
    );
  }

  // A bucket-sized hollow carved into the rock near the fire, catching drips.
  bag.add('rock', stoneBlob({ detail: 1, sx: 0.3, sy: 0.08, sz: 0.3, seed: 31.7, jag: 1.2, x: 17.15, y: LEDGE_Y + 0.02, z: 4.95, color: '#4a4f47', wet: 0.6 }));
}

// ---------------------------------------------------------------------------
// Shelter frame: driftwood posts, bamboo beams, rafters and rope lashings
// ---------------------------------------------------------------------------

function buildShelterFrame(bag) {
  const floorY = SHELTER.floorY;
  const posts = [];

  const postRng = rngFor(0x7a15);
  const makePost = (x, z, topY, radius, leanX, leanZ) => {
    const base = new THREE.Vector3(x + leanX * 0.12, floorY - 0.02, z + leanZ * 0.12);
    const mid = new THREE.Vector3(x + leanX * 0.55, floorY + (topY - floorY) * 0.52, z + leanZ * 0.55);
    const top = new THREE.Vector3(x, topY, z);
    bagStrut(bag, 'drift', base, mid, radius * 1.08, '#a58e6c', 7, 0.06);
    bagStrut(bag, 'drift', mid, top, radius * 0.92, '#a58e6c', 7, 0.06);
    // knots and stubs of broken branches
    const knot = new THREE.IcosahedronGeometry(radius * 1.5, 0);
    attachColor(knot, '#8a7458', 0.05);
    knot.translate(x + leanX * 0.4, floorY + (topY - floorY) * (0.3 + postRng() * 0.5), z + leanZ * 0.4);
    bag.add('drift', knot);
    if (postRng() < 0.7) {
      const stubA = new THREE.Vector3(x + leanX * 0.5, floorY + (topY - floorY) * 0.4, z + leanZ * 0.5);
      bagStrut(bag, 'drift', stubA, stubA.clone().add(new THREE.Vector3(randRange(postRng, -0.3, 0.3), 0.22, randRange(postRng, -0.3, 0.3))), radius * 0.45, '#8f795a', 5, 0.06);
    }
    posts.push({ x, z, topY });
    // Snug rope lashing aligned to the actual post top centerline
    const topDir = top.clone().sub(mid).normalize();
    for (let i = 0; i < 3; i++) {
      const f = 1 - (0.06 + i * 0.042) / Math.max(0.2, top.distanceTo(mid));
      const p = new THREE.Vector3().lerpVectors(mid, top, clamp(f, 0.2, 0.98));
      const t = new THREE.TorusGeometry(radius * 0.98 + 0.008, 0.011, 4, 10);
      attachColor(t, '#8e774f', 0.05);
      _q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), topDir);
      t.applyQuaternion(_q);
      t.translate(p.x, p.y, p.z);
      bag.add('rope', t);
    }
  };

  // West eave posts (low side).
  makePost(SHELTER.westPosts[0][0], SHELTER.westPosts[0][1], den(SHELTER.westPosts[0][0]) - 0.02, 0.075, -0.05, -0.03);
  makePost(SHELTER.westPosts[1][0], SHELTER.westPosts[1][1], den(SHELTER.westPosts[1][0]) - 0.02, 0.078, -0.05, 0.04);
  // Mid posts (taller, they carry the thicker rafters).
  makePost(SHELTER.midPosts[0][0], SHELTER.midPosts[0][1], den(SHELTER.midPosts[0][0]) - 0.02, 0.072, 0.02, -0.03);
  makePost(SHELTER.midPosts[1][0], SHELTER.midPosts[1][1], den(SHELTER.midPosts[1][0]) - 0.02, 0.075, 0.02, 0.03);
  // East post wedged against the boulder.
  makePost(SHELTER.eastPost[0], SHELTER.eastPost[1], den(SHELTER.eastPost[0]) - 0.02, 0.068, 0.03, -0.02);

  // Eave beam and the high wall beam along z.
  bagStrut(bag, 'bamboo', new THREE.Vector3(16.3, den(16.3) - 0.08, 0.32), new THREE.Vector3(16.3, den(16.3) - 0.08, 5.34), 0.052, '#b6a074', 7, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(18.42, den(18.42) - 0.09, 0.28), new THREE.Vector3(18.42, den(18.42) - 0.09, 5.3), 0.058, '#b29c70', 7, 0.05);
  bagStrut(bag, 'drift', new THREE.Vector3(20.04, den(20.04) - 0.12, 0.24), new THREE.Vector3(20.04, den(20.04) - 0.12, 5.26), 0.075, '#967f60', 7, 0.05);

  // Rafters running down the slope.
  const rafterZ = [0.42, 1.12, 1.82, 2.5, 3.2, 3.9, 4.6, 5.16];
  for (let i = 0; i < rafterZ.length; i++) {
    const z = rafterZ[i];
    const braceZ = z > 4.5;
    const a = new THREE.Vector3(16.28, den(16.28) - 0.055, z);
    const bx = braceZ ? 19.95 : 20.24;
    const b = new THREE.Vector3(bx, den(bx) - 0.055, z);
    const r = 0.045 + (i % 3) * 0.008;
    bagStrut(bag, 'bamboo', a, b, r, i % 2 ? '#b7a273' : '#a89165', 6, 0.06);
    // lashings where the rafter crosses the eave and high beams
    for (const px of [16.3, 18.42]) {
      const t = (px - a.x) / (b.x - a.x);
      const px3 = a.x + (b.x - a.x) * t;
      const py = a.y + (b.y - a.y) * t;
      const tor = new THREE.TorusGeometry(r + 0.038, 0.011, 4, 9);
      attachColor(tor, '#8b744d', 0.05);
      tor.rotateX(Math.PI / 2);
      tor.translate(px3, py, z);
      bag.add('rope', tor);
    }
  }

  // Purlins crossing the rafters (also visible from inside).
  for (const x of [16.45, 17.25, 18.05, 18.85, 19.65]) {
    bagStrut(
      bag,
      'bamboo',
      new THREE.Vector3(x, den(x) - 0.12, 0.3),
      new THREE.Vector3(x, den(x) - 0.12, 5.32),
      0.032,
      '#ab9469',
      5,
      0.06,
      true
    );
  }

  // Diagonal wind brace from the low post up to the boulder.
  bagStrut(bag, 'drift', new THREE.Vector3(16.42, SHELTER.floorY + 1.05, 4.95), new THREE.Vector3(18.6, den(18.6) - 0.2, 4.9), 0.045, '#8b775b', 6, 0.05);
  bagStrut(bag, 'drift', new THREE.Vector3(16.4, SHELTER.floorY + 1.1, 0.58), new THREE.Vector3(18.55, den(18.55) - 0.22, 0.4), 0.042, '#8b775b', 6, 0.05);

  // Snug diagonal cross-lashings where rafters meet the top of each post.
  for (const p of posts) {
    const q = new THREE.Vector3(p.x, p.topY - 0.09, p.z);
    for (let i = 0; i < 2; i++) {
      const tor = new THREE.TorusGeometry(0.076 + i * 0.006, 0.011, 4, 10);
      attachColor(tor, '#907a53', 0.04);
      tor.rotateX(Math.PI / 2);
      tor.translate(q.x, q.y - i * 0.036, q.z);
      bag.add('rope', tor);
    }
  }

  return posts;
}

// ---------------------------------------------------------------------------
// Roof point sampler and the layered banana-leaf roof
// ---------------------------------------------------------------------------

function roofPoint(x, z, lift = 0) {
  const t = clamp((x - EAVE_X) / (RIDGE_X - EAVE_X), 0, 1);
  const sag = Math.sin(t * Math.PI) * 0.045;
  const ripple = Math.sin(z * 2.9 + x * 1.4) * 0.016 + Math.sin(z * 6.7 - x * 2.2) * 0.008;
  return new THREE.Vector3(x, den(x) - 0.02 - sag + ripple + lift, z);
}

function buildRoof(bag, rng) {
  const x0 = 15.9;
  const x1 = 20.34;
  const z0 = -0.06;
  const z1 = 6.05;

  // Keep the roof out of the cave doorway cut into the boulder's south-west
  // flank: no leaf or rafter may poke into the cave chamber.
  const caveSafeX = (x, z) => (z > 4.9 ? Math.min(x, 19.95) : x);

  // The continuous leaf mat underneath: windproof, keeps the rain out, and
  // gives the loose leaves above something to sit on.
  addQuadGrid(
    bag,
    'thatch',
    18,
    18,
    (i, j) => {
      const x = x0 + ((x1 - x0) * i) / 18;
      const z = z0 + ((z1 - z0) * j) / 18;
      const edgeX = i === 0 || i === 18;
      const edgeZ = j === 0 || j === 18;
      const jitterX = edgeX ? (hash(i * 13.7 + j * 5.3) - 0.5) * 0.045 : 0;
      const jitterZ = edgeZ ? (hash(i * 3.1 + j * 17.9) - 0.5) * 0.06 : 0;
      return roofPoint(caveSafeX(x + jitterX, z), z + jitterZ, -0.01);
    },
    (i, j) => [(z0 + ((z1 - z0) * j) / 18) - 2.75, (x0 + ((x1 - x0) * i) / 18) - 16.1],
    (i, j) => {
      const k = 0.78 + hash(i * 7.1 + j * 2.3) * 0.28;
      return tint('#b3a172', k);
    }
  );

  // Loose banana leaves laid down the slope, overlapping like shingles.
  const tones = ['#a89463', '#9d8b58', '#b5a26f', '#948353', '#ad9a67', '#8e8054'];
  for (let i = 0; i < 214; i++) {
    const zc = randRange(rng, z0 + 0.02, z1 - 0.02);
    const xStart = randRange(rng, 15.92, 19.9);
    const len = randRange(rng, 0.7, 1.4);
    const wid = randRange(rng, 0.17, 0.32);
    const skew = randRange(rng, -0.28, 0.28);
    const lift = randRange(rng, 0.025, 0.115);
    const tone = tones[(rng() * tones.length) | 0];
    const wobble = rng() * TAU;
    addQuadGrid(
      bag,
      'thatch',
      3,
      1,
      (a, b) => {
        const t = a / 3;
        const side = b - 0.5;
        const z = zc + t * len * skew * 0.6 + side * wid * (1 - t * 0.55) + Math.sin(t * 2.2 + wobble) * 0.018;
        const x = caveSafeX(clamp(xStart + t * len * 0.92, 15.9, x1 + 0.02), z);
        const y = roofPoint(x, z, lift * (0.45 + 0.55 * Math.sin((0.12 + t) * Math.PI)) - t * t * 0.022).y;
        return new THREE.Vector3(x, y, z);
      },
      (a, b) => [a * len * 0.32, b * wid + i * 0.37],
      colorFnFrom([tone], rng, 0.1)
    );
  }

  // A second, shorter layer of leaves near the eave where rain runs off.
  for (let i = 0; i < 68; i++) {
    const zc = randRange(rng, z0 + 0.05, z1 - 0.05);
    const xStart = randRange(rng, 16.0, 17.2);
    const len = randRange(rng, 0.5, 0.85);
    const wid = randRange(rng, 0.14, 0.26);
    addQuadGrid(
      bag,
      'thatch',
      2,
      1,
      (a, b) => {
        const t = a / 2;
        const side = b - 0.5;
        const x = xStart + t * len;
        const z = zc + side * wid * (1 - t * 0.4);
        return new THREE.Vector3(x, roofPoint(x, z, 0.13 + Math.sin(t * 3) * 0.03 - t * 0.04).y, z);
      },
      (a, b) => [a * 0.4, b * wid + i * 0.21],
      colorFnFrom(['#b8a370', '#a08c5b'], rng, 0.12)
    );
  }

  // Thatch cords: rope bands tied right over the leaf courses.
  for (const x of [16.55, 17.5, 18.45, 19.4]) {
    const pts = [];
    for (let k = 0; k <= 8; k++) {
      const z = 0.15 + (k / 8) * 5.7;
      pts.push(roofPoint(x, z, 0.15));
    }
    for (let k = 0; k < 8; k++) {
      bagStrut(bag, 'rope', pts[k], pts[k + 1], 0.022, '#9a8358', 4, 0.05);
    }
    // pegs where the cord is tied down
    for (const z of [0.5, 2.7, 4.9]) {
      const p = roofPoint(x, z, 0.14);
      bagStrut(bag, 'drift', new THREE.Vector3(p.x, p.y + 0.02, p.z), new THREE.Vector3(p.x + 0.02, p.y + 0.11, p.z), 0.024, '#8b7554', 4, 0.05);
    }
  }

  // A continuous shaggy skirt of leaves hanging over the eave, plus a few
  // longer loose tips: this hides the ends of the roof leaves and gives the
  // shelter its thick gathered edge.
  addQuadGrid(
    bag,
    'thatch',
    30,
    3,
    (i, j) => {
      const t = i / 30;
      const u = j / 3;
      const z = z0 - 0.02 + t * (z1 - z0 + 0.02);
      const base = roofPoint(16.0, z, -0.015);
      const wob = Math.abs(Math.sin(t * 23.1 + 0.4) * 0.1 + Math.sin(t * 9.7 + 2.1) * 0.14);
      const drop = 0.2 + wob + u * 0.08;
      return new THREE.Vector3(
        15.99 + u * 0.03 - Math.sin(t * 13) * 0.015,
        base.y - u * drop,
        z + u * Math.sin(t * 31) * 0.02
      );
    },
    (i, j) => [(i / 30) * (z1 - z0 + 0.02), (j / 3) * 0.3],
    colorFnFrom(['#9c8958', '#8a794c', '#a89360'], rng, 0.09)
  );
  for (let i = 0; i < 13; i++) {
    const zc = randRange(rng, 0.06, 5.4);
    const base = roofPoint(16.0, zc, 0.0);
    const drop = randRange(rng, 0.22, 0.46);
    const wid = randRange(rng, 0.05, 0.1);
    const reach = randRange(rng, 0.05, 0.18);
    addQuadGrid(
      bag,
      'thatch',
      2,
      1,
      (a, b) => {
        const t = a / 2;
        const side = b - 0.5;
        return new THREE.Vector3(16.0 + t * reach, base.y - 0.03 - t * drop, zc + side * wid + Math.sin(t * 2 + i) * wid * 0.4);
      },
      (a, b) => [a * 0.3, b * wid + i * 0.11],
      colorFnFrom(['#a59361', '#8e7d4f'], rng, 0.1)
    );
  }
  // Clean eave skirt edge (removed floating disconnected rope rings).

  // The ridge against the rock: leaf rolls and rope tied into place.
  for (let i = 0; i < 9; i++) {
    const z = 0.1 + i * 0.62;
    const p = roofPoint(20.16, z, 0.16);
    const roll = new THREE.CylinderGeometry(0.11, 0.09, 0.52, 7, 1, false);
    attachColor(roll, i % 2 ? '#8f7c52' : '#a08b5c', 0.07);
    roll.rotateX(Math.PI / 2);
    roll.rotateY(0.25);
    roll.translate(p.x - 0.15, p.y, p.z);
    bag.add('thatch', roll);
    if (i % 2 === 0) {
      const r = new THREE.TorusGeometry(0.12, 0.014, 4, 9);
      attachColor(r, '#8d754c', 0.05);
      r.rotateY(Math.PI / 2);
      r.translate(p.x - 0.14, p.y + 0.01, p.z);
      bag.add('rope', r);
    }
  }
}

// ---------------------------------------------------------------------------
// Weathered canvas tarp patched onto the roof
// ---------------------------------------------------------------------------

function buildTarpPatch(bag, group, materials) {
  const rng = rngFor(0x3344);
  const cx = 18.85;
  const cz = 1.05;
  const halfX = 0.85;
  const halfZ = 0.68;

  const positions = [];
  const uvs = [];
  const idx = [];
  const nx = 8;
  const ny = 7;
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const u = i / nx;
      const v = j / ny;
      const edge = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2;
      const torn = edge > 0.92 ? (hash(i * 9.7 + j * 3.3) - 0.5) * 0.09 : 0;
      const x = cx + (u - 0.5) * halfX * 2 + torn;
      const z = cz + (v - 0.5) * halfZ * 2 - torn * 0.7;
      const ripple = Math.sin(u * 9.4 + v * 4.1) * 0.018 + Math.sin(v * 12.7 - u * 3.3) * 0.012;
      const p = roofPoint(x, z, 0.2 + ripple - Math.max(0, edge - 0.88) * 0.07);
      positions.push(p.x, p.y, p.z);
      uvs.push(u * 1.7, v * 1.35);
    }
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + nx + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  attachColor(geo, '#b6a689', 0.05);
  const mesh = new THREE.Mesh(geo, materials.tarp);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'refuge-tarp-patch';
  group.add(mesh);

  // Stitched seams and rope ties.
  const stones = [
    [-0.85, -0.68],
    [0.85, -0.68],
    [-0.85, 0.68],
    [0.85, 0.68],
    [0.0, -0.68],
  ];
  for (let i = 0; i < stones.length; i++) {
    const u = stones[i][0] / (halfX * 2) + 0.5;
    const v = stones[i][1] / (halfZ * 2) + 0.5;
    const x = cx + (u - 0.5) * halfX * 2;
    const z = cz + (v - 0.5) * halfZ * 2;
    const p = roofPoint(x, z, 0.24);
    const anchor = new THREE.Vector3(p.x + randRange(rng, -0.05, 0.05), p.y + 0.06, p.z + randRange(rng, -0.05, 0.05));
    bagStrut(bag, 'rope', p, anchor, 0.013, '#9a8257', 3, 0.04);
    const tieRing = new THREE.TorusGeometry(0.045, 0.009, 3, 7);
    attachColor(tieRing, '#93784f', 0.04);
    tieRing.translate(p.x, p.y + 0.02, p.z);
    bag.add('rope', tieRing);
    bag.add(
      'timber',
      box(0.16, 0.035, 0.1, anchor.x, anchor.y + 0.01, anchor.z, 0, rng() * TAU, 0, '#8a7556', 0.05)
    );
  }
  // A couple of batten battens across the patch.
  for (let i = -1; i <= 1; i += 2) {
    const u = 0.5 + i * 0.28;
    const a = roofPoint(cx + (u - 0.5) * halfX * 2, cz - halfZ + 0.06, 0.25);
    const b = roofPoint(cx + (u - 0.5) * halfX * 2, cz + halfZ - 0.06, 0.25);
    bagStrut(bag, 'drift', a, b, 0.022, '#8b7556', 4, 0.04);
  }
  return mesh;
}

// ---------------------------------------------------------------------------
// Leaf fringe along the eave (the part that actually flutters)
// ---------------------------------------------------------------------------

function buildEaveFringe(materials, rng) {
  const groups = [];
  const pivotY = den(15.98);
  for (let half = 0; half < 2; half++) {
    const group = new THREE.Group();
    group.position.set(15.99, pivotY, 2.7);
    const geos = [];
    const count = 16;
    for (let i = 0; i < count; i++) {
      const zz = half === 0 ? randRange(rng, -2.66, -0.06) : randRange(rng, 0.06, 2.66);
      const len = randRange(rng, 0.26, 0.6);
      const wid = randRange(rng, 0.065, 0.14);
      const sway = randRange(rng, -0.18, 0.18);
      const drop = randRange(rng, 0.18, 0.5);
      const reach = 0.05 + len * 0.34;
      const positions = [];
      const uvs = [];
      for (let s = 0; s <= 2; s++) {
        const t = s / 2;
        for (let e = 0; e < 2; e++) {
          const side = e - 0.5;
          positions.push(t * reach + side * wid * 0.35, -t * drop, zz + side * wid + t * sway);
          uvs.push(t * len, e * wid + i * 0.13);
        }
      }
      const idx = [0, 2, 1, 2, 3, 1, 2, 4, 3, 4, 5, 3];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      attachColor(geo, ['#a89463', '#95834f', '#b19d6a'][i % 3], 0.08);
      geos.push(geo);
    }
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (merged) {
      const mesh = new THREE.Mesh(merged, materials.thatch);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    group.userData.phase = half * 1.7;
    groups.push(group);
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Woven wall panels, bamboo lattice, lashed frames
// ---------------------------------------------------------------------------

function weavePanel(bag, { ax, az, bx, bz, y0, hA, hB, bulge, seed, palette }) {
  const rng = rngFor(seed);
  const dx = bx - ax;
  const dz = bz - az;
  const wlen = Math.hypot(dx, dz) || 1;
  const dirX = dx / wlen;
  const dirZ = dz / wlen;
  const nx = -dirZ;
  const nz = dirX;

  addQuadGrid(
    bag,
    'weave',
    7,
    4,
    (i, j) => {
      const t = i / 7;
      const u = j / 4;
      const out =
        Math.sin(t * Math.PI) * Math.sin(u * Math.PI) * bulge +
        Math.sin(u * 5.1 + t * 3.4) * 0.012 +
        Math.sin(t * 12.3 + seed) * 0.008;
      const h = lerp(hA, hB, t) * (1 - Math.pow(Math.abs(u - 0.5) * 2, 8) * 0.04);
      return new THREE.Vector3(ax + dirX * t * wlen + nx * out, y0 + u * h, az + dirZ * t * wlen + nz * out);
    },
    (i, j) => [(i / 7) * wlen, (j / 4) * lerp(hA, hB, i / 7)],
    colorFnFrom(palette, rng, 0.09)
  );

  // Frame: two uprights, a slanted head rail and a foot rail, tied with rope.
  const topA = new THREE.Vector3(ax, y0 + hA + 0.06, az);
  const topB = new THREE.Vector3(bx, y0 + hB + 0.06, bz);
  bagStrut(bag, 'bamboo', new THREE.Vector3(ax, y0 - 0.04, az), topA, 0.034, '#a68f64', 5, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(bx, y0 - 0.04, bz), topB, 0.034, '#a68f64', 5, 0.05);
  bagStrut(bag, 'bamboo', topA, topB, 0.028, '#aa9468', 4, 0.05);
  bagStrut(
    bag,
    'bamboo',
    new THREE.Vector3(ax, y0 + 0.04, az),
    new THREE.Vector3(bx, y0 + 0.04, bz),
    0.026,
    '#9d875e',
    4,
    0.05
  );
  for (let k = 1; k < 4; k++) {
    const t = k / 4;
    const px = lerp(ax, bx, t) + nx * Math.sin(t * Math.PI) * bulge;
    const pz = lerp(az, bz, t) + nz * Math.sin(t * Math.PI) * bulge;
    const py = y0 + lerp(hA, hB, t) + 0.03;
    const tor = new THREE.TorusGeometry(0.032, 0.009, 3, 7);
    attachColor(tor, '#8c744c', 0.04);
    tor.rotateY(Math.PI / 2);
    tor.translate(px, py, pz);
    bag.add('rope', tor);
  }
  // knots at the head corners
  for (const top of [topA, topB]) {
    bag.add('rope', knotAt(top.x, top.y + 0.02, top.z, 0.05, 0.018));
  }
}

function knotAt(x, y, z, radius = 0.045, tube = 0.014) {
  const geo = new THREE.TorusGeometry(radius, tube, 4, 9);
  attachColor(geo, '#937a50', 0.05);
  geo.rotateX(Math.PI / 2.4);
  geo.rotateZ(0.5);
  geo.translate(x, y, z);
  return geo;
}

function bambooLattice(bag, { ax, az, bx, bz, yBot, yTop, spacing = 0.24, radius = 0.013, seed = 1 }) {
  const rng = rngFor(seed);
  const dx = bx - ax;
  const dz = bz - az;
  const wlen = Math.hypot(dx, dz) || 1;
  const meanH = Math.max(0.4, (yTop(0.5) - yBot(0.5)) * 0.5 + (yTop(0) - yBot(0)) * 0.25 + (yTop(1) - yBot(1)) * 0.25);
  const step = spacing / Math.max(wlen, meanH);
  const at = (s, u) => {
    const t = clamp(s, 0, 1);
    const y = lerp(yBot(t), yTop(t), clamp(u, 0, 1));
    return new THREE.Vector3(ax + dx * t, y, az + dz * t);
  };
  const strip = (s0, u0, s1, u1) => {
    if (Math.abs(s1 - s0) + Math.abs(u1 - u0) < 0.06) return;
    const p0 = at(s0, u0);
    const p1 = at(s1, u1);
    bagStrut(bag, 'bamboo', p0, p1, radius * (0.9 + rng() * 0.2), rng() > 0.5 ? '#a99267' : '#8f7c55', 4, 0.05);
  };
  // Rising diagonals: u = s + c.
  for (let c = -1; c <= 1; c += step) {
    const s0 = Math.max(0, -c);
    const s1 = Math.min(1, 1 - c);
    strip(s0, s0 + c, s1, s1 + c);
  }
  // Falling diagonals: u = -s + c.
  for (let c = 0; c <= 2; c += step) {
    const s0 = Math.max(0, c - 1);
    const s1 = Math.min(1, c);
    strip(s0, -s0 + c, s1, -s1 + c);
  }
  // A couple of horizontal ties.
  for (const u of [0.12, 0.5, 0.88]) {
    strip(0, u, 1, u);
  }
}

function buildWalls(bag, rng) {
  const wallZ = 0.46;
  const y0 = SHELTER.floorY - 0.006;
  const topAt = (x) => den(x) - 0.7;
  const weaveTones = ['#b5a576', '#a39065', '#bdad7e', '#99885c'];

  // Lower woven panels on the north side, hanging slightly unevenly.
  const spans = [
    [16.68, 17.5, 0.94],
    [17.57, 18.4, 0.9],
    [18.47, 19.3, 0.96],
    [19.37, 19.93, 0.88],
  ];
  for (let i = 0; i < spans.length; i++) {
    const [xa, xb, hang] = spans[i];
    const hA = (topAt(xa) - y0) * hang;
    const hB = (topAt(xb) - y0) * hang;
    weavePanel(bag, {
      ax: xa,
      az: wallZ + (i % 2 ? 0.008 : 0),
      bx: xb,
      bz: wallZ + (i % 2 ? -0.008 : 0),
      y0,
      hA,
      hB,
      bulge: 0.026 + (i % 3) * 0.006,
      seed: 200 + i * 7,
      palette: weaveTones,
    });
  }

  // Uprights for the north wall.
  const northBamboo = [16.62, 17.53, 18.43, 19.34, 19.97];
  for (const x of northBamboo) {
    const top = roofPoint(x, wallZ, -0.09);
    bagStrut(bag, 'bamboo', new THREE.Vector3(x, y0 - 0.03, wallZ - 0.02), new THREE.Vector3(x, top.y, wallZ - 0.02), 0.032, '#a08a60', 5, 0.05);
  }

  // Open lattice band under the eaves so smoke and wind can pass.
  bambooLattice(bag, {
    ax: 16.68,
    az: wallZ + 0.03,
    bx: 19.93,
    bz: wallZ + 0.03,
    yBot: (t) => topAt(lerp(16.68, 19.93, t)) - 0.02,
    yTop: (t) => roofPoint(lerp(16.68, 19.93, t), wallZ + 0.03, -0.12).y,
    spacing: 0.27,
    radius: 0.012,
    seed: 77,
  });

  // West wall: a single woven windbreak between the post and the entry.
  weavePanel(bag, {
    ax: 16.42,
    az: 0.52,
    bx: 16.42,
    bz: 1.98,
    y0,
    hA: 1.85,
    hB: 1.74,
    bulge: 0.03,
    seed: 311,
    palette: weaveTones,
  });
  bagStrut(bag, 'bamboo', new THREE.Vector3(16.42, y0 - 0.03, 1.98), new THREE.Vector3(16.42, roofPoint(16.42, 1.98, -0.09).y, 1.98), 0.03, '#a08a60', 5, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(16.42, y0 - 0.03, 0.52), new THREE.Vector3(16.42, roofPoint(16.42, 0.52, -0.09).y, 0.52), 0.03, '#a08a60', 5, 0.05);

  // Short valance of woven mat hanging over the entry, rolled at the top.
  const valRng = rngFor(0x8a11);
  addQuadGrid(
    bag,
    'mat',
    5,
    3,
    (i, j) => {
      const t = i / 5;
      const u = j / 3;
      const z = 2.06 + t * 0.96;
      return new THREE.Vector3(16.44 + Math.sin(u * 2.2 + t) * 0.018, 9.9 - u * 0.5 - Math.sin(t * Math.PI) * 0.05, z);
    },
    (i, j) => [(i / 5) * 0.96, (j / 3) * 0.5],
    colorFnFrom(['#a99a6d', '#94865c'], valRng, 0.08)
  );
  bagCyl(bag, 'bamboo', 0.032, 0.032, 1.02, 5, 16.44, 9.92, 2.54, Math.PI / 2, 0, 0, '#a48e63', 0.05);

  // South corner lattice: keep only a short wind-corner accent against the east
  // boulder (`x = 19.05..19.98`) so the entire south doorway (`x = 16.0..19.0`)
  // opens directly onto the widened timber boardwalk & stairs up to the 2nd floor!
  bambooLattice(bag, {
    ax: 19.05,
    az: 5.21,
    bx: 19.98,
    bz: 5.2,
    yBot: () => SHELTER.floorY + 0.18,
    yTop: () => den(19.5) - 0.32,
    spacing: 0.3,
    radius: 0.014,
    seed: 91,
  });
  for (const [x, z] of [
    [19.05, 5.21],
    [19.98, 5.2],
  ]) {
    bagStrut(bag, 'drift', new THREE.Vector3(x, SHELTER.floorY - 0.02, z), new THREE.Vector3(x, den(x) - 0.24, z), 0.05, '#96805f', 6, 0.05);
  }

  // A hide stretched out to dry at the foot of the boulder wall.
  const hideRng = rngFor(0x5e02);
  addQuadGrid(
    bag,
    'hide',
    6,
    5,
    (i, j) => {
      const t = i / 6;
      const u = j / 5;
      const tu = t * 2 - 1;
      const uu = u * 2 - 1;
      const taperZ = 1 - 0.22 * Math.pow(Math.abs(uu), 5);
      const taperY = 1 - 0.22 * Math.pow(Math.abs(tu), 5);
      const z = 3.71 + tu * 0.78 * taperZ;
      const y = 8.37 + uu * 0.42 * taperY;
      const bulge = -0.02 - Math.sin(t * Math.PI) * Math.sin(u * Math.PI) * 0.07;
      return new THREE.Vector3(20.07 + bulge + Math.sin(u * 7 + t * 4) * 0.012, y, z);
    },
    (i, j) => [(i / 6) * 1.5, (j / 5) * 0.82],
    colorFnFrom(['#8c6544', '#7a5639', '#9b7350'], hideRng, 0.07)
  );
  // Rock pegs and ties holding the hide.
  const pegRng = rngFor(0x7e14);
  for (const [z, y] of [
    [2.98, 8.77],
    [4.44, 8.77],
    [2.98, 7.98],
    [4.44, 7.98],
    [3.71, 8.78],
  ]) {
    bagStrut(bag, 'drift', new THREE.Vector3(20.24, y, z), new THREE.Vector3(20.07, y + randRange(pegRng, -0.03, 0.03), z + randRange(pegRng, -0.03, 0.03)), 0.02, '#8a7454', 4, 0.05);
    bagStrut(bag, 'rope', new THREE.Vector3(20.07, y + 0.01, z + 0.01), new THREE.Vector3(20.04, y + (y > 8.4 ? -0.02 : 0.02), z), 0.011, '#947a4e', 3, 0.04);
  }

  // Rafter-hung coil of rope at the north-west corner.
  for (let i = 0; i < 4; i++) {
    const tor = new THREE.TorusGeometry(0.19 + i * 0.02, 0.021, 5, 16);
    attachColor(tor, '#8f7449', 0.05);
    tor.rotateY(0.3);
    tor.rotateX(0.15 + i * 0.03);
    tor.translate(16.38, 9.75 - i * 0.045, 4.68);
    bag.add('rope', tor);
  }
  bagStrut(bag, 'rope', new THREE.Vector3(16.4, 10.15, 4.68), new THREE.Vector3(16.38, 9.77, 4.68), 0.012, '#947a4e', 3, 0.04);

  // A pair of spare bamboo poles leaning in the north-east corner, plus a fish
  // spear half-finished against the rock.
  bagStrut(bag, 'bamboo', new THREE.Vector3(19.9, SHELTER.floorY, 0.55), new THREE.Vector3(19.76, 10.2, 0.34), 0.038, '#b09a6c', 5, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(19.82, SHELTER.floorY, 0.74), new THREE.Vector3(19.62, 10.12, 0.62), 0.036, '#a48e62', 5, 0.05);
  bagStrut(bag, 'drift', new THREE.Vector3(19.62, SHELTER.floorY + 0.1, 1.12), new THREE.Vector3(20.02, 9.94, 1.85), 0.024, '#8d7757', 4, 0.05);
  bagStrut(bag, 'rope', new THREE.Vector3(19.9, 8.06, 0.5), new THREE.Vector3(19.95, 8.06, 0.85), 0.02, '#947a4e', 3, 0.04);
}

// ---------------------------------------------------------------------------
// Static clutter: shells, baskets, gourds, jars, rope, driftwood, coconuts
// ---------------------------------------------------------------------------

function shellGeometry(scale = 1, seed = 1) {
  const rng = rngFor(seed);
  const geo = new THREE.SphereGeometry(0.1 * scale, 9, 5, 0, TAU, 0, Math.PI * 0.52);
  geo.scale(1.05, 0.4, 1.2);
  attachColor(geo, rng() > 0.5 ? '#e2d4b8' : '#d3c2a2', 0.04);
  return geo;
}

function coconutGeometry(scale = 1, seed = 1) {
  const rng = rngFor(seed);
  const geo = new THREE.IcosahedronGeometry(0.1 * scale, 1);
  geo.scale(1, 0.92 + rng() * 0.12, 1.04);
  attachColor(geo, '#6b543c', 0.08);
  return geo;
}

function gourdsGeometry(scale = 1) {
  const geos = [];
  const body = new THREE.SphereGeometry(0.075 * scale, 9, 7);
  body.scale(1, 0.95, 1.1);
  attachColor(body, '#a99063', 0.05);
  geos.push(body);
  const neck = new THREE.CylinderGeometry(0.028 * scale, 0.04 * scale, 0.09 * scale, 7);
  attachColor(neck, '#a58a5d', 0.05);
  neck.translate(0, 0.085 * scale, 0);
  geos.push(neck);
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  return merged;
}

function clayBowlGeometry(scale = 1, seed = 1) {
  const rng = rngFor(seed);
  const geos = [];
  const bowl = new THREE.CylinderGeometry(0.115 * scale, 0.075 * scale, 0.075 * scale, 12, 1, true);
  attachColor(bowl, '#b58a64', 0.06);
  geos.push(bowl);
  const base = new THREE.CylinderGeometry(0.075 * scale, 0.06 * scale, 0.012 * scale, 12);
  attachColor(base, '#9b7252', 0.05);
  base.translate(0, -0.038 * scale, 0);
  geos.push(base);
  const inside = new THREE.CylinderGeometry(0.102 * scale, 0.102 * scale, 0.006 * scale, 12);
  attachColor(inside, rng() > 0.5 ? '#4a3a2a' : '#6a5a3e', 0.05);
  inside.translate(0, 0.026 * scale, 0);
  geos.push(inside);
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  return merged;
}

function basketGeometry(scale = 1, seed = 1) {
  const rng = rngFor(seed);
  const geos = [];
  const body = new THREE.CylinderGeometry(0.2 * scale, 0.155 * scale, 0.24 * scale, 11, 1, true);
  attachColor(body, '#a09062', 0.06);
  geos.push(body);
  const base = new THREE.CylinderGeometry(0.155 * scale, 0.14 * scale, 0.02 * scale, 11);
  attachColor(base, '#8a7a50', 0.05);
  base.translate(0, -0.12 * scale, 0);
  geos.push(base);
  const rim = new THREE.TorusGeometry(0.2 * scale, 0.016 * scale, 4, 14);
  attachColor(rim, '#958454', 0.05);
  rim.rotateX(Math.PI / 2);
  rim.translate(0, 0.12 * scale, 0);
  geos.push(rim);
  const handle = new THREE.TorusGeometry(0.19 * scale, 0.013 * scale, 4, 14, Math.PI);
  attachColor(handle, '#958454', 0.05);
  handle.translate(0, 0.12 * scale, 0);
  geos.push(handle);
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  return merged;
}

function clayJarGeometry(scale = 1) {
  const profile = [
    [0.03, 0],
    [0.13, 0.015],
    [0.185, 0.11],
    [0.175, 0.26],
    [0.11, 0.37],
    [0.075, 0.4],
    [0.078, 0.43],
  ].map(([r, y]) => new THREE.Vector2(r * scale, y * scale));
  const geo = new THREE.LatheGeometry(profile, 14);
  attachColor(geo, '#aa7a56', 0.05);
  return geo;
}

function buildClutter(bag, rng) {
  const fy = SHELTER.floorY;

  // Shells: on the table, on a beam, scattered on the ledge.
  const shellSpots = [
    [17.62, 2.72, 8.365, 0.5, 1.0],
    [17.05, 2.06, 8.365, -0.9, 0.85],
    [18.52, 4.92, 7.875, 0.2, 1.15],
    [16.94, 0.86, 7.865, 1.5, 0.9],
    [19.62, 3.62, 7.875, 0.7, 1.05],
  ];
  for (let i = 0; i < shellSpots.length; i++) {
    const [x, z, y, ry, sc] = shellSpots[i];
    const g = shellGeometry(sc, 30 + i);
    g.rotateY(ry);
    g.translate(x, y, z);
    bag.add('shell', g);
  }
  // Shells hanging on the south lattice.
  for (let i = 0; i < 3; i++) {
    const x = 17.3 + i * 1.05;
    const y = 10.25 - i * 0.12;
    const z = 5.19;
    bagStrut(bag, 'rope', new THREE.Vector3(x, y + 0.45, z), new THREE.Vector3(x, y + 0.04, z), 0.008, '#947a4e', 3, 0.04);
    const g = shellGeometry(0.9, 60 + i);
    g.rotateX(Math.PI);
    g.translate(x, y, z);
    bag.add('shell', g);
  }

  // Baskets and their contents.
  const basketSpots = [
    [16.66, 1.62, 0.95, 0.55],
    [19.74, 4.12, 0.8, -0.7],
  ];
  for (let i = 0; i < basketSpots.length; i++) {
    const [x, z, sc, ry] = basketSpots[i];
    const g = basketGeometry(sc, 70 + i);
    g.rotateY(ry);
    g.translate(x, fy + 0.1 * sc, z);
    bag.add('weave', g);
    if (i === 0) {
      for (let k = 0; k < 3; k++) {
        const c = coconutGeometry(0.95, 90 + k);
        c.translate(x + Math.cos(k * 2.1) * 0.08, fy + 0.16, z + Math.sin(k * 2.1) * 0.07);
        bag.add('drift', c);
      }
      // a couple of dried limes / small gourds
      for (let k = 0; k < 2; k++) {
        const c = coconutGeometry(0.62, 120 + k);
        c.translate(x - 0.1 + k * 0.07, fy + 0.16, z + 0.06 - k * 0.04);
        bag.add('clay', c);
      }
    } else {
      const gg = gourdsGeometry(1.0);
      gg.rotateZ(0.4);
      gg.translate(x, fy + 0.16, z);
      bag.add('clay', gg);
    }
  }

  // Clay water jar against the south wall, well clear of the bridge landing.
  const jar = clayJarGeometry(1.0);
  jar.translate(16.55, fy + 0.02, 4.62);
  bag.add('clay', jar);
  const lid = new THREE.CylinderGeometry(0.1, 0.1, 0.012, 12);
  attachColor(lid, '#6d7a4a', 0.05);
  lid.translate(16.55, fy + 0.43, 4.62);
  bag.add('mat', lid);
  // Coconuts on the floor near the bed and at the fire.
  for (let i = 0; i < 3; i++) {
    const c = coconutGeometry(1.0, 140 + i);
    c.translate(18.35 + i * 0.13, fy + 0.1, 2.55 - i * 0.1);
    bag.add('drift', c);
  }
  for (let i = 0; i < 2; i++) {
    const c = coconutGeometry(0.95, 150 + i);
    c.translate(18.62 + i * 0.16, fy + 0.09, 4.2 - i * 0.12);
    bag.add('drift', c);
  }

  // Rope coil on the floor in the north-west corner, out of the walk route.
  for (let i = 0; i < 4; i++) {
    const tor = new THREE.TorusGeometry(0.24 + i * 0.024, 0.022, 5, 16);
    attachColor(tor, '#8c754e', 0.05);
    tor.rotateX(Math.PI / 2);
    tor.rotateZ(i * 0.25);
    tor.translate(16.3, fy + 0.03 + i * 0.03, 1.02);
    bag.add('rope', tor);
  }
  bagStrut(bag, 'rope', new THREE.Vector3(16.3, fy + 0.16, 1.02), new THREE.Vector3(16.42, fy + 0.78, 1.34), 0.012, '#947a4e', 3, 0.04);

  // Driftwood pile by the fire and a big silver log at the south rim.
  const piles = [
    [18.86, 5.32, 0.16, 0.32],
    [19.02, 5.42, 0.3, -0.4],
    [18.7, 5.46, 0.1, 1.1],
  ];
  for (let i = 0; i < piles.length; i++) {
    const [x, z, y, ry] = piles[i];
    const log = new THREE.CylinderGeometry(0.07 + i * 0.012, 0.08 + i * 0.012, 0.9 + i * 0.2, 6, 1, false);
    attachColor(log, i % 2 ? '#8e7958' : '#a08a66', 0.06);
    log.rotateZ(Math.PI / 2);
    log.rotateY(ry);
    log.translate(x, fy + y + 0.08, z);
    bag.add('drift', log);
  }
  const silverLog = new THREE.CylinderGeometry(0.13, 0.16, 2.3, 7, 1, false);
  attachColor(silverLog, '#a99a80', 0.06);
  silverLog.rotateZ(Math.PI / 2);
  silverLog.rotateY(0.28);
  silverLog.translate(19.16, LEDGE_Y + 0.2, 5.78);
  bag.add('drift', silverLog);
  bag.add('drift', stoneBlob({ detail: 1, sx: 0.22, sy: 0.16, sz: 0.18, seed: 42.1, jag: 2.0, x: 19.98, y: LEDGE_Y + 0.16, z: 5.42, color: '#7d6e58' }));

  // A stack of flat stones by the hearth and a small mortar.
  bag.add('rock', stoneBlob({ detail: 1, sx: 0.18, sy: 0.06, sz: 0.16, seed: 81.1, jag: 1.5, x: 18.62, y: fy + 0.02, z: 4.02, color: '#5b5c52' }));
  bag.add('rock', stoneBlob({ detail: 1, sx: 0.16, sy: 0.05, sz: 0.15, seed: 82.7, jag: 1.5, x: 18.67, y: fy + 0.09, z: 4.06, color: '#606157' }));
  const mortar = new THREE.CylinderGeometry(0.13, 0.1, 0.14, 10, 1, true);
  attachColor(mortar, '#8f7a5f', 0.05);
  mortar.translate(18.74, fy + 0.09, 4.06);
  bag.add('rock', mortar);
  bag.add('rock', stoneBlob({ detail: 1, sx: 0.07, sy: 0.14, sz: 0.07, seed: 77.4, jag: 1.2, x: 18.74, y: fy + 0.16, z: 4.1, color: '#8a8373' }));

  // Sun-bleached turtle shell / big flat shell leaning on the rock.
  const turtle = shellGeometry(2.6, 170);
  turtle.rotateZ(1.12);
  turtle.rotateY(0.4);
  turtle.translate(20.62, LEDGE_Y + 0.16, 1.1);
  bag.add('shell', turtle);

  // A string of small shells and bone beads over the west post.
  const beadCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(16.4, 9.86, 0.58),
    new THREE.Vector3(16.3, 9.58, 0.86),
    new THREE.Vector3(16.42, 9.36, 1.12),
  ]);
  bag.add('rope', new THREE.TubeGeometry(beadCurve, 10, 0.007, 3, false));
  for (let i = 0; i < 5; i++) {
    const g = shellGeometry(0.5 + (i % 2) * 0.2, 180 + i);
    const p = beadCurve.getPoint(0.15 + i * 0.17);
    g.rotateX(1.2);
    g.translate(p.x, p.y - 0.02, p.z);
    bag.add('shell', g);
  }
  void rng;
}

// ---------------------------------------------------------------------------
// The bed: driftwood frame, woven mat, layered hides, patchwork, netting
// ---------------------------------------------------------------------------

function buildBed(bag, rng) {
  const fy = SHELTER.floorY;
  const bx = 19.28;
  const bz = 1.52;
  const w = 1.16;
  const d = 1.9;
  const x0 = bx - w * 0.5;
  const x1 = bx + w * 0.5;
  const z0 = bz - d * 0.5;
  const z1 = bz + d * 0.5;
  const railY = fy + 0.27;
  const postTops = [];

  const corners = [
    [x0, z0, 0.78],
    [x1, z0, 0.72],
    [x0, z1, 0.62],
    [x1, z1, 0.58],
  ];
  for (let i = 0; i < corners.length; i++) {
    const [px, pz, h] = corners[i];
    const base = new THREE.Vector3(px + (rng() - 0.5) * 0.03, fy - 0.01, pz + (rng() - 0.5) * 0.03);
    const knee = new THREE.Vector3(px + (rng() - 0.5) * 0.05, fy + h * 0.55, pz + (rng() - 0.5) * 0.05);
    const top = new THREE.Vector3(px + (rng() - 0.5) * 0.04, fy + h, pz + (rng() - 0.5) * 0.04);
    bagStrut(bag, 'drift', base, knee, 0.058, '#9a8160', 6, 0.06);
    bagStrut(bag, 'drift', knee, top, 0.05, '#9a8160', 6, 0.06);
    bag.add('drift', stoneBlob({ detail: 1, sx: 0.065, sy: 0.04, sz: 0.06, seed: 300 + i * 4.4, jag: 1.6, x: top.x, y: top.y + 0.02, z: top.z, color: '#8b7453' }));
    postTops.push(top);
  }

  // Rails and slats.
  for (const [a, b] of [
    [new THREE.Vector3(x0, railY, z0), new THREE.Vector3(x0, railY + 0.01, z1)],
    [new THREE.Vector3(x1, railY, z0), new THREE.Vector3(x1, railY + 0.01, z1)],
    [new THREE.Vector3(x0, railY, z0), new THREE.Vector3(x1, railY + 0.01, z0)],
    [new THREE.Vector3(x0, railY, z1), new THREE.Vector3(x1, railY + 0.01, z1)],
  ]) {
    bagStrut(bag, 'drift', a, b, 0.042, '#8f7859', 5, 0.05);
  }
  for (let s = 0; s < 6; s++) {
    const z = z0 + 0.12 + (s / 5) * (d - 0.24);
    bagBox(bag, 'bamboo', w - 0.1, 0.032, 0.11, bx, fy + 0.31, z, 0, 0, 0, '#a89266', 0.05);
  }

  // Woven mat on the slats.
  addQuadGrid(
    bag,
    'mat',
    6,
    7,
    (i, j) => {
      const u = i / 6;
      const v = j / 7;
      const x = x0 + 0.05 + u * (w - 0.1);
      const z = z0 + 0.06 + v * (d - 0.12);
      const sag = Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.025;
      return new THREE.Vector3(x, fy + 0.345 - sag, z);
    },
    (i, j) => [(i / 6) * w, (j / 7) * d],
    colorFnFrom(['#b5a270', '#a08e5e', '#c0ae7c'], rng, 0.08)
  );

  // Layered hides and furs, the top one spilling over the rails.
  for (let layer = 0; layer < 3; layer++) {
    const palettes = [
      ['#7a5a3e', '#8d6b4b', '#6b4d34'],
      ['#9c7c58', '#b0906a', '#856545'],
      ['#a98a66', '#c2a37c', '#8a6b4c'],
    ];
    addQuadGrid(
      bag,
      'hide',
      7,
      7,
      (i, j) => {
        const u = i / 7;
        const v = j / 7;
        const edge = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2;
        const x = x0 - 0.03 + u * (w + 0.06);
        const z = z0 + 0.02 + v * (d - 0.02) + layer * 0.02;
        const sag = Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.04;
        const drape = Math.max(0, edge - 0.78) * (0.3 + layer * 0.06);
        return new THREE.Vector3(x, fy + 0.4 + layer * 0.055 - sag - drape, z);
      },
      (i, j) => [(i / 7) * w, (j / 7) * d],
      colorFnFrom(palettes[layer], rng, 0.09)
    );
  }
  // Fat fur pillow layer near the head.
  addQuadGrid(
    bag,
    'hide',
    5,
    4,
    (i, j) => {
      const u = i / 5;
      const v = j / 4;
      const x = x0 + 0.12 + u * (w - 0.24);
      const z = z0 + 0.1 + v * 0.42;
      return new THREE.Vector3(x, fy + 0.55 + Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.07, z);
    },
    (i, j) => [(i / 5) * w, (j / 4) * 0.42],
    colorFnFrom(['#c0a681', '#a88f6c', '#d0b895'], rng, 0.07)
  );

  // Patchwork blanket over the foot of the bed, folded back at the top.
  addQuadGrid(
    bag,
    'patch',
    6,
    5,
    (i, j) => {
      const u = i / 6;
      const v = j / 5;
      const z = z1 - 0.08 - v * 0.78;
      const x = x0 - 0.02 + u * (w + 0.04);
      const edge = Math.abs(u - 0.5) * 2;
      const drape = Math.max(0, edge - 0.8) * 0.18;
      return new THREE.Vector3(x, fy + 0.58 - Math.max(0, v - 0.7) * 0.08 - drape + Math.sin(u * 9) * 0.01, z);
    },
    (i, j) => [(i / 6) * (w + 0.04), (j / 5) * 0.78],
    colorFnFrom(['#a88b68', '#8f7a63', '#c0aa87'], rng, 0.08)
  );
  bagBox(bag, 'patch', w + 0.02, 0.11, 0.16, bx, fy + 0.63, z1 - 0.3, 0.06, 0, 0, '#b39b76', 0.03);

  // Patchwork cloth hanging off both long sides of the bed, frayed at the hem.
  for (const side of [-1, 1]) {
    const xEdge = side < 0 ? x0 - 0.02 : x1 + 0.02;
    addQuadGrid(
      bag,
      'patch',
      4,
      2,
      (i, j) => {
        const t = i / 4;
        const v = j / 2;
        const z = z0 + 0.28 + t * 1.4;
        const top = fy + 0.55;
        const drop = 0.34 + Math.abs(Math.sin(t * 7.3 + side)) * 0.12;
        const y = top - v * drop * (0.75 + 0.25 * Math.sin(t * Math.PI));
        const x = xEdge + side * (0.02 + v * 0.05) + Math.sin(t * 5 + v * 3) * 0.012;
        return new THREE.Vector3(x, y, z);
      },
      (i, j) => [(i / 4) * 1.4, (j / 2) * 0.4],
      colorFnFrom(['#9c8664', '#83704f', '#a8916c'], rng, 0.09)
    );
  }

  // Two soft hide pillows and a folded fur at the head.
  for (let i = 0; i < 2; i++) {
    const px = bx - 0.26 + i * 0.27;
    const pillow = new THREE.IcosahedronGeometry(1, 1);
    pillow.scale(0.29, 0.115, 0.19);
    attachColor(pillow, i ? '#b9a17c' : '#a68c69', 0.05);
    pillow.rotateY(0.18 - i * 0.36);
    pillow.translate(px, fy + 0.59, z0 + 0.32 + i * 0.04);
    bag.add(i ? 'patch' : 'hide', pillow);
  }
  const fold = new THREE.IcosahedronGeometry(1, 1);
  fold.scale(0.4, 0.13, 0.22);
  attachColor(fold, '#8d6b4b', 0.05);
  fold.rotateY(0.5);
  fold.translate(bx, fy + 0.62, z0 + 0.06);
  bag.add('hide', fold);

  // Mosquito netting: sagging ropes from the tall head posts to the roof.
  const netRng = rngFor(0xe11);
  for (const top of [postTops[0], postTops[1]]) {
    const anchor = new THREE.Vector3(top.x + (netRng() - 0.5) * 0.1, roofPoint(top.x, top.z, -0.16).y, top.z + (netRng() - 0.5) * 0.1);
    const mid = new THREE.Vector3((top.x + anchor.x) * 0.5, (top.y + anchor.y) * 0.5 - 0.06, (top.z + anchor.z) * 0.5);
    bag.add('rope', new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(top, mid, anchor), 6, 0.008, 3, false));
  }
  // Cross net over the mattress.
  for (let i = 0; i < 3; i++) {
    const z = z0 + 0.35 + i * 0.55;
    const a = new THREE.Vector3(x0 + 0.06, fy + 1.0, z);
    const b = new THREE.Vector3(x1 - 0.06, fy + 1.02, z);
    const mid = new THREE.Vector3(bx, fy + 0.9, z + 0.02);
    bag.add('rope', new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 5, 0.007, 3, false));
  }
  for (let i = 0; i < 2; i++) {
    const x = x0 + 0.2 + i * 0.55;
    const a = new THREE.Vector3(x, fy + 1.02, z0 + 0.16);
    const b = new THREE.Vector3(x, fy + 0.98, z0 + 1.6);
    const mid = new THREE.Vector3(x, fy + 0.9, z0 + 0.88);
    bag.add('rope', new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 5, 0.006, 3, false));
  }

  // A small driftwood trunk beside the bed for a lamp and a spare blanket.
  const trunk = new THREE.CylinderGeometry(0.15, 0.17, 0.42, 7, 1, false);
  attachColor(trunk, '#9a825f', 0.06);
  trunk.rotateY(0.4);
  trunk.translate(18.44, fy + 0.21, 2.52);
  bag.add('drift', trunk);
  bagBox(bag, 'patch', 0.34, 0.07, 0.26, 18.44, fy + 0.45, 2.52, 0, 0.5, 0, '#ab9270', 0.04);

  return { top: fy + 0.66, x: bx, z: bz };
}

// ---------------------------------------------------------------------------
// Low driftwood table with clay, gourds and the candle lantern
// ---------------------------------------------------------------------------

function buildTable(bag, rng) {
  const fy = SHELTER.floorY;
  const x = 17.2;
  const z = 2.42;
  const topY = fy + 0.5;

  // Two uneven driftwood slabs for a top.
  bag.add('drift', box(0.9, 0.065, 0.58, x, topY, z, 0.015, 0.09, 0.01, '#a18a68', 0.04));
  bag.add('drift', box(0.72, 0.05, 0.42, x + 0.08, topY + 0.055, z - 0.06, -0.02, -0.12, 0.02, '#b09672', 0.04));
  // Three branch legs, splayed.
  const legs = [
    [-0.34, -0.2],
    [0.34, -0.18],
    [0.02, 0.24],
  ];
  for (let i = 0; i < legs.length; i++) {
    const [ox, oz] = legs[i];
    const top = new THREE.Vector3(x + ox, topY - 0.03, z + oz);
    const foot = new THREE.Vector3(x + ox * 1.35 + (rng() - 0.5) * 0.05, fy, z + oz * 1.35 + (rng() - 0.5) * 0.05);
    bagStrut(bag, 'drift', foot, top, 0.048, '#977f5d', 5, 0.05);
  }
  // A cross stretcher and a rope tie.
  bagStrut(bag, 'bamboo', new THREE.Vector3(x - 0.3, fy + 0.16, z - 0.1), new THREE.Vector3(x + 0.3, fy + 0.17, z - 0.08), 0.025, '#a08a5e', 4, 0.05);
  bag.add('rope', knotAt(x + 0.2, fy + 0.2, z - 0.12, 0.055, 0.013));

  // Bowls, a gourd, a horn spoon and a folded cloth on the table.
  const b1 = clayBowlGeometry(1.0, 400);
  b1.translate(x - 0.28, topY + 0.065, z + 0.12);
  bag.add('clay', b1);
  const b2 = clayBowlGeometry(0.8, 401);
  b2.translate(x + 0.1, topY + 0.062, z + 0.16);
  bag.add('clayDark', b2);
  const gd = gourdsGeometry(1.15);
  gd.rotateZ(1.2);
  gd.translate(x + 0.26, topY + 0.13, z - 0.1);
  bag.add('clay', gd);
  // A dried gourd hanging off the table edge.
  const gd2 = gourdsGeometry(1.35);
  gd2.rotateZ(0.35);
  gd2.translate(x - 0.42, topY - 0.3, z - 0.12);
  bag.add('clay', gd2);
  bagStrut(bag, 'rope', new THREE.Vector3(x - 0.4, topY - 0.02, z - 0.12), new THREE.Vector3(x - 0.42, topY - 0.16, z - 0.12), 0.008, '#947a4e', 3, 0.04);

  // Candle lantern: a little bamboo-framed house with a translucent hide shell.
  const lx = x + 0.17;
  const lz = z - 0.18;
  const baseY = topY + 0.075;
  bagCyl(bag, 'drift', 0.105, 0.115, 0.028, 12, lx, baseY + 0.014, lz, 0, 0, 0, '#9d8664', 0.04);
  const corners4 = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];
  for (const [sx, sz] of corners4) {
    bagStrut(
      bag,
      'bamboo',
      new THREE.Vector3(lx + sx * 0.078, baseY, lz + sz * 0.078),
      new THREE.Vector3(lx + sx * 0.062, baseY + 0.385, lz + sz * 0.062),
      0.011,
      '#a8905f',
      4,
      0.04
    );
  }
  bagCyl(bag, 'drift', 0.095, 0.082, 0.026, 10, lx, baseY + 0.398, lz, 0, 0, 0, '#9a8260', 0.04);
  bagCyl(bag, 'bamboo', 0.012, 0.012, 0.07, 5, lx, baseY + 0.445, lz, 0, 0, 0, '#a58e60', 0.04);
  bag.add('rope', knotAt(lx, baseY + 0.47, lz, 0.055, 0.011));

  // Translucent wind shell (hide / paper), slightly tapered.
  const shell = new THREE.CylinderGeometry(0.082, 0.096, 0.33, 11, 1, true);
  attachColor(shell, '#e6c898', 0.02);
  shell.translate(lx, baseY + 0.21, lz);
  bag.add('lanternShell', shell);
  // Candle wax and wick inside.
  bagCyl(bag, 'candle', 0.043, 0.048, 0.095, 9, lx, baseY + 0.075, lz, 0, 0, 0, '#e0caa0', 0.02);
  bagCyl(bag, 'candle', 0.005, 0.005, 0.022, 4, lx, baseY + 0.132, lz, 0, 0, 0, '#3d332a', 0.02);
  // Shell vent holes so it does not smoke out.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4;
    const vent = new THREE.TorusGeometry(0.016, 0.005, 3, 6);
    attachColor(vent, '#8f7a54', 0.05);
    vent.rotateY(Math.PI / 2);
    vent.rotateX(a);
    vent.translate(lx + Math.cos(a) * 0.09, baseY + 0.36, lz + Math.sin(a) * 0.09);
    bag.add('drift', vent);
  }

  return { topY, x, z, lantern: { x: lx, y: baseY + 0.14, z: lz } };
}

// ---------------------------------------------------------------------------
// Second candle by the bed
// ---------------------------------------------------------------------------

function buildBedCandle(bag, rng) {
  const fy = SHELTER.floorY;
  const x = 19.08;
  const z = 0.68;
  const y = fy + 0.78;

  // Driftwood shelf pinned to the north wall.
  bagBox(bag, 'drift', 0.38, 0.035, 0.2, x, y, z + 0.04, 0, 0.06, 0, '#9c8461', 0.04);
  bagStrut(bag, 'bamboo', new THREE.Vector3(x - 0.14, y - 0.28, 0.53), new THREE.Vector3(x - 0.14, y - 0.02, z + 0.1), 0.018, '#a38c60', 4, 0.04);
  bagStrut(bag, 'bamboo', new THREE.Vector3(x + 0.14, y - 0.28, 0.53), new THREE.Vector3(x + 0.14, y - 0.02, z + 0.1), 0.018, '#a38c60', 4, 0.04);
  bagStrut(bag, 'rope', new THREE.Vector3(x - 0.14, y - 0.03, z + 0.08), new THREE.Vector3(x + 0.14, y - 0.03, z + 0.08), 0.009, '#947a4e', 3, 0.04);

  // Clay dish, wax candle, a pinch of dried herb.
  const dish = clayBowlGeometry(0.72, 444);
  dish.translate(x - 0.02, y + 0.045, z + 0.05);
  bag.add('clayDark', dish);
  bagCyl(bag, 'candle', 0.038, 0.042, 0.1, 8, x - 0.02, y + 0.1, z + 0.05, 0, 0, 0, '#e2cca2', 0.02);
  bagCyl(bag, 'candle', 0.004, 0.004, 0.02, 4, x - 0.02, y + 0.16, z + 0.05, 0, 0, 0, '#3b3229', 0.02);
  for (let i = 0; i < 5; i++) {
    bagStrut(
      bag,
      'drift',
      new THREE.Vector3(x + 0.1, y + 0.06, z + 0.08),
      new THREE.Vector3(x + 0.14 + (rng() - 0.5) * 0.05, y + 0.1 + rng() * 0.04, z + 0.06 + (rng() - 0.5) * 0.05),
      0.012,
      '#7f7a44',
      3,
      0.04
    );
  }
  // A shell and a little clay cup on the same shelf.
  const sh = shellGeometry(0.7, 460);
  sh.rotateY(1.2);
  sh.translate(x + 0.12, y + 0.06, z + 0.04);
  bag.add('shell', sh);

  return { x: x - 0.02, y: y + 0.16, z: z + 0.05 };
}

// ---------------------------------------------------------------------------
// Stone fire pit with a clay oil lamp and a tripod pot
// ---------------------------------------------------------------------------

function buildHearth(bag, rng) {
  const fy = SHELTER.floorY;
  const hx = 18.0;
  const hz = 4.55;
  const stoneRng = rngFor(0x11ab);

  // Ring of hearth stones.
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * TAU + 0.2;
    const r = 0.5 + stoneRng() * 0.07;
    bag.add(
      'rock',
      stoneBlob({
        detail: 1,
        sx: randRange(stoneRng, 0.12, 0.2),
        sy: randRange(stoneRng, 0.1, 0.17),
        sz: randRange(stoneRng, 0.1, 0.18),
        seed: 500 + i * 3.7,
        jag: 1.6,
        x: hx + Math.cos(a) * r,
        y: fy + 0.08,
        z: hz + Math.sin(a) * r,
        ry: stoneRng() * TAU,
        color: '#6a6a60',
        moss: 0.15,
      })
    );
  }
  // Ash bed and charred wood.
  bagCyl(bag, 'rock', 0.44, 0.46, 0.03, 14, hx, fy + 0.02, hz, 0, 0, 0, '#2b2b27', 0.02);
  for (let i = 0; i < 5; i++) {
    const a = stoneRng() * TAU;
    bag.add('rock', stoneBlob({ detail: 1, sx: 0.1, sy: 0.05, sz: 0.12, seed: 560 + i * 2.3, jag: 1.4, x: hx + Math.cos(a) * 0.22, y: fy + 0.04, z: hz + Math.sin(a) * 0.2, color: '#1d1d1a' }));
  }
  // Crossed driftwood logs.
  const logA = new THREE.Vector3(hx - 0.3, fy + 0.1, hz - 0.16);
  const logB = new THREE.Vector3(hx + 0.28, fy + 0.2, hz + 0.2);
  bagStrut(bag, 'drift', logA, logB, 0.075, '#5f4e3b', 6, 0.06);
  const logC = new THREE.Vector3(hx - 0.18, fy + 0.12, hz + 0.26);
  const logD = new THREE.Vector3(hx + 0.22, fy + 0.18, hz - 0.22);
  bagStrut(bag, 'drift', logC, logD, 0.065, '#63513c', 6, 0.06);

  // Tripod and hanging clay pot.
  const apex = new THREE.Vector3(hx, fy + 1.18, hz);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.5;
    const foot = new THREE.Vector3(hx + Math.cos(a) * 0.55, fy - 0.01, hz + Math.sin(a) * 0.55);
    bagStrut(bag, 'drift', foot, apex, 0.03, '#8d7657', 5, 0.05);
  }
  bag.add('rope', knotAt(apex.x, apex.y - 0.02, apex.z, 0.055, 0.014));
  const pot = clayJarGeometry(0.82);
  pot.scale(1, 0.8, 1);
  pot.translate(hx, fy + 0.69, hz);
  bag.add('clay', pot);
  bagStrut(bag, 'rope', new THREE.Vector3(hx, apex.y - 0.03, hz), new THREE.Vector3(hx, fy + 0.82, hz), 0.01, '#8c744c', 3, 0.04);

  // A small clay oil lamp on the hearth stones, with the fire's glow.
  const lamp = clayBowlGeometry(0.62, 600);
  lamp.translate(hx + 0.62, fy + 0.05, hz + 0.22);
  bag.add('clay', lamp);
  // Flame cones are separate so they can flicker.
  bag.add(
    'ember',
    new THREE.ConeGeometry(0.07, 0.24, 7)
      .translate(hx + 0.04, fy + 0.3, hz + 0.02)
  );
  bag.add(
    'ember',
    new THREE.ConeGeometry(0.05, 0.16, 6)
      .rotateZ(0.3)
      .translate(hx - 0.14, fy + 0.24, hz - 0.08)
  );
  bag.add(
    'ember',
    new THREE.ConeGeometry(0.035, 0.11, 5)
      .rotateZ(-0.25)
      .translate(hx + 0.16, fy + 0.2, hz + 0.12)
  );
  // Lamp wick flame.
  bag.add('ember', new THREE.ConeGeometry(0.022, 0.07, 5).translate(hx + 0.62, fy + 0.12, hz + 0.22));

  // A clay bowl and a clay jug beside the fire.
  bag.add('clayDark', clayBowlGeometry(1.1, 620).translate(hx + 0.48, fy + 0.06, hz - 0.5));
  const jug = clayJarGeometry(0.72);
  jug.translate(hx - 0.6, fy + 0.02, hz + 0.52);
  bag.add('clay', jug);

  // A flat anvil stone for cracking shells.
  bag.add('rock', stoneBlob({ detail: 1, sx: 0.3, sy: 0.07, sz: 0.24, seed: 640, jag: 1.4, x: 17.1, y: fy + 0.03, z: 4.18, color: '#63645a' }));
  void rng;
}

// ---------------------------------------------------------------------------
// A small candle lantern on a post beside the bridge landing
// ---------------------------------------------------------------------------

function buildLandingLantern(bag, rng) {
  // Moved to the south-west ledge edge: the narrow route from the bridge into
  // the shelter stays clear (no collider here any more either).
  const x = 15.45;
  const z = 5.78;
  const base = LEDGE_Y;

  // Crooked driftwood post, just outside the clear landing rectangle.
  bagStrut(bag, 'drift', new THREE.Vector3(x, base - 0.03, z), new THREE.Vector3(x + 0.02, base + 1.28, z + 0.02), 0.042, '#97805d', 6, 0.06);
  bagStrut(bag, 'bamboo', new THREE.Vector3(x - 0.22, base + 1.25, z), new THREE.Vector3(x + 0.03, base + 1.3, z), 0.018, '#a58f62', 4, 0.05);
  bagStrut(bag, 'rope', new THREE.Vector3(x - 0.2, base + 1.26, z), new THREE.Vector3(x - 0.2, base + 1.11, z), 0.007, '#947a4e', 3, 0.04);
  const dish = clayBowlGeometry(0.62, 720);
  dish.translate(x - 0.2, base + 1.1, z);
  bag.add('clayDark', dish);
  bagCyl(bag, 'candle', 0.032, 0.036, 0.08, 8, x - 0.2, base + 1.15, z, 0, 0, 0, '#e2cca2', 0.02);
  // Windbreak: a curved hide half-shell, open towards the bridge.
  const shield = new THREE.CylinderGeometry(0.088, 0.098, 0.24, 10, 1, true, 0, Math.PI);
  attachColor(shield, '#8a7350', 0.05);
  shield.translate(x - 0.2, base + 1.17, z);
  bag.add('hide', shield);
  // Little thatch roof to keep the rain off.
  const cap = new THREE.CylinderGeometry(0.17, 0.19, 0.035, 10, 1, false);
  attachColor(cap, '#8f7c52', 0.06);
  cap.rotateZ(0.1);
  cap.rotateX(0.06);
  cap.translate(x - 0.2, base + 1.32, z);
  bag.add('thatch', cap);
  // Rope wraps on the post.
  for (let i = 0; i < 3; i++) {
    const tor = new THREE.TorusGeometry(0.05, 0.01, 3, 8);
    attachColor(tor, '#93784f', 0.04);
    tor.rotateX(Math.PI / 2);
    tor.translate(x + 0.01, base + 1.14 + i * 0.06, z + 0.01);
    bag.add('rope', tor);
  }
  void rng;
  return { x: x - 0.2, y: base + 1.2, z };
}

// ---------------------------------------------------------------------------
// Hanging things: dried fish, herb bundles, shell-and-bamboo chime
// ---------------------------------------------------------------------------

function fishGeometry(scale = 1) {
  const geos = [];
  const body = new THREE.SphereGeometry(0.155 * scale, 10, 8);
  body.scale(0.26, 1.08, 0.52);
  attachColor(body, '#a9a18c', 0.04);
  geos.push(body);
  const tail = new THREE.ConeGeometry(0.1 * scale, 0.19 * scale, 3);
  tail.scale(1, 1, 0.22);
  attachColor(tail, '#8f8875', 0.04);
  tail.translate(0, 0.19 * scale, 0);
  geos.push(tail);
  const fin = new THREE.ConeGeometry(0.045 * scale, 0.1 * scale, 3);
  fin.scale(1, 1, 0.18);
  attachColor(fin, '#948d78', 0.04);
  fin.rotateZ(-0.5);
  fin.translate(-0.025 * scale, 0.02, 0);
  geos.push(fin);
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  return merged;
}

function buildHangingFish(materials, rng) {
  const fish = [];
  const spots = [
    [17.02, 3.62, 10.0, 0.95, 0.32],
    [17.74, 4.28, 10.18, 0.9, -0.4],
  ];
  for (let i = 0; i < spots.length; i++) {
    const [x, z, y, sc, phase] = spots[i];
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const rope = new THREE.Mesh(
      new THREE.CylinderGeometry(0.007, 0.007, 0.3, 4, 1, false),
      materials.rope
    );
    rope.position.y = -0.15;
    rope.castShadow = false;
    group.add(rope);
    const body = new THREE.Mesh(fishGeometry(sc), materials.fish);
    body.position.y = -0.42;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);
    group.userData = { phase, speed: 0.8 + rng() * 0.4 };
    fish.push(group);
  }
  return fish;
}

function buildHerbBundles(materials, rng) {
  const bundles = [];
  const spots = [
    [16.86, 1.18, 10.0],
    [17.58, 4.7, 10.24],
    [19.16, 3.12, 10.5],
    [18.2, 0.72, 10.26],
  ];
  for (let i = 0; i < spots.length; i++) {
    const [x, z, y] = spots[i];
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const stems = [];
    const leaves = [];
    const stemTones = ['#8f8a4e', '#7a753f', '#a39a5e'];
    for (let s = 0; s < 6; s++) {
      const a = (s / 6) * TAU + rng() * 0.5;
      const len = 0.32 + rng() * 0.2;
      const tip = new THREE.Vector3(Math.cos(a) * 0.09, -len, Math.sin(a) * 0.09);
      const start = new THREE.Vector3(Math.cos(a) * 0.015, -0.12, Math.sin(a) * 0.015);
      const stem = strut(start, tip, 0.006, stemTones[s % 3], 3, 0.04);
      if (stem) stems.push(stem);
      // leaf blades along the stem
      for (let l = 0; l < 3; l++) {
        const t = 0.4 + l * 0.22;
        const px = lerp(start.x, tip.x, t);
        const py = lerp(start.y, tip.y, t);
        const pz = lerp(start.z, tip.z, t);
        const ang = a + (rng() - 0.5) * 2.4;
        const reach = 0.09 + rng() * 0.07;
        const w = 0.025 + rng() * 0.02;
        const dx = Math.cos(ang) * reach;
        const dz = Math.sin(ang) * reach;
        const positions = new Float32Array([
          px - dz * w, py, pz + dx * w,
          px + dx * reach, py - 0.06 - rng() * 0.05, pz + dz * reach,
          px + dz * w, py, pz - dx * w,
        ]);
        const uvs = new Float32Array([0.1, 0.1, 0.85, 0.6, 0.15, 0.9]);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        g.computeVertexNormals();
        leaves.push(g);
      }
    }
    // Twine binding the bunch.
    for (let k = 0; k < 3; k++) {
      const tor = new THREE.TorusGeometry(0.045 - k * 0.005, 0.007, 3, 7);
      attachColor(tor, '#a08a5c', 0.04);
      tor.rotateX(Math.PI / 2);
      tor.translate(0, -0.12 - k * 0.02, 0);
      stems.push(tor);
    }
    const stemMesh = new THREE.Mesh(mergeGeometries(stems.filter(Boolean), false), materials.bamboo);
    stems.forEach((g) => g.dispose());
    stemMesh.castShadow = true;
    group.add(stemMesh);
    const leafMesh = new THREE.Mesh(mergeGeometries(leaves, false), materials.leaf);
    leaves.forEach((g) => g.dispose());
    leafMesh.castShadow = false;
    group.add(leafMesh);
    group.userData = { phase: rng() * TAU };
    bundles.push(group);
  }
  return bundles;
}

function buildChime(materials, rng) {
  const group = new THREE.Group();
  group.position.set(16.62, den(16.62) - 0.3, 4.4);
  const bambooParts = [];
  const shellParts = [];
  // Hanger and three hanging tubes with shells.
  const ring = new THREE.TorusGeometry(0.06, 0.008, 3, 8);
  attachColor(ring, '#947a4e', 0.04);
  ring.rotateX(Math.PI / 2);
  ring.translate(0, 0.02, 0);
  bambooParts.push(ring);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.3;
    const ox = Math.cos(a) * 0.055;
    const oz = Math.sin(a) * 0.055;
    const len = 0.32 + i * 0.09;
    bambooParts.push(strut(new THREE.Vector3(ox, 0, oz), new THREE.Vector3(ox, -len, oz), 0.006, '#8f7a4e', 3, 0.04));
    const tube = new THREE.CylinderGeometry(0.014, 0.016, 0.14 + i * 0.03, 6, 1, true);
    attachColor(tube, i === 0 ? '#a89466' : '#988457', 0.05);
    tube.translate(ox, -0.2 - i * 0.02, oz);
    bambooParts.push(tube);
    const sh = shellGeometry(0.7 - i * 0.1, 700 + i);
    sh.rotateX(1.2);
    sh.translate(ox, -len - 0.02, oz);
    shellParts.push(sh);
  }
  const bambooList = bambooParts.filter(Boolean);
  const bambooMesh = new THREE.Mesh(mergeGeometries(bambooList, false), materials.bamboo);
  bambooList.forEach((g) => g.dispose());
  bambooMesh.castShadow = true;
  group.add(bambooMesh);
  if (shellParts.length) {
    const shellMesh = new THREE.Mesh(mergeGeometries(shellParts, false), materials.shell);
    shellParts.forEach((g) => g.dispose());
    shellMesh.castShadow = true;
    group.add(shellMesh);
  }
  group.userData = { phase: rng() * TAU };
  return group;
}

// ---------------------------------------------------------------------------
// Artisanal hand-lashed covered fishing raft, fine-sand cove, reefs & stairs
// ---------------------------------------------------------------------------

/**
 * Hand-built, non-industrial fishing raft moored beside the banana-leaf refuge
 * fine-sand cove: uneven weathered driftwood & bamboo buoyancy logs, lashed
 * cross-battens, hand-trimmed vertical sticks holding up an animated weathered
 * oilcloth canvas rain canopy with overhanging rain-awning flaps, eave drips,
 * warm hanging brass storm lantern, twin seated benches, and handmade fishing
 * gear (bamboo fish trap/creel, draped fishing net + cork floats, bamboo rod,
 * wooden fish bucket, tackle crate, and hand-carved driftwood oar).
 */
function buildRaft(materials, rng) {
  const R = REFUGE_RAFT_COVE.raft;
  const group = new THREE.Group();
  group.name = 'refuge-fishing-raft';
  group.position.set(R.x, R.baseY, R.z);

  const bambooGeos = [];
  const driftGeos = [];
  const ropeGeos = [];
  const weaveGeos = [];
  const clayGeos = [];

  // 1) Larger high-freeboard hand-lashed sampan-raft hull (3.26 × 4.46 m)
  // Double-tier buoyancy logs + deep flotation runners + raised dry planked floor (deckLocalY = 0.50 -> +0.84 m above water!)
  const halfW = (R.maxX - R.minX) * 0.5;   // 1.63 m
  const fullL = R.maxZ - R.minZ;           // 4.46 m
  const halfL = fullL * 0.5;               // 2.23 m
  const deckLocalY = R.deckOffset ?? 0.50; // raised dry wooden floor (+0.50 m above raft baseY)
  const gunwaleTopY = deckLocalY + 0.38;   // 0.88 m -> solid 0.38 m high flared hull walls!

  // Deep submerged buoyancy keel pontoons fully immersed beneath the waterline
  for (const px of [-1.26, -0.44, 0.44, 1.26]) {
    const keelLog = new THREE.CylinderGeometry(0.125, 0.135, fullL * 0.94, 8, 1, false);
    attachColor(keelLog, '#3d3328', 0.06);
    keelLog.rotateX(Math.PI / 2);
    keelLog.translate(px, -0.26, 0);
    driftGeos.push(keelLog);
  }

  // Main tier of 15 heavy round driftwood & giant bamboo buoyancy logs — genuinely HALF-SUBMERGED (沁入水里!)
  // Centered at local y = -0.02 (world ~waterY + 0.02, radius 0.112) so the lower half sits deep in the water
  // and visibly dips & buoys up with every incoming wave!
  const logCount = 15;
  for (let i = 0; i < logCount; i++) {
    const u = i / (logCount - 1);
    const lx = -halfW + 0.10 + u * (halfW * 2 - 0.20);
    const edgeTaper = Math.abs(u - 0.5) * 2;
    const len = fullL - edgeTaper * 0.24 + (rng() - 0.5) * 0.26;
    const rad = 0.112 + (rng() - 0.5) * 0.018;
    const log = new THREE.CylinderGeometry(rad * 0.94, rad, len, 8, 1, false);
    const isBamboo = i % 3 === 1;
    attachColor(log, isBamboo ? '#7f6e4a' : i % 2 === 0 ? '#554736' : '#655440', 0.07);
    log.rotateX(Math.PI / 2);
    log.rotateY((rng() - 0.5) * 0.022);
    log.translate(lx, -0.02 + (rng() - 0.5) * 0.018, (rng() - 0.5) * 0.08);
    (isBamboo ? bambooGeos : driftGeos).push(log);
  }

  // 2) Raised timber raft-cradle (cross-baulks + heavy crib risers + longitudinal stringers) lifting the
  // dry wooden deck cleanly +0.84 m above the waterline while the round logs below sit immersed in the sea!
  for (const lz of [-1.85, -0.92, 0.0, 0.92, 1.85]) {
    // Lower cross-beams lashed directly onto the half-submerged round logs
    const beam = new THREE.CylinderGeometry(0.068, 0.072, halfW * 2.02, 7, 1, false);
    attachColor(beam, '#6b5841', 0.06);
    beam.rotateZ(Math.PI / 2);
    beam.translate(0, 0.13, lz);
    driftGeos.push(beam);
    // Heavy stout timber crib risers lifting the upper deck beams high & dry above swells
    for (const rx of [-1.36, -0.68, 0, 0.68, 1.36]) {
      driftGeos.push(box(0.14, deckLocalY - 0.24, 0.14, rx, (0.14 + deckLocalY - 0.10) * 0.5, lz, 0, 0, 0, '#62503b', 0.05));
    }
    // Upper transverse deck joists right underneath the floorboards
    driftGeos.push(box(halfW * 1.94, 0.12, 0.12, 0, deckLocalY - 0.14, lz, 0, 0, 0, '#725d44', 0.05));
    for (let k = 0; k < 7; k++) {
      const lx = -halfW + 0.16 + (k / 6) * (halfW * 2 - 0.32);
      const tor = new THREE.TorusGeometry(0.118, 0.016, 5, 10);
      attachColor(tor, '#826b44', 0.05);
      tor.rotateY(Math.PI / 2);
      tor.translate(lx, 0.06, lz);
      ropeGeos.push(tor);
    }
  }
  // Outer side plank fascia & splash skirts bridging the crib cradle cleanly along port/starboard/bow/stern
  driftGeos.push(box(0.07, 0.42, fullL - 0.22, -halfW + 0.07, deckLocalY - 0.26, 0, 0, 0, 0.04, '#5a4936', 0.06));
  driftGeos.push(box(0.07, 0.42, fullL - 0.22, halfW - 0.07, deckLocalY - 0.26, 0, 0, 0, -0.04, '#5a4936', 0.06));
  driftGeos.push(box(halfW * 1.90, 0.40, 0.07, 0, deckLocalY - 0.26, -halfL + 0.12, -0.05, 0, 0, '#574734', 0.06));
  driftGeos.push(box(halfW * 1.90, 0.40, 0.07, 0, deckLocalY - 0.26, halfL - 0.12, 0.05, 0, 0, '#574734', 0.06));
  // Longitudinal hull stringers underneath floorboards
  for (const sx of [-1.32, -0.66, 0, 0.66, 1.32]) {
    driftGeos.push(box(0.085, 0.075, fullL - 0.32, sx, deckLocalY - 0.08, 0, 0, 0, 0, '#6a5740', 0.05));
  }
  // Solid sealed bilge subfloor directly underneath the floorboards so warm cabin light never leaks into water underneath!
  driftGeos.push(box(halfW * 1.94, 0.04, fullL - 0.22, 0, deckLocalY - 0.055, 0, 0, 0, 0, '#5a4936', 0.04));
  // Solid dry floor decking (20 tight thick wooden planks -> ZERO water visible through floor!)
  const plankCount = 20;
  for (let i = 0; i < plankCount; i++) {
    const pz = -halfL + 0.16 + (i / (plankCount - 1)) * (fullL - 0.32);
    const pw = halfW * 1.92;
    const pd = (fullL - 0.30) / plankCount + 0.008;
    const plank = box(
      pw,
      0.044,
      pd,
      (rng() - 0.5) * 0.02,
      deckLocalY - 0.02 + (rng() - 0.5) * 0.004,
      pz,
      0,
      (rng() - 0.5) * 0.008,
      0,
      i % 3 === 0 ? '#816b51' : '#917a5d',
      0.06
    );
    driftGeos.push(plank);
  }

  // Solid raised flared wooden sampan sideboards / gunwale walls (0.38 m tall above deck -> total psychological safety!)
  // Port sideboard (-X, full length)
  driftGeos.push(box(0.075, 0.44, fullL - 0.14, -halfW + 0.04, deckLocalY + 0.18, 0, 0, 0, 0.12, '#755f46', 0.06));
  driftGeos.push(strut(new THREE.Vector3(-halfW + 0.01, gunwaleTopY, -halfL + 0.08), new THREE.Vector3(-halfW + 0.01, gunwaleTopY, halfL - 0.08), 0.048, '#8d7555', 6, 0.05));
  // Starboard sideboard (+X) with wide 1.15 m boarding cutout at local z = -2.05..-0.90 flush with the big boarding pier!
  driftGeos.push(box(0.075, 0.44, 0.22, halfW - 0.04, deckLocalY + 0.18, -halfL + 0.14, 0, 0, -0.12, '#755f46', 0.06));
  driftGeos.push(box(0.075, 0.14, 1.15, halfW - 0.04, deckLocalY + 0.04, -1.48, 0, 0, -0.06, '#755f46', 0.06));
  driftGeos.push(box(0.075, 0.44, 3.06, halfW - 0.04, deckLocalY + 0.18, 0.62, 0, 0, -0.12, '#755f46', 0.06));
  driftGeos.push(strut(new THREE.Vector3(halfW - 0.01, gunwaleTopY, -0.90), new THREE.Vector3(halfW - 0.01, gunwaleTopY, halfL - 0.08), 0.048, '#8d7555', 6, 0.05));
  // Bow (-Z) & Stern (+Z) solid flared transom coamings
  driftGeos.push(box(halfW * 1.96, 0.44, 0.075, 0, deckLocalY + 0.18, -halfL + 0.08, -0.14, 0, 0, '#725d44', 0.06));
  driftGeos.push(box(halfW * 1.96, 0.44, 0.075, 0, deckLocalY + 0.18, halfL - 0.08, 0.14, 0, 0, '#725d44', 0.06));
  driftGeos.push(strut(new THREE.Vector3(-halfW + 0.04, gunwaleTopY, -halfL + 0.06), new THREE.Vector3(halfW - 0.04, gunwaleTopY, -halfL + 0.06), 0.048, '#8d7555', 6, 0.05));
  driftGeos.push(strut(new THREE.Vector3(-halfW + 0.04, gunwaleTopY, halfL - 0.06), new THREE.Vector3(halfW - 0.04, gunwaleTopY, halfL - 0.06), 0.048, '#8d7555', 6, 0.05));
  // Internal hull knee ribs reinforcing the flared wooden sideboards
  for (const rz of [-1.72, -1.02, -0.34, 0.34, 1.02, 1.72]) {
    driftGeos.push(box(0.065, 0.36, 0.065, -halfW + 0.10, deckLocalY + 0.17, rz, 0, 0, 0.10, '#6a553e', 0.05));
    if (rz > -1.05 || rz < -1.70) {
      driftGeos.push(box(0.065, 0.36, 0.065, halfW - 0.10, deckLocalY + 0.17, rz, 0, 0, -0.10, '#6a553e', 0.05));
    }
  }
  // Stout hand-carved bow mooring cleat post at north-east corner (receives hawser from mooring boulder)
  driftGeos.push(strut(new THREE.Vector3(halfW - 0.20, 0.25, -halfL + 0.32), new THREE.Vector3(halfW - 0.16, gunwaleTopY + 0.22, -halfL + 0.30), 0.064, '#796449', 7, 0.06));
  for (let k = 0; k < 2; k++) {
    const cWrap = new THREE.TorusGeometry(0.074, 0.014, 5, 10);
    attachColor(cWrap, '#8f774c', 0.05);
    cWrap.rotateX(Math.PI / 2);
    cWrap.translate(halfW - 0.17, gunwaleTopY + 0.08 + k * 0.04, -halfL + 0.31);
    ropeGeos.push(cWrap);
  }

  // 3) Low Curved Arched Bamboo-Ribbed Tunnel Canopy (传统乌篷/渔船低矮拱形竹骨油布船篷)
  // Completely distinct from the tall rectangular flat-pitched burlap canopy upstairs:
  // 6 bent-bamboo semicircular arch hoops + 7 longitudinal bamboo purlins + dark waxed oilcloth hood!
  const canopyZ0 = (R.canopyMinZ ?? (R.z - 1.25)) - R.z; // -1.25 m
  const canopyZ1 = (R.canopyMaxZ ?? (R.z + 1.55)) - R.z; // +1.55 m
  const archSpanX = halfW - 0.06;                        // 1.57 m half-span
  const archSpringY = gunwaleTopY - 0.02;                // 0.86 m
  const archRiseY = (R.ridgeY - R.baseY) - archSpringY;  // 2.16 - 0.86 = 1.30 m (crown = 1.66 m above deck!)

  const evalArch = (s, radiusOffset = 0) => {
    // s in [-1, 1]: -1 = port gunwale, 0 = arch crown, +1 = starboard gunwale
    const ang = (1 - s) * Math.PI * 0.5; // pi -> 0
    const nx = -Math.cos(ang);
    const ny = Math.sin(ang);
    return {
      x: nx * (archSpanX + radiusOffset),
      y: archSpringY + ny * (archRiseY + radiusOffset),
    };
  };

  // 6 heat-bent curved bamboo arch hoops spaced cleanly across the middle cabin
  // PLUS matching outer split-bamboo press-strips (压篷竹弓) so the arched boat silhouette reads crisply outside AND inside!
  const hoopCount = 6;
  const hoopZs = [];
  for (let h = 0; h < hoopCount; h++) {
    const hz = lerp(canopyZ0, canopyZ1, h / (hoopCount - 1));
    hoopZs.push(hz);
    const pts = [];
    const outerPts = [];
    for (let k = 0; k <= 16; k++) {
      const s = -1 + (k / 16) * 2;
      const p = evalArch(s, 0);
      pts.push(new THREE.Vector3(p.x, p.y, hz));
      const po = evalArch(s, 0.068);
      outerPts.push(new THREE.Vector3(po.x, po.y, hz));
    }
    const hoopCurve = new THREE.CatmullRomCurve3(pts);
    const hoopTube = new THREE.TubeGeometry(hoopCurve, 22, 0.034, 6, false);
    attachColor(hoopTube, h % 2 === 0 ? '#b29968' : '#a48c5e', 0.06);
    bambooGeos.push(hoopTube);
    const outerBand = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outerPts), 22, 0.018, 5, false);
    attachColor(outerBand, '#aa9263', 0.05);
    bambooGeos.push(outerBand);
    // Double hemp lashings anchoring each bamboo hoop foot to the gunwale cap-rail
    for (const side of [-1, 1]) {
      const f = evalArch(side, 0);
      const lash = new THREE.TorusGeometry(0.056, 0.012, 4, 9);
      attachColor(lash, '#8d754a', 0.05);
      lash.rotateY(Math.PI / 2);
      lash.translate(f.x, f.y + 0.02, hz);
      ropeGeos.push(lash);
    }
  }

  // 7 longitudinal curved bamboo purlin stringers lashed across the 6 arch hoops
  const purlinS = [-0.82, -0.56, -0.28, 0, 0.28, 0.56, 0.82];
  for (const ps of purlinS) {
    const p = evalArch(ps, -0.022);
    bambooGeos.push(
      strut(
        new THREE.Vector3(p.x, p.y, canopyZ0 - 0.14),
        new THREE.Vector3(p.x, p.y, canopyZ1 + 0.14),
        ps === 0 ? 0.028 : 0.020,
        ps === 0 ? '#ae9564' : '#9c8558',
        5,
        0.05
      )
    );
    // Visible hemp rope cross-lashings at alternating hoop joints
    for (let h = 0; h < hoopZs.length; h += 2) {
      const wrap = new THREE.TorusGeometry(0.036, 0.008, 4, 8);
      attachColor(wrap, '#8c7448', 0.05);
      wrap.rotateX(Math.PI / 4);
      wrap.translate(p.x, p.y, hoopZs[h]);
      ropeGeos.push(wrap);
    }
  }

  // 4) Two wide cushioned wooden boat benches inside the arched cabin (for raftSeaSeat & raftCabinSeat)
  // Bench A (raftSeaSeat, north-center backless wooden sampan thwart facing +Z so raftCabinSeat stays 100% unobstructed!)
  const seaSeatLX = REFUGE_RAFT_COVE.raftSeaSeat.x - R.x;
  const seaSeatLZ = REFUGE_RAFT_COVE.raftSeaSeat.z - R.z;
  driftGeos.push(box(1.14, 0.055, 0.44, seaSeatLX, deckLocalY + 0.40, seaSeatLZ, 0, 0.01, 0, '#8d7455', 0.06));
  for (const bx of [-0.42, 0.42]) {
    driftGeos.push(box(0.075, 0.38, 0.36, seaSeatLX + bx, deckLocalY + 0.19, seaSeatLZ, 0, 0, 0, '#745f46', 0.05));
  }
  weaveGeos.push(box(0.98, 0.030, 0.38, seaSeatLX, deckLocalY + 0.445, seaSeatLZ, 0, 0.01, 0, '#b9a374', 0.07));

  // Bench B (raftCabinSeat, starboard side bench facing -X/-Z out front curved arch back to the original stilt cabin!)
  const cabSeatLX = REFUGE_RAFT_COVE.raftCabinSeat.x - R.x;
  const cabSeatLZ = REFUGE_RAFT_COVE.raftCabinSeat.z - R.z;
  driftGeos.push(box(0.46, 0.055, 1.28, cabSeatLX + 0.22, deckLocalY + 0.40, cabSeatLZ + 0.45, 0, -0.04, 0, '#8b7253', 0.06));
  for (const bz of [-0.46, 0.46]) {
    driftGeos.push(box(0.38, 0.38, 0.075, cabSeatLX + 0.22, deckLocalY + 0.19, cabSeatLZ + 0.45 + bz, 0, -0.04, 0, '#725d44', 0.05));
  }
  weaveGeos.push(box(0.40, 0.030, 1.10, cabSeatLX + 0.22, deckLocalY + 0.445, cabSeatLZ + 0.45, 0, -0.04, 0, '#b59f70', 0.07));

  // Low wooden tackle/tea chest tucked against starboard gunwale between the two benches
  driftGeos.push(box(0.42, 0.32, 0.68, halfW - 0.34, deckLocalY + 0.16, 0.12, 0, 0.04, 0, '#7c654a', 0.06));
  driftGeos.push(box(0.46, 0.04, 0.72, halfW - 0.34, deckLocalY + 0.33, 0.12, 0, 0.04, 0, '#8e7556', 0.06));

  // 5) Handmade fishing props ("打鱼用的道具") spread cleanly on the larger dry wooden fore/aft decks
  // (a) Woven bamboo fish trap / creel (竹编鱼篓) resting flat on the south-west stern fishing deck
  const creelBody = new THREE.CylinderGeometry(0.15, 0.23, 0.56, 10, 1, false);
  attachColor(creelBody, '#a69060', 0.08);
  creelBody.rotateZ(Math.PI / 2 - 0.04);
  creelBody.rotateY(0.38);
  creelBody.translate(-0.88, deckLocalY + 0.16, 1.74);
  weaveGeos.push(creelBody);
  const creelRim = new THREE.TorusGeometry(0.15, 0.019, 5, 12);
  attachColor(creelRim, '#8e774c', 0.05);
  creelRim.rotateY(Math.PI / 2 + 0.38);
  creelRim.translate(-1.14, deckLocalY + 0.18, 1.64);
  bambooGeos.push(creelRim);

  // (b) Weathered wooden fish bucket (旧木水桶) & clay bait jar on the north-west bow deck
  const bucketOuter = new THREE.CylinderGeometry(0.21, 0.17, 0.36, 12, 1, true);
  attachColor(bucketOuter, '#7d674c', 0.07);
  bucketOuter.translate(-0.96, deckLocalY + 0.18, -1.62);
  driftGeos.push(bucketOuter);
  const bucketBot = new THREE.CylinderGeometry(0.165, 0.165, 0.03, 10);
  attachColor(bucketBot, '#463b2f', 0.05);
  bucketBot.translate(-0.96, deckLocalY + 0.02, -1.62);
  driftGeos.push(bucketBot);
  for (const hy of [0.09, 0.27]) {
    const hoop = new THREE.TorusGeometry(0.185 + (hy - 0.09) * 0.18, 0.012, 4, 12);
    attachColor(hoop, '#52493f', 0.04);
    hoop.rotateX(Math.PI / 2);
    hoop.translate(-0.96, deckLocalY + hy, -1.62);
    ropeGeos.push(hoop);
  }
  const baitJar = clayJarGeometry(0.76);
  baitJar.translate(halfW - 0.36, deckLocalY + 0.36, -0.04);
  clayGeos.push(baitJar);

  // (c) Bamboo fishing rod (竹钓竿) propped off the stern-west gunwale out over the dark reef water
  const rodBase = new THREE.Vector3(-0.76, deckLocalY + 0.22, 1.32);
  const rodTip = new THREE.Vector3(-1.68, deckLocalY + 1.44, 3.32);
  bambooGeos.push(strut(rodBase, rodTip, 0.017, '#b49d6a', 6, 0.05));
  ropeGeos.push(strut(rodTip, new THREE.Vector3(rodTip.x - 0.04, 0.02, rodTip.z + 0.08), 0.0038, '#c6bc9c', 3, 0.03));
  const bobber = new THREE.SphereGeometry(0.038, 8, 6);
  attachColor(bobber, '#b84c36', 0.06);
  bobber.translate(rodTip.x - 0.04, 0.02, rodTip.z + 0.08);
  clayGeos.push(bobber);

  // (d) Long hand-carved driftwood sculling oar (橹 / yuloh) resting securely along port gunwale
  driftGeos.push(strut(new THREE.Vector3(-halfW + 0.22, deckLocalY + 0.16, -1.78), new THREE.Vector3(-halfW + 0.20, deckLocalY + 0.22, 1.72), 0.026, '#967d57', 6, 0.05));
  driftGeos.push(box(0.20, 0.026, 0.68, -halfW + 0.20, deckLocalY + 0.21, 1.88, 0, 0.04, 0.10, '#8a724e', 0.05));

  // (e) Coiled spare hemp mooring rope on the open bow deck (visible from raftCabinSeat!)
  for (let k = 0; k < 4; k++) {
    const coil = new THREE.TorusGeometry(0.16 + k * 0.035, 0.017, 5, 14);
    attachColor(coil, '#91784d', 0.05);
    coil.rotateX(Math.PI / 2);
    coil.translate(-0.36, deckLocalY + 0.02 + k * 0.014, -1.76);
    ropeGeos.push(coil);
  }
  // Second coil on stern deck
  for (let k = 0; k < 3; k++) {
    const coil = new THREE.TorusGeometry(0.14 + k * 0.032, 0.015, 5, 14);
    attachColor(coil, '#8e754b', 0.05);
    coil.rotateX(Math.PI / 2);
    coil.translate(0.54, deckLocalY + 0.02 + k * 0.013, 1.82);
    ropeGeos.push(coil);
  }

  // (f) Real knotted hemp fishing net (渔网) draped organically over the stern-east gunwale with cork floats
  const netGeo = new THREE.PlaneGeometry(1.36, 0.84, 12, 8);
  const nPos = netGeo.attributes.position;
  for (let i = 0; i < nPos.count; i++) {
    const nx = nPos.getX(i);
    const ny = nPos.getY(i);
    const fold = Math.sin(nx * 5.6 + ny * 3.4) * 0.052;
    const drapeZ = fold + (ny < 0 ? -ny * ny * 0.58 : 0);
    nPos.setZ(i, drapeZ);
  }
  netGeo.computeVertexNormals();
  const netMesh = new THREE.Mesh(netGeo, materials.net);
  netMesh.position.set(1.06, deckLocalY + 0.42, 1.76);
  netMesh.rotation.set(0.46, -0.72, 0.12);
  group.add(netMesh);
  for (let k = 0; k < 7; k++) {
    const cork = new THREE.CylinderGeometry(0.028, 0.028, 0.054, 6);
    attachColor(cork, '#c29c68', 0.08);
    cork.rotateZ(Math.PI / 2);
    cork.translate(0.68 + k * 0.12, deckLocalY + 0.06 + Math.sin(k * 1.1) * 0.024, 1.94 - k * 0.05);
    driftGeos.push(cork);
  }

  const addMerged = (list, mat) => {
    const valid = list.filter(Boolean);
    if (!valid.length) return;
    const m = new THREE.Mesh(mergeGeometries(valid, false), mat);
    valid.forEach((g) => g.dispose());
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  };
  addMerged(bambooGeos, materials.bamboo);
  addMerged(driftGeos, materials.drift);
  addMerged(ropeGeos, materials.rope);
  addMerged(weaveGeos, materials.weave);
  addMerged(clayGeos, materials.clay);

  // 6) Curved Arched Dark Waxed-Oilcloth Boat Hood (低矮拱形竹骨油布船篷)
  // Stretched tightly over the 6 bent-bamboo arch hoops with overlapping 3-tier rib ridges & rain visor lips!
  const cSegS = 24;
  const cSegZ = 20;
  const cGeo = new THREE.BufferGeometry();
  const cPos = [];
  const cBaseY = [];
  const cBaseX = [];
  const cFlutterMask = [];
  const cUv = [];
  const cCol = [];
  const cIdx = [];
  const hoodZ0 = canopyZ0 - 0.12;
  const hoodZ1 = canopyZ1 + 0.12;
  const cStride = cSegS + 1;
  for (let iz = 0; iz <= cSegZ; iz++) {
    const v = iz / cSegZ;
    const lz = lerp(hoodZ0, hoodZ1, v);
    // Find proximity to nearest bamboo arch hoop -> rib ridge bulges outward & pins cloth flutter
    let minHoopDist = 99;
    for (const hz of hoopZs) minHoopDist = Math.min(minHoopDist, Math.abs(lz - hz));
    const hoopRidge = Math.exp(-Math.pow(minHoopDist / 0.11, 2)) * 0.024;
    const betweenHoop = clamp(minHoopDist / 0.24, 0, 1);
    // Subtle 3-section overlapping Wupeng canopy tier steps
    const tierStep = (v > 0.34 && v < 0.66) ? 0.018 : 0;
    // Slight downward rain-visor brow at front/back open arch lips
    const endLip = (v < 0.06 || v > 0.94) ? -0.025 : 0;
    for (let ix = 0; ix <= cSegS; ix++) {
      const u = ix / cSegS;
      const s = -1 + u * 2; // -1 port -> 0 crown -> +1 starboard
      const p = evalArch(s, 0.036 + hoopRidge + tierStep);
      const lx = p.x;
      const ly = p.y + endLip;
      cPos.push(lx, ly, lz);
      cBaseX.push(lx);
      cBaseY.push(ly);
      // Flutter only between bamboo ribs & away from gunwale lashings
      cFlutterMask.push(betweenHoop * Math.sin(u * Math.PI));
      cUv.push(u * 2.4, v * 2.8);
      // Rich dark slate-olive oilcloth shading: darker damp hem & rib creases, subtle highlight over crown
      const crownLift = 0.84 + 0.22 * Math.sin(u * Math.PI);
      const ribAccent = 1.0 - hoopRidge * 3.8;
      const panelVar = (v > 0.34 && v < 0.66) ? 0.94 : 1.02;
      const sh = crownLift * ribAccent * panelVar;
      cCol.push(0.84 * sh, 0.92 * sh, 0.88 * sh);
    }
  }
  for (let iz = 0; iz < cSegZ; iz++) {
    for (let ix = 0; ix < cSegS; ix++) {
      const a = iz * cStride + ix;
      const b = a + 1;
      const c = a + cStride;
      const d = c + 1;
      cIdx.push(a, c, b, b, c, d);
    }
  }
  cGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
  cGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
  cGeo.setAttribute('color', new THREE.Float32BufferAttribute(cCol, 3));
  cGeo.setIndex(cIdx);
  cGeo.computeVertexNormals();
  const canopyMesh = new THREE.Mesh(cGeo, materials.raftCanvas);
  canopyMesh.name = 'raft-canvas-canopy';
  canopyMesh.castShadow = true;
  canopyMesh.receiveShadow = true;
  group.add(canopyMesh);

  // Zigzag hemp tie-down cords lashing both lower dark-oilcloth eaves down to the wooden gunwales
  const tieGeos = [];
  for (const side of [-1, 1]) {
    const eaveX = side * (archSpanX + 0.03);
    const railX = side * (halfW - 0.02);
    for (let h = 0; h < hoopZs.length - 1; h++) {
      const zA = hoopZs[h];
      const zB = hoopZs[h + 1];
      const zM = (zA + zB) * 0.5;
      tieGeos.push(strut(new THREE.Vector3(eaveX, archSpringY + 0.04, zA), new THREE.Vector3(railX, gunwaleTopY - 0.14, zM), 0.008, '#957b4e', 3, 0.04));
      tieGeos.push(strut(new THREE.Vector3(railX, gunwaleTopY - 0.14, zM), new THREE.Vector3(eaveX, archSpringY + 0.04, zB), 0.008, '#957b4e', 3, 0.04));
    }
  }
  addMerged(tieGeos, materials.rope);

  // 7) Hanging warm storm lantern suspended neatly inside the curved bamboo arch crown
  // Hung at (+0.62, crown-0.12, +0.42) so it warms ALL curved bamboo ribs & wooden deck without obstructing either seat's sightline!
  const lanternPivot = new THREE.Group();
  lanternPivot.position.set(0.62, archSpringY + archRiseY - 0.14, 0.42);
  const hangCord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 5), materials.rope);
  hangCord.position.y = -0.11;
  lanternPivot.add(hangCord);
  const raftLantern = buildHandLantern(materials, rng, 'raft-hanging-lantern');
  raftLantern.scale.setScalar(1.24);
  raftLantern.position.set(0, -0.48, 0);
  lanternPivot.add(raftLantern);
  const raftLight = new THREE.PointLight('#ffb76c', 10.2, 14.5, 1.62);
  raftLight.position.set(0, -0.34, 0);
  lanternPivot.add(raftLight);
  const raftCanopyGlow = new THREE.PointLight('#ffa958', 6.4, 8.2, 1.68);
  raftCanopyGlow.position.set(-0.45, -0.18, -0.15);
  lanternPivot.add(raftCanopyGlow);
  group.add(lanternPivot);

  // 8) Shimmering rain drips falling off the curved dark-oilcloth boat hood eaves & arch lips into the sea
  const raftDripOrigins = [];
  const rdRng = rngFor(9411);
  for (let i = 0; i < 56; i++) {
    const side = i % 4;
    if (side === 0) raftDripOrigins.push(new THREE.Vector3(-(archSpanX + 0.05), archSpringY - 0.02, randRange(rdRng, hoodZ0 + 0.06, hoodZ1 - 0.06)));
    else if (side === 1) raftDripOrigins.push(new THREE.Vector3(archSpanX + 0.05, archSpringY - 0.02, randRange(rdRng, hoodZ0 + 0.06, hoodZ1 - 0.06)));
    else {
      const s = randRange(rdRng, -0.88, 0.88);
      const ap = evalArch(s, 0.05);
      raftDripOrigins.push(new THREE.Vector3(ap.x, ap.y - 0.04, side === 2 ? hoodZ0 : hoodZ1));
    }
  }
  const raftEaveDrips = new DripCurtain(raftDripOrigins, { color: '#d4e6ec', intensity: 1.05 });
  group.add(raftEaveDrips.object);

  return {
    group,
    baseY: R.baseY,
    lanternPivot,
    raftLantern,
    raftLight,
    raftCanopyGlow,
    raftEaveDrips,
    canopy: { geo: cGeo, baseY: cBaseY, flutterMask: cFlutterMask, segX: cSegS, segZ: cSegZ, stride: cStride },
  };
}

/**
 * Fine-sand cove tucked beneath the banana-leaf refuge ledge, 2-flight walkable
 * driftwood staircase down from the shelter boardwalk, dark half-submerged
 * volcanic reefs ("暗礁"), mooring boulder + sagging hawser, boarding gangplank,
 * and dry under-house shore bench looking right at the moored raft.
 */
function buildRefugeSandCoveAndStairs(bag, group, materials, rng) {
  const S = STAIRS_REFUGE_COVE;
  const C = REFUGE_RAFT_COVE;
  const FY = C.floorY;

  // 1) High-detail sculpted organic coastal fine-sand cove (96×96) with natural scalloped shoreline & deep -1.85 m boat basin!
  const seg = 96;
  const minX = 10.0, maxX = 23.8, minZ = 4.2, maxZ = 18.0;
  const pos = [];
  const uvs = [];
  const cols = [];
  const idx = [];
  const dryCol = new THREE.Color('#dcc8a4');
  const dampCol = new THREE.Color('#968368');
  const wetCol = new THREE.Color('#3c3e3b');
  const tmp = new THREE.Color();
  for (let iz = 0; iz <= seg; iz++) {
    const vz = iz / seg;
    const z = lerp(minZ, maxZ, vz);
    for (let ix = 0; ix <= seg; ix++) {
      const vx = ix / seg;
      const x = lerp(minX, maxX, vx);
      const baseH = refugeSandHeightAt(x, z);
      const micro = (fbm2(x * 1.35 + 9.2, z * 1.35 - 3.7, 3) - 0.5) * 0.068;
      const rippleMask = clamp((baseH - 0.35) / 0.65, 0, 1);
      const ripple = Math.sin(z * 2.8 + x * 0.9 + Math.sin(x * 0.7) * 1.2) * 0.018 * rippleMask;
      const y = baseH + micro + ripple;
      pos.push(x, y, z);
      uvs.push((x - minX) * 0.55, (z - minZ) * 0.55);
      // Warm dry matte fine sand across the sheltered cove, darkening naturally toward waterline & basin
      const dryWeight = clamp((y - 0.72) / 0.48, 0, 1);
      const wetWeight = clamp((0.68 - y) / 0.85, 0, 1);
      tmp.copy(dampCol).lerp(dryCol, dryWeight).lerp(wetCol, wetWeight);
      const grain = 0.92 + (fbm2(x * 2.8, z * 2.8, 2) - 0.5) * 0.16;
      cols.push(tmp.r * grain, tmp.g * grain, tmp.b * grain);
    }
  }
  const stride = seg + 1;
  for (let iz = 0; iz < seg; iz++) {
    for (let ix = 0; ix < seg; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const sandGeo = new THREE.BufferGeometry();
  sandGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  sandGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  sandGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  sandGeo.setIndex(idx);
  sandGeo.computeVertexNormals();
  const sandMesh = new THREE.Mesh(sandGeo, materials.sand);
  sandMesh.name = 'refuge-fine-sand-cove';
  sandMesh.receiveShadow = true;
  group.add(sandMesh);

  // 2) Redesigned wide, 100% unobstructed 2-flight coastal driftwood staircase (zero rock clipping!)
  // Gate entry deck seamlessly extending off our widened west coastal boardwalk
  plankDeck(bag, { minX: S.upperMinX, maxX: S.upperMaxX + 0.18, minZ: S.gateMinZ, maxZ: S.gateMaxZ, y: LEDGE_Y + 0.04, seed: 8401, axis: 'x' });
  supportPole(bag, S.upperMinX + 0.10, S.gateMaxZ - 0.10, -2.2, LEDGE_Y - 0.12, 0.068, 8403);
  lowWoodRail(bag, S.upperMinX + 0.04, S.gateMinZ, S.upperMinX + 0.04, S.gateMaxZ, LEDGE_Y + 0.04, 8405, 0.78);

  // Upper flight descending south in clean open air: z = 7.55 -> 11.45, y = 7.75 -> 4.35
  stairRun(bag, {
    axis: 'z',
    x0: S.upperMinX,
    x1: S.upperMaxX,
    z0: S.upperStartZ,
    z1: S.upperEndZ,
    yLow: LEDGE_Y + 0.02,
    yHigh: S.midY,
    steps: 20,
    seed: 8410,
  });
  for (const hx of [S.upperMinX + 0.04, S.upperMaxX - 0.04]) {
    bagStrut(bag, 'drift', new THREE.Vector3(hx, LEDGE_Y + 0.88, S.upperStartZ), new THREE.Vector3(hx, S.midY + 0.88, S.upperEndZ), 0.028, '#9a825a', 5, 0.05);
    bagStrut(bag, 'rope', new THREE.Vector3(hx, LEDGE_Y + 0.48, S.upperStartZ), new THREE.Vector3(hx, S.midY + 0.48, S.upperEndZ), 0.014, '#8c744b', 4, 0.05);
  }
  // Clean mid-span grounded stilts placed cleanly along the north edge of the boarding pier (z = 8.42) so the pier floor is 100% obstacle-free!
  supportPole(bag, S.upperMinX + 0.08, 8.42, -2.2, 6.85, 0.064, 8414);
  supportPole(bag, S.upperMaxX - 0.08, 8.42, -2.2, 6.85, 0.064, 8415);

  // Spacious mid viewing landing at y = 4.35 m with grounded stilts & sturdy low wood railings
  plankDeck(bag, { minX: S.midMinX, maxX: S.midMaxX, minZ: S.midMinZ, maxZ: S.midMaxZ, y: S.midY, seed: 8420, axis: 'x' });
  for (const [px, pz, sd] of [
    [S.midMinX + 0.10, S.midMinZ + 0.10, 8421],
    [S.midMinX + 0.10, S.midMaxZ - 0.10, 8422],
    [S.midMaxX - 0.10, S.midMaxZ - 0.10, 8423],
    [S.midMaxX - 0.10, S.midMinZ + 0.10, 8424],
  ]) {
    supportPole(bag, px, pz, -2.2, S.midY - 0.14, 0.068, sd);
  }
  lowWoodRail(bag, S.midMinX + 0.04, S.midMinZ, S.midMinX + 0.04, S.midMaxZ, S.midY, 8425, 0.82);
  lowWoodRail(bag, S.midMinX + 0.04, S.midMaxZ - 0.04, S.midMaxX - 0.04, S.midMaxZ - 0.04, S.midY, 8426, 0.82);

  // Lower flight turning east cleanly across the open fine-sand beach: x = 15.80 -> 19.35, y = 4.35 -> 1.24 (ZERO rocks!)
  stairRun(bag, {
    axis: 'x',
    x0: S.lowerStartX,
    x1: S.lowerEndX,
    z0: S.lowerMinZ,
    z1: S.lowerMaxZ,
    yLow: S.midY,
    yHigh: FY,
    steps: 18,
    seed: 8430,
  });
  for (const hz of [S.lowerMinZ + 0.04, S.lowerMaxZ - 0.04]) {
    bagStrut(bag, 'drift', new THREE.Vector3(S.lowerStartX, S.midY + 0.88, hz), new THREE.Vector3(S.lowerEndX, FY + 0.88, hz), 0.028, '#9a825a', 5, 0.05);
    bagStrut(bag, 'rope', new THREE.Vector3(S.lowerStartX, S.midY + 0.48, hz), new THREE.Vector3(S.lowerEndX, FY + 0.48, hz), 0.014, '#8c744b', 4, 0.05);
  }
  supportPole(bag, 17.55, S.lowerMaxZ - 0.08, refugeSandHeightAt(17.55, S.lowerMaxZ - 0.08) - 0.55, 2.75, 0.062, 8434);
  supportPole(bag, 17.55, S.lowerMinZ + 0.08, refugeSandHeightAt(17.55, S.lowerMinZ + 0.08) - 0.55, 2.75, 0.062, 8435);

  // 3) Spacious fine-sand cove bench (clear south of all stair stilts!), shore lantern & BIG Wooden Boarding Pier!
  const benchX = C.coveSeat.x;
  const benchZ = C.coveSeat.z;
  const benchYaw = Math.atan2(C.coveSeat.look[0] - benchX, C.coveSeat.look[2] - benchZ);
  const benchG = new THREE.Group();
  benchG.position.set(benchX, Math.max(0.75, refugeSandHeightAt(benchX, benchZ)), benchZ);
  benchG.rotation.y = benchYaw;
  const bSeat = new THREE.Mesh(box(1.36, 0.06, 0.48, 0, 0.46, 0, 0, 0, 0, '#8d7455', 0.06), materials.drift);
  const bBack = new THREE.Mesh(box(1.36, 0.34, 0.05, 0, 0.78, -0.22, -0.14, 0, 0, '#846c4f', 0.06), materials.drift);
  const bMat = new THREE.Mesh(box(1.16, 0.03, 0.42, 0, 0.50, 0.01, 0, 0, 0, '#baa476', 0.07), materials.weave);
  benchG.add(bSeat, bBack, bMat);
  for (const lx of [-0.52, 0.52]) {
    benchG.add(new THREE.Mesh(box(0.07, 0.46, 0.38, lx, 0.23, 0, 0, 0, 0, '#745e45', 0.05), materials.drift));
    benchG.add(new THREE.Mesh(box(0.06, 0.42, 0.06, lx, 0.65, -0.21, -0.14, 0, 0, '#745e45', 0.05), materials.drift));
  }
  group.add(benchG);

  // BIG Sturdy Wooden Boarding Pier / Dock (登船大平台: 2.70 m × 2.30 m) right beside the arched boat!
  const P = C.pier;
  plankDeck(bag, { minX: P.minX, maxX: P.maxX, minZ: P.minZ, maxZ: P.maxZ, y: P.y, seed: 8450, axis: 'z' });
  // 6 heavy grounded timber dock pilings driven deep into the seabed (y = -2.4 -> pier y + 0.52 as dock bollards!)
  for (const [px, pz, topH, sd] of [
    [P.minX + 0.12, P.minZ + 0.12, P.y + 0.52, 8451],
    [P.minX + 0.12, P.maxZ - 0.12, P.y + 0.52, 8452],
    [(P.minX + P.maxX) * 0.5, P.minZ + 0.12, P.y - 0.08, 8453],
    [(P.minX + P.maxX) * 0.5, P.maxZ - 0.12, P.y - 0.08, 8454],
    [P.maxX - 0.12, P.minZ + 0.12, P.y - 0.08, 8455],
    [P.maxX - 0.12, P.maxZ - 0.12, P.y - 0.08, 8456],
  ]) {
    supportPole(bag, px, pz, -2.4, topH, 0.078, sd);
  }
  // Low protective wooden pier railings along north & south edges (leaving west boat-boarding face & east steps wide open!)
  lowWoodRail(bag, P.minX + 0.12, P.minZ + 0.06, P.maxX - 0.06, P.minZ + 0.06, P.y, 8457, 0.68);
  lowWoodRail(bag, P.minX + 0.12, P.maxZ - 0.06, P.maxX - 0.06, P.maxZ - 0.06, P.y, 8458, 0.68);
  // Wide 4-step wooden pier stairs rising gently from the dock (y = 0.92) onto the dry fine-sand beach (y = 1.24)
  for (let i = 0; i < 4; i++) {
    const t = (i + 0.5) / 4;
    const sx = lerp(P.maxX, P.stepsMaxX, t);
    const sy = lerp(P.y + 0.02, FY, t);
    bag.add('drift', box(0.26, 0.06, 1.88, sx, sy, (P.minZ + P.maxZ) * 0.5, 0, 0, 0, i % 2 ? '#8d7556' : '#7d674d', 0.06));
  }
  // Coiled dock rope on the north-west boarding bollard + warm pier guide lantern
  for (let k = 0; k < 3; k++) {
    const dCoil = new THREE.TorusGeometry(0.11 + k * 0.022, 0.014, 4, 12);
    attachColor(dCoil, '#8f774c', 0.05);
    dCoil.rotateX(Math.PI / 2);
    dCoil.translate(P.minX + 0.12, P.y + 0.28 + k * 0.032, P.minZ + 0.12);
    bag.add('rope', dCoil);
  }

  // Shore driftwood lantern post on the wide fine sand beside the bench (clear of all stairs & rocks!)
  bagStrut(bag, 'drift', new THREE.Vector3(C.shoreLamp.x, FY - 0.15, C.shoreLamp.z), new THREE.Vector3(C.shoreLamp.x, C.shoreLamp.y + 0.35, C.shoreLamp.z), 0.055, '#806a4f', 6, 0.06);
  bagStrut(bag, 'drift', new THREE.Vector3(C.shoreLamp.x, C.shoreLamp.y + 0.24, C.shoreLamp.z), new THREE.Vector3(C.shoreLamp.x - 0.34, C.shoreLamp.y + 0.22, C.shoreLamp.z + 0.14), 0.032, '#8b7355', 5, 0.05);
  const shoreLanternMesh = buildHandLantern(materials, rng, 'refuge-shore-lantern');
  shoreLanternMesh.scale.setScalar(1.32);
  shoreLanternMesh.position.set(C.shoreLamp.x - 0.30, C.shoreLamp.y - 0.18, C.shoreLamp.z + 0.12);
  group.add(shoreLanternMesh);
  const shoreLight = new THREE.PointLight('#ffb76e', 9.2, 16.0, 1.6);
  shoreLight.position.set(C.shoreLamp.x - 0.30, C.shoreLamp.y + 0.02, C.shoreLamp.z + 0.12);
  group.add(shoreLight);

  // Mid-stair wayfinding brass lantern
  const stairMidLantern = buildHandLantern(materials, rng, 'refuge-stair-mid-lantern');
  stairMidLantern.scale.setScalar(1.12);
  stairMidLantern.position.set(S.midMinX + 0.18, S.midY + 0.84, S.midMaxZ - 0.16);
  group.add(stairMidLantern);
  const stairMidLight = new THREE.PointLight('#ffb266', 5.2, 9.6, 1.8);
  stairMidLight.position.set(S.midMinX + 0.18, S.midY + 0.98, S.midMaxZ - 0.16);
  group.add(stairMidLight);

  // 4) Deeply Rooted Mooring Boulder (系缆礁石) with multi-loop rope & hawser to the boat's bow cleat
  const mr = C.mooringRock;
  bag.add('rock', stoneBlob({ detail: 3, sx: 0.82, sy: 2.20, sz: 0.78, seed: 8511, jag: 1.55, x: mr.x, y: mr.y - 1.55, z: mr.z, ry: 0.6, color: '#393f3e', moss: 0.35, wet: 0.85 }));
  for (let k = 0; k < 4; k++) {
    const loop = new THREE.TorusGeometry(0.56 - k * 0.03, 0.022, 5, 16);
    attachColor(loop, '#8e754a', 0.05);
    loop.rotateX(Math.PI / 2 + (k - 1.5) * 0.06);
    loop.translate(mr.x, mr.y + 0.06 + k * 0.045, mr.z);
    bag.add('rope', loop);
  }
  const hawser = new THREE.CatmullRomCurve3([
    new THREE.Vector3(mr.x - 0.42, mr.y + 0.20, mr.z + 0.24),
    new THREE.Vector3(13.85, 0.96, 8.75),
    new THREE.Vector3(C.raft.maxX - 0.18, C.raft.deckY + 0.46, C.raft.minZ + 0.32),
  ]);
  const hawserGeo = new THREE.TubeGeometry(hawser, 16, 0.024, 6, false);
  attachColor(hawserGeo, '#8f774c', 0.05);
  bag.add('rope', hawserGeo);

  // 5) Deeply Rooted Dark Volcanic Sea-Stacks / Reefs ("暗礁") — EVERY rock plunges deep down to y < -3.0 m (ZERO floating rocks!)
  // Format: [x, peakY, z, sx, sz, seed]
  const reefStacks = [
    [8.25, 0.72, 12.15, 1.05, 0.92, 8601],
    [9.15, 0.38, 14.25, 0.88, 0.78, 8602],
    [13.45, 0.64, 15.65, 1.15, 0.95, 8603],
    [14.75, 0.44, 16.45, 0.92, 0.82, 8604],
    [17.45, 0.68, 16.85, 1.25, 1.02, 8605],
    [7.25, 0.88, 10.45, 1.28, 1.06, 8608],
    [11.45, 0.56, 16.85, 1.12, 0.92, 8609],
    [20.25, 0.82, 16.15, 1.32, 1.08, 8610],
    [9.65, 0.36, 15.85, 0.94, 0.84, 8611],
    [6.85, 0.68, 13.45, 1.08, 0.92, 8613],
    // Grounded back sheltering cliff-foot boulders along the far north-east edge of the spacious fine-sand cove
    [20.85, FY + 1.35, 6.45, 1.48, 1.18, 8614],
    [22.45, FY + 1.55, 8.65, 1.42, 1.28, 8615],
  ];
  for (const [rx, peakY, rz, sx, sz, seed] of reefStacks) {
    const sy = Math.max(2.35, (peakY + 3.2) * 0.55);
    const centerY = peakY - sy * 0.82;
    bag.add('rock', stoneBlob({
      detail: 3,
      sx,
      sy,
      sz,
      seed,
      jag: 1.55,
      x: rx,
      y: centerY,
      z: rz,
      ry: seed * 0.37,
      color: peakY < 1.2 ? '#272f31' : '#454842',
      moss: peakY < 1.2 ? 0.12 : 0.38,
      wet: peakY < 1.2 ? 0.95 : 0.65,
    }));
  }

  // 6) Organic Coastal Shore Armor & Beach Detailing (completely eliminates smooth "sand-ball" edge!):
  //    Uses photoreal CC0 triplanar coastal basalt material (materials.rock) on sculpted high-detail
  //    wave-worn shore rocks & pebbles nestled deeply into the scalloped sand rim!
  const cobGeo = new THREE.IcosahedronGeometry(1, 3);
  const cp = cobGeo.attributes.position;
  const cobVCols = new Float32Array(cp.count * 3);
  for (let i = 0; i < cp.count; i++) {
    const vx = cp.getX(i), vy = cp.getY(i), vz = cp.getZ(i);
    const n = 0.78 + 0.36 * fbm2(vx * 2.2 + 4.3, vz * 2.2 - 2.7, 3);
    cp.setXYZ(i, vx * n, vy * n * 0.52, vz * n);
    cobVCols[i * 3] = 0.78;
    cobVCols[i * 3 + 1] = 0.79;
    cobVCols[i * 3 + 2] = 0.80;
  }
  cobGeo.setAttribute('color', new THREE.BufferAttribute(cobVCols, 3));
  cobGeo.computeVertexNormals();

  const shoreStones = [];
  // Ring of grounded half-buried dark basalt shore rocks hugging the outer scalloped sand rim
  for (let i = 0; i < 60; i++) {
    const ang = (i / 60) * Math.PI * 2 + (rng() - 0.5) * 0.12;
    const rad = 0.84 + rng() * 0.34;
    const sx = 18.95 + Math.cos(ang) * 3.45 * rad;
    const sz = 11.15 + Math.sin(ang) * 4.45 * rad;
    if (sx < 15.65 && sz > 7.8 && sz < 11.6) continue;
    if (Math.hypot(sx - C.coveSeat.x, sz - C.coveSeat.z) < 1.45) continue;
    const sy = refugeSandHeightAt(sx, sz);
    if (sy < -0.18 || sy > 1.02) continue;
    const sc = randRange(rng, 0.22, 0.62);
    shoreStones.push({ x: sx, y: sy, z: sz, sc, big: true });
  }
  // 175 scattered coastal pebbles & wet tidal gravel stones across the cove
  for (let i = 0; i < 175; i++) {
    const px = randRange(rng, 14.8, 22.8);
    const pz = randRange(rng, 6.2, 16.4);
    const py = refugeSandHeightAt(px, pz);
    if (py < 0.02 || py > 1.32) continue;
    if (Math.hypot(px - C.coveSeat.x, pz - C.coveSeat.z) < 0.95) continue;
    const sc = randRange(rng, 0.045, 0.155);
    shoreStones.push({ x: px, y: py, z: pz, sc, big: false });
  }
  if (shoreStones.length) {
    const stoneInst = new THREE.InstancedMesh(cobGeo, materials.rock, shoreStones.length);
    stoneInst.name = 'refuge-cove-shore-stones';
    stoneInst.receiveShadow = true;
    const mat4 = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const eul = new THREE.Euler();
    const scl = new THREE.Vector3();
    const cTmp = new THREE.Color();
    for (let i = 0; i < shoreStones.length; i++) {
      const st = shoreStones[i];
      eul.set((rng() - 0.5) * 0.42, rng() * Math.PI * 2, (rng() - 0.5) * 0.42);
      quat.setFromEuler(eul);
      scl.set(
        st.sc * randRange(rng, 0.88, 1.55),
        st.sc * randRange(rng, 0.42, 0.82),
        st.sc * randRange(rng, 0.85, 1.45)
      );
      mat4.compose(new THREE.Vector3(st.x, st.y - st.sc * (st.big ? 0.14 : 0.05), st.z), quat, scl);
      stoneInst.setMatrixAt(i, mat4);
      const g = st.big ? randRange(rng, 0.55, 0.86) : randRange(rng, 0.62, 1.04);
      cTmp.setRGB(g * 0.96, g * 0.99, g * 1.02);
      stoneInst.setColorAt(i, cTmp);
    }
    stoneInst.instanceMatrix.needsUpdate = true;
    if (stoneInst.instanceColor) stoneInst.instanceColor.needsUpdate = true;
    group.add(stoneInst);
  }

  return { shoreLanternMesh, shoreLight, stairMidLantern, stairMidLight };
}

function buildRopeLadder(materials, rng) {
  const group = new THREE.Group();
  const top = new THREE.Vector3(15.62, LEDGE_Y - 0.08, 5.28);
  const bottom = new THREE.Vector3(14.05, 0.42, 7.05);
  const ropeGeos = [];
  const rungGeos = [];
  const left = [];
  const right = [];
  const steps = 8;
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const p = new THREE.Vector3().lerpVectors(top, bottom, t);
    const bow = Math.sin(t * Math.PI);
    p.x += bow * 0.3 + Math.sin(t * 6.1) * 0.03;
    p.z -= bow * 0.2 + Math.sin(t * 4.7 + 1.2) * 0.03;
    left.push(new THREE.Vector3(p.x + 0.19, p.y, p.z));
    right.push(new THREE.Vector3(p.x - 0.19, p.y, p.z));
  }
  for (const side of [left, right]) {
    const tubeGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(side), 22, 0.02, 4, false);
    attachColor(tubeGeo, '#8d764c', 0.04);
    ropeGeos.push(tubeGeo);
  }
  // Hanging rungs, unevenly spaced and rotated.
  const rungCount = 21;
  for (let r = 0; r < rungCount; r++) {
    const t = 0.03 + (r / (rungCount - 1)) * 0.94;
    const a = samplePolyline(left, t);
    const b = samplePolyline(right, t);
    const jitter = new THREE.Vector3(0, 0, (rng() - 0.5) * 0.05);
    const aa = a.clone().add(jitter);
    const bb = b.clone().add(jitter);
    const rung = strut(aa, bb, 0.016, r === 5 ? '#7d6b4e' : '#96805c', 4, 0.05);
    if (rung) rungGeos.push(rung);
    if (r % 2 === 0) {
      const tor = new THREE.TorusGeometry(0.026, 0.009, 3, 6);
      attachColor(tor, '#8d764c', 0.04);
      tor.rotateY(Math.PI / 2);
      tor.translate(bb.x, bb.y, bb.z);
      ropeGeos.push(tor);
    }
  }
  // Top ties into the rock and a peg lashed at the rim.
  const pegA = new THREE.Vector3(15.86, LEDGE_Y + 0.04, 5.34);
  const pegB = new THREE.Vector3(15.42, LEDGE_Y + 0.04, 5.18);
  rungGeos.push(strut(pegA, pegB, 0.028, '#8a7454', 5, 0.05));
  for (const side of [left[0], right[0]]) {
    ropeGeos.push(strut(side, new THREE.Vector3(side.x + 0.16, side.y + 0.02, side.z + 0.06), 0.018, '#8d764c', 4, 0.04));
  }
  // A heavy knot where the ladder hangs free above the tide.
  const knot = new THREE.TorusGeometry(0.055, 0.018, 4, 9);
  attachColor(knot, '#806b47', 0.04);
  knot.rotateX(0.8);
  knot.translate(bottom.x + 0.1, bottom.y + 0.12, bottom.z - 0.05);
  ropeGeos.push(knot);

  const ropeList = ropeGeos.filter(Boolean);
  const ropeMesh = new THREE.Mesh(mergeGeometries(ropeList, false), materials.rope);
  ropeList.forEach((g) => g.dispose());
  ropeMesh.castShadow = true;
  group.add(ropeMesh);
  const rungList = rungGeos.filter(Boolean);
  const rungMesh = new THREE.Mesh(mergeGeometries(rungList, false), materials.bamboo);
  rungList.forEach((g) => g.dispose());
  rungMesh.castShadow = true;
  group.add(rungMesh);
  return group;
}

/** Sample a polyline of Vector3 points at t in [0,1]. */
function samplePolyline(points, t) {
  const f = clamp(t, 0, 1) * (points.length - 1);
  const i = Math.floor(f);
  const j = Math.min(points.length - 1, i + 1);
  return new THREE.Vector3().lerpVectors(points[i], points[j], f - i);
}

// ---------------------------------------------------------------------------
// Mossy vines over the overhang, ferns in every crack
// ---------------------------------------------------------------------------

function buildVines(materials, rng) {
  const vines = [];
  const spots = [
    { x: 18.62, y: 13.1, z: 3.1, len: 3.7 },
    { x: 18.95, y: 11.9, z: 3.12, len: 2.7 },
    { x: 19.55, y: 10.2, z: 2.05, len: 2.2 },
    { x: 18.95, y: 14.4, z: 3.6, len: 3.0 },
    { x: 19.52, y: 9.9, z: 2.6, len: 1.8 },
    { x: 19.25, y: 10.4, z: 4.4, len: 2.0 },
  ];
  for (let v = 0; v < spots.length; v++) {
    const sp = spots[v];
    const phase = rng() * TAU;
    const group = new THREE.Group();
    group.position.set(sp.x, sp.y, sp.z);
    const pts = [new THREE.Vector3(0, 0, 0)];
    const segs = 7;
    for (let k = 1; k <= segs; k++) {
      const t = k / segs;
      pts.push(
        new THREE.Vector3(
          Math.sin(k * 1.7 + phase) * 0.13 * t + Math.sin(t * 4.2) * 0.06,
          -sp.len * t,
          Math.cos(k * 1.3 + phase) * 0.11 * t
        )
      );
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.TubeGeometry(curve, 16, 0.012 + 0.004 * ((v + 1) % 3), 4, false);
    attachColor(tube, '#4c5a34', 0.06);
    const stemMesh = new THREE.Mesh(tube, materials.vine);
    stemMesh.castShadow = true;
    group.add(stemMesh);

    const leafGeos = [];
    const leafCount = 11;
    for (let k = 0; k < leafCount; k++) {
      const t = 0.08 + (k / leafCount) * 0.88;
      const p = curve.getPoint(t);
      const ang = phase + k * 1.9;
      const reach = 0.09 + rng() * 0.08;
      const w = 0.03 + rng() * 0.025;
      const dx = Math.cos(ang) * reach;
      const dz = Math.sin(ang) * reach;
      const dy = -0.03 - rng() * 0.05;
      const positions = new Float32Array([
        p.x - dz * w, p.y, p.z + dx * w,
        p.x + dx, p.y + dy, p.z + dz,
        p.x + dz * w, p.y - 0.01, p.z - dx * w,
      ]);
      const uvs = new Float32Array([0.08, 0.1, 0.9, 0.6, 0.1, 0.9]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.computeVertexNormals();
      leafGeos.push(g);
    }
    const leafMesh = new THREE.Mesh(mergeGeometries(leafGeos, false), materials.leaf);
    leafGeos.forEach((g) => g.dispose());
    group.add(leafMesh);
    group.userData = { phase };
    vines.push(group);
  }
  return vines;
}

function buildFerns(materials) {
  const rng = rngFor(0x2f87);
  const planeGeo = new THREE.PlaneGeometry(0.72, 1.05);
  planeGeo.translate(0, 0.525, 0);
  const crossGeo = planeGeo.clone();
  crossGeo.rotateY(Math.PI / 2);
  const geo = mergeGeometries([planeGeo, crossGeo], false);
  planeGeo.dispose();
  crossGeo.dispose();
  const clumps = [
    [15.12, LEDGE_Y + 0.01, 5.42, 6],
    [15.92, LEDGE_Y + 0.01, 0.4, 5],
    [19.42, LEDGE_Y + 0.01, 6.0, 6],
    [20.06, LEDGE_Y + 0.02, 4.86, 5],
    [20.16, LEDGE_Y + 0.02, 1.02, 4],
    [17.18, LEDGE_Y + 0.02, 6.06, 4],
    [21.0, LEDGE_Y + 0.03, 6.16, 4],
    [19.68, LEDGE_Y + 0.02, 3.36, 3],
    [19.9, LEDGE_Y + 0.02, 5.6, 3],
    // Crack ferns at rock/deck junctions only (no floating shelves).
    [17.55, LEDGE_Y + 0.02, 6.35, 3],
    [20.35, LEDGE_Y + 0.02, 5.45, 3],
    [15.62, LEDGE_Y + 0.02, 4.92, 3],
  ];
  const total = clumps.reduce((sum, c) => sum + c[3], 0);
  const mesh = new THREE.InstancedMesh(geo, materials.fern, total);
  mesh.name = 'refuge-ferns';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  const dummy = new THREE.Object3D();
  let idx = 0;
  for (const [cx, cy, cz, count] of clumps) {
    for (let i = 0; i < count; i++) {
      const a = rng() * TAU;
      const r = rng() * 0.3;
      dummy.position.set(cx + Math.cos(a) * r, cy, cz + Math.sin(a) * r);
      dummy.rotation.set((rng() - 0.5) * 0.5, rng() * TAU, (rng() - 0.5) * 0.35);
      dummy.scale.setScalar(0.45 + rng() * 0.5);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx++, dummy.matrix);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

// ---------------------------------------------------------------------------
// Little homemade flames and their lights
// ---------------------------------------------------------------------------

function createFlame(materials, position, rng, { scale = 1, color = '#ffb066', intensity = 5.4, distance = 6.5 } = {}) {
  const group = new THREE.Group();
  group.position.copy(position);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.028 * scale, 0.105 * scale, 7), materials.ember);
  flame.position.y = 0.025 * scale;
  flame.castShadow = false;
  group.add(flame);
  const haloMat = materials.lanternGlow.clone();
  haloMat.opacity = 0.28 * scale;
  const halo = new THREE.Sprite(haloMat);
  halo.scale.setScalar(0.55 * scale);
  halo.position.y = 0.02 * scale;
  group.add(halo);
  const light = new THREE.PointLight(color, intensity, distance, 2);
  light.position.y = 0.05 * scale;
  group.add(light);
  return { group, flame, halo, light, baseIntensity: intensity, scale, phase: rng() * TAU };
}

// ---------------------------------------------------------------------------
// Boulder life: ivy, moss, ferns and small flowers in the cracks
// ---------------------------------------------------------------------------

/** A tiny tuft of leaves (three crossed blades) for vines and grass pockets. */
function addLeafTuft(bag, x, y, z, rng, scale = 1, tintHex = '#7f8d4a') {
  const w = 0.03 * scale;
  const h = 0.1 * scale;
  for (let k = 0; k < 3; k++) {
    const a = rng() * TAU;
    const dx = Math.cos(a) * w;
    const dz = Math.sin(a) * w;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([x - dx, y, z - dz, x + dz * 0.8, y + h * (0.7 + rng() * 0.5), z - dx * 0.8, x + dx, y + 0.005, z + dz], 3)
    );
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0.08, 0.1, 0.9, 0.6, 0.1, 0.9], 2));
    geo.computeVertexNormals();
    attachColor(geo, tintHex, 0.08);
    bag.add('leaf', geo);
  }
}

/** A few tiny white or rust flowers on short stems. */
function addFlowerCluster(bag, x, y, z, rng, palette = 'white', count = 3) {
  const petalMat = palette === 'rust' ? 'clay' : 'shell';
  const petalColor = palette === 'rust' ? '#c06a40' : '#f0ead8';
  for (let i = 0; i < count; i++) {
    const a = rng() * TAU;
    const r = rng() * 0.09;
    const fx = x + Math.cos(a) * r;
    const fz = z + Math.sin(a) * r;
    const fy = y + rng() * 0.015;
    const h = 0.055 + rng() * 0.05;
    bagStrut(bag, 'bamboo', new THREE.Vector3(fx, fy, fz), new THREE.Vector3(fx, fy + h, fz), 0.0026, '#7d7a45', 3, 0.04);
    const top = new THREE.Vector3(fx, fy + h, fz);
    // Four low, rounded petals so the little blossom reads from a standing eye line.
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * TAU + rng() * 0.45;
      const ca = Math.cos(ang) * 0.032;
      const sa = Math.sin(ang) * 0.032;
      const ax = top.x - ca * 0.55;
      const ay = top.y + 0.004;
      const az = top.z - sa * 0.55;
      const bx = top.x + ca * 0.06;
      const by = top.y + 0.02 + rng() * 0.006;
      const bz = top.z + sa * 0.06;
      const cx = top.x + ca;
      const cy = top.y + 0.003;
      const cz = top.z + sa;
      // Front and back so the thin petal is visible from every side.
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute([ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, bx, by, bz], 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute([0.1, 0.1, 0.9, 0.55, 0.1, 0.9, 0.1, 0.1, 0.1, 0.9, 0.9, 0.55], 2));
      geo.computeVertexNormals();
      attachColor(geo, petalColor, 0.04);
      bag.add(petalMat, geo);
    }
    // Rust pollen centre, a tiny upright cross.
    for (let k = 0; k < 2; k++) {
      const ang = (k * Math.PI) / 2;
      const dx = Math.cos(ang) * 0.01;
      const dz = Math.sin(ang) * 0.01;
      const c = new THREE.BufferGeometry();
      c.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          [top.x - dx, top.y + 0.025, top.z - dz, top.x, top.y + 0.04, top.z, top.x + dx, top.y + 0.025, top.z + dz, top.x - dx, top.y + 0.025, top.z - dz, top.x + dx, top.y + 0.025, top.z + dz, top.x, top.y + 0.04, top.z],
          3
        )
      );
      c.setAttribute('uv', new THREE.Float32BufferAttribute([0.1, 0.1, 0.5, 0.5, 0.9, 0.9, 0.1, 0.1, 0.9, 0.9, 0.5, 0.5], 2));
      c.computeVertexNormals();
      attachColor(c, '#8a6b2e', 0.05);
      bag.add('clayDark', c);
    }
  }
}

/** A small stone-rimmed planter pocket with soil, grass and flowers. */
function addPlanterPocket(bag, x, y, z, rng, palette = 'white') {
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.3 + rng() * 0.2;
    bag.add(
      'rock',
      stoneBlob({
        detail: 0,
        sx: 0.055 + rng() * 0.02,
        sy: 0.04,
        sz: 0.05,
        seed: 2000 + x * 10 + i,
        jag: 1.7,
        x: x + Math.cos(a) * 0.12,
        y: y + 0.02,
        z: z + Math.sin(a) * 0.12,
        ry: rng() * TAU,
        color: '#63645a',
        moss: 0.45,
      })
    );
  }
  bagCyl(bag, 'clayDark', 0.095, 0.08, 0.03, 8, x, y + 0.015, z, 0, 0, 0, '#3f3226', 0.06);
  for (let i = 0; i < 4; i++) {
    const a = rng() * TAU;
    addLeafTuft(bag, x + Math.cos(a) * 0.05, y + 0.025, z + Math.sin(a) * 0.05, rng, 0.65 + rng() * 0.35, '#8d8a4a');
  }
  addFlowerCluster(bag, x, y + 0.03, z, rng, palette, 3);
}

/** Surface frame on the boulder face at (t, a): point, outward normal, tangents. */
function boulderFrame(t, a, out = 0.02) {
  const p = boulderSurfacePoint(t, a, out);
  const pt = boulderSurfacePoint(Math.min(0.995, t + 0.012), a, out);
  const pa = boulderSurfacePoint(t, a + 0.06, out);
  const prof = sampleBoulderProfile(t);
  const t1 = pt.clone().sub(p).normalize();
  const t2 = pa.clone().sub(p).normalize();
  const n = new THREE.Vector3().crossVectors(t2, t1).normalize();
  if (n.x * (p.x - prof.cx) + n.z * (p.z - prof.cz) < 0) n.negate();
  t1.addScaledVector(n, -t1.dot(n)).normalize();
  t2.crossVectors(n, t1).normalize();
  return { p, n, t1, t2 };
}

/** A thin, irregular lichen/moss crust that conforms to the rock face. */
function addLichenPatch(bag, t, a, size, seed, mat, colors) {
  const rng = rngFor(seed);
  const fr = boulderFrame(t, a, 0.018);
  const n = 11;
  const verts = [];
  const cols = [];
  const center = fr.p.clone().addScaledVector(fr.n, 0.01);
  verts.push(center.x, center.y, center.z);
  const c0 = tint(colors[2] || colors[1], 0.95 + rng() * 0.12);
  cols.push(c0[0], c0[1], c0[2]);
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * TAU + rng() * 0.12;
    const rad = size * (0.58 + hash(i * 3.7 + seed) * 0.4);
    const p = fr.p
      .clone()
      .addScaledVector(fr.t1, Math.cos(ang) * rad)
      .addScaledVector(fr.t2, Math.sin(ang) * rad)
      .addScaledVector(fr.n, 0.004 + hash(i * 7.1 + seed) * 0.014);
    // Darker rim so the crust blends into the rock instead of reading as a plate.
    const c = tint(colors[(i + ((seed * 3) | 0)) % colors.length], 0.45 + hash(i * 2.3 + seed) * 0.25);
    verts.push(p.x, p.y, p.z);
    cols.push(c[0], c[1], c[2]);
  }
  const idx = [];
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const cr = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const j = 1 + ((i + 1) % n);
    e1.set(verts[(1 + i) * 3] - center.x, verts[(1 + i) * 3 + 1] - center.y, verts[(1 + i) * 3 + 2] - center.z);
    e2.set(verts[j * 3] - center.x, verts[j * 3 + 1] - center.y, verts[j * 3 + 2] - center.z);
    cr.crossVectors(e1, e2);
    // Single outward-facing winding: duplicated faces would cancel the normals
    // and leave the crust lit only by ambient light (pale blue plates).
    if (cr.dot(fr.n) >= 0) idx.push(0, 1 + i, j);
    else idx.push(0, j, 1 + i);
  }
  const uv = [];
  for (let i = 0; i <= n; i++) uv.push((i % 3) * 0.31, (i % 2) * 0.47);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  bag.add(mat, geo);
}

/** A small ivy leaf card lying against the rock, textured with the leaf atlas. */
function addIvyLeafCard(bag, p, n, t1, t2, rng, size, tintHex) {
  const ang = rng() * TAU;
  const dir1 = t1.clone().multiplyScalar(Math.cos(ang)).addScaledVector(t2, Math.sin(ang));
  const dir2 = t2.clone().multiplyScalar(Math.cos(ang)).addScaledVector(t1, -Math.sin(ang));
  const base = p.clone().addScaledVector(n, 0.018);
  const side = dir2.multiplyScalar(size * 0.5);
  const stem = base.clone().addScaledVector(dir1, size * 0.24);
  const tip = stem.clone().addScaledVector(dir1, size * 0.62).addScaledVector(n, size * 0.2);
  const l = stem.clone().sub(side);
  const r = stem.clone().add(side);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([l.x, l.y, l.z, tip.x, tip.y, tip.z, r.x, r.y, r.z], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0.12, 0.15, 0.5, 0.9, 0.88, 0.15], 2));
  g.computeVertexNormals();
  attachColor(g, tintHex, 0.08);
  bag.add('leaf', g);
}

/** Ivy running down and around the boulder, with leaf cards along the stem. */
function addIvyPlant(bag, t0, a0, rng, { segments = 5, drop = 0.14, wander = 0.3, leaves = 14, thick = 0.027 } = {}) {
  const tEnd = Math.max(0.05, t0 - drop);
  const aEnd = a0 + wander;
  const pts = [];
  const frames = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const t = lerp(t0, tEnd, u) + Math.sin(u * Math.PI * 2.1 + rng()) * 0.004;
    const a = lerp(a0, aEnd, u) + Math.sin(u * Math.PI * 3) * 0.03;
    const p = boulderSurfacePoint(t, a, 0.035 + u * 0.05);
    pts.push(p);
    frames.push(boulderFrame(t, a, 0.05));
  }
  bag.add('vine', vineTube(pts, thick, 16, 4));
  const curve = new THREE.CatmullRomCurve3(pts);
  for (let i = 0; i < leaves; i++) {
    const u = 0.05 + (i / leaves) * 0.92;
    const p = curve.getPoint(u);
    const f = frames[Math.min(frames.length - 1, Math.round(u * segments))];
    const tintHex = i % 4 === 0 ? '#5c6c3a' : i % 4 === 1 ? '#748348' : i % 4 === 2 ? '#85924f' : '#657240';
    addIvyLeafCard(bag, p, f.n, f.t1, f.t2, rng, 0.085 + rng() * 0.05, tintHex);
  }
  // A short side branch makes the run read as a patch, not a single wire.
  const branchU = 0.35 + rng() * 0.25;
  const bt = lerp(t0, tEnd, branchU);
  const ba = lerp(a0, aEnd, branchU) - wander * 0.55;
  const branchPts = [];
  for (let i = 0; i <= 2; i++) {
    const u = i / 2;
    branchPts.push(boulderSurfacePoint(lerp(bt, bt - drop * 0.3, u), ba + u * 0.12, 0.05));
  }
  bag.add('vine', vineTube(branchPts, thick * 0.6, 8, 4));
  const bf = boulderFrame(bt - drop * 0.15, ba + 0.06, 0.06);
  for (let i = 0; i < 4; i++) {
    const p = branchPts[1].clone().lerp(branchPts[2], i / 3.5);
    addIvyLeafCard(bag, p, bf.n, bf.t1, bf.t2, rng, 0.08 + rng() * 0.04, i % 2 ? '#6b7a45' : '#7f8c4c');
  }
}

/** Hanging ivy off the terrace edge with leaf cards down the stem. */
function addHangingIvy(bag, x, y, z, len, rng) {
  const pts = [
    new THREE.Vector3(x, y + 0.03, z),
    new THREE.Vector3(x + (rng() - 0.5) * 0.1, y - len * 0.33, z + (rng() - 0.5) * 0.1),
    new THREE.Vector3(x + (rng() - 0.5) * 0.16, y - len * 0.68, z + (rng() - 0.5) * 0.16),
    new THREE.Vector3(x + (rng() - 0.5) * 0.12, y - len, z + (rng() - 0.5) * 0.12),
  ];
  bag.add('vine', vineTube(pts, 0.014, 12, 4));
  const curve = new THREE.CatmullRomCurve3(pts);
  const count = Math.max(4, Math.round(len * 7));
  for (let i = 0; i < count; i++) {
    const u = 0.08 + (i / count) * 0.86;
    const p = curve.getPoint(u);
    const ang = rng() * TAU;
    const side = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang)).multiplyScalar(0.05 + rng() * 0.028);
    const tip = p.clone().add(new THREE.Vector3(side.x * 0.4, 0.03, side.z * 0.4));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([p.x - side.x, p.y, p.z - side.z, tip.x, tip.y + 0.02, tip.z, p.x + side.x, p.y + 0.01, p.z + side.z], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0.12, 0.15, 0.5, 0.85, 0.88, 0.15], 2));
    g.computeVertexNormals();
    attachColor(g, i % 3 === 0 ? '#55643a' : i % 3 === 1 ? '#6b7a45' : '#7f8c4d', 0.1);
    bag.add('leaf', g);
  }
}

/** Ivy, moss, fern shelves and flower pockets on the bare boulder and edges. */
function buildBoulderLife(bag) {
  const rng = rngFor(0x6c21);

  // Ivy running down and around the west / north-west face, visible from the
  // bridge: stems follow the rock and carry leaf cards instead of tufts.
  const ivySpots = [
    [0.48, Math.PI * 1.02],
    [0.55, Math.PI * 0.94],
    [0.6, Math.PI * 1.1],
    [0.66, Math.PI * 1.0],
    [0.72, Math.PI * 0.9],
    [0.78, Math.PI * 1.06],
    [0.82, Math.PI * 0.95],
    [0.62, Math.PI * 1.18],
    [0.86, Math.PI * 1.02],
    [0.52, Math.PI * 0.86],
    [0.45, Math.PI * 1.06],
    [0.83, Math.PI * 0.87],
  ];
  for (let i = 0; i < ivySpots.length; i++) {
    addIvyPlant(bag, ivySpots[i][0], ivySpots[i][1], rng, {
      segments: 5 + (i % 2),
      drop: 0.12 + rng() * 0.1,
      wander: (rng() - 0.5) * 1.4,
      leaves: 14 + (i % 4) * 3,
      thick: 0.026 + rng() * 0.007,
    });
  }
  // Ivy strand clinging cleanly to solid basalt west of the cave mouth (never crossing the open cave doorway!).
  addIvyPlant(bag, 0.56, 1.92, rng, { segments: 5, drop: 0.09, wander: 0.35, leaves: 10, thick: 0.02 });

  // Hanging ivy off the widened terrace edge, visible from the bridge.
  for (const [x, z, len] of [
    [17.35, 10.9, 1.5],
    [18.5, 10.92, 2.1],
    [19.7, 10.92, 1.2],
    [20.95, 9.42, 1.8],
  ]) {
    addHangingIvy(bag, x, TOP_Y - 0.04, z, len, rng);
  }

  // Lichen and moss crusts: thin irregular patches that follow the rock, in
  // several muted greens; no raised pads or floating discs.
  const lichenPatches = [
    [0.44, Math.PI * 1.01, 0.42, 'moss', ['#39452a', '#57663e', '#6c7c50']],
    [0.5, Math.PI * 0.9, 0.3, 'rock', ['#575b4d', '#6c705f', '#7e8271']],
    [0.56, Math.PI * 1.12, 0.36, 'moss', ['#3a462b', '#58673e', '#6d7d50']],
    [0.62, Math.PI * 1.02, 0.5, 'moss', ['#384429', '#55643d', '#6a7a4e']],
    [0.68, Math.PI * 0.92, 0.28, 'rock', ['#545848', '#696d5c', '#7b7f6e']],
    [0.72, Math.PI * 1.08, 0.44, 'moss', ['#39452a', '#57663e', '#6c7c50']],
    [0.78, Math.PI * 1.0, 0.34, 'moss', ['#3b472c', '#596840', '#6e7e51']],
    [0.83, Math.PI * 0.95, 0.46, 'rock', ['#575b4d', '#6c705f', '#7e8271']],
    [0.88, Math.PI * 1.04, 0.28, 'moss', ['#3b472c', '#596840', '#6e7e51']],
    [0.47, Math.PI * 0.84, 0.26, 'moss', ['#3a462b', '#58673e', '#6d7d50']],
    [0.59, Math.PI * 1.2, 0.3, 'rock', ['#545848', '#696d5c', '#7b7f6e']],
    [0.65, Math.PI * 0.86, 0.24, 'moss', ['#3b472c', '#596840', '#6e7e51']],
    [0.75, Math.PI * 1.16, 0.3, 'moss', ['#39452a', '#57663e', '#6c7c50']],
    [0.9, Math.PI * 0.98, 0.22, 'rock', ['#575b4d', '#6c705f', '#7e8271']],
  ];
  for (let i = 0; i < lichenPatches.length; i++) {
    const [t, a, size, mat, colors] = lichenPatches[i];
    addLichenPatch(bag, t, a, size, 2400 + i * 7.3, mat, colors);
  }

  // Soil pockets on the terrace / balcony edges: a little grass and a few
  // realistically scaled flowers; ferns stay down in the lower rock cracks.
  addPlanterPocket(bag, 17.4, TOP_Y, 10.72, rng, 'white');
  addPlanterPocket(bag, 19.95, TOP_Y, 10.76, rng, 'rust');
  addPlanterPocket(bag, 22.5, MID_Y, 7.12, rng, 'white');
  // A driftwood trough planter on the seaward rail.
  bag.add('drift', box(0.66, 0.16, 0.2, 19.1, TOP_Y + 0.08, 10.74, 0, 0.03, 0, '#9a8360', 0.05));
  bag.add('clayDark', box(0.56, 0.02, 0.14, 19.1, TOP_Y + 0.16, 10.74, 0, 0.03, 0, '#3f3226', 0.05));
  addFlowerCluster(bag, 19.1, TOP_Y + 0.17, 10.74, rng, 'white', 3);
  addLeafTuft(bag, 18.92, TOP_Y + 0.17, 10.74, rng, 0.8, '#8d8a4a');
  addLeafTuft(bag, 19.28, TOP_Y + 0.17, 10.74, rng, 0.7, '#7a844a');
}

// ---------------------------------------------------------------------------
// Expanded refuge: south rock shelf, mid nook, top terrace, stairs and cave
// ---------------------------------------------------------------------------
// The island shelf now has a southern lobe at the same 7.75 walk height. From
// it a lashed bamboo stair climbs east to the mid sitting nook (9.35), the
// nook opens onto a balcony in front of the cave (also 9.35), and a switchback
// stair tower on the south-east climbs to the exposed top terrace (11.30).
// ---------------------------------------------------------------------------

/** A new, irregular rock lobe south of the original ledge. */
function buildSouthShelf(bag) {
  const rng = rngFor(0x51a7);
  const segs = 48;
  const rings = 9;
  const positions = [];
  const uvs = [];
  const colors = [];
  const topRings = [];

  const point = (a, t) => {
    const n = fbm2(Math.cos(a) * 2.3 + 9.1, Math.sin(a) * 2.3 - 4.7, 3);
    const ragged = 1 + (n - 0.5) * 0.24 + Math.sin(a * 5 + 2.2) * 0.03 + Math.sin(a * 12 - 0.6) * 0.014;
    const edge = t > 0.86 ? (t - 0.86) / 0.14 : 0;
    const rr = t * ragged;
    return new THREE.Vector3(
      SOUTH_SHELF.cx + Math.cos(a) * SOUTH_SHELF.rx * rr,
      LEDGE_Y + (n - 0.5) * 0.055 - edge * edge * 0.2,
      SOUTH_SHELF.cz + Math.sin(a) * SOUTH_SHELF.rz * rr
    );
  };

  const push = (p, col) => {
    positions.push(p.x, p.y, p.z);
    uvs.push(p.x * 0.16 + p.z * 0.05, p.z * 0.16 - p.y * 0.02);
    colors.push(col[0], col[1], col[2]);
    return positions.length / 3 - 1;
  };
  const topColor = (p) => {
    const n = fbm2(p.x * 0.6 + 5.7, p.z * 0.6 - 8.3, 3);
    _c.setRGB(0.35, 0.355, 0.335);
    _c.lerp(new THREE.Color('#69695d'), n * 0.22);
    _c.lerp(new THREE.Color('#2b3436'), clamp((p.z - 8.3) * 1.2, 0, 1) * 0.28);
    _c.lerp(new THREE.Color('#4a5f31'), clamp((n - 0.45) * 2.4, 0, 1) * 0.35);
    _c.multiplyScalar(0.9 + hash(p.x * 4.1 + p.z * 3.7) * 0.18);
    return [_c.r, _c.g, _c.b];
  };
  const underColor = (p) => {
    _c.setRGB(0.18, 0.19, 0.185);
    _c.lerp(new THREE.Color('#0d1315'), clamp((LEDGE_Y - p.y) / 1.8, 0, 1) * 0.72);
    return [_c.r, _c.g, _c.b];
  };

  const centre = new THREE.Vector3(SOUTH_SHELF.cx, LEDGE_Y + 0.015, SOUTH_SHELF.cz);
  const centreIdx = push(centre, topColor(centre));
  for (let r = 1; r <= rings; r++) {
    const ring = [];
    for (let j = 0; j < segs; j++) {
      const p = point((j / segs) * TAU, r / rings);
      ring.push(push(p, topColor(p)));
    }
    topRings.push(ring);
  }
  const indices = [];
  for (let j = 0; j < segs; j++) indices.push(centreIdx, topRings[0][(j + 1) % segs], topRings[0][j]);
  for (let r = 1; r < rings; r++) {
    const inner = topRings[r - 1];
    const outer = topRings[r];
    for (let j = 0; j < segs; j++) {
      const j1 = (j + 1) % segs;
      indices.push(inner[j], inner[j1], outer[j], inner[j1], outer[j1], outer[j]);
    }
  }
  // Rim skirt and underside.
  const rimIdx = topRings[rings - 1];
  const lowerIdx = [];
  const innerIdx = [];
  for (let j = 0; j < segs; j++) {
    const a = (j / segs) * TAU;
    const p = point(a, 1);
    const low = new THREE.Vector3(p.x * 0.97 + SOUTH_SHELF.cx * 0.03, LEDGE_Y - 0.95 - hash(j * 2.7) * 0.5, p.z * 0.97 + SOUTH_SHELF.cz * 0.03);
    lowerIdx.push(push(low, underColor(low)));
    const inn = new THREE.Vector3(SOUTH_SHELF.cx + (p.x - SOUTH_SHELF.cx) * 0.5, LEDGE_Y - 1.75 - hash(j * 5.1) * 0.35, SOUTH_SHELF.cz + (p.z - SOUTH_SHELF.cz) * 0.5);
    innerIdx.push(push(inn, underColor(inn)));
  }
  for (let j = 0; j < segs; j++) {
    const j1 = (j + 1) % segs;
    indices.push(rimIdx[j], rimIdx[j1], lowerIdx[j], rimIdx[j1], lowerIdx[j1], lowerIdx[j]);
    indices.push(lowerIdx[j], innerIdx[j], lowerIdx[j1], lowerIdx[j1], innerIdx[j], innerIdx[j1]);
  }
  const bottomCentre = new THREE.Vector3(SOUTH_SHELF.cx, LEDGE_Y - 2.3, SOUTH_SHELF.cz);
  const bottomIdx = push(bottomCentre, underColor(bottomCentre));
  for (let j = 0; j < segs; j++) indices.push(bottomIdx, innerIdx[j], innerIdx[(j + 1) % segs]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  bag.add('rock', geo);

  // Deeply rooted back-east cliff buttress + heavy driftwood timber stilts directly beneath the
  // overhanging south rock slab (every stilt top sockets firmly into rock underside & roots deep into sand/seabed!).
  bag.add('rock', stoneBlob({ detail: 3, sx: 1.45, sy: 3.8, sz: 1.35, seed: 74.1, jag: 1.9, x: 21.8, y: 2.6, z: 6.9, ry: rng() * TAU, color: '#494a43', moss: 0.2, wet: 0.45 }));
  for (const [sx, sz, sd] of [
    [16.85, 7.35, 761],
    [19.85, 7.55, 762],
    [17.65, 8.35, 763],
    [20.25, 8.25, 764],
  ]) {
    const baseY = Math.min(refugeSandHeightAt(sx, sz) - 0.55, 0.2);
    supportPole(bag, sx, sz, baseY, LEDGE_Y - 1.05, 0.092, sd);
  }

  // Loose stones and a few clumps of moss on the new terrace.
  for (let i = 0; i < 8; i++) {
    const a = rng() * TAU;
    const t = randRange(rng, 0.35, 0.9);
    const p = point(a, t);
    bag.add('rock', stoneBlob({ detail: 1, sx: randRange(rng, 0.05, 0.18), sy: randRange(rng, 0.03, 0.08), sz: randRange(rng, 0.05, 0.16), seed: 800 + i * 3.1, jag: 1.6, x: p.x, y: LEDGE_Y + 0.03, z: p.z, ry: rng() * TAU, color: '#63645a', moss: 0.25 }));
  }
  const mossSpots = [
    [16.6, 8.6, 0.5, 0.3],
    [18.1, 9.0, 0.55, 0.32],
    [21.6, 8.7, 0.45, 0.28],
    [21.9, 6.7, 0.4, 0.26],
  ];
  for (let i = 0; i < mossSpots.length; i++) {
    const [x, z, rx, rz] = mossSpots[i];
    bag.add('moss', stoneBlob({ detail: 1, sx: rx, sy: 0.035, sz: rz, seed: 860 + i * 4.3, jag: 2.2, x, y: LEDGE_Y + 0.012, z, ry: rng() * TAU, color: '#5f7043', moss: 0.9 }));
  }
}

/** Merge a few prop geometries into a named mesh. */
function propMesh(geos, material, name) {
  const list = geos.filter(Boolean);
  if (!list.length) return null;
  const merged = mergeGeometries(list, false);
  list.forEach((g) => g.dispose());
  const mesh = new THREE.Mesh(merged, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = name;
  return mesh;
}

/** Bamboo / driftwood plank deck with joists and rim logs. */
function plankDeck(bag, { minX, maxX, minZ, maxZ, y, seed, axis = 'z' }) {
  const rng = rngFor(seed);
  if (axis === 'z') {
    for (let x = minX + 0.32; x < maxX - 0.1; x += 0.9) {
      bagStrut(bag, 'timber', new THREE.Vector3(x, y - 0.17, minZ - 0.04), new THREE.Vector3(x, y - 0.17, maxZ + 0.04), 0.05, '#8a795b', 5, 0.05);
    }
    const count = Math.max(3, Math.round((maxX - minX) / 0.17));
    for (let i = 0; i < count; i++) {
      const x = minX + 0.06 + (i / (count - 1)) * (maxX - minX - 0.12);
      const w = ((maxX - minX) / count) * 0.86;
      bagBox(bag, i % 3 === 0 ? 'timber' : 'bamboo', w, 0.035, maxZ - minZ + (rng() - 0.5) * 0.1, x, y + (rng() - 0.5) * 0.012, (minZ + maxZ) * 0.5 + (rng() - 0.5) * 0.04, 0, (rng() - 0.5) * 0.012, 0, i % 2 ? '#b3a071' : '#a18c60', 0.05);
    }
    bagStrut(bag, 'drift', new THREE.Vector3(minX - 0.03, y - 0.04, minZ - 0.03), new THREE.Vector3(minX - 0.03, y - 0.04, maxZ + 0.03), 0.07, '#93805e', 6, 0.05);
    bagStrut(bag, 'drift', new THREE.Vector3(maxX + 0.03, y - 0.04, minZ - 0.03), new THREE.Vector3(maxX + 0.03, y - 0.04, maxZ + 0.03), 0.07, '#8a775a', 6, 0.05);
  } else {
    for (let z = minZ + 0.32; z < maxZ - 0.1; z += 0.9) {
      bagStrut(bag, 'timber', new THREE.Vector3(minX - 0.04, y - 0.17, z), new THREE.Vector3(maxX + 0.04, y - 0.17, z), 0.05, '#8a795b', 5, 0.05);
    }
    const count = Math.max(3, Math.round((maxZ - minZ) / 0.17));
    for (let i = 0; i < count; i++) {
      const z = minZ + 0.06 + (i / (count - 1)) * (maxZ - minZ - 0.12);
      const d = ((maxZ - minZ) / count) * 0.86;
      bagBox(bag, i % 3 === 0 ? 'timber' : 'bamboo', maxX - minX + (rng() - 0.5) * 0.1, 0.035, d, (minX + maxX) * 0.5 + (rng() - 0.5) * 0.04, y + (rng() - 0.5) * 0.012, z, 0, (rng() - 0.5) * 0.012, 0, i % 2 ? '#b3a071' : '#a18c60', 0.05);
    }
    bagStrut(bag, 'drift', new THREE.Vector3(minX - 0.03, y - 0.04, minZ - 0.03), new THREE.Vector3(maxX + 0.03, y - 0.04, minZ - 0.03), 0.07, '#93805e', 6, 0.05);
    bagStrut(bag, 'drift', new THREE.Vector3(minX - 0.03, y - 0.04, maxZ + 0.03), new THREE.Vector3(maxX + 0.03, y - 0.04, maxZ + 0.03), 0.07, '#8a775a', 6, 0.05);
  }
}

/** A sagging rope line between two points (a few drooping segments). */
function sagRope(bag, p0, p1, droop, radius, rng, segments = 3) {
  let prev = p0.clone();
  for (let s = 1; s <= segments; s++) {
    const t = s / segments;
    const p = new THREE.Vector3().lerpVectors(p0, p1, t);
    p.y -= Math.sin(t * Math.PI) * droop;
    p.x += (rng() - 0.5) * 0.035;
    p.z += (rng() - 0.5) * 0.035;
    bagStrut(bag, 'rope', prev, p, radius, '#9a8257', 4, 0.05);
    prev = p;
  }
}

/** Sample a point & tangent direction strictly along a 2-segment bent timber pole. */
function poleAxisSample(foot, mid, top, f) {
  if (f <= 0.5) {
    const t = clamp(f * 2, 0, 1);
    return {
      pos: new THREE.Vector3().lerpVectors(foot, mid, t),
      dir: new THREE.Vector3().subVectors(mid, foot).normalize(),
    };
  }
  const t = clamp((f - 0.5) * 2, 0, 1);
  return {
    pos: new THREE.Vector3().lerpVectors(mid, top, t),
    dir: new THREE.Vector3().subVectors(top, mid).normalize(),
  };
}

/** Add a tight-fitting rope wrap or bamboo node ring directly on a pole centerline (ZERO floating rings). */
function snugRing(bag, mat, center, dir, poleRadius, tubeRadius, color, variation = 0.04) {
  const tor = new THREE.TorusGeometry(poleRadius + tubeRadius * 0.55, tubeRadius, 4, 10);
  attachColor(tor, color, variation);
  _q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  tor.applyQuaternion(_q);
  tor.translate(center.x, center.y, center.z);
  bag.add(mat, tor);
}

/** Determine exact physical ground elevation beneath (x, z) on the refuge island. */
function refugeSupportBaseY(x, z, allowMidDeck = false) {
  if (allowMidDeck && x >= 18.85 && x <= 22.55 && z >= 5.75 && z <= 7.80) {
    return { y: MID_Y - 0.04, surface: 'deck' };
  }
  const inMainLedge =
    ((x - LEDGE.cx) / (LEDGE.rx * 0.88)) ** 2 + ((z - LEDGE.cz) / (LEDGE.rz * 0.88)) ** 2 <= 1.0;
  const inSouthShelf =
    ((x - SOUTH_SHELF.cx) / (SOUTH_SHELF.rx * 0.84)) ** 2 +
      ((z - SOUTH_SHELF.cz) / (SOUTH_SHELF.rz * 0.80)) ** 2 <=
    1.0;
  if (inMainLedge || inSouthShelf) {
    return { y: LEDGE_Y - 0.12, surface: 'rock' };
  }
  const sandY = refugeSandHeightAt(x, z);
  return { y: Math.min(sandY - 0.55, 0.25), surface: sandY > 0.35 ? 'sand' : 'seabed' };
}

/** Hand-lashed driftwood railing: sturdy posts, snug node rings & rope wraps, sagging hand ropes. */
function ropeRail(bag, ax, az, bx, bz, baseY, height, seed, posts = 3) {
  const rng = rngFor(seed);
  const span = Math.hypot(bx - ax, bz - az);
  const n = Math.max(2, Math.round(span / 0.95) + (posts > 4 ? 1 : 0));
  const list = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = lerp(ax, bx, t) + (rng() - 0.5) * 0.04;
    const z = lerp(az, bz, t) + (rng() - 0.5) * 0.04;
    const h = height * (0.94 + rng() * 0.12);
    const leanX = (rng() - 0.5) * 0.05;
    const leanZ = (rng() - 0.5) * 0.05;
    const foot = new THREE.Vector3(x, baseY - 0.04, z);
    const mid = new THREE.Vector3(x + leanX * 0.52, baseY + h * 0.52, z + leanZ * 0.52);
    const top = new THREE.Vector3(x + leanX, baseY + h, z + leanZ);
    const r = 0.028 + rng() * 0.008;
    bagStrut(bag, 'drift', foot, mid, r, '#97805d', 6, 0.06);
    bagStrut(bag, 'drift', mid, top, r * 0.9, '#97805d', 6, 0.06);
    // Snug bamboo node rings & head rope lashings centered accurately on the post axis.
    for (const f of [0.3, 0.62]) {
      const s = poleAxisSample(foot, mid, top, f);
      snugRing(bag, 'bamboo', s.pos, s.dir, r * (f < 0.5 ? 1.0 : 0.92), 0.005, '#b6a074', 0.05);
    }
    for (const f of [0.92, 0.87]) {
      const s = poleAxisSample(foot, mid, top, f);
      snugRing(bag, 'rope', s.pos, s.dir, r * 0.92, 0.008, '#8f784e', 0.04);
    }
    // Grounded stone shim ONLY when anchored directly onto solid rock ledges (never floating on plank edges).
    if (i % 2 === 0 && baseY <= LEDGE_Y + 0.06) {
      bag.add('rock', stoneBlob({ detail: 1, sx: r * 2.4, sy: r * 1.4, sz: r * 2.4, seed: seed + i * 3.7, jag: 1.5, x, y: baseY + 0.02, z, ry: rng() * TAU, color: '#5b5c52', moss: 0.25 }));
    }
    list.push({ foot, mid, top, r });
  }
  // Two sagging hand ropes tied directly between post centerlines.
  for (const f of [0.91, 0.5]) {
    for (let i = 0; i < list.length - 1; i++) {
      const p0 = poleAxisSample(list[i].foot, list[i].mid, list[i].top, f).pos;
      const p1 = poleAxisSample(list[i + 1].foot, list[i + 1].mid, list[i + 1].top, f).pos;
      sagRope(bag, p0, p1, f > 0.8 ? 0.045 : 0.072, f > 0.8 ? 0.016 : 0.011, rng, 3);
    }
  }
}

/** Snug rope lashings and bamboo node rings along a straight brace. */
function lashTube(bag, a, b, radius, count = 3, seed = 1) {
  void seed;
  const dir = b.clone().sub(a).normalize();
  for (let i = 1; i <= count; i++) {
    const p = new THREE.Vector3().lerpVectors(a, b, i / (count + 1));
    snugRing(bag, i % 2 ? 'rope' : 'bamboo', p, dir, radius, 0.007, i % 2 ? '#8f784e' : '#b5a074', 0.05);
  }
}

/** A low, open wooden coastal railing (height ≈ 0.48 m) so seated views stay wide open. */
function lowWoodRail(bag, ax, az, bx, bz, baseY, seed, height = 0.48) {
  const rng = rngFor(seed);
  const span = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.round(span / 1.35));
  const tops = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = lerp(ax, bx, t) + (rng() - 0.5) * 0.03;
    const z = lerp(az, bz, t) + (rng() - 0.5) * 0.03;
    const h = height * (0.96 + rng() * 0.08);
    const foot = new THREE.Vector3(x, baseY - 0.04, z);
    const top = new THREE.Vector3(x, baseY + h, z);
    bagStrut(bag, 'drift', foot, top, 0.034, '#927b59', 6, 0.05);
    if (i % 2 === 0) {
      const wrap = new THREE.TorusGeometry(0.046, 0.008, 4, 8);
      attachColor(wrap, '#8a734b', 0.04);
      wrap.rotateX(Math.PI / 2);
      wrap.translate(x, baseY + h - 0.05, z);
      bag.add('rope', wrap);
    }
    tops.push(top);
  }
  for (let i = 0; i < tops.length - 1; i++) {
    const p0 = tops[i];
    const p1 = tops[i + 1];
    bagStrut(bag, 'drift', p0, p1, 0.032, '#a78f69', 6, 0.05);
    bagStrut(
      bag,
      'bamboo',
      new THREE.Vector3(p0.x, baseY + height * 0.48, p0.z),
      new THREE.Vector3(p1.x, baseY + height * 0.48, p1.z),
      0.019,
      '#9c875e',
      5,
      0.05
    );
  }
}

/** A lower, sparser hand-rope rail for lookouts: thin warped posts, one sagging rope. */
function lowRail(bag, ax, az, bx, bz, baseY, seed, height = 0.7) {
  const rng = rngFor(seed);
  const span = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.round(span / 1.55));
  const tops = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = lerp(ax, bx, t) + (rng() - 0.5) * 0.06;
    const z = lerp(az, bz, t) + (rng() - 0.5) * 0.06;
    const h = height * (0.86 + rng() * 0.26);
    const leanX = (rng() - 0.5) * 0.1;
    const leanZ = (rng() - 0.5) * 0.1;
    const foot = new THREE.Vector3(x, baseY - 0.02, z);
    const top = new THREE.Vector3(x + leanX, baseY + h, z + leanZ);
    const dir = top.clone().sub(foot).normalize();
    const r = 0.022 + rng() * 0.007;
    bagStrut(bag, 'drift', foot, top, r, '#97805d', 5, 0.06);
    snugRing(bag, 'bamboo', new THREE.Vector3().lerpVectors(foot, top, 0.5), dir, r, 0.005, '#b5a074', 0.05);
    if (i % 2 === 0) {
      snugRing(bag, 'rope', new THREE.Vector3().lerpVectors(foot, top, 0.92), dir, r, 0.007, '#8f784e', 0.04);
    }
    tops.push(top);
  }
  for (let i = 0; i < tops.length - 1; i++) {
    sagRope(bag, tops[i], tops[i + 1], 0.035, 0.014, rng, 3);
  }
}

/** A sturdy grounded driftwood support piling from bedrock, deck, or seabed up to a beam. */
function supportPole(bag, x, z, fromY, toY, radius, seed, surface = null) {
  const rng = rngFor(seed);
  const leanX = (rng() - 0.5) * 0.14;
  const leanZ = (rng() - 0.5) * 0.14;
  const foot = new THREE.Vector3(x + leanX, fromY, z + leanZ);
  const mid = new THREE.Vector3(x + leanX * 0.42 + (rng() - 0.5) * 0.04, (fromY + toY) * 0.5, z + leanZ * 0.42 + (rng() - 0.5) * 0.04);
  const top = new THREE.Vector3(x, toY, z);
  const r = radius * 1.16;
  const rUpper = r * 0.88;
  bagStrut(bag, 'drift', foot, mid, r, '#9a8361', 7, 0.06);
  bagStrut(bag, 'drift', mid, top, rUpper, '#9a8361', 7, 0.06);
  // Snug bamboo node collars directly along the 2-segment pole centerline.
  for (const f of [0.24, 0.48, 0.72, 0.88]) {
    const s = poleAxisSample(foot, mid, top, f);
    snugRing(bag, 'bamboo', s.pos, s.dir, f < 0.5 ? r : rUpper, 0.006, '#b5a074', 0.05);
  }
  // Snug hemp lashings tightly hugging the top & mid pole axis (zero detached floating rings!).
  const poleLen = Math.max(0.4, toY - fromY);
  for (const [yOff, count] of [[0.06, 3], [poleLen * 0.46, 2]]) {
    for (let i = 0; i < count; i++) {
      const f = clamp(1 - (yOff + i * 0.036) / poleLen, 0.08, 0.98);
      const s = poleAxisSample(foot, mid, top, f);
      snugRing(bag, 'rope', s.pos, s.dir, f < 0.5 ? r : rUpper, 0.011, '#93784f', 0.04);
    }
  }
  // Grounded stone shim ONLY when sitting directly on solid rock; timber plinth block on wooden decks.
  if (surface === 'rock' || (surface === null && fromY > LEDGE_Y - 0.35 && fromY < LEDGE_Y + 0.25)) {
    bag.add('rock', stoneBlob({ detail: 1, sx: r * 2.2, sy: r * 1.25, sz: r * 2.2, seed: seed + 7.7, jag: 1.4, x: foot.x, y: fromY + 0.06, z: foot.z, ry: rng() * TAU, color: '#5b5c52', moss: 0.3 }));
  } else if (surface === 'deck') {
    bag.add('drift', box(r * 2.6, 0.08, r * 2.6, foot.x, fromY + 0.06, foot.z, 0, rng() * 0.3, 0, '#7c664a', 0.04));
  }
  return top;
}

/** A lashed bamboo stair between two levels. */
function stairRun(bag, { axis, x0, x1, z0, z1, yLow, yHigh, steps, seed }) {
  const rng = rngFor(seed);
  const cx = (x0 + x1) * 0.5;
  const cz = (z0 + z1) * 0.5;
  const alongX = axis === 'x';
  const runA = alongX ? x0 : z0;
  const runB = alongX ? x1 : z1;
  const width = alongX ? z1 - z0 : x1 - x0;
  // Treads.
  for (let k = 0; k < steps; k++) {
    const t = (k + 0.5) / steps;
    const run = lerp(runA, runB, t);
    const y = lerp(yLow, yHigh, t) + 0.02;
    if (alongX) {
      bag.add('drift', box((Math.abs(runB - runA) / steps) * 0.92, 0.055, width * (0.9 + rng() * 0.06), run, y, cz, 0, (rng() - 0.5) * 0.03, 0, k % 2 ? '#a58e68' : '#967f5c', 0.05));
    } else {
      bag.add('drift', box(width * (0.9 + rng() * 0.06), 0.055, (Math.abs(runB - runA) / steps) * 0.92, cx, y, run, 0, (rng() - 0.5) * 0.03, 0, k % 2 ? '#a58e68' : '#967f5c', 0.05));
    }
  }
  // Stringers, bamboo node rings, tread lashings and sagging hand ropes.
  for (const side of [-1, 1]) {
    const off = side * (width * 0.5 - 0.06);
    const a = alongX
      ? new THREE.Vector3(runA, yLow - 0.05, cz + off)
      : new THREE.Vector3(cx + off, yLow - 0.05, runA);
    const b = alongX
      ? new THREE.Vector3(runB, yHigh - 0.05, cz + off)
      : new THREE.Vector3(cx + off, yHigh - 0.05, runB);
    bagStrut(bag, 'bamboo', a, b, 0.033, '#a18a5f', 5, 0.05);
    const dir = b.clone().sub(a).normalize();
    for (let k = 1; k <= 4; k++) {
      const p = new THREE.Vector3().lerpVectors(a, b, k / 5);
      const ring = new THREE.TorusGeometry(0.045, 0.006, 3, 8);
      attachColor(ring, '#b6a074', 0.05);
      _q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      ring.applyQuaternion(_q);
      ring.translate(p.x, p.y, p.z);
      bag.add('bamboo', ring);
    }
    // Lashings where each second tread is tied to the stringer.
    for (let k = 0; k < steps; k += 2) {
      const p = new THREE.Vector3().lerpVectors(a, b, (k + 0.5) / steps);
      const tor = new THREE.TorusGeometry(0.05, 0.009, 3, 8);
      attachColor(tor, '#8f784e', 0.05);
      _q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      tor.applyQuaternion(_q);
      tor.translate(p.x, p.y, p.z);
      bag.add('rope', tor);
    }
    const ha = a.clone().add(new THREE.Vector3(0, 0.87, 0));
    const hb = b.clone().add(new THREE.Vector3(0, 0.87, 0));
    sagRope(bag, ha, hb, 0.06, 0.016, rng, 4);
    const la = a.clone().add(new THREE.Vector3(0, 0.5, 0));
    const lb = b.clone().add(new THREE.Vector3(0, 0.5, 0));
    sagRope(bag, la, lb, 0.08, 0.011, rng, 4);
    // Sturdy stair end posts with snug rope wraps centered on the post axis.
    for (const [p, flip] of [[ha, 1], [hb, -1]]) {
      const foot = new THREE.Vector3(p.x, p.y - 0.9, p.z);
      const mid = new THREE.Vector3(p.x + 0.02 * flip, p.y - 0.45, p.z + 0.015 * flip);
      const top = p.clone().add(new THREE.Vector3(0.01, 0.02, -0.01));
      bagStrut(bag, 'drift', foot, mid, 0.028, '#8f7a58', 5, 0.06);
      bagStrut(bag, 'drift', mid, top, 0.025, '#8f7a58', 5, 0.06);
      for (const f of [0.94, 0.89]) {
        const s = poleAxisSample(foot, mid, top, f);
        snugRing(bag, 'rope', s.pos, s.dir, 0.025, 0.007, '#8f784e', 0.04);
      }
    }
  }
}

/** Mid sitting nook + balcony, both stair runs, landing and the top terrace. */
function buildTerraces(bag) {
  const rng = rngFor(0x7d31);

  // ---- wide safe west coastal boardwalk + sturdy low wooden railings linking bridge, shelter & cove stairs ----
  plankDeck(bag, { minX: 14.18, maxX: 16.65, minZ: 3.55, maxZ: 7.55, y: LEDGE_Y + 0.04, seed: 1214, axis: 'x' });
  plankDeck(bag, { minX: 15.35, maxX: 18.85, minZ: 5.45, maxZ: 7.72, y: LEDGE_Y + 0.04, seed: 1215, axis: 'x' });
  supportPole(bag, 14.30, 3.80, -2.2, LEDGE_Y - 0.14, 0.072, 1216);
  supportPole(bag, 14.30, 5.55, -2.2, LEDGE_Y - 0.14, 0.072, 1217);
  lowWoodRail(bag, 14.22, 3.68, 14.22, 6.45, LEDGE_Y + 0.04, 1218, 0.78);
  lowWoodRail(bag, 14.22, 3.68, 15.10, 3.68, LEDGE_Y + 0.04, 1219, 0.78);
  // Keep south rock-rim railing strictly atop the solid SOUTH_SHELF rock lip (never dangling over air!)
  ropeRail(bag, 16.35, 8.68, 20.85, 8.68, LEDGE_Y, 0.92, 1201, 5);
  ropeRail(bag, 20.85, 7.65, 20.85, 8.68, LEDGE_Y, 0.92, 1202, 2);

  // ---- widened stairs L0 -> L1 (1.35 m comfortable width right outside banana-leaf shelter) ----
  stairRun(bag, { axis: 'x', x0: 16.12, x1: 18.85, z0: 6.24, z1: 7.60, yLow: LEDGE_Y + 0.04, yHigh: MID_Y, steps: 14, seed: 1301 });

  // ---- mid terrace decks ----
  plankDeck(bag, { minX: 18.8, maxX: 20.95, minZ: 6.05, maxZ: 7.85, y: MID_Y, seed: 1401, axis: 'z' });
  plankDeck(bag, { minX: 20.95, maxX: 22.65, minZ: 5.6, maxZ: 7.25, y: MID_Y, seed: 1402, axis: 'x' });
  plankDeck(bag, { minX: 20.95, maxX: 22.65, minZ: 7.25, maxZ: 7.95, y: MID_Y, seed: 1403, axis: 'x' });
  // Support poles grounded solidly to actual rock / sand underneath every corner.
  for (const [x, z, seed] of [
    [19.0, 6.25, 1501],
    [20.8, 6.25, 1502],
    [19.0, 7.65, 1503],
    [20.8, 7.65, 1504],
    [21.15, 5.8, 1505],
    [22.45, 5.8, 1506],
    [22.45, 7.35, 1507],
    [21.15, 7.8, 1508],
  ]) {
    const g = refugeSupportBaseY(x, z, false);
    supportPole(bag, x, z, g.y, MID_Y - 0.14, 0.056, seed, g.surface);
  }
  // Rope rails along open perimeter edges ONLY (stop east rail at z=7.18 so it NEVER overlaps the woven windbreak z=5.72..7.15!).
  ropeRail(bag, 18.8, 7.9, 20.95, 7.9, MID_Y, 0.95, 1512, 2);
  ropeRail(bag, 22.68, 7.18, 22.68, 7.95, MID_Y, 0.95, 1514, 2);
  // Cross braces under the mid deck.
  bagStrut(bag, 'bamboo', new THREE.Vector3(19.0, MID_Y - 0.45, 6.25), new THREE.Vector3(20.8, MID_Y - 0.45, 7.65), 0.04, '#98825a', 5, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(19.0, MID_Y - 0.45, 7.65), new THREE.Vector3(20.8, MID_Y - 0.45, 6.25), 0.04, '#98825a', 5, 0.05);

  // ---- widened cave balcony east link + fully grounded 4-piling stair tower (1.20 m clear walking width) ----
  stairRun(bag, { axis: 'z', x0: 21.15, x1: 22.38, z0: 7.92, z1: 9.42, yLow: MID_Y, yHigh: LANDING_MID_Y, steps: 7, seed: 1601 });
  plankDeck(bag, { minX: 21.15, maxX: 22.40, minZ: 9.35, maxZ: 10.55, y: LANDING_MID_Y, seed: 1602, axis: 'x' });
  ropeRail(bag, 22.42, 9.35, 22.42, 10.55, LANDING_MID_Y, 0.95, 1611, 2);
  ropeRail(bag, 21.15, 10.58, 22.40, 10.58, LANDING_MID_Y, 0.95, 1612, 2);
  // 4 full-height grounded corner pilings descending all the way into the sandy cove / reef seabed!
  const towerCorners = [
    [21.24, 9.42, 1620],
    [22.32, 9.42, 1621],
    [21.24, 10.48, 1622],
    [22.32, 10.48, 1623],
  ];
  for (const [tx, tz, sd] of towerCorners) {
    const g = refugeSupportBaseY(tx, tz, false);
    supportPole(bag, tx, tz, g.y, LANDING_MID_Y - 0.14, 0.064, sd, g.surface);
  }
  // Structural horizontal tie ledgers & diagonal X-bracing locked cleanly between the 4 real corner pilings
  for (const tieY of [3.4, 6.8, LANDING_MID_Y - 0.42]) {
    bagStrut(bag, 'drift', new THREE.Vector3(21.24, tieY, 9.42), new THREE.Vector3(22.32, tieY, 9.42), 0.042, '#8b7655', 5, 0.05);
    bagStrut(bag, 'drift', new THREE.Vector3(21.24, tieY, 10.48), new THREE.Vector3(22.32, tieY, 10.48), 0.042, '#8b7655', 5, 0.05);
    bagStrut(bag, 'drift', new THREE.Vector3(21.24, tieY, 9.42), new THREE.Vector3(21.24, tieY, 10.48), 0.042, '#8b7655', 5, 0.05);
    bagStrut(bag, 'drift', new THREE.Vector3(22.32, tieY, 9.42), new THREE.Vector3(22.32, tieY, 10.48), 0.042, '#8b7655', 5, 0.05);
  }
  bagStrut(bag, 'drift', new THREE.Vector3(21.24, 6.8, 10.48), new THREE.Vector3(22.32, LANDING_MID_Y - 0.42, 10.48), 0.038, '#8f7a58', 5, 0.05);
  lashTube(bag, new THREE.Vector3(21.24, 6.8, 10.48), new THREE.Vector3(22.32, LANDING_MID_Y - 0.42, 10.48), 0.038, 2, 1637);
  bagStrut(bag, 'drift', new THREE.Vector3(22.32, 6.8, 9.42), new THREE.Vector3(22.32, LANDING_MID_Y - 0.42, 10.48), 0.038, '#8f7a58', 5, 0.05);
  lashTube(bag, new THREE.Vector3(22.32, 6.8, 9.42), new THREE.Vector3(22.32, LANDING_MID_Y - 0.42, 10.48), 0.038, 2, 1638);

  stairRun(bag, { axis: 'x', x0: 21.18, x1: 19.95, z0: 9.38, z1: 10.52, yLow: LANDING_MID_Y, yHigh: TOP_Y, steps: 8, seed: 1701 });

  // ---- EXPANDED 2nd-floor boulder viewing terrace (extended north into the giant boulder!) ----
  plankDeck(bag, { minX: 16.25, maxX: 20.95, minZ: 6.02, maxZ: 9.42, y: TOP_Y, seed: 1801, axis: 'z' });
  plankDeck(bag, { minX: 16.25, maxX: 20.05, minZ: 9.42, maxZ: 11.15, y: TOP_Y, seed: 1802, axis: 'z' });

  // Sculpted wet mossy basalt rock shoulders fusing the expanded terrace into the giant boulder.
  const boulderSeamRocks = [
    [19.25, TOP_Y + 0.65, 5.58, 1.45, 1.35, 0.95, 1881],
    [20.65, TOP_Y + 1.05, 5.65, 1.35, 1.65, 0.92, 1882],
    [18.10, TOP_Y + 0.28, 5.68, 0.98, 0.72, 0.68, 1883],
    [19.95, TOP_Y + 0.14, 6.05, 0.78, 0.34, 0.45, 1884],
    [20.92, TOP_Y + 0.32, 6.72, 0.58, 0.54, 0.68, 1885],
  ];
  for (const [rx, ry, rz, sx, sy, sz, seed] of boulderSeamRocks) {
    bag.add('rock', stoneBlob({ detail: 3, sx, sy, sz, seed, jag: 1.55, x: rx, y: ry, z: rz, ry: seed * 0.4, color: '#53544b', moss: 0.42, wet: 0.6 }));
  }

  // Heavy rim beams along the expanded west & seaward edges.
  bagStrut(bag, 'drift', new THREE.Vector3(16.25, TOP_Y - 0.06, 11.16), new THREE.Vector3(20.05, TOP_Y - 0.06, 11.16), 0.065, '#93805e', 6, 0.05);
  bagStrut(bag, 'drift', new THREE.Vector3(16.24, TOP_Y - 0.06, 6.02), new THREE.Vector3(16.24, TOP_Y - 0.06, 11.16), 0.065, '#93805e', 6, 0.05);
  bagStrut(bag, 'drift', new THREE.Vector3(20.06, TOP_Y - 0.06, 9.42), new THREE.Vector3(20.06, TOP_Y - 0.06, 11.16), 0.055, '#8f7a58', 5, 0.05);
  // 100% gravity-grounded terrace pilings: inner posts rest solidly on MID deck / rock ledge;
  // outer seaward posts ([16.78, 10.95], [19.90, 10.60]) descend cleanly into the sandy cove floor
  // while leaving the boarding pier steps (x<=16.65, z<=10.75) and lower stairs (z>=11.50) 100% clear!
  for (const [x, z, seed] of [
    [16.48, 6.22, 1808],
    [18.65, 6.22, 1809],
    [20.72, 6.22, 1810],
    [16.48, 8.40, 1811],
    [20.65, 8.40, 1812],
    [16.78, 10.95, 1813],
    [19.90, 10.60, 1814],
  ]) {
    const g = refugeSupportBaseY(x, z, true);
    supportPole(bag, x, z, g.y, TOP_Y - 0.16, 0.068, seed, g.surface);
  }
  // Authentic cliffside carpentry: 3 diagonal timber knee-braces deeply embedded into the solid basalt
  // underside rock face of SOUTH_SHELF (z = 8.15, y = LEDGE_Y - 0.75) carrying the cantilevered seaward rim beam!
  for (const [x, seed] of [
    [16.78, 1851],
    [18.35, 1852],
    [19.90, 1853],
  ]) {
    const rockAnchor = new THREE.Vector3(x, LEDGE_Y - 0.72, 8.18);
    const beamJoint = new THREE.Vector3(x, TOP_Y - 0.16, 10.95);
    bagStrut(bag, 'drift', rockAnchor, beamJoint, 0.056, '#947e5c', 6, 0.06);
    lashTube(bag, rockAnchor, beamJoint, 0.056, 3, seed);
  }
  // High-level horizontal ledger beams & diagonal wind-braces connecting the actual grounded terrace pilings
  // (all kept above LEDGE_Y = 7.75 m so the fine-sand beach walkway below stays wide open!).
  bagStrut(bag, 'drift', new THREE.Vector3(16.78, LEDGE_Y + 0.35, 10.95), new THREE.Vector3(19.90, LEDGE_Y + 0.35, 10.60), 0.048, '#8d7857', 6, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(16.48, LEDGE_Y + 0.5, 8.40), new THREE.Vector3(20.65, TOP_Y - 0.35, 8.40), 0.042, '#a18a5f', 5, 0.05);
  lashTube(bag, new THREE.Vector3(16.48, LEDGE_Y + 0.5, 8.40), new THREE.Vector3(20.65, TOP_Y - 0.35, 8.40), 0.042, 4, 1831);
  bagStrut(bag, 'bamboo', new THREE.Vector3(16.78, LEDGE_Y + 0.5, 10.95), new THREE.Vector3(19.90, TOP_Y - 0.35, 10.60), 0.042, '#a18a5f', 5, 0.05);
  lashTube(bag, new THREE.Vector3(16.78, LEDGE_Y + 0.5, 10.95), new THREE.Vector3(19.90, TOP_Y - 0.35, 10.60), 0.042, 4, 1832);
  bagStrut(bag, 'bamboo', new THREE.Vector3(16.48, LEDGE_Y + 0.5, 8.40), new THREE.Vector3(16.78, TOP_Y - 0.45, 10.95), 0.038, '#9a855d', 5, 0.05);
  lashTube(bag, new THREE.Vector3(16.48, LEDGE_Y + 0.5, 8.40), new THREE.Vector3(16.78, TOP_Y - 0.45, 10.95), 0.038, 2, 1835);

  // LOW wooden railings (0.48 m tall) around the open edges of the expanded terrace
  // so seated views toward BOTH the original stilt cabin AND the open ocean stay wide open!
  lowWoodRail(bag, 16.28, 6.06, 16.28, 11.12, TOP_Y, 1862, 0.48);
  lowWoodRail(bag, 16.28, 11.12, 20.02, 11.12, TOP_Y, 1863, 0.48);
  lowWoodRail(bag, 16.28, 6.04, 18.25, 6.04, TOP_Y, 1861, 0.48);
  lowWoodRail(bag, 20.04, 11.12, 20.04, 10.52, TOP_Y, 1864, 0.48);
  lowWoodRail(bag, 20.92, 6.95, 20.92, 9.36, TOP_Y, 1865, 0.48);

  // Hand ropes on the outer side of the landing-to-top stair.
  bagStrut(bag, 'rope', new THREE.Vector3(21.18, LANDING_MID_Y + 0.9, 10.55), new THREE.Vector3(19.98, TOP_Y + 0.9, 10.55), 0.016, '#9a8257', 4, 0.05);
  bagStrut(bag, 'rope', new THREE.Vector3(21.18, LANDING_MID_Y + 0.5, 10.55), new THREE.Vector3(19.98, TOP_Y + 0.5, 10.55), 0.013, '#8f794f', 4, 0.05);
  for (const [x, y] of [[21.18, LANDING_MID_Y], [19.98, TOP_Y]]) {
    bagStrut(bag, 'drift', new THREE.Vector3(x, y - 0.02, 10.55), new THREE.Vector3(x, y + 0.95, 10.55), 0.03, '#8f7a58', 4, 0.05);
  }
  // Artisan-framed woven reed windbreak on the cave balcony's east side (top/bottom bamboo rails + snug lashings).
  const wbUp = new THREE.Vector3(0, 1, 0);
  for (const z of [5.72, 6.45, 7.15]) {
    bagStrut(bag, 'drift', new THREE.Vector3(22.66, MID_Y - 0.02, z), new THREE.Vector3(22.65, MID_Y + 1.08, z), 0.030, '#8f7a58', 6, 0.05);
    snugRing(bag, 'rope', new THREE.Vector3(22.65, MID_Y + 1.02, z), wbUp, 0.030, 0.007, '#8f784e', 0.04);
    snugRing(bag, 'rope', new THREE.Vector3(22.66, MID_Y + 0.14, z), wbUp, 0.030, 0.007, '#8f784e', 0.04);
  }
  bagStrut(bag, 'bamboo', new THREE.Vector3(22.64, MID_Y + 1.03, 5.70), new THREE.Vector3(22.64, MID_Y + 1.03, 7.18), 0.026, '#9e885d', 5, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(22.64, MID_Y + 0.12, 5.70), new THREE.Vector3(22.64, MID_Y + 0.12, 7.18), 0.024, '#927c53', 5, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(22.64, MID_Y + 0.58, 5.70), new THREE.Vector3(22.64, MID_Y + 0.58, 7.18), 0.018, '#957f56', 5, 0.05);
  addQuadGrid(
    bag,
    'weave',
    5,
    4,
    (i, j) => {
      const z = 5.73 + (i / 5) * 1.41;
      const y = MID_Y + 0.14 + (j / 4) * 0.88;
      return new THREE.Vector3(22.62 - Math.sin((i / 5) * Math.PI) * 0.022, y, z + Math.sin(j * 2 + i) * 0.01);
    },
    (i, j) => [(i / 5) * 1.41, (j / 4) * 0.88],
    colorFnFrom(['#9c8a5e', '#86764f', '#928056'], rng, 0.09)
  );

  // ---- 4-post gravity-grounded leaf awning over the stair landing (ZERO floating diagonal poles!) ----
  const canY = LANDING_MID_Y + 2.65;
  const upDir = new THREE.Vector3(0, 1, 0);
  for (const z of [9.42, 10.48]) {
    // Tall east corner post resting squarely on the landing deck directly over the grounded tower piling
    bagStrut(bag, 'drift', new THREE.Vector3(22.32, LANDING_MID_Y - 0.04, z), new THREE.Vector3(22.32, canY + 0.05, z), 0.040, '#967f5c', 6, 0.05);
    // West corner post rising cleanly from the outer west landing edge to the eave beam
    bagStrut(bag, 'drift', new THREE.Vector3(21.24, LANDING_MID_Y - 0.04, z), new THREE.Vector3(21.24, canY - 0.14, z), 0.036, '#927b59', 6, 0.05);
    // True 45° carpentry knee-brace connecting the east vertical post to the overhead rafter (both ends solid!)
    bagStrut(bag, 'drift', new THREE.Vector3(22.32, canY - 0.62, z), new THREE.Vector3(21.74, canY - 0.09, z), 0.026, '#8f7a58', 5, 0.05);
    // Snug lashing collars on both post heads
    for (const dy of [0.05, 0.09]) {
      snugRing(bag, 'rope', new THREE.Vector3(22.32, canY - dy, z), upDir, 0.040, 0.008, '#8f784e', 0.04);
      snugRing(bag, 'rope', new THREE.Vector3(21.24, canY - 0.18 - dy, z), upDir, 0.036, 0.008, '#8f784e', 0.04);
    }
    // Timber base plinth blocks anchoring posts cleanly to the landing deck planks
    bag.add('drift', box(0.13, 0.06, 0.13, 22.32, LANDING_MID_Y + 0.02, z, 0, 0, 0, '#7c664a', 0.04));
    bag.add('drift', box(0.12, 0.06, 0.12, 21.24, LANDING_MID_Y + 0.02, z, 0, 0, 0, '#7c664a', 0.04));
  }
  bagStrut(bag, 'bamboo', new THREE.Vector3(22.32, canY, 9.32), new THREE.Vector3(22.32, canY, 10.58), 0.028, '#a38d61', 5, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(21.24, canY - 0.17, 9.32), new THREE.Vector3(21.24, canY - 0.17, 10.58), 0.026, '#a38d61', 5, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(22.32, canY, 9.42), new THREE.Vector3(21.20, canY - 0.18, 9.42), 0.025, '#a38d61', 5, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(22.32, canY, 10.48), new THREE.Vector3(21.20, canY - 0.18, 10.48), 0.025, '#a38d61', 5, 0.05);
  addQuadGrid(
    bag,
    'thatch',
    5,
    4,
    (i, j) => {
      const u = i / 5;
      const v = j / 4;
      return new THREE.Vector3(21.2 + u * 1.12, canY - 0.14 - Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.05 + u * 0.02, 9.22 + v * 1.14);
    },
    (i, j) => [(i / 5) * 1.12, (j / 4) * 1.14],
    colorFnFrom(['#b09a67', '#988654', '#a79260'], rng, 0.09)
  );
  for (let i = 0; i < 10; i++) {
    const u = rng();
    const v = rng();
    const x = 21.23 + u * 1.08;
    const z = 9.24 + v * 1.1;
    const len = 0.3 + rng() * 0.25;
    const wid = 0.1 + rng() * 0.1;
    const y = canY - 0.13;
    addQuadGrid(
      bag,
      'thatch',
      2,
      1,
      (a, b) => {
        const t = a / 2;
        const side = b - 0.5;
        return new THREE.Vector3(x + t * len, y - t * 0.03, z + side * wid * (1 - t * 0.4));
      },
      (a, b) => [a * len * 0.5, b * wid + i * 0.13],
      colorFnFrom(['#a89463', '#948353'], rng, 0.1)
    );
  }
  // Herb and shell strings along the awning edges, clear of the landing centre.
  for (const [x, z, isShell] of [
    [21.45, 9.42, false],
    [22.22, 9.42, true],
    [21.45, 10.18, false],
  ]) {
    const topY = canY - 0.16;
    bagStrut(bag, 'rope', new THREE.Vector3(x, topY, z), new THREE.Vector3(x, topY - 0.32, z), 0.006, '#947a4e', 3, 0.04);
    const tor = new THREE.TorusGeometry(0.03, 0.007, 3, 7);
    attachColor(tor, '#8f784e', 0.04);
    tor.rotateX(Math.PI / 2);
    tor.translate(x, topY - 0.32, z);
    bag.add('rope', tor);
    if (isShell) {
      const sh = shellGeometry(0.8, 1931);
      sh.rotateX(1.2);
      sh.translate(x, topY - 0.38, z);
      bag.add('shell', sh);
    } else {
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU;
        const tip = new THREE.Vector3(x + Math.cos(a) * 0.06, topY - 0.58, z + Math.sin(a) * 0.06);
        bagStrut(bag, 'bamboo', new THREE.Vector3(x, topY - 0.32, z), tip, 0.005, '#8d8248', 3, 0.04);
        const leaf = new THREE.BufferGeometry();
        const w = 0.026;
        leaf.setAttribute('position', new THREE.Float32BufferAttribute([tip.x - w, tip.y, tip.z, tip.x + 0.045, tip.y - 0.075, tip.z + 0.025, tip.x + w, tip.y, tip.z], 3));
        leaf.setAttribute('uv', new THREE.Float32BufferAttribute([0.08, 0.1, 0.9, 0.6, 0.1, 0.9], 2));
        leaf.computeVertexNormals();
        bag.add('leaf', leaf);
      }
    }
  }

  // Subtle rock-hugging mossy creepers anchored cleanly along both stone cave jambs
  // (keeps the cave mouth doorway and storm-ocean sightline completely clean!).
  bag.add(
    'vine',
    vineTube(
      [
        new THREE.Vector3(20.82, 11.62, 5.95),
        new THREE.Vector3(20.66, 11.15, 5.92),
        new THREE.Vector3(20.58, 10.55, 5.88),
        new THREE.Vector3(20.62, 9.92, 5.92),
      ],
      0.018,
      12,
      4
    )
  );
  bag.add(
    'vine',
    vineTube(
      [
        new THREE.Vector3(22.74, 11.48, 5.92),
        new THREE.Vector3(22.84, 10.92, 5.88),
        new THREE.Vector3(22.88, 10.22, 5.86),
        new THREE.Vector3(22.82, 9.65, 5.90),
      ],
      0.017,
      10,
      4
    )
  );
}

/** Cave chamber carved into the boulder, with a rock mouth frame and props. */
function buildCave(bag, materials, rng) {
  const y0 = CAVE.floorY;
  const y1 = CAVE.ceilingY;
  const ceil = (x, z, i, j) =>
    y1 + Math.sin(x * 1.9 + z * 1.3) * 0.05 + (hash(i * 3.7 + j * 5.9) - 0.5) * 0.08;
  const party = ['#5f6055', '#4d4e46', '#696a5e', '#55574d'];
  const rockColor = (i, j, seed) => {
    const k = 0.78 + hash(i * 4.1 + j * 7.3 + seed) * 0.34;
    return tint(party[(i + j) % party.length], k);
  };
  const panel = (nx, ny, mapFn, flip, seed, uw = 0.3) => {
    addQuadGrid(
      bag,
      'rock',
      nx,
      ny,
      mapFn,
      (i, j) => [i * uw, j * uw],
      (i, j) => rockColor(i, j, seed),
      flip
    );
  };
  const x0 = CAVE.minX;
  const x1 = CAVE.maxX;
  const z0 = CAVE.minZ;
  const z1 = 5.78;

  // Floor (kept near-flat to walk on) and heavy ceiling — oversized by 0.22 m
  // past every wall line so floor/wall/ceiling seams never leak daylight.
  panel(10, 10, (i, j) => {
    const x = lerp(x0 - 0.22, x1 + 0.22, i / 10);
    const z = lerp(z0 - 0.22, z1 + 0.18, j / 10);
    const n = fbm2(x * 1.7 + 3.1, z * 1.7 - 6.3, 3);
    return new THREE.Vector3(x, y0 + (n - 0.5) * 0.045 + (i < 10 && j < 10 ? (hash(i * 2.3 + j * 9.1) - 0.5) * 0.02 : 0), z);
  }, false, 1.1, 0.26);
  panel(10, 10, (i, j) => {
    const x = lerp(x0 - 0.22, x1 + 0.22, i / 10);
    const z = lerp(z0 - 0.22, z1 + 0.18, j / 10);
    return new THREE.Vector3(x, ceil(x, z, i, j), z);
  }, true, 2.3, 0.26);

  // North wall, west wall, east wall: uneven rock with overlapping corner
  // skirts and edge-tapered displacement so zero daylight cracks ever appear.
  const taper = (u, v) => 0.15 + 0.85 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
  panel(12, 8, (i, j) => {
    const u = i / 12;
    const v = j / 8;
    const x = lerp(x0 - 0.22, x1 + 0.22, u);
    const y = lerp(y0 - 0.16, y1 + 0.18, v);
    const n = fbm2(x * 2.1 + 7.7, y * 1.6 - 2.3, 3);
    const disp = (Math.sin(i * 1.7 + j) * 0.045 + (n - 0.5) * 0.15) * taper(u, v);
    return new THREE.Vector3(x, y, z0 + disp);
  }, true, 3.1, 0.24);
  panel(12, 8, (i, j) => {
    const u = i / 12;
    const v = j / 8;
    const z = lerp(z0 - 0.22, z1 + 0.16, u);
    const y = lerp(y0 - 0.16, y1 + 0.18, v);
    const n = fbm2(z * 2.2 + 1.7, y * 1.8 + 8.1, 3);
    const disp = (Math.sin(j * 1.9 + i) * 0.045 + (n - 0.5) * 0.14) * taper(u, v);
    return new THREE.Vector3(x0 + disp, y, z);
  }, false, 4.1, 0.22);
  panel(12, 8, (i, j) => {
    const u = i / 12;
    const v = j / 8;
    const z = lerp(z0 - 0.22, z1 + 0.16, u);
    const y = lerp(y0 - 0.16, y1 + 0.18, v);
    const n = fbm2(z * 2.0 - 4.4, y * 1.7 + 3.3, 3);
    const disp = (Math.sin(j * 1.3 + i * 2.1) * 0.045 + (n - 0.5) * 0.14) * taper(u, v);
    return new THREE.Vector3(x1 + disp, y, z);
  }, true, 5.2, 0.22);

  // Mouth jambs (south wall either side of the opening), overlapping corners.
  panel(4, 8, (i, j) => {
    const x = lerp(x0 - 0.22, CAVE.mouthMinX, i / 4);
    const y = lerp(y0 - 0.16, y1 + 0.18, j / 8);
    return new THREE.Vector3(x, y, z1 + (hash(i * 7.1 + j) - 0.5) * 0.04);
  }, false, 6.3, 0.24);
  panel(4, 8, (i, j) => {
    const x = lerp(CAVE.mouthMaxX, x1 + 0.22, i / 4);
    const y = lerp(y0 - 0.16, y1 + 0.18, j / 8);
    return new THREE.Vector3(x, y, z1 + (hash(i * 5.7 + j) - 0.5) * 0.04);
  }, false, 7.4, 0.24);

  // Corner rock buttresses sealing the back two cave seams naturally (detail: 3 for smooth sculpted basalt).
  for (const [cx, cz, seed] of [[x0 - 0.02, z0 - 0.02, 741], [x1 + 0.02, z0 - 0.02, 749]]) {
    bag.add('rock', stoneBlob({ detail: 3, sx: 0.34, sy: (y1 - y0) * 0.62, sz: 0.34, seed, jag: 1.35, x: cx, y: (y0 + y1) * 0.5, z: cz, ry: rng() * TAU, color: '#46473f', moss: 0.04 }));
  }

  // Hanging stone teeth, wall outcrops and smoke-black ceiling lumps (detail: 2 for smooth mineral silhouette).
  const drips = [
    [21.0, 4.6, 0.075, 0.3],
    [21.55, 3.5, 0.1, 0.42],
    [22.25, 4.25, 0.07, 0.28],
    [22.65, 3.05, 0.09, 0.36],
    [21.9, 5.15, 0.06, 0.24],
    [20.85, 5.0, 0.06, 0.22],
  ];
  for (let i = 0; i < drips.length; i++) {
    const [x, z, r, len] = drips[i];
    bag.add('rock', stoneBlob({ detail: 2, sx: r, sy: len * 0.55, sz: r, seed: 710 + i * 4.1, jag: 1.35, x, y: y1 - len * 0.55, z, ry: rng() * TAU, color: '#46473f', moss: 0.05 }));
  }
  const outcrops = [
    [20.62, 10.35, 3.4, 0.16, 0.5, 0.26],
    [22.88, 10.3, 4.0, 0.16, 0.45, 0.28],
    [21.35, 10.1, 2.78, 0.34, 0.26, 0.14],
  ];
  for (let i = 0; i < outcrops.length; i++) {
    const [x, y, z, sx, sy, sz] = outcrops[i];
    bag.add('rock', stoneBlob({ detail: 2, sx, sy, sz, seed: 760 + i * 3.3, jag: 1.4, x, y, z, ry: rng() * TAU, color: '#4e4f46', moss: 0.06 }));
  }

  // Jagged mouth mantle: blobs outside the opening so the cut shell never
  // shows, while the passage itself (x 21.0..22.65) stays clear.
  const mantle = [
    [21.82, 11.72, 5.95, 1.3, 0.32, 0.48, 11.2],
    [20.7, 11.52, 5.95, 0.3, 0.4, 0.42, 12.7],
    [22.9, 11.45, 5.9, 0.3, 0.42, 0.42, 13.9],
    [20.42, 10.25, 5.85, 0.26, 0.95, 0.44, 14.5],
    [23.02, 10.2, 5.82, 0.26, 1.0, 0.44, 15.8],
    [21.82, 9.17, 6.05, 0.9, 0.1, 0.3, 16.4],
    [20.58, 9.5, 5.92, 0.26, 0.3, 0.38, 17.9],
    [22.94, 9.55, 5.9, 0.26, 0.3, 0.36, 18.6],
    [21.18, 11.2, 6.16, 0.38, 0.26, 0.28, 19.2],
    [22.5, 11.12, 6.14, 0.34, 0.26, 0.28, 20.1],
  ];
  for (const [x, y, z, sx, sy, sz, seed] of mantle) {
    bag.add('rock', stoneBlob({ detail: 3, sx, sy, sz, seed, jag: 1.35, x, y, z, ry: rng() * TAU, color: '#585950', moss: 0.35, wet: 0.55 }));
  }
  // A few ferns rooted on the mouth lintel.
  bag.add('moss', stoneBlob({ detail: 1, sx: 0.6, sy: 0.05, sz: 0.28, seed: 21.3, jag: 2.2, x: 21.4, y: 11.86, z: 5.95, color: '#5f7043', moss: 0.9 }));

  // Cave props: rock seat, low shelf with candle, hide mat, clay cup, shells.
  bag.add('rock', stoneBlob({ detail: 2, sx: 0.42, sy: 0.26, sz: 0.36, seed: 31.7, jag: 1.9, x: 21.15, y: y0 + 0.22, z: 3.15, ry: 0.4, color: '#63645a', moss: 0.15 }));
  // Flat candle shelf at the back of the chamber, low to the floor.
  bag.add('rock', stoneBlob({ detail: 2, sx: 0.34, sy: 0.13, sz: 0.3, seed: 32.9, jag: 1.3, x: 22.55, y: y0 + 0.12, z: 3.3, ry: 0.8, color: '#5c5d52', moss: 0.1 }));
  bag.add('rock', stoneBlob({ detail: 1, sx: 0.22, sy: 0.09, sz: 0.2, seed: 33.7, jag: 1.2, x: 22.3, y: y0 + 0.05, z: 3.02, ry: 1.7, color: '#55564c' }));
  // Candle dish + wax on the shelf.
  const dish = clayBowlGeometry(0.62, 910);
  dish.translate(22.55, y0 + 0.28, 3.3);
  bag.add('clayDark', dish);
  bagCyl(bag, 'candle', 0.03, 0.034, 0.12, 8, 22.55, y0 + 0.36, 3.3, 0, 0, 0, '#e2cca2', 0.02);
  bagCyl(bag, 'candle', 0.004, 0.004, 0.02, 4, 22.55, y0 + 0.44, 3.3, 0, 0, 0, '#3b3229', 0.02);
  // Hide mat and a woven mat on the floor.
  addQuadGrid(
    bag,
    'hide',
    6,
    5,
    (i, j) => {
      const u = i / 6 - 0.5;
      const v = j / 5 - 0.5;
      const x = 21.7 + u * 1.25;
      const z = 3.9 + v * 0.95;
      const edge = Math.max(Math.abs(u), Math.abs(v)) * 2;
      return new THREE.Vector3(x, y0 + 0.02 + Math.sin(u * 7 + v * 3) * 0.012 - Math.max(0, edge - 0.82) * 0.05, z);
    },
    (i, j) => [(i / 6) * 1.25, (j / 5) * 0.95],
    colorFnFrom(['#8a6547', '#745439'], rng, 0.08)
  );
  addQuadGrid(
    bag,
    'mat',
    5,
    4,
    (i, j) => {
      const u = i / 5 - 0.5;
      const v = j / 4 - 0.5;
      return new THREE.Vector3(21.35 + u * 0.9, y0 + 0.015, 4.75 + v * 0.7);
    },
    (i, j) => [(i / 5) * 0.9, (j / 4) * 0.7],
    colorFnFrom(['#a2915f', '#b19f6c'], rng, 0.08)
  );
  // Clay cup, bowl and two shells on the floor.
  bag.add('clay', clayBowlGeometry(0.55, 921).translate(21.75, y0 + 0.05, 2.95));
  bag.add('clayDark', clayBowlGeometry(0.78, 922).translate(20.95, y0 + 0.06, 4.2));
  bag.add('shell', shellGeometry(0.8, 931).rotateY(1.4).translate(22.25, y0 + 0.05, 4.05));
  bag.add('shell', shellGeometry(0.65, 932).rotateY(0.3).translate(21.3, y0 + 0.04, 3.7));
  // Hanging herb bundle from the ceiling.
  const herbAnchor = new THREE.Vector3(21.9, y1 - 0.12, 4.35);
  bagStrut(bag, 'rope', new THREE.Vector3(herbAnchor.x, y1, herbAnchor.z), new THREE.Vector3(herbAnchor.x, herbAnchor.y - 0.16, herbAnchor.z), 0.006, '#947a4e', 3, 0.04);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    const tip = new THREE.Vector3(herbAnchor.x + Math.cos(a) * 0.09, herbAnchor.y - 0.36 - rng() * 0.1, herbAnchor.z + Math.sin(a) * 0.09);
    bagStrut(bag, 'bamboo', new THREE.Vector3(herbAnchor.x, herbAnchor.y - 0.16, herbAnchor.z), tip, 0.005, '#8d8248', 3, 0.04);
    const leaf = new THREE.BufferGeometry();
    const w = 0.03;
    leaf.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [tip.x - w, tip.y, tip.z, tip.x + 0.06, tip.y - 0.09, tip.z + 0.03, tip.x + w, tip.y, tip.z],
        3
      )
    );
    leaf.setAttribute('uv', new THREE.Float32BufferAttribute([0.08, 0.1, 0.9, 0.6, 0.1, 0.9], 2));
    leaf.computeVertexNormals();
    bag.add('leaf', leaf);
  }
  // Two shells hanging from the ceiling near the entrance.
  for (let i = 0; i < 2; i++) {
    const x = 21.25 + i * 0.9;
    bagStrut(bag, 'rope', new THREE.Vector3(x, y1, 5.25), new THREE.Vector3(x, y1 - 0.55, 5.25), 0.005, '#947a4e', 3, 0.04);
    bag.add('shell', shellGeometry(0.55 + i * 0.1, 941 + i).rotateX(Math.PI).translate(x, y1 - 0.58, 5.25));
  }
  void materials;
}

/** Static extras: nook table + awning, top windbreak + rack frame, brazier. */
function buildExpandedProps(bag, rng) {
  // ---- mid nook low table, tucked against the boulder-side edge ----
  const tx = 19.9;
  const tz = 6.36;
  bag.add('drift', box(0.78, 0.06, 0.48, tx, MID_Y + 0.4, tz, 0.01, 0.08, 0, '#a58c68', 0.05));
  bag.add('drift', box(0.62, 0.05, 0.37, tx + 0.06, MID_Y + 0.45, tz - 0.05, -0.02, -0.1, 0.02, '#b29873', 0.04));
  for (const [ox, oz] of [
    [-0.28, -0.16],
    [0.28, -0.14],
    [0.02, 0.19],
  ]) {
    bagStrut(bag, 'drift', new THREE.Vector3(tx + ox * 1.25, MID_Y, tz + oz * 1.25), new THREE.Vector3(tx + ox, MID_Y + 0.37, tz + oz), 0.04, '#947d5b', 5, 0.05);
  }
  bag.add('clay', clayBowlGeometry(0.9, 1001).translate(tx - 0.2, MID_Y + 0.46, tz + 0.06));
  bag.add('clay', gourdsGeometry(1.0).rotateZ(1.25).translate(tx + 0.18, MID_Y + 0.5, tz - 0.05));
  bag.add('shell', shellGeometry(0.8, 1002).rotateY(0.6).translate(tx + 0.02, MID_Y + 0.45, tz + 0.15));
  // Small fire bowl (unlit) on the nook floor, in the north-west corner.
  bag.add('rock', stoneBlob({ detail: 1, sx: 0.2, sy: 0.08, sz: 0.2, seed: 1010, jag: 1.5, x: 19.02, y: MID_Y + 0.055, z: 6.32, color: '#5b5c52' }));
  bag.add('clayDark', clayBowlGeometry(0.55, 1011).translate(19.02, MID_Y + 0.11, 6.32));

  // ---- mid nook ceiling: now cleanly sheltered beneath the expanded 2nd-floor timber deck ----

  // ---- top boulder burlap pavilion furniture: woven reed floor mat, small tea table, twin panoramic seats ----
  const bMinX = BURLAP_CANOPY.minX;
  const bMaxX = BURLAP_CANOPY.maxX;
  const bMinZ = BURLAP_CANOPY.minZ;
  const bMaxZ = BURLAP_CANOPY.maxZ;
  const bMidX = (bMinX + bMaxX) * 0.5;
  const bMidZ = (bMinZ + bMaxZ) * 0.5;
  const eaveY = BURLAP_CANOPY.eaveY;
  const ridgeY = BURLAP_CANOPY.ridgeY;

  const cornerPosts = [
    [bMinX, bMinZ],
    [bMaxX, bMinZ],
    [bMinX, bMaxZ],
    [bMaxX, bMaxZ],
  ];
  for (const [px, pz] of cornerPosts) {
    bagStrut(bag, 'drift', new THREE.Vector3(px, TOP_Y - 0.04, pz), new THREE.Vector3(px, eaveY + 0.08, pz), 0.048, '#937b59', 6, 0.05);
    for (let k = 0; k < 2; k++) {
      const tor = new THREE.TorusGeometry(0.053, 0.0085, 4, 10);
      attachColor(tor, '#8f764e', 0.04);
      tor.rotateX(Math.PI / 2);
      tor.translate(px, eaveY - 0.04 - k * 0.042, pz);
      bag.add('rope', tor);
    }
    // Timber base collar shoe bolting the burlap pavilion post cleanly onto the 2nd-floor deck
    bag.add('drift', box(0.15, 0.07, 0.15, px, TOP_Y + 0.03, pz, 0, 0, 0, '#7a6448', 0.04));
    // Diagonal timber knee-brace along the eave side for lateral storm rigidity
    const zSign = pz < bMidZ ? 1 : -1;
    bagStrut(bag, 'drift', new THREE.Vector3(px, eaveY - 0.52, pz), new THREE.Vector3(px, eaveY - 0.04, pz + zSign * 0.46), 0.028, '#8d7554', 5, 0.05);
  }
  bagStrut(bag, 'bamboo', new THREE.Vector3(bMinX, eaveY, bMinZ), new THREE.Vector3(bMinX, eaveY, bMaxZ), 0.032, '#9e885d', 5, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(bMaxX, eaveY, bMinZ), new THREE.Vector3(bMaxX, eaveY, bMaxZ), 0.032, '#9e885d', 5, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(bMinX, eaveY, bMinZ), new THREE.Vector3(bMidX, ridgeY, bMinZ), 0.030, '#a38d61', 5, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(bMaxX, eaveY, bMinZ), new THREE.Vector3(bMidX, ridgeY, bMinZ), 0.030, '#a38d61', 5, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(bMinX, eaveY, bMaxZ), new THREE.Vector3(bMidX, ridgeY, bMaxZ), 0.030, '#a38d61', 5, 0.05);
  bagStrut(bag, 'bamboo', new THREE.Vector3(bMaxX, eaveY, bMaxZ), new THREE.Vector3(bMidX, ridgeY, bMaxZ), 0.030, '#a38d61', 5, 0.05);
  bagStrut(bag, 'drift', new THREE.Vector3(bMidX, ridgeY, bMinZ - 0.14), new THREE.Vector3(bMidX, ridgeY, bMaxZ + 0.14), 0.042, '#97805c', 6, 0.05);
  bagStrut(bag, 'rope', new THREE.Vector3(bMidX, ridgeY, bMinZ - 0.1), new THREE.Vector3(19.25, TOP_Y + 1.4, 5.55), 0.013, '#947a4e', 4, 0.04);
  bagStrut(bag, 'rope', new THREE.Vector3(bMaxX, eaveY, bMinZ), new THREE.Vector3(20.65, TOP_Y + 1.45, 5.65), 0.013, '#947a4e', 4, 0.04);

  // Dry woven reed mat beneath the small tea table & twin seats
  bag.add('mat', box(2.95, 0.024, 2.95, bMidX - 0.02, TOP_Y + 0.014, bMidZ + 0.02, 0, 0.02, 0, '#b5a277', 0.04));

  // Handcrafted small wooden tea table directly underneath the burlap canopy
  const btx = BURLAP_CANOPY.table.x;
  const btz = BURLAP_CANOPY.table.z;
  const btH = 0.54;
  for (const sx of [-0.36, 0.36]) {
    for (const sz of [-0.28, 0.28]) {
      bagStrut(
        bag,
        'drift',
        new THREE.Vector3(btx + sx * 1.08, TOP_Y, btz + sz * 1.08),
        new THREE.Vector3(btx + sx, TOP_Y + btH - 0.04, btz + sz),
        0.036,
        '#897253',
        6,
        0.05
      );
    }
  }
  bag.add('drift', box(0.74, 0.032, 0.56, btx, TOP_Y + 0.20, btz, 0, 0.03, 0, '#8d7655', 0.05));
  bag.add('patch', box(0.24, 0.022, 0.18, btx - 0.16, TOP_Y + 0.23, btz + 0.06, 0, 0.26, 0, '#cfc0a0', 0.03));
  for (let i = 0; i < 4; i++) {
    const pz = btz - 0.30 + i * 0.20;
    bag.add('drift', box(0.96, 0.048, 0.185, btx, TOP_Y + btH, pz, 0, 0.015 * (i - 1.5), 0, '#b69c77', 0.05));
  }
  bag.add('clay', clayJarGeometry(0.42).translate(btx - 0.22, TOP_Y + btH + 0.025, btz - 0.08));
  bag.add('clayDark', clayBowlGeometry(0.32, 1941).translate(btx - 0.26, TOP_Y + btH + 0.05, btz + 0.16));
  bag.add('clayDark', clayBowlGeometry(0.32, 1942).translate(btx + 0.24, TOP_Y + btH + 0.05, btz - 0.14));

  // SEAT 1 (East side, facing WEST toward original stilt cabin panorama): low cushioned driftwood bench
  const cSeat = BURLAP_CANOPY.cabinSeat;
  bag.add('drift', box(0.46, 0.055, 1.18, cSeat.x, TOP_Y + 0.41, cSeat.z, 0, 0.02, 0, '#a68d67', 0.05));
  bag.add('patch', box(0.40, 0.065, 1.04, cSeat.x - 0.01, TOP_Y + 0.465, cSeat.z, 0, 0.02, 0, '#b59f7a', 0.04));
  for (const dz of [-0.46, 0.46]) {
    bagStrut(bag, 'drift', new THREE.Vector3(cSeat.x - 0.16, TOP_Y, cSeat.z + dz), new THREE.Vector3(cSeat.x - 0.16, TOP_Y + 0.40, cSeat.z + dz), 0.036, '#877052', 6, 0.05);
    bagStrut(bag, 'drift', new THREE.Vector3(cSeat.x + 0.18, TOP_Y, cSeat.z + dz), new THREE.Vector3(cSeat.x + 0.24, TOP_Y + 0.86, cSeat.z + dz), 0.036, '#877052', 6, 0.05);
  }
  bag.add('drift', box(0.045, 0.18, 1.12, cSeat.x + 0.22, TOP_Y + 0.72, cSeat.z, 0, 0.02, -0.14, '#ae946d', 0.05));

  // SEAT 2 (North-boulder side, facing SOUTH toward open stormy ocean): low cushioned driftwood bench
  const sSeat = BURLAP_CANOPY.seaSeat;
  bag.add('drift', box(1.18, 0.055, 0.46, sSeat.x, TOP_Y + 0.41, sSeat.z, 0, -0.02, 0, '#a68d67', 0.05));
  bag.add('patch', box(1.04, 0.065, 0.40, sSeat.x, TOP_Y + 0.465, sSeat.z + 0.01, 0, -0.02, 0, '#a89678', 0.04));
  for (const dx of [-0.46, 0.46]) {
    bagStrut(bag, 'drift', new THREE.Vector3(sSeat.x + dx, TOP_Y, sSeat.z + 0.16), new THREE.Vector3(sSeat.x + dx, TOP_Y + 0.40, sSeat.z + 0.16), 0.036, '#877052', 6, 0.05);
    bagStrut(bag, 'drift', new THREE.Vector3(sSeat.x + dx, TOP_Y, sSeat.z - 0.18), new THREE.Vector3(sSeat.x + dx, TOP_Y + 0.86, sSeat.z - 0.24), 0.036, '#877052', 6, 0.05);
  }
  bag.add('drift', box(1.12, 0.18, 0.045, sSeat.x, TOP_Y + 0.72, sSeat.z - 0.22, 0.14, -0.02, 0, '#ae946d', 0.05));

  // Stone brazier tucked neatly near the south-west corner out of walkways.
  bag.add('rock', stoneBlob({ detail: 2, sx: 0.22, sy: 0.15, sz: 0.22, seed: 1101, jag: 1.5, x: 16.72, y: TOP_Y + 0.08, z: 10.65, color: '#5c5d53' }));
  bag.add('rock', stoneBlob({ detail: 1, sx: 0.14, sy: 0.06, sz: 0.14, seed: 1102, jag: 1.4, x: 16.72, y: TOP_Y + 0.17, z: 10.65, color: '#2a2b27' }));

  // ---- a few extra movable-looking prop spots on the lower ledge edges ----
  bag.add('clay', clayJarGeometry(0.8).translate(18.55, LEDGE_Y + 0.02, 8.78));
  bag.add('clayDark', clayBowlGeometry(0.9, 1110).translate(18.28, LEDGE_Y + 0.06, 8.86));
  bag.add('rope', new THREE.TorusGeometry(0.22, 0.02, 5, 14).rotateX(Math.PI / 2).translate(18.7, LEDGE_Y + 0.03, 8.5));
  void rng;
}

/** Hanging lantern over the mid nook: anchored cleanly to the 2nd-floor deck underside joist (TOP_Y - 0.12). */
function buildNookHangingLantern(bag) {
  const x = 19.6;
  const z = 6.6;
  const baseY = TOP_Y - 0.96;
  bagStrut(bag, 'rope', new THREE.Vector3(x, TOP_Y - 0.12, z), new THREE.Vector3(x, baseY + 0.34, z), 0.008, '#947a4e', 3, 0.04);
  bagCyl(bag, 'drift', 0.085, 0.095, 0.022, 10, x, baseY + 0.011, z, 0, 0, 0, '#9a8360', 0.04);
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    bagStrut(
      bag,
      'bamboo',
      new THREE.Vector3(x + sx * 0.062, baseY, z + sz * 0.062),
      new THREE.Vector3(x + sx * 0.05, baseY + 0.3, z + sz * 0.05),
      0.008,
      '#a58d60',
      4,
      0.04
    );
  }
  bagCyl(bag, 'drift', 0.068, 0.058, 0.02, 10, x, baseY + 0.31, z, 0, 0, 0, '#9a8360', 0.04);
  const handle = new THREE.TorusGeometry(0.045, 0.007, 4, 10);
  attachColor(handle, '#967c50', 0.04);
  handle.rotateX(Math.PI / 2);
  handle.translate(x, baseY + 0.345, z);
  bag.add('rope', handle);
  const shell = new THREE.CylinderGeometry(0.052, 0.06, 0.22, 10, 1, true);
  attachColor(shell, '#e6c898', 0.02);
  shell.translate(x, baseY + 0.16, z);
  bag.add('lanternShell', shell);
  bagCyl(bag, 'candle', 0.026, 0.03, 0.075, 8, x, baseY + 0.062, z, 0, 0, 0, '#e0caa0', 0.02);
  bagCyl(bag, 'candle', 0.004, 0.004, 0.018, 4, x, baseY + 0.108, z, 0, 0, 0, '#3d332a', 0.02);
  return new THREE.Vector3(x, baseY + 0.12, z);
}


function buildStoolProp(materials, seed, name) {
  const group = new THREE.Group();
  group.name = name;
  group.userData = { kind: 'stool', movable: true };
  const rng = rngFor(seed);
  const geos = [];
  geos.push(cylinder(0.21, 0.19, 0.05, 12, 0, 0.43, 0, 0, 0.04, 0, '#b29872', 0.05));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.4;
    geos.push(
      cylinder(
        0.022,
        0.03,
        0.42,
        5,
        Math.cos(a) * 0.13,
        0.21,
        Math.sin(a) * 0.13,
        Math.sin(a) * 0.07,
        0,
        -Math.cos(a) * 0.07,
        '#9b8158',
        0.05
      )
    );
  }
  const woodMesh = propMesh(geos, materials.drift, name + '-wood');
  if (woodMesh) group.add(woodMesh);
  const ropeGeos = [];
  for (let i = 0; i < 4; i++) {
    const tor = new THREE.TorusGeometry(0.2 - i * 0.012, 0.01, 4, 14);
    attachColor(tor, '#9a8359', 0.05);
    tor.rotateX(Math.PI / 2);
    tor.translate(0, 0.44 + i * 0.012, 0);
    ropeGeos.push(tor);
  }
  const ropeMesh = propMesh(ropeGeos, materials.rope, name + '-rope');
  if (ropeMesh) group.add(ropeMesh);
  group.rotation.y = rng() * TAU;
  return group;
}

/** A woven basket prop with a few gourds inside. */
function buildBasketProp(materials, seed, name, scale = 1) {
  const group = new THREE.Group();
  group.name = name;
  group.userData = { kind: 'basket', movable: true };
  const basket = new THREE.Mesh(basketGeometry(scale, seed), materials.weave);
  basket.castShadow = true;
  basket.receiveShadow = true;
  group.add(basket);
  const fillGeos = [];
  for (let i = 0; i < 2; i++) {
    const c = coconutGeometry(0.9, seed + i * 3);
    c.translate((i - 0.5) * 0.09, 0.1 * scale, (i - 0.5) * 0.06);
    fillGeos.push(c);
  }
  const fill = propMesh(fillGeos, materials.drift, name + '-fill');
  if (fill) group.add(fill);
  return group;
}

/** A small carried clay-and-bamboo lantern (root can make it interactive). */
function buildHandLantern(materials, rng, name) {
  const group = new THREE.Group();
  group.name = name;
  group.userData = { kind: 'lantern', movable: true, lit: true };
  const statics = [];
  statics.push(cylinder(0.07, 0.078, 0.02, 10, 0, 0.01, 0, 0, 0, 0, '#9a8360', 0.05));
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    statics.push(cylinder(0.007, 0.007, 0.24, 4, sx * 0.05, 0.14, sz * 0.05, 0, 0, 0, '#a58d60', 0.04));
  }
  statics.push(cylinder(0.062, 0.052, 0.02, 10, 0, 0.27, 0, 0, 0, 0, '#9a8360', 0.05));
  const handle = new THREE.TorusGeometry(0.045, 0.008, 4, 10);
  attachColor(handle, '#967c50', 0.04);
  handle.rotateX(Math.PI / 2);
  handle.translate(0, 0.29, 0);
  statics.push(handle);
  const frame = propMesh(statics, materials.drift, name + '-frame');
  if (frame) group.add(frame);
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.064, 0.2, 10, 1, true), materials.lanternShell);
  shell.position.y = 0.14;
  shell.castShadow = false;
  group.add(shell);
  const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.06, 8), materials.candle);
  wax.position.y = 0.08;
  wax.castShadow = false;
  group.add(wax);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.07, 6), materials.ember);
  flame.position.y = 0.13;
  flame.castShadow = false;
  group.add(flame);
  const haloMat = materials.lanternGlow.clone();
  haloMat.opacity = 0.18;
  const halo = new THREE.Sprite(haloMat);
  halo.scale.setScalar(0.32);
  halo.position.y = 0.13;
  group.add(halo);
  group.userData.flame = flame;
  group.userData.halo = halo;
  group.userData.phase = rng() * TAU;
  return group;
}

/** Nook shell chime hanging cleanly beneath the 2nd-floor timber deck edge. */
function buildNookChime(materials, rng) {
  const group = new THREE.Group();
  group.name = 'refuge-chime-nook';
  group.userData = { kind: 'chime' };
  group.position.set(20.68, TOP_Y - 0.14, 7.58);
  const bambooParts = [];
  const shellParts = [];
  const ring = new THREE.TorusGeometry(0.07, 0.009, 3, 9);
  attachColor(ring, '#967a4e', 0.04);
  ring.rotateX(Math.PI / 2);
  bambooParts.push(ring);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4;
    const ox = Math.cos(a) * 0.06;
    const oz = Math.sin(a) * 0.06;
    const len = 0.38 + i * 0.1;
    bambooParts.push(strut(new THREE.Vector3(ox, 0, oz), new THREE.Vector3(ox, -len, oz), 0.006, '#8f7a4e', 3, 0.04));
    const tube = new THREE.CylinderGeometry(0.015, 0.017, 0.16 + i * 0.02, 6, 1, true);
    attachColor(tube, i % 2 ? '#a89262' : '#958154', 0.05);
    tube.translate(ox, -0.22 - i * 0.03, oz);
    bambooParts.push(tube);
    const sh = shellGeometry(0.72 - i * 0.08, 1200 + i);
    sh.rotateX(1.2);
    sh.translate(ox, -len - 0.02, oz);
    shellParts.push(sh);
  }
  const bambooMesh = propMesh(bambooParts, materials.bamboo, 'refuge-chime-nook-bamboo');
  if (bambooMesh) group.add(bambooMesh);
  const shellMesh = propMesh(shellParts, materials.shell, 'refuge-chime-nook-shells');
  if (shellMesh) group.add(shellMesh);
  group.userData.phase = rng() * TAU;
  return group;
}

/** Fish and herbs hanging from the top-terrace drying rack. */
function buildDryingHangings(materials, rng) {
  const group = new THREE.Group();
  group.name = 'refuge-drying-hangings';
  group.userData = { kind: 'drying' };
  group.position.set(18.82, TOP_Y + 1.4, 8.55);
  const ropeGeos = [];
  const fishGeos = [];
  const leafGeos = [];
  for (let i = 0; i < 3; i++) {
    const ox = -0.62 + i * 0.56;
    const len = 0.24 + (i % 2) * 0.1;
    ropeGeos.push(strut(new THREE.Vector3(ox, 0, 0), new THREE.Vector3(ox, -len, 0), 0.006, '#947a4e', 3, 0.04));
    if (i === 1) {
      const fish = fishGeometry(0.85);
      fish.translate(ox, -len - 0.22, 0);
      fishGeos.push(fish);
    } else {
      // herb bundle: stems and a few leaf blades
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * TAU + i;
        const tip = new THREE.Vector3(ox + Math.cos(a) * 0.08, -len - 0.3 - rng() * 0.08, Math.sin(a) * 0.08);
        ropeGeos.push(strut(new THREE.Vector3(ox, -len, 0), tip, 0.005, '#8d8248', 3, 0.04));
        const leaf = new THREE.BufferGeometry();
        const w = 0.03;
        leaf.setAttribute('position', new THREE.Float32BufferAttribute([tip.x - w, tip.y, tip.z, tip.x + 0.06, tip.y - 0.08, tip.z + 0.03, tip.x + w, tip.y, tip.z], 3));
        leaf.setAttribute('uv', new THREE.Float32BufferAttribute([0.08, 0.1, 0.9, 0.6, 0.1, 0.9], 2));
        leaf.computeVertexNormals();
        leafGeos.push(leaf);
      }
    }
  }
  const ropeMesh = propMesh(ropeGeos, materials.rope, 'refuge-drying-strings');
  if (ropeMesh) group.add(ropeMesh);
  if (fishGeos.length) {
    const fishMesh = propMesh(fishGeos, materials.fish, 'refuge-drying-fish');
    if (fishMesh) group.add(fishMesh);
  }
  if (leafGeos.length) {
    const leafMesh = propMesh(leafGeos, materials.leaf, 'refuge-drying-herbs');
    if (leafMesh) group.add(leafMesh);
  }
  group.userData.phase = rng() * TAU;
  return group;
}

/** A loose shell prop (root can make it interactive). */
function buildShellProp(materials, seed, name, scale = 1.1) {
  const group = new THREE.Group();
  group.name = name;
  group.userData = { kind: 'shell', movable: true };
  const mesh = new THREE.Mesh(shellGeometry(scale, seed), materials.shell);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.rotation.y = seed;
  group.add(mesh);
  return group;
}

/** Explicit walkable-surface data for multi-level player movement. */
function buildWalkData() {
  return {
    note:
      'World-space walk data. Each level has flat groundY rectangles; ramps interpolate groundY linearly along one axis. ' +
      'All rectangles are inclusive and already inset from edges. Player radius 0.27, standing eye height 1.64.',
    landing: { x: 15.2, z: 3.0, y: LEDGE_Y },
    bridgeApproach: { rect: { minX: 4.85, maxX: 15.4, minZ: 2.3, maxZ: 3.7 }, y: LEDGE_Y },
    levels: [
      {
        id: 'lower',
        groundY: LEDGE_Y,
        ceilingY: null,
        areas: [
          { id: 'lowerLedge', minX: 14.9, maxX: 21.6, minZ: 0.3, maxZ: 6.3 },
          { id: 'lowerWestCorridor', minX: 15.15, maxX: 18.85, minZ: 5.2, maxZ: 9.0 },
          { id: 'lowerSouthDeck', minX: 16.35, maxX: 18.75, minZ: 7.55, maxZ: 9.0 },
          { id: 'lowerSouthDeckEast', minX: 18.75, maxX: 20.5, minZ: 8.0, maxZ: 9.0 },
          { id: 'lowerSouthDeckEastTip', minX: 20.5, maxX: 21.25, minZ: 8.0, maxZ: 8.3 },
        ],
      },
      {
        id: 'shelterFloor',
        groundY: FLOOR_Y,
        ceilingY: { min: 10.0, max: 10.95, note: 'sloped thatch underside' },
        areas: [{ id: 'shelterFloor', minX: 16.3, maxX: 19.95, minZ: 0.42, maxZ: 5.75 }],
      },
      {
        id: 'mid',
        groundY: MID_Y,
        ceilingY: null,
        areas: [
          { id: 'midNook', minX: 18.8, maxX: 20.95, minZ: 6.05, maxZ: 7.85 },
          { id: 'midBalcony', minX: 20.95, maxX: 22.65, minZ: 5.6, maxZ: 7.25 },
          { id: 'midEastLink', minX: 20.95, maxX: 22.65, minZ: 7.25, maxZ: 7.95 },
        ],
      },
      {
        id: 'top',
        groundY: TOP_Y,
        ceilingY: BURLAP_CANOPY.eaveY,
        note: 'expanded boulder rain-viewing terrace with woven burlap canopy, low wood railings & twin panoramic seats',
        areas: [
          { id: 'topTerrace', minX: 16.3, maxX: 20.92, minZ: 6.08, maxZ: 9.42 },
          { id: 'topTerraceSouth', minX: 16.3, maxX: 20.05, minZ: 9.4, maxZ: 11.1 },
        ],
      },
      {
        id: 'cave',
        groundY: CAVE.floorY,
        ceilingY: { min: CAVE.ceilingY - 0.1, max: CAVE.ceilingY + 0.08, note: '2.2 m cave ceiling' },
        areas: [
          { id: 'cavePassage', minX: 21.0, maxX: 22.65, minZ: 4.55, maxZ: 5.6 },
          { id: 'caveChamber', minX: 20.7, maxX: 22.8, minZ: 2.85, maxZ: 4.55 },
        ],
      },
    ],
    ramps: [
      {
        id: 'stairsLowerToMid',
        kind: 'stairs',
        axis: 'x',
        area: { minX: 16.3, maxX: 18.85, minZ: 6.55, maxZ: 7.45 },
        from: 16.3,
        to: 18.85,
        fromY: LEDGE_Y + 0.02,
        toY: MID_Y,
        run: 2.55,
        rise: 1.58,
        steps: 14,
        clearanceY: null,
      },
      {
        id: 'stairsMidToMidLanding',
        kind: 'stairs',
        axis: 'z',
        area: { minX: 21.45, maxX: 22.2, minZ: 7.95, maxZ: 9.4 },
        from: 7.95,
        to: 9.4,
        fromY: MID_Y,
        toY: LANDING_MID_Y,
        run: 1.45,
        rise: 1.1,
        steps: 7,
        clearanceY: null,
      },
      {
        id: 'midLanding',
        kind: 'landing',
        groundY: LANDING_MID_Y,
        area: { minX: 21.45, maxX: 22.2, minZ: 9.4, maxZ: 10.2 },
      },
      {
        id: 'stairsMidLandingToTop',
        kind: 'stairs',
        axis: 'x',
        area: { minX: 20.2, maxX: 21.45, minZ: 9.4, maxZ: 10.2 },
        from: 21.45,
        to: 20.2,
        fromY: LANDING_MID_Y,
        toY: TOP_Y,
        run: 1.25,
        rise: TOP_Y - LANDING_MID_Y,
        steps: 8,
        clearance: null,
        note: 'lashed stair from the landing up into the south-east corner of the top terrace',
      },
    ],
    cave: {
      floorY: CAVE.floorY,
      ceilingY: CAVE.ceilingY,
      height: CAVE.ceilingY - CAVE.floorY,
      mouth: { minX: CAVE.mouthMinX, maxX: CAVE.mouthMaxX, z: 5.72, yMin: CAVE.floorY, yMax: CAVE.ceilingY },
      entranceFrom: 'midBalcony',
      path: 'midBalcony (z>5.6) -> cavePassage -> caveChamber',
      chamber: { minX: 20.7, maxX: 22.8, minZ: 2.85, maxZ: 4.55 },
    },
    ceilings: [
      { id: 'shelterThatch', minX: 16.25, maxX: 20.1, minZ: 0.4, maxZ: 5.75, minY: 10.0, maxY: 10.95 },
      { id: 'nookAwning', minX: 19.15, maxX: 20.85, minZ: 6.1, maxZ: 7.95, minY: 11.95, maxY: 12.7 },
      { id: 'caveCeiling', minX: 20.55, maxX: 22.95, minZ: 2.7, maxZ: 5.78, minY: CAVE.ceilingY - 0.1, maxY: CAVE.ceilingY + 0.08 },
    ],
    connections: [
      { from: 'lower', to: 'stairsLowerToMid', at: { x: 16.3, z: 7.0, y: LEDGE_Y } },
      { from: 'stairsLowerToMid', to: 'mid', at: { x: 18.85, z: 7.0, y: MID_Y } },
      { from: 'mid', to: 'cave', at: { x: 21.8, z: 5.62, y: MID_Y } },
      { from: 'mid', to: 'stairsMidToMidLanding', at: { x: 21.8, z: 7.95, y: MID_Y } },
      { from: 'stairsMidToMidLanding', to: 'midLanding', at: { x: 21.8, z: 9.4, y: LANDING_MID_Y } },
      { from: 'midLanding', to: 'stairsMidLandingToTop', at: { x: 21.45, z: 9.8, y: LANDING_MID_Y } },
      { from: 'stairsMidLandingToTop', to: 'top', at: { x: 20.2, z: 9.8, y: TOP_Y } },
    ],
    bounds: { minX: 14.9, maxX: 22.95, minZ: 0.3, maxZ: 10.85, minY: LEDGE_Y, maxY: TOP_Y },
  };
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

export const REFUGE = {
  deckY: LEDGE_Y,
  ledge: {
    minX: 14.9,
    maxX: 21.7,
    minZ: 0.3,
    maxZ: 6.3,
    surfaceY: LEDGE_Y,
  },
  landing: { x: 15.2, z: 3.0, clearMinX: 15.0, clearMaxX: 15.8, clearMinZ: 2.2, clearMaxZ: 3.8 },
  boulder: { x: BOULDER.x, z: BOULDER.z, topY: BOULDER.topY },
  shelter: { minX: 16.2, maxX: 20.2, minZ: SHELTER.minZ, maxZ: SHELTER.maxZ, floorY: SHELTER.floorY },
  bed: { x: 19.28, z: 1.52 },
  table: { x: 17.2, z: 2.42 },
  raft: { x: 12.0, z: 8.2 },
  levels: { lower: LEDGE_Y, mid: MID_Y, midLanding: LANDING_MID_Y, top: TOP_Y },
  cave: {
    minX: CAVE.minX,
    maxX: CAVE.maxX,
    minZ: CAVE.minZ,
    maxZ: CAVE.maxZ,
    floorY: CAVE.floorY,
    ceilingY: CAVE.ceilingY,
    mouthMinX: CAVE.mouthMinX,
    mouthMaxX: CAVE.mouthMaxX,
  },
  southShelf: {
    cx: SOUTH_SHELF.cx,
    cz: SOUTH_SHELF.cz,
    rx: SOUTH_SHELF.rx,
    rz: SOUTH_SHELF.rz,
    surfaceY: LEDGE_Y,
  },
};

/**
 * Build the boulder refuge.
 *
 * @param {Object} sharedMaterials materials from world/materials.js (rock, moss,
 *   rope and timber are reused when present; the rest are made locally).
 * @returns {{group: THREE.Group, update: Function, anchors: Object, lights: Object, colliders: Array}}
 */
export function createRefuge(sharedMaterials = {}, textureBundleIn = null) {
  void textureBundleIn;
  const materials = createRefugeMaterials(sharedMaterials || {});
  const rng = rngFor(0x5eaf);
  const group = new THREE.Group();
  group.name = 'boulder-refuge';

  const bag = new RefugeBag();
  buildBoulder(bag);
  buildBoulderShoulders(bag);
  buildBoulderDressing(bag);
  buildBoulderLife(bag);
  buildLedge(bag);
  buildShelterFloor(bag);
  buildShelterFrame(bag);
  buildRoof(bag, rng);
  buildWalls(bag, rng);
  const bed = buildBed(bag, rng);
  const table = buildTable(bag, rng);
  const bedCandlePos = buildBedCandle(bag, rng);
  buildHearth(bag, rng);
  buildClutter(bag, rng);
  buildSouthShelf(bag);
  buildTerraces(bag);
  buildCave(bag, materials, rng);
  buildExpandedProps(bag, rng);
  const nookLanternPos = buildNookHangingLantern(bag);
  const landingLantern = buildLandingLantern(bag, rng);
  buildTarpPatch(bag, group, materials);
  const raftCove = buildRefugeSandCoveAndStairs(bag, group, materials, rng);
  bag.build(materials, group, { cast: true, receive: true });

  // Fluttering things (kept out of the merged batch so they can move).
  const fringe = buildEaveFringe(materials, rng);
  fringe.forEach((g) => group.add(g));
  const fish = buildHangingFish(materials, rng);
  fish.forEach((g) => group.add(g));
  const herbs = buildHerbBundles(materials, rng);
  herbs.forEach((g) => group.add(g));
  const chime = buildChime(materials, rng);
  group.add(chime);
  const vines = buildVines(materials, rng);
  vines.forEach((g) => group.add(g));
  group.add(buildFerns(materials));

  // Interactive handmade props on the new levels (separate groups so the root
  // can pick them up, inspect them or move them).
  const midStool = buildStoolProp(materials, 2001, 'refuge-stool-mid');
  midStool.position.set(20.38, MID_Y + 0.015, 7.28);
  group.add(midStool);
  const topStool = buildStoolProp(materials, 2002, 'refuge-stool-top');
  topStool.position.set(17.15, TOP_Y, 10.35);
  group.add(topStool);
  const midBasket = buildBasketProp(materials, 2101, 'refuge-basket-mid', 0.9);
  midBasket.position.set(20.55, MID_Y, 6.3);
  group.add(midBasket);
  const topBasket = buildBasketProp(materials, 2102, 'refuge-basket-top', 0.85);
  topBasket.position.set(20.38, TOP_Y, 6.72);
  group.add(topBasket);
  const caveBasket = buildBasketProp(materials, 2103, 'refuge-basket-cave', 0.7);
  caveBasket.position.set(20.82, MID_Y, 4.15);
  group.add(caveBasket);
  const topLantern = buildHandLantern(materials, rng, 'refuge-lantern-top');
  topLantern.scale.setScalar(1.15);
  topLantern.position.set(17.35, TOP_Y + 0.01, 10.72);
  group.add(topLantern);
  const shellMid = buildShellProp(materials, 2201, 'refuge-shell-mid', 1.2);
  shellMid.position.set(22.55, MID_Y + 0.02, 6.9);
  group.add(shellMid);
  const shellTop = buildShellProp(materials, 2202, 'refuge-shell-top', 1.05);
  shellTop.position.set(20.42, TOP_Y + 0.02, 9.25);
  group.add(shellTop);
  const nookChime = buildNookChime(materials, rng);
  group.add(nookChime);

  // ---- Stretched woven burlap / coarse linen canopy (animated wind flutter + eave drips) ----
  const bSegX = 18;
  const bSegZ = 18;
  const bGeo = new THREE.BufferGeometry();
  const bPos = [];
  const bBaseY = [];
  const bUv = [];
  const bCol = [];
  const bIdx = [];
  const bMinX = BURLAP_CANOPY.minX - 0.08;
  const bMaxX = BURLAP_CANOPY.maxX + 0.08;
  const bMinZ = BURLAP_CANOPY.minZ - 0.10;
  const bMaxZ = BURLAP_CANOPY.maxZ + 0.10;
  const bW = bMaxX - bMinX;
  const bD = bMaxZ - bMinZ;
  const bColObj = new THREE.Color();
  for (let iz = 0; iz <= bSegZ; iz++) {
    const v = iz / bSegZ;
    const z = bMinZ + v * bD;
    for (let ix = 0; ix <= bSegX; ix++) {
      const u = ix / bSegX;
      const x = bMinX + u * bW;
      // Gentle gable pitch from center ridge (u = 0.5) down to west/east eaves + soft catenary sag
      const pitch = 1.0 - Math.abs(u - 0.5) * 2.0;
      const baseY = lerp(BURLAP_CANOPY.eaveY, BURLAP_CANOPY.ridgeY, pitch);
      const sag = Math.sin(u * Math.PI * 2.0) ** 2 * Math.sin(v * Math.PI) * 0.095 + Math.sin(v * Math.PI) * 0.035;
      const edgeLip = (u === 0 || u === 1 || v === 0 || v === 1) ? -0.045 : 0;
      const y = baseY - sag + edgeLip;
      bPos.push(x, y, z);
      bBaseY.push(y);
      bUv.push(u * 4.4, v * 4.4);
      // Warm golden dry center fading subtly to rain-darkened damp burlap borders
      const edgeDist = Math.min(u, 1 - u, v, 1 - v);
      const dryCenter = clamp(edgeDist / 0.18, 0, 1);
      bColObj.set('#d5c09a').lerp(new THREE.Color('#8e7a5a'), 1 - dryCenter * 0.78);
      bCol.push(bColObj.r, bColObj.g, bColObj.b);
    }
  }
  const bStride = bSegX + 1;
  for (let iz = 0; iz < bSegZ; iz++) {
    for (let ix = 0; ix < bSegX; ix++) {
      const a = iz * bStride + ix;
      const b = a + bStride;
      bIdx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  bGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
  bGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bUv, 2));
  bGeo.setAttribute('color', new THREE.Float32BufferAttribute(bCol, 3));
  bGeo.setIndex(bIdx);
  bGeo.computeVertexNormals();
  const burlapMesh = new THREE.Mesh(bGeo, materials.burlap);
  burlapMesh.name = 'burlap-canopy-cloth';
  burlapMesh.castShadow = true;
  burlapMesh.receiveShadow = true;
  group.add(burlapMesh);

  // Warm brass storm lantern resting on the small driftwood tea table under the burlap canopy
  const burlapLanternMesh = buildLantern(
    { brass: sharedMaterials.brass || materials.drift, lampGlass: sharedMaterials.lampGlass || materials.candle, ember: sharedMaterials.ember || materials.flame },
    0.84,
    textureBundleIn?.softGlowMap || getRefugeTextures().glowMap
  );
  burlapLanternMesh.position.set(BURLAP_CANOPY.lamp.x, TOP_Y + 0.56 + 0.14, BURLAP_CANOPY.lamp.z);
  group.add(burlapLanternMesh);

  const burlapTableLight = new THREE.PointLight('#ffba72', 7.2, 11.8, 1.72);
  burlapTableLight.position.set(BURLAP_CANOPY.lamp.x, BURLAP_CANOPY.lamp.y + 0.12, BURLAP_CANOPY.lamp.z);
  burlapTableLight.name = 'burlap-table-light';
  group.add(burlapTableLight);

  // Warm upward bounce illuminating the coarse woven burlap underside & nearby wet giant boulder
  const burlapCanopyGlow = new THREE.PointLight('#ffb062', 4.4, 9.5, 1.6);
  burlapCanopyGlow.position.set(BURLAP_CANOPY.table.x + 0.25, TOP_Y + 2.02, BURLAP_CANOPY.table.z - 0.55);
  burlapCanopyGlow.name = 'burlap-canopy-glow';
  group.add(burlapCanopyGlow);

  // Gentle rising steam from the warm clay teapot/teacup on the small table
  const burlapTeaSteam = new Steam(
    new THREE.Vector3(BURLAP_CANOPY.table.x - 0.22, TOP_Y + 0.68, BURLAP_CANOPY.table.z - 0.06),
    14,
    { color: '#cfc4b2', scale: 0.72 }
  );
  group.add(burlapTeaSteam.object);

  // Rain drips falling off the woven burlap canopy eaves onto the wet giant boulder & deck edges
  const burlapDripOrigins = [];
  const bdRng = rngFor(0x9b12);
  for (let i = 0; i < 18; i++) {
    const t = i / 17;
    burlapDripOrigins.push(new THREE.Vector3(bMinX - 0.02, BURLAP_CANOPY.eaveY - 0.06, lerp(bMinZ + 0.1, bMaxZ - 0.1, t) + randRange(bdRng, -0.05, 0.05)));
    burlapDripOrigins.push(new THREE.Vector3(bMaxX + 0.02, BURLAP_CANOPY.eaveY - 0.06, lerp(bMinZ + 0.1, bMaxZ - 0.1, t) + randRange(bdRng, -0.05, 0.05)));
  }
  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    const x = lerp(bMinX + 0.15, bMaxX - 0.15, t);
    const py = lerp(BURLAP_CANOPY.eaveY, BURLAP_CANOPY.ridgeY, 1 - Math.abs(t - 0.5) * 2) - 0.06;
    burlapDripOrigins.push(new THREE.Vector3(x, py, bMaxZ + 0.04));
    burlapDripOrigins.push(new THREE.Vector3(x, py, bMinZ - 0.04));
  }
  const burlapEaveDrips = new DripCurtain(burlapDripOrigins, {
    color: '#c6dce6',
    intensity: 1.05,
  });
  group.add(burlapEaveDrips.object);

  // Glistening Cave-Mouth Stone-Arch Lintel Drip Curtain (clearly visible pouring off the rocky arch in P09!)
  const caveArchDripOrigins = [];
  const caRng = rngFor(0x7c41);
  for (let i = 0; i < 46; i++) {
    const t = i / 45;
    const x = lerp(20.88, 22.74, t) + randRange(caRng, -0.04, 0.04);
    const archCurve = Math.sin(t * Math.PI);
    const y = lerp(11.18, 11.62, archCurve) + randRange(caRng, -0.05, 0.05);
    const z = 5.96 + randRange(caRng, 0.0, 0.18);
    caveArchDripOrigins.push(new THREE.Vector3(x, y, z));
  }
  const caveArchDrips = new DripCurtain(caveArchDripOrigins, {
    color: '#dcecf4',
    intensity: 1.65,
  });
  group.add(caveArchDrips.object);

  // Warm weathered storm lantern mounted neatly atop the east cave-balcony windbreak post (22.65, MID_Y+1.08, 7.15)
  // — softly warms the rain-slick balcony planks and backlights pouring storm rain right outside the cave mouth!
  const caveBalconyLantern = buildLantern(
    { brass: sharedMaterials.brass || materials.drift, lampGlass: sharedMaterials.lampGlass || materials.candle, ember: sharedMaterials.ember || materials.flame },
    0.76,
    textureBundleIn?.softGlowMap || getRefugeTextures().glowMap
  );
  caveBalconyLantern.position.set(22.58, MID_Y + 1.16, 7.15);
  group.add(caveBalconyLantern);
  const caveBalconyLight = new THREE.PointLight('#ffb166', 4.6, 10.5, 1.62);
  caveBalconyLight.position.set(22.46, MID_Y + 1.24, 7.18);
  caveBalconyLight.name = 'refuge-cave-balcony-light';
  group.add(caveBalconyLight);

  // Warm wayfinding candle lantern at the widened banana-leaf shelter stair entry
  const stairGuideCandle = createFlame(materials, new THREE.Vector3(16.18, LEDGE_Y + 0.96, 6.26), rng, {
    scale: 0.72,
    color: '#ffb268',
    intensity: 2.8,
    distance: 5.5,
  });
  group.add(stairGuideCandle.group);

  // Hand-lashed covered fishing raft moored to the reef boulder in the fine-sand cove.
  const raft = buildRaft(materials, rng);
  group.add(raft.group);

  // Candle lantern on the table: the hero warm light on this side of the bay.
  const candle = createFlame(materials, new THREE.Vector3(table.lantern.x, table.lantern.y, table.lantern.z), rng, {
    scale: 1.0,
    color: '#ffb066',
    intensity: 4.2,
    distance: 6.4,
  });
  group.add(candle.group);

  // Second, smaller clay candle by the bed.
  const bedCandle = createFlame(materials, new THREE.Vector3(bedCandlePos.x, bedCandlePos.y, bedCandlePos.z), rng, {
    scale: 0.7,
    color: '#ff9a4e',
    intensity: 1.8,
    distance: 3.6,
  });
  group.add(bedCandle.group);

  // A small candle lantern on the post beside the bridge landing, so the last
  // few metres of the crossing have a warm mark to aim at.
  const entryCandle = createFlame(materials, new THREE.Vector3(landingLantern.x, landingLantern.y, landingLantern.z), rng, {
    scale: 0.8,
    color: '#ffab5e',
    intensity: 2.8,
    distance: 4.8,
  });
  entryCandle.light.name = 'refuge-entry-light';
  group.add(entryCandle.group);

  // Hanging lantern over the mid nook (statics were merged with the deck).
  const nookLantern = createFlame(materials, nookLanternPos, rng, {
    scale: 0.78,
    color: '#ffb268',
    intensity: 2.6,
    distance: 4.6,
  });
  nookLantern.light.name = 'refuge-nook-light';
  group.add(nookLantern.group);

  // Low warm candle inside the cave.
  const caveCandle = createFlame(materials, new THREE.Vector3(22.55, MID_Y + 0.45, 3.3), rng, {
    scale: 0.6,
    color: '#ff9c4c',
    intensity: 2.6,
    distance: 3.9,
  });
  caveCandle.light.name = 'refuge-cave-light';
  group.add(caveCandle.group);

  // The fire pit's glow (no light of its own, the candles carry the light).
  const fireGlowMat = materials.fireGlow.clone();
  const fireGlow = new THREE.Sprite(fireGlowMat);
  fireGlow.position.set(18.0, SHELTER.floorY + 0.42, 4.55);
  fireGlow.scale.setScalar(1.6);
  group.add(fireGlow);

  // Lush coastal flora growing organically out of the refuge boulder crevices, rocky shelves & cove cliffs:
  // Multi-color wildflowers (ivory, lavender, golden gorse, coral poppy, alpine bluebell), shrubs & cliff grass!
  const refugeFlora = buildRefugeBotanicalFlora(group);

  // -------------------------------------------------------------------------
  // Animation
  // -------------------------------------------------------------------------
  let clock = 0;
  const fringeCount = fringe.length;
  const fishCount = fish.length;
  const herbCount = herbs.length;
  const vineCount = vines.length;
  const raftBaseY = raft.baseY;
  // 4-Pontoon Archimedes Rigid-Body Buoyancy Solver state (Unreal BuoyancyComponent / Unity Crest style)
  // Pontoons sit at the 4 corners of the 15-log buoyancy raft; equilibrium = 50% round-log immersion!
  const RAFT_PONTOONS = [
    { lx: -1.25, lz: -1.70 },
    { lx:  1.25, lz: -1.70 },
    { lx: -1.25, lz:  1.70 },
    { lx:  1.25, lz:  1.70 },
  ];
  const raftCenterX = REFUGE_RAFT_COVE.raft.x;
  const raftCenterZ = REFUGE_RAFT_COVE.raft.z;
  let raftHeaveY = raftBaseY + 0.08;
  let raftVy = 0;
  let raftRoll = 0;
  let raftVRoll = 0;
  let raftPitch = 0;
  let raftVPitch = 0;
  let raftWaterInit = false;
  const prevPontoonWater = [0.08, 0.08, 0.08, 0.08];
  let lastRaftAccelY = 0;
  let lastAvgWaterY = 0.08;
  let lastAvgSubmersion = 0.5;

  const update = (dt, { time, wind = 0.7, rain = 0.8, flash = 0, sampleWater = null } = {}) => {
    clock += dt;
    const t = time == null ? clock : time;
    const windAmt = clamp(wind, 0, 1.6);
    const flashAmt = clamp(flash, 0, 1);

    // Candles: slow breathing plus a fast tiny flutter, never a strobe.
    for (const c of [candle, bedCandle, entryCandle, nookLantern, caveCandle, stairGuideCandle]) {
      const p = c.phase;
      const fl = 0.86 + Math.sin(t * 8.3 + p) * 0.07 + Math.sin(t * 19.7 + p * 1.7) * 0.035 + Math.sin(t * 3.1 + p) * 0.02;
      c.flame.scale.set(1 + fl * 0.16, 0.82 + fl * 0.32, 1 + fl * 0.16);
      c.flame.rotation.y = Math.sin(t * 2.2 + p) * 0.4;
      c.light.intensity = c.baseIntensity * (0.86 + fl * 0.18) * (1 - rain * 0.08);
      c.halo.material.opacity = (0.2 + fl * 0.08) * (1 + flashAmt * 0.1);
    }

    // Woven burlap canopy subtle wind-breathing & raindrop ripple + warm table lantern flicker
    const bFl = 0.92 + Math.sin(t * 7.8) * 0.04 + Math.sin(t * 16.3 + 0.9) * 0.025;
    burlapTableLight.intensity = 7.4 * bFl;
    burlapCanopyGlow.intensity = 4.6 * bFl;
    if (burlapLanternMesh.userData?.flame) {
      burlapLanternMesh.userData.flame.scale.setScalar(0.82 + Math.sin(t * 8.6 + 0.5) * 0.12);
    }
    const bPosAttr = bGeo.attributes.position;
    for (let iz = 0; iz <= bSegZ; iz++) {
      const v = iz / bSegZ;
      const envZ = Math.sin(v * Math.PI);
      for (let ix = 0; ix <= bSegX; ix++) {
        const u = ix / bSegX;
        const envX = Math.sin(u * Math.PI * 2.0) ** 2;
        const idx = iz * bStride + ix;
        const breath =
          (Math.sin(t * 2.1 + u * 5.2 + v * 3.7) * 0.022 +
            Math.sin(t * 4.8 - u * 8.1 + v * 6.4) * 0.008) *
          (0.35 + windAmt * 0.75) *
          envZ *
          (0.25 + 0.75 * envX);
        bPosAttr.setY(idx, bBaseY[idx] + breath);
      }
    }
    bPosAttr.needsUpdate = true;
    burlapTeaSteam.update(dt);
    burlapEaveDrips.update(dt, (0.75 + windAmt * 0.45) * rain);
    caveArchDrips.update(dt, (0.95 + windAmt * 0.55) * rain);
    caveBalconyLight.intensity = 4.6 * (0.92 + Math.sin(t * 7.4 + 1.2) * 0.05 + Math.sin(t * 15.8) * 0.025);
    if (caveBalconyLantern.userData?.flame) {
      caveBalconyLantern.userData.flame.scale.setScalar(0.82 + Math.sin(t * 8.4 + 0.9) * 0.12);
    }

    // Eave leaf fringe.
    for (let i = 0; i < fringeCount; i++) {
      const g = fringe[i];
      const p = g.userData.phase;
      g.rotation.x = Math.sin(t * 2.4 + p) * 0.026 * windAmt;
      g.rotation.z = Math.sin(t * 3.3 + p * 1.4) * 0.018 * windAmt + windAmt * 0.01;
    }

    // Swaying fish, herbs, chime and vines.
    for (let i = 0; i < fishCount; i++) {
      const g = fish[i];
      const p = g.userData.phase;
      g.rotation.z = Math.sin(t * 1.15 + p) * 0.12 * windAmt;
      g.rotation.x = Math.cos(t * 0.9 + p) * 0.07 * windAmt;
    }
    for (let i = 0; i < herbCount; i++) {
      const g = herbs[i];
      const p = g.userData.phase;
      g.rotation.z = Math.sin(t * 1.3 + p) * 0.045 * windAmt;
      g.rotation.x = Math.cos(t * 1.05 + p * 1.4) * 0.03 * windAmt;
    }
    chime.rotation.z = Math.sin(t * 1.7 + chime.userData.phase) * 0.07 * windAmt;
    chime.rotation.x = Math.sin(t * 1.2 + chime.userData.phase * 1.3) * 0.04 * windAmt;
    // Nook shell chime.
    nookChime.rotation.z = Math.sin(t * 1.62 + nookChime.userData.phase) * 0.07 * windAmt;
    nookChime.rotation.x = Math.sin(t * 1.13 + nookChime.userData.phase * 1.4) * 0.04 * windAmt;
    // The unlit carried lantern on the top terrace still breathes.
    const tl = topLantern.userData;
    const tfl = 0.84 + Math.sin(t * 9.1 + tl.phase) * 0.1;
    if (tl.flame) tl.flame.scale.setScalar(0.8 + tfl * 0.2);
    if (tl.halo) tl.halo.material.opacity = 0.12 + tfl * 0.05;
    for (let i = 0; i < vineCount; i++) {
      const g = vines[i];
      const p = g.userData.phase;
      g.rotation.z = Math.sin(t * 0.72 + p) * 0.018 * windAmt;
      g.rotation.x = Math.cos(t * 0.55 + p * 1.2) * 0.014 * windAmt;
    }

    // 4-Pontoon Archimedes Rigid-Body Buoyancy + Gravity + Hydrodynamic Drag (Semi-Implicit Euler, 4 sub-steps):
    // - Submerged > 50% of round log draft -> strong upward Archimedes acceleration (> 1g -> rapid lift!)
    // - Submerged < 50% as wave trough/tide drops -> real downward gravity (-9.81 m/s^2) settles the boat naturally!
    // - Differential corner forces generate authentic pitch & roll torques in exact sync with the rendered waves!
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    const curWater = [0.08, 0.08, 0.08, 0.08];
    let avgW = 0;
    for (let i = 0; i < 4; i++) {
      const p = RAFT_PONTOONS[i];
      const wx = raftCenterX + p.lx;
      const wz = raftCenterZ + p.lz;
      const wh = sampleWater ? sampleWater(wx, wz) : 0.08;
      curWater[i] = Number.isFinite(wh) ? wh : 0.08;
      avgW += curWater[i] * 0.25;
    }
    lastAvgWaterY = avgW;

    if (!raftWaterInit) {
      // Snap cleanly to initial static waterline equilibrium (50% log immersion: log center local -0.02 at avgW)
      raftHeaveY = avgW + 0.02;
      raftVy = 0;
      raftRoll = 0;
      raftVRoll = 0;
      raftPitch = 0;
      raftVPitch = 0;
      for (let i = 0; i < 4; i++) prevPontoonWater[i] = curWater[i];
      raftWaterInit = true;
    }

    const waterVel = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      waterVel[i] = clamp((curWater[i] - prevPontoonWater[i]) / clampedDt, -2.5, 2.5);
    }

    const G = 9.81;              // real gravitational acceleration (m/s^2)
    const LOG_BOTTOM_LOCAL = -0.125; // bottom of the 15 round buoyancy logs (55% lower logs immersed, upper 45% always visible!)
    const DRAFT_HEIGHT = 0.24;   // full diameter of the round log bundle (50% = 0.12 m equilibrium draft!)
    const I_ROLL = 1.65;         // roll moment of inertia (normalized to mass = 1)
    const I_PITCH = 2.45;        // pitch moment of inertia
    const SUB_STEPS = 4;
    const subDt = clampedDt / SUB_STEPS;

    let finalAy = 0;
    let finalSub = 0.5;
    for (let step = 0; step < SUB_STEPS; step++) {
      const frac = (step + 1) / SUB_STEPS;
      let totalFy = 0;
      let torqueRoll = 0;
      let torquePitch = 0;
      let subSum = 0;

      for (let i = 0; i < 4; i++) {
        const p = RAFT_PONTOONS[i];
        const wH = prevPontoonWater[i] + (curWater[i] - prevPontoonWater[i]) * frac;
        // Pontoon bottom world Y accounting for live boat heave + pitch + roll
        const pBottomY = raftHeaveY + LOG_BOTTOM_LOCAL + p.lz * raftPitch - p.lx * raftRoll;
        const pVelY = raftVy + p.lz * raftVPitch - p.lx * raftVRoll;
        const depth = wH - pBottomY;
        const subRatio = depth <= 0 ? 0 : depth / DRAFT_HEIGHT;
        subSum += subRatio * 0.25;

        // Archimedes upward buoyancy force:
        //   subRatio = 0.0 -> 0 (pure -9.81 m/s^2 gravity fall!)
        //   subRatio = 0.5 -> G/4 per pontoon (exact equilibrium: half of round logs immersed!)
        //   subRatio > 0.5 -> brisk upward buoyancy acceleration lifts boat promptly onto crests!
        let fBuoy = 0;
        if (subRatio > 0) {
          const factor = subRatio <= 0.5 ? subRatio * 2.0 : 1.0 + (subRatio - 0.5) * 3.2;
          fBuoy = (G * 0.25) * Math.min(6.5, factor);
        }

        // Hydrodynamic drag (linear + quadratic water resistance scaled by submerged contact)
        const vRel = pVelY - waterVel[i] * 0.50;
        const dragContact = clamp(subRatio, 0, 1.35);
        const fDrag = -dragContact * (3.2 * vRel + 1.6 * vRel * Math.abs(vRel)) * 0.25;

        const fNet = fBuoy + fDrag;
        totalFy += fNet;
        torqueRoll += -p.lx * fNet;
        torquePitch += p.lz * fNet;
      }

      // Semi-implicit Symplectic Euler integration: F_buoy + F_drag - m*g = m*a_y
      finalAy = totalFy - G;
      finalSub = subSum;
      raftVy += finalAy * subDt;
      raftHeaveY += raftVy * subDt;

      // Angular integration with water rotational damping & gentle comfort clamp
      const aRoll = torqueRoll / I_ROLL - 4.4 * raftVRoll;
      const aPitch = torquePitch / I_PITCH - 4.4 * raftVPitch;
      raftVRoll += aRoll * subDt;
      raftVPitch += aPitch * subDt;
      raftRoll = clamp(raftRoll + raftVRoll * subDt, -0.068, 0.068);
      raftPitch = clamp(raftPitch + raftVPitch * subDt, -0.058, 0.058);
    }

    for (let i = 0; i < 4; i++) prevPontoonWater[i] = curWater[i];
    lastRaftAccelY = finalAy;
    lastAvgSubmersion = finalSub;

    raft.group.position.y = raftHeaveY;
    raft.group.rotation.z = raftRoll;
    raft.group.rotation.x = raftPitch;
    if (raft.lanternPivot) {
      raft.lanternPivot.rotation.z = -raftRoll * 0.75 + Math.sin(t * 1.35 + 0.4) * (0.032 + 0.02 * windAmt);
      raft.lanternPivot.rotation.x = -raftPitch * 0.75 + Math.cos(t * 1.12 + 1.2) * (0.024 + 0.014 * windAmt);
    }
    const rFl = 0.92 + Math.sin(t * 8.1 + 0.4) * 0.045 + Math.sin(t * 17.4 + 1.1) * 0.025;
    if (raft.raftLight) raft.raftLight.intensity = 9.6 * rFl;
    if (raft.raftCanopyGlow) raft.raftCanopyGlow.intensity = 5.2 * rFl;
    if (raft.raftLantern?.userData?.flame) {
      raft.raftLantern.userData.flame.scale.setScalar(0.84 + Math.sin(t * 9.2 + 0.6) * 0.12);
    }
    if (raftCove?.shoreLight) raftCove.shoreLight.intensity = 8.4 * rFl;
    if (raftCove?.stairMidLight) raftCove.stairMidLight.intensity = 4.6 * rFl;
    if (raft.canopy) {
      const { geo: cGeo, baseY: cBaseY, flutterMask, segX: cSegX, segZ: cSegZ, stride: cStride } = raft.canopy;
      const cPosAttr = cGeo.attributes.position;
      for (let iz = 0; iz <= cSegZ; iz++) {
        const v = iz / cSegZ;
        for (let ix = 0; ix <= cSegX; ix++) {
          const u = ix / cSegX;
          const idx = iz * cStride + ix;
          const mask = flutterMask ? flutterMask[idx] : 1;
          const breath =
            (Math.sin(t * 2.5 + u * 6.4 + v * 4.5) * 0.011 +
              Math.sin(t * 5.3 - u * 9.2 + v * 7.1) * 0.0045) *
            (0.35 + windAmt * 0.70) *
            mask;
          cPosAttr.setY(idx, cBaseY[idx] + breath);
        }
      }
      cPosAttr.needsUpdate = true;
    }
    raft.raftEaveDrips?.update(dt, (0.78 + windAmt * 0.42) * rain);

    // Fire embers.
    fireGlow.material.opacity = (0.15 + Math.sin(t * 7.7) * 0.03 + Math.sin(t * 13.1 + 0.7) * 0.02) * (1 - rain * 0.2) + flashAmt * 0.04;
    refugeFlora?.update(t, windAmt);
  };

  const anchors = {
    center: new THREE.Vector3(18.4, LEDGE_Y, 3.05),
    bed: new THREE.Vector3(bed.x, bed.top, bed.z),
    candle: new THREE.Vector3(table.lantern.x, table.lantern.y, table.lantern.z),
    raft: new THREE.Vector3(REFUGE_RAFT_COVE.raft.x, raftBaseY, REFUGE_RAFT_COVE.raft.z),
    raftLamp: new THREE.Vector3(REFUGE_RAFT_COVE.raft.lamp.x, REFUGE_RAFT_COVE.raft.lamp.y, REFUGE_RAFT_COVE.raft.lamp.z),
    refugeShoreLamp: new THREE.Vector3(REFUGE_RAFT_COVE.shoreLamp.x, REFUGE_RAFT_COVE.shoreLamp.y, REFUGE_RAFT_COVE.shoreLamp.z),
    landing: new THREE.Vector3(15.2, LEDGE_Y, 3.0),
    // New levels.
    midCenter: new THREE.Vector3(19.9, MID_Y, 6.9),
    topCenter: new THREE.Vector3(18.9, TOP_Y, 9.3),
    caveCenter: new THREE.Vector3(21.8, MID_Y, 3.8),
    caveMouth: new THREE.Vector3(21.8, MID_Y + 0.1, 5.72),
    // Interactive / movable handmade props (all moved to walk-rect edges).
    midStool: new THREE.Vector3(20.62, MID_Y, 7.62),
    midTable: new THREE.Vector3(19.9, MID_Y + 0.46, 6.36),
    midBasket: new THREE.Vector3(20.55, MID_Y, 6.3),
    nookLantern: nookLanternPos.clone(),
    shellChime: new THREE.Vector3(20.75, MID_Y + 2.2, 7.65),
    topStool: new THREE.Vector3(17.15, TOP_Y, 10.35),
    topBasket: new THREE.Vector3(20.38, TOP_Y, 6.72),
    topLantern: new THREE.Vector3(17.35, TOP_Y + 0.16, 10.72),
    burlapLamp: new THREE.Vector3(BURLAP_CANOPY.lamp.x, BURLAP_CANOPY.lamp.y, BURLAP_CANOPY.lamp.z),
    burlapTable: new THREE.Vector3(BURLAP_CANOPY.table.x, TOP_Y + 0.56, BURLAP_CANOPY.table.z),
    shellMid: new THREE.Vector3(22.55, MID_Y + 0.06, 6.9),
    shellTop: new THREE.Vector3(20.42, TOP_Y + 0.06, 9.25),
    caveCandle: new THREE.Vector3(22.55, MID_Y + 0.45, 3.3),
    caveSeat: new THREE.Vector3(21.15, MID_Y + 0.24, 3.15),
    caveBasket: new THREE.Vector3(20.82, MID_Y, 4.15),
  };

  // Colliders: only the boulder, real furniture and the cave ceiling remain.
  // Decorative posts, rails and pots no longer catch the player.
  const LB = { minY: LEDGE_Y - 0.2, maxY: MID_Y - 0.07 };
  const colliders = [
    { minX: 20.1, maxX: 23.4, minZ: 0.3, maxZ: 5.75, minY: 7.55, maxY: MID_Y - 0.07, tag: 'boulder' },
    { minX: 18.6, maxX: 19.98, minZ: 0.52, maxZ: 2.54, minY: LEDGE_Y - 0.2, maxY: LEDGE_Y + 0.58, jumpable: true, tag: 'bed' },
    { minX: 16.68, maxX: 17.74, minZ: 1.98, maxZ: 2.86, minY: LEDGE_Y - 0.2, maxY: LEDGE_Y + 0.66, jumpable: true, tag: 'table' },
    { minX: 17.34, maxX: 18.66, minZ: 3.92, maxZ: 5.18, minY: LEDGE_Y - 0.2, maxY: LEDGE_Y + 0.48, jumpable: true, tag: 'hearth' },
    { minX: 19.5, maxX: 20.3, minZ: 6.1, maxZ: 6.64, minY: MID_Y - 0.05, maxY: MID_Y + 0.55, jumpable: true, tag: 'nookTable' },
    { minX: 22.2, maxX: 22.86, minZ: 3.0, maxZ: 3.62, minY: CAVE.floorY - 0.05, maxY: CAVE.floorY + 0.45, jumpable: true, tag: 'caveShelf' },
    { minX: 20.55, maxX: 23.0, minZ: 2.62, maxZ: 5.84, minY: CAVE.ceilingY - 0.05, maxY: CAVE.ceilingY + 0.35, tag: 'caveCeiling' },
    // Small driftwood tea table under the burlap canopy (leave plenty of walking space around all 4 sides)
    {
      minX: BURLAP_CANOPY.table.x - 0.46,
      maxX: BURLAP_CANOPY.table.x + 0.46,
      minZ: BURLAP_CANOPY.table.z - 0.38,
      maxZ: BURLAP_CANOPY.table.z + 0.38,
      minY: TOP_Y - 0.05,
      maxY: TOP_Y + 0.72,
      jumpable: true,
      tag: 'burlapTable',
    },
  ];

  return {
    group,
    update,
    getRaftDeltaY: () => raftHeaveY - raftBaseY,
    getRaftMotion: () => ({
      deltaY: raftHeaveY - raftBaseY,
      y: raftHeaveY,
      vy: raftVy,
      ay: lastRaftAccelY,
      waterY: lastAvgWaterY,
      submersion: lastAvgSubmersion,
      roll: raftRoll,
      pitch: raftPitch,
    }),
    anchors,
    lights: {
      candle: candle.light,
      bedCandle: bedCandle.light,
      nookLantern: nookLantern.light,
      caveCandle: caveCandle.light,
    },
    colliders,
    walk: buildWalkData(),
  };
}

/**
 * Adds lush coastal wildflowers (6+ colors across 2 textures), wind-sculpted boulder shrubs,
 * and crevice grass tufts growing organically across the banana-leaf refuge boulder, rocky ledges,
 * cave arch lip & cove boulders — keeping every walkable stair, path, shelter & cave mouth clear!
 */
function buildRefugeBotanicalFlora(parent) {
  const floraGrp = new THREE.Group();
  floraGrp.name = 'refuge-coastal-botanical-flora';
  parent.add(floraGrp);

  const windU = { uTime: { value: 0 }, uWind: { value: 0.8 } };
  const patchSway = (mat, amp = 0.08, freq = 2.4) => {
    mat.customProgramCacheKey = () => `refuge_flora_sway_v2_${amp}_${freq}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windU.uTime;
      shader.uniforms.uWind = windU.uWind;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform float uWind;
          float _rfHash(vec2 p) {
            p = fract(p * vec2(127.1, 311.7));
            p += dot(p, p + 34.53);
            return fract(p.x * p.y);
          }`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float _h = clamp(position.y * 1.15, 0.0, 1.4);
          vec4 _iW = vec4(0.0, 0.0, 0.0, 1.0);
          #ifdef USE_INSTANCING
            _iW = instanceMatrix * _iW;
          #endif
          float _s1 = _rfHash(_iW.xz * 1.17 + vec2(2.3, 7.9));
          float _s2 = _rfHash(_iW.xz * 1.83 + vec2(9.1, 4.1));
          float _s3 = _rfHash(_iW.xz * 0.91 + vec2(5.7, 13.3));
          float _iFreq = mix(0.65, 1.52, _s1);
          float _ph = _s2 * 6.2831853 + _iW.x * 0.42 + _iW.z * 0.37;
          float _iAmp = mix(0.58, 1.42, _s3);
          float _sw = (sin(uTime * ${freq.toFixed(2)} * _iFreq + _ph) * 0.62
                     + sin(uTime * ${(freq * 1.87).toFixed(2)} * mix(0.74, 1.36, _s3) + _ph * 1.6) * 0.38) * _iAmp;
          float _swZ = cos(uTime * ${(freq * 0.85).toFixed(2)} * mix(0.70, 1.45, _s2) + _s3 * 6.2831) * _iAmp;
          transformed.x += _sw * _h * _h * ${amp.toFixed(3)} * (0.45 + 0.75 * uWind);
          transformed.z += _swZ * _h * _h * ${(amp * 0.55).toFixed(3)} * (0.45 + 0.75 * uWind);`
        );
    };
    return mat;
  };

  const makeCrossCard = (w, h, cards = 3) => {
    const parts = [];
    for (let i = 0; i < cards; i++) {
      const p = new THREE.PlaneGeometry(w, h, 1, 1);
      p.translate(0, h * 0.48, 0);
      p.rotateY((i / cards) * Math.PI);
      parts.push(p);
    }
    const g = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    g.computeVertexNormals();
    return g;
  };

  // 1) Multi-color coastal cliff wildflower texture (ivory, lavender, golden gorse, coral poppy, sky bluebell, rose thrift)
  const makeFlowerTex = (seed, palette) => {
    const S = 256;
    const [c, ctx] = makeCanvas(S);
    const rng = rngFor(seed);
    ctx.clearRect(0, 0, S, S);
    for (let s = 0; s < 11; s++) {
      const f = (s / 10) * 2 - 1;
      const bx = S * (0.5 + f * 0.14);
      const tx = S * (0.5 + f * 0.38 + (rng() - 0.5) * 0.08);
      const ty = S * (0.14 + Math.abs(f) * 0.24 + rng() * 0.12);
      const cx = (bx + tx) * 0.5 + f * 14;
      const cy = S * 0.56;
      ctx.strokeStyle = '#31522d';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx, S * 0.96);
      ctx.quadraticCurveTo(cx, cy, tx, ty);
      ctx.stroke();
      for (let k = 0; k < 10; k++) {
        const t = 0.16 + (k / 10) * 0.60;
        const omt = 1 - t;
        const lx = omt * omt * bx + 2 * omt * t * cx + t * t * tx;
        const ly = omt * omt * S * 0.96 + 2 * omt * t * cy + t * t * ty;
        const side = k % 2 === 0 ? 1 : -1;
        ctx.fillStyle = rng() < 0.5 ? '#2b4f2b' : '#3d6b38';
        ctx.beginPath();
        ctx.ellipse(lx + side * 6, ly - 2, 7.5, 2.5, side * -0.55, 0, TAU);
        ctx.fill();
      }
      const col = palette[s % palette.length];
      for (let b = 0; b < 5; b++) {
        const t = 0.58 + (b / 5) * 0.40;
        const omt = 1 - t;
        const fx = omt * omt * bx + 2 * omt * t * cx + t * t * tx + (rng() - 0.5) * 10;
        const fy = omt * omt * S * 0.96 + 2 * omt * t * cy + t * t * ty + (rng() - 0.5) * 8;
        const pr = 3.8 + rng() * 2.8;
        ctx.fillStyle = col;
        for (let p = 0; p < 5; p++) {
          const pa = (p / 5) * TAU + rng() * 0.4;
          ctx.beginPath();
          ctx.ellipse(fx + Math.cos(pa) * pr * 0.65, fy + Math.sin(pa) * pr * 0.65, pr * 0.62, pr * 0.38, pa, 0, TAU);
          ctx.fill();
        }
        ctx.fillStyle = '#f2da8c';
        ctx.beginPath();
        ctx.arc(fx, fy, 1.8, 0, TAU);
        ctx.fill();
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  // 2) Coastal boulder shrub & sword-fern bush texture
  const makeShrubTex = () => {
    const S = 256;
    const [c, ctx] = makeCanvas(S);
    const rng = rngFor(0x5b37);
    ctx.clearRect(0, 0, S, S);
    for (let i = 0; i < 140; i++) {
      const ang = rng() * TAU;
      const rad = Math.pow(rng(), 0.62);
      const x = S * 0.5 + Math.cos(ang) * rad * S * 0.42;
      const y = S * 0.56 + Math.sin(ang) * rad * S * 0.36;
      if (y > S * 0.93 || y < S * 0.12) continue;
      const d = 1 - rad * 0.42;
      ctx.fillStyle = `rgba(${Math.round((24 + rng() * 24) * d)},${Math.round((58 + rng() * 44) * d)},${Math.round((30 + rng() * 22) * d)},0.95)`;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rng() * Math.PI);
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.5 + rng() * 8.5, 3.0 + rng() * 4.2, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    for (let i = 0; i < 20; i++) {
      ctx.fillStyle = i % 3 === 0 ? 'rgba(186,154,224,0.82)' : i % 3 === 1 ? 'rgba(236,196,92,0.80)' : 'rgba(236,142,126,0.78)';
      ctx.beginPath();
      ctx.arc(S * (0.22 + rng() * 0.56), S * (0.24 + rng() * 0.44), 2.1 + rng() * 1.8, 0, TAU);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  const rng = rngFor(0x9f21b);
  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  // Sample exact anchor points along the sculpted refuge boulder shoulders, upper crown, cave rim & cove rock edges
  const shrubSpots = [];
  const flowerSpotsA = [];
  const flowerSpotsB = [];

  const isPathClear = (x, y, z) => {
    // Keep cave mouth, mid balcony, stairs & burlap terrace walkways 100% open & free of floating flora
    if (x > 20.3 && x < 23.2 && z > 2.4 && z < 11.2 && y > 8.2 && y < 11.9) return false;
    if (x > 16.0 && x < 20.6 && z > 0.0 && z < 11.4 && y > 7.4 && y < 12.2) return false;
    return true;
  };

  // A) Clinging shrubs & wildflowers along the giant refuge boulder's mossy ledges & crown (y = 9.0 .. 18.0 m!)
  for (let i = 0; i < 240; i++) {
    const t = randRange(rng, 0.36, 0.99);
    const prof = sampleBoulderProfile(t);
    const a = rng() * TAU;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const n =
      (fbm2(ca * 2.2 + t * 3.9 + 4.3, sa * 2.2 - t * 3.1 - 2.1, 4) - 0.5) * 0.44 +
      Math.sin(a * 3 + t * 3.1 + 0.4) * 0.055;
    const rScale = t > 0.88 ? randRange(rng, 0.25, 0.82) : 0.90;
    const x = prof.cx + ca * prof.rx * (1 + n) * rScale + Math.sin(t * 3.1) * 0.2;
    const z = prof.cz + sa * prof.rz * (1 + n * 0.86) * rScale + Math.cos(t * 2.2 + 1.4) * 0.14;
    const y = prof.y;
    if (!isPathClear(x, y, z)) continue;

    if (rng() < 0.54) {
      shrubSpots.push({ x, y: y - 0.18, z, sc: randRange(rng, 0.55, 1.25), rotY: rng() * TAU, tilt: randRange(rng, -0.18, 0.18) });
    } else if (t > 0.74 || y < 12.2) {
      const target = rng() < 0.5 ? flowerSpotsA : flowerSpotsB;
      target.push({ x, y: y - 0.14, z, sc: randRange(rng, 0.48, 0.95), rotY: rng() * TAU });
    }
  }

  // B) Curated scenic flower & shrub clusters strictly grounded on real basalt rock crevices & dry sand edges!
  const curatedSpots = [
    // Flanking the solid refuge boulder face right behind the burlap canopy terrace (y = 11.6 .. 13.6)
    [20.25, 11.65, 5.75], [20.65, 12.15, 5.85], [21.35, 11.95, 5.85], [22.15, 11.85, 5.80],
    [19.85, 12.45, 5.65], [20.90, 12.80, 5.45], [21.95, 12.50, 5.65], [22.80, 11.55, 5.75],
    // Framing the banana-leaf shelter stone base & bridge landing rocks (y = 7.75 .. 9.15)
    [15.35, 7.80, 0.85], [15.65, 7.82, 5.45], [15.95, 7.80, 6.05], [16.55, 8.05, 0.35],
    [17.65, 8.05, 0.25], [19.45, 8.35, 0.30], [20.25, 9.05, 0.65], [15.45, 7.72, 1.65],
    // Grounded coastal wildflowers rooted directly in the fine sand & rock fringe at the base of the cliff!
    [18.15, refugeSandHeightAt(18.15, 14.35), 14.35],
    [19.55, refugeSandHeightAt(19.55, 14.05), 14.05],
    [20.85, refugeSandHeightAt(20.85, 12.65), 12.65],
    [21.45, refugeSandHeightAt(21.45, 11.20), 11.20],
    [17.05, refugeSandHeightAt(17.05, 14.65), 14.65],
  ];
  for (let i = 0; i < curatedSpots.length; i++) {
    const [cx, cy, cz] = curatedSpots[i];
    if (i % 3 === 0) {
      shrubSpots.push({ x: cx, y: cy - 0.08, z: cz, sc: randRange(rng, 0.55, 0.98), rotY: rng() * TAU, tilt: randRange(rng, -0.1, 0.1) });
    }
    const target = i % 2 === 0 ? flowerSpotsA : flowerSpotsB;
    target.push({ x: cx + randRange(rng, -0.22, 0.22), y: cy - 0.04, z: cz + randRange(rng, -0.22, 0.22), sc: randRange(rng, 0.58, 1.02), rotY: rng() * TAU });
  }

  // Build InstancedMeshes (only 3 GPU draw calls!)
  if (shrubSpots.length) {
    const shrubGeo = makeCrossCard(1.25, 0.96, 3);
    const shrubMat = patchSway(
      new THREE.MeshLambertMaterial({
        map: makeShrubTex(),
        alphaTest: 0.36,
        color: '#82a684',
        side: THREE.DoubleSide,
      }),
      0.08,
      2.1
    );
    const inst = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubSpots.length);
    for (let i = 0; i < shrubSpots.length; i++) {
      const s = shrubSpots[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(s.tilt, s.rotY, s.tilt * 0.6);
      dummy.scale.setScalar(s.sc);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      const b = randRange(rng, 0.78, 1.18);
      cTmp.setRGB(0.84 * b, 0.98 * b, 0.84 * b);
      inst.setColorAt(i, cTmp);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    floraGrp.add(inst);
  }

  const flGeo = makeCrossCard(0.72, 0.68, 3);
  const flDefs = [
    {
      spots: flowerSpotsA,
      seed: 0x1145,
      pal: ['rgba(244,238,220,0.96)', 'rgba(186,154,230,0.95)', 'rgba(246,208,92,0.96)'],
    },
    {
      spots: flowerSpotsB,
      seed: 0x2289,
      pal: ['rgba(128,174,242,0.96)', 'rgba(238,136,118,0.95)', 'rgba(228,134,182,0.95)'],
    },
  ];
  for (const fd of flDefs) {
    if (!fd.spots.length) continue;
    const mat = patchSway(
      new THREE.MeshStandardMaterial({
        map: makeFlowerTex(fd.seed, fd.pal),
        alphaTest: 0.34,
        color: '#d4ddd2',
        roughness: 0.64,
        metalness: 0.02,
        side: THREE.DoubleSide,
        envMapIntensity: 0.62,
      }),
      0.09,
      2.6
    );
    const inst = new THREE.InstancedMesh(flGeo, mat, fd.spots.length);
    for (let i = 0; i < fd.spots.length; i++) {
      const fl = fd.spots[i];
      dummy.position.set(fl.x, fl.y, fl.z);
      dummy.rotation.set(randRange(rng, -0.1, 0.1), fl.rotY, randRange(rng, -0.1, 0.1));
      dummy.scale.setScalar(fl.sc);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      const br = randRange(rng, 0.85, 1.18);
      cTmp.setRGB(br, br, br);
      inst.setColorAt(i, cTmp);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    floraGrp.add(inst);
  }

  return {
    update(time, wind) {
      windU.uTime.value = time;
      windU.uWind.value = wind;
    },
  };
}



