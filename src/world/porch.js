// The inhabited parts of the deck: the empty chair, the straining umbrella,
// the little side table with its lamp, puddles, drips, steam, wind chime.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, cylinder, meshFrom, GeometryBag, attachColor } from './materials.js';
import { getTextures } from '../util/textures.js';
import { createPuddleMaterial, createPuddleGeometry, createWindowMaterial } from './shaders.js';
import { PORCH, DECK, CABIN_LIFT } from './layout.js';
import { clamp, damp, lerp, TAU, mulberry32, randRange } from '../util/math.js';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function cylinderBetween(a, b, radius, materialColor = '#ffffff', segments = 6) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, segments);
  attachColor(geo, materialColor, 0.04);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  geo.applyQuaternion(q);
  geo.translate(a.x + dir.x / 2, a.y + dir.y / 2, a.z + dir.z / 2);
  return geo;
}

export function buildLantern(materials, scale = 1, glowMap = null) {
  const group = new THREE.Group();
  group.scale.setScalar(scale);

  const metal = [];
  const top = [];
  // cap and base
  metal.push(cylinder(0.13, 0.14, 0.045, 16, 0, 0.175, 0, 0, 0, 0, '#3a332a'));
  metal.push(cylinder(0.115, 0.12, 0.022, 16, 0, -0.15, 0, 0, 0, 0, '#3a332a'));
  metal.push(cylinder(0.05, 0.1, 0.08, 16, 0, 0.23, 0, 0, 0, 0, '#3a332a'));
  metal.push(cylinder(0.058, 0.058, 0.05, 8, 0, 0.29, 0, 0, 0, 0, '#4a3f32'));
  // vent holes suggestion: dark top disc
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4;
    metal.push(cylinder(0.011, 0.011, 0.19, 6, Math.cos(a) * 0.095, 0, Math.sin(a) * 0.095, 0, 0, 0, '#3c352c'));
  }
  // handle
  const handle = new THREE.TorusGeometry(0.08, 0.011, 5, 14, Math.PI);
  attachColor(handle, '#55483a');
  handle.rotateZ(0);
  handle.translate(0, 0.3, 0);
  metal.push(handle);

  const metalMesh = meshFrom(metal, materials.brass, { cast: true, receive: false });
  if (metalMesh) group.add(metalMesh);

  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.24, 16, 1, true), materials.lampGlass);
  glass.position.y = 0.005;
  glass.castShadow = false;
  glass.renderOrder = 3;
  group.add(glass);

  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.11, 8), materials.ember);
  flame.position.y = -0.03;
  flame.castShadow = false;
  group.add(flame);

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowMap,
      color: '#ffb46e',
      transparent: true,
      opacity: 0.06,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  halo.scale.set(0.28, 0.28, 1);
  halo.position.y = 0.02;
  halo.visible = false;
  group.add(halo);

  group.userData.flame = flame;
  group.userData.glass = glass;
  group.userData.halo = halo;
  return group;
}

// ---------------------------------------------------------------------------
// Umbrella
// ---------------------------------------------------------------------------

