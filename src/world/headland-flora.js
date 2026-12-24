// Procedural botanical & geological generators for Chapter XI (Cliff Lighthouse Headland)
// Implements classic Three.js open-source procedural algorithms:
//   1. Recursive multi-level skeletal branching trees w/ gnarled trunks, coastal wind lean &
//      outward-normal volumetric needle-bough clusters (inspired by dgreenheck/ez-tree).
//   2. GPU-instanced curved multi-segment grass blades with world-space traveling wind gusts,
//      root AO & wet rain-sheen lighting (inspired by al-ro & simondev Quick_Grass).
//   3. Arching 3D coastal sword-fern rosettes & blooming cliff heather / wildflower clumps.
//   4. 3D Voronoi cellular-fracture + stratified basalt boulders with wet top-moss (inspired by SeedRock).

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HEADLAND, headlandHeightAt } from './layout.js';
import { mulberry32, randRange, clamp, smoothstep, valueNoise2 } from '../util/math.js';

// ---------------------------------------------------------------------------
// Deterministic 3D Noise & 3D Voronoi (Worley F1 / F2) for realistic basalt rocks
// ---------------------------------------------------------------------------

function hash3(ix, iy, iz, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647) + Math.imul(seed, 1274126177);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function noise3(x, y, z, seed = 11) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const c000 = hash3(ix, iy, iz, seed);
  const c100 = hash3(ix + 1, iy, iz, seed);
  const c010 = hash3(ix, iy + 1, iz, seed);
  const c110 = hash3(ix + 1, iy + 1, iz, seed);
  const c001 = hash3(ix, iy, iz + 1, seed);
  const c101 = hash3(ix + 1, iy, iz + 1, seed);
  const c011 = hash3(ix, iy + 1, iz + 1, seed);
  const c111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const x00 = c000 + (c100 - c000) * ux;
  const x10 = c010 + (c110 - c010) * ux;
  const x01 = c001 + (c101 - c001) * ux;
  const x11 = c011 + (c111 - c011) * ux;
  const y0 = x00 + (x10 - x00) * uy;
  const y1 = x01 + (x11 - x01) * uy;
  return y0 + (y1 - y0) * uz;
}

function ridgedFbm3(x, y, z, octaves = 4, seed = 19) {
  let sum = 0;
  let amp = 0.55;
  let freq = 1.0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const n = noise3(x * freq, y * freq, z * freq, seed + o * 31) * 2 - 1;
    const r = 1 - Math.abs(n);
    sum += r * r * amp;
    norm += amp;
    freq *= 2.08;
    amp *= 0.5;
  }
  return sum / norm;
}

function voronoi3(x, y, z, seed = 47) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  let f1 = 1e9;
  let f2 = 1e9;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx;
        const cy = iy + dy;
        const cz = iz + dz;
        const px = cx + hash3(cx, cy, cz, seed + 1);
        const py = cy + hash3(cx, cy, cz, seed + 7);
        const pz = cz + hash3(cx, cy, cz, seed + 13);
        const d2 = (px - x) * (px - x) + (py - y) * (py - y) + (pz - z) * (pz - z);
        if (d2 < f1) {
          f2 = f1;
          f1 = d2;
        } else if (d2 < f2) {
          f2 = d2;
        }
      }
    }
  }
  return { f1: Math.sqrt(f1), f2: Math.sqrt(f2) };
}

// ---------------------------------------------------------------------------
// High-Resolution Procedural Botanical & Bark Canvas Textures
// ---------------------------------------------------------------------------

function makeBarkTextures() {
  const size = 512;
  const diffC = document.createElement('canvas');
  diffC.width = size;
  diffC.height = size;
  const ctx = diffC.getContext('2d');

  const bumpC = document.createElement('canvas');
  bumpC.width = size;
  bumpC.height = size;
  const bctx = bumpC.getContext('2d');

  const rng = mulberry32(9101);
  ctx.fillStyle = '#2d241c';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#606060';
  bctx.fillRect(0, 0, size, size);

  // Deep organic vertical bark ridges & scaly pine plates
  for (let i = 0; i < 420; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 4 + rng() * 16;
    const h = 45 + rng() * 145;
    const dark = rng() < 0.45;
    ctx.fillStyle = dark
      ? `rgba(${22 + Math.floor(rng() * 18)}, ${17 + Math.floor(rng() * 14)}, ${13 + Math.floor(rng() * 11)}, ${0.45 + rng() * 0.4})`
      : `rgba(${68 + Math.floor(rng() * 28)}, ${52 + Math.floor(rng() * 22)}, ${39 + Math.floor(rng() * 18)}, ${0.32 + rng() * 0.35})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + (rng() - 0.5) * 14, y + h * 0.33, x + (rng() - 0.5) * 14, y + h * 0.66, x + (rng() - 0.5) * 8, y + h);
    ctx.lineTo(x + w, y + h);
    ctx.bezierCurveTo(x + w + (rng() - 0.5) * 10, y + h * 0.66, x + w + (rng() - 0.5) * 10, y + h * 0.33, x + w, y);
    ctx.closePath();
    ctx.fill();

    const bv = dark ? 25 + Math.floor(rng() * 35) : 150 + Math.floor(rng() * 85);
    bctx.fillStyle = `rgba(${bv},${bv},${bv},0.55)`;
    bctx.fillRect(x, y, w * 0.85, h);
  }

  // Fine dark vertical rain fissures
  ctx.strokeStyle = 'rgba(10, 8, 6, 0.72)';
  bctx.strokeStyle = 'rgba(10, 10, 10, 0.85)';
  for (let i = 0; i < 110; i++) {
    const x = rng() * size;
    const lw = 1 + rng() * 3.2;
    ctx.lineWidth = lw;
    bctx.lineWidth = lw;
    ctx.beginPath();
    bctx.beginPath();
    let cx = x;
    ctx.moveTo(cx, 0);
    bctx.moveTo(cx, 0);
    for (let y = 0; y <= size; y += 32) {
      cx += (rng() - 0.5) * 10;
      ctx.lineTo(cx, y);
      bctx.lineTo(cx, y);
    }
    ctx.stroke();
    bctx.stroke();
  }

  // Damp coastal moss & pale lichen flecks clinging to bark crevices
  for (let i = 0; i < 95; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 4 + rng() * 14;
    ctx.fillStyle = rng() < 0.7
      ? `rgba(38, 62, 39, ${0.22 + rng() * 0.25})`
      : `rgba(116, 134, 114, ${0.14 + rng() * 0.16})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.7, r * 1.4, (rng() - 0.5) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  const map = new THREE.CanvasTexture(diffC);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpC);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;
  return { map, bumpMap };
}

