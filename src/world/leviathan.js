// Something enormous, passing beyond the breakers. It is mostly a silhouette:
// a chain of wet black humps, spines, and two cold eyes that only catch the
// lightning. It never comes onto the deck — it does not need to.

import * as THREE from 'three';
import { getTextures } from '../util/textures.js';
import { damp, lerp, smoothstep, mulberry32, randRange, TAU } from '../util/math.js';

const MODES = {
  hidden: { z: 300, x: 0, surface: 0, headRise: 0, speed: 0.2, visible: false, scale: 1, rotY: 0 },
  distant: { z: 245, x: -44, surface: 0.06, headRise: -8.0, speed: 0.22, visible: true, scale: 0.9, rotY: 0 },
  umbra: { z: 185, x: 10, surface: 0.1, headRise: -7.0, speed: 0.26, visible: true, scale: 1.0, rotY: 0 },
  abyss: { z: 112, x: -4, surface: 0.16, headRise: -8.5, speed: 0.3, visible: true, scale: 1.18, rotY: 1.2 },
  dawn: { z: 275, x: -55, surface: 0.03, headRise: -9.0, speed: 0.2, visible: true, scale: 0.9, rotY: 0 },
};

function makeSpineGeometry(height, width) {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.quadraticCurveTo(-width * 0.18, height * 0.55, 0, height);
  shape.quadraticCurveTo(width * 0.2, height * 0.5, width / 2, 0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.24, bevelEnabled: false, steps: 1 });
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export class Leviathan {
  constructor(scene, materials) {
    this.group = new THREE.Group();
    this.group.name = 'leviathan';
    this.group.visible = false;
    this.rotY = 0;
    scene.add(this.group);

    this.bodyMaterial = new THREE.MeshPhysicalMaterial({
      color: '#080c0e',
      roughness: 0.38,
      metalness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.22,
      envMapIntensity: 0.7,
      emissive: '#020b0d',
      emissiveIntensity: 0.8,
    });
    this.finMaterial = new THREE.MeshPhysicalMaterial({
      color: '#10181b',
      roughness: 0.5,
      metalness: 0.05,
      clearcoat: 0.8,
      clearcoatRoughness: 0.3,
      emissive: '#041214',
      emissiveIntensity: 0.7,
      side: THREE.DoubleSide,
    });
    this.glowMaterial = new THREE.MeshBasicMaterial({
      color: '#79ffe0',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.eyeMaterial = new THREE.SpriteMaterial({
      map: getTextures().softGlowMap,
      color: '#89ffe6',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    this.segments = [];
    this.spines = [];
    this.eyes = [];
    this.bioSprites = [];
    this.mode = 'hidden';
    this.target = MODES.hidden;
    this.surface = 0;
    this.positionX = 0;
    this.time = 0;
    this.flashLit = 0;

    this.#build();
  }

  #build() {
    const rng = mulberry32(404);
    const count = 9;
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const isHead = i === 0;
      const bodyGroup = new THREE.Group();

      const width = isHead ? 18 : lerp(15, 8, t);
      const height = isHead ? 7.2 : lerp(6.2, 3.1, t);
      const depth = isHead ? 11 : lerp(7.5, 4.2, t);
      const geo = new THREE.SphereGeometry(1, 20, 14);
      const body = new THREE.Mesh(geo, this.bodyMaterial);
      body.scale.set(width * 0.5, height * 0.5, depth * 0.5);
      body.castShadow = true;
      body.receiveShadow = true;
      bodyGroup.add(body);

      // Rough dorsal spines along the crown.
      const spineCount = isHead ? 4 : 3;
      for (let s = 0; s < spineCount; s++) {
        const h = (isHead ? 6.2 : 4.2) * (0.55 + rng() * 0.7) * (1 - t * 0.42);
        const w = 1.8 + rng() * 1.2;
        const spine = new THREE.Mesh(makeSpineGeometry(h, w), this.finMaterial);
        spine.rotation.z = 0.18 + rng() * 0.22;
        spine.rotation.x = randRange(rng, -0.2, 0.2);
        spine.position.set((s / spineCount - 0.5) * width * 0.65, height * 0.28, -depth * 0.18 + s * 0.2);
        bodyGroup.add(spine);
        this.spines.push(spine);

        // toxic-green eel-light at the tips
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.13 + rng() * 0.12, 6, 5), this.glowMaterial);
        dot.position.copy(spine.position);
        dot.position.y += h * 0.9;
        dot.position.z += 0.25;
        bodyGroup.add(dot);
      }

      // Side flippers on the head and first humps.
      if (i <= 2) {
        for (const side of [-1, 1]) {
          const fin = new THREE.Mesh(makeSpineGeometry(isHead ? 5.5 : 3.4, isHead ? 4.4 : 3.0), this.finMaterial);
          fin.rotation.set(0.1, 0, side * 1.0);
          fin.position.set(side * width * 0.42, -height * 0.1, depth * 0.12);
          if (side < 0) fin.scale.x = -1;
          bodyGroup.add(fin);
        }
      }

      if (isHead) {
        // Long skull / snout pushing forward through the water.
        const snout = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 10), this.bodyMaterial);
        snout.scale.set(9.5, 4.4, 5.2);
        snout.position.set(10, -0.4, 0);
        bodyGroup.add(snout);
        // A jaw line, slightly open.
        const jaw = new THREE.Mesh(new THREE.BoxGeometry(12, 0.65, 2.2), this.finMaterial);
        jaw.position.set(8.2, -2.2, -2.2);
        jaw.rotation.z = -0.06;
        bodyGroup.add(jaw);
        // Horns swept back.
        for (const s of [-1, 1]) {
          const horn = new THREE.Mesh(new THREE.ConeGeometry(0.9, 8.5, 5), this.finMaterial);
          horn.position.set(-1.5, 4.2, s * 2.4);
          horn.rotation.z = -1.08;
          horn.rotation.x = s * 0.22;
          bodyGroup.add(horn);
        }
        // Eyes. The camera stands on the deck to the -Z side, so both eyes sit
        // on the face turned toward the island.
        for (const side of [-1, 1]) {
          const eye = new THREE.Sprite(this.eyeMaterial.clone());
          eye.scale.set(4.5, 1.8, 1);
          eye.position.set(7.6, 1.1, -3.9);
          eye.position.y += side === 1 ? 1.25 : 0.7;
          eye.position.x += side === 1 ? 0.5 : 0;
          bodyGroup.add(eye);
          this.eyes.push(eye);
        }
        const glow = new THREE.Mesh(new THREE.SphereGeometry(1.6, 10, 8), this.glowMaterial);
        glow.position.set(3, -1.4, -3.4);
        glow.scale.set(2.2, 0.7, 0.5);
        bodyGroup.add(glow);

        // A thick, scale-ringed neck reaching back down into the black water.
        // The head group rises on this column when the creature comes close.
        const neck = [
          { x: -1.2, y: -4.2, z: 0.2, sx: 6.8, sy: 4.6, sz: 5.8 },
          { x: -3.0, y: -8.4, z: 0.5, sx: 8.0, sy: 5.2, sz: 6.8 },
          { x: -5.4, y: -12.4, z: 1.0, sx: 9.4, sy: 5.8, sz: 7.8 },
        ];
        for (let n = 0; n < neck.length; n++) {
          const nk = neck[n];
          const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), this.bodyMaterial);
          mesh.scale.set(nk.sx / 2, nk.sy / 2, nk.sz / 2);
          mesh.position.set(nk.x, nk.y, nk.z);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          bodyGroup.add(mesh);
          // pale ring-scar on the neck
          if (n < 2) {
            const ring = new THREE.Mesh(new THREE.TorusGeometry(nk.sx * 0.34, 0.12, 4, 14), this.finMaterial);
            ring.rotation.x = Math.PI / 2;
            ring.position.set(nk.x, nk.y - nk.sy * 0.18, nk.z);
            bodyGroup.add(ring);
          }
        }
        this.head = bodyGroup;
      } else {
        // A faint chain of cold eel-lights along the spine. Barely visible
        // until lightning or until the thing chooses to come closer.
        const bioMat = this.eyeMaterial.clone();
        bioMat.color.set('#5be3c4');
        bioMat.opacity = 0;
        const bio = new THREE.Sprite(bioMat);
        bio.scale.set(3.2, 3.2, 1);
        bio.position.set(0, height * 0.35, -depth * 0.06);
        bodyGroup.add(bio);
        this.bioSprites.push({ sprite: bio, phase: i * 1.7 + rng() * 2 });
      }

      bodyGroup.userData = {
        index: i,
        baseX: 38 - i * 13,
        width,
        height,
        depth,
        phase: i * 0.62 + rng() * 0.2,
        isHead,
      };
      this.group.add(bodyGroup);
      this.segments.push(bodyGroup);
    }

    // Faint waterline wake that catches a little light.
    const wakeGeo = new THREE.PlaneGeometry(110, 26, 1, 1);
    wakeGeo.rotateX(-Math.PI / 2);
    const wakeMat = new THREE.MeshBasicMaterial({
      color: '#1b3a3c',
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.wake = new THREE.Mesh(wakeGeo, wakeMat);
    this.wake.position.y = 0.18;
    this.rotY = 0;
    this.group.add(this.wake);
  }

  setMode(mode) {
    const target = MODES[mode] || MODES.hidden;
    if (this.mode !== mode) {
      // Enter the shot already in the neighbourhood, then drift in.
      if (target.visible && !this.group.visible) {
        this.group.position.z = target.z + 45;
        this.group.position.x = target.x - 13;
      }
      this.mode = mode;
    }
    this.target = target;
    this.group.visible = target.visible;
  }

  update(dt, { flash = 0, camera = null } = {}) {
    this.time += dt;
    const t = this.time;
    const target = this.target;
    this.surface = damp(this.surface, target.surface, 0.5, dt);
    this.flashLit = damp(this.flashLit, flash, 6, dt);
    this.group.position.z = damp(this.group.position.z, target.z, 0.55, dt);
    this.group.position.x = damp(this.group.position.x, target.x, 0.18, dt);
    this.group.position.y = 0;
    const scale = damp(this.group.scale.x, target.scale, 0.4, dt);
    this.group.scale.setScalar(scale);
    this.rotY = damp(this.rotY, target.rotY || 0, 0.32, dt);

    const undulate = t * target.speed;
    const swell = 0.6 + Math.sin(t * 0.27) * 0.16;

    for (const seg of this.segments) {
      const u = seg.userData;
      const i = u.index;
      const phase = undulate + u.phase;
      const lateral = Math.sin(phase * 1.25) * (7.5 + i * 0.6);
      const headLift = u.isHead ? this.surface * (target.headRise || 0) : 0;
      const riding = this.surface * (u.isHead ? 5.1 : 3.5 + Math.sin(phase * 1.7) * 1.8 * this.surface);
      const y = (u.height * 0.08 - (u.isHead ? 0.2 : 1.6)) + riding + headLift + Math.sin(phase * 1.3) * 0.8;
      seg.position.set(u.baseX, y * swell, lateral);
      seg.rotation.z = Math.sin(phase * 1.25 + 0.7) * 0.09;
      seg.rotation.y = Math.cos(phase * 1.25) * 0.16;
      seg.rotation.x = Math.sin(phase * 0.8) * 0.05;
      const lift = 0.72 + this.surface * 0.38 + Math.sin(phase * 1.7) * 0.04;
      seg.scale.set(1, lift, 1);
    }

    // The creature is now meant to be almost entirely submerged and unlit.
    // Keep the objects for debug, but no eye/bio glow and only the faintest wake.
    for (let i = 0; i < this.eyes.length; i++) {
      this.eyes[i].material.opacity = 0;
      this.eyes[i].scale.set(4.4, 1.8, 1);
    }
    for (const spot of this.bioSprites) {
      spot.sprite.material.opacity = 0;
    }

    this.wake.position.z = this.segments[4].position.z;
    this.wake.position.x = this.segments[4].position.x;
    this.wake.material.opacity = 0.018 + this.surface * 0.025;

    if (camera) {
      // Slight facing correction: the head turns its face toward the island.
      this.group.rotation.y = this.rotY + Math.sin(t * 0.07) * 0.03;
    }
  }

  hide() {
    this.group.visible = false;
    this.target = MODES.hidden;
    this.mode = 'hidden';
  }
}
