// Lightning: timed multi-pulse flashes, feedback to the sky/sea/post, and
// hand-built jagged bolts that live for a fraction of a second.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, randRange, chance } from '../util/math.js';

export class StormLightning {
  constructor(scene, { onStrike = null } = {}) {
    this.scene = scene;
    this.onStrike = onStrike;
    this.group = new THREE.Group();
    this.group.name = 'lightning';
    scene.add(this.group);

    this.flash = 0;
    this.sequence = [];
    this.elapsed = 0;
    this.timer = 5.5;
    this.frequency = 0.65;
    this.auto = true;
    this.bolts = [];
    this.rng = mulberry32(913);
  }

  setFrequency(freq) {
    this.frequency = Math.max(0.01, freq);
  }

  setAuto(enabled) {
    this.auto = !!enabled;
    if (this.auto) this.timer = Math.min(this.timer, (2.2 + Math.random() * 3.8) / Math.max(0.2, this.frequency));
  }

  /** Call for a designed, dramatic strike. */
  strike(strength = 1, { distance = 0.7, pan = 0, bolt = true } = {}) {
    this.elapsed = 0;
    this.sequence = [
      { at: 0, amp: 1.0 },
      { at: 0.055, amp: 0.35 },
      { at: 0.13, amp: 0.68 },
    ];
    this.flash = Math.max(this.flash, 0.72 * strength);
    const rng = this.rng;
    if (bolt && chance(rng, 0.8)) this.#spawnBolt(strength);
    if (this.onStrike) {
      const delay = 0.28 + (1 - distance) * 1.9 + rng() * 0.45;
      this.onStrike({ strength, delay, pan });
    }
  }

  #spawnBolt(strength) {
    const rng = this.rng;
    const towardFront = chance(rng, 0.9);
    const z = towardFront ? randRange(rng, 90, 235) : randRange(rng, -210, -95);
    const x = randRange(rng, -85, 85);
    const top = randRange(rng, 92, 160);
    const bottom = randRange(rng, 5, 28);
    const segments = 19;

    // The main channel: deliberately unsmoothed polylines, like a stepped
    // leader. Smooth curves read as a cartoon snake; hard elbows read as
    // lightning. Always strictly descending so it never loops back on itself.
    const mainPts = [new THREE.Vector3(x, top, z)];
    let px = x;
    let py = top;
    let pz = z;
    const sway = randRange(rng, -16, 16);
    const stepDrop = (top - bottom) / segments;
    for (let i = 1; i <= segments; i++) {
      const t = i / segments;
      px += randRange(rng, -4.4, 4.4) + sway * (1 - t) * 0.045;
      py = Math.min(py - stepDrop * 0.45, top + (bottom - top) * t + randRange(rng, -1.2, 1.2));
      pz += randRange(rng, -2.0, 2.0);
      mainPts.push(new THREE.Vector3(px, py, pz));
    }

    // Downward-and-outward leader forks (real cloud-to-ground branches always
    // cascade toward the sea and fan away from the main channel).
    const branches = [];
    let lastSide = chance(rng, 0.5) ? 1 : -1;
    for (let i = 2; i < segments - 3; i++) {
      if (!chance(rng, 0.34)) continue;
      const origin = mainPts[i].clone();
      const pts = [origin];
      let bx = origin.x;
      let by = origin.y;
      let bz = origin.z;
      const side = -lastSide;
      lastSide = side;
      const steps = Math.floor(randRange(rng, 3, 6));
      for (let s = 0; s < steps; s++) {
        bx += side * randRange(rng, 2.8, 8.8) + randRange(rng, -1.6, 1.6);
        by -= randRange(rng, 4.8, 11.5);
        bz += randRange(rng, -2.4, 2.4);
        pts.push(new THREE.Vector3(bx, by, bz));
        if (by < bottom - 4) break;
      }
      branches.push({ pts, scale: 0.52 });
      // Occasional delicate secondary twig off the branch
      if (pts.length >= 3 && chance(rng, 0.45)) {
        const subOrigin = pts[1].clone();
        const subPts = [subOrigin];
        let sx = subOrigin.x;
        let sy = subOrigin.y;
        let sz = subOrigin.z;
        const subSide = chance(rng, 0.65) ? side : -side;
        for (let s = 0; s < 2; s++) {
          sx += subSide * randRange(rng, 2.2, 6.2);
          sy -= randRange(rng, 3.8, 8.2);
          sz += randRange(rng, -1.6, 1.6);
          subPts.push(new THREE.Vector3(sx, sy, sz));
        }
        branches.push({ pts: subPts, scale: 0.3 });
      }
    }

