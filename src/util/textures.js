// ---------------------------------------------------------------------------
// Procedural textures. Everything is painted into <canvas> at boot, so the
// whole experience is self-contained: no images, no downloads, no CORS.
//
// Design notes for the weathered pass:
//  * Wood is painted as one coherent "board" patch, not noise: periodic grain
//    profiles, cathedral arcs, knots with growth rings, splits, nail holes,
//    salt bloom, rain streaks and wet-darkened patches.
//  * Each surface gets a colour map, a bump map (grayscale height, NoColorSpace)
//    and a roughness map (white = rough/dry, dark = wet/smooth) so lantern light
//    breaks up across the surface instead of sliding over flat plastic.
//  * Every tiling texture is seamless by construction: blobs/stitches are drawn
//    with wrapped copies, grain lines are periodic in x and features near the
//    tile border continue across it.
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import { mulberry32, randRange, clamp } from './math.js';

const cache = new Map();
const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// canvas helpers
// ---------------------------------------------------------------------------

function makeCanvas(w, h = w) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext('2d')];
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return {
    r: parseInt(v.slice(0, 2), 16),
    g: parseInt(v.slice(2, 4), 16),
    b: parseInt(v.slice(4, 6), 16),
  };
}

function rgba(hex, a) {
  const c = hexToRgb(hex);
  return `rgba(${c.r},${c.g},${c.b},${a})`;
}

function grey(v, a = 1) {
  const g = Math.round(clamp(v, 0, 1) * 255);
  return `rgba(${g},${g},${g},${a})`;
}

function parseColor(c) {
  if (c.startsWith('#')) return hexToRgb(c);
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(',').map((v) => parseFloat(v));
    return { r: p[0], g: p[1], b: p[2] };
  }
  return { r: 255, g: 255, b: 255 };
}

function mixHex(a, b, t) {
  const A = parseColor(a);
  const B = parseColor(b);
  const c = (x, y) => Math.round(x + (y - x) * t);
  return `rgb(${c(A.r, B.r)},${c(A.g, B.g)},${c(A.b, B.b)})`;
}

function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

export function canvasTexture(canvas, { srgb = true, repeat = [1, 1], rotation = 0 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.center.set(0.5, 0.5);
  tex.rotation = rotation;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}

/** Clone a texture while sharing its bitmap, to give one material its own tiling. */
export function tiled(texture, rx, ry, rotation = 0, ox = 0, oy = 0) {
  const t = texture.clone();
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.center.set(0.5, 0.5);
  t.rotation = rotation;
  if (ox || oy) t.offset.set(ox, oy);
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------------------
// tileable value noise (cached, low resolution, used as an overlay/height bed)
// ---------------------------------------------------------------------------

const noiseCache = new Map();

function noiseField(size, cells, octaves, seed, persistence = 0.52) {
  const rng = mulberry32(seed);
  const field = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = Math.max(2, Math.round(cells * Math.pow(2, o)));
    const lattice = new Float32Array(n * n);
    for (let i = 0; i < lattice.length; i++) lattice[i] = rng();
    const inv = n / size;
    for (let y = 0; y < size; y++) {
      const fy = y * inv;
      const y0 = Math.floor(fy) % n;
      const y1 = (y0 + 1) % n;
      const ty = smoothstep(fy - Math.floor(fy));
      const row0 = y0 * n;
      const row1 = y1 * n;
      const out = y * size;
      for (let x = 0; x < size; x++) {
        const fx = x * inv;
        const x0 = Math.floor(fx) % n;
        const x1 = (x0 + 1) % n;
        const tx = smoothstep(fx - Math.floor(fx));
        const a = lattice[row0 + x0];
        const b = lattice[row0 + x1];
        const c = lattice[row1 + x0];
        const d = lattice[row1 + x1];
        const top = a + (b - a) * tx;
        const bot = c + (d - c) * tx;
        field[out + x] += (top + (bot - top) * ty) * amp;
      }
    }
    total += amp;
    amp *= persistence;
  }
  const invTotal = 1 / total;
  for (let i = 0; i < field.length; i++) field[i] *= invTotal;
  return field;
}

/** Cached grayscale noise canvas; seamless in both axes. */
function noiseCanvas(key, opts = {}) {
  if (noiseCache.has(key)) return noiseCache.get(key);
  const { size = 256, cells = 4, octaves = 4, seed = 1, contrast = 1, bias = 0 } = opts;
  const field = noiseField(size, cells, octaves, seed);
  const [canvas, ctx] = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < field.length; i++) {
    let v = (field[i] - 0.5) * contrast + 0.5 + bias;
    v = clamp(v, 0, 1);
    const c = Math.round(v * 255);
    img.data[i * 4] = c;
    img.data[i * 4 + 1] = c;
    img.data[i * 4 + 2] = c;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  noiseCache.set(key, canvas);
  return canvas;
}

function overlayNoise(ctx, canvas, size, alpha = 0.2, mode = 'soft-light') {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = mode;
  ctx.drawImage(canvas, 0, 0, size, size);
  ctx.restore();
}

/** Offsets a wrapped circular feature must be drawn at to tile seamlessly. */
function wrapOffsets(x, y, r, size) {
  const out = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const ox = x + dx * size;
      const oy = y + dy * size;
      if (ox + r < 0 || ox - r > size || oy + r < 0 || oy - r > size) continue;
      out.push([ox, oy]);
    }
  }
  return out;
}

function wrappedBlob(ctx, size, x, y, r, stops, transform) {
  for (const [ox, oy] of wrapOffsets(x, y, r, size)) {
    ctx.save();
    if (transform) {
      ctx.translate(ox, oy);
      transform(ctx);
      ctx.translate(-ox, -oy);
    }
    const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, r);
    for (const [t, c] of stops) g.addColorStop(t, c);
    ctx.fillStyle = g;
    ctx.fillRect(ox - r, oy - r, r * 2, r * 2);
    ctx.restore();
  }
}

/** Vertical (y-independent) band, mirrored across the x tile border. */
function wrappedBandX(ctx, size, x, w, paint) {
  for (const ox of [-size, 0, size]) {
    const bx = x + ox;
    if (bx + w < 0 || bx - w > size) continue;
    paint(bx);
  }
}

// ---------------------------------------------------------------------------
// Wood
// ---------------------------------------------------------------------------

const WOOD_PALETTES = {
  warm: {
    base: '#96795b',
    mid: '#a98a68',
    dark: '#402d1d',
    shadow: '#2b1e13',
    light: '#c9ac86',
    highlight: '#dfc7a4',
    salt: '#cfc3ac',
    moss: '#4e5a3c',
    rust: '#7d4526',
    wet: '#231910',
  },
  weathered: {
    base: '#877c6d',
    mid: '#988d7c',
    dark: '#37322a',
    shadow: '#241f19',
    light: '#c0b5a1',
    highlight: '#d8cebc',
    salt: '#d9d3c3',
    moss: '#59614a',
    rust: '#7a4a2c',
    wet: '#1d1a15',
  },
};

/**
 * Precompute every feature of one board patch so the colour pass and the bump
 * pass describe exactly the same physical surface.
 */
function woodFeatures(rng, size, opts) {
  const { weathered, knots, grainLines } = opts;
  const feats = {
    bands: [],
    macros: [],
    grain: [],
    fine: [],
    wild: [],
    knots: [],
    cracks: [],
    checks: [],
    gouges: [],
    nails: [],
    pores: [],
    lichen: [],
    salt: [],
    stains: [],
    streaks: [],
    scuffs: [],
  };

  // Broad tonal patches: old boards are never one flat colour.
  for (let m = 0; m < 14; m++) {
    feats.macros.push({
      x: rng() * size,
      y: rng() * size,
      r: randRange(rng, size * 0.06, size * 0.3),
      light: rng() > 0.5,
      a: randRange(rng, 0.05, 0.16),
    });
  }

  // Cathedral bands: groups of grain lines sharing a warp phase.
  const bandCount = Math.round(9 + rng() * 6);
  for (let b = 0; b < bandCount; b++) {
    const y = rng() * size;
    const thickness = randRange(rng, size * 0.03, size * 0.15);
    feats.bands.push({
      y,
      thickness,
      phase: rng() * TAU,
      tilt: randRange(rng, -0.12, 0.12),
      light: rng() > 0.5,
      alpha: randRange(rng, 0.05, 0.15),
      edge: randRange(rng, 0.5, 1.4),
    });
  }

  // Long grain fibres.
  const count = grainLines;
  for (let i = 0; i < count; i++) {
    const band = feats.bands[Math.floor(rng() * feats.bands.length)];
    const y0 = (band.y + randRange(rng, -0.55, 0.55) * band.thickness + size) % size;
    const amp = randRange(rng, size * 0.0015, size * 0.009);
    const isDark = rng() > 0.38;
    feats.grain.push({
      y0,
      amp,
      phase: band.phase + randRange(rng, -0.6, 0.6),
      k1: 1 + Math.floor(rng() * 3),
      k2: 4 + Math.floor(rng() * 9),
      k3: 13 + Math.floor(rng() * 18),
      dark: isDark,
      alpha: randRange(rng, 0.1, isDark ? 0.44 : 0.24) * (weathered ? 1.18 : 1),
      width: randRange(rng, 0.7, 3.2),
    });
  }

  // Fine hairline grain: the micro detail that catches raking lantern light.
  for (let i = 0; i < 340; i++) {
    const band = feats.bands[Math.floor(rng() * feats.bands.length)];
    feats.fine.push({
      y0: (band.y + randRange(rng, -0.7, 0.7) * band.thickness + size) % size,
      amp: randRange(rng, size * 0.0005, size * 0.0035),
      phase: band.phase + randRange(rng, -1.2, 1.2),
      k1: 1 + Math.floor(rng() * 4),
      k2: 7 + Math.floor(rng() * 14),
      k3: 21 + Math.floor(rng() * 30),
      dark: rng() > 0.5,
      alpha: randRange(rng, 0.04, 0.16),
      width: randRange(rng, 0.4, 1.1),
    });
  }

  // Wild grain: a handful of strongly wandering fibres.
  for (let i = 0; i < Math.round(7 + rng() * 9); i++) {
    feats.wild.push({
      y0: rng() * size,
      amp: randRange(rng, size * 0.012, size * 0.045),
      phase: rng() * TAU,
      k1: 1 + Math.floor(rng() * 2),
      k2: 2 + Math.floor(rng() * 4),
      k3: 5 + Math.floor(rng() * 8),
      alpha: randRange(rng, 0.08, 0.24),
      width: randRange(rng, 1, 3.4),
      dark: rng() > 0.3,
    });
  }

  // Knots with growth rings.
  for (let k = 0; k < knots; k++) {
    feats.knots.push({
      x: randRange(rng, size * 0.07, size * 0.93),
      y: randRange(rng, size * 0.07, size * 0.93),
      w: randRange(rng, size * 0.016, size * 0.044),
      h: randRange(rng, size * 0.006, size * 0.017),
      rot: randRange(rng, -0.18, 0.18),
      rings: Math.round(randRange(rng, 7, 13)),
      distort: randRange(rng, 0.06, 0.2),
      dark: rng() > 0.15,
      spiral: randRange(rng, 0.1, 0.32),
    });
  }

  // Splits / checks: long jagged cracks that follow the grain. Coordinates are
  // kept unwrapped; the painters draw nine wrapped copies so a split that
  // leaves one side of the tile continues on the other.
  for (let c = 0; c < Math.round(3 + rng() * (weathered ? 5 : 3)); c++) {
    const points = [];
    let x = rng() * size;
    let y = rng() * size;
    const steps = Math.round(randRange(rng, 6, 16));
    const slope = randRange(rng, -0.12, 0.12);
    for (let s = 0; s < steps; s++) {
      x += randRange(rng, size * 0.02, size * 0.09);
      y += randRange(rng, -size * 0.006, size * 0.006) + slope * size * 0.02;
      points.push([x, y]);
    }
    feats.cracks.push({
      points,
      width: randRange(rng, 1, 3.2),
      alpha: randRange(rng, 0.4, 0.78),
      bright: rng() > 0.5,
      branch: rng() > 0.4,
    });
  }

  // Short drying checks across the grain.
  for (let c = 0; c < Math.round(8 + rng() * 12); c++) {
    feats.checks.push({
      x: rng() * size,
      y: rng() * size,
      len: randRange(rng, size * 0.006, size * 0.03),
      slope: randRange(rng, -0.5, 0.5),
      alpha: randRange(rng, 0.2, 0.45),
    });
  }

  // Chisel / adze gouges: evidence of hand work, deep enough to catch light.
  for (let g = 0; g < Math.round(7 + rng() * 8); g++) {
    feats.gouges.push({
      x: rng() * size,
      y: rng() * size,
      len: randRange(rng, size * 0.012, size * 0.06),
      slope: randRange(rng, -0.3, 0.3),
      width: randRange(rng, 1.2, 3.4),
      a: randRange(rng, 0.12, 0.3),
    });
  }

  // Nail holes in rows along the joists, some rusted and bleeding downward.
  const nailRows = Math.round(4 + rng() * 4);
  for (let r = 0; r < nailRows; r++) {
    const rowY = randRange(rng, size * 0.04, size * 0.96);
    const perRow = Math.round(randRange(rng, 5, 12));
    const spacing = size / perRow;
    for (let n = 0; n < perRow; n++) {
      feats.nails.push({
        x: (n + 0.5 + randRange(rng, -0.16, 0.16)) * spacing,
        y: rowY + randRange(rng, -size * 0.006, size * 0.006),
        r: randRange(rng, size * 0.0018, size * 0.0046),
        rust: rng() > (weathered ? 0.25 : 0.6),
        streak: rng() > 0.4,
      });
    }
  }

  // Open pores / flecks.
  for (let p = 0; p < 1100; p++) {
    feats.pores.push({
      x: rng() * size,
      y: rng() * size,
      len: randRange(rng, 1, 7),
      alpha: randRange(rng, 0.05, 0.2),
      dark: rng() > 0.3,
    });
  }

  // Salt bloom clusters (mostly exterior).
  for (let s = 0; s < (weathered ? 14 : 5); s++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const cluster = [];
    const n = Math.round(randRange(rng, 10, 34));
    for (let i = 0; i < n; i++) {
      cluster.push({
        x: cx + randRange(rng, -1, 1) * size * 0.06,
        y: cy + randRange(rng, -1, 1) * size * 0.035,
        r: randRange(rng, size * 0.0007, size * 0.003),
        a: randRange(rng, 0.08, 0.3),
      });
    }
    feats.salt.push(cluster);
  }

  // Lichen / mould.
  for (let l = 0; l < (weathered ? 34 : 8); l++) {
    feats.lichen.push({
      x: rng() * size,
      y: rng() * size,
      r: randRange(rng, size * 0.002, size * 0.014),
      a: randRange(rng, 0.07, 0.26),
    });
  }

  // Broad water stains and wet darkening.
  for (let s = 0; s < 14; s++) {
    feats.stains.push({
      x: rng() * size,
      y: rng() * size,
      r: randRange(rng, size * 0.02, size * 0.12),
      a: randRange(rng, 0.06, 0.2) * (weathered ? 1.3 : 0.7),
    });
  }

  // Rain running down the board (constant along the tile in y so it wraps).
  for (let s = 0; s < (weathered ? 10 : 5); s++) {
    feats.streaks.push({
      x: rng() * size,
      w: randRange(rng, size * 0.004, size * 0.03),
      a: randRange(rng, 0.05, 0.16),
    });
  }

  // Scuffs, tool marks, old nail scratches.
  for (let s = 0; s < 24; s++) {
    feats.scuffs.push({
      x: rng() * size,
      y: rng() * size,
      len: randRange(rng, size * 0.01, size * 0.08),
      slope: randRange(rng, -0.25, 0.25),
      light: rng() > 0.45,
      a: randRange(rng, 0.05, 0.2),
    });
  }

  return feats;
}