function umbrellaCanopyGeometry(radius = 2.5, ribs = 10, segments = 100, rings = 10) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const rimPts = [];
  const flutterWeights = [];

  const ribAngle = TAU / ribs;
  const totalRings = rings + 1; // last ring is a neat turned-down stitched hem valance
  for (let r = 0; r <= totalRings; r++) {
    const isValance = r === totalRings;
    const t = isValance ? 1.0 : r / rings;
    for (let s = 0; s <= segments; s++) {
      const a = (s / segments) * TAU;
      const panelRaw = (a / ribAngle) % 1;
      const panel = panelRaw < 0 ? panelRaw + 1 : panelRaw;
      const sag = Math.sin(panel * Math.PI);
      const scallop = Math.pow(t, 4.2) * (0.042 * sag);
      const radBase = radius * t * (1 + Math.pow(t, 5.0) * 0.008 * sag);
      const rad = isValance ? radBase * 0.996 : radBase;
      const yBase = -0.66 * Math.pow(t, 1.38) - scallop - sag * 0.048 * t * t;
      const y = isValance ? yBase - (0.056 + 0.018 * sag) : yBase;
      positions.push(Math.cos(a) * rad, y, Math.sin(a) * rad);
      uvs.push(isValance ? 0.99 : rad / radius, isValance ? 0.01 : 1 - t);
      // Pin cloth strictly at every hardwood rib (sag === 0) and apex (t === 0);
      // allow gentle billowing ONLY in the taut fabric panels between ribs.
      const panelBillow = Math.pow(Math.max(0, sag), 1.35);
      const radialEnv = isValance ? 0.24 : Math.sin(t * Math.PI * 0.88);
      flutterWeights.push(panelBillow * radialEnv);
      if (r === rings) rimPts.push(new THREE.Vector3(Math.cos(a) * rad, y - 0.055, Math.sin(a) * rad));
    }
  }

  for (let r = 0; r < totalRings; r++) {
    for (let s = 0; s < segments; s++) {
      const a = r * (segments + 1) + s;
      const b = a + segments + 1;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.userData.rimPoints = rimPts;
  geo.userData.ribs = ribs;
  geo.userData.segments = segments;
  geo.userData.rings = totalRings;
  geo.userData.flutterWeights = Float32Array.from(flutterWeights);
  return geo;
}

export function createUmbrella(materials) {
  const group = new THREE.Group();
  group.position.set(PORCH.umbrella.x, DECK.topY, PORCH.umbrella.z);
  group.rotation.x = 0.1;
  group.rotation.z = -0.035;

  const poleH = PORCH.umbrella.canopyY - DECK.topY;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, poleH, 10), materials.timberDark);
  pole.position.y = poleH / 2;
  pole.castShadow = true;
  pole.receiveShadow = true;
  group.add(pole);

  // Heavy cast-iron storm base + flat braided hemp deck collar + brass socket collar.
  const bag = new GeometryBag();
  bag.add('metal', cylinder(0.22, 0.26, 0.085, 14, 0, 0.042, 0, 0, 0, 0, '#46423a'));
  bag.add('metal', cylinder(0.068, 0.082, 0.22, 10, 0, 0.16, 0, 0, 0, 0, '#3c3933'));
  bag.add('brass', cylinder(0.056, 0.056, 0.055, 10, 0, 0.27, 0, 0, 0, 0, '#b58d52'));
  const baseRope = new THREE.TorusGeometry(0.245, 0.024, 6, 20);
  baseRope.rotateX(Math.PI / 2);
  baseRope.translate(0, 0.026, 0);
  bag.add('rope', baseRope);
  const collarRope = new THREE.TorusGeometry(0.064, 0.015, 5, 14);
  collarRope.rotateX(Math.PI / 2);
  collarRope.translate(0, 0.18, 0);
  bag.add('rope', collarRope);
  bag.build(materials, group, { cast: true, receive: true });

  const canopyGroup = new THREE.Group();
  canopyGroup.position.y = poleH;
  canopyGroup.rotation.x = 0.015;
  canopyGroup.rotation.z = 0;
  group.add(canopyGroup);

  const canopyGeo = umbrellaCanopyGeometry(PORCH.umbrella.radius);
  const basePositions = Float32Array.from(canopyGeo.attributes.position.array);
  const canopy = new THREE.Mesh(canopyGeo, materials.fabric);
  canopy.castShadow = true;
  canopy.receiveShadow = true;
  canopy.renderOrder = 1;
  canopyGroup.add(canopy);

  // Curved hardwood ribs following the EXACT underside canopy contour + sliding brass runner hub & stretchers.
  const ribs = 10;
  const ribGeos = [];
  const brassGeos = [];
  const ribSegments = 5;
  const maxRibT = 0.985;
  const runnerY = -0.44;
  // Upper crown hub & sliding runner sleeve on pole
  brassGeos.push(cylinder(0.068, 0.072, 0.075, 12, 0, -0.02, 0, 0, 0, 0, '#b89056'));
  brassGeos.push(cylinder(0.062, 0.066, 0.095, 12, 0, runnerY, 0, 0, 0, 0, '#b89056'));

  for (let i = 0; i < ribs; i++) {
    const a = (i / ribs) * TAU;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    let prev = new THREE.Vector3(ca * 0.055, -0.022, sa * 0.055);
    let midJoint = null;
    for (let k = 1; k <= ribSegments; k++) {
      const t = (k / ribSegments) * maxRibT;
      const r = PORCH.umbrella.radius * t;
      const y = -0.66 * Math.pow(t, 1.38) - 0.022;
      const pt = new THREE.Vector3(ca * r, y, sa * r);
      ribGeos.push(cylinderBetween(prev, pt, 0.0115 - t * 0.0025, '#5d4a39', 6));
      if (k === 2) midJoint = pt.clone();
      prev = pt;
    }
    // Stretcher strut from sliding brass runner hub up to mid-rib joint
    if (midJoint) {
      const hubStart = new THREE.Vector3(ca * 0.058, runnerY, sa * 0.058);
      ribGeos.push(cylinderBetween(hubStart, midJoint, 0.0085, '#685340', 5));
    }
    // Neat brass ferrule tip cap seated flush under each rib tip
    const tipEnd = prev.clone().add(new THREE.Vector3(ca * 0.03, -0.018, sa * 0.03));
    brassGeos.push(cylinderBetween(prev, tipEnd, 0.011, '#b89056', 6));
  }
  const ribMesh = meshFrom(ribGeos, materials.timberDark, { cast: true, receive: false });
  if (ribMesh) canopyGroup.add(ribMesh);
  const hardwareMesh = meshFrom(brassGeos, materials.brass, { cast: true, receive: false });
  if (hardwareMesh) canopyGroup.add(hardwareMesh);

  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.058, 0.19, 10), materials.brass);
  finial.position.y = 0.11;
  finial.castShadow = true;
  canopyGroup.add(finial);

  // Hanging weight / tassel at the apex underside.
  const tasselGeo = [];
  tasselGeo.push(cylinder(0.008, 0.008, 0.34, 5, 0, -0.36, 0, 0, 0, 0, '#5e4f3d'));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    tasselGeo.push(cylinder(0.004, 0.002, 0.15, 4, Math.cos(a) * 0.03, -0.58, Math.sin(a) * 0.03, Math.cos(a) * 0.25, 0, Math.sin(a) * 0.25, '#7f6a50'));
  }
  const tassel = meshFrom(tasselGeo, materials.rope, { cast: false, receive: false });
  if (tassel) canopyGroup.add(tassel);

  // A small storm lantern hanging from one of the ribs, just under the canopy.
  // It keeps the chair legible and puts a warm pool directly around the seat.
  const hangingLanternGroup = new THREE.Group();
  hangingLanternGroup.position.set(-0.55, -0.62, 0.25);
  const lampChain = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 5), materials.iron);
  lampChain.position.y = 0.24;
  lampChain.rotation.z = 0.16;
  hangingLanternGroup.add(lampChain);
  const umbrellaLantern = buildLantern(materials, 0.64, getTextures().softGlowMap);
  hangingLanternGroup.add(umbrellaLantern);
  const umbrellaLamp = new THREE.PointLight('#ffb066', 7, 5.5, 2);
  umbrellaLamp.position.set(0, -0.02, 0);
  hangingLanternGroup.add(umbrellaLamp);
  // Keep the lantern as a sibling of the folding canopy so it does not get
  // squashed when the umbrella is furled.
  hangingLanternGroup.position.set(-0.55, poleH - 0.62, 0.25);
  group.add(hangingLanternGroup);

  // A simple rope tie around the furled canopy.
  const furledTie = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.025, 5, 14), materials.rope);
  furledTie.rotation.x = Math.PI / 2;
  furledTie.position.y = poleH - 0.36;
  furledTie.visible = false;
  group.add(furledTie);

  // Rim points, used for the drip curtain.
  const rim = canopyGeo.userData.rimPoints.map((p) => p.clone());

  group.userData = {
    canopy,
    canopyGroup,
    basePositions,
    rim,
    poleHeight: poleH,
    wet: 0.5,
    canopySegments: canopyGeo.userData.segments,
    canopyRings: canopyGeo.userData.rings,
    flutterWeights: canopyGeo.userData.flutterWeights,
    canopyCenter: new THREE.Vector3(PORCH.umbrella.x, DECK.topY + poleH - 0.5, PORCH.umbrella.z),
    umbrellaLantern,
    umbrellaLamp,
    hangingLanternGroup,
    furledTie,
  };

  return group;
}