    const distance = Math.hypot(x, z);
    const coreRadius = Math.max(0.11, Math.min(0.32, distance * 0.0014));
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    const dir = new THREE.Vector3();
    const coreGeos = [];
    const glowGeos = [];

    const addChannel = (pts, scale = 1) => {
      const n = Math.max(1, pts.length - 1);
      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        dir.subVectors(b, a);
        const len = dir.length();
        if (len < 0.001) continue;
        // Gentle taper toward branch tips for organic atmospheric realism
        const taperA = 1.0 - (i / n) * (scale < 1 ? 0.55 : 0.25);
        const taperB = 1.0 - ((i + 1) / n) * (scale < 1 ? 0.55 : 0.25);
        q.setFromUnitVectors(up, dir.clone().normalize());
        for (const [array, mult] of [[coreGeos, 1], [glowGeos, 4.0]]) {
          const g = new THREE.CylinderGeometry(
            coreRadius * scale * mult * taperB,
            coreRadius * scale * mult * taperA,
            len * 1.06,
            4,
            1,
            true
          );
          g.applyQuaternion(q);
          g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
          array.push(g);
        }
      }
    };
    addChannel(mainPts, 1);
    for (const branch of branches) addChannel(branch.pts, branch.scale);

    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setHSL(0.585 + rng() * 0.03, 0.24, 0.94),
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setHSL(0.585, 0.55, 0.62),
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });

    const group = new THREE.Group();
    const coreGeo = mergeGeometries(coreGeos, false);
    coreGeos.forEach((g) => g.dispose());
    const glowGeo = mergeGeometries(glowGeos, false);
    glowGeos.forEach((g) => g.dispose());
    const core = new THREE.Mesh(coreGeo, coreMat);
    const glow = new THREE.Mesh(glowGeo, glowMat);
    core.frustumCulled = false;
    glow.frustumCulled = false;
    group.add(glow, core);
    group.renderOrder = 11;
    this.group.add(group);
    this.bolts.push({
      object: group,
      materials: [coreMat, glowMat],
      coreOpacity: 0.96,
      glowOpacity: 0.16,
      life: 0.52 + rng() * 0.38,
      maxLife: 0.9,
      strength,
    });
  }

  update(dt, { auto = this.auto, flashFromScene = 0 } = {}) {
    this.auto = auto;
    this.elapsed += dt;

    // Multi-pulse lightning envelope.
    for (const step of this.sequence) {
      if (step.at >= 0 && this.elapsed >= step.at) {
        if (!step.fired) {
          step.fired = true;
          this.flash = Math.max(this.flash, step.amp * 0.92);
        }
      }
    }
    this.flash = Math.max(0, this.flash - dt * 4.2);
    this.flash = Math.max(this.flash, flashFromScene);

    if (this.auto) {
      this.timer -= dt;
      if (this.timer <= 0) {
        const rng = this.rng;
        this.timer = randRange(rng, 7.0, 20.0) / Math.max(0.05, this.frequency);
        const strength = randRange(rng, 0.42, 1.0) * (this.frequency > 1 ? 1.0 : 0.85);
        this.strike(strength, {
          distance: randRange(rng, 0.35, 1.0),
          pan: randRange(rng, -0.7, 0.7),
          bolt: strength > 0.48,
        });
      }
    }

    // Fade and retire bolt geometry.
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      const t = Math.max(0, b.life);
      const flicker = 0.65 + 0.35 * Math.sin((b.maxLife - b.life) * 95);
      const gain = Math.min(1, t * 2.4) * flicker * b.strength;
      b.materials[0].opacity = b.coreOpacity * gain;
      b.materials[1].opacity = b.glowOpacity * gain;
      b.object.visible = t > 0.03;
      if (b.life <= 0) {
        this.group.remove(b.object);
        b.object.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
        });
        for (const mat of b.materials) mat.dispose();
        this.bolts.splice(i, 1);
      }
    }
    return this.flash;
  }

  /** Convenience for scripts: queue a strike in N seconds. */
  after(seconds, strength = 1, options = {}) {
    setTimeout(() => this.strike(strength, options), seconds * 1000);
  }

  dispose() {
    for (const b of this.bolts) {
      b.object.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
      for (const mat of b.materials) mat.dispose();
    }
    this.bolts.length = 0;
  }
}
