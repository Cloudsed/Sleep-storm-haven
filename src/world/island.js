// The island itself: wet black coastal basalt, mid-ground wave-washed reefs,
// and far-ground layered misty mountain headlands with a distant lighthouse.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getTextures } from '../util/textures.js';
import { fbm2, mulberry32, randRange, clamp } from '../util/math.js';
import { beachHeightAt, BEACH_COVE } from './layout.js';
import { createPuddleMaterial, createPuddleGeometry } from './shaders.js';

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

    // Coastal wet slate-basalt grading into atmospheric weathered crest & subtle lichen
    const elev = clamp((y + 1.2) / Math.max(height + 1.2, 1), 0, 1);
    col.setRGB(0.24, 0.28, 0.31);
    col.lerp(new THREE.Color(0.43, 0.47, 0.46), elev * 0.64 + crag * 0.24);
    col.lerp(new THREE.Color(0.26, 0.34, 0.26), clamp((elev - 0.42) * 1.6, 0, 1) * 0.30);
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
    // Submerged volcanic foundation kept deep beneath the front bay so zero
    // jagged black polygons poke up through the smooth sandy shoreline & surf.
    this.#rock({
      detail: 4,
      sx: 15.2,
      sy: 5.0,
      sz: 12.2,
      seed: 4.2,
      roughness: 0.28,
      jag: 1.25,
      x: 0,
      y: -7.4,
      z: -4.8,
      ry: 0.4,
    });

    // Protective dark basalt rock alcove curving naturally behind & around the
    // outer shoulders of the beach chair ("背后靠着岩石（安全）"), leaving the
    // west stair corridor (x ≈ -5.0) and wide front ocean horizon 100% open.
    const backRocks = [
      // Central protective rock buttress directly behind the beach chair
      [0.0, 2.25, -3.55, 3.85, 3.6, 2.05, 14.3],
      [-2.75, 2.1, -3.20, 2.55, 3.3, 2.05, 21.7],
      [2.85, 2.15, -3.25, 2.75, 3.4, 2.10, 33.4],
      // Snug low stone cradle directly behind the chair
      [-1.18, 1.52, -2.18, 1.85, 1.65, 1.05, 42.1],
      [1.22, 1.58, -2.22, 1.95, 1.75, 1.08, 53.8],
      [0.02, 1.44, -2.36, 2.15, 1.85, 0.96, 67.2],
      // Natural crescent rock shoulders curving gently forward at periphery
      // East (+X, screen-left when facing sea) shoulder framing the lantern table
      [3.35, 1.42, -0.72, 1.65, 1.48, 1.55, 74.6],
      [3.95, 1.08, 0.88, 1.35, 1.05, 1.45, 81.2],
      // West (-X, screen-right, tucked inside x > -4.05 clear of beach stairs!)
      [-3.15, 1.32, -0.92, 1.32, 1.28, 1.32, 88.9],
      [-3.52, 0.96, 0.22, 0.95, 0.86, 1.05, 93.4],
      // Outer coastal rock headlands framing far left/right of the sandy bay
      [-7.2, 0.45, 0.6, 2.2, 1.8, 2.9, 19.6],
      [6.8, 0.55, 1.3, 2.3, 1.9, 3.0, 27.9],
    ];
    for (const [x, y, z, sx, sy, sz, seed] of backRocks) {
      this.#rock({
        detail: 3,
        sx,
        sy,
        sz,
        seed,
        roughness: 0.35,
        jag: 1.4,
        x,
        y,
        z,
        ry: seed * 0.37,
      });
    }

    // Smooth wave-worn beach cobbles nestled along the base of the rock alcove
    const cobbleRng = mulberry32(613);
    const cobbleGeos = [];
    const cobbleSpots = [
      [2.15, 0.05], [2.48, 0.62], [2.85, 1.42], [3.12, 1.88], [1.78, -0.95],
      [-1.95, -0.82], [-2.35, -0.18], [-2.68, 0.55], [-2.95, 1.05], [3.55, 2.25],
    ];
    for (let i = 0; i < cobbleSpots.length; i++) {
      const [cx, cz] = cobbleSpots[i];
      const r = randRange(cobbleRng, 0.14, 0.30);
      const g = deformRockGeometry({
        detail: 2,
        sx: r * randRange(cobbleRng, 1.0, 1.45),
        sy: r * randRange(cobbleRng, 0.48, 0.72),
        sz: r * randRange(cobbleRng, 0.9, 1.35),
        seed: 210 + i * 7.3,
        roughness: 0.22,
        jag: 0.85,
      });
      const m = new THREE.Matrix4();
      m.makeRotationY(cobbleRng() * Math.PI * 2);
      m.setPosition(cx, beachHeightAt(cx, cz) + r * 0.24, cz);
      g.applyMatrix4(m);
      cobbleGeos.push(g);
    }
    if (cobbleGeos.length) {
      const mergedCobbles = mergeGeometries(cobbleGeos, false);
      cobbleGeos.forEach((g) => g.dispose());
      const cobbleMesh = new THREE.Mesh(mergedCobbles, this.materials.rock);
      cobbleMesh.castShadow = true;
      cobbleMesh.receiveShadow = true;
      cobbleMesh.name = 'beach-alcove-cobbles';
      this.group.add(cobbleMesh);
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
   * Forms a warm dry-sand floor directly beneath the stilt deck (y = 1.56 m)
   * that transitions with a natural concave coastal slope through rain-splashed
   * drip-line puddles and glistening wet tidal sand into the lapping ocean waves.
   */
  #buildSandyCove() {
    const width = 23.0;
    const depth = 21.5;
    const segX = 112;
    const segZ = 104;
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();
    const dryCol = new THREE.Color('#d2bc9a');
    const dampCol = new THREE.Color('#7f6e57');
    const wetCol = new THREE.Color('#323432');

    // Center plane at (0, 0, 3.25) so z covers [-7.5, +14.0]
    const offsetZ = 3.25;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i) + offsetZ;
      pos.setZ(i, z);

      let y = beachHeightAt(x, z);
      const micro = (fbm2(x * 0.6 + 3.1, z * 0.6 - 1.7, 3) - 0.5) * 0.08;
      // Subtle wind-blown ripples on dry sand; washed smooth on wet tidal shore
      const dryMask = clamp((y - 0.85) / 0.65, 0, 1);
      const ripple = Math.sin(z * 2.5 + Math.sin(x * 0.75) * 1.1) * 0.016 * dryMask;
      const flatFurniture =
        (1 - clamp((Math.abs(x - 0.25) - 2.2) / 1.2, 0, 1)) *
        (1 - clamp((Math.abs(z - 0.2) - 1.5) / 0.9, 0, 1));
      const flatStairFoot =
        (1 - clamp((Math.abs(x + 5.0) - 0.85) / 0.6, 0, 1)) *
        (1 - clamp((Math.abs(z - 3.9) - 0.85) / 0.6, 0, 1));
      y += (micro + ripple) * (1 - 0.82 * Math.max(flatFurniture, flatStairFoot));
      pos.setY(i, y);

      // Vertex dry/damp/wet shading: warm dry sand under the deck eaves,
      // organic damp fringe at the z ≈ 4.9 drip-line, dark wet sand at the shore.
      const dripJitter = (fbm2(x * 0.85 + 11.4, z * 0.85, 2) - 0.5) * 0.55;
      const inDeckX = 1 - clamp((Math.abs(x) - 4.8) / 0.85, 0, 1);
      const inDeckZ =
        clamp((z + 4.9) / 0.8, 0, 1) *
        (1 - clamp((z + dripJitter - 4.45) / 1.05, 0, 1));
      const dryAmt = clamp(inDeckX * inDeckZ * clamp((y - 0.95) / 0.45, 0, 1), 0, 1);
      const shoreWet = 1 - clamp((y - 0.15) / 0.88, 0, 1);

      col.copy(dampCol).lerp(dryCol, dryAmt);
      col.lerp(wetCol, clamp(shoreWet * 0.92 + (1 - dryAmt) * 0.34, 0, 1));
      const grainVar = 0.94 + (fbm2(x * 2.1 + 7.2, z * 2.1 - 3.4, 2) - 0.5) * 0.13;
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

    // Reflective rain-rippled tidal & eave-drip puddles conformed onto the
    // damp/wet beach slope right outside the wooden deck drip-line (z ≈ 5.1..7.0).
    const { material: puddleMat, uniforms: puddleUniforms } = createPuddleMaterial();
    puddleUniforms.uOpacity.value = 0.68;
    puddleUniforms.uDeep.value.set('#050b10');
    puddleUniforms.uSky.value.set('#2b4552');
    puddleUniforms.uLampPos.value.set(BEACH_COVE.eaveLamp.x, BEACH_COVE.eaveLamp.y, BEACH_COVE.eaveLamp.z);
    puddleUniforms.uLampColor.value.set('#ffbe78');
    this.beachPuddleUniforms = puddleUniforms;

    const beachPuddles = new THREE.Group();
    beachPuddles.name = 'beach-drip-puddles';
    const puddleSpots = [
      [0.35, 5.32, 1.35, 0.52, 12],
      [-1.75, 5.45, 1.15, 0.46, 19],
      [2.35, 5.38, 1.05, 0.44, 27],
      [-0.55, 6.42, 1.55, 0.58, 34],
      [1.65, 6.65, 1.25, 0.50, 41],
      [-2.85, 6.18, 0.95, 0.42, 48],
    ];
    for (const [px, pz, rx, rz, seed] of puddleSpots) {
      const pGeo = createPuddleGeometry(rx, rz, seed, 30);
      const pPos = pGeo.attributes.position;
      for (let k = 0; k < pPos.count; k++) {
        const wx = px + pPos.getX(k);
        const wz = pz + pPos.getZ(k);
        pPos.setXYZ(k, wx, beachHeightAt(wx, wz) + 0.018, wz);
      }
      pGeo.computeVertexNormals();
      const pMesh = new THREE.Mesh(pGeo, puddleMat);
      pMesh.renderOrder = 2;
      beachPuddles.add(pMesh);
    }
    this.group.add(beachPuddles);

    // Coastal beach micro-detail: 170 instanced wave-worn basalt pebbles & wet tidal gravel
    // using the photoreal CC0 triplanar coastal rock shader (zero flat low-poly grey balls!)
    const pebRng = mulberry32(4817);
    const pebGeo = new THREE.IcosahedronGeometry(1, 2);
    const pp = pebGeo.attributes.position;
    const pebVCols = new Float32Array(pp.count * 3);
    for (let i = 0; i < pp.count; i++) {
      const vx = pp.getX(i);
      const vy = pp.getY(i);
      const vz = pp.getZ(i);
      const n = 0.82 + 0.30 * fbm2(vx * 2.4 + 1.3, vz * 2.4 - 0.9, 2);
      pp.setXYZ(i, vx * n, vy * n * 0.48, vz * n);
      pebVCols[i * 3] = 0.78;
      pebVCols[i * 3 + 1] = 0.79;
      pebVCols[i * 3 + 2] = 0.80;
    }
    pebGeo.setAttribute('color', new THREE.BufferAttribute(pebVCols, 3));
    pebGeo.computeVertexNormals();
    const pebSpots = [];
    for (let i = 0; i < 165; i++) {
      const px = randRange(pebRng, -6.2, 5.8);
      const pz = i < 115 ? randRange(pebRng, 4.1, 8.6) : randRange(pebRng, -1.6, 4.2);
      const py = beachHeightAt(px, pz);
      if (py < 0.02 || py > 1.72) continue;
      if (Math.hypot(px - BEACH_COVE.chair.x, pz - BEACH_COVE.chair.z) < 0.95) continue;
      const sc = randRange(pebRng, 0.04, 0.145);
      pebSpots.push({ px, py, pz, sc, ry: pebRng() * Math.PI * 2 });
    }
    if (pebSpots.length) {
      const pebMesh = new THREE.InstancedMesh(pebGeo, this.materials.rock, pebSpots.length);
      pebMesh.name = 'beach-tidal-pebbles';
      pebMesh.receiveShadow = true;
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const s = new THREE.Vector3();
      const pCol = new THREE.Color();
      for (let i = 0; i < pebSpots.length; i++) {
        const b = pebSpots[i];
        e.set((pebRng() - 0.5) * 0.32, b.ry, (pebRng() - 0.5) * 0.32);
        q.setFromEuler(e);
        s.set(b.sc * randRange(pebRng, 0.9, 1.55), b.sc * randRange(pebRng, 0.48, 0.85), b.sc * randRange(pebRng, 0.85, 1.4));
        m.compose(new THREE.Vector3(b.px, b.py - b.sc * 0.06, b.pz), q, s);
        pebMesh.setMatrixAt(i, m);
        const g = randRange(pebRng, 0.62, 1.05);
        pCol.setRGB(g * 0.98, g * 0.99, g * 1.02);
        pebMesh.setColorAt(i, pCol);
      }
      pebMesh.instanceMatrix.needsUpdate = true;
      if (pebMesh.instanceColor) pebMesh.instanceColor.needsUpdate = true;
      this.group.add(pebMesh);
    }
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
      sy: 2.5,
      sz: 1.6,
      seed: 5.9,
      roughness: 0.38,
      jag: 2.1,
      x: -7.9,
      y: -0.7,
      z: 6.7,
      ry: 1.3,
    });
    this.#rock({
      detail: 3,
      sx: 1.35,
      sy: 1.5,
      sz: 1.7,
      seed: 71.2,
      roughness: 0.4,
      jag: 2.0,
      x: 7.8,
      y: -0.9,
      z: 5.9,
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
      if (Math.abs(px) < 7.0 && pz > 1.2) continue;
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

  update(dt, { time = 0, day = 0, flash = 0, rain = 0.85, lampOn = true } = {}) {
    if (this.beachPuddleUniforms) {
      this.beachPuddleUniforms.uTime.value += dt;
      this.beachPuddleUniforms.uFlash.value = flash;
      this.beachPuddleUniforms.uRain.value = rain;
      this.beachPuddleUniforms.uLampIntensity.value = (lampOn ? 1.1 : 0.1) * (1 + flash * 0.5);
    }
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