// ---------------------------------------------------------------------------
// Chair
// ---------------------------------------------------------------------------

export function createChair(materials) {
  const group = new THREE.Group();
  group.position.set(PORCH.chair.x, DECK.topY, PORCH.chair.z);
  group.rotation.y = PORCH.chair.rotation;

  const bag = new GeometryBag();
  const wood = '#c7a47a';
  const woodDark = '#8f7050';

  // Legs
  const legY = 0.26;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const h = sz > 0 ? 0.48 : 1.02;
      const yy = sz > 0 ? h / 2 : h / 2;
      bag.add('chair', box(0.07, h, 0.07, sx * 0.31, yy, sz * 0.22 + (sz > 0 ? 0 : -0.06), sz > 0 ? 0 : -0.06, 0, 0, wood, 0.06));
    }
  }
  // Seat rails
  bag.add('chair', box(0.68, 0.06, 0.06, 0, 0.44, 0.24, 0, 0, 0, woodDark, 0.04));
  bag.add('chair', box(0.68, 0.06, 0.06, 0, 0.44, -0.27, 0, 0, 0, woodDark, 0.04));
  // Seat slats
  for (let i = 0; i < 5; i++) {
    const z = -0.24 + i * 0.115;
    bag.add('chair', box(0.63, 0.035, 0.09, 0, 0.49, z, 0, 0, 0, wood, 0.07));
  }
  // Backrest uprights
  for (const sx of [-1, 1]) {
    bag.add('chair', box(0.07, 0.62, 0.07, sx * 0.31, 0.72, -0.29, -0.14, 0, 0, wood, 0.05));
  }
  // Backrest slats
  for (let i = 0; i < 4; i++) {
    const y = 0.6 + i * 0.115;
    const z = -0.29 - i * 0.016;
    bag.add('chair', box(0.62, 0.075, 0.035, 0, y, z, -0.14, 0, 0, i === 3 ? woodDark : wood, 0.06));
  }
  // Armrests
  for (const sx of [-1, 1]) {
    bag.add('chair', box(0.06, 0.045, 0.52, sx * 0.36, 0.71, -0.02, 0, 0, 0, woodDark, 0.03));
    bag.add('chair', box(0.045, 0.22, 0.045, sx * 0.34, 0.59, 0.2, 0, 0, 0, woodDark, 0.03));
  }
  // Stretchers
  bag.add('chair', box(0.55, 0.035, 0.04, 0, 0.2, 0.2, 0, 0, 0, woodDark, 0.03));
  bag.add('chair', box(0.55, 0.035, 0.04, 0, 0.2, -0.22, 0, 0, 0, woodDark, 0.03));
  bag.build(materials, group, { cast: true, receive: true });

  // Thin cushion + folded blanket left on the chair for whoever comes in wet.
  const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.57, 0.07, 0.42), materials.blanket);
  cushion.position.set(0, 0.55, 0.02);
  cushion.rotation.x = -0.05;
  cushion.castShadow = true;
  cushion.receiveShadow = true;
  group.add(cushion);

  const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.11, 0.34), materials.blanket);
  blanket.position.set(-0.02, 0.88, -0.34);
  blanket.rotation.set(-0.18, 0.05, 0.06);
  blanket.castShadow = true;
  group.add(blanket);

  const fold = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.26, 0.07), materials.blanket);
  fold.position.set(-0.02, 0.79, -0.4);
  fold.rotation.set(-0.2, 0.04, 0.03);
  fold.castShadow = true;
  group.add(fold);

  group.userData.seat = new THREE.Vector3(PORCH.seatEye.x, PORCH.seatEye.y, PORCH.seatEye.z);
  return group;
}