/** Crisp 512×512 RGBA botanical coastal pine & cypress bough spray texture (zero blobs — 100% fine overlapping needles!). */
function makePineFoliageTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rng = mulberry32(4451);

  ctx.clearRect(0, 0, size, size);

  // Paint a natural feathery conifer shoot: woody twiglet + dense overlapping pairs of fine tapered needles
  const drawConiferShoot = (ox, oy, angle, len, needleLen, density, tone) => {
    const ex = ox + Math.cos(angle) * len;
    const ey = oy + Math.sin(angle) * len;

    // Fine overlapping pine needle clusters along the shoot (dark underside pass -> rich mid-emerald pass)
    for (let pass = 0; pass < 2; pass++) {
      const nTotal = Math.round(density * (pass === 0 ? 1.0 : 0.72));
      for (let i = 0; i < nTotal; i++) {
        const f = i / Math.max(1, nTotal - 1);
        const bx = ox + (ex - ox) * f;
        const by = oy + (ey - oy) * f;
        const taper = Math.sin(Math.pow(f, 0.7) * Math.PI * 0.92 + 0.14);
        const nL = needleLen * (0.38 + 0.68 * taper) * (0.78 + rng() * 0.44);

        for (const side of [-1, 1]) {
          // Fan needles forward along the shoot at natural 25°..65° botanical angles
          const nAng = angle + side * (0.36 + (1 - f * 0.45) * 0.58 + (rng() - 0.5) * 0.28);
          const nx = bx + Math.cos(nAng) * nL;
          const ny = by + Math.sin(nAng) * nL;

          const shade = (pass === 0 ? 0.68 : 1.0) * (0.78 + f * 0.34 + tone * 0.25);
          const r = Math.round(clamp((12 + rng() * 8) * shade, 6, 40));
          const g = Math.round(clamp((34 + rng() * 14) * shade, 16, 78));
          const b = Math.round(clamp((20 + rng() * 9) * shade, 10, 48));

          ctx.strokeStyle = `rgba(${r},${g},${b},0.97)`;
          ctx.lineWidth = pass === 0 ? 2.6 + rng() * 1.4 : 1.5 + rng() * 1.0;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(nx, ny);
          ctx.stroke();
        }
      }
    }

    // Subtle dark bark twig spine nestled inside the needles
    ctx.strokeStyle = 'rgba(34, 24, 16, 0.86)';
    ctx.lineWidth = Math.max(1.8, len * 0.024);
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + (ex - ox) * 0.84, oy + (ey - oy) * 0.84);
    ctx.stroke();
  };

  // Main woody bough stem
  ctx.strokeStyle = 'rgba(36, 25, 17, 0.92)';
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.50, size * 0.95);
  ctx.quadraticCurveTo(size * 0.49, size * 0.55, size * 0.50, size * 0.14);
  ctx.stroke();

  // 14 feathery branching conifer shoots forming an authentic dense coastal pine bough silhouette!
  const shoots = [
    [0.50, 0.84, -Math.PI * 0.5 - 1.02, 138, 36, 36, -0.25],
    [0.50, 0.84, -Math.PI * 0.5 + 1.00, 138, 36, 36, -0.25],
    [0.50, 0.72, -Math.PI * 0.5 - 0.84, 175, 42, 46, -0.10],
    [0.50, 0.72, -Math.PI * 0.5 + 0.82, 175, 42, 46, -0.10],
    [0.49, 0.60, -Math.PI * 0.5 - 0.68, 178, 42, 46, 0.05],
    [0.51, 0.60, -Math.PI * 0.5 + 0.66, 178, 42, 46, 0.05],
    [0.49, 0.48, -Math.PI * 0.5 - 0.54, 162, 38, 42, 0.15],
    [0.51, 0.48, -Math.PI * 0.5 + 0.52, 162, 38, 42, 0.15],
    [0.50, 0.36, -Math.PI * 0.5 - 0.38, 132, 34, 34, 0.25],
    [0.50, 0.36, -Math.PI * 0.5 + 0.36, 132, 34, 34, 0.25],
    [0.50, 0.54, -Math.PI * 0.5 - 0.18, 155, 40, 40, 0.12],
    [0.50, 0.54, -Math.PI * 0.5 + 0.16, 155, 40, 40, 0.12],
    [0.50, 0.26, -Math.PI * 0.5 - 0.12, 108, 30, 30, 0.35],
    [0.50, 0.26, -Math.PI * 0.5 + 0.10, 108, 30, 30, 0.35],
  ];
  for (const [fx, fy, ang, len, nLen, dens, tone] of shoots) {
    drawConiferShoot(size * fx, size * fy, ang, len, nLen, dens, tone);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Crisp 512×512 RGBA coastal sword-fern pinnate frond texture. */
function makeFernFrondTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // Central rachis stem
  const grad = ctx.createLinearGradient(size * 0.5, size * 0.98, size * 0.5, size * 0.04);
  grad.addColorStop(0, '#2a3d22');
  grad.addColorStop(0.6, '#3e5e2e');
  grad.addColorStop(1, '#587f3d');
  ctx.strokeStyle = grad;
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.98);
  ctx.quadraticCurveTo(size * 0.49, size * 0.52, size * 0.5, size * 0.04);
  ctx.stroke();

  // 26 pairs of graceful serrated pinnae leaflets
  const pairs = 26;
  for (let i = 0; i < pairs; i++) {
    const f = i / (pairs - 1);
    const y = size * (0.91 - f * 0.85);
    const env = Math.sin(Math.pow(f, 0.72) * Math.PI * 0.96 + 0.08);
    const pLen = (26 + env * 155) * (1 - f * 0.25);
    const pWid = 7 + env * 13;

    for (const side of [-1, 1]) {
      const tilt = side * (0.28 + f * 0.45);
      const ex = size * 0.5 + side * pLen;
      const ey = y - pLen * 0.22 - f * 18;
      const r = Math.round(30 + f * 24 + env * 12);
      const g = Math.round(62 + f * 38 + env * 20);
      const b = Math.round(28 + f * 16);

      ctx.fillStyle = `rgba(${r},${g},${b},0.97)`;
      ctx.beginPath();
      ctx.moveTo(size * 0.5, y);
      ctx.quadraticCurveTo(size * 0.5 + side * pLen * 0.45, y - pWid * 0.95 - pLen * 0.08, ex, ey);
      ctx.quadraticCurveTo(size * 0.5 + side * pLen * 0.48, y + pWid * 0.58 - pLen * 0.04, size * 0.5, y + pWid * 0.35);
      ctx.closePath();
      ctx.fill();

      // Central leaflet vein highlight
      ctx.strokeStyle = `rgba(${r + 22},${g + 28},${b + 12},0.55)`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(size * 0.5, y + tilt * 0.2);
      ctx.lineTo(ex * 0.92 + size * 0.04, ey + 2);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Crisp 512×512 RGBA coastal wildflower cluster textures (3 distinct botanical species!):
 * - variant 0: White Sea-Campion & Coastal Lavender-Heather sprays
 * - variant 1: Golden Highland Gorse, Buttercup & Warm Coral Sea-Poppy
 * - variant 2: Alpine Bluebell / Lupine Spires & Dusty Rose-Magenta Sea-Thrift
 */
function makeWildflowerTexture(variant = 0) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rng = mulberry32(7731 + variant * 919);
  ctx.clearRect(0, 0, size, size);

  const palettes = [
    // 0: Ivory sea-campion + soft lilac-purple heather
    [
      [242, 238, 222, '#e8bc5c'],
      [184, 152, 224, '#f5de94'],
      [216, 178, 238, '#f0d284'],
    ],
    // 1: Golden gorse + warm amber buttercup + soft coral-salmon sea-poppy
    [
      [245, 206, 86, '#a86b24'],
      [238, 134, 108, '#f5e29e'],
      [248, 224, 126, '#c47e2c'],
    ],
    // 2: Alpine sky-bluebell + deep indigo-periwinkle + dusty rose-magenta thrift
    [
      [126, 168, 238, '#f0e2a8'],
      [226, 128, 174, '#f4d98c'],
      [152, 140, 232, '#f2e0a2'],
    ],
  ];
  const pal = palettes[variant % palettes.length];

  const stems = 12;
  for (let s = 0; s < stems; s++) {
    const f = (s / (stems - 1)) * 2 - 1;
    const baseX = size * (0.5 + f * 0.14);
    const tipX = size * (0.5 + f * 0.38 + (rng() - 0.5) * 0.08);
    const tipY = size * (0.12 + Math.abs(f) * 0.22 + rng() * 0.12);
    const ctrlX = (baseX + tipX) * 0.5 + f * 24;
    const ctrlY = size * 0.56;

    // Slender olive-emerald stem
    ctx.strokeStyle = variant === 2 ? '#2c4b32' : '#334f2c';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(baseX, size * 0.96);
    ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
    ctx.stroke();

    // Small pointed coastal leaves along lower 68% of stem
    for (let k = 0; k < 14; k++) {
      const t = 0.12 + (k / 14) * 0.64;
      const omt = 1 - t;
      const lx = omt * omt * baseX + 2 * omt * t * ctrlX + t * t * tipX;
      const ly = omt * omt * size * 0.96 + 2 * omt * t * ctrlY + t * t * tipY;
      const side = k % 2 === 0 ? 1 : -1;
      ctx.fillStyle = rng() < 0.5 ? '#2b4d2c' : '#3d6637';
      ctx.beginPath();
      ctx.ellipse(lx + side * 12, ly - 4, 13, 4.2, side * -0.55, 0, Math.PI * 2);
      ctx.fill();
    }

    const col = pal[s % pal.length];
    const flowerCount = variant === 2 ? 7 + Math.floor(rng() * 5) : 5 + Math.floor(rng() * 5);
    for (let b = 0; b < flowerCount; b++) {
      const t = (variant === 2 ? 0.50 : 0.60) + (b / flowerCount) * (variant === 2 ? 0.48 : 0.39);
      const omt = 1 - t;
      const fx = omt * omt * baseX + 2 * omt * t * ctrlX + t * t * tipX + (rng() - 0.5) * 18;
      const fy = omt * omt * size * 0.96 + 2 * omt * t * ctrlY + t * t * tipY + (rng() - 0.5) * 14;
      const petals = variant === 1 ? 6 : 5;
      const pR = (variant === 1 ? 6.5 : 5.6) + rng() * 5.2;
      const cr = clamp(col[0] + Math.floor((rng() - 0.5) * 26), 40, 255);
      const cg = clamp(col[1] + Math.floor((rng() - 0.5) * 26), 40, 255);
      const cb = clamp(col[2] + Math.floor((rng() - 0.5) * 26), 40, 255);
      ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, 0.96)`;
      for (let p = 0; p < petals; p++) {
        const pa = (p / petals) * Math.PI * 2 + rng() * 0.4;
        ctx.beginPath();
        ctx.ellipse(fx + Math.cos(pa) * pR * 0.68, fy + Math.sin(pa) * pR * 0.68, pR * 0.64, pR * 0.40, pa, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = col[3];
      ctx.beginPath();
      ctx.arc(fx, fy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Crisp 256×256 RGBA coastal highland shrub / wind-sculpted juniper & heather bush texture. */
function makeShrubTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rng = mulberry32(4409);
  ctx.clearRect(0, 0, size, size);

  // Woody gnarled lower branches fanning outward from base
  for (let b = 0; b < 9; b++) {
    const f = (b / 8) * 2 - 1;
    ctx.strokeStyle = '#362d24';
    ctx.lineWidth = 4.5 - Math.abs(f) * 1.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.95);
    ctx.quadraticCurveTo(size * (0.5 + f * 0.25), size * 0.66, size * (0.5 + f * 0.42), size * (0.34 + Math.abs(f) * 0.22));
    ctx.stroke();
  }

  // Dense layered irregular leafy twig tufts forming a rounded wind-swept coastal shrub crown
  for (let i = 0; i < 160; i++) {
    const ang = rng() * Math.PI * 2;
    const rad = Math.pow(rng(), 0.62);
    const cx = size * 0.5 + Math.cos(ang) * rad * size * 0.42;
    const cy = size * 0.54 + Math.sin(ang) * rad * size * 0.34;
    if (cy > size * 0.91 || cy < size * 0.14) continue;
    const depth = 1 - rad * 0.45;
    const r = Math.round((24 + rng() * 26) * depth);
    const g = Math.round((54 + rng() * 44) * depth);
    const b = Math.round((30 + rng() * 24) * depth);
    ctx.fillStyle = `rgba(${r},${g},${b},0.94)`;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rng() * Math.PI);
    const lw = 6 + rng() * 9;
    const lh = 3.2 + rng() * 4.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, lw, lh, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Subtle muted coastal heather buds / juniper berries tucked into upper foliage
  const budCols = ['rgba(176,144,196,0.75)', 'rgba(218,186,102,0.72)', 'rgba(136,164,198,0.70)'];
  for (let i = 0; i < 24; i++) {
    const cx = size * (0.20 + rng() * 0.60);
    const cy = size * (0.24 + rng() * 0.44);
    ctx.fillStyle = budCols[i % budCols.length];
    ctx.beginPath();
    ctx.arc(cx, cy, 2.2 + rng() * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Lightweight 128×128 LOD Impostor Texture for Distant Mountain Cliff-Pines & Alpine Scrub.
 * Renders at 4 triangles/instance (2 crossed cards) so hundreds of distant mountain trees
 * add huge visual richness across the basalt peaks with virtually ZERO GPU/CPU cost!
 */
function makeDistantMountainTreeImpostorTex() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rng = mulberry32(8821);
  ctx.clearRect(0, 0, size, size);

  // Tapered gnarled dark trunk
  ctx.strokeStyle = '#241e18';
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.50, size * 0.96);
  ctx.quadraticCurveTo(size * 0.53, size * 0.54, size * 0.49, size * 0.14);
  ctx.stroke();

  // Layered windswept alpine conifer tiers (irregular feathering so silhouette reads crisp at 80–240 m!)
  const tiers = 11;
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1); // 0 bottom -> 1 apex
    const y = size * (0.80 - f * 0.68);
    const halfW = size * (0.40 * (1 - f * 0.78) + 0.06);
    const tufts = Math.max(4, Math.round(14 * (1 - f * 0.6)));
    for (let k = 0; k < tufts; k++) {
      const u = (k / Math.max(1, tufts - 1)) * 2 - 1;
      const px = size * 0.5 + u * halfW + (rng() - 0.5) * 7;
      const py = y + Math.abs(u) * 5.5 + (rng() - 0.5) * 5;
      const shade = 0.62 + 0.50 * f + (rng() - 0.5) * 0.2;
      const r = Math.round(24 * shade);
      const g = Math.round(52 * shade);
      const b = Math.round(36 * shade);
      ctx.fillStyle = `rgba(${r},${g},${b},0.96)`;
      ctx.beginPath();
      ctx.ellipse(px, py, 7.5 + rng() * 5, 3.6 + rng() * 2.8, (rng() - 0.5) * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Lightweight 128×128 LOD Impostor Texture for Distant Mountain Alpine Tussock Grass,
 * Cliff-Crevice Shrubs & Tiny Muted Highland Heather Specks (4 triangles/instance!).
 */
function makeDistantMountainScrubImpostorTex() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rng = mulberry32(9941);
  ctx.clearRect(0, 0, size, size);

  // Coarse arching highland tussock grass blades + low mossy cliff-scrub crown
  for (let i = 0; i < 42; i++) {
    const u = (rng() - 0.5) * 2;
    const bx = size * (0.5 + u * 0.28);
    const tx = size * (0.5 + u * 0.45 + (rng() - 0.5) * 0.12);
    const ty = size * (0.28 + Math.abs(u) * 0.34 + rng() * 0.18);
    ctx.strokeStyle = rng() < 0.55 ? 'rgba(42,74,46,0.95)' : 'rgba(64,86,52,0.92)';
    ctx.lineWidth = 2.6 + rng() * 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, size * 0.94);
    ctx.quadraticCurveTo((bx + tx) * 0.5, size * 0.62, tx, ty);
    ctx.stroke();
  }
  // Low wind-hugging shrub cushions
  for (let i = 0; i < 36; i++) {
    const px = size * (0.18 + rng() * 0.64);
    const py = size * (0.46 + rng() * 0.42);
    ctx.fillStyle = `rgba(${28 + Math.floor(rng() * 26)}, ${56 + Math.floor(rng() * 34)}, ${34 + Math.floor(rng() * 20)}, 0.94)`;
    ctx.beginPath();
    ctx.ellipse(px, py, 6 + rng() * 8, 4 + rng() * 5, (rng() - 0.5) * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  // Subtle alpine heather / wildflower color specks so rocky ledges have organic botanical variety
  const specks = ['rgba(182,152,216,0.85)', 'rgba(222,192,108,0.82)', 'rgba(218,214,196,0.82)'];
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = specks[i % specks.length];
    ctx.beginPath();
    ctx.arc(size * (0.22 + rng() * 0.56), size * (0.34 + rng() * 0.38), 1.8 + rng() * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 2-quad crossed billboard geometry (4 triangles total!) for ultra-fast distant mountain LOD flora. */
function createCrossCardGeometry(width = 1.0, height = 1.0) {
  const p1 = new THREE.PlaneGeometry(width, height, 1, 1);
  p1.translate(0, height * 0.48, 0);
  const p2 = p1.clone();
  p2.rotateY(Math.PI * 0.5);
  const merged = mergeGeometries([p1, p2], false);
  p1.dispose();
  p2.dispose();
  merged.computeVertexNormals();
  return merged;
}

/** 3-card 3D shrub geometry (6 triangles total!) for lush close/mid-range coastal heather & juniper bushes. */
function createShrubGeometry() {
  const cards = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(1.55, 1.18, 1, 1);
    p.translate(0, 0.54, 0);
    p.rotateY((i / 3) * Math.PI);
    p.rotateX((i % 2 === 0 ? 1 : -1) * 0.08);
    cards.push(p);
  }
  const merged = mergeGeometries(cards, false);
  for (const p of cards) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

// ---------------------------------------------------------------------------
// 1. EZ-Tree Recursive Multi-Level Skeletal Coastal Tree Generator
//    (Adapted directly from dgreenheck/ez-tree Weber-Penn branching architecture)
// ---------------------------------------------------------------------------

function buildEzCoastalTree(seed, preset = 'pine') {
  const rng = mulberry32(seed);
  const cfg =
    preset === 'cypress'
      ? {
          trunkLen: 10.2,
          trunkRadius: 0.48,
          trunkSegs: 11,
          radialSegs: 7,
          gnarl: 0.24,
          windLean: new THREE.Vector3(-0.34, 0.08, 0.08),
          boughCount: 13,
          boughStartFrac: 0.42,
          boughLenBase: 3.9,
          boughDroop: -0.14,
          twigCount: 2,
          cardSize: 1.72,
          cardsPerTip: 5,
        }
      : preset === 'fir'
        ? {
            trunkLen: 14.2,
            trunkRadius: 0.44,
            trunkSegs: 12,
            radialSegs: 7,
            gnarl: 0.11,
            windLean: new THREE.Vector3(-0.16, 0.14, 0.04),
            boughCount: 16,
            boughStartFrac: 0.34,
            boughLenBase: 3.6,
            boughDroop: -0.20,
            twigCount: 2,
            cardSize: 1.62,
            cardsPerTip: 4,
          }
        : preset === 'spruce'
          ? {
              trunkLen: 9.2,
              trunkRadius: 0.34,
              trunkSegs: 10,
              radialSegs: 6,
              gnarl: 0.16,
              windLean: new THREE.Vector3(-0.22, 0.10, -0.05),
              boughCount: 12,
              boughStartFrac: 0.38,
              boughLenBase: 2.9,
              boughDroop: -0.16,
              twigCount: 2,
              cardSize: 1.48,
              cardsPerTip: 4,
            }
          : {
              // Gnarled cliff-edge coastal pine (hero windswept silhouette!)
              trunkLen: 11.8,
              trunkRadius: 0.46,
              trunkSegs: 12,
              radialSegs: 7,
              gnarl: 0.20,
              windLean: new THREE.Vector3(-0.28, 0.12, 0.06),
              boughCount: 14,
              boughStartFrac: 0.44,
              boughLenBase: 3.7,
              boughDroop: -0.14,
              twigCount: 2,
              cardSize: 1.68,
              cardsPerTip: 5,
            };

  const barkPositions = [];
  const barkNormals = [];
  const barkUvs = [];
  const barkIndices = [];

  const leafPositions = [];
  const leafNormals = [];
  const leafUvs = [];
  const leafColors = [];
  const leafIndices = [];

  const upAxis = new THREE.Vector3(0, 1, 0);
  const tmpRight = new THREE.Vector3();
  const tmpFwd = new THREE.Vector3();
  const tmpN = new THREE.Vector3();
  const tmpP = new THREE.Vector3();

  // Extrude a tapered gnarled tubular branch segment chain & return spine points
  const emitBranchTube = (origin, initDir, length, rStart, rEnd, segs, radial, gnarl, forceVec, flareRoot = false) => {
    const startVert = barkPositions.length / 3;
    const pos = origin.clone();
    const dir = initDir.clone().normalize();
    const stepLen = length / segs;
    const spine = [];

    for (let s = 0; s <= segs; s++) {
      const f = s / segs;
      let r = rStart + (rEnd - rStart) * Math.pow(f, 0.82);
      if (flareRoot && f < 0.16) {
        const fl = 1 - f / 0.16;
        r *= 1 + fl * fl * 0.58;
      }
      spine.push({ pos: pos.clone(), dir: dir.clone(), radius: r, frac: f });

      // Stable orthonormal ring basis around dir
      const ref = Math.abs(dir.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : upAxis;
      tmpRight.crossVectors(dir, ref).normalize();
      tmpFwd.crossVectors(tmpRight, dir).normalize();

      for (let j = 0; j <= radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        // Subtle root buttress fluting on bottom of trunk
        const flute = flareRoot && f < 0.18 ? 1 + Math.sin(a * 4 + seed) * 0.14 * (1 - f / 0.18) : 1;
        tmpN.copy(tmpRight).multiplyScalar(ca).addScaledVector(tmpFwd, sa).normalize();
        tmpP.copy(pos).addScaledVector(tmpN, r * flute);
        barkPositions.push(tmpP.x, tmpP.y, tmpP.z);
        barkNormals.push(tmpN.x, tmpN.y, tmpN.z);
        barkUvs.push((j / radial) * 2.0, f * length * 0.45);
      }

      if (s < segs) {
        // Apply organic ez-tree gnarliness + wind/gravity attraction force
        dir.x += (rng() - 0.5) * gnarl + forceVec.x * (0.08 + f * 0.12);
        dir.y += (rng() - 0.5) * gnarl * 0.5 + forceVec.y * (0.06 + f * 0.10);
        dir.z += (rng() - 0.5) * gnarl + forceVec.z * (0.08 + f * 0.12);
        dir.normalize();
        pos.addScaledVector(dir, stepLen);
      }
    }

    const ringStride = radial + 1;
    for (let s = 0; s < segs; s++) {
      for (let j = 0; j < radial; j++) {
        const a = startVert + s * ringStride + j;
        const b = a + 1;
        const c = a + ringStride;
        const d = c + 1;
        barkIndices.push(a, c, b, b, c, d);
      }
    }
    return spine;
  };

  // Canopy center used to bend foliage card vertex normals outward (AAA volumetric lighting trick!)
  const canopyCenter = new THREE.Vector3(-0.8, cfg.trunkLen * 0.68, 0);
  const emitFoliageCluster = (center, branchDir, scale, count) => {
    for (let k = 0; k < count; k++) {
      const baseV = leafPositions.length / 3;
      const yaw = (k / count) * Math.PI * 2 + rng() * 0.85;
      const pitch = -0.35 + rng() * 0.72;
      const roll = (rng() - 0.5) * 0.65;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));

      const w = scale * (0.78 + rng() * 0.42);
      const h = scale * (0.85 + rng() * 0.45);
      const ox = center.x + (rng() - 0.5) * scale * 0.36 + branchDir.x * 0.25;
      const oy = center.y + (rng() - 0.5) * scale * 0.24;
      const oz = center.z + (rng() - 0.5) * scale * 0.36 + branchDir.z * 0.25;

      // Slight V-cupped 4-vertex card so foliage reads richly from every viewing angle (including below!)
      const localVerts = [
        [-w * 0.5, -h * 0.12, 0.14 * w],
        [w * 0.5, -h * 0.12, 0.14 * w],
        [-w * 0.5, h * 0.88, -0.14 * w],
        [w * 0.5, h * 0.88, -0.14 * w],
      ];
      const uvs = [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ];
      // Subtle per-cluster canopy tint & AO darkening near core (never > 0.86 so leaves stay rich emerald!)
      const shade = 0.56 + clamp((oy / cfg.trunkLen) * 0.24, 0, 0.24) + (rng() - 0.5) * 0.10;
      const cr = clamp(0.76 * shade, 0.32, 0.80);
      const cg = clamp(0.92 * shade, 0.40, 0.88);
      const cb = clamp(0.80 * shade, 0.35, 0.80);

      for (let v = 0; v < 4; v++) {
        tmpP.set(localVerts[v][0], localVerts[v][1], localVerts[v][2]).applyQuaternion(q);
        const wx = ox + tmpP.x;
        const wy = oy + tmpP.y;
        const wz = oz + tmpP.z;
        leafPositions.push(wx, wy, wz);
        // Outward spherical normal from canopy center -> lush coherent tree shading!
        tmpN.set(wx - canopyCenter.x, (wy - canopyCenter.y) * 1.15 + 1.2, wz - canopyCenter.z).normalize();
        leafNormals.push(tmpN.x, tmpN.y, tmpN.z);
        leafUvs.push(uvs[v][0], uvs[v][1]);
        leafColors.push(cr, cg, cb);
      }
      leafIndices.push(baseV, baseV + 1, baseV + 2, baseV + 1, baseV + 3, baseV + 2);
    }
  };

  // Level 0: Main gnarled trunk (starts -0.45 m below ground so zero floating roots on slopes!)
  const trunkSpine = emitBranchTube(
    new THREE.Vector3(0, -0.45, 0),
    new THREE.Vector3((rng() - 0.5) * 0.08 - 0.06, 1.0, (rng() - 0.5) * 0.08),
    cfg.trunkLen + 0.45,
    cfg.trunkRadius,
    cfg.trunkRadius * 0.11,
    cfg.trunkSegs,
    cfg.radialSegs,
    cfg.gnarl,
    cfg.windLean,
    true
  );

  // Level 1: Primary whorling boughs + Level 2 sub-twigs + volumetric needle clusters
  const goldenAngle = 2.3999632;
  let az = rng() * Math.PI * 2;
  for (let b = 0; b < cfg.boughCount; b++) {
    const bf = b / Math.max(1, cfg.boughCount - 1);
    const trunkFrac = cfg.boughStartFrac + bf * (0.96 - cfg.boughStartFrac);
    const spineIdx = Math.min(trunkSpine.length - 1, Math.floor(trunkFrac * (trunkSpine.length - 1)));
    const anchor = trunkSpine[spineIdx];

    az += goldenAngle + (rng() - 0.5) * 0.55;
    // Coastal wind sweeps boughs subtly toward inland (-X)
    const bx = Math.cos(az) * 0.85 - 0.22;
    const bz = Math.sin(az) * 0.85;
    const elev = 0.05 + bf * 0.48 + (rng() - 0.5) * 0.22;
    const bDir = new THREE.Vector3(bx, elev, bz).normalize();

    // Conical/umbrella coastal crown taper envelope
    const taper = 1.0 - Math.pow(bf, 1.15) * 0.72;
    const bLen = cfg.boughLenBase * taper * (0.78 + rng() * 0.42);
    const bRad = anchor.radius * (0.48 + (1 - bf) * 0.16);
    const bForce = new THREE.Vector3(cfg.windLean.x * 0.45, cfg.boughDroop + bf * 0.28, cfg.windLean.z * 0.35);

    const bSpine = emitBranchTube(anchor.pos, bDir, bLen, bRad, bRad * 0.18, 5, 5, cfg.gnarl * 1.1, bForce, false);

    // Foliage pads along outer half & tip of primary bough
    const tip = bSpine[bSpine.length - 1];
    emitFoliageCluster(tip.pos, tip.dir, cfg.cardSize * (0.68 + taper * 0.45), cfg.cardsPerTip);
    const mid = bSpine[Math.max(1, Math.floor(bSpine.length * 0.62))];
    emitFoliageCluster(mid.pos, mid.dir, cfg.cardSize * (0.58 + taper * 0.38), Math.max(2, cfg.cardsPerTip - 1));

    // Level 2: Secondary lateral twigs forking off primary bough
    for (let tw = 0; tw < cfg.twigCount; tw++) {
      const tAnchor = bSpine[Math.min(bSpine.length - 1, 2 + tw)];
      const side = tw % 2 === 0 ? 1 : -1;
      const sideAxis = new THREE.Vector3().crossVectors(tAnchor.dir, upAxis).normalize();
      const twDir = tAnchor.dir
        .clone()
        .addScaledVector(sideAxis, side * (0.55 + rng() * 0.35))
        .addScaledVector(upAxis, 0.18 + rng() * 0.22)
        .normalize();
      const twLen = bLen * (0.38 + rng() * 0.18);
      const twSpine = emitBranchTube(
        tAnchor.pos,
        twDir,
        twLen,
        tAnchor.radius * 0.62,
        tAnchor.radius * 0.18,
        3,
        4,
        cfg.gnarl * 1.2,
        new THREE.Vector3(-0.1, 0.16, 0),
        false
      );
      const twTip = twSpine[twSpine.length - 1];
      emitFoliageCluster(twTip.pos, twTip.dir, cfg.cardSize * (0.55 + taper * 0.34), Math.max(2, cfg.cardsPerTip - 1));
    }
  }

  // Lush crown apex foliage tuft
  const topNode = trunkSpine[trunkSpine.length - 1];
  emitFoliageCluster(topNode.pos, topNode.dir, cfg.cardSize * 0.85, cfg.cardsPerTip + 1);

  const barkGeo = new THREE.BufferGeometry();
  barkGeo.setAttribute('position', new THREE.Float32BufferAttribute(barkPositions, 3));
  barkGeo.setAttribute('normal', new THREE.Float32BufferAttribute(barkNormals, 3));
  barkGeo.setAttribute('uv', new THREE.Float32BufferAttribute(barkUvs, 2));
  barkGeo.setIndex(barkIndices);

  const foliageGeo = new THREE.BufferGeometry();
  foliageGeo.setAttribute('position', new THREE.Float32BufferAttribute(leafPositions, 3));
  foliageGeo.setAttribute('normal', new THREE.Float32BufferAttribute(leafNormals, 3));
  foliageGeo.setAttribute('uv', new THREE.Float32BufferAttribute(leafUvs, 2));
  foliageGeo.setAttribute('color', new THREE.Float32BufferAttribute(leafColors, 3));
  foliageGeo.setIndex(leafIndices);

  return { barkGeo, foliageGeo };
}

// ---------------------------------------------------------------------------
// 2. Curved Multi-Segment Instanced Wind Grass Field (al-ro / simondev technique)
// ---------------------------------------------------------------------------

function createCurvedGrassBladeGeometry() {
  // Multi-blade natural coastal grass tuft (5 gracefully arched, criss-crossed tapered blades per tuft!)
  // 4,200 instances × 5 blades = 21,000 realistic meadow blades in 1 single GPU draw call!
  const blades = [];
  const tuftRng = mulberry32(31415);
  const segs = 4;

  for (let b = 0; b < 5; b++) {
    const positions = [];
    const uvs = [];
    const indices = [];
    const baseW = 0.042 + tuftRng() * 0.018;
    const height = 0.34 + tuftRng() * 0.26;
    const az = (b / 5) * Math.PI * 2 + (tuftRng() - 0.5) * 0.65;
    const ox = Math.cos(az) * (0.03 + tuftRng() * 0.09);
    const oz = Math.sin(az) * (0.03 + tuftRng() * 0.09);
    const droopAmp = 0.11 + tuftRng() * 0.10;

    for (let i = 0; i <= segs; i++) {
      const f = i / segs;
      const w = baseW * Math.pow(1 - f, 0.78);
      const y = f * height;
      const droop = f * f * droopAmp;
      if (i < segs) {
        positions.push(-w * 0.5, y, droop, w * 0.5, y, droop);
        uvs.push(0, f, 1, f);
      } else {
        positions.push(0, y, droop);
        uvs.push(0.5, 1);
      }
    }
    for (let i = 0; i < segs - 1; i++) {
      const r0 = i * 2;
      const r1 = (i + 1) * 2;
      indices.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);
    }
    const lastRow = (segs - 1) * 2;
    const tipIdx = segs * 2;
    indices.push(lastRow, lastRow + 1, tipIdx);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.rotateY(az);
    g.translate(ox, 0, oz);
    blades.push(g);
  }

  const merged = mergeGeometries(blades, false);
  for (const g of blades) g.dispose();
  merged.computeVertexNormals();
  return merged;
}

function createGrassMaterial(windUniforms) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: windUniforms.uTime,
      uWind: windUniforms.uWind,
      uFlash: windUniforms.uFlash,
      uFogColor: { value: new THREE.Color('#06111a') },
      uFogDensity: { value: 0.0022 },
      uFirePos: { value: new THREE.Vector3(...HEADLAND.tent.firePos) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWind;
      varying float vH;
      varying float vShade;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float gustNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      void main() {
        vH = uv.y;
        vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float s1 = hash21(instPos.xz * 0.73 + vec2(1.3, 7.1));
        float s2 = hash21(instPos.xz * 1.19 + vec2(9.7, 3.4));
        float s3 = hash21(instPos.xz * 0.51 + vec2(5.2, 11.8));
        float s4 = hash21(instPos.xz * 1.67 + vec2(17.1, 2.9));
        vShade = 0.72 + 0.56 * s1;

        // Localized traveling wind gust pockets (non-uniform waves sweeping organically across the plateau)
        vec2 gUv1 = instPos.xz * 0.075 + vec2(uTime * (0.48 + uWind * 0.32), -uTime * 0.19);
        vec2 gUv2 = instPos.xz * 0.195 + vec2(uTime * 0.72, uTime * 0.54);
        float gustPocket = gustNoise(gUv1) * 0.68 + gustNoise(gUv2) * 0.32;

        // Per-tuft independent frequency, phase, direction & stiffness -> ZERO synchronized group dancing!
        float instFreq = mix(0.66, 1.52, s1);
        float instPhase = s2 * 6.2831853;
        float instAmp = mix(0.58, 1.42, s4);
        float dirJit = (s3 - 0.5) * 1.10;
        float localSway = sin(uTime * (1.75 + uWind * 1.05) * instFreq + instPhase) * 0.55
                        + sin(uTime * (3.15 + uWind * 0.85) * mix(0.75, 1.35, s3) + instPhase * 1.7) * 0.30;
        float gust = (0.18 + gustPocket * 0.92 + localSway * (0.28 + 0.42 * gustPocket)) * instAmp;
        float flutter = sin(uTime * mix(6.2, 10.8, s4) + s2 * 37.7 + vH * 3.1) * (0.032 + 0.025 * gustPocket);

        vec3 transformed = position;
        float bend = vH * vH * (0.24 + 0.44 * uWind) * gust;
        // Dominant sea gale blowing inland (-X, slight +Z) with per-tuft directional swirl
        float wx = -0.40 * cos(dirJit) - 0.14 * sin(dirJit);
        float wz =  0.14 * cos(dirJit) - 0.40 * sin(dirJit);
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        worldPos.x += bend * wx + flutter * vH;
        worldPos.z += bend * wz + flutter * 0.65 * vH;
        worldPos.y -= min(0.32, bend * bend * 0.16);

        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uFlash;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uFirePos;
      varying float vH;
      varying float vShade;
      varying vec3 vWorldPos;

      void main() {
        // Physically linear-space storm-night coastal grass palette (deep velvety root AO -> wet dark moss -> subtle moonlit tip)
        vec3 rootCol = vec3(0.004, 0.008, 0.005);
        vec3 midCol  = vec3(0.011, 0.025, 0.014) * vShade;
        vec3 tipCol  = vec3(0.022, 0.044, 0.026) * vShade;

        vec3 col = mix(rootCol, midCol, smoothstep(0.0, 0.55, vH));
        col = mix(col, tipCol, smoothstep(0.45, 1.0, vH));

        // Subtle storm moonlight & lightning flash sheen along wet rain-slicked blade tips
        col += vec3(0.014, 0.026, 0.036) * (0.28 + uFlash * 1.4) * smoothstep(0.40, 1.0, vH);

        // Warm campfire light spill illuminating nearby meadow tufts around the storm tent
        float dFire = length(vWorldPos - uFirePos);
        float fireGlow = 1.0 / (1.0 + dFire * dFire * 0.065);
        col += vec3(0.55, 0.24, 0.07) * fireGlow * (0.30 + 0.70 * vH);

        // Exponential fog matching Three.js FogExp2 seamlessly
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });
  return mat;
}

// ---------------------------------------------------------------------------
// 3. Arching 3D Coastal Sword-Fern Rosette & Blooming Heather/Wildflower Meshes
// ---------------------------------------------------------------------------

function createFernRosetteGeometry() {
  const fronds = [];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const az = (i / count) * Math.PI * 2 + (i % 2) * 0.22;
    const len = 0.72 + (i % 3) * 0.16;
    const wid = 0.32 + (i % 2) * 0.06;
    const archH = 0.28 + (i % 3) * 0.09;

    const g = new THREE.PlaneGeometry(wid, len, 2, 5);
    const p = g.attributes.position;
    for (let v = 0; v < p.count; v++) {
      const lx = p.getX(v);
      const ly = p.getY(v) + len * 0.5; // 0..len from rosette center
      const f = clamp(ly / len, 0, 1);
      // Graceful arching outward droop + slight V-cup along central rachis
      const y = Math.sin(f * Math.PI * 0.78) * archH + Math.abs(lx) * 0.09;
      const z = f * len * 0.94;
      p.setXYZ(v, lx, y, z);
    }
    g.rotateY(az);
    g.computeVertexNormals();
    fronds.push(g);
  }
  const merged = mergeGeometries(fronds, false);
  for (const g of fronds) g.dispose();
  return merged;
}

function createWildflowerClumpGeometry() {
  const planes = [];
  const count = 4;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI;
    const g = new THREE.PlaneGeometry(0.66, 0.64, 1, 2);
    g.translate(0, 0.30, 0);
    // Gentle outward sway tilt on top edge
    const p = g.attributes.position;
    for (let v = 0; v < p.count; v++) {
      if (p.getY(v) > 0.4) p.setZ(v, (i % 2 === 0 ? 1 : -1) * 0.09);
    }
    g.rotateY(a);
    g.computeVertexNormals();
    planes.push(g);
  }
  const merged = mergeGeometries(planes, false);
  for (const g of planes) g.dispose();
  return merged;
}

// Inject lightweight GPU storm-wind sway into foliage/bark materials with organic per-instance
// desynchronized frequencies, random phases, directional swirl & traveling 2D gust pockets (ZERO group dance!)
function patchWindSwayMaterial(mat, windUniforms, { amp = 0.26, heightScale = 0.09, freq = 1.6, preserveCanopyNormal = false } = {}) {
  mat.customProgramCacheKey = () => `wind_v2_${amp.toFixed(2)}_${heightScale.toFixed(2)}_${freq.toFixed(2)}_${preserveCanopyNormal ? 1 : 0}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uTime;
    shader.uniforms.uWindStrength = windUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;
        uniform float uWindStrength;
        float _wHash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.53);
          return fract(p.x * p.y);
        }
        float _wGust2D(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(_wHash21(i), _wHash21(i + vec2(1.0, 0.0)), u.x),
            mix(_wHash21(i + vec2(0.0, 1.0)), _wHash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 _instW = vec3(0.0);
        #ifdef USE_INSTANCING
          _instW = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #else
          _instW = vec3(modelMatrix[3][0], modelMatrix[3][1], modelMatrix[3][2]);
        #endif
        float _s1 = _wHash21(_instW.xz * 0.71 + vec2(2.1, 5.7));
        float _s2 = _wHash21(_instW.xz * 1.13 + vec2(11.3, 4.9));
        float _s3 = _wHash21(_instW.xz * 0.53 + vec2(8.4, 15.2));
        float _s4 = _wHash21(_instW.xz * 1.79 + vec2(3.7, 19.1));
        float _wh = max(0.0, position.y * ${heightScale.toFixed(4)});
        // Organic localized gust pockets drifting across the cliff plateau (different plants bend at different moments!)
        float _gMain = _wGust2D(_instW.xz * 0.068 + vec2(uWindTime * 0.42, -uWindTime * 0.16));
        float _gEddy = _wGust2D(_instW.xz * 0.185 + vec2(-uWindTime * 0.34, uWindTime * 0.58));
        float _gustEnv = 0.26 + 0.74 * (_gMain * 0.68 + _gEddy * 0.32);
        // Each plant gets its own resonant frequency (0.64x..1.52x), random phase & swirl angle
        float _iFreq = mix(0.64, 1.52, _s1);
        float _iPhase = _s2 * 6.2831853;
        float _iAmp = mix(0.56, 1.44, _s4);
        float _dirJit = (_s3 - 0.5) * 1.25;
        float _wPhase = uWindTime * ${freq.toFixed(2)} * _iFreq + _iPhase;
        float _osc1 = sin(_wPhase);
        float _osc2 = sin(_wPhase * mix(1.73, 2.41, _s3) + _s4 * 6.2831 + position.x * 1.1);
        float _oscZ = sin(uWindTime * ${(freq * 0.87).toFixed(2)} * mix(0.70, 1.42, _s2) + _s3 * 6.2831 + position.z * 0.9);
        float _sway = (_osc1 * 0.52 + _osc2 * 0.24 + 0.32 * _gustEnv) * _gustEnv * _iAmp * uWindStrength;
        float _lat = _oscZ * 0.48 * _gustEnv * _iAmp * uWindStrength;
        float _cD = cos(_dirJit);
        float _sD = sin(_dirJit);
        float _dx = -_sway * _cD - _lat * _sD;
        float _dz =  _sway * 0.32 * _cD + _lat * _cD;
        float _w2 = _wh * _wh * ${amp.toFixed(4)};
        transformed.x += _w2 * _dx;
        transformed.z += _w2 * _dz;`
      );
    if (preserveCanopyNormal) {
      // Keep spherical outward canopy normals pointing upward/outward on BOTH sides of DoubleSide needle cards!
      shader.fragmentShader = shader.fragmentShader.replace(
        'float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;',
        'float faceDirection = 1.0;'
      );
    }
  };
  return mat;
}

// ---------------------------------------------------------------------------
// 4. Voronoi-Fractured Stratified Basalt Boulders & Cliff Outcrops (SeedRock style)
// ---------------------------------------------------------------------------

function buildVoronoiBasaltRock(seed, flatSlab = false) {
  const rng = mulberry32(seed);
  // Weld shared vertices on IcosahedronGeometry(1, 3) so computeVertexNormals() yields silky-smooth geological shading!
  const rawGeo = new THREE.IcosahedronGeometry(1.0, 3);
  rawGeo.deleteAttribute('uv');
  rawGeo.deleteAttribute('normal');
  const geo = mergeVertices(rawGeo, 1e-4);
  rawGeo.dispose();
  const pos = geo.attributes.position;

  // Randomize 5 planar geological cleavage cuts to give realistic fractured basalt angles
  const planes = [];
  for (let p = 0; p < 5; p++) {
    const n = new THREE.Vector3(rng() - 0.5, (rng() - 0.35) * 1.1, rng() - 0.5).normalize();
    planes.push({ n, d: 0.62 + rng() * 0.34 });
  }

  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const dir = v.clone().normalize();

    // 3D Cellular Voronoi fractures (F2 - F1 produces crisp angular rock ridge edges!)
    const vor = voronoi3(dir.x * 2.25 + seed * 0.13, dir.y * 2.45, dir.z * 2.25, seed);
    const ridge = clamp((vor.f2 - vor.f1) * 1.4, 0, 1);
    const cellFacet = 0.78 + 0.28 * Math.pow(ridge, 0.65) - 0.14 * vor.f1;

    // Horizontal basalt bedding strata + multi-octave ridged FBM micro-roughness
    const strata = Math.sin(dir.y * 12.5 + noise3(dir.x * 3, dir.y * 3, dir.z * 3, seed + 5) * 2.4) * 0.055;
    const micro = (ridgedFbm3(dir.x * 3.1, dir.y * 3.1, dir.z * 3.1, 4, seed + 17) - 0.5) * 0.18;

    let rad = cellFacet + strata + micro;
    v.copy(dir).multiplyScalar(rad);

    // Sculpt realistic cleaved basalt faces
    for (const pl of planes) {
      const proj = v.dot(pl.n);
      if (proj > pl.d) {
        v.addScaledVector(pl.n, -(proj - pl.d) * 0.68);
      }
    }

    // Broad grounded base / optional stepped cliff slab
    if (v.y < -0.25) v.y = -0.25 + (v.y + 0.25) * 0.42;
    if (flatSlab) v.y *= 0.62;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();

  // Vertex-colored damp basalt + lush velvety emerald top-moss & pale coastal lichen!
  const norm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const cDarkBasalt = new THREE.Color('#1c242b');
  const cSlateFace = new THREE.Color('#303a42');
  const cWetMoss = new THREE.Color('#243b25');
  const cLichen = new THREE.Color('#4d5f54');
  const tmpC = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const ny = norm.getY(i);
    const nVal = noise3(px * 3.6, py * 3.6, pz * 3.6, seed + 89);

    tmpC.copy(cDarkBasalt).lerp(cSlateFace, clamp(0.25 + nVal * 0.65, 0, 1));
    // Upward shelves accumulate damp emerald moss & patches of pale coastal lichen
    const mossMask = smoothstep(0.46, 0.84, ny) * smoothstep(0.22, 0.72, nVal);
    tmpC.lerp(cWetMoss, mossMask * 0.78);
    const lichenMask = smoothstep(0.68, 0.94, ny) * smoothstep(0.62, 0.88, noise3(px * 6.2, py * 6.2, pz * 6.2, seed + 131));
    tmpC.lerp(cLichen, lichenMask * 0.35);

    colors[i * 3] = tmpC.r;
    colors[i * 3 + 1] = tmpC.g;
    colors[i * 3 + 2] = tmpC.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Sculpted High-Detail Stratified Basalt Cliff Buttresses & Rugged Alpine Outcrops.
 * Uses welded high-subdivision Voronoi geometry (ZERO low-poly flat triangles!) + matching
 * screen-space basalt normal perturbation so 3D rock ledges fuse organically into mountain flanks!
 */
function buildAlpineCliffCrag(seed, mode = 'buttress') {
  const rng = mulberry32(seed);
  // Detail 3 welded mesh (~642 vertices) sculpted with sharp ridged strata -> smooth realistic granite, never low-poly crystals!
  const rawGeo = new THREE.IcosahedronGeometry(1.0, 3);
  rawGeo.deleteAttribute('uv');
  rawGeo.deleteAttribute('normal');
  const geo = mergeVertices(rawGeo, 1e-4);
  rawGeo.dispose();
  const pos = geo.attributes.position;

  // 7 organic geological cleavage planes carving natural stratified cliff faces
  const planes = [];
  for (let p = 0; p < 7; p++) {
    const n = new THREE.Vector3(
      (rng() - 0.5) * 1.35,
      (rng() - 0.38) * 0.95,
      (rng() - 0.5) * 1.35
    ).normalize();
    planes.push({ n, d: 0.54 + rng() * 0.34 });
  }

  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const dir = v.clone().normalize();

    const vor = voronoi3(dir.x * 2.3 + seed * 0.17, dir.y * 2.1, dir.z * 2.3, seed);
    const ridge = clamp((vor.f2 - vor.f1) * 1.45, 0, 1);
    const micro = (ridgedFbm3(dir.x * 3.4, dir.y * 3.0, dir.z * 3.4, 4, seed + 31) - 0.5) * 0.24;
    const strata = Math.sin(dir.y * 15.0 + noise3(dir.x * 3.2, dir.y * 3.2, dir.z * 3.2, seed + 7) * 2.8) * 0.065;
    let rad = 0.78 + 0.30 * Math.pow(ridge, 0.62) + micro + strata;
    v.copy(dir).multiplyScalar(rad);

    if (mode === 'spire') {
      // Rugged natural rocky ridge-shoulder crag (broad grounded base, organic rocky crown)
      const h01 = clamp((v.y + 1.0) * 0.5, 0, 1);
      const taper = 1.18 - 0.62 * Math.pow(h01, 1.2);
      v.x *= taper;
      v.z *= taper * 0.88;
      v.y = v.y * 1.12 + 0.12;
    } else if (mode === 'buttress') {
      // Broad layered granite cliff escarpment jutting naturally from steep mountain slopes
      v.x *= 1.45;
      v.z *= 0.92;
      v.y = v.y * 0.88;
    } else {
      // Craggy lower scree & mossy basalt outcrop above the pine treeline
      v.x *= 1.32;
      v.y = v.y * 0.72;
      v.z *= 1.18;
    }

    for (const pl of planes) {
      const proj = v.dot(pl.n);
      if (proj > pl.d) {
        v.addScaledVector(pl.n, -(proj - pl.d) * 0.68);
      }
    }
    if (v.y < -0.45) {
      v.x *= 1.15;
      v.z *= 1.15;
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();

  const norm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const cCrevice = new THREE.Color('#141c23');
  const cCliff = new THREE.Color('#28343f');
  const cRidge = new THREE.Color('#465867');
  const cMoss = new THREE.Color('#223526');
  const tmpC = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const ny = norm.getY(i);
    const nVal = noise3(px * 3.0, py * 3.0, pz * 3.0, seed + 73);
    tmpC.copy(cCrevice).lerp(cCliff, clamp(0.26 + nVal * 0.65, 0, 1));
    const mossMask = smoothstep(0.55, 0.88, ny) * smoothstep(0.35, 0.78, nVal) * (1 - smoothstep(0.3, 0.9, py));
    tmpC.lerp(cMoss, mossMask * 0.55);
    const crestMask = smoothstep(0.28, 0.86, ny) * smoothstep(0.0, 0.95, py);
    tmpC.lerp(cRidge, crestMask * 0.52);
    colors[i * 3] = tmpC.r;
    colors[i * 3 + 1] = tmpC.g;
    colors[i * 3 + 2] = tmpC.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function makeAlpineCragMaterial(windUniforms, rockBumpMap) {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.06,
    bumpMap: rockBumpMap || null,
    bumpScale: 0.20,
    envMapIntensity: 0.68,
  });
  mat.customProgramCacheKey = () => 'headland_alpine_crag_rim_v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlash = windUniforms.uFlash;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCragWPos;\nvarying vec3 vCragWNorm;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 _cw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          _cw = instanceMatrix * _cw;
        #endif
        _cw = modelMatrix * _cw;
        vCragWPos = _cw.xyz;
        mat3 _nm = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          _nm = _nm * mat3(instanceMatrix);
        #endif
        vCragWNorm = normalize(_nm * objectNormal);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uFlash;
        varying vec3 vCragWPos;
        varying vec3 vCragWNorm;
        float _cragHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float _cragNoise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(_cragHash(i), _cragHash(i + vec2(1.0, 0.0)), f.x),
                     mix(_cragHash(i + vec2(0.0, 1.0)), _cragHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float _cragRockH(vec3 pw) {
          vec2 uv = vec2(pw.z * 0.14 + pw.x * 0.08, pw.y * 0.28);
          float a = _cragNoise(uv);
          float b = _cragNoise(uv * 2.8 + vec2(3.7, 1.9));
          float shelf = 1.0 - abs(sin(pw.y * 0.52 + a * 3.2));
          float crack = 1.0 - abs(sin(pw.z * 0.28 + pw.x * 0.18 + b * 2.6));
          return shelf * shelf * 0.55 + crack * crack * 0.45;
        }`
      )
      .replace(
        '#include <fog_fragment>',
        `{
          vec3 vDir = normalize(cameraPosition - vCragWPos);
          vec3 baseN = normalize(vCragWNorm);
          float rH = _cragRockH(vCragWPos);
          vec3 dPx = dFdx(vCragWPos);
          vec3 dPy = dFdy(vCragWPos);
          vec3 r1 = cross(dPy, baseN);
          vec3 r2 = cross(baseN, dPx);
          float det = dot(dPx, r1);
          vec3 nW = normalize(abs(det) * baseN - sign(det) * (dFdx(rH) * r1 + dFdy(rH) * r2) * 1.45);

          vec3 moonDir = normalize(vec3(0.45, 0.62, 0.64));
          float ndl = clamp(dot(nW, moonDir), 0.0, 1.0);
          float rim = pow(clamp(1.0 - max(0.0, dot(vDir, nW)), 0.0, 1.0), 3.4);
          float highPeak = smoothstep(115.0, 185.0, vCragWPos.y);
          gl_FragColor.rgb *= (0.42 + 0.72 * rH * (0.45 + 0.65 * ndl));
          vec3 moonCol = vec3(0.040, 0.078, 0.122) * (1.0 + uFlash * 3.4);
          gl_FragColor.rgb += moonCol * (ndl * (0.28 + 0.45 * highPeak) + rim * (0.22 + 0.44 * highPeak));
        }
        #include <fog_fragment>`
      );
  };
  return mat;
}