function grainY(spec, x, size, y0 = spec.y0) {
  const t = (x / size) * TAU;
  return (
    y0 +
    spec.amp * Math.sin(spec.k1 * t + spec.phase) +
    spec.amp * 0.32 * Math.sin(spec.k2 * t + spec.phase * 1.7) +
    spec.amp * 0.1 * Math.sin(spec.k3 * t + spec.phase * 2.3)
  );
}

function strokeGrain(ctx, size, spec, colorFn, widthScale = 1) {
  const reach = spec.amp * 1.5 + 8;
  for (const oy of [-size, 0, size]) {
    const yc = spec.y0 + oy;
    if (yc + reach < 0 || yc - reach > size) continue;
    ctx.beginPath();
    let first = true;
    for (let x = -8; x <= size + 8; x += 5) {
      const y = grainY(spec, x, size, yc);
      if (first) {
        ctx.moveTo(x, y);
        first = false;
      } else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = colorFn(spec);
    ctx.lineWidth = spec.width * widthScale;
    ctx.stroke();
  }
}

function paintWoodColor(ctx, size, feats, palette, rng, opts) {
  const { weathered, warm } = opts;
  ctx.fillStyle = palette.base;
  ctx.fillRect(0, 0, size, size);

  // Broad tonal fields.
  overlayNoise(ctx, noiseCanvas('woodBroad', { cells: 3, octaves: 4, seed: 41 }), size, 0.4, 'soft-light');
  overlayNoise(ctx, noiseCanvas('woodBlotch', { cells: 6, octaves: 4, seed: 47 }), size, 0.26, 'multiply');
  overlayNoise(ctx, noiseCanvas('woodFine', { cells: 26, octaves: 3, seed: 53, size: 256 }), size, 0.2, 'overlay');

  // Old boards are never one flat colour: soft greying / darkening patches.
  for (const m of feats.macros) {
    wrappedBlob(ctx, size, m.x, m.y, m.r, [
      [0, rgba(m.light ? palette.light : palette.dark, m.a)],
      [0.6, rgba(m.light ? palette.light : palette.dark, m.a * 0.5)],
      [1, rgba(m.light ? palette.light : palette.dark, 0)],
    ]);
  }

  // Cathedral band shading, with a darker latewood edge each band.
  for (const band of feats.bands) {
    for (const oy of [-size, 0, size]) {
      const y = band.y + oy;
      if (y + band.thickness < 0 || y - band.thickness > size) continue;
      const g = ctx.createLinearGradient(0, y - band.thickness, 0, y + band.thickness);
      const c = band.light ? palette.light : palette.dark;
      g.addColorStop(0, rgba(c, 0));
      g.addColorStop(0.42, rgba(c, band.alpha));
      g.addColorStop(0.52, rgba(c, band.alpha * 1.25));
      g.addColorStop(1, rgba(c, 0));
      ctx.save();
      ctx.translate(0, y);
      ctx.rotate(band.tilt);
      ctx.translate(0, -y);
      ctx.fillStyle = g;
      ctx.fillRect(-size * 0.2, y - band.thickness, size * 1.4, band.thickness * 2);
      // Latewood boundary line.
      ctx.beginPath();
      ctx.moveTo(-size * 0.2, y + band.thickness * 0.42);
      ctx.lineTo(size * 1.2, y + band.thickness * 0.42);
      ctx.strokeStyle = rgba(band.light ? palette.dark : palette.shadow, band.edge * 0.16);
      ctx.lineWidth = band.edge * 2;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Grain fibres (a darker latewood line with a lit earlywood line beside it).
  for (const spec of feats.grain) {
    strokeGrain(ctx, size, spec, (s) => rgba(s.dark ? palette.dark : palette.light, s.alpha));
    if (spec.dark && spec.width > 1.1) {
      strokeGrain(ctx, size, { ...spec, y0: spec.y0 + 1.6, width: spec.width * 0.6, alpha: spec.alpha * 0.35 }, () =>
        rgba(palette.highlight, spec.alpha * 0.42)
      );
    }
  }
  for (const spec of feats.fine) {
    strokeGrain(ctx, size, spec, (s) => rgba(s.dark ? palette.shadow : palette.highlight, s.alpha));
  }
  for (const spec of feats.wild) {
    strokeGrain(ctx, size, spec, (s) => rgba(s.dark ? palette.shadow : palette.highlight, s.alpha));
  }

  // Adze / chisel gouges.
  for (const gch of feats.gouges) {
    for (const [ox, oy] of wrapOffsets(gch.x, gch.y, gch.len, size)) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(gch.slope);
      ctx.beginPath();
      ctx.moveTo(-gch.len / 2, 0);
      ctx.quadraticCurveTo(0, -gch.width, gch.len / 2, 0);
      ctx.strokeStyle = rgba(palette.shadow, gch.a);
      ctx.lineWidth = gch.width;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-gch.len / 2, gch.width * 0.8);
      ctx.quadraticCurveTo(0, gch.width * 0.4, gch.len / 2, gch.width * 0.8);
      ctx.strokeStyle = rgba(palette.highlight, gch.a * 0.45);
      ctx.lineWidth = gch.width * 0.45;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Pores.
  for (const p of feats.pores) {
    for (const [ox, oy] of wrapOffsets(p.x, p.y, 6, size)) {
      ctx.fillStyle = rgba(p.dark ? palette.shadow : palette.light, p.alpha);
      ctx.fillRect(ox, oy, p.len, randRange(rng, 0.5, 1.4));
    }
  }

  // Knots: grain deflection arcs, growth rings, pitch core.
  for (const k of feats.knots) {
    for (const [ox, oy] of wrapOffsets(k.x, k.y, size * 0.1, size)) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(k.rot);

      // Deflected grain around the knot.
      for (let i = 0; i < 10; i++) {
        const rx = k.w * (1.6 + i * 1.05);
        const ry = k.h * (1.6 + i * 1.05);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
        ctx.strokeStyle = rgba(palette.dark, randRange(rng, 0.08, 0.26));
        ctx.lineWidth = randRange(rng, 0.8, 2.4);
        ctx.stroke();
      }
      // Growth rings.
      for (let i = 0; i < k.rings; i++) {
        const t = i / k.rings;
        const rx = k.w * (0.5 + t * 2.1);
        const ry = k.h * (0.5 + t * 2.1);
        ctx.beginPath();
        ctx.ellipse(
          Math.sin(i * 1.7 + k.spiral) * k.w * k.distort,
          Math.cos(i * 1.3) * k.h * k.distort,
          rx,
          ry,
          0,
          0,
          TAU
        );
        ctx.strokeStyle = rgba(i % 2 ? palette.shadow : mixHex(palette.dark, palette.base, 0.35), randRange(rng, 0.2, 0.46));
        ctx.lineWidth = randRange(rng, 0.9, 2.6);
        ctx.stroke();
      }
      // Pitch core.
      const core = ctx.createRadialGradient(0, 0, 0, 0, 0, k.w * 1.2);
      core.addColorStop(0, rgba(palette.shadow, 0.95));
      core.addColorStop(0.5, rgba(palette.dark, 0.72));
      core.addColorStop(1, rgba(palette.dark, 0));
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.ellipse(0, 0, k.w * 1.1, k.h * 1.1, 0, 0, TAU);
      ctx.fill();
      // Lit rim on one side.
      ctx.beginPath();
      ctx.ellipse(0, 0, k.w * 1.3, k.h * 1.3, 0, Math.PI * 0.15, Math.PI * 0.9);
      ctx.strokeStyle = rgba(palette.highlight, 0.26);
      ctx.lineWidth = 2;
      ctx.stroke();
      // Dark crown on the other.
      ctx.beginPath();
      ctx.ellipse(0, 0, k.w * 1.35, k.h * 1.35, 0, Math.PI * 1.05, Math.PI * 1.85);
      ctx.strokeStyle = rgba(palette.shadow, 0.28);
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Long splits / checks (nine wrapped copies keep them continuous).
  for (const crack of feats.cracks) {
    for (const oy of [-size, 0, size]) {
      for (const ox of [-size, 0, size]) {
        ctx.beginPath();
        let first = true;
        for (const [px, py] of crack.points) {
          const yy = py + oy;
          if (first) {
            ctx.moveTo(px + ox, yy);
            first = false;
          } else ctx.lineTo(px + ox, yy);
        }
        ctx.strokeStyle = rgba(palette.shadow, crack.alpha);
        ctx.lineWidth = crack.width;
        ctx.stroke();
        if (crack.bright) {
          ctx.save();
          ctx.translate(0, -crack.width * 1.4);
          ctx.strokeStyle = rgba(palette.highlight, crack.alpha * 0.32);
          ctx.lineWidth = crack.width * 0.55;
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }
  for (const check of feats.checks) {
    for (const [ox, oy] of wrapOffsets(check.x, check.y, check.len, size)) {
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + check.len, oy + check.len * check.slope);
      ctx.strokeStyle = rgba(palette.shadow, check.alpha);
      ctx.lineWidth = randRange(rng, 0.6, 1.4);
      ctx.stroke();
    }
  }

  // Nail holes with oxide halos and bleed streaks.
  for (const n of feats.nails) {
    if (n.rust) {
      wrappedBlob(ctx, size, n.x, n.y, n.r * 7, [
        [0, rgba(palette.rust, 0.32)],
        [0.5, rgba(palette.rust, 0.12)],
        [1, rgba(palette.rust, 0)],
      ]);
    }
    wrappedBlob(ctx, size, n.x, n.y, n.r * 2.6, [
      [0, rgba(palette.shadow, 0.7)],
      [0.55, rgba(palette.shadow, 0.32)],
      [1, rgba(palette.shadow, 0)],
    ]);
    for (const [ox, oy] of wrapOffsets(n.x, n.y, n.r * 3, size)) {
      ctx.beginPath();
      ctx.arc(ox, oy, n.r, 0, TAU);
      ctx.fillStyle = rgba(palette.shadow, 0.72);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ox - n.r * 0.35, oy - n.r * 0.35, n.r * 0.75, Math.PI * 0.9, Math.PI * 1.7);
      ctx.strokeStyle = rgba(palette.highlight, 0.24);
      ctx.lineWidth = Math.max(0.7, n.r * 0.32);
      ctx.stroke();
    }
    if (n.streak) {
      const g = ctx.createLinearGradient(n.x, n.y, n.x, n.y + n.r * 34);
      g.addColorStop(0, rgba(palette.rust, 0.2));
      g.addColorStop(0.4, rgba(palette.rust, 0.07));
      g.addColorStop(1, rgba(palette.rust, 0));
      ctx.fillStyle = g;
      ctx.fillRect(n.x - n.r * 1.6, n.y, n.r * 3.2, n.r * 34);
    }
  }

  // Salt bloom.
  for (const cluster of feats.salt) {
    for (const p of cluster) {
      for (const [ox, oy] of wrapOffsets(p.x, p.y, p.r * 2, size)) {
        ctx.fillStyle = rgba(palette.salt, p.a);
        ctx.beginPath();
        ctx.arc(ox, oy, p.r, 0, TAU);
        ctx.fill();
      }
    }
  }

  // Lichen / mould.
  for (const l of feats.lichen) {
    wrappedBlob(ctx, size, l.x, l.y, l.r, [
      [0, rgba(palette.moss, l.a)],
      [0.6, rgba(palette.moss, l.a * 0.45)],
      [1, rgba(palette.moss, 0)],
    ]);
  }

  // Wet darkening and rain streaks.
  for (const stain of feats.stains) {
    wrappedBlob(ctx, size, stain.x, stain.y, stain.r, [
      [0, rgba(palette.wet, stain.a)],
      [1, rgba(palette.wet, 0)],
    ]);
  }
  for (const s of feats.streaks) {
    wrappedBandX(ctx, size, s.x, s.w, (bx) => {
      const g = ctx.createLinearGradient(bx - s.w, 0, bx + s.w, 0);
      g.addColorStop(0, rgba(palette.wet, 0));
      g.addColorStop(0.5, rgba(palette.wet, s.a));
      g.addColorStop(1, rgba(palette.wet, 0));
      ctx.fillStyle = g;
      ctx.fillRect(bx - s.w, 0, s.w * 2, size);
    });
  }

  // Scuffs / tool marks.
  for (const s of feats.scuffs) {
    for (const [ox, oy] of wrapOffsets(s.x, s.y, s.len, size)) {
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + s.len, oy + s.len * s.slope);
      ctx.strokeStyle = rgba(s.light ? palette.highlight : palette.dark, s.a);
      ctx.lineWidth = randRange(rng, 0.6, 1.8);
      ctx.stroke();
    }
  }

  // Warm interior boards: subtle wax/soot tonal patches and a warm cast.
  if (warm) {
    overlayNoise(ctx, noiseCanvas('woodWax', { cells: 5, octaves: 3, seed: 61 }), size, 0.18, 'soft-light');
    const vg = ctx.createLinearGradient(0, 0, 0, size);
    vg.addColorStop(0, 'rgba(196,124,66,0.04)');
    vg.addColorStop(0.55, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(30,20,12,0.07)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, size, size);
  } else if (weathered) {
    // Sun/rain bleaching at the surface plus grime settling low.
    const vg = ctx.createLinearGradient(0, 0, size, size);
    vg.addColorStop(0, 'rgba(210,205,192,0.05)');
    vg.addColorStop(0.5, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(14,12,10,0.09)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, size, size);
  }
}

function paintWoodHeight(ctx, size, feats, rng, opts) {
  ctx.fillStyle = grey(0.5);
  ctx.fillRect(0, 0, size, size);

  // Planing scallops / broad unevenness.
  overlayNoise(ctx, noiseCanvas('woodPlaned', { cells: 4, octaves: 3, seed: 71 }), size, 0.24, 'overlay');

  // Grain grooves.
  for (const spec of feats.grain) {
    strokeGrain(ctx, size, spec, (s) => grey(s.dark ? 0.32 : 0.64, s.alpha * (s.dark ? 1.7 : 0.9)));
    if (spec.dark && spec.width > 1.1) {
      strokeGrain(ctx, size, { ...spec, y0: spec.y0 + 2, width: spec.width * 0.7, alpha: spec.alpha * 0.5 }, () =>
        grey(0.7, 0.24)
      );
    }
  }
  for (const spec of feats.fine) {
    strokeGrain(ctx, size, spec, (s) => grey(s.dark ? 0.36 : 0.62, s.alpha * 1.2));
  }
  for (const spec of feats.wild) {
    strokeGrain(ctx, size, spec, (s) => grey(s.dark ? 0.28 : 0.68, s.alpha * 1.2));
  }
  for (const p of feats.pores) {
    for (const [ox, oy] of wrapOffsets(p.x, p.y, 6, size)) {
      ctx.fillStyle = grey(p.dark ? 0.3 : 0.66, p.alpha);
      ctx.fillRect(ox, oy, p.len, randRange(rng, 0.5, 1.4));
    }
  }

  // Chisel gouges: carved hollows.
  for (const gch of feats.gouges) {
    for (const [ox, oy] of wrapOffsets(gch.x, gch.y, gch.len, size)) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(gch.slope);
      ctx.beginPath();
      ctx.moveTo(-gch.len / 2, 0);
      ctx.quadraticCurveTo(0, -gch.width, gch.len / 2, 0);
      ctx.strokeStyle = grey(0.22, gch.a * 1.4);
      ctx.lineWidth = gch.width;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-gch.len / 2, gch.width * 1.1);
      ctx.quadraticCurveTo(0, gch.width * 0.6, gch.len / 2, gch.width * 1.1);
      ctx.strokeStyle = grey(0.7, gch.a * 0.6);
      ctx.lineWidth = gch.width * 0.5;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Knot rings -> ridges and a sunken pitch core.
  for (const k of feats.knots) {
    for (const [ox, oy] of wrapOffsets(k.x, k.y, size * 0.1, size)) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(k.rot);
      for (let i = 0; i < k.rings; i++) {
        const t = i / k.rings;
        const rx = k.w * (0.5 + t * 2.1);
        const ry = k.h * (0.5 + t * 2.1);
        ctx.beginPath();
        ctx.ellipse(
          Math.sin(i * 1.7 + k.spiral) * k.w * k.distort,
          Math.cos(i * 1.3) * k.h * k.distort,
          rx,
          ry,
          0,
          0,
          TAU
        );
        ctx.strokeStyle = grey(i % 2 ? 0.34 : 0.64, 0.55);
        ctx.lineWidth = randRange(rng, 0.8, 2.4);
        ctx.stroke();
      }
      const core = ctx.createRadialGradient(0, 0, 0, 0, 0, k.w * 1.15);
      core.addColorStop(0, grey(0.18, 0.85));
      core.addColorStop(0.6, grey(0.3, 0.6));
      core.addColorStop(1, grey(0.45, 0));
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.ellipse(0, 0, k.w * 1.1, k.h * 1.1, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  // Splits sink into the board, with a raised lip (wrapped in both axes).
  for (const crack of feats.cracks) {
    for (const oy of [-size, 0, size]) {
      for (const ox of [-size, 0, size]) {
        ctx.beginPath();
        let first = true;
        for (const [px, py] of crack.points) {
          const yy = py + oy;
          if (first) {
            ctx.moveTo(px + ox, yy);
            first = false;
          } else ctx.lineTo(px + ox, yy);
        }
        ctx.strokeStyle = grey(0.16, clamp(crack.alpha * 1.15, 0, 0.9));
        ctx.lineWidth = crack.width * 1.5;
        ctx.stroke();
      }
    }
  }
  for (const check of feats.checks) {
    for (const [ox, oy] of wrapOffsets(check.x, check.y, check.len, size)) {
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + check.len, oy + check.len * check.slope);
      ctx.strokeStyle = grey(0.3, check.alpha);
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  // Nail holes: deep pits with a little raised burr.
  for (const n of feats.nails) {
    wrappedBlob(ctx, size, n.x, n.y, n.r * 3.2, [
      [0, grey(0.1, 0.9)],
      [0.45, grey(0.26, 0.6)],
      [1, grey(0.5, 0)],
    ]);
    for (const [ox, oy] of wrapOffsets(n.x, n.y, n.r * 3, size)) {
      ctx.beginPath();
      ctx.arc(ox, oy, n.r * 1.4, 0, TAU);
      ctx.strokeStyle = grey(0.68, 0.35);
      ctx.lineWidth = Math.max(0.8, n.r * 0.5);
      ctx.stroke();
    }
  }

  // Salt crystal blooms sit proud of the surface.
  for (const cluster of feats.salt) {
    for (const p of cluster) {
      for (const [ox, oy] of wrapOffsets(p.x, p.y, p.r * 2, size)) {
        ctx.fillStyle = grey(0.62, p.a * 1.6);
        ctx.beginPath();
        ctx.arc(ox, oy, p.r, 0, TAU);
        ctx.fill();
      }
    }
  }

  // Micro relief so raking light always has something to catch.
  overlayNoise(ctx, noiseCanvas('woodMicro', { cells: 34, octaves: 3, seed: 83 }), size, 0.34, 'overlay');
}

function paintWoodRough(ctx, size, feats, rng, opts) {
  ctx.fillStyle = grey(opts.dryRough ?? 0.82);
  ctx.fillRect(0, 0, size, size);
  overlayNoise(ctx, noiseCanvas('roughGrain', { cells: 12, octaves: 4, seed: 91 }), size, 0.3, 'overlay');
  overlayNoise(ctx, noiseCanvas('roughWet', { cells: 3, octaves: 4, seed: 97 }), size, opts.wetness ?? 0.55, 'multiply');

  // Wet streaks are the smoothest (darkest) parts.
  for (const s of feats.streaks) {
    wrappedBandX(ctx, size, s.x, s.w, (bx) => {
      const g = ctx.createLinearGradient(bx - s.w, 0, bx + s.w, 0);
      g.addColorStop(0, grey(0.62, 0));
      g.addColorStop(0.5, grey(0.28, s.a * 5.5));
      g.addColorStop(1, grey(0.62, 0));
      ctx.fillStyle = g;
      ctx.fillRect(bx - s.w, 0, s.w * 2, size);
    });
  }
  for (const stain of feats.stains) {
    wrappedBlob(ctx, size, stain.x, stain.y, stain.r, [
      [0, grey(0.3, stain.a * 3.4)],
      [1, grey(0.3, 0)],
    ]);
  }
  // Grain lines hold water: slightly smoother.
  for (const spec of feats.grain) {
    strokeGrain(ctx, size, spec, () => grey(0.5, spec.alpha * 1.1));
  }
  // Splits and nail holes read as sharp, wet (smooth) spots.
  for (const crack of feats.cracks) {
    for (const oy of [-size, 0, size]) {
      for (const ox of [-size, 0, size]) {
        ctx.beginPath();
        let first = true;
        for (const [px, py] of crack.points) {
          const yy = py + oy;
          if (first) {
            ctx.moveTo(px + ox, yy);
            first = false;
          } else ctx.lineTo(px + ox, yy);
        }
        ctx.strokeStyle = grey(0.22, crack.alpha);
        ctx.lineWidth = crack.width * 1.3;
        ctx.stroke();
      }
    }
  }
  for (const n of feats.nails) {
    wrappedBlob(ctx, size, n.x, n.y, n.r * 2.2, [
      [0, grey(0.2, 0.9)],
      [1, grey(0.2, 0)],
    ]);
  }
  // Salt is chalky rough.
  for (const cluster of feats.salt) {
    for (const p of cluster) {
      ctx.fillStyle = grey(1, p.a * 1.4);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, TAU);
      ctx.fill();
    }
  }
}

function paintWoodSheen(ctx, size, rng) {
  ctx.fillStyle = grey(0.86);
  ctx.fillRect(0, 0, size, size);
  overlayNoise(ctx, noiseCanvas('sheenBroad', { cells: 7, octaves: 4, seed: 113 }), size, 0.3, 'overlay');
  // Worn, waxed patches where hands and cloth touch the boards.
  for (let i = 0; i < 26; i++) {
    wrappedBlob(ctx, size, rng() * size, rng() * size, randRange(rng, size * 0.03, size * 0.16), [
      [0, grey(0.52, randRange(rng, 0.12, 0.4))],
      [1, grey(0.52, 0)],
    ]);
  }
  // Softer grain relief.
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.globalCompositeOperation = 'overlay';
  ctx.strokeStyle = grey(0.45);
  ctx.lineWidth = 1;
  for (let i = 0; i < 60; i++) {
    const y = rng() * size;
    ctx.beginPath();
    for (let x = 0; x <= size; x += size / 10) ctx.lineTo(x, y + Math.sin(x * 0.02 + i) * 3);
    ctx.stroke();
  }
  ctx.restore();
}

function paintWoodPatch(opts) {
  const size = opts.size ?? 1024;
  const rng = mulberry32(opts.seed);
  const palette = WOOD_PALETTES[opts.warm ? 'warm' : 'weathered'];
  const feats = woodFeatures(rng, size, opts);

  const [colorCanvas, colorCtx] = makeCanvas(size);
  paintWoodColor(colorCtx, size, feats, palette, mulberry32(opts.seed + 1), opts);

  const hSize = opts.bumpSize ?? 512;
  const [heightCanvas, heightCtx] = makeCanvas(hSize);
  heightCtx.scale(hSize / size, hSize / size);
  paintWoodHeight(heightCtx, size, feats, mulberry32(opts.seed + 2), opts);

  const roughSize = 512;
  const [roughCanvas, roughCtx] = makeCanvas(roughSize);
  roughCtx.scale(roughSize / size, roughSize / size);
  if (opts.warm) {
    const [sheenCanvas, sheenCtx] = makeCanvas(roughSize);
    paintWoodSheen(sheenCtx, roughSize, mulberry32(opts.seed + 3));
    return { color: colorCanvas, bump: heightCanvas, rough: sheenCanvas };
  }
  paintWoodRough(roughCtx, size, feats, mulberry32(opts.seed + 3), opts);
  return { color: colorCanvas, bump: heightCanvas, rough: roughCanvas };
}

// ---------------------------------------------------------------------------
// Canvas fabric: umbrella canopy / tarps / clothing
// ---------------------------------------------------------------------------

function paintFabric(opts = {}) {
  const size = 512;
  const seed = opts.seed ?? 21;
  const rng = mulberry32(seed);
  const base = opts.base ?? '#b39a7c';
  const seamColor = opts.seamColor ?? '#6d5138';
  const threadLight = opts.threadLight ?? '#d9c7a6';
  const [canvas, ctx] = makeCanvas(size);
  const [bumpCanvas, bumpCtx] = makeCanvas(size);
  const [roughCanvas, roughCtx] = makeCanvas(size);

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = grey(0.5);
  bumpCtx.fillRect(0, 0, size, size);
  roughCtx.fillStyle = grey(0.86);
  roughCtx.fillRect(0, 0, size, size);

  overlayNoise(ctx, noiseCanvas('fabricTone', { cells: 5, octaves: 4, seed: seed + 1 }), size, 0.34, 'soft-light');
  overlayNoise(bumpCtx, noiseCanvas('fabricTone', { cells: 5, octaves: 4, seed: seed + 1 }), size, 0.24, 'overlay');
  overlayNoise(roughCtx, noiseCanvas('fabricTone', { cells: 6, octaves: 3, seed: seed + 2 }), size, 0.3, 'overlay');
  // Fine canvas speckle: the dominant "it is cloth" cue at night.
  overlayNoise(ctx, noiseCanvas('fabricSpeckle', { cells: 46, octaves: 3, seed: seed + 7 }), size, 0.3, 'overlay');
  overlayNoise(ctx, noiseCanvas('fabricSpeckle', { cells: 90, octaves: 2, seed: seed + 8, size: 256 }), size, 0.2, 'overlay');

  // --- per-panel tone: ten independently weathered canvas gores ----------
  const panels = 10;
  const panelH = size / panels;
  for (let p = 0; p < panels; p++) {
    const y = p * panelH;
    const tone = randRange(rng, -0.1, 0.1);
    const toneHex = tone > 0 ? '#f6e8ce' : '#34261c';
    const g = ctx.createLinearGradient(0, y, 0, y + panelH);
    g.addColorStop(0, rgba(toneHex, Math.abs(tone) * 0.35));
    g.addColorStop(0.5, rgba(toneHex, Math.abs(tone)));
    g.addColorStop(1, rgba(toneHex, Math.abs(tone) * 0.35));
    ctx.fillStyle = g;
    ctx.fillRect(0, y, size, panelH);
    // Dirt collects in the centre of each panel.
    wrappedBlob(
      ctx,
      size,
      randRange(rng, size * 0.2, size * 0.9),
      y + panelH * randRange(rng, 0.25, 0.75),
      randRange(rng, size * 0.08, size * 0.22),
      [
        [0, rgba('#2c2118', randRange(rng, 0.04, 0.14))],
        [1, rgba('#2c2118', 0)],
      ]
    );
  }
  // Wet-soaked creases between the gores.
  for (let p = 0; p < panels; p++) {
    const y = p * panelH;
    const g = ctx.createLinearGradient(0, y - 9, 0, y + 9);
    g.addColorStop(0, rgba('#241a13', 0));
    g.addColorStop(0.5, rgba('#241a13', 0.16));
    g.addColorStop(1, rgba('#241a13', 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, y - 9, size, 18);
  }

  // --- plain weave -------------------------------------------------------
  const pitch = 4; // px per thread: chunky enough to read at 6 m
  const rows = size / pitch;
  for (let j = 0; j < rows; j++) {
    const b = randRange(rng, -0.1, 0.1);
    const y = j * pitch;
    ctx.fillStyle = b > 0 ? `rgba(255,246,228,${b})` : `rgba(58,42,30,${-b})`;
    ctx.fillRect(0, y, size, pitch - 1);
    const hb = 0.5 + b * 2.4;
    bumpCtx.fillStyle = grey(hb, 0.7);
    bumpCtx.fillRect(0, y, size, pitch - 1);
  }
  for (let i = 0; i < size / pitch; i++) {
    const x = i * pitch;
    const b = randRange(rng, -0.11, 0.11);
    ctx.fillStyle = b > 0 ? `rgba(255,246,228,${b})` : `rgba(50,36,26,${-b})`;
    ctx.fillRect(x, 0, 2, size);
    bumpCtx.fillStyle = grey(0.5 + b * 2.2, 0.75);
    bumpCtx.fillRect(x, 0, 1.4, size);
    // Weft shadow in the gap.
    bumpCtx.fillStyle = grey(0.28, 0.5);
    bumpCtx.fillRect(x + 2, 0, 1.2, size);
  }

  // Slub / thread irregularity.
  for (let i = 0; i < 260; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = randRange(rng, 3, 16);
    const horizontal = rng() > 0.45;
    ctx.fillStyle = rng() > 0.5 ? rgba(threadLight, randRange(rng, 0.04, 0.12)) : rgba('#40302a', randRange(rng, 0.03, 0.1));
    ctx.fillRect(x, y, horizontal ? len : 1.5, horizontal ? 1.5 : len);
  }

  // --- panel seams (radial on the umbrella, stitched) --------------------
  for (let p = 0; p < panels; p++) {
    const y = (p / panels) * size;
    // Shadowed valley.
    const g = ctx.createLinearGradient(0, y - 9, 0, y + 9);
    g.addColorStop(0, rgba(seamColor, 0));
    g.addColorStop(0.5, rgba(seamColor, 0.44));
    g.addColorStop(1, rgba(seamColor, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, y - 9, size, 18);
    // Raised welt beside it.
    ctx.fillStyle = rgba(mixHex(base, threadLight, 0.4), 0.16);
    ctx.fillRect(0, y - 3.5, size, 1.6);
    // Stitch dashes.
    for (let x = 2; x < size; x += 9) {
      ctx.fillStyle = rgba(threadLight, randRange(rng, 0.3, 0.6));
      ctx.fillRect(x, y - 2.6, 4.5, 1.1);
      ctx.fillRect(x + 4, y + 1.6, 4.5, 1.1);
    }
    // Bump: valley sinks, welt rises, stitches rise.
    const bg = bumpCtx.createLinearGradient(0, y - 7, 0, y + 7);
    bg.addColorStop(0, grey(0.5, 0));
    bg.addColorStop(0.5, grey(0.3, 0.6));
    bg.addColorStop(1, grey(0.5, 0));
    bumpCtx.fillStyle = bg;
    bumpCtx.fillRect(0, y - 7, size, 14);
    bumpCtx.fillStyle = grey(0.66, 0.4);
    bumpCtx.fillRect(0, y - 3.5, size, 1.6);
    for (let x = 2; x < size; x += 9) {
      bumpCtx.fillStyle = grey(0.72, 0.45);
      bumpCtx.fillRect(x, y - 2.6, 4.5, 1.1);
      bumpCtx.fillRect(x + 4, y + 1.6, 4.5, 1.1);
    }
    roughCtx.fillStyle = grey(0.62, 0.35);
    roughCtx.fillRect(0, y - 4, size, 8);
  }

  // --- rim stitching ring and hem shading --------------------------------
  const rimX = size * 0.9;
  for (let y = 2; y < size; y += 9) {
    ctx.fillStyle = rgba(threadLight, randRange(rng, 0.22, 0.45));
    ctx.fillRect(rimX - 2.6, y, 1.1, 4.5);
    ctx.fillRect(rimX + 1.6, y + 4, 1.1, 4.5);
    bumpCtx.fillStyle = grey(0.7, 0.4);
    bumpCtx.fillRect(rimX - 2.6, y, 1.1, 4.5);
    bumpCtx.fillRect(rimX + 1.6, y + 4, 1.1, 4.5);
  }
  const rim = ctx.createLinearGradient(rimX - 18, 0, size, 0);
  rim.addColorStop(0, rgba('#3a2b1e', 0));
  rim.addColorStop(1, rgba('#2a2119', 0.5));
  ctx.fillStyle = rim;
  ctx.fillRect(rimX - 18, 0, size - rimX + 18, size);
  const wetRim = roughCtx.createLinearGradient(rimX - 30, 0, size, 0);
  wetRim.addColorStop(0, grey(0.7, 0));
  wetRim.addColorStop(1, grey(0.34, 0.55));
  roughCtx.fillStyle = wetRim;
  roughCtx.fillRect(rimX - 30, 0, size - rimX + 30, size);

  // --- stains, mildew, salt, sun fade ------------------------------------
  for (let i = 0; i < 22; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = randRange(rng, size * 0.02, size * 0.13);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba('#3a2c22', randRange(rng, 0.04, 0.16)));
    g.addColorStop(1, rgba('#3a2c22', 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    const rg = roughCtx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, grey(0.4, 0.25));
    rg.addColorStop(1, grey(0.4, 0));
    roughCtx.fillStyle = rg;
    roughCtx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 90; i++) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.fillStyle =
      rng() > 0.4 ? rgba('#efe4cd', randRange(rng, 0.03, 0.1)) : rgba('#31251c', randRange(rng, 0.03, 0.09));
    ctx.fillRect(x, y, randRange(rng, 0.6, 2.4), randRange(rng, 0.6, 2.4));
  }
  // Frayed threads near the rim.
  for (let i = 0; i < 40; i++) {
    const x = randRange(rng, size * 0.93, size);
    const y = rng() * size;
    ctx.strokeStyle = rgba(threadLight, randRange(rng, 0.1, 0.3));
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + randRange(rng, 2, 9), y + randRange(rng, -3, 3));
    ctx.stroke();
  }

  return { color: canvas, bump: bumpCanvas, rough: roughCanvas };
}

// ---------------------------------------------------------------------------
// Plaid wool throw
// ---------------------------------------------------------------------------

function paintPlaid(seed = 33) {
  const size = 512;
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(size);
  const [bumpCanvas, bumpCtx] = makeCanvas(size);
  const [roughCanvas, roughCtx] = makeCanvas(size);

  ctx.fillStyle = '#495654';
  ctx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = grey(0.5);
  bumpCtx.fillRect(0, 0, size, size);
  roughCtx.fillStyle = grey(0.95);
  roughCtx.fillRect(0, 0, size, size);
  overlayNoise(ctx, noiseCanvas('plaidTone', { cells: 6, octaves: 4, seed: seed + 1 }), size, 0.32, 'soft-light');
  overlayNoise(bumpCtx, noiseCanvas('plaidTone', { cells: 8, octaves: 4, seed: seed + 1 }), size, 0.18, 'overlay');

  // Warp / weft stripes with multiply so crossings deepen.
  const bands = [
    { at: 0.18, w: 0.09, c: '#6d4438' },
    { at: 0.5, w: 0.15, c: '#8a6d50' },
    { at: 0.82, w: 0.065, c: '#7a453a' },
  ];
  const paintBands = (vertical) => {
    for (const b of bands) {
      const w = b.w * size;
      const p = b.at * size;
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = b.c;
      if (vertical) ctx.fillRect(p - w / 2, 0, w, size);
      else ctx.fillRect(0, p - w / 2, size, w);
      ctx.restore();
    }
  };
  paintBands(true);
  paintBands(false);

  // Thin accent lines of the set.
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgba(198,180,148,0.5)';
  for (let i = 0; i < size; i += size / 15) {
    ctx.fillRect(i, 0, 2.5, size);
    ctx.fillRect(0, i, size, 2.5);
  }
  ctx.fillStyle = 'rgba(22,28,30,0.38)';
  for (let i = 0; i < size; i += size / 64) {
    ctx.fillRect(i, 0, 1, size);
    ctx.fillRect(0, i, size, 1);
  }
  ctx.restore();

  // Twill weave: diagonal ridges.
  for (let i = -size; i <= size; i += 5) {
    ctx.save();
    ctx.globalAlpha = 0.1;
    ctx.strokeStyle = i % 10 === 0 ? '#e8dcc2' : '#26302f';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();
    ctx.restore();
    bumpCtx.save();
    bumpCtx.globalCompositeOperation = 'overlay';
    bumpCtx.strokeStyle = i % 10 === 0 ? grey(0.62, 0.5) : grey(0.38, 0.5);
    bumpCtx.lineWidth = 2;
    bumpCtx.beginPath();
    bumpCtx.moveTo(i, 0);
    bumpCtx.lineTo(i + size, size);
    bumpCtx.stroke();
    bumpCtx.restore();
  }

  // Brushed wool fibres.
  for (let i = 0; i < 700; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = randRange(rng, 2, 10);
    ctx.strokeStyle = rng() > 0.45 ? rgba('#e4d8be', randRange(rng, 0.03, 0.1)) : rgba('#202a29', randRange(rng, 0.03, 0.09));
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + randRange(rng, -1.5, 1.5));
    ctx.stroke();
  }

  // Stains and wear.
  for (let i = 0; i < 30; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = randRange(rng, size * 0.015, size * 0.1);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba('#191a16', randRange(rng, 0.04, 0.13)));
    g.addColorStop(1, rgba('#191a16', 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Worn thin spots (lighter, rougher).
  for (let i = 0; i < 12; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = randRange(rng, 4, 20);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(210,198,174,0.16)');
    g.addColorStop(1, 'rgba(210,198,174,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return { color: canvas, bump: bumpCanvas, rough: roughCanvas };
}

// ---------------------------------------------------------------------------
// Woven rug
// ---------------------------------------------------------------------------

function paintRug(seed = 44) {
  const size = 512;
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(size);
  const [bumpCanvas, bumpCtx] = makeCanvas(size);
  const [roughCanvas, roughCtx] = makeCanvas(size);

  // Woven ground.
  ctx.fillStyle = '#4b483f';
  ctx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = grey(0.5);
  bumpCtx.fillRect(0, 0, size, size);
  roughCtx.fillStyle = grey(0.96);
  roughCtx.fillRect(0, 0, size, size);

  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const warp = ((x / cell) | 0) % 2 === 0;
      const v = randRange(rng, -0.16, 0.16) + (warp ? 0.02 : -0.02);
      ctx.fillStyle = v > 0 ? `rgba(238,222,196,${v})` : `rgba(16,15,12,${-v})`;
      ctx.fillRect(x, y, cell - 1, cell - 1);
      bumpCtx.fillStyle = grey(0.5 + v * 1.6, 0.55);
      bumpCtx.fillRect(x, y, cell - 1, cell - 1);
    }
  }
  overlayNoise(ctx, noiseCanvas('rugTone', { cells: 8, octaves: 4, seed: seed + 1 }), size, 0.34, 'soft-light');
  overlayNoise(ctx, noiseCanvas('rugDust', { cells: 20, octaves: 3, seed: seed + 2 }), size, 0.16, 'multiply');

  // Braided rows (periodic in x so the tile stays seamless).
  for (let y = cell; y < size; y += cell * 2) {
    const phase = y * 0.37;
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = '#1b1a16';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 10) ctx.lineTo(x, y + Math.sin((x / size) * TAU * 4 + phase) * 2);
    ctx.stroke();
    ctx.restore();
    bumpCtx.save();
    bumpCtx.globalAlpha = 0.5;
    bumpCtx.strokeStyle = grey(0.38);
    bumpCtx.lineWidth = 2.4;
    bumpCtx.beginPath();
    for (let x = 0; x <= size; x += 10) bumpCtx.lineTo(x, y + Math.sin((x / size) * TAU * 4 + phase) * 2);
    bumpCtx.stroke();
    bumpCtx.restore();
  }

  // Border bands.
  const bands = [
    ['#6f5040', 0.075],
    ['#95815f', 0.13],
    ['#55645f', 0.185],
    ['#653d33', 0.235],
  ];
  for (const [c, p] of bands) {
    ctx.strokeStyle = c;
    ctx.globalAlpha = 0.78;
    ctx.lineWidth = size * 0.022;
    ctx.strokeRect(size * p, size * p, size * (1 - p * 2), size * (1 - p * 2));
  }
  ctx.globalAlpha = 1;

  // Faded geometric motifs in the field.
  const cols = ['#a48f6a', '#62756f', '#8d5943', '#b6a688'];
  const motifs = 11;
  for (let i = 0; i < motifs; i++) {
    const cx = randRange(rng, size * 0.26, size * 0.74);
    const cy = randRange(rng, size * 0.26, size * 0.74);
    const w = randRange(rng, 13, 34);
    ctx.strokeStyle = cols[i % cols.length];
    ctx.globalAlpha = randRange(rng, 0.22, 0.5);
    ctx.lineWidth = randRange(rng, 1.5, 4);
    ctx.beginPath();
    ctx.moveTo(cx, cy - w);
    ctx.lineTo(cx + w, cy);
    ctx.lineTo(cx, cy + w);
    ctx.lineTo(cx - w, cy);
    ctx.closePath();
    ctx.stroke();
    if (i % 2 === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, w * 0.34, 0, TAU);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // Wear tracks, spills, pet hair of a long winter.
  for (let i = 0; i < 40; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = randRange(rng, size * 0.015, size * 0.11);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba('#131310', randRange(rng, 0.05, 0.16)));
    g.addColorStop(1, rgba('#131310', 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 16; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = randRange(rng, 6, 26);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(206,194,168,0.13)');
    g.addColorStop(1, 'rgba(206,194,168,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Loose fibres.
  for (let i = 0; i < 180; i++) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.strokeStyle = rng() > 0.4 ? rgba('#d8ccb2', randRange(rng, 0.05, 0.15)) : rgba('#14130f', 0.1);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + randRange(rng, 2, 9), y + randRange(rng, -2, 2));
    ctx.stroke();
  }
  return { color: canvas, bump: bumpCanvas, rough: roughCanvas };
}

// ---------------------------------------------------------------------------
// Paper / sea chart
// ---------------------------------------------------------------------------

function paintPaper(seed = 55) {
  const size = 512;
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(size);
  const [bumpCanvas, bumpCtx] = makeCanvas(size);
  const [roughCanvas, roughCtx] = makeCanvas(size);

  ctx.fillStyle = '#c6b490';
  ctx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = grey(0.5);
  bumpCtx.fillRect(0, 0, size, size);
  roughCtx.fillStyle = grey(0.92);
  roughCtx.fillRect(0, 0, size, size);

  overlayNoise(ctx, noiseCanvas('paperTone', { cells: 4, octaves: 4, seed: seed + 1 }), size, 0.3, 'soft-light');
  overlayNoise(ctx, noiseCanvas('paperFibre', { cells: 60, octaves: 2, seed: seed + 2 }), size, 0.22, 'overlay');
  overlayNoise(bumpCtx, noiseCanvas('paperFibre', { cells: 60, octaves: 2, seed: seed + 2 }), size, 0.3, 'overlay');

  // Fibres.
  for (let i = 0; i < 900; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = randRange(rng, 1, 6);
    const a = rng() * TAU;
    ctx.strokeStyle = rng() > 0.5 ? rgba('#efe2c6', randRange(rng, 0.03, 0.1)) : rgba('#7a5f3f', randRange(rng, 0.03, 0.09));
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }

  // Fold creases (a chart folded too often).
  const creases = [
    [0.5, 0],
    [0.5, Math.PI / 2],
    [0.28, 0.35],
  ];
  for (const [p, angle] of creases) {
    ctx.save();
    ctx.translate(size * (angle === 0 ? 0.5 : p), size * (angle === 0 ? p : 0.5));
    ctx.rotate(angle === 0 ? 0 : Math.PI / 2);
    const g = ctx.createLinearGradient(0, -6, 0, 6);
    g.addColorStop(0, 'rgba(80,62,40,0)');
    g.addColorStop(0.45, 'rgba(80,62,40,0.13)');
    g.addColorStop(0.55, 'rgba(255,248,230,0.16)');
    g.addColorStop(1, 'rgba(80,62,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-size, -6, size * 2, 12);
    ctx.restore();
    bumpCtx.save();
    bumpCtx.translate(size * (angle === 0 ? 0.5 : p), size * (angle === 0 ? p : 0.5));
    bumpCtx.rotate(angle === 0 ? 0 : Math.PI / 2);
    const bg = bumpCtx.createLinearGradient(0, -4, 0, 4);
    bg.addColorStop(0, grey(0.5, 0));
    bg.addColorStop(0.5, grey(0.36, 0.5));
    bg.addColorStop(1, grey(0.5, 0));
    bumpCtx.fillStyle = bg;
    bumpCtx.fillRect(-size, -4, size * 2, 8);
    bumpCtx.restore();
  }

  // Foxing / age spots.
  for (let i = 0; i < 20; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = randRange(rng, 5, 34);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(116,80,42,${randRange(rng, 0.04, 0.13)})`);
    g.addColorStop(1, 'rgba(116,80,42,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Old mug ring.
  const mx = size * 0.24;
  const my = size * 0.3;
  ctx.strokeStyle = 'rgba(96,66,38,0.22)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(mx, my, size * 0.075, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(96,66,38,0.12)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(mx, my, size * 0.079, 0.4, 2.4);
  ctx.stroke();

  // Nautical chart ink.
  ctx.strokeStyle = 'rgba(56,50,40,0.4)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 9; i++) {
    ctx.beginPath();
    ctx.moveTo(0, size * (0.16 + i * 0.085));
    ctx.lineTo(size, size * (0.16 + i * 0.085));
    ctx.stroke();
  }
  for (let i = 0; i < 11; i++) {
    ctx.beginPath();
    ctx.moveTo(size * (0.1 + i * 0.08), 0);
    ctx.lineTo(size * (0.1 + i * 0.08), size);
    ctx.stroke();
  }
  // Coastline.
  ctx.strokeStyle = 'rgba(39,37,31,0.62)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(size * 0.1, size * 0.72);
  ctx.bezierCurveTo(size * 0.28, size * 0.58, size * 0.4, size * 0.82, size * 0.58, size * 0.64);
  ctx.bezierCurveTo(size * 0.68, size * 0.54, size * 0.76, size * 0.6, size * 0.9, size * 0.47);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(size * 0.2, size * 0.32);
  ctx.bezierCurveTo(size * 0.3, size * 0.24, size * 0.38, size * 0.4, size * 0.5, size * 0.32);
  ctx.stroke();
  // Soundings.
  ctx.fillStyle = 'rgba(50,45,36,0.5)';
  ctx.font = 'italic 7px Georgia, serif';
  for (let i = 0; i < 26; i++) {
    ctx.fillText(String(Math.round(randRange(rng, 3, 42))), rng() * size, rng() * size);
  }

  // Compass rose.
  ctx.save();
  ctx.translate(size * 0.76, size * 0.72);
  ctx.strokeStyle = 'rgba(60,52,40,0.42)';
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.07, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.12);
  ctx.lineTo(size * 0.018, 0);
  ctx.lineTo(0, size * 0.12);
  ctx.lineTo(-size * 0.018, 0);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  // Age grade.
  const vg = ctx.createLinearGradient(0, 0, size, size);
  vg.addColorStop(0, 'rgba(255,248,232,0.08)');
  vg.addColorStop(0.5, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(70,52,32,0.2)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, size, size);
  return { color: canvas, bump: bumpCanvas, rough: roughCanvas };
}

// ---------------------------------------------------------------------------
// Wet storm rock
// ---------------------------------------------------------------------------

function rockFeatures(rng, size) {
  const feats = { strata: [], cracks: [], pits: [], lichen: [], veins: [], barnacle: [] };
  for (let i = 0; i < 13; i++) {
    feats.strata.push({
      y: rng() * size,
      h: randRange(rng, size * 0.012, size * 0.085),
      amp: randRange(rng, size * 0.004, size * 0.024),
      freq: 1 + Math.floor(rng() * 3),
      phase: rng() * TAU,
      light: rng() > 0.5,
      alpha: randRange(rng, 0.1, 0.3),
    });
  }
  for (let c = 0; c < 22; c++) {
    const points = [];
    let x = rng() * size;
    let y = rng() * size;
    const angle = rng() * TAU;
    const steps = Math.round(randRange(rng, 5, 14));
    for (let s = 0; s < steps; s++) {
      x += Math.cos(angle) * randRange(rng, size * 0.02, size * 0.08);
      y += Math.sin(angle) * randRange(rng, size * 0.02, size * 0.08);
      points.push([(x + size * 2) % size, (y + size * 2) % size]);
    }
    feats.cracks.push({
      points,
      width: randRange(rng, 1.2, 4.2),
      alpha: randRange(rng, 0.4, 0.85),
      branch: rng() > 0.4,
    });
  }
  for (let p = 0; p < 420; p++) {
    feats.pits.push({
      x: rng() * size,
      y: rng() * size,
      r: randRange(rng, size * 0.0012, size * 0.007),
      alpha: randRange(rng, 0.1, 0.38),
      light: rng() > 0.62,
    });
  }
  for (let l = 0; l < 40; l++) {
    feats.lichen.push({
      x: rng() * size,
      y: rng() * size,
      r: randRange(rng, size * 0.005, size * 0.032),
      alpha: randRange(rng, 0.07, 0.26),
    });
  }
  for (let v = 0; v < 12; v++) {
    const points = [];
    let x = rng() * size;
    let y = rng() * size;
    const angle = randRange(rng, -0.5, 0.5);
    for (let s = 0; s < 12; s++) {
      x += randRange(rng, size * 0.01, size * 0.05);
      y += Math.sin(s * 1.4 + angle) * size * 0.008 + angle * 6;
      points.push([x, y]);
    }
    feats.veins.push({ points, width: randRange(rng, 0.8, 2.6), alpha: randRange(rng, 0.08, 0.26) });
  }
  for (let b = 0; b < 60; b++) {
    feats.barnacle.push({
      x: rng() * size,
      y: randRange(rng, size * 0.6, size),
      r: randRange(rng, size * 0.0015, size * 0.005),
      alpha: randRange(rng, 0.1, 0.35),
    });
  }
  return feats;
}

function paintRock(seed = 77) {
  const size = 1024;
  const rng = mulberry32(seed);
  const feats = rockFeatures(rng, size);
  const [canvas, ctx] = makeCanvas(size);
  const [bumpCanvas, bumpCtx] = makeCanvas(512);
  const [roughCanvas, roughCtx] = makeCanvas(256);
  bumpCtx.scale(0.5, 0.5);
  roughCtx.scale(0.25, 0.25);

  ctx.fillStyle = '#5f6360';
  ctx.fillRect(0, 0, size, size);
  overlayNoise(ctx, noiseCanvas('rockBroad', { cells: 3, octaves: 5, seed: seed + 1 }), size, 0.46, 'overlay');
  overlayNoise(ctx, noiseCanvas('rockMid', { cells: 8, octaves: 4, seed: seed + 2 }), size, 0.4, 'overlay');
  overlayNoise(ctx, noiseCanvas('rockGrain', { cells: 22, octaves: 3, seed: seed + 6 }), size, 0.24, 'overlay');
  overlayNoise(ctx, noiseCanvas('rockFine', { cells: 52, octaves: 2, seed: seed + 3 }), size, 0.13, 'overlay');

  // Bedding planes.
  for (const s of feats.strata) {
    const g = ctx.createLinearGradient(0, s.y - s.h, 0, s.y + s.h);
    const c = s.light ? '#8d8b82' : '#3c403d';
    g.addColorStop(0, rgba(c, 0));
    g.addColorStop(0.5, rgba(c, s.alpha));
    g.addColorStop(1, rgba(c, 0));
    ctx.save();
    ctx.translate(0, s.y);
    ctx.rotate(randRange(rng, -0.05, 0.05));
    ctx.fillStyle = g;
    ctx.fillRect(-size * 0.2, -s.h, size * 1.4, s.h * 2);
    ctx.restore();
    // Wavy bedding edge.
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = rgba('#2b2f2d', s.alpha * 0.9);
    ctx.lineWidth = randRange(rng, 0.8, 2);
    ctx.beginPath();
    for (let x = -8; x <= size + 8; x += 12) {
      ctx.lineTo(x, s.y + Math.sin((x / size) * TAU * s.freq + s.phase) * s.amp);
    }
    ctx.stroke();
    ctx.restore();
    // Bump ridge.
    bumpCtx.save();
    bumpCtx.globalAlpha = 0.6;
    bumpCtx.strokeStyle = s.light ? grey(0.62) : grey(0.4);
    bumpCtx.lineWidth = randRange(rng, 1, 3);
    bumpCtx.beginPath();
    for (let x = -8; x <= size + 8; x += 12) {
      bumpCtx.lineTo(x, s.y + Math.sin((x / size) * TAU * s.freq + s.phase) * s.amp);
    }
    bumpCtx.stroke();
    bumpCtx.restore();
  }

  // Fracture network.
  const drawCracks = (target, heightMode) => {
    for (const crack of feats.cracks) {
      for (const oy of [-size, 0, size]) {
        for (const ox of [-size, 0, size]) {
          target.beginPath();
          let first = true;
          for (const [px, py] of crack.points) {
            const x = px + ox;
            const y = py + oy;
            if (first) {
              target.moveTo(x, y);
              first = false;
            } else target.lineTo(x, y);
          }
          target.strokeStyle = heightMode ? grey(0.22, clamp(crack.alpha * 1.2, 0, 0.9)) : rgba('#141716', crack.alpha);
          target.lineWidth = crack.width * (heightMode ? 1.3 : 1);
          target.stroke();
        }
      }
    }
  };
  drawCracks(ctx, false);
  drawCracks(bumpCtx, true);

  // Pitting / vesicles.
  for (const p of feats.pits) {
    for (const [ox, oy] of wrapOffsets(p.x, p.y, p.r * 2, size)) {
      ctx.fillStyle = p.light ? rgba('#a9a79c', p.alpha) : rgba('#1b1e1d', p.alpha);
      ctx.beginPath();
      ctx.arc(ox, oy, p.r, 0, TAU);
      ctx.fill();
      bumpCtx.fillStyle = p.light ? grey(0.66, p.alpha) : grey(0.3, p.alpha);
      bumpCtx.beginPath();
      bumpCtx.arc(ox, oy, p.r, 0, TAU);
      bumpCtx.fill();
    }
  }

  // Mineral veins (wrapped so they never stop at the tile border).
  for (const v of feats.veins) {
    for (const oy of [-size, 0, size]) {
      for (const ox of [-size, 0, size]) {
        ctx.save();
        ctx.globalAlpha = v.alpha;
        ctx.strokeStyle = '#b9b6a8';
        ctx.lineWidth = v.width;
        ctx.beginPath();
        let first = true;
        for (const [x, y] of v.points) {
          if (first) {
            ctx.moveTo(x + ox, y + oy);
            first = false;
          } else ctx.lineTo(x + ox, y + oy);
        }
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // Lichen on the upper faces.
  for (const l of feats.lichen) {
    wrappedBlob(ctx, size, l.x, l.y, l.r, [
      [0, rgba('#59634a', l.alpha)],
      [0.55, rgba('#4b5440', l.alpha * 0.5)],
      [1, rgba('#4b5440', 0)],
    ]);
  }

  // Barnacle ring near the water line (bottom of the spherical UV).
  for (const b of feats.barnacle) {
    for (const [ox, oy] of wrapOffsets(b.x, b.y, b.r * 2, size)) {
      ctx.fillStyle = rgba('#c8c2ae', b.alpha);
      ctx.beginPath();
      ctx.arc(ox, oy, b.r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = rgba('#6d6a5c', b.alpha * 0.8);
      ctx.beginPath();
      ctx.arc(ox, oy, b.r * 0.45, 0, TAU);
      ctx.fill();
    }
  }

  // Wet: the lower half of the rock is soaked dark and glossy.
  const wet = ctx.createLinearGradient(0, size * 0.15, 0, size);
  wet.addColorStop(0, 'rgba(6,10,11,0)');
  wet.addColorStop(0.55, 'rgba(6,10,11,0.18)');
  wet.addColorStop(1, 'rgba(4,7,8,0.55)');
  ctx.fillStyle = wet;
  ctx.fillRect(0, 0, size, size);
  const wetRough = roughCtx.createLinearGradient(0, 0, 0, size);
  wetRough.addColorStop(0, grey(0.92, 0));
  wetRough.addColorStop(0.35, grey(0.88, 0.5));
  wetRough.addColorStop(1, grey(0.3, 0.85));
  roughCtx.fillStyle = wetRough;
  roughCtx.fillRect(0, 0, size, size);
  overlayNoise(roughCtx, noiseCanvas('rockRough', { cells: 6, octaves: 4, seed: seed + 5 }), size, 0.4, 'overlay');

  // Micro relief.
  overlayNoise(bumpCtx, noiseCanvas('rockMicro', { cells: 46, octaves: 3, seed: seed + 4 }), size, 0.4, 'overlay');
  return { color: canvas, bump: bumpCanvas, rough: roughCanvas };
}

// ---------------------------------------------------------------------------
// Rock surface detail layers for the triplanar boulder shader
//
// References (CC0, art direction / procedural approximation):
//   Poly Haven "coast_sand_rocks_02" --?https://polyhaven.com/a/coast_sand_rocks_02
//   Poly Haven "rock_lichen_02"      --?https://polyhaven.com/a/rock_lichen_02
// The embedded photo colour/rough/AO/height maps live in util/cc0-textures.js;
// these two layers are the procedural lichen + macro variation that the shader
// blends on top so one stone tile never repeats obviously on the big boulder.
// ---------------------------------------------------------------------------

/** R = damp moss clumps, G = pale lichen crust, B = fine speckle. Tileable. */
function paintRockLichen(seed = 211) {
  const size = 512;
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(size);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  // Additive pure-channel drawing: one channel per lichen type and no
  // getImageData readback (readbacks stall the accelerated canvas for hundreds
  // of ms at boot).
  ctx.globalCompositeOperation = 'lighter';

  // Damp moss that hugs cracks: soft core + broken lobes in the red channel.
  for (let cluster = 0; cluster < 18; cluster++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const spread = randRange(rng, size * 0.025, size * 0.12);
    const coreA = randRange(rng, 0.1, 0.26);
    for (const [ox, oy] of wrapOffsets(cx, cy, spread, size)) {
      const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, spread);
      g.addColorStop(0, `rgba(255,0,0,${coreA})`);
      g.addColorStop(0.6, `rgba(255,0,0,${coreA * 0.45})`);
      g.addColorStop(1, 'rgba(255,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(ox - spread, oy - spread, spread * 2, spread * 2);
    }
    const lobes = Math.round(randRange(rng, 16, 40));
    for (let l = 0; l < lobes; l++) {
      const x = cx + randRange(rng, -1, 1) * spread;
      const y = cy + randRange(rng, -1, 1) * spread * 0.85;
      const r = randRange(rng, size * 0.002, size * 0.012);
      ctx.fillStyle = `rgba(${Math.round(randRange(rng, 140, 255))},0,0,${randRange(rng, 0.1, 0.32)})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
  }

  // Pale crust lichen: flatter, greener channel, broken rims.
  for (let patch = 0; patch < 14; patch++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const r = randRange(rng, size * 0.014, size * 0.055);
    for (const [ox, oy] of wrapOffsets(cx, cy, r, size)) {
      const g = ctx.createRadialGradient(ox, oy, r * 0.2, ox, oy, r);
      g.addColorStop(0, `rgba(0,255,0,${randRange(rng, 0.14, 0.4)})`);
      g.addColorStop(0.65, `rgba(0,255,0,${randRange(rng, 0.07, 0.2)})`);
      g.addColorStop(1, 'rgba(0,255,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(ox, oy, r, r * randRange(rng, 0.55, 1), rng() * TAU, 0, TAU);
      ctx.fill();
    }
    for (let l = 0; l < Math.round(randRange(rng, 10, 26)); l++) {
      const x = cx + randRange(rng, -1, 1) * r;
      const y = cy + randRange(rng, -1, 1) * r * 0.8;
      ctx.fillStyle = `rgba(0,${Math.round(randRange(rng, 120, 255))},0,${randRange(rng, 0.08, 0.24)})`;
      ctx.beginPath();
      ctx.arc(x, y, randRange(rng, 0.6, 3.4), 0, TAU);
      ctx.fill();
    }
  }

  // Fine speckle: tiny lichen dots / salt crystals in the blue channel.
  for (let i = 0; i < 520; i++) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.fillStyle = `rgba(0,0,${Math.round(randRange(rng, 120, 255))},${randRange(rng, 0.1, 0.5)})`;
    ctx.beginPath();
    ctx.arc(x, y, randRange(rng, 0.5, 2.2), 0, TAU);
    ctx.fill();
  }

  // Break the clumps into organic patches (all channels, cheap multiply).
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.55;
  ctx.drawImage(noiseCanvas('rockLichenNoise', { cells: 9, octaves: 4, seed: seed + 3 }), 0, 0, size, size);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

/** Large soft tonal field used to break tiling and darken crevices. */
function paintRockMacro(seed = 223) {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size);
  overlayNoise(ctx, noiseCanvas('rockMacroA', { cells: 3, octaves: 5, seed, size: 256 }), size, 1, 'overlay');
  overlayNoise(ctx, noiseCanvas('rockMacroB', { cells: 7, octaves: 4, seed: seed + 1, size: 256 }), size, 0.55, 'overlay');
  return canvas;
}

// ---------------------------------------------------------------------------
// Damp moss growth (fuzzy, not painted plastic)
// ---------------------------------------------------------------------------

function paintMoss(seed = 301) {
  const size = 512;
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(size);
  const [bumpCanvas, bumpCtx] = makeCanvas(size);
  ctx.fillStyle = '#39452a';
  ctx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = grey(0.5);
  bumpCtx.fillRect(0, 0, size, size);

  const tones = ['#2c3720', '#44522c', '#56673a', '#6b7c44', '#7e8c4c', '#8f9355', '#4a5233'];
  // Clumpy cushions.
  for (let i = 0; i < 420; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = randRange(rng, size * 0.004, size * 0.03);
    const tone = tones[Math.floor(rng() * tones.length)];
    for (const [ox, oy] of wrapOffsets(x, y, r * 1.8, size)) {
      const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, r);
      g.addColorStop(0, rgba(tone, randRange(rng, 0.25, 0.7)));
      g.addColorStop(0.6, rgba(tone, randRange(rng, 0.12, 0.3)));
      g.addColorStop(1, rgba(tone, 0));
      ctx.fillStyle = g;
      ctx.fillRect(ox - r, oy - r, r * 2, r * 2);
      bumpCtx.fillStyle = grey(0.5 + randRange(rng, 0.06, 0.3), randRange(rng, 0.2, 0.55));
      bumpCtx.beginPath();
      bumpCtx.arc(ox, oy, r * 0.8, 0, TAU);
      bumpCtx.fill();
    }
  }
  // Fuzzy leaflet tips: thousands of short hairs / little pinnate leaves.
  for (let i = 0; i < 5200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const a = rng() * TAU;
    const len = randRange(rng, 1.5, 7);
    const tone = rng() > 0.55 ? '#8a9950' : rng() > 0.35 ? '#5d7038' : '#39472a';
    ctx.strokeStyle = rgba(tone, randRange(rng, 0.14, 0.5));
    ctx.lineWidth = randRange(rng, 0.5, 1.4);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
    bumpCtx.strokeStyle = grey(rng() > 0.4 ? 0.66 : 0.38, randRange(rng, 0.15, 0.5));
    bumpCtx.lineWidth = randRange(rng, 0.6, 1.6);
    bumpCtx.beginPath();
    bumpCtx.moveTo(x, y);
    bumpCtx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    bumpCtx.stroke();
  }
  // Damp dark pockets where water sits, and a few dry brown strands.
  for (let i = 0; i < 40; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = randRange(rng, size * 0.006, size * 0.04);
    wrappedBlob(ctx, size, x, y, r, [
      [0, rgba('#121609', randRange(rng, 0.12, 0.42))],
      [1, rgba('#121609', 0)],
    ]);
  }
  for (let i = 0; i < 160; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = randRange(rng, 2, 9);
    ctx.strokeStyle = rgba(rng() > 0.5 ? '#7a6a3e' : '#4f4630', randRange(rng, 0.15, 0.4));
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + randRange(rng, -3, 3), y - len);
    ctx.stroke();
  }
  // Broad moisture variation.
  overlayNoise(ctx, noiseCanvas('mossTone', { cells: 5, octaves: 4, seed: seed + 1 }), size, 0.32, 'multiply');
  overlayNoise(bumpCtx, noiseCanvas('mossTone', { cells: 8, octaves: 4, seed: seed + 1 }), size, 0.3, 'overlay');
  return { color: canvas, bump: bumpCanvas };
}

// ---------------------------------------------------------------------------
// Wet bark (branches / vines)
// ---------------------------------------------------------------------------

function paintBark(seed = 401) {
  const size = 512;
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(size);
  const [bumpCanvas, bumpCtx] = makeCanvas(size);
  ctx.fillStyle = '#4a3f32';
  ctx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = grey(0.5);
  bumpCtx.fillRect(0, 0, size, size);
  overlayNoise(ctx, noiseCanvas('barkTone', { cells: 4, octaves: 4, seed: seed + 1 }), size, 0.4, 'soft-light');
  overlayNoise(ctx, noiseCanvas('barkGrain', { cells: 30, octaves: 3, seed: seed + 2 }), size, 0.26, 'overlay');

  // Vertical bark ridges: broken, wavy, with dark fissures.
  for (let i = 0; i < 90; i++) {
    const x0 = rng() * size;
    const w = randRange(rng, 1, 5);
    const phase = rng() * TAU;
    const k = 1 + Math.floor(rng() * 2);
    const tone = rng() > 0.5 ? '#6a5b47' : '#2f291f';
    ctx.beginPath();
    bumpCtx.beginPath();
    for (let y = -8; y <= size + 8; y += 6) {
      const x = x0 + Math.sin((y / size) * TAU * k + phase) * 5;
      if (y === -8) {
        ctx.moveTo(x, y);
        bumpCtx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
        bumpCtx.lineTo(x, y);
      }
    }
    ctx.strokeStyle = rgba(tone, randRange(rng, 0.2, 0.5));
    ctx.lineWidth = w;
    ctx.stroke();
    bumpCtx.strokeStyle = grey(tone === '#2f291f' ? 0.28 : 0.66, randRange(rng, 0.3, 0.7));
    bumpCtx.lineWidth = w * 1.3;
    bumpCtx.stroke();
  }
  // Lenticels and peeling flecks.
  for (let i = 0; i < 260; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = randRange(rng, 1, 6);
    const h = randRange(rng, 0.6, 2.2);
    ctx.fillStyle = rng() > 0.5 ? rgba('#8a7a60', randRange(rng, 0.15, 0.4)) : rgba('#1d1913', randRange(rng, 0.2, 0.45));
    ctx.fillRect(x, y, w, h);
    bumpCtx.fillStyle = grey(rng() > 0.5 ? 0.62 : 0.36, 0.4);
    bumpCtx.fillRect(x, y, w, h);
  }
  // Damp streaks and lichen spots.
  for (let i = 0; i < 26; i++) {
    const x = rng() * size;
    const w = randRange(rng, size * 0.004, size * 0.03);
    const g = ctx.createLinearGradient(x - w, 0, x + w, 0);
    g.addColorStop(0, rgba('#16120d', 0));
    g.addColorStop(0.5, rgba('#16120d', randRange(rng, 0.1, 0.35)));
    g.addColorStop(1, rgba('#16120d', 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - w, 0, w * 2, size);
  }
  for (let i = 0; i < 40; i++) {
    wrappedBlob(ctx, size, rng() * size, rng() * size, randRange(rng, 2, 9), [
      [0, rgba('#5c6b40', randRange(rng, 0.1, 0.34))],
      [1, rgba('#5c6b40', 0)],
    ]);
  }
  return { color: canvas, bump: bumpCanvas };
}

// ---------------------------------------------------------------------------
// Vegetation atlases (fern clump, ivy leaves, small storm flowers)
// Alpha-tested cards; UVs are the full 0..1 card. Procedural approximation of
// the damp coastal growth in the refuge's rock cracks.
// ---------------------------------------------------------------------------

function paintFern(seed = 501) {
  const size = 512;
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);

  const rootX = size * 0.5;
  const rootY = size * 0.995;
  const fronds = 7;
  for (let f = 0; f < fronds; f++) {
    const spread = (f / (fronds - 1) - 0.5) * 2.5;
    const angle = -Math.PI / 2 + spread * 0.62 + randRange(rng, -0.1, 0.1);
    const len = size * randRange(rng, 0.34, 0.46);
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const tipX = rootX + dx * len;
    const tipY = rootY + dy * len;
    const bend = randRange(rng, -0.18, 0.18);
    // Rachis.
    ctx.beginPath();
    ctx.moveTo(rootX, rootY);
    ctx.quadraticCurveTo(
      rootX + dx * len * 0.55 - dy * len * bend,
      rootY + dy * len * 0.55 + dx * len * bend,
      tipX,
      tipY
    );
    ctx.strokeStyle = '#4a5f2f';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    const steps = 15;
    for (let i = 0; i < steps; i++) {
      const t = 0.08 + (i / steps) * 0.88;
      const px = rootX + dx * len * t - dy * len * bend * t * 1.6;
      const py = rootY + dy * len * t + dx * len * bend * t * 1.6;
      const leafLen = (1 - t * 0.72) * size * 0.075 + 4;
      for (const side of [-1, 1]) {
        const ang = angle + side * (1.05 - t * 0.3);
        const ex = Math.cos(ang);
        const ey = Math.sin(ang);
        // Pinna: tapered, serrated edge.
        const bx = px;
        const by = py;
        const tx = px + ex * leafLen;
        const ty = py + ey * leafLen;
        const nx = -ey;
        const ny = ex;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        const segs = 4;
        for (let s = 1; s <= segs; s++) {
          const tt = s / segs;
          const wave = (s % 2 === 0 ? 1 : 0.55) * leafLen * 0.16;
          ctx.lineTo(bx + (tx - bx) * tt + nx * wave, by + (ty - by) * tt + ny * wave);
        }
        for (let s = segs - 1; s >= 0; s--) {
          const tt = s / segs;
          const wave = (s % 2 === 0 ? 1 : 0.55) * leafLen * 0.16;
          ctx.lineTo(bx + (tx - bx) * tt - nx * wave * 0.8, by + (ty - by) * tt - ny * wave * 0.8);
        }
        ctx.closePath();
        const dry = rng() < 0.12 + t * 0.3;
        const col = dry
          ? mixHex('#6f6a3a', '#8a7440', rng())
          : mixHex('#31441f', '#7f9346', 0.25 + t * 0.55 + rng() * 0.2);
        const grad = ctx.createLinearGradient(bx, by, tx, ty);
        grad.addColorStop(0, mixHex(col, '#1e2c14', 0.45));
        grad.addColorStop(0.6, col);
        grad.addColorStop(1, mixHex(col, '#9aa75c', 0.25));
        ctx.fillStyle = grad;
        ctx.fill();
        // Midrib.
        ctx.strokeStyle = rgba('#223012', 0.4);
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }
    }
    // Scorched tip on some fronds.
    if (rng() < 0.4) {
      ctx.fillStyle = rgba('#8f8248', 0.4);
      ctx.beginPath();
      ctx.ellipse(tipX, tipY, 4 + rng() * 3, 6 + rng() * 4, angle, 0, TAU);
      ctx.fill();
    }
  }
  // Rain highlights on the upper edges.
  for (let i = 0; i < 90; i++) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.fillStyle = rgba(rng() > 0.4 ? '#b7c47a' : '#5c7038', randRange(rng, 0.1, 0.3));
    ctx.beginPath();
    ctx.arc(x, y, randRange(rng, 0.5, 1.5), 0, TAU);
    ctx.fill();
  }
  return canvas;
}

function paintLeaf(seed = 511) {
  const size = 512;
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);

  const leaves = 7;
  for (let i = 0; i < leaves; i++) {
    const cx = size * randRange(rng, 0.2, 0.8);
    const cy = size * randRange(rng, 0.18, 0.82);
    const r = size * randRange(rng, 0.1, 0.2);
    const rot = rng() * TAU;
    // Stem.
    ctx.strokeStyle = '#4c5a30';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy + r * 1.5);
    ctx.quadraticCurveTo(cx + r * 0.4, cy + r * 0.8, cx, cy);
    ctx.stroke();
    // Ivy-ish 3-lobe leaf.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    const g = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
    const base = mixHex('#2f4420', '#6d8440', rng());
    g.addColorStop(0, mixHex(base, '#9aae66', 0.35));
    g.addColorStop(0.7, base);
    g.addColorStop(1, mixHex(base, '#1c2a12', 0.4));
    ctx.fillStyle = g;
    ctx.beginPath();
    // Three lobes.
    for (let lobe = -1; lobe <= 1; lobe++) {
      const la = lobe * 0.85;
      const tip = r * (lobe === 0 ? 1.0 : 0.78);
      ctx.moveTo(0, r * 0.25);
      ctx.quadraticCurveTo(Math.sin(la) * r * 0.9, -tip * 0.4, Math.sin(la) * tip, -Math.cos(la) * tip);
      ctx.quadraticCurveTo(Math.sin(la) * r * 0.5, -r * 0.1, 0, r * 0.25);
    }
    ctx.fill();
    // Veins.
    ctx.strokeStyle = rgba('#a9bb72', 0.35);
    ctx.lineWidth = 1;
    for (let v = -2; v <= 2; v++) {
      ctx.beginPath();
      ctx.moveTo(0, r * 0.2);
      ctx.lineTo(Math.sin(v * 0.42) * r * 0.85, -Math.cos(v * 0.42) * r * 0.8);
      ctx.stroke();
    }
    ctx.strokeStyle = rgba('#1d2a13', 0.45);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, r * 0.24);
    ctx.lineTo(0, -r * 0.95);
    ctx.stroke();
    // Rain bead / shine.
    ctx.fillStyle = 'rgba(210,226,190,0.16)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.28, -r * 0.35, r * 0.16, r * 0.09, -0.5, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  // A few water droplets on the sheet.
  for (let i = 0; i < 26; i++) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.fillStyle = `rgba(220,232,210,${randRange(rng, 0.05, 0.16)})`;
    ctx.beginPath();
    ctx.arc(x, y, randRange(rng, 0.8, 2.2), 0, TAU);
    ctx.fill();
  }
  return canvas;
}

function paintFlowers(seed = 521) {
  const size = 512;
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);

  const blooms = [
    { cx: 0.3, cy: 0.32, r: 0.07, petal: '#e9e6d6', centre: '#d9b45c' },
    { cx: 0.68, cy: 0.26, r: 0.055, petal: '#f0ecdc', centre: '#c9a24e' },
    { cx: 0.5, cy: 0.58, r: 0.065, petal: '#b9784a', centre: '#6f3f22' },
    { cx: 0.78, cy: 0.7, r: 0.05, petal: '#c98a52', centre: '#5e351c' },
    { cx: 0.2, cy: 0.72, r: 0.045, petal: '#e6e2d2', centre: '#d0a94f' },
  ];
  for (const b of blooms) {
    const cx = b.cx * size;
    const cy = b.cy * size;
    const r = b.r * size;
    // Stem.
    ctx.strokeStyle = '#4d5f31';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy + r * 2.6);
    ctx.quadraticCurveTo(cx + r * 0.5, cy + r * 1.4, cx, cy + r * 0.4);
    ctx.stroke();
    // Small leaves on the stem.
    for (let i = 0; i < 2; i++) {
      const yy = cy + r * (1.6 + i * 0.7);
      ctx.fillStyle = 'rgba(78,98,52,0.9)';
      ctx.beginPath();
      ctx.ellipse(cx + (i ? -1 : 1) * r * 0.55, yy, r * 0.5, r * 0.18, i ? -0.5 : 0.5, 0, TAU);
      ctx.fill();
    }
    // Petals.
    const petals = b.petal === '#b9784a' || b.petal === '#c98a52' ? 4 : 5;
    for (let p = 0; p < petals; p++) {
      const a = (p / petals) * TAU;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      const g = ctx.createLinearGradient(0, 0, 0, -r);
      g.addColorStop(0, mixHex(b.petal, '#6b6355', 0.25));
      g.addColorStop(0.7, b.petal);
      g.addColorStop(1, mixHex(b.petal, '#ffffff', 0.35));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.52, r * 0.3, r * 0.54, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    // Centre.
    const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 0.28);
    cg.addColorStop(0, b.centre);
    cg.addColorStop(1, mixHex(b.centre, '#2a2010', 0.35));
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.26, 0, TAU);
    ctx.fill();
    // Tiny dew.
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.arc(cx - r * 0.1, cy - r * 0.12, r * 0.06, 0, TAU);
    ctx.fill();
  }
  // Scattered buds.
  for (let i = 0; i < 14; i++) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.fillStyle = rgba(rng() > 0.5 ? '#d8d2be' : '#b98757', randRange(rng, 0.5, 0.9));
    ctx.beginPath();
    ctx.arc(x, y, randRange(rng, 1.4, 3.4), 0, TAU);
    ctx.fill();
  }
  return canvas;
}

