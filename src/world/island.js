// The island itself: wet black coastal basalt, mid-ground wave-washed reefs,
// and far-ground layered misty mountain headlands with a distant lighthouse.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getTextures } from '../util/textures.js';
import { fbm2, mulberry32, randRange, clamp } from '../util/math.js';

function deformRockGeometry({ detail = 3, sx = 1, sy = 1, sz = 1, seed = 1, roughness = 0.3, jag = 1 }) {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const color = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);
  const rng = mulberry32(seed);

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const n1 = fbm2(v.x * 1.9 + v.y * 0.8 + seed, v.z * 2.1 - v.y * 1.4, 4);
    const n2 = fbm2(v.x * 5.2 - seed, v.z * 5.9 + v.y * 3.1, 3);
    const n3 = Math.sin(v.x * 9.0 + v.z * 7.0 + seed) * 0.5 + 0.5;
    const radial = 1 + (n1 - 0.5) * 2.0 * roughness + (n2 - 0.5) * 0.32 * jag + (n3 - 0.5) * 0.06;

    let x = v.x * sx * radial;
    let y = v.y * sy * radial;
    let z = v.z * sz * radial;

    // Break the perfect silhouette: shear and vertical cracks.
    x += v.y * v.z * sx * 0.1 * jag;
    z += v.x * v.y * sz * 0.08 * jag;
    if (y < -sy * 0.55) y = -sy * 0.55 - (y + sy * 0.55) * 0.25;

    pos.setXYZ(i, x, y, z);

    const above = clamp((y / sy) * 0.5 + 0.5, 0, 1);
    const moss = clamp((above - 0.48) * 1.8, 0, 1) * (n2 > 0.52 ? 1 : 0) * 0.8;
    const wet = clamp((0.45 - above) * 2.2, 0, 1);
    color.setRGB(0.16, 0.175, 0.17);
    color.lerp(new THREE.Color(0.34, 0.34, 0.30), above * 0.55 + n2 * 0.25);
    color.lerp(new THREE.Color(0.055, 0.075, 0.075), wet * 0.4);
    color.lerp(new THREE.Color(0.10, 0.16, 0.075), moss * 0.45);
    color.multiplyScalar(0.78 + rng() * 0.36);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Stratified, wave-washed mid-ground basalt skerry / coastal reef shelf.
 * Uses an indexed heightfield grid so normals are smooth and organic (no flat
 * low-poly icosahedron facets) while basalt ledges & fissures stay crisp.
 */