function collectMountainCrags(rng) {
  const cragLists = [[], [], []]; // 0: rocky shoulder crag, 1: embedded cliff buttress, 2: lower treeline outcrop
  let count = 0;
  for (let tries = 0; tries < 2400 && count < 118; tries++) {
    const x = randRange(rng, -345, -198);
    const z = randRange(rng, -125, 128);
    const y = headlandHeightAt(x, z);
    // Keep outcrops embedded along steep mountain flanks & treeline shoulders (NEVER sticking off peak tops like crystals!)
    if (y < 102.0 || y > 168.0) continue;
    const ypx = headlandHeightAt(x + 4.0, z);
    const ymx = headlandHeightAt(x - 4.0, z);
    const ypz = headlandHeightAt(x, z + 4.0);
    const ymz = headlandHeightAt(x, z - 4.0);
    const slope = Math.max(Math.abs(ypx - y), Math.abs(ymx - y)) + Math.max(Math.abs(ypz - y), Math.abs(ymz - y));
    if (slope < 2.2) continue;

    const modeIdx = y > 140.0 ? 0 : slope > 4.2 ? 1 : 2;
    const minY = Math.min(y, ypx, ymx, ypz, ymz);
    let sx, sy, sz;
    if (modeIdx === 0) {
      sx = randRange(rng, 6.5, 13.0);
      sy = randRange(rng, 5.5, 11.5);
      sz = randRange(rng, 6.0, 12.0);
    } else if (modeIdx === 1) {
      sx = randRange(rng, 7.5, 15.0);
      sy = randRange(rng, 5.5, 10.5);
      sz = randRange(rng, 7.0, 14.0);
    } else {
      sx = randRange(rng, 5.0, 10.5);
      sy = randRange(rng, 4.0, 8.2);
      sz = randRange(rng, 5.0, 10.0);
    }
    cragLists[modeIdx].push({
      x,
      // Embed deep into the mountainside so cliff buttresses grow seamlessly out of the rock slope!
      y: minY - sy * 0.22,
      z,
      sx,
      sy,
      sz,
      rx: randRange(rng, -0.14, 0.14),
      ry: rng() * Math.PI * 2,
      rz: randRange(rng, -0.16, 0.16),
    });
    count++;
  }
  return cragLists;
}