// ---------------------------------------------------------------------------
// Sprites
// ---------------------------------------------------------------------------

function paintGlow(size = 256, inner = '#ffffff', mid = 'rgba(255,255,255,0.35)') {
  const [canvas, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.22, mid);
  g.addColorStop(0.55, 'rgba(255,255,255,0.06)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

function paintSmoke(size = 128) {
  const rng = mulberry32(91);
  const [canvas, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.32)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 26; i++) {
    ctx.beginPath();
    ctx.arc(rng() * size, rng() * size, randRange(rng, 2, 12), 0, TAU);
    ctx.fillStyle = `rgba(0,0,0,${randRange(rng, 0.05, 0.25)})`;
    ctx.fill();
  }
  return canvas;
}

// ---------------------------------------------------------------------------
// Public texture bundle (generated once, on first use — or staged via preload)
// ---------------------------------------------------------------------------

function yieldFrame() {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function paintSand(seed = 617) {
  const size = 512;
  const [color, cCtx] = makeCanvas(size);
  const [bump, bCtx] = makeCanvas(size);
  const [rough, rCtx] = makeCanvas(size);
  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const rng = mulberry32(seed);
  const macroField = noiseField(size, 6, 4, seed, 0.56);
  const midField = noiseField(size, 18, 3, seed + 29, 0.58);
  const fineField = noiseField(size, 48, 2, seed + 73, 0.60);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const pIdx = y * size + x;
      const ph = v * Math.PI * 20 + Math.sin(u * Math.PI * 4 + seed) * 1.55 + (macroField[pIdx] - 0.5) * 2.2;
      // Asymmetric coastal sand ripple profile
      const ripple = (Math.sin(ph) + 0.30 * Math.sin(2 * ph - 0.65)) * 0.38 + 0.5;
      const macro = macroField[pIdx] * 0.52 + midField[pIdx] * 0.30 + fineField[pIdx] * 0.18;
      const grain = rng();
      const isDarkMineral = grain > 0.94;
      const isShellFlecks = grain < 0.045;
      const speck = isDarkMineral ? -0.26 : isShellFlecks ? 0.20 : (grain - 0.5) * 0.18;
      const h = clamp(0.46 + (ripple - 0.5) * 0.32 + (macro - 0.5) * 0.30 + speck, 0, 1);

      const idx = pIdx * 4;
      const tone = 0.80 + (h - 0.5) * 0.42;
      let r = 216 * tone;
      let g = 197 * tone;
      let b = 164 * tone;
      if (isDarkMineral) {
        r *= 0.46;
        g *= 0.47;
        b *= 0.50;
      } else if (isShellFlecks) {
        r = Math.min(242, r * 1.12);
        g = Math.min(236, g * 1.12);
        b = Math.min(224, b * 1.14);
      }
      cImg.data[idx] = clamp(Math.round(r), 0, 255);
      cImg.data[idx + 1] = clamp(Math.round(g), 0, 255);
      cImg.data[idx + 2] = clamp(Math.round(b), 0, 255);
      cImg.data[idx + 3] = 255;

      const bv = clamp(Math.round(h * 255), 0, 255);
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      const rv = clamp(Math.round((0.91 + (0.5 - ripple) * 0.06 + (grain - 0.5) * 0.08) * 255), 185, 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  return { color, bump, rough };
}

export async function preloadTextures(onProgress = null) {
  if (cache.has('bundle')) {
    onProgress?.(1);
    return cache.get('bundle');
  }
  const total = 6;
  const step = async (n) => {
    onProgress?.(n / total);
    await yieldFrame();
  };

  const warm = paintWoodPatch({
    seed: 11,
    warm: true,
    weathered: false,
    knots: 3,
    nails: 5,
    grainLines: 150,
    wetness: 0.28,
    dryRough: 0.86,
  });
  await step(1);

  const weathered = paintWoodPatch({
    seed: 17,
    warm: false,
    weathered: true,
    knots: 4,
    nails: 9,
    grainLines: 165,
    wetness: 0.7,
    dryRough: 0.8,
  });
  const [verticalCanvas, verticalCtx] = makeCanvas(weathered.color.width);
  verticalCtx.translate(weathered.color.width, 0);
  verticalCtx.rotate(Math.PI / 2);
  verticalCtx.drawImage(weathered.color, 0, 0);
  await step(2);

  const fabric = paintFabric({ seed: 21, base: '#b39a7c' });
  const plaid = paintPlaid(33);
  const rug = paintRug(44);
  const paper = paintPaper(55);
  await step(3);

  const rock = paintRock(77);
  const rockLichenCanvas = paintRockLichen();
  const rockMacroCanvas = paintRockMacro();
  const sand = paintSand(617);
  await step(4);

  const moss = paintMoss(301);
  const bark = paintBark(401);
  await step(5);

  const fernCanvas = paintFern(501);
  const leafCanvas = paintLeaf(511);
  const flowerCanvas = paintFlowers(521);
  const glowCanvas = paintGlow();
  const softGlowCanvas = paintGlow(256, 'rgba(255,244,222,0.9)', 'rgba(255,224,180,0.28)');
  const smokeCanvas = paintSmoke();

  const bundle = {
    warmMap: canvasTexture(warm.color, { repeat: [1, 1] }),
    weatheredMap: canvasTexture(weathered.color, { repeat: [1, 1] }),
    weatheredVertical: canvasTexture(verticalCanvas, { repeat: [1, 1] }),
    woodBump: canvasTexture(weathered.bump, { srgb: false, repeat: [1, 1] }),
    woodBumpWarm: canvasTexture(warm.bump, { srgb: false, repeat: [1, 1] }),
    woodRough: canvasTexture(weathered.rough, { srgb: false, repeat: [1, 1] }),
    woodSheen: canvasTexture(warm.rough, { srgb: false, repeat: [1, 1] }),
    fabricMap: canvasTexture(fabric.color, { repeat: [1, 1] }),
    fabricBump: canvasTexture(fabric.bump, { srgb: false, repeat: [1, 1] }),
    fabricRough: canvasTexture(fabric.rough, { srgb: false, repeat: [1, 1] }),
    plaidMap: canvasTexture(plaid.color, { repeat: [1, 1] }),
    plaidBump: canvasTexture(plaid.bump, { srgb: false, repeat: [1, 1] }),
    plaidRough: canvasTexture(plaid.rough, { srgb: false, repeat: [1, 1] }),
    rugMap: canvasTexture(rug.color, { repeat: [1, 1] }),
    rugBump: canvasTexture(rug.bump, { srgb: false, repeat: [1, 1] }),
    rugRough: canvasTexture(rug.rough, { srgb: false, repeat: [1, 1] }),
    paperMap: canvasTexture(paper.color, { repeat: [1, 1] }),
    paperBump: canvasTexture(paper.bump, { srgb: false, repeat: [1, 1] }),
    paperRough: canvasTexture(paper.rough, { srgb: false, repeat: [1, 1] }),
    rockMap: canvasTexture(rock.color, { repeat: [1, 1] }),
    rockBump: canvasTexture(rock.bump, { srgb: false, repeat: [1, 1] }),
    rockRough: canvasTexture(rock.rough, { srgb: false, repeat: [1, 1] }),
    rockLichen: canvasTexture(rockLichenCanvas, { repeat: [1, 1] }),
    rockMacro: canvasTexture(rockMacroCanvas, { srgb: false, repeat: [1, 1] }),
    sandMap: canvasTexture(sand.color, { repeat: [1, 1] }),
    sandBump: canvasTexture(sand.bump, { srgb: false, repeat: [1, 1] }),
    sandRough: canvasTexture(sand.rough, { srgb: false, repeat: [1, 1] }),
    mossMap: canvasTexture(moss.color, { repeat: [1, 1] }),
    mossBump: canvasTexture(moss.bump, { srgb: false, repeat: [1, 1] }),
    barkMap: canvasTexture(bark.color, { repeat: [1, 1] }),
    barkBump: canvasTexture(bark.bump, { srgb: false, repeat: [1, 1] }),
    fernMap: canvasTexture(fernCanvas, { repeat: [1, 1] }),
    leafMap: canvasTexture(leafCanvas, { repeat: [1, 1] }),
    flowerMap: canvasTexture(flowerCanvas, { repeat: [1, 1] }),
    glowMap: canvasTexture(glowCanvas, { repeat: [1, 1] }),
    softGlowMap: canvasTexture(softGlowCanvas, { repeat: [1, 1] }),
    smokeMap: canvasTexture(smokeCanvas, { repeat: [1, 1] }),
  };
  cache.set('bundle', bundle);
  onProgress?.(1);
  return bundle;
}

export function getTextures() {
  if (cache.has('bundle')) return cache.get('bundle');

  const warm = paintWoodPatch({
    seed: 11,
    warm: true,
    weathered: false,
    knots: 3,
    nails: 5,
    grainLines: 150,
    wetness: 0.28,
    dryRough: 0.86,
  });
  const weathered = paintWoodPatch({
    seed: 17,
    warm: false,
    weathered: true,
    knots: 4,
    nails: 9,
    grainLines: 165,
    wetness: 0.7,
    dryRough: 0.8,
  });

  // The vertical board texture is a rotated copy of the same board, kept for the
  // public texture contract (and future tall panels) without regenerating it.
  const [verticalCanvas, verticalCtx] = makeCanvas(weathered.color.width);
  verticalCtx.translate(weathered.color.width, 0);
  verticalCtx.rotate(Math.PI / 2);
  verticalCtx.drawImage(weathered.color, 0, 0);

  const warmMap = canvasTexture(warm.color, { repeat: [1, 1] });
  const weatheredMap = canvasTexture(weathered.color, { repeat: [1, 1] });
  const weatheredVertical = canvasTexture(verticalCanvas, { repeat: [1, 1] });
  const woodBump = canvasTexture(weathered.bump, { srgb: false, repeat: [1, 1] });
  const woodBumpWarm = canvasTexture(warm.bump, { srgb: false, repeat: [1, 1] });
  const woodRough = canvasTexture(weathered.rough, { srgb: false, repeat: [1, 1] });
  const woodSheen = canvasTexture(warm.rough, { srgb: false, repeat: [1, 1] });

  const fabric = paintFabric({ seed: 21, base: '#b39a7c' });
  const fabricMap = canvasTexture(fabric.color, { repeat: [1, 1] });
  const fabricBump = canvasTexture(fabric.bump, { srgb: false, repeat: [1, 1] });
  const fabricRough = canvasTexture(fabric.rough, { srgb: false, repeat: [1, 1] });

  const plaid = paintPlaid(33);
  const plaidMap = canvasTexture(plaid.color, { repeat: [1, 1] });
  const plaidBump = canvasTexture(plaid.bump, { srgb: false, repeat: [1, 1] });
  const plaidRough = canvasTexture(plaid.rough, { srgb: false, repeat: [1, 1] });

  const rug = paintRug(44);
  const rugMap = canvasTexture(rug.color, { repeat: [1, 1] });
  const rugBump = canvasTexture(rug.bump, { srgb: false, repeat: [1, 1] });
  const rugRough = canvasTexture(rug.rough, { srgb: false, repeat: [1, 1] });

  const paper = paintPaper(55);
  const paperMap = canvasTexture(paper.color, { repeat: [1, 1] });
  const paperBump = canvasTexture(paper.bump, { srgb: false, repeat: [1, 1] });
  const paperRough = canvasTexture(paper.rough, { srgb: false, repeat: [1, 1] });

  const rock = paintRock(77);
  const rockMap = canvasTexture(rock.color, { repeat: [1, 1] });
  const rockBump = canvasTexture(rock.bump, { srgb: false, repeat: [1, 1] });
  const rockRough = canvasTexture(rock.rough, { srgb: false, repeat: [1, 1] });
  const rockLichen = canvasTexture(paintRockLichen(), { repeat: [1, 1] });
  const rockMacro = canvasTexture(paintRockMacro(), { srgb: false, repeat: [1, 1] });

  const sand = paintSand(617);
  const sandMap = canvasTexture(sand.color, { repeat: [1, 1] });
  const sandBump = canvasTexture(sand.bump, { srgb: false, repeat: [1, 1] });
  const sandRough = canvasTexture(sand.rough, { srgb: false, repeat: [1, 1] });

  const moss = paintMoss(301);
  const mossMap = canvasTexture(moss.color, { repeat: [1, 1] });
  const mossBump = canvasTexture(moss.bump, { srgb: false, repeat: [1, 1] });

  const bark = paintBark(401);
  const barkMap = canvasTexture(bark.color, { repeat: [1, 1] });
  const barkBump = canvasTexture(bark.bump, { srgb: false, repeat: [1, 1] });

  const fernMap = canvasTexture(paintFern(501), { repeat: [1, 1] });
  const leafMap = canvasTexture(paintLeaf(511), { repeat: [1, 1] });
  const flowerMap = canvasTexture(paintFlowers(521), { repeat: [1, 1] });

  const glowMap = canvasTexture(paintGlow(), { repeat: [1, 1] });
  const softGlowMap = canvasTexture(paintGlow(256, 'rgba(255,244,222,0.9)', 'rgba(255,224,180,0.28)'), {
    repeat: [1, 1],
  });
  const smokeMap = canvasTexture(paintSmoke(), { repeat: [1, 1] });

  const bundle = {
    warmMap,
    weatheredMap,
    weatheredVertical,
    woodBump,
    woodBumpWarm,
    woodRough,
    woodSheen,
    fabricMap,
    fabricBump,
    fabricRough,
    plaidMap,
    plaidBump,
    plaidRough,
    rugMap,
    rugBump,
    rugRough,
    paperMap,
    paperBump,
    paperRough,
    rockMap,
    rockBump,
    rockRough,
    rockLichen,
    rockMacro,
    sandMap,
    sandBump,
    sandRough,
    mossMap,
    mossBump,
    barkMap,
    barkBump,
    fernMap,
    leafMap,
    flowerMap,
    glowMap,
    softGlowMap,
    smokeMap,
  };
  cache.set('bundle', bundle);
  return bundle;
}

/** A tiny equirectangular environment for wet-surface reflections. */
export function createEnvironmentMap(renderer) {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#050b12');
  sky.addColorStop(0.35, '#0c1720');
  sky.addColorStop(0.49, '#2b3b43');
  sky.addColorStop(0.5, '#0a1218');
  sky.addColorStop(0.56, '#03070a');
  sky.addColorStop(1, '#010203');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // A soft storm-cloud band.
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * w;
    const y = 100 + Math.random() * 130;
    const rx = 70 + Math.random() * 220;
    const ry = 10 + Math.random() * 50;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rx);
    g.addColorStop(0, `rgba(99,117,124,${0.025 + Math.random() * 0.04})`);
    g.addColorStop(1, 'rgba(99,117,124,0)');
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    ctx.translate(-x, -y);
    ctx.fillStyle = g;
    ctx.fillRect(x - rx, y - rx, rx * 2, rx * 2);
    ctx.restore();
  }

  // Cold moon glint high in the storm: the wet railings pick this up.
  const moon = ctx.createRadialGradient(w * 0.42, h * 0.14, 0, w * 0.42, h * 0.14, 90);
  moon.addColorStop(0, 'rgba(190,214,226,0.5)');
  moon.addColorStop(0.35, 'rgba(140,168,184,0.16)');
  moon.addColorStop(1, 'rgba(140,168,184,0)');
  ctx.fillStyle = moon;
  ctx.fillRect(0, 0, w, h);

  // Small, hard, warm lamp reflections: they become the glitter on wet planks
  // and puddles instead of a single washed-out orange smear.
  const glints = [
    [0.27, 0.475, 14, 0.9],
    [0.31, 0.49, 7, 0.75],
    [0.62, 0.465, 9, 0.55],
    [0.82, 0.485, 6, 0.42],
    [0.08, 0.5, 5, 0.3],
  ];
  for (const [gx, gy, radius, strength] of glints) {
    const x = gx * w;
    const y = gy * h;
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, `rgba(255,214,160,${strength})`);
    g.addColorStop(0.45, `rgba(255,166,88,${strength * 0.35})`);
    g.addColorStop(1, 'rgba(255,150,70,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  // Wide, low warmth under the glints so ambient still feels lived-in.
  const lamp = ctx.createRadialGradient(w * 0.28, h * 0.5, 0, w * 0.28, h * 0.5, 170);
  lamp.addColorStop(0, 'rgba(255,180,104,0.3)');
  lamp.addColorStop(0.3, 'rgba(255,148,70,0.1)');
  lamp.addColorStop(1, 'rgba(255,148,70,0)');
  ctx.fillStyle = lamp;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envMap = pmrem.fromEquirectangular(tex).texture;
  tex.dispose();
  pmrem.dispose();
  return envMap;
}

export function disposeTextureBundle() {
  for (const value of cache.values()) {
    if (value && value.isTexture) value.dispose();
    else if (value && typeof value === 'object') {
      for (const v of Object.values(value)) if (v && v.isTexture) v.dispose();
    }
  }
  cache.clear();
  noiseCache.clear();
}