function buildSkerryGeometry({ width = 16, height = 5.5, depth = 12, seed = 1, steep = 1.25 }) {
  const segX = 28;
  const segZ = 20;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const nx = x / (width * 0.5);
    const nz = z / (depth * 0.5);

    const coastWarp = (fbm2(nx * 2.6 + seed, nz * 2.6 - seed * 1.1, 3) - 0.5) * 0.34;
    const rad = Math.hypot(nx * 0.96, nz * 1.04) + coastWarp;
    const env = clamp(1.0 - rad * rad, 0, 1);
    const smoothEnv = Math.pow(env, steep) * (3 - 2 * env);

    // Ridged volcanic basalt spine + angular sea-carved rock shelves
    const ridgeN = 1.0 - Math.abs(fbm2(nx * 3.1 + seed * 1.3, nz * 3.1 + seed * 0.6, 4) * 2.0 - 1.0);
    const crag = fbm2(nx * 7.2 - seed * 1.7, nz * 7.4 + seed * 2.3, 3);
    let h = smoothEnv * height * (0.42 + 0.72 * ridgeN) + smoothEnv * height * (crag - 0.5) * 0.28;
    // Stratified horizontal basalt wave-cut ledges
    const ledge = Math.sin(h * 1.55 + seed) * 0.22;
    h = h > 0.6 ? h + ledge * smoothEnv : h;
    const y = h - 4.4 + smoothEnv * 2.8;
    pos.setY(i, y);

    // Coastal wet slate-basalt grading into lighter weathered crest & subtle lichen
    const elev = clamp((y + 1.2) / Math.max(height + 1.2, 1), 0, 1);
    col.setRGB(0.16, 0.19, 0.21);
    col.lerp(new THREE.Color(0.32, 0.35, 0.34), elev * 0.62 + crag * 0.22);
    col.lerp(new THREE.Color(0.20, 0.27, 0.19), clamp((elev - 0.45) * 1.6, 0, 1) * 0.28);
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Broad, eroded coastal headland / distant mountain range mesh.
 * Combines ridged mountain crests, erosional valleys, and asymmetric sloping
 * sea-cliff peninsulas so far horizons read like real coastal geography.
 */
function buildHeadlandGeometry({ width = 180, height = 36, depth = 95, seed = 1, peaks = 2, ridgeSkew = 0.18 }) {
  const segX = 64;
  const segZ = 28;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const nx = x / (width * 0.5);   // -1..1
    const nz = z / (depth * 0.5);   // -1..1

    // Asymmetric coastal peninsula envelope with indented coves & headlands
    const coastN = (fbm2(nx * 2.7 + seed, nz * 2.5 - seed * 0.7, 3) - 0.5) * 0.32;
    const asym = 1.0 + ridgeSkew * nx * 0.55;
    const rad = Math.hypot(nx * 0.96, nz * 1.06) + coastN;
    const env = clamp(1.0 - rad * rad, 0, 1);
    const smoothEnv = env * env * (3 - 2 * env);

    // Ridged mountain spine (sharper crests + natural saddles & gullies)
    const spineWave = Math.sin((nx + ridgeSkew) * Math.PI * peaks + seed) * 0.34 + 0.66;
    const ridge1 = 1.0 - Math.abs(fbm2(nx * 3.1 + seed * 1.7, nz * 2.8 + seed * 0.9, 4) * 2.0 - 1.0);
    const ridge2 = 1.0 - Math.abs(fbm2(nx * 6.8 - seed * 2.1, nz * 6.2 + seed * 1.3, 3) * 2.0 - 1.0);
    const gully = fbm2(nx * 11.0 + seed * 0.4, nz * 5.2 - seed * 1.5, 3);
    let h = smoothEnv * height * asym * (0.34 + 0.66 * spineWave) * (0.48 + 0.78 * Math.pow(ridge1, 1.35));
    h += smoothEnv * height * (ridge2 - 0.42) * 0.22;
    h -= smoothEnv * height * (1.0 - gully) * 0.14;
    // Subtle coastal sea-cliff shelves
    const terrace = Math.sin(h * 0.36) * 0.42;
    h = h > 1.6 ? h + terrace * smoothEnv : h;
    // Plunge skirt firmly below wave troughs so the base never floats
    const y = h - 5.8 + smoothEnv * 4.4;
    pos.setY(i, y);

    // Subtle elevation-graded coastal slate, misty pine/heather slope & rocky ridge
    const elev = clamp((y + 1) / Math.max(height, 1), 0, 1);
    col.setRGB(0.15, 0.18, 0.20);
    col.lerp(new THREE.Color(0.26, 0.29, 0.29), elev * 0.55 + ridge2 * 0.22);
    col.lerp(new THREE.Color(0.16, 0.22, 0.17), clamp((elev - 0.18) * 1.4, 0, 1) * 0.30);
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export class StormIsland {
  constructor(scene, materials) {
    this.group = new THREE.Group();
    this.group.name = 'storm-island';
    this.materials = materials;
    scene.add(this.group);

    this.#buildMainIsland();
    this.#buildSandyCove();
    this.#buildOutcrops();
    this.#buildMidgroundSkerries();
    this.#buildDistantHeadlands();
    this.#buildDistantLighthouse();
    this.#buildLooseStones();
  }

  #rock(opts) {
    const geo = deformRockGeometry(opts);
    const mesh = new THREE.Mesh(geo, opts.material || this.materials.rock);
    mesh.position.set(opts.x || 0, opts.y || 0, opts.z || 0);
    mesh.rotation.set(opts.rx || 0, opts.ry || 0, opts.rz || 0);
    mesh.castShadow = opts.cast !== false;
    mesh.receiveShadow = true;
    if (opts.fog === false) mesh.material.fog = false;
    this.group.add(mesh);
    return mesh;
  }

  #buildMainIsland() {
    // Submerged volcanic foundation shifted slightly north so the front
    // under-deck tidal cove is a clean, natural sandy beach sloping to the sea.
    this.#rock({
      detail: 4,
      sx: 15.5,
      sy: 5.8,
      sz: 12.8,
      seed: 4.2,
      roughness: 0.30,
      jag: 1.3,
      x: 0,
      y: -5.4,
      z: -3.2,
      ry: 0.4,
    });

    // Protective dark basalt rock backing wall rising snugly behind the
    // under-deck sandy cove (z < -1.8), sheltering the beach chair from behind
    // while leaving the front south (+Z) sea view wide open.
    const backRocks = [
      // Central protective rock buttress directly behind the beach chair
      [0.0, 2.3, -3.55, 3.8, 3.6, 2.0, 14.3],
      [-2.85, 2.1, -3.25, 2.6, 3.3, 2.1, 21.7],
      [2.95, 2.15, -3.35, 2.7, 3.4, 2.1, 33.4],
      // Low sheltered stone lip tucked close behind the chair for safety
      [-1.15, 1.55, -2.25, 1.85, 1.65, 1.05, 42.1],
      [1.25, 1.60, -2.30, 1.95, 1.75, 1.05, 53.8],
      [0.05, 1.45, -2.42, 2.1, 1.85, 0.95, 67.2],
      // Low flanking coastal rock edges framing far left/right of the sandy cove
      [-6.8, 0.45, 0.4, 2.1, 1.75, 2.8, 19.6],
      [6.4, 0.55, 1.1, 2.2, 1.85, 2.9, 27.9],
    ];
    for (const [x, y, z, sx, sy, sz, seed] of backRocks) {
      this.#rock({
        detail: 3,
        sx,
        sy,
        sz,
        seed,
        roughness: 0.36,
        jag: 1.45,
        x,
        y,
        z,
        ry: seed * 0.37,
      });
    }

    // Broad wet shoulders around the outer island perimeter, just above the waves.
    const shoulders = [
      [-8.5, -0.7, 6.2, 3.5, 1.4, 3.0, 11.1],
      [8.4, -0.8, 4.4, 3.8, 1.6, 3.2, 3.3],
      [3.5, -0.9, -8.4, 5.0, 2.0, 3.5, 8.4],
      [-7.7, -0.8, -6.8, 3.6, 1.6, 3.2, 2.2],
    ];
    for (const [x, y, z, sx, sy, sz, seed] of shoulders) {
      this.#rock({
        detail: 3,
        sx,
        sy,
        sz,
        seed,
        roughness: 0.46,
        jag: 1.7,
        x,
        y,
        z,
        ry: seed,
        cast: false,
      });
    }
  }

  /**
   * Sculpted sandy tidal beach replacing the old rocky shoal beneath the cabin.
   * Forms a flat dry-sand floor directly beneath the stilt deck (y ≈ 1.62 m)
   * that transitions naturally into a dark wet-sand shoreline sloping gently
   * into the rain-pattered ocean waves.
   */
  #buildSandyCove() {
    const width = 22.0;
    const depth = 19.5;
    const segX = 72;
    const segZ = 64;
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();
    const dryCol = new THREE.Color('#c8b493');
    const dampCol = new THREE.Color('#6f6350');
    const wetCol = new THREE.Color('#2d2e2a');

    // Center plane at (0, 0, 2.25) so z covers [-7.5, +12.0]
    const offsetZ = 2.25;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i) + offsetZ;
      pos.setZ(i, z);

      // Gentle sandy cove silhouette: wide sheltered dry shelf under the cabin
      // (x in [-5.0, 4.8], z in [-2.2, 5.1]), sloping smoothly into the sea
      // toward +Z and curving naturally down along the ±X flanks.
      const micro = (fbm2(x * 0.55 + 3.1, z * 0.55 - 1.7, 3) - 0.5) * 0.10;
      const ripple = Math.sin(z * 2.4 + Math.sin(x * 0.7) * 1.1) * 0.018;

      // Distance outside the sheltered dry sand floor
      const dxDry = Math.max(0, Math.abs(x) - 4.75);
      const dzFront = Math.max(0, z - 5.05);
      const dzBack = Math.max(0, -1.8 - z);

      // Smooth front beach slope down to waterline (y=0 around z≈8.8) & seabed
      let y = 1.62;
      if (dzFront > 0) {
        const t = clamp(dzFront / 6.2, 0, 1);
        const smooth = t * t * (3 - 2 * t);
        y -= smooth * 3.15 + dzFront * 0.08;
      }
      if (dxDry > 0) {
        const tx = clamp(dxDry / 5.2, 0, 1);
        y -= tx * tx * 3.45;
      }
      if (dzBack > 0) {
        // Tuck cleanly under the back rock cliff
        y += clamp(dzBack / 3.5, 0, 1) * 0.45 - Math.max(0, dzBack - 3.0) * 0.85;
      }

      // Flatten right around the chair & walkable dry sand so furniture sits flush
      const flatZone =
        (1 - clamp((Math.abs(x) - 3.8) / 1.4, 0, 1)) *
        (1 - clamp((Math.abs(z - 1.6) - 2.9) / 1.2, 0, 1));
      y += (micro + ripple) * (1 - 0.72 * flatZone);
      pos.setY(i, y);

      // Vertex dry/damp/wet shading: pale dry sand under the deck eaves,
      // smooth damp fringe at the drip-line, dark glossy wet sand at the shore.
      const inDeckX = 1 - clamp((Math.abs(x) - 4.75) / 0.85, 0, 1);
      const inDeckZ =
        clamp((z + 4.9) / 0.8, 0, 1) * (1 - clamp((z - 4.65) / 0.95, 0, 1));
      const dryAmt = clamp(inDeckX * inDeckZ * clamp((y - 1.25) / 0.3, 0, 1), 0, 1);
      const shoreWet = 1 - clamp((y - 0.35) / 0.95, 0, 1);

      col.copy(dampCol).lerp(dryCol, dryAmt);
      col.lerp(wetCol, clamp(shoreWet * 0.88 + (1 - dryAmt) * 0.35, 0, 1));
      const grainVar = 0.94 + (fbm2(x * 1.9 + 7.2, z * 1.9 - 3.4, 2) - 0.5) * 0.14;
      col.multiplyScalar(grainVar);
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.materials.sand);
    mesh.name = 'sandy-beach-cove';
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.group.add(mesh);
    this.sandyBeach = mesh;
  }

  #buildOutcrops() {
    // Two wind-bitten shoulders frame the sea without blocking the horizon.
    this.#rock({
      detail: 3,
      sx: 3.4,
      sy: 6.7,
      sz: 3.0,
      seed: 31.1,
      roughness: 0.34,
      jag: 1.9,
      x: -8.9,
      y: 0.2,
      z: -2.5,
      ry: 0.4,
      rz: 0.14,
    });
    this.#rock({
      detail: 3,
      sx: 2.5,
      sy: 4.8,
      sz: 2.2,
      seed: 17.4,
      roughness: 0.32,
      jag: 2.0,
      x: 8.8,
      y: -0.1,
      z: -4.1,
      ry: -0.7,
      rz: -0.18,
    });
    this.#rock({
      detail: 3,
      sx: 1.8,
      sy: 2.7,
      sz: 1.6,
      seed: 5.9,
      roughness: 0.38,
      jag: 2.2,
      x: -6.5,
      y: -0.6,
      z: 6.9,
      ry: 1.3,
    });
    this.#rock({
      detail: 3,
      sx: 1.3,
      sy: 1.5,
      sz: 1.7,
      seed: 71.2,
      roughness: 0.4,
      jag: 2.0,
      x: 7.1,
      y: -0.9,
      z: 6.1,
      ry: -0.4,
    });
  }

  /** Mid-ground wave-washed basalt skerries & coastal reef shelves (32–115 m). */
  #buildMidgroundSkerries() {
    // Low, stratified coastal reefs and paired outer sea-stacks built with
    // smooth indexed heightfields so silhouettes read as wave-carved basalt
    // rather than faceted polyhedra, framing the horizon without blocking it.
    const clusters = [
      // South-west low reef & flanking shelf
      { x: -32, y: 0, z: 42, width: 15.5, height: 3.9, depth: 11.5, ry: 0.48, seed: 41.2, steep: 1.25 },
      { x: -39.5, y: 0, z: 46.5, width: 10.2, height: 2.3, depth: 8.2, ry: 1.35, seed: 42.7, steep: 1.4 },
      // South-east low skerry shelf
      { x: 36, y: 0, z: 54, width: 16.5, height: 3.6, depth: 12.0, ry: -0.58, seed: 44.1, steep: 1.3 },
      { x: 44, y: 0, z: 49.5, width: 9.8, height: 2.1, depth: 8.4, ry: 0.85, seed: 45.8, steep: 1.45 },
      // Mid-far west coastal reef islet (~104 m) — lower & broader than before
      { x: -62, y: 0, z: 88, width: 26.0, height: 8.2, depth: 18.5, ry: 0.34, seed: 51.4, steep: 1.15 },
      { x: -77, y: 0, z: 96, width: 17.5, height: 4.5, depth: 13.5, ry: 1.85, seed: 52.9, steep: 1.3 },
      // Mid-far east basalt sea-stack & reef (~122 m)
      { x: 70, y: 0, z: 104, width: 28.0, height: 8.6, depth: 19.5, ry: -0.52, seed: 55.3, steep: 1.12 },
      { x: 56, y: 0, z: 112, width: 15.0, height: 3.9, depth: 11.8, ry: 0.65, seed: 56.1, steep: 1.35 },
      // North rear skerries (visible out the cabin back window & 2nd-floor north rail)
      { x: -48, y: 0, z: -58, width: 22.0, height: 6.4, depth: 16.5, ry: 0.78, seed: 61.2, steep: 1.2 },
      { x: 52, y: 0, z: -48, width: 20.5, height: 5.8, depth: 15.5, ry: -1.05, seed: 63.4, steep: 1.22 },
    ];
    for (const c of clusters) {
      const geo = buildSkerryGeometry(c);
      const mesh = new THREE.Mesh(geo, this.materials.distantRock);
      mesh.position.set(c.x, c.y, c.z);
      mesh.rotation.y = c.ry;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.group.add(mesh);
    }
  }

  /** Far-ground sweeping coastal mountain headlands & hazy archipelago ridges (190–480 m). */
  #buildDistantHeadlands() {
    const headlands = [
      // Sweeping western headland framing the stormy horizon
      { x: -172, y: 0, z: 238, width: 245, height: 36, depth: 122, ry: 0.36, seed: 3.4, peaks: 2.3, ridgeSkew: 0.18 },
      // Broad eastern coastal mountain ridge (hosts the distant lighthouse on its seaward spur)
      { x: 185, y: 0, z: 265, width: 265, height: 42, depth: 128, ry: -0.44, seed: 8.8, peaks: 2.1, ridgeSkew: -0.22 },
      // Very distant hazy outer archipelago across the far horizon — asymmetric,
      // leaving an open misty sea channel down the center for the moon/sun path
      { x: -295, y: -1, z: 365, width: 340, height: 50, depth: 155, ry: 0.24, seed: 14.1, peaks: 2.7, ridgeSkew: 0.14 },
      { x: 315, y: -1, z: 410, width: 350, height: 54, depth: 165, ry: -0.28, seed: 29.7, peaks: 2.5, ridgeSkew: -0.14 },
      { x: -64, y: -1.5, z: 460, width: 190, height: 19, depth: 88, ry: 0.16, seed: 19.3, peaks: 1.9, ridgeSkew: 0.28 },
      { x: 88, y: -1.5, z: 472, width: 165, height: 16, depth: 76, ry: -0.22, seed: 23.6, peaks: 1.7, ridgeSkew: -0.25 },
      // Far northern misty coast (behind the cabin)
      { x: -155, y: -1, z: -245, width: 245, height: 38, depth: 122, ry: -0.35, seed: 6.2, peaks: 2.2, ridgeSkew: 0.14 },
      { x: 135, y: -1, z: -310, width: 285, height: 46, depth: 142, ry: 0.32, seed: 18.5, peaks: 2.4, ridgeSkew: -0.18 },
    ];
    for (const h of headlands) {
      const geo = buildHeadlandGeometry(h);
      const mesh = new THREE.Mesh(geo, this.materials.distantRock);
      mesh.position.set(h.x, h.y, h.z);
      mesh.rotation.y = h.ry;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.group.add(mesh);
    }
  }

  /** Tiny, lonely coastal lighthouse perched solidly on the seaward bluff of the east headland. */
  #buildDistantLighthouse() {
    const lh = new THREE.Group();
    lh.name = 'distant-lighthouse';
    // Aligned with the east headland's seaward spur (x=185, z=265, ry=-0.44 -> lx=-56, lz=0)
    lh.position.set(134, 16.5, 241);

    // Solid dark rocky bluff base plunging well below the headland slope so it never floats
    const bluffGeo = deformRockGeometry({
      detail: 2,
      sx: 11.5,
      sy: 11.0,
      sz: 9.5,
      seed: 88.3,
      roughness: 0.34,
      jag: 1.2,
    });
    const bluff = new THREE.Mesh(bluffGeo, this.materials.distantRock);
    bluff.position.y = -7.2;
    lh.add(bluff);

    const towerMat = new THREE.MeshStandardMaterial({
      color: '#20282e',
      roughness: 0.9,
      metalness: 0.05,
    });
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.65, 12.5, 10), towerMat);
    tower.position.y = 5.2;
    lh.add(tower);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.25, 1.8, 10), towerMat);
    cap.position.y = 12.4;
    lh.add(cap);

    const lantern = new THREE.Mesh(
      new THREE.CylinderGeometry(0.82, 0.82, 1.35, 10),
      new THREE.MeshBasicMaterial({ color: '#ffcf88', fog: false, toneMapped: false })
    );
    lantern.position.y = 11.2;
    lh.add(lantern);

    const glowMat = new THREE.SpriteMaterial({
      map: getTextures().softGlowMap,
      color: '#ffc67a',
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.position.y = 11.2;
    glow.scale.set(16, 16, 1);
    lh.add(glow);

    this.lighthouse = { group: lh, glow, lantern };
    this.group.add(lh);
  }

  #buildLooseStones() {
    const rng = mulberry32(101);
    const geos = [];
    for (let i = 0; i < 26; i++) {
      const angle = rng() * Math.PI * 2;
      const radius = randRange(rng, 7.5, 13.5);
      const px = Math.cos(angle) * radius;
      const pz = Math.sin(angle) * radius;
      // Keep the front sandy beach cove & sea sightline completely clean & open.
      if (Math.abs(px) < 6.0 && pz > 3.2) continue;
      const s = randRange(rng, 0.3, 1.2);
      const geo = deformRockGeometry({
        detail: 2,
        sx: s * randRange(rng, 0.8, 1.5),
        sy: s * randRange(rng, 0.4, 0.8),
        sz: s * randRange(rng, 0.8, 1.5),
        seed: i * 4.7,
        roughness: 0.42,
        jag: 1.45,
      });
      const m = new THREE.Matrix4();
      m.makeRotationY(rng() * Math.PI * 2);
      m.setPosition(px, randRange(rng, 0.2, 2.2), pz);
      geo.applyMatrix4(m);
      geos.push(geo);
    }
    if (!geos.length) return;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(merged, this.materials.rock);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'loose-stones';
    this.group.add(mesh);
  }

  update(dt, { time = 0, day = 0 } = {}) {
    if (!this.lighthouse) return;
    // Slow, lonely rotating coastal lighthouse sweep (7.8 s period)
    const phase = (time / 7.8) * Math.PI * 2;
    const sweep = Math.pow(Math.max(0, Math.sin(phase)), 8.0);
    const dimDay = 1.0 - clamp(day, 0, 1) * 0.72;
    const level = (0.14 + 0.86 * sweep) * dimDay;
    this.lighthouse.glow.material.opacity = 0.14 + 0.62 * level;
    const s = 9.0 + 18.0 * sweep;
    this.lighthouse.glow.scale.set(s, s, 1);
  }

  setVisible(v) {
    this.group.visible = v;
  }
}