/**
 * Shared helper: Adds 3 multi-color coastal wildflower species (~540 clumps across plateau & mountain foothills)
 * + lush 3D wind-sculpted coastal highland shrubs (~220 bushes).
 */
async function buildWildflowersAndShrubs(floraGroup, windUniforms, rng, isClearPathOrZone, yieldMicro = null, outShrubSpots = null) {
  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  // 1) 3 Distinct Multi-Color Wildflower Species (ivory/lavender, golden gorse/coral, alpine bluebell/rose-magenta)
  const flowerGeo = createWildflowerClumpGeometry();
  const speciesLists = [[], [], []];
  let flCount = 0;
  for (let tries = 0; tries < 3200 && flCount < 540; tries++) {
    const isFoothill = rng() < 0.24;
    const x = isFoothill ? randRange(rng, -225, -182) : randRange(rng, -192, -131.0);
    const z = isFoothill ? randRange(rng, -68, 68) : randRange(rng, -42, 40);
    const y = headlandHeightAt(x, z);
    if (y < 86.2 || y > 128.0) continue;
    if (!isFoothill && isClearPathOrZone(x, z, 13.4, 3.8, 3.8, 2.0)) continue;
    const sp = flCount % 3;
    speciesLists[sp].push({
      x,
      y: y - (isFoothill ? 0.14 : 0.04),
      z,
      rotY: rng() * Math.PI * 2,
      sc: isFoothill ? randRange(rng, 1.05, 1.85) : randRange(rng, 0.78, 1.48),
      tint: rng(),
    });
    flCount++;
  }

  for (let sp = 0; sp < 3; sp++) {
    const list = speciesLists[sp];
    if (!list.length) continue;
    const tex = makeWildflowerTexture(sp);
    const mat = patchWindSwayMaterial(
      new THREE.MeshStandardMaterial({
        map: tex,
        alphaTest: 0.34,
        color: '#d4dcd2',
        roughness: 0.62,
        metalness: 0.02,
        side: THREE.DoubleSide,
        envMapIntensity: 0.64,
      }),
      windUniforms,
      { amp: 0.18, heightScale: 1.1, freq: 2.65 }
    );
    const inst = new THREE.InstancedMesh(flowerGeo, mat, list.length);
    for (let i = 0; i < list.length; i++) {
      const fl = list[i];
      dummy.position.set(fl.x, fl.y, fl.z);
      dummy.rotation.set(randRange(rng, -0.08, 0.08), fl.rotY, randRange(rng, -0.08, 0.08));
      dummy.scale.setScalar(fl.sc);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      // Subtle per-clump botanical hue & brightness variation so meadows bloom richly
      const br = 0.84 + fl.tint * 0.32;
      if (sp === 0) cTmp.setRGB(0.96 * br, 0.94 * br, 1.02 * br);
      else if (sp === 1) cTmp.setRGB(1.04 * br, 0.96 * br, 0.86 * br);
      else cTmp.setRGB(0.94 * br, 0.96 * br, 1.06 * br);
      inst.setColorAt(i, cTmp);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    floraGroup.add(inst);
    if (yieldMicro) await yieldMicro();
  }

  // 2) Wind-Sculpted Coastal Highland Shrubs (juniper, coastal heather & dwarf rhododendron bushes!)
  const shrubTex = makeShrubTexture();
  const shrubGeo = createShrubGeometry();
  const shrubMat = patchWindSwayMaterial(
    new THREE.MeshLambertMaterial({
      map: shrubTex,
      alphaTest: 0.38,
      color: '#7fa184',
      side: THREE.DoubleSide,
    }),
    windUniforms,
    { amp: 0.14, heightScale: 0.85, freq: 2.05, preserveCanopyNormal: true }
  );
  const shrubSpots = Array.isArray(outShrubSpots) ? outShrubSpots : [];
  for (let tries = 0; tries < 2200 && shrubSpots.length < 220; tries++) {
    const isSlope = rng() < 0.56;
    const x = isSlope ? randRange(rng, -258, -184) : randRange(rng, -195, -132.0);
    const z = isSlope ? randRange(rng, -92, 92) : randRange(rng, -44, 42);
    const y = headlandHeightAt(x, z);
    if (y < 85.5 || y > 142.0) continue;
    const ypx = headlandHeightAt(x + 2.0, z);
    const ymx = headlandHeightAt(x - 2.0, z);
    const ypz = headlandHeightAt(x, z + 2.0);
    const ymz = headlandHeightAt(x, z - 2.0);
    const slope = Math.max(Math.abs(ypx - y), Math.abs(ymx - y)) + Math.max(Math.abs(ypz - y), Math.abs(ymz - y));
    if (slope > (isSlope ? 5.2 : 4.6)) continue;
    if (!isSlope && isClearPathOrZone(x, z, 14.5, 4.8, 4.8, 2.6)) continue;
    const minY = Math.min(y, ypx, ymx, ypz, ymz);
    shrubSpots.push({
      x,
      y: minY - (isSlope ? 0.25 : 0.08),
      z,
      rotY: rng() * Math.PI * 2,
      sx: isSlope ? randRange(rng, 1.35, 2.75) : randRange(rng, 0.82, 1.68),
      sy: isSlope ? randRange(rng, 1.15, 2.25) : randRange(rng, 0.72, 1.45),
    });
  }
  const shrubInst = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubSpots.length);
  for (let i = 0; i < shrubSpots.length; i++) {
    const s = shrubSpots[i];
    dummy.position.set(s.x, s.y, s.z);
    dummy.rotation.set(randRange(rng, -0.1, 0.1), s.rotY, randRange(rng, -0.1, 0.1));
    dummy.scale.set(s.sx, s.sy, s.sx);
    dummy.updateMatrix();
    shrubInst.setMatrixAt(i, dummy.matrix);
    const v = randRange(rng, 0.72, 1.18);
    // Mix deep storm emerald, olive-sage & subtle highland russet-heather tones
    const tone = i % 4;
    if (tone === 0) cTmp.setRGB(0.78 * v, 0.96 * v, 0.80 * v);
    else if (tone === 1) cTmp.setRGB(0.92 * v, 0.88 * v, 0.72 * v);
    else if (tone === 2) cTmp.setRGB(0.84 * v, 0.90 * v, 0.98 * v);
    else cTmp.setRGB(0.96 * v, 0.82 * v, 0.90 * v);
    shrubInst.setColorAt(i, cTmp);
  }
  shrubInst.instanceMatrix.needsUpdate = true;
  if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
  floraGroup.add(shrubInst);
  if (yieldMicro) await yieldMicro();
  return shrubSpots;
}

