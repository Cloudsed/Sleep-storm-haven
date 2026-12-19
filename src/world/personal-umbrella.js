// The small umbrella the walker carries. It lives in world space but follows
// the camera, so it can be opened on the deck, on the rope bridge, on the top
// terrace or on the way into the cave. The canopy is deliberately small and
// patched: a thing repaired many times, not a shop umbrella.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attachColor } from './materials.js';
import { clamp, damp, TAU } from '../util/math.js';

const RIM_Y = 1.35;
const APEX_Y = 1.7;
const RADIUS = 1.1;
const CANOPY_X = 0.04;
const CANOPY_Z = -0.9;
const CANOPY_TILT = -0.3;
// The shaft is held just outside the bottom-right edge of the frame. The
// canopy's rear half is still over the player's head; the front rim tips into
// view at the top of the frame.
const HAND = new THREE.Vector3(0.31, -0.48, -0.64);

function canopyGeometry() {
  const rings = 4;
  const segments = 18;
  const positions = [];
  const uvs = [];
  const indices = [];
  const rim = [];

  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    for (let s = 0; s <= segments; s++) {
      const a = (s / segments) * TAU;
      const scallop = t > 0.82 ? Math.sin(a * 9 + 0.7) * 0.025 * (t - 0.82) / 0.18 : 0;
      const rad = RADIUS * t;
      const y = APEX_Y - (APEX_Y - RIM_Y) * Math.pow(t, 1.35) - scallop;
      positions.push(Math.cos(a) * rad, y, Math.sin(a) * rad);
      uvs.push(t, s / segments);
      if (r === rings) rim.push(new THREE.Vector3(Math.cos(a) * rad, y, Math.sin(a) * rad));
    }
  }
  for (let r = 0; r < rings; r++) {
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
  geo.userData.rim = rim;
  return geo;
}

function cylinderBetween(a, b, radius, color) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius * 0.88, len, 5);
  attachColor(geo, color, 0.03);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  geo.applyQuaternion(q);
  geo.translate(a.x + dir.x / 2, a.y + dir.y / 2, a.z + dir.z / 2);
  return geo;
}