// ---------------------------------------------------------------------------
// Side table
// ---------------------------------------------------------------------------

export function createSideTable(materials, textureBundle) {
  const group = new THREE.Group();
  group.position.set(PORCH.sideTable.x, DECK.topY, PORCH.sideTable.z);

  const bag = new GeometryBag();
  const topY = PORCH.sideTable.topY - DECK.topY;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      bag.add('chair', box(0.055, topY, 0.055, sx * 0.22, topY / 2, sz * 0.22, 0, 0, 0, '#b28f68', 0.04));
    }
  }
  bag.add('chair', box(0.58, 0.055, 0.58, 0, topY, 0, 0, 0, 0, '#c9a67f', 0.03));
  bag.add('furnitureDark', box(0.5, 0.035, 0.05, 0, topY - 0.18, 0.22, 0, 0, 0, '#7e654c', 0.03));
  bag.add('furnitureDark', box(0.5, 0.035, 0.05, 0, topY - 0.18, -0.22, 0, 0, 0, '#7e654c', 0.03));
  bag.build(materials, group, { cast: true, receive: true });

  // Mug, paper chart, small brass compass.
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.11, 12, 1, true), materials.ceramic);
  mug.position.set(0.13, topY + 0.058, 0.12);
  mug.castShadow = true;
  group.add(mug);
  const mugBase = new THREE.Mesh(new THREE.CircleGeometry(0.055, 12), materials.ceramicDark);
  mugBase.rotation.x = -Math.PI / 2;
  mugBase.position.set(0.13, topY + 0.006, 0.12);
  group.add(mugBase);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.009, 5, 10, Math.PI), materials.ceramic);
  handle.position.set(0.2, topY + 0.07, 0.12);
  handle.rotation.y = Math.PI / 2;
  group.add(handle);

  const chart = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.32), materials.paper);
  chart.rotation.x = -Math.PI / 2;
  chart.rotation.z = 0.35;
  chart.position.set(-0.15, topY + 0.032, -0.06);
  chart.receiveShadow = true;
  group.add(chart);

  const lantern = buildLantern(materials, 0.82, textureBundle.softGlowMap);
  lantern.position.set(-0.03, topY + 0.22, -0.13);
  group.add(lantern);
  group.userData.lantern = lantern;
  group.userData.mugTop = new THREE.Vector3(0.13, topY + 0.115, 0.12);

  return group;
}

// ---------------------------------------------------------------------------
// Drips (umbrella rim + cabin eave) and steam
// ---------------------------------------------------------------------------

const dripVertex = /* glsl */ `
  attribute vec4 aDrip; // origin.xyz + phase
  attribute float aEnd;
  attribute float aSpeed;
  uniform float uTime;
  uniform float uIntensity;
  varying float vAlpha;
  void main() {
    float cycle = 1.35 + aSpeed * 0.9;
    float fall = mod(uTime * (0.9 + aSpeed * 0.7) + aDrip.w * cycle, cycle);
    float lengthFrac = clamp(fall / cycle, 0.0, 1.0);
    vec3 p = aDrip.xyz;
    p.y -= fall * (1.3 + aSpeed * 1.2);
    p.x += lengthFrac * 0.015;
    p.z += lengthFrac * 0.01;
    if (aEnd > 0.5) {
      p.y += 0.075 + aSpeed * 0.05;
    }
    vAlpha = smoothstep(0.0, 0.08, lengthFrac) * (1.0 - smoothstep(0.72, 1.0, lengthFrac)) * uIntensity;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const dripFragment = /* glsl */ `
  varying float vAlpha;
  uniform vec3 uColor;
  void main() {
    gl_FragColor = vec4(uColor, vAlpha * 0.5);
  }