/**
 * Spatial canopy density sampler for realistic "rain hitting dense forest leaves" audio:
 * denser groves produce thicker overlapping leaf-patter, closer canopy drips, and wind rustle!
 */
function createForestCanopySampler(treeSpecs, shrubSpots = []) {
  // Pack [x, y, z, radius, weight] into a flat Float32Array for <0.01ms zero-GC per-frame queries
  const items = [];
  for (const spec of treeSpecs) {
    for (const p of spec.placements) {
      // Only include trees reachable near or bordering the walkable plateau/flanks
      if (p.x < -235 || p.x > -120 || Math.abs(p.z) > 78) continue;
      items.push(p.x, p.y + 4.8 * p.scale, p.z, 3.8 * p.scale, 1.05 * p.scale);
    }
  }
  if (Array.isArray(shrubSpots)) {
    for (const s of shrubSpots) {
      if (s.x < -220 || s.x > -122 || Math.abs(s.z) > 66) continue;
      items.push(s.x, s.y + 1.1 * s.sy, s.z, 1.6 * s.sx, 0.14 * s.sx);
    }
  }
  const data = new Float32Array(items);
  const count = data.length / 5;

  return function sampleForestCanopy(px, pz, py = 92) {
    let rawDensity = 0;
    let overhead = 0;
    let nearbyCount = 0;
    for (let i = 0; i < count; i++) {
      const o = i * 5;
      const dx = px - data[o];
      const dz = pz - data[o + 2];
      const d2 = dx * dx + dz * dz;
      if (d2 > 324) continue; // 18 m max acoustic reach (keeps open concrete plinth clearly distinct from dense woods)
      const rad = data[o + 3];
      const wt = data[o + 4];
      const dy = Math.abs(py - data[o + 1]);
      // Climbing high up the 24m lighthouse naturally softens forest floor leaf proximity to distant canopy murmur
      const vAtten = 1 / (1 + Math.max(0, dy - 6.5) * 0.11);
      const sigma = rad * 1.08;
      const contrib = Math.exp(-d2 / (2 * sigma * sigma)) * wt * vAtten;
      rawDensity += contrib;
      if (d2 < rad * rad * 1.55 && dy < 11) {
        nearbyCount++;
        const ov = (1 - Math.sqrt(d2) / (rad * 1.25)) * vAtten;
        if (ov > overhead) overhead = ov;
      }
    }
    // Sharp spatial contrast: bare lighthouse plinth (~0.08..0.18), woodland edge (~0.35..0.55), dense forest (~0.90..1.35!)
    const density = clamp(1.38 * (1 - Math.exp(-rawDensity * 0.56)), 0, 1.35);
    return {
      density,
      overhead: clamp(overhead, 0, 1),
      nearbyCount,
    };
  };
}