export function createPersonalUmbrella(materials) {
  const group = new THREE.Group();
  group.name = 'personal-umbrella';
  group.visible = false;

  const canopyMat = materials.fabricDark.clone();
  canopyMat.side = THREE.DoubleSide;
  canopyMat.color.set('#c39365');
  canopyMat.emissive.set('#5a3820');
  canopyMat.emissiveIntensity = 1.55;
  canopyMat.roughness = 0.8;
  canopyMat.metalness = 0;
  canopyMat.envMapIntensity = 0.35;
  canopyMat.transparent = true;
  canopyMat.opacity = 1;

  // The canopy tilts forward around its own centre so its near rim drops into
  // the first-person view; a real hand-held umbrella is never a perfectly level
  // disc over the head.
  const canopyPivot = new THREE.Group();
  canopyPivot.position.set(CANOPY_X, 0, CANOPY_Z);
  group.add(canopyPivot);

  const canopy = new THREE.Mesh(canopyGeometry(), canopyMat);
  canopy.castShadow = false;
  canopy.receiveShadow = false;
  canopy.position.set(0, 0, 0);
  canopyPivot.add(canopy);

  // Patched wedges: a couple of mismatched pieces sewn into the old cloth.
  const patchGeos = [];
  const patchColors = ['#94765b', '#5e4d40', '#a08261'];
  for (let i = 0; i < 3; i++) {
    const a0 = 0.6 + i * 1.85;
    const a1 = a0 + 0.42;
    const p = [];
    const rings = [0.55, 0.78, 1.0];
    for (const t of rings) {
      const y = APEX_Y - (APEX_Y - RIM_Y) * Math.pow(t, 1.35) + 0.006;
      p.push(new THREE.Vector3(Math.cos(a0) * RADIUS * t, y, Math.sin(a0) * RADIUS * t));
      p.push(new THREE.Vector3(Math.cos(a1) * RADIUS * t, y, Math.sin(a1) * RADIUS * t));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      p[0].x, p[0].y, p[0].z, p[2].x, p[2].y, p[2].z, p[1].x, p[1].y, p[1].z,
      p[1].x, p[1].y, p[1].z, p[2].x, p[2].y, p[2].z, p[3].x, p[3].y, p[3].z,
      p[2].x, p[2].y, p[2].z, p[4].x, p[4].y, p[4].z, p[3].x, p[3].y, p[3].z,
    ], 3));
    attachColor(g, patchColors[i], 0.03);
    patchGeos.push(g);
  }
  const patches = new THREE.Mesh(mergeGeometries(patchGeos, false), new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.86,
    color: '#d6a877',
    emissive: '#5a3921',
    emissiveIntensity: 1.25,
    transparent: true,
    opacity: 1,
  }));
  patches.position.copy(canopy.position);
  patches.position.y += 0.006;
  // The old patch wedges were built as loose, unindexed triangles. At this
  // first-person distance their near-plane clipping produced a screen-filling
  // black wedge, so they are kept out of the near-field render. The canopy
  // cloth and its stitched hem still give it the repaired look.
  patches.visible = false;
  canopyPivot.add(patches);

  // Ribs under the cloth, in the same tilted pivot.
  const ribGeos = [];
  const rim = canopy.geometry.userData.rim;
  for (let i = 0; i < 18; i++) {
    if (i % 2 === 0) continue;
    const tip = rim[i];
    ribGeos.push(cylinderBetween(
      new THREE.Vector3(0, APEX_Y - 0.02, 0),
      new THREE.Vector3(tip.x, tip.y + 0.004, tip.z),
      0.008,
      '#54463a'
    ));
  }
  const ribs = new THREE.Mesh(mergeGeometries(ribGeos, false), new THREE.MeshStandardMaterial({
    color: '#d0ae82',
    emissive: '#4a2f1d',
    emissiveIntensity: 1.1,
    roughness: 0.74,
    metalness: 0,
  }));
  canopyPivot.add(ribs);

  // A pale stitched hem catches a little of whatever light there is and gives
  // the canopy a readable silhouette against the black sea.
  const rimCurve = new THREE.CatmullRomCurve3(rim.slice(0, -1), true);
  const hem = new THREE.Mesh(
    new THREE.TubeGeometry(rimCurve, 72, 0.012, 4, true),
    new THREE.MeshStandardMaterial({ color: '#e1c099', emissive: '#4a2f18', emissiveIntensity: 0.9, roughness: 0.8 })
  );
  canopyPivot.add(hem);

  // Shaft + crooked wooden handle, gripped by a visible right fist. The shaft
  // is anchored to the tilted canopy apex and runs down into the hand, so the
  // whole thing reads as one rigid object.
  const apexLocal = new THREE.Vector3(0, APEX_Y, 0)
    .applyEuler(new THREE.Euler(CANOPY_TILT, 0, 0));
  const shaftTop = new THREE.Vector3(CANOPY_X + apexLocal.x, apexLocal.y, CANOPY_Z + apexLocal.z);
  const shaftBottom = new THREE.Vector3(HAND.x, HAND.y + 0.03, HAND.z + 0.015);
  const shaft = new THREE.Mesh(cylinderBetween(shaftTop, shaftBottom, 0.014, '#6f5b43'), new THREE.MeshStandardMaterial({
    vertexColors: true,
    color: '#ffffff',
    roughness: 0.7,
    metalness: 0,
  }));
  group.add(shaft);

  // A curved wooden J-handle under the fist.
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(HAND.x, HAND.y + 0.02, HAND.z),
    new THREE.Vector3(HAND.x, HAND.y - 0.07, HAND.z + 0.01),
    new THREE.Vector3(HAND.x + 0.035, HAND.y - 0.15, HAND.z + 0.035),
    new THREE.Vector3(HAND.x + 0.115, HAND.y - 0.13, HAND.z + 0.06),
  ]);
  const handle = new THREE.Mesh(
    new THREE.TubeGeometry(handleCurve, 18, 0.018, 6, false),
    new THREE.MeshStandardMaterial({ color: '#8a6b49', emissive: '#1c1209', emissiveIntensity: 0.25, roughness: 0.72 })
  );
  group.add(handle);

  // The hand stays just below the frame. Only the crooked wooden handle and a
  // little leather wrist loop are visible, which reads better at this distance
  // than a cropped low-poly fist.
  const loop = new THREE.Mesh(
    new THREE.TorusGeometry(0.038, 0.007, 4, 10, Math.PI * 1.4),
    new THREE.MeshStandardMaterial({ color: '#7e6449', emissive: '#1a110a', emissiveIntensity: 0.25, roughness: 0.82 })
  );
  loop.position.set(HAND.x - 0.035, HAND.y - 0.03, HAND.z + 0.035);
  loop.rotation.set(0.4, 0.5, 1.15);
  group.add(loop);

  let openAmount = 0;
  let target = 0;
  let time = 0;

  function setOpen(value) {
    target = value ? 1 : 0;
  }

  function update(dt, { camera, yaw = 0, wind = 0.7 } = {}) {
    time += dt;
    openAmount = damp(openAmount, target, 5.5, dt);
    const shown = openAmount > 0.015;
    group.visible = shown;
    if (camera) {
      group.position.set(camera.position.x, camera.position.y, camera.position.z);
      group.rotation.y = yaw;
      // A little hand-held tremble and wind tilt; keep the canopy level enough
      // to read as a real held umbrella rather than a HUD sprite.
      group.rotation.z = Math.sin(time * 1.7) * 0.018 * wind;
      group.rotation.x = Math.sin(time * 1.3 + 0.7) * 0.012 * wind;
    }
    if (!shown) return;
    const e = openAmount * openAmount * (3 - 2 * openAmount);
    canopyPivot.rotation.x = CANOPY_TILT - Math.sin(time * 1.5 + 0.9) * 0.018 * wind;
    canopyPivot.rotation.z = Math.sin(time * 1.2) * 0.02 * wind;
    canopy.scale.set(0.16 + 0.84 * e, 0.65 + 0.35 * e, 0.16 + 0.84 * e);
    patches.scale.copy(canopy.scale);
    ribs.scale.copy(canopy.scale);
    canopy.material.opacity = clamp(e, 0, 1);
    canopy.material.transparent = canopy.material.opacity < 0.99;
    patches.material.opacity = clamp(e, 0, 1);
    patches.material.transparent = patches.material.opacity < 0.99;
  }

  function dispose() {
    group.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
    });
    canopyMat.dispose();
    if (patches.material) patches.material.dispose();
  }

  /** Compile the held-umbrella shaders once at boot, so opening it later does
   *  not freeze the frame while a new program links. */
  function prewarm(renderer, scene, camera) {
    const wasVisible = group.visible;
    const oldScale = group.scale.x;
    group.visible = true;
    group.scale.setScalar(0.001);
    renderer.compile(group, camera, scene);
    group.scale.setScalar(oldScale);
    group.visible = wasVisible;
  }

  return {
    group,
    setOpen,
    update,
    prewarm,
    get open() { return target > 0.5; },
    get amount() { return openAmount; },
    dispose,
  };
}