`;

export class DripCurtain {
  constructor(origins, { color = '#c7d8dd', intensity = 1 } = {}) {
    const n = origins.length;
    const positions = new Float32Array(n * 2 * 3);
    const drip = new Float32Array(n * 2 * 4);
    const end = new Float32Array(n * 2);
    const speed = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const o = origins[i];
      const s = (i * 0.37) % 1;
      for (let k = 0; k < 2; k++) {
        const idx = i * 2 + k;
        positions[idx * 3] = o.x;
        positions[idx * 3 + 1] = o.y;
        positions[idx * 3 + 2] = o.z;
        drip[idx * 4] = o.x;
        drip[idx * 4 + 1] = o.y;
        drip[idx * 4 + 2] = o.z;
        drip[idx * 4 + 3] = s;
        end[idx] = k;
        speed[idx] = s;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aDrip', new THREE.BufferAttribute(drip, 4));
    geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    this.uniforms = {
      uTime: { value: 0 },
      uIntensity: { value: intensity },
      uColor: { value: new THREE.Color(color) },
    };
    const material = new THREE.ShaderMaterial({
      vertexShader: dripVertex,
      fragmentShader: dripFragment,
      uniforms: this.uniforms,
      transparent: true,
      blendEquation: THREE.AdditiveBlending,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.object = new THREE.LineSegments(geo, material);
    this.object.frustumCulled = false;
    this.object.renderOrder = 3;
  }

  update(dt, intensity) {
    this.uniforms.uTime.value += dt;
    if (intensity !== undefined) this.uniforms.uIntensity.value = intensity;
  }
}

const steamVertex = /* glsl */ `
  attribute vec3 aBase;
  attribute vec2 aSeed;
  uniform float uTime;
  uniform float uScale;
  varying float vAlpha;
  void main() {
    float t = fract(uTime * (0.11 + aSeed.x * 0.08) + aSeed.y);
    vec3 p = aBase;
    p.y += t * 0.85;
    p.x += sin(t * 8.0 + aSeed.x * 20.0) * 0.09 * t;
    p.z += cos(t * 7.0 + aSeed.y * 19.0) * 0.07 * t;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = (0.03 + t * 0.15) * uScale * (650.0 / max(1.0, -mv.z));
    vAlpha = smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.55, 1.0, t)) * 0.22;
    gl_Position = projectionMatrix * mv;
  }
`;

const steamFragment = /* glsl */ `
  varying float vAlpha;
  uniform vec3 uColor;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    float a = smoothstep(0.5, 0.0, d) * smoothstep(0.0, 0.12, 0.5 - d);
    gl_FragColor = vec4(uColor, a * vAlpha);
  }