/**
 * Ultra-Lightweight Distant Mountain LOD Pixel-Card Impostors (only 4 triangles per plant!):
 * Populates the distant basalt mountain flanks, rocky terraces & high alpine crevices with
 * sparse clinging cliff-pines (~420) + alpine tussock grass, cliff-shrubs & heather specks (~820)
 * in just 2 draw calls — massive visual richness on the mountains at virtually ZERO GPU cost!
 */
async function buildDistantMountainLODFlora(floraGroup, windUniforms, rng, yieldMicro = null) {
  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  // Layer 1: Distant Sparse Clinging Alpine Cliff-Pines (128x128 pixel impostors, 4 tris each!)
  const lodTreeTex = makeDistantMountainTreeImpostorTex();
  const lodTreeGeo = createCrossCardGeometry(5.8, 9.6);
  const lodTreeMat = patchWindSwayMaterial(
    new THREE.MeshLambertMaterial({
      map: lodTreeTex,
      alphaTest: 0.42,
      color: '#6b8e78',
      side: THREE.DoubleSide,
    }),
    windUniforms,
    { amp: 0.22, heightScale: 0.12, freq: 1.55, preserveCanopyNormal: true }
  );
  const lodTreeSpots = [];
  for (let tries = 0; tries < 3600 && lodTreeSpots.length < 420; tries++) {
    const x = randRange(rng, -352, -196);
    const z = randRange(rng, -138, 138);
    const y = headlandHeightAt(x, z);
    // Cling sparsely along mountain flanks, gullies & alpine shoulders up to 176 m (below highest bare rock tips)
    if (y < 104.0 || y > 176.0) continue;
    const ypx = headlandHeightAt(x + 3.0, z);
    const ymx = headlandHeightAt(x - 3.0, z);
    const ypz = headlandHeightAt(x, z + 3.0);
    const ymz = headlandHeightAt(x, z - 3.0);
    const slope = Math.max(Math.abs(ypx - y), Math.abs(ymx - y)) + Math.max(Math.abs(ypz - y), Math.abs(ymz - y));
    if (slope > 6.8) continue;
    // Higher elevation = sparser, smaller wind-stunted alpine krummholz pines!
    const alt01 = clamp((y - 104.0) / 72.0, 0, 1);
    if (rng() < alt01 * 0.52) continue;
    const minY = Math.min(y, ypx, ymx, ypz, ymz);
    const sc = randRange(rng, 0.72, 1.45) * (1.0 - alt01 * 0.42);
    lodTreeSpots.push({
      x,
      y: minY - 0.55,
      z,
      sc,
      rotY: rng() * Math.PI * 2,
      lean: randRange(rng, -0.10, 0.10),
    });
  }
  if (lodTreeSpots.length) {
    const lodTreeInst = new THREE.InstancedMesh(lodTreeGeo, lodTreeMat, lodTreeSpots.length);
    for (let i = 0; i < lodTreeSpots.length; i++) {
      const p = lodTreeSpots[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rotY, p.lean);
      dummy.scale.set(p.sc, p.sc * randRange(rng, 0.88, 1.16), p.sc);
      dummy.updateMatrix();
      lodTreeInst.setMatrixAt(i, dummy.matrix);
      const s = randRange(rng, 0.72, 1.20);
      cTmp.setRGB(0.76 * s, 0.94 * s, 0.86 * s);
      lodTreeInst.setColorAt(i, cTmp);
    }
    lodTreeInst.instanceMatrix.needsUpdate = true;
    if (lodTreeInst.instanceColor) lodTreeInst.instanceColor.needsUpdate = true;
    floraGroup.add(lodTreeInst);
  }
  if (yieldMicro) await yieldMicro();

  // Layer 2: Distant Mountain Cliff-Shrubs, Alpine Tussock Grass & Highland Heather Pixel Cards (~820 instances!)
  const lodScrubTex = makeDistantMountainScrubImpostorTex();
  const lodScrubGeo = createCrossCardGeometry(3.2, 2.3);
  const lodScrubMat = patchWindSwayMaterial(
    new THREE.MeshLambertMaterial({
      map: lodScrubTex,
      alphaTest: 0.36,
      color: '#7da084',
      side: THREE.DoubleSide,
    }),
    windUniforms,
    { amp: 0.14, heightScale: 0.35, freq: 2.25, preserveCanopyNormal: true }
  );
  const lodScrubSpots = [];
  for (let tries = 0; tries < 4200 && lodScrubSpots.length < 820; tries++) {
    const x = randRange(rng, -348, -194);
    const z = randRange(rng, -135, 135);
    const y = headlandHeightAt(x, z);
    if (y < 98.0 || y > 172.0) continue;
    const ypx = headlandHeightAt(x + 2.5, z);
    const ymx = headlandHeightAt(x - 2.5, z);
    const ypz = headlandHeightAt(x, z + 2.5);
    const ymz = headlandHeightAt(x, z - 2.5);
    const slope = Math.max(Math.abs(ypx - y), Math.abs(ymx - y)) + Math.max(Math.abs(ypz - y), Math.abs(ymz - y));
    if (slope > 6.5) continue;
    const minY = Math.min(y, ypx, ymx, ypz, ymz);
    const alt01 = clamp((y - 98.0) / 74.0, 0, 1);
    const sc = randRange(rng, 0.72, 1.65) * (1.0 - alt01 * 0.32);
    lodScrubSpots.push({
      x,
      y: minY - 0.32,
      z,
      sc,
      rotY: rng() * Math.PI * 2,
      tone: tries % 5,
    });
  }
  if (lodScrubSpots.length) {
    const lodScrubInst = new THREE.InstancedMesh(lodScrubGeo, lodScrubMat, lodScrubSpots.length);
    for (let i = 0; i < lodScrubSpots.length; i++) {
      const p = lodScrubSpots[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(randRange(rng, -0.12, 0.12), p.rotY, randRange(rng, -0.12, 0.12));
      dummy.scale.set(p.sc, p.sc * randRange(rng, 0.78, 1.18), p.sc);
      dummy.updateMatrix();
      lodScrubInst.setMatrixAt(i, dummy.matrix);
      const b = randRange(rng, 0.76, 1.24);
      // Rich highland botanical palette across the rocky ledges: storm moss, olive grass, lavender heather, golden gorse, sage
      if (p.tone === 0) cTmp.setRGB(0.72 * b, 0.95 * b, 0.78 * b);
      else if (p.tone === 1) cTmp.setRGB(0.90 * b, 0.92 * b, 0.68 * b);
      else if (p.tone === 2) cTmp.setRGB(0.96 * b, 0.80 * b, 1.05 * b);
      else if (p.tone === 3) cTmp.setRGB(1.04 * b, 0.92 * b, 0.72 * b);
      else cTmp.setRGB(0.78 * b, 0.88 * b, 0.96 * b);
      lodScrubInst.setColorAt(i, cTmp);
    }
    lodScrubInst.instanceMatrix.needsUpdate = true;
    if (lodScrubInst.instanceColor) lodScrubInst.instanceColor.needsUpdate = true;
    floraGroup.add(lodScrubInst);
  }
  if (yieldMicro) await yieldMicro();
}

// ---------------------------------------------------------------------------
// Unified Builder: Populate the Entire Headland with Realistic Forest, Meadow,
// Ferns, Wildflowers & Voronoi Stratified Basalt Rocks
// ---------------------------------------------------------------------------

export async function buildHeadlandFloraAndRocksAsync(parent, { rockBumpMap = null, yieldMicro = async () => {} } = {}) {
  const floraGroup = new THREE.Group();
  floraGroup.name = 'headland-procedural-flora-and-rocks';
  parent.add(floraGroup);

  const windUniforms = {
    uTime: { value: 0 },
    uWind: { value: 0.9 },
    uFlash: { value: 0 },
  };

  const lh = HEADLAND.lighthouse;
  const tent = HEADLAND.tent;
  const rng = mulberry32(202612);

  const isClearPathOrZone = (x, z, padLh = 14.0, padTent = 4.6, padBridge = 4.6, pathW = 2.6) => {
    if (Math.hypot(x - lh.x, z - lh.z) < padLh) return true;
    if (Math.hypot(x - tent.x, z - tent.z) < padTent) return true;
    if (Math.hypot(x - -130.5, z - HEADLAND.bridge.z) < padBridge) return true;
    const dPath1 = Math.abs((z - HEADLAND.bridge.z) - (x - -130.0) * ((2.5 - HEADLAND.bridge.z) / -12.0));
    if (x <= -129.0 && x >= -144.5 && dPath1 < pathW) return true;
    const dPath2 = Math.abs((z - 2.5) - (x - -142.0) * ((1.4 - 2.5) / -11.0));
    if (x <= -140.5 && x >= -155.5 && dPath2 < pathW) return true;
    return false;
  };

  // Micro-slice 1: Bark texture
  const barkTex = makeBarkTextures();
  await yieldMicro();

  // Micro-slice 2: Pine needle foliage texture
  const pineLeafTex = makePineFoliageTexture();
  await yieldMicro();

  const barkMat = patchWindSwayMaterial(
    new THREE.MeshStandardMaterial({
      map: barkTex.map,
      bumpMap: barkTex.bumpMap,
      bumpScale: 0.055,
      color: '#9c8a78',
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.45,
    }),
    windUniforms,
    { amp: 0.22, heightScale: 0.085, freq: 1.55 }
  );

  const foliageMat = patchWindSwayMaterial(
    new THREE.MeshLambertMaterial({
      map: pineLeafTex,
      alphaTest: 0.44,
      vertexColors: true,
      color: '#5a7e60',
      side: THREE.DoubleSide,
    }),
    windUniforms,
    { amp: 0.30, heightScale: 0.09, freq: 1.75, preserveCanopyNormal: true }
  );

  const treeSpecs = [
    { seed: 1011, preset: 'pine', placements: [] },
    { seed: 2029, preset: 'fir', placements: [] },
    { seed: 3041, preset: 'cypress', placements: [] },
    { seed: 4057, preset: 'spruce', placements: [] },
  ];

  const totalTreesTarget = 235;
  let treeCount = 0;
  for (let tries = 0; tries < 2600 && treeCount < totalTreesTarget; tries++) {
    const isInland = rng() < 0.72;
    const x = isInland ? randRange(rng, -315, -162) : randRange(rng, -196, -133.5);
    const z = isInland ? randRange(rng, -118, 118) : randRange(rng, -48, 46);
    const y = headlandHeightAt(x, z);
    // Keep highest alpine granite spires above 166 m bare & craggy (realistic coastal timberline)
    if (y < 84.0 || y > 166.0) continue;
    const ypx = headlandHeightAt(x + 2.6, z);
    const ymx = headlandHeightAt(x - 2.6, z);
    const ypz = headlandHeightAt(x, z + 2.6);
    const ymz = headlandHeightAt(x, z - 2.6);
    const slope = Math.max(Math.abs(ypx - y), Math.abs(ymx - y)) + Math.max(Math.abs(ypz - y), Math.abs(ymz - y));
    if (slope > (isInland ? 4.3 : 5.4)) continue;
    if (isClearPathOrZone(x, z, 17.5, 8.2, 8.8, 5.2)) continue;
    if (x > -149 && x < -132 && z > 2.5 && z < 18.5) continue;

    // Anchor trunk at the lowest neighboring terrain sample so steep mountain slopes NEVER float trunks
    const minGroundY = Math.min(y, ypx, ymx, ypz, ymz);
    const specIdx = !isInland ? (rng() < 0.55 ? 0 : rng() < 0.8 ? 2 : 3) : (rng() < 0.45 ? 1 : rng() < 0.75 ? 0 : 2);
    const scale = isInland ? randRange(rng, 1.05, 1.75) : randRange(rng, 0.72, 1.24);
    treeSpecs[specIdx].placements.push({
      x,
      y: minGroundY - (isInland ? 0.65 : 0.24),
      z,
      scale,
      rotY: rng() * Math.PI * 2,
      leanZ: randRange(rng, -0.06, 0.06),
    });
    treeCount++;
  }

  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  // Micro-slices 3..6: Build ONE EZ-Tree species per slice (~8-12ms each!)
  for (const spec of treeSpecs) {
    if (!spec.placements.length) continue;
    const { barkGeo, foliageGeo } = buildEzCoastalTree(spec.seed, spec.preset);
    const barkInst = new THREE.InstancedMesh(barkGeo, barkMat, spec.placements.length);
    const leafInst = new THREE.InstancedMesh(foliageGeo, foliageMat, spec.placements.length);
    barkInst.receiveShadow = true;
    leafInst.receiveShadow = true;

    for (let i = 0; i < spec.placements.length; i++) {
      const p = spec.placements[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rotY, p.leanZ);
      dummy.scale.set(p.scale, p.scale * randRange(rng, 0.92, 1.12), p.scale);
      dummy.updateMatrix();
      barkInst.setMatrixAt(i, dummy.matrix);
      leafInst.setMatrixAt(i, dummy.matrix);

      const tShade = randRange(rng, 0.78, 1.18);
      cTmp.setRGB(0.84 * tShade, 0.96 * tShade, 0.88 * tShade);
      leafInst.setColorAt(i, cTmp);
    }
    barkInst.instanceMatrix.needsUpdate = true;
    leafInst.instanceMatrix.needsUpdate = true;
    if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
    floraGroup.add(barkInst, leafInst);
    await yieldMicro();
  }

  // Micro-slice 7: 21,000-blade curved wind grass tufts
  const grassGeo = createCurvedGrassBladeGeometry();
  const grassMat = createGrassMaterial(windUniforms);
  const grassSpots = [];
  const grassTarget = 4200;
  for (let tries = 0; tries < 22000 && grassSpots.length < grassTarget; tries++) {
    const x = randRange(rng, -192, -130.6);
    const z = randRange(rng, -44, 42);
    const y = headlandHeightAt(x, z);
    if (y < 86.2 || y > 116.0) continue;
    if (isClearPathOrZone(x, z, 13.0, 3.6, 3.6, 1.85)) continue;
    const clump = valueNoise2(x * 0.28, z * 0.28);
    if (clump < 0.34 && rng() < 0.75) continue;

    const clusterN = 2 + Math.floor(rng() * 3);
    for (let c = 0; c < clusterN && grassSpots.length < grassTarget; c++) {
      const gx = x + (rng() - 0.5) * 0.55;
      const gz = z + (rng() - 0.5) * 0.55;
      const gy = headlandHeightAt(gx, gz);
      if (gy < 86.0) continue;
      grassSpots.push({
        x: gx,
        y: gy - 0.03,
        z: gz,
        rotY: rng() * Math.PI * 2,
        sx: randRange(rng, 0.85, 1.35),
        sy: randRange(rng, 0.65, 1.55) * (0.75 + clump * 0.45),
      });
    }
  }
  const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassSpots.length);
  grassInst.frustumCulled = false;
  for (let i = 0; i < grassSpots.length; i++) {
    const g = grassSpots[i];
    dummy.position.set(g.x, g.y, g.z);
    dummy.rotation.set(randRange(rng, -0.08, 0.08), g.rotY, 0);
    dummy.scale.set(g.sx, g.sy, g.sx);
    dummy.updateMatrix();
    grassInst.setMatrixAt(i, dummy.matrix);
  }
  grassInst.instanceMatrix.needsUpdate = true;
  floraGroup.add(grassInst);
  await yieldMicro();

  // Micro-slice 8: Arching 3D Coastal Sword-Fern Rosettes
  const fernTex = makeFernFrondTexture();
  const fernGeo = createFernRosetteGeometry();
  const fernMat = patchWindSwayMaterial(
    new THREE.MeshStandardMaterial({
      map: fernTex,
      alphaTest: 0.38,
      color: '#88a87e',
      roughness: 0.54,
      metalness: 0.04,
      side: THREE.DoubleSide,
      envMapIntensity: 0.62,
    }),
    windUniforms,
    { amp: 0.16, heightScale: 1.0, freq: 2.35 }
  );
  const fernSpots = [];
  for (let tries = 0; tries < 2200 && fernSpots.length < 380; tries++) {
    const x = randRange(rng, -195, -131.0);
    const z = randRange(rng, -42, 40);
    const y = headlandHeightAt(x, z);
    if (y < 86.0 || y > 122.0) continue;
    if (isClearPathOrZone(x, z, 13.6, 4.1, 4.0, 2.2)) continue;
    fernSpots.push({ x, y: y - 0.04, z, rotY: rng() * Math.PI * 2, sc: randRange(rng, 0.72, 1.48) });
  }
  const fernInst = new THREE.InstancedMesh(fernGeo, fernMat, fernSpots.length);
  for (let i = 0; i < fernSpots.length; i++) {
    const f = fernSpots[i];
    dummy.position.set(f.x, f.y, f.z);
    dummy.rotation.set(randRange(rng, -0.1, 0.1), f.rotY, randRange(rng, -0.1, 0.1));
    dummy.scale.setScalar(f.sc);
    dummy.updateMatrix();
    fernInst.setMatrixAt(i, dummy.matrix);
    const s = randRange(rng, 0.76, 1.15);
    cTmp.setRGB(0.84 * s, 0.98 * s, 0.80 * s);
    fernInst.setColorAt(i, cTmp);
  }
  fernInst.instanceMatrix.needsUpdate = true;
  if (fernInst.instanceColor) fernInst.instanceColor.needsUpdate = true;
  floraGroup.add(fernInst);
  await yieldMicro();

  // Micro-slices 9..12: 3 Multi-Color Coastal Wildflower Species + Highland Shrubs
  const shrubSpots = await buildWildflowersAndShrubs(floraGroup, windUniforms, rng, isClearPathOrZone, yieldMicro);

  // Micro-slices 10..14: Build ONE Voronoi Stratified Basalt Rock variant per slice!
  const rockMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    bumpMap: rockBumpMap || null,
    bumpScale: 0.06,
    roughness: 0.68,
    metalness: 0.09,
    envMapIntensity: 0.72,
  });
  const rockSeeds = [
    [5101, false],
    [5209, true],
    [5323, false],
    [5441, true],
    [5569, false],
  ];
  const rockLists = rockSeeds.map(() => []);
  let rockTotal = 0;
  for (let tries = 0; tries < 950 && rockTotal < 115; tries++) {
    const x = randRange(rng, -196, -130.5);
    const z = randRange(rng, -44, 42);
    const y = headlandHeightAt(x, z);
    if (y < 85.0 || y > 124.0) continue;
    if (isClearPathOrZone(x, z, 14.4, 4.9, 4.8, 2.7)) continue;
    const vIdx = rockTotal % rockSeeds.length;
    const isHeroOutcrop = rng() < 0.24;
    const sx = isHeroOutcrop ? randRange(rng, 1.55, 3.25) : randRange(rng, 0.55, 1.55);
    const sy = isHeroOutcrop ? randRange(rng, 1.05, 2.35) : randRange(rng, 0.38, 1.15);
    const sz = isHeroOutcrop ? randRange(rng, 1.45, 3.10) : randRange(rng, 0.52, 1.50);
    rockLists[vIdx].push({
      x,
      y: y - sy * 0.24,
      z,
      sx,
      sy,
      sz,
      rx: randRange(rng, -0.14, 0.14),
      ry: rng() * Math.PI * 2,
      rz: randRange(rng, -0.14, 0.14),
    });
    rockTotal++;
  }

  for (let vIdx = 0; vIdx < rockSeeds.length; vIdx++) {
    const list = rockLists[vIdx];
    if (!list.length) continue;
    const geo = buildVoronoiBasaltRock(rockSeeds[vIdx][0], rockSeeds[vIdx][1]);
    const rInst = new THREE.InstancedMesh(geo, rockMat, list.length);
    rInst.receiveShadow = true;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(r.rx, r.ry, r.rz);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      rInst.setMatrixAt(i, dummy.matrix);
    }
    rInst.instanceMatrix.needsUpdate = true;
    floraGroup.add(rInst);
    await yieldMicro();
  }

  // --- F) Sculpted 3D Sharp-Faceted Alpine Basalt Cliff Buttresses & Jagged Peak Spires (~168 megastructures!) ---
  const cragMat = makeAlpineCragMaterial(windUniforms, rockBumpMap);
  const cragLists = collectMountainCrags(rng);
  const cragSpecs = [
    [6113, 'spire'],
    [6229, 'buttress'],
    [6343, 'ridge'],
  ];
  for (let cIdx = 0; cIdx < cragSpecs.length; cIdx++) {
    const list = cragLists[cIdx];
    if (!list.length) continue;
    const cGeo = buildAlpineCliffCrag(cragSpecs[cIdx][0], cragSpecs[cIdx][1]);
    const cInst = new THREE.InstancedMesh(cGeo, cragMat, list.length);
    cInst.receiveShadow = true;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(r.rx, r.ry, r.rz);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      cInst.setMatrixAt(i, dummy.matrix);
    }
    cInst.instanceMatrix.needsUpdate = true;
    floraGroup.add(cInst);
    await yieldMicro();
  }

  // --- G) Ultra-Lightweight Distant Mountain LOD Pixel-Card Impostors (~420 Cliff Pines + ~820 Scrub/Grass/Heather!) ---
  await buildDistantMountainLODFlora(floraGroup, windUniforms, rng, yieldMicro);

  const sampleForestCanopy = createForestCanopySampler(treeSpecs, shrubSpots);

  const update = (time, wind, flash) => {
    windUniforms.uTime.value = time;
    windUniforms.uWind.value = wind;
    windUniforms.uFlash.value = flash;
  };

  return { group: floraGroup, update, sampleForestCanopy };
}