`;

export class Steam {
  constructor(base, count, { color = '#d7c7ae', width = 0.25, scale = 1 } = {}) {
    this.base = base.clone();
    this.count = count;
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = base.x + (Math.random() - 0.5) * width;
      pos[i * 3 + 1] = base.y;
      pos[i * 3 + 2] = base.z + (Math.random() - 0.5) * width;
      seed[i * 2] = Math.random();
      seed[i * 2 + 1] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aBase', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 2));
    this.uniforms = {
      uTime: { value: Math.random() * 10 },
      uScale: { value: scale },
      uColor: { value: new THREE.Color(color) },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: steamVertex,
      fragmentShader: steamFragment,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      toneMapped: false,
    });
    this.object = new THREE.Points(geo, mat);
    this.object.frustumCulled = false;
    this.object.renderOrder = 4;
  }
  update(dt) {
    this.uniforms.uTime.value += dt;
  }
}

// ---------------------------------------------------------------------------
// Wind chime
// ---------------------------------------------------------------------------

export function createWindChime(materials) {
  const group = new THREE.Group();
  group.position.set(-3.7, 6.6, 1.78);
  const bag = new GeometryBag();
  bag.add('timberDark', box(0.5, 0.035, 0.04, 0, 0, 0, 0, 0, 0, '#5d4c3a'));
  for (let i = 0; i < 5; i++) {
    const x = -0.18 + i * 0.09;
    const len = 0.25 + (i % 3) * 0.12;
    bag.add('metal', cylinder(0.018, 0.018, len, 6, x, -len / 2 - 0.04, 0, 0, 0, 0, '#6d6557'));
  }
  // suspension line
  bag.add('rope', cylinder(0.006, 0.006, 0.35, 4, 0, 0.18, 0, 0, 0, 0, '#7c6a51'));
  bag.build(materials, group, { cast: true, receive: false });
  group.rotation.y = 0.4;
  group.userData.swing = Math.random() * TAU;
  return group;
}

// ---------------------------------------------------------------------------
// Porch assembly
// ---------------------------------------------------------------------------

export function createPorch(materials, textureBundle) {
  const group = new THREE.Group();
  group.name = 'porch';

  const umbrella = createUmbrella(materials);
  const chair = createChair(materials);
  const table = createSideTable(materials, textureBundle);
  group.add(umbrella, chair, table);

  // Puddles, using a shared shader.
  const { material: puddleMat, uniforms: puddleUniforms } = createPuddleMaterial();
  const puddles = new THREE.Group();
  const puddleSpots = [
    [-3.0, 3.2, 1.05, 0.48, 1],
    [-0.4, 1.5, 0.8, 0.4, 2],
    [3.95, 0.3, 0.5, 1.05, 4],
    [-4.35, -0.1, 0.55, 0.8, 5],
    [0.15, 4.64, 0.7, 0.3, 6],
    [3.9, 2.55, 0.45, 0.55, 7],
    [1.15, 2.9, 0.33, 0.22, 8],
    [-2.1, 4.6, 0.28, 0.2, 9],
  ];
  for (const [x, z, rx, rz, seed] of puddleSpots) {
    const p = new THREE.Mesh(createPuddleGeometry(rx, rz, seed), puddleMat);
    p.position.set(x, DECK.topY + 0.012, z);
    p.renderOrder = 2;
    puddles.add(p);
  }
  group.add(puddles);

  // Hanging porch lamp with chain.
  const hanging = new THREE.Group();
  hanging.position.set(PORCH.hangingLamp.x, PORCH.hangingLamp.y + 0.36, PORCH.hangingLamp.z);
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 5), materials.iron);
  chain.position.y = -0.09;
  hanging.add(chain);
  const hangingLantern = buildLantern(materials, 1.08, textureBundle.softGlowMap);
  hangingLantern.position.y = -0.36;
  hanging.add(hangingLantern);
  group.add(hanging);

  const hangingHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textureBundle.softGlowMap,
      color: '#ffad63',
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  hangingHalo.scale.set(1.3, 1.3, 1);
  hangingHalo.position.y = -0.36;
  hangingHalo.visible = false;
  hanging.add(hangingHalo);

  // Umbrella rim drip curtain.
  const rimWorld = umbrella.userData.rim.map((p) =>
    p.clone().add(new THREE.Vector3(PORCH.umbrella.x, DECK.topY + umbrella.userData.poleHeight, PORCH.umbrella.z))
  );
  const rimDrips = new DripCurtain(rimWorld, { intensity: 0.85 });
  group.add(rimDrips.object);

  // Eave drip curtain just beyond the porch roof.
  const eaveOrigins = [];
  for (let i = 0; i < 24; i++) {
    const x = -4.1 + (i / 23) * 8.2;
    eaveOrigins.push(new THREE.Vector3(x, 6.75, 1.98));
  }
  const eaveDrips = new DripCurtain(eaveOrigins, { intensity: 0.7 });
  group.add(eaveDrips.object);

  // Mug steam.
  const steam = new Steam(new THREE.Vector3(3.48, 5.1, 3.8), 14, { color: '#cbbba4', scale: 0.8 });
  group.add(steam.object);

  // A rope coil and a crate make the deck feel lived on.
  const clutter = new GeometryBag();
  for (let i = 0; i < 4; i++) {
    const dang = new THREE.TorusGeometry(0.25 + i * 0.03, 0.025, 6, 20);
    attachColor(dang, '#796a51', 0.04);
    dang.rotateX(Math.PI / 2);
    dang.translate(4.42, DECK.topY + 0.045 + i * 0.035, 1.78);
    clutter.add('rope', dang);
  }
  // crate (relocated neatly to front-west railing so the widened 2nd-floor stair entrance stays 100% open!)
  const cx = -3.35;
  const cz = 4.40;
  clutter.add('timberDark', box(0.72, 0.56, 0.72, cx, DECK.topY + 0.28, cz, 0, 0.18, 0, '#66513c', 0.05));
  for (let i = 0; i < 4; i++) {
    const off = -0.27 + i * 0.18;
    clutter.add('timber', box(0.76, 0.045, 0.04, cx, DECK.topY + 0.09 + i * 0.085, cz + 0.37, 0, 0.18, 0, '#8b7152', 0.06));
  }
  clutter.add('timber', box(0.76, 0.045, 0.76, cx, DECK.topY + 0.57, cz, 0, 0.18, 0, '#7d6247', 0.04));
  // leaning oar
  clutter.add('timber', box(0.09, 2.1, 0.045, -4.88, DECK.topY + 1.05, 3.25, 0.05, 0, -0.11, '#8c775b', 0.04));
  clutter.add('timber', box(0.24, 0.5, 0.035, -5.0, DECK.topY + 0.25, 3.26, 0.05, 0, -0.11, '#7d694f', 0.04));
  // bucket by the door
  clutter.add('metal', cylinder(0.18, 0.15, 0.34, 16, -2.85, DECK.topY + 0.17, 1.2, 0, 0, 0, '#4b4a43', 0.03, true));
  clutter.add('metal', cylinder(0.18, 0.18, 0.02, 16, -2.85, DECK.topY + 0.01, 1.2, 0, 0, 0, '#393a36', 0.02));
  clutter.build(materials, group, { cast: true, receive: true });

  const windChime = createWindChime(materials);
  group.add(windChime);

  // A little caged lamp hanging from the front rail. It gives the seated view
  // a warm anchor and throws a small pool of light into the rain.
  const railLampGroup = new THREE.Group();
  railLampGroup.position.set(2.62, DECK.topY + 1.12, DECK.maxZ + 0.015);
  const railHook = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.24, 5), materials.iron);
  railHook.position.y = -0.08;
  railLampGroup.add(railHook);
  const railLantern = buildLantern(materials, 0.46, textureBundle.softGlowMap);
  railLantern.position.y = -0.42;
  railLampGroup.add(railLantern);
  const railLight = new THREE.PointLight('#ffb36b', 4.0, 4.2, 2);
  railLight.position.y = -0.4;
  railLampGroup.add(railLight);
  group.add(railLampGroup);

  // A storm lamp hung below the deck, out over the drop. It catches the
  // stilts and lets you measure the fall when you lean over the rail.
  const underLight = new THREE.Group();
  underLight.position.set(-3.55, DECK.topY, 5.32);
  const chainGeo = new THREE.CylinderGeometry(0.014, 0.014, 1.25, 5);
  const underChain = new THREE.Mesh(chainGeo, materials.iron);
  underChain.position.y = -0.62;
  underLight.add(underChain);
  const cage = new THREE.Group();
  cage.position.y = -1.62;
  const stormGlassMat = new THREE.MeshStandardMaterial({
    color: '#591a0e',
    emissive: '#ff4b1f',
    emissiveIntensity: 2.1,
    transparent: true,
    opacity: 0.82,
    roughness: 0.25,
    metalness: 0,
  });
  const cageBag = new GeometryBag();
  cageBag.add('iron', cylinder(0.155, 0.18, 0.05, 10, 0, 0.18, 0, 0, 0, 0, '#2c2924'));
  cageBag.add('iron', cylinder(0.15, 0.12, 0.04, 10, 0, -0.18, 0, 0, 0, 0, '#2c2924'));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    cageBag.add('iron', cylinder(0.012, 0.012, 0.4, 5, Math.cos(a) * 0.14, 0, Math.sin(a) * 0.14, 0, 0, 0, '#37332b'));
  }
  cageBag.build(materials, cage, { cast: true, receive: false });
  const stormGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.3, 12), stormGlassMat);
  cage.add(stormGlass);
  const stormFlame = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.15, 7), materials.ember);
  stormFlame.position.y = -0.02;
  cage.add(stormFlame);
  underLight.add(cage);
  const stormGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textureBundle.softGlowMap,
      color: '#ff5b2e',
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  stormGlow.scale.setScalar(0.8);
  stormGlow.position.y = -1.62;
  underLight.add(stormGlow);
  group.add(underLight);

  // Rope ladder vanishing over the east edge into the dark, all the way to the
  // surge below (shifted to +X so the west coastal beach staircase stays clean).
  const ladder = new GeometryBag();
  const ladderBottom = -CABIN_LIFT + 0.95;
  const rungCount = Math.ceil((DECK.topY - 0.2 - ladderBottom) / 0.34);
  for (const side of [-1, 1]) {
    for (let i = 0; i <= rungCount; i++) {
      const y = DECK.topY - 0.2 - i * 0.34;
      ladder.add('rope', cylinder(0.014, 0.014, 0.36, 5, 4.82 + side * 0.2, y - 0.17, 5.02, 0, 0, 0.03, '#8d7b5e'));
    }
    ladder.add('rope', cylinder(0.02, 0.026, 0.4, 6, 4.82 + side * 0.2, ladderBottom - 0.1, 5.02, 0, 0, 0, '#6f5f48'));
  }
  for (let i = 0; i < rungCount; i++) {
    const y = DECK.topY - 0.35 - i * 0.34;
    ladder.add('timberDark', box(0.44, 0.045, 0.065, 4.82, y, 5.02, 0, 0, -0.04, '#6e5b43', 0.03));
  }
  ladder.build(materials, group, { cast: true, receive: false });

  const time = { value: 0 };
  const rimBase = new Float32Array(umbrella.userData.basePositions.length);
  rimBase.set(umbrella.userData.basePositions);
  const canopyGeo = umbrella.userData.canopy.geometry;
  const canopyPos = canopyGeo.attributes.position;
  let waveAccum = 0;
  let lampLevel = 1;
  let umbrellaTarget = 1;
  let umbrellaAmount = 1;

  const update = (dt, { wind = 0.7, lamp = 1, rain = 0.8 } = {}) => {
    time.value += dt;
    lampLevel = damp(lampLevel, lamp, 3, dt);
    umbrellaAmount = damp(umbrellaAmount, umbrellaTarget, 3.2, dt);
    const openEase = umbrellaAmount * umbrellaAmount * (3 - 2 * umbrellaAmount);
    const canopyGroup = umbrella.userData.canopyGroup;
    canopyGroup.scale.set(0.055 + 0.945 * openEase, 1.55 - 0.55 * openEase, 0.055 + 0.945 * openEase);
    canopyGroup.position.y = umbrella.userData.poleHeight - (1 - openEase) * 0.32;
    canopyGroup.visible = openEase > 0.015;
    umbrella.userData.furledTie.visible = openEase < 0.7;
    // Never hide the lantern GROUP: it contains the umbrella's PointLight, and
    // hiding a light changes the scene light count. Every lit material in the
    // world then needs a fresh shader program, which froze the frame for
    // seconds when the umbrella closed. Hide only the lantern meshes; keep the
    // light object visible with its intensity ramping to zero.
    const hangingLanternGroup = umbrella.userData.hangingLanternGroup;
    hangingLanternGroup.visible = true;
    for (const child of hangingLanternGroup.children) {
      child.visible = child === umbrella.userData.umbrellaLamp || openEase > 0.12;
    }
    umbrella.userData.umbrellaLamp.visible = true;
    umbrella.userData.umbrellaLamp.intensity = 7 * lampLevel * openEase * (0.92 + Math.sin(time.value * 8.1) * 0.05);

    // Taut rain-loaded canvas breathing ONLY in the cloth panels between hardwood ribs,
    // using integer harmonics of the 12.5 s seamless loop period (zero rib detachment, zero xfade ghosting!).
    const w = 0.35 + clamp(wind, 0, 1.4) * 0.65;
    const W0 = TAU / 12.5;
    const tLoop = time.value;
    const segCount = umbrella.userData.canopySegments;
    const ringCount = umbrella.userData.canopyRings;
    const fWeights = umbrella.userData.flutterWeights;
    const stride = segCount + 1;
    for (let i = 0; i <= ringCount; i++) {
      const t = Math.min(1, i / Math.max(1, ringCount - 1));
      for (let s = 0; s <= segCount; s++) {
        const idx = i * stride + s;
        const bx = rimBase[idx * 3];
        const by = rimBase[idx * 3 + 1];
        const bz = rimBase[idx * 3 + 2];
        const fw = fWeights ? fWeights[idx] : 0;
        if (fw <= 0.0005) {
          canopyPos.setXYZ(idx, bx, by, bz);
          continue;
        }
        const a = (s / segCount) * TAU;
        const billow =
          (Math.sin(tLoop * (W0 * 4) + a * 3.0 + t * 3.2) * 0.013 +
            Math.sin(tLoop * (W0 * 8) - a * 5.0 + t * 5.4) * 0.005) *
          fw *
          w;
        const microOut = Math.sin(tLoop * (W0 * 4) + a * 2.0) * 0.004 * fw * w;
        canopyPos.setXYZ(
          idx,
          bx + Math.cos(a) * microOut,
          by + billow,
          bz + Math.sin(a) * microOut
        );
      }
    }
    canopyPos.needsUpdate = true;
    waveAccum += dt;
    if (waveAccum > 0.09) {
      canopyGeo.computeVertexNormals();
      canopyGeo.attributes.normal.needsUpdate = true;
      waveAccum = 0;
    }
    // Sturdy lashed storm-parasol micro-sway locked to 12.5 s loop harmonics (zero ghosting!)
    umbrella.rotation.x = 0.1 + Math.sin(tLoop * W0) * 0.0032 * w;
    umbrella.rotation.z = -0.035 + Math.sin(tLoop * (W0 * 2) + 0.9) * 0.0034 * w;
    umbrella.rotation.y = Math.sin(tLoop * W0 + 0.4) * 0.0024 * w;

    // The little lantern under the umbrella.
    const uLamp = umbrella.userData.umbrellaLantern;
    const uLight = umbrella.userData.umbrellaLamp;
    if (uLamp) {
      uLamp.userData.flame.scale.setScalar(0.7 + Math.sin(time.value * 9.1 + 1.7) * 0.14);
      uLamp.userData.halo.material.opacity = 0.12 * lampLevel * openEase;
    }
    if (uLight) uLight.intensity = 7 * lampLevel * openEase * (0.92 + Math.sin(time.value * 8.1) * 0.05 + Math.random() * 0.03);

    // The hanging lamp sways, throwing moving light across the wet deck.
    hanging.rotation.z = Math.sin(time.value * 1.05) * 0.055 * wind;
    hanging.rotation.x = Math.cos(time.value * 0.79 + 0.8) * 0.04 * wind;
    hangingLantern.userData.flame.scale.setScalar(0.82 + Math.sin(time.value * 9.3) * 0.13 + Math.random() * 0.05);
    const haloMat = hangingHalo.material;
    haloMat.opacity = (0.17 + Math.sin(time.value * 3.4) * 0.025) * lampLevel;
    hangingHalo.scale.setScalar((0.4 + 0.6 * lampLevel) * 1.3);

    // Lantern on the table.
    const tableLantern = table.userData.lantern;
    tableLantern.userData.flame.scale.setScalar(0.78 + Math.sin(time.value * 8.1 + 2) * 0.12);
    tableLantern.userData.halo.material.opacity = 0.16 * lampLevel;

    rimDrips.object.visible = openEase > 0.15;
    rimDrips.update(dt, (0.55 + wind * 0.6) * rain * openEase);
    eaveDrips.update(dt, (0.6 + wind * 0.5) * rain);
    steam.update(dt);
    windChime.rotation.z = Math.sin(time.value * 1.7) * 0.06 * wind;
    windChime.rotation.x = Math.sin(time.value * 1.2 + 0.7) * 0.04 * wind;

    railLantern.userData.flame.scale.setScalar(0.74 + Math.sin(time.value * 8.4 + 0.8) * 0.13);
    railLight.intensity = 4.0 * lampLevel * (0.9 + Math.sin(time.value * 7.9) * 0.05 + Math.random() * 0.03);

    underLight.rotation.z = Math.sin(time.value * 1.35 + 1.1) * 0.05 * wind;
    underLight.rotation.x = Math.cos(time.value * 1.03) * 0.035 * wind;
    stormFlame.scale.setScalar(0.75 + Math.sin(time.value * 8.9) * 0.15 + Math.random() * 0.05);
    stormGlow.material.opacity = 0.12 + Math.sin(time.value * 6.2) * 0.025;

    puddleUniforms.uTime.value += dt;
    puddleUniforms.uRain.value = rain;
    puddleUniforms.uLampIntensity.value = lampLevel;
    puddleUniforms.uSky.value.setRGB(0.10 + rain * 0.02, 0.15, 0.18);
  };

  return {
    group,
    update,
    umbrella,
    setUmbrellaOpen(open) {
      umbrellaTarget = open ? 1 : 0;
    },
    umbrellaOpen: () => umbrellaAmount > 0.5,
    umbrellaAmount: () => umbrellaAmount,
    chair,
    table,
    hanging,
    hangingLantern,
    hangingHalo,
    puddleUniforms,
    drips: { rimDrips, eaveDrips },
    underLight,
    stormGlassMat,
  };
}