export function buildHeadlandFloraAndRocks(parent, { rockBumpMap = null } = {}) {
  const floraGroup = new THREE.Group();
  floraGroup.name = 'headland-procedural-flora-and-rocks';
  parent.add(floraGroup);

  const windUniforms = {
    uTime: { value: 0 },
    uWind: { value: 0.9 },
    uFlash: { value: 0 },
  };

  const lh = HEADLAND.lighthouse;
  const tent = HEADLAND.tent;
  const rng = mulberry32(202612);

  // Clearance helper: keeps footpaths, bridgehead, tent floor, and lighthouse plinth stairs 100% unobstructed!
  const isClearPathOrZone = (x, z, padLh = 14.0, padTent = 4.6, padBridge = 4.6, pathW = 2.6) => {
    if (Math.hypot(x - lh.x, z - lh.z) < padLh) return true;
    if (Math.hypot(x - tent.x, z - tent.z) < padTent) return true;
    if (Math.hypot(x - -130.5, z - HEADLAND.bridge.z) < padBridge) return true;
    // Footpath 1: bridgehead (-130, -3.94) -> tent (-142, 2.5)
    const dPath1 = Math.abs((z - HEADLAND.bridge.z) - (x - -130.0) * ((2.5 - HEADLAND.bridge.z) / -12.0));
    if (x <= -129.0 && x >= -144.5 && dPath1 < pathW) return true;
    // Footpath 2: tent (-142, 2.5) -> lighthouse north stairs (-153, 1.4)
    const dPath2 = Math.abs((z - 2.5) - (x - -142.0) * ((1.4 - 2.5) / -11.0));
    if (x <= -140.5 && x >= -155.5 && dPath2 < pathW) return true;
    return false;
  };

  // --- A) EZ-Tree Recursive Multi-Level Branching Coastal Forest (4 species, ~235 trees!) ---
  const barkTex = makeBarkTextures();
  const pineLeafTex = makePineFoliageTexture();

  const barkMat = patchWindSwayMaterial(
    new THREE.MeshStandardMaterial({
      map: barkTex.map,
      bumpMap: barkTex.bumpMap,
      bumpScale: 0.055,
      color: '#9c8a78',
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.45,
    }),
    windUniforms,
    { amp: 0.22, heightScale: 0.085, freq: 1.55 }
  );

  // MeshLambertMaterial + non-flipped spherical canopy normals = ZERO chalky grey specular blowout
  // and ZERO pitch-black backfaces — rich, velvety dark-emerald coastal storm pine canopies!
  const foliageMat = patchWindSwayMaterial(
    new THREE.MeshLambertMaterial({
      map: pineLeafTex,
      alphaTest: 0.44,
      vertexColors: true,
      color: '#5a7e60',
      side: THREE.DoubleSide,
    }),
    windUniforms,
    { amp: 0.30, heightScale: 0.09, freq: 1.75, preserveCanopyNormal: true }
  );

  const treeSpecs = [
    { seed: 1011, preset: 'pine', placements: [] },
    { seed: 2029, preset: 'fir', placements: [] },
    { seed: 3041, preset: 'cypress', placements: [] },
    { seed: 4057, preset: 'spruce', placements: [] },
  ];

  // Collect ~235 organically distributed trees: windswept cliff pines near plateau + dense forested inland mountains
  const totalTreesTarget = 235;
  let treeCount = 0;
  for (let tries = 0; tries < 2600 && treeCount < totalTreesTarget; tries++) {
    const isInland = rng() < 0.72;
    const x = isInland ? randRange(rng, -315, -162) : randRange(rng, -196, -133.5);
    const z = isInland ? randRange(rng, -118, 118) : randRange(rng, -48, 46);
    const y = headlandHeightAt(x, z);
    if (y < 84.0 || y > 166.0) continue;
    // Steep cliff drop check: sample 4 neighbors and anchor trunk to lowest ground sample
    const ypx = headlandHeightAt(x + 2.6, z);
    const ymx = headlandHeightAt(x - 2.6, z);
    const ypz = headlandHeightAt(x, z + 2.6);
    const ymz = headlandHeightAt(x, z - 2.6);
    const slope = Math.max(Math.abs(ypx - y), Math.abs(ymx - y)) + Math.max(Math.abs(ypz - y), Math.abs(ymz - y));
    if (slope > (isInland ? 4.3 : 5.4)) continue;
    if (isClearPathOrZone(x, z, 17.5, 8.2, 8.8, 5.2)) continue;
    // Keep panoramic east vista from the lighthouse gallery & lookout bench framed rather than blocked
    if (x > -149 && x < -132 && z > 2.5 && z < 18.5) continue;

    // Select species by terrain zone (windswept cypress/pine near cliffs, towering Douglas firs inland)
    const minGroundY = Math.min(y, ypx, ymx, ypz, ymz);
    const specIdx = !isInland ? (rng() < 0.55 ? 0 : rng() < 0.8 ? 2 : 3) : (rng() < 0.45 ? 1 : rng() < 0.75 ? 0 : 2);
    const scale = isInland ? randRange(rng, 1.05, 1.75) : randRange(rng, 0.72, 1.24);
    treeSpecs[specIdx].placements.push({
      x,
      y: minGroundY - (isInland ? 0.65 : 0.24),
      z,
      scale,
      rotY: rng() * Math.PI * 2,
      leanZ: randRange(rng, -0.06, 0.06),
    });
    treeCount++;
  }

  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  for (const spec of treeSpecs) {
    if (!spec.placements.length) continue;
    const { barkGeo, foliageGeo } = buildEzCoastalTree(spec.seed, spec.preset);
    const barkInst = new THREE.InstancedMesh(barkGeo, barkMat, spec.placements.length);
    const leafInst = new THREE.InstancedMesh(foliageGeo, foliageMat, spec.placements.length);
    barkInst.receiveShadow = true;
    leafInst.receiveShadow = true;

    for (let i = 0; i < spec.placements.length; i++) {
      const p = spec.placements[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rotY, p.leanZ);
      dummy.scale.set(p.scale, p.scale * randRange(rng, 0.92, 1.12), p.scale);
      dummy.updateMatrix();
      barkInst.setMatrixAt(i, dummy.matrix);
      leafInst.setMatrixAt(i, dummy.matrix);

      const tShade = randRange(rng, 0.78, 1.18);
      cTmp.setRGB(0.84 * tShade, 0.96 * tShade, 0.88 * tShade);
      leafInst.setColorAt(i, cTmp);
    }
    barkInst.instanceMatrix.needsUpdate = true;
    leafInst.instanceMatrix.needsUpdate = true;
    if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
    floraGroup.add(barkInst, leafInst);
  }

  // --- B) GPU-Instanced Curved Wind Grass Meadow (4,200 multi-blade tufts = 21,000 blades across cliff plateau!) ---
  const grassGeo = createCurvedGrassBladeGeometry();
  const grassMat = createGrassMaterial(windUniforms);
  const grassSpots = [];
  const grassTarget = 4200;
  for (let tries = 0; tries < 22000 && grassSpots.length < grassTarget; tries++) {
    // Organic clumped meadow patches around cliff rim, tent clearing, lighthouse lawn & trail shoulders
    const x = randRange(rng, -192, -130.6);
    const z = randRange(rng, -44, 42);
    const y = headlandHeightAt(x, z);
    if (y < 86.2 || y > 116.0) continue;
    if (isClearPathOrZone(x, z, 13.0, 3.6, 3.6, 1.85)) continue;
    // Cluster into realistic coastal grass tussocks via 2D value noise
    const clump = valueNoise2(x * 0.28, z * 0.28);
    if (clump < 0.34 && rng() < 0.75) continue;

    // Add 3–5 clustered blades per tussock spot for authentic dense meadow look
    const clusterN = 2 + Math.floor(rng() * 3);
    for (let c = 0; c < clusterN && grassSpots.length < grassTarget; c++) {
      const gx = x + (rng() - 0.5) * 0.55;
      const gz = z + (rng() - 0.5) * 0.55;
      const gy = headlandHeightAt(gx, gz);
      if (gy < 86.0) continue;
      grassSpots.push({
        x: gx,
        y: gy - 0.03,
        z: gz,
        rotY: rng() * Math.PI * 2,
        sx: randRange(rng, 0.85, 1.35),
        sy: randRange(rng, 0.65, 1.55) * (0.75 + clump * 0.45),
      });
    }
  }

  const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassSpots.length);
  grassInst.frustumCulled = false;
  for (let i = 0; i < grassSpots.length; i++) {
    const g = grassSpots[i];
    dummy.position.set(g.x, g.y, g.z);
    dummy.rotation.set(randRange(rng, -0.08, 0.08), g.rotY, 0);
    dummy.scale.set(g.sx, g.sy, g.sx);
    dummy.updateMatrix();
    grassInst.setMatrixAt(i, dummy.matrix);
  }
  grassInst.instanceMatrix.needsUpdate = true;
  floraGroup.add(grassInst);

  // --- C) Arching 3D Coastal Sword-Fern Rosettes (~380 lush ground-cover ferns!) ---
  const fernTex = makeFernFrondTexture();
  const fernGeo = createFernRosetteGeometry();
  const fernMat = patchWindSwayMaterial(
    new THREE.MeshStandardMaterial({
      map: fernTex,
      alphaTest: 0.38,
      color: '#88a87e',
      roughness: 0.54,
      metalness: 0.04,
      side: THREE.DoubleSide,
      envMapIntensity: 0.62,
    }),
    windUniforms,
    { amp: 0.16, heightScale: 1.0, freq: 2.35 }
  );

  const fernSpots = [];
  for (let tries = 0; tries < 2200 && fernSpots.length < 380; tries++) {
    const x = randRange(rng, -195, -131.0);
    const z = randRange(rng, -42, 40);
    const y = headlandHeightAt(x, z);
    if (y < 86.0 || y > 122.0) continue;
    if (isClearPathOrZone(x, z, 13.6, 4.1, 4.0, 2.2)) continue;
    fernSpots.push({
      x,
      y: y - 0.04,
      z,
      rotY: rng() * Math.PI * 2,
      sc: randRange(rng, 0.72, 1.48),
    });
  }
  const fernInst = new THREE.InstancedMesh(fernGeo, fernMat, fernSpots.length);
  for (let i = 0; i < fernSpots.length; i++) {
    const f = fernSpots[i];
    dummy.position.set(f.x, f.y, f.z);
    dummy.rotation.set(randRange(rng, -0.1, 0.1), f.rotY, randRange(rng, -0.1, 0.1));
    dummy.scale.setScalar(f.sc);
    dummy.updateMatrix();
    fernInst.setMatrixAt(i, dummy.matrix);
    const s = randRange(rng, 0.76, 1.15);
    cTmp.setRGB(0.84 * s, 0.98 * s, 0.80 * s);
    fernInst.setColorAt(i, cTmp);
  }
  fernInst.instanceMatrix.needsUpdate = true;
  if (fernInst.instanceColor) fernInst.instanceColor.needsUpdate = true;
  floraGroup.add(fernInst);

  // --- D) 3 Multi-Color Coastal Wildflower Species + Wind-Sculpted Highland Shrubs ---
  const shrubSpots = [];
  buildWildflowersAndShrubs(floraGroup, windUniforms, rng, isClearPathOrZone, null, shrubSpots);

  // --- E) Voronoi-Fractured Stratified Basalt Boulders & Mossy Cliff Outcrops (5 variants, ~115 rocks!) ---
  const rockMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    bumpMap: rockBumpMap || null,
    bumpScale: 0.06,
    roughness: 0.68,
    metalness: 0.09,
    envMapIntensity: 0.72,
  });

  const rockVariants = [
    { geo: buildVoronoiBasaltRock(5101, false), list: [] },
    { geo: buildVoronoiBasaltRock(5209, true), list: [] },
    { geo: buildVoronoiBasaltRock(5323, false), list: [] },
    { geo: buildVoronoiBasaltRock(5441, true), list: [] },
    { geo: buildVoronoiBasaltRock(5569, false), list: [] },
  ];

  let rockTotal = 0;
  for (let tries = 0; tries < 950 && rockTotal < 115; tries++) {
    const x = randRange(rng, -196, -130.5);
    const z = randRange(rng, -44, 42);
    const y = headlandHeightAt(x, z);
    if (y < 85.0 || y > 124.0) continue;
    if (isClearPathOrZone(x, z, 14.4, 4.9, 4.8, 2.7)) continue;

    const vIdx = rockTotal % rockVariants.length;
    const isHeroOutcrop = rng() < 0.24;
    const sx = isHeroOutcrop ? randRange(rng, 1.55, 3.25) : randRange(rng, 0.55, 1.55);
    const sy = isHeroOutcrop ? randRange(rng, 1.05, 2.35) : randRange(rng, 0.38, 1.15);
    const sz = isHeroOutcrop ? randRange(rng, 1.45, 3.10) : randRange(rng, 0.52, 1.50);
    rockVariants[vIdx].list.push({
      x,
      y: y - sy * 0.24,
      z,
      sx,
      sy,
      sz,
      rx: randRange(rng, -0.14, 0.14),
      ry: rng() * Math.PI * 2,
      rz: randRange(rng, -0.14, 0.14),
    });
    rockTotal++;
  }

  for (const rv of rockVariants) {
    if (!rv.list.length) continue;
    const rInst = new THREE.InstancedMesh(rv.geo, rockMat, rv.list.length);
    rInst.receiveShadow = true;
    for (let i = 0; i < rv.list.length; i++) {
      const r = rv.list[i];
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(r.rx, r.ry, r.rz);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      rInst.setMatrixAt(i, dummy.matrix);
    }
    rInst.instanceMatrix.needsUpdate = true;
    floraGroup.add(rInst);
  }

  const cragMat = makeAlpineCragMaterial(windUniforms, rockBumpMap);
  const cragLists = collectMountainCrags(rng);
  const cragSpecs = [
    [6113, 'spire'],
    [6229, 'buttress'],
    [6343, 'ridge'],
  ];
  for (let cIdx = 0; cIdx < cragSpecs.length; cIdx++) {
    const list = cragLists[cIdx];
    if (!list.length) continue;
    const cGeo = buildAlpineCliffCrag(cragSpecs[cIdx][0], cragSpecs[cIdx][1]);
    const cInst = new THREE.InstancedMesh(cGeo, cragMat, list.length);
    cInst.receiveShadow = true;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(r.rx, r.ry, r.rz);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      cInst.setMatrixAt(i, dummy.matrix);
    }
    cInst.instanceMatrix.needsUpdate = true;
    floraGroup.add(cInst);
  }

  // --- G) Ultra-Lightweight Distant Mountain LOD Pixel-Card Impostors (~420 Cliff Pines + ~820 Scrub/Grass/Heather!) ---
  buildDistantMountainLODFlora(floraGroup, windUniforms, rng, null);

  const sampleForestCanopy = createForestCanopySampler(treeSpecs, shrubSpots);

  const update = (time, wind, flash) => {
    windUniforms.uTime.value = time;
    windUniforms.uWind.value = wind;
    windUniforms.uFlash.value = flash;
  };

  return { group: floraGroup, update, sampleForestCanopy };
}
