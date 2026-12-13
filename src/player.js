// First-person body: walking, looking, sitting under the umbrella, collisions
// with the cabin, a little wind sway, and a camera shake you can taste.

import * as THREE from 'three';
import { WALK_BOUNDS, WALK_AREAS, surfaceAt, COLLIDERS, DECK, PORCH, CABIN_LIFT, WORLD_EYE_Y } from './world/layout.js';
import { clamp, damp, lerpAngle, lookAngles, valueNoise2, TAU } from './util/math.js';

export class Player {
  constructor(camera, domElement) {
    this.camera = camera;
    this.dom = domElement;
    this.enabled = false;
    this.seated = false;
    this.position = new THREE.Vector3(-2.0, WORLD_EYE_Y, 1.1);
    this.standingEyeY = WORLD_EYE_Y;
    this.seatedEyeY = PORCH.seatEye.y + CABIN_LIFT;
    this.eyeY = this.standingEyeY;
    this.yaw = Math.PI;
    this.pitch = 0;
    this.velocity = new THREE.Vector2();
    this.keys = new Set();
    this.bobPhase = 0;
    this.trauma = 0;
    this.walkTime = 0;
    this.fov = camera.fov;
    this.targetFov = camera.fov;
    this.radius = 0.27;
    this.pointerLocked = false;
    this.dragging = false;
    this.mouseLookPaused = false;
    this.lastPointer = { x: 0, y: 0 };
    this.time = 0;
    this.wind = 0.65;
    this.lookSensitivity = 0.0021;
    this.touchSensitivity = 0.0034;
    this.standSpot = new THREE.Vector3(1.82, this.standingEyeY, 4.82);
    this.bridgeAmount = 0;
    this.bridgeLift = 0;
    this.bridgeRoll = 0;
    this.bridgeTarget = { amount: 0, lift: 0, roll: 0 };
    this.jumpOffset = 0;
    this.jumpVel = 0;
    this.jumpQueued = false;
    this.justLanded = false;
    this.landingStrength = 0;
    this.crouching = false;
    this.crouchAmount = 0;
    this.externalReturn = null;
    this.standHeight = 1.64;
    this.groundY = WORLD_EYE_Y - this.standHeight;

    this.#bindEvents();
  }

  #bindEvents() {
    addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      const k = e.key.toLowerCase();
      if (k === ' ' || e.code === 'Space') {
        this.jumpQueued = true;
        e.preventDefault();
        return;
      }
      if (k === 'c') {
        this.crouchToggled = !this.crouchToggled;
        this.crouching = this.crouchToggled;
        e.preventDefault();
        return;
      }
      if (e.code === 'ControlLeft' || e.code === 'ControlRight') {
        this.crouching = true;
        e.preventDefault();
        return;
      }
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) {
        this.keys.add(k);
        if (k.startsWith('arrow')) e.preventDefault();
      }
    });
    addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      if (e.code === 'ControlLeft' || e.code === 'ControlRight') this.crouching = !!this.crouchToggled;
      this.keys.delete(k);
    });
    addEventListener('blur', () => {
      this.keys.clear();
      this.crouching = false;
      this.crouchToggled = false;
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.dom;
      if (this.pointerLocked) this.dragging = false;
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.enabled || this.mouseLookPaused) return;
      if (this.pointerLocked) {
        this.yaw -= e.movementX * this.lookSensitivity;
        this.pitch -= e.movementY * this.lookSensitivity;
        this.pitch = clamp(this.pitch, -1.28, 1.28);
      } else if (this.dragging) {
        const dx = e.clientX - this.lastPointer.x;
        const dy = e.clientY - this.lastPointer.y;
        this.yaw -= dx * this.touchSensitivity;
        this.pitch -= dy * this.touchSensitivity;
        this.pitch = clamp(this.pitch, -1.28, 1.28);
        this.lastPointer = { x: e.clientX, y: e.clientY };
      }
    });

    this.dom.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      if (this.mouseLookPaused) return;
      this.dragging = true;
      this.dom.setPointerCapture?.(e.pointerId);
      if (e.pointerType !== 'touch' && !this.pointerLocked && this.dom.requestPointerLock) {
        try {
          this.dom.requestPointerLock();
        } catch (_) {
          /* drag fallback */
        }
      }
    });
    this.dom.addEventListener('pointerup', (e) => {
      this.dragging = false;
      this.dom.releasePointerCapture?.(e.pointerId);
    });
    this.dom.addEventListener('pointercancel', () => {
      this.dragging = false;
    });
    this.dom.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  requestLock() {
    if (this.mouseLookPaused) return;
    if (!this.dom.requestPointerLock) return;
    try {
      const promise = this.dom.requestPointerLock();
      if (promise && promise.catch) promise.catch(() => {});
    } catch (_) {
      /* user can still drag to look */
    }
  }

  releaseLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Alt-held UI mode: keep WASD alive but freeze mouse look and free the cursor. */
  setMouseLookPaused(paused) {
    this.mouseLookPaused = !!paused;
    if (this.mouseLookPaused) {
      this.dragging = false;
      this.keys.clear();
      this.crouching = false;
    }
  }

  lookAt(target) {
    const angles = lookAngles(this.position, target);
    this.yaw = angles.yaw;
    this.pitch = angles.pitch;
  }

  setPose({ position, look, fov }) {
    if (position) {
      this.position.set(position[0], position[1], position[2]);
      this.standingEyeY = position[1];
      this.eyeY = position[1];
    }
    if (look) {
      const target = new THREE.Vector3(look[0], look[1], look[2]);
      this.lookAt(target);
    }
    if (fov !== undefined) this.targetFov = fov;
    this.velocity.set(0, 0);
    this.seated = false;
    this.bridgeAmount = 0;
    this.bridgeLift = 0;
    this.bridgeRoll = 0;
    this.jumpOffset = 0;
    this.jumpVel = 0;
    this.crouching = false;
    this.crouchAmount = 0;
    this.externalReturn = null;
    this.groundY = (position ? position[1] : this.standingEyeY) - this.standHeight;
    this.camera.position.copy(this.position);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  setBridgeState(state = { amount: 0, lift: 0, roll: 0 }) {
    this.bridgeTarget = {
      amount: Number.isFinite(state.amount) ? state.amount : 0,
      lift: Number.isFinite(state.lift) ? state.lift : 0,
      roll: Number.isFinite(state.roll) ? state.roll : 0,
    };
  }

  sitAt(eye, yaw, pitch = 0, fov = 70) {
    this.seated = true;
    this.position.set(eye.x, eye.y, eye.z);
    this.seatedEyeY = eye.y;
    this.yaw = yaw;
    this.pitch = pitch;
    this.targetFov = fov;
    this.velocity.set(0, 0);
    this.bridgeAmount = 0;
    this.bridgeLift = 0;
    this.bridgeRoll = 0;
    this.bridgeTarget = { amount: 0, lift: 0, roll: 0 };
    this.jumpOffset = 0;
    this.jumpVel = 0;
    this.jumpQueued = false;
    this.crouching = false;
    this.crouchAmount = 0;
  }

  /** Sit on a rock bench etc., remembering exactly where to stand back up. */
  sitExternal(eye, yaw, pitch = 0, fov = 70) {
    this.externalReturn = {
      x: this.position.x,
      z: this.position.z,
      eyeY: this.position.y,
      groundY: this.groundY,
      yaw: this.yaw,
      pitch: this.pitch,
    };
    this.sitAt(eye, yaw, pitch, fov);
  }

  stand() {
    if (!this.seated) return;
    if (this.externalReturn) {
      const r = this.externalReturn;
      this.externalReturn = null;
      this.seated = false;
      this.position.set(r.x, r.eyeY, r.z);
      this.standingEyeY = r.eyeY;
      this.groundY = r.groundY;
      this.eyeY = r.eyeY;
      this.yaw = r.yaw;
      this.pitch = r.pitch;
      this.bridgeAmount = 0;
      this.bridgeLift = 0;
      this.bridgeRoll = 0;
      this.jumpOffset = 0;
      this.jumpVel = 0;
      this.crouching = false;
      this.crouchAmount = 0;
      return;
    }
    this.seated = false;
    this.position.set(this.standSpot.x, this.standingEyeY, this.standSpot.z);
    this.eyeY = this.standingEyeY;
    this.yaw = Math.PI;
    this.pitch = -0.04;
    this.bridgeAmount = 0;
    this.bridgeLift = 0;
    this.bridgeRoll = 0;
    this.jumpOffset = 0;
    this.jumpVel = 0;
    this.crouching = false;
    this.crouchAmount = 0;
  }

  addShake(amount = 0.4) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  setWind(wind) {
    this.wind = wind;
  }

  setRaftLift(dy = 0) {
    this.raftLift = Number.isFinite(dy) ? dy : 0;
  }

  setRaftMotion({ lift = 0, roll = 0, pitch = 0 } = {}) {
    this.raftLift = Number.isFinite(lift) ? lift : 0;
    this.raftRoll = Number.isFinite(roll) ? roll : 0;
    this.raftPitch = Number.isFinite(pitch) ? pitch : 0;
  }

  #collides(x, z) {
    const r = this.radius;
    const feet = this.groundY + Math.max(0, this.jumpOffset);
    const head = feet + 1.68 - this.crouchAmount * 0.4;
    for (const c of COLLIDERS) {
      if (x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r) {
        if (Number.isFinite(c.minY) && head < c.minY) continue;
        if (Number.isFinite(c.maxY) && feet > c.maxY) continue;
        return true;
      }
    }
    return false;
  }

  #walkable(x, z) {
    return !!surfaceAt(x, z, this.groundY);
  }

  update(dt, { time = 0, storm = 0.7 } = {}) {
    this.time = time;
    if (!this.enabled) {
      this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      return;
    }

    let moveX = 0;
    let moveZ = 0;
    let speed = 0;
    // Allow seamless walking & crouching directly from a seated position (e.g. inside the boat!)
    // when the player presses WASD or C (crouch), smoothly releasing the seat right in place.
    const wantsMove =
      this.keys.has('w') ||
      this.keys.has('s') ||
      this.keys.has('a') ||
      this.keys.has('d') ||
      this.keys.has('arrowup') ||
      this.keys.has('arrowdown') ||
      this.keys.has('arrowleft') ||
      this.keys.has('arrowright');
    if (this.seated && (wantsMove || this.crouching)) {
      const hereSurf = surfaceAt(this.position.x, this.position.z, this.groundY);
      if (hereSurf) {
        const keepCrouch = this.crouching;
        this.seated = false;
        this.externalReturn = null;
        this.groundY = hereSurf.y;
        this.standingEyeY = hereSurf.y + this.standHeight;
        this.eyeY = this.camera.position.y;
        if (keepCrouch) {
          this.crouching = true;
          this.crouchAmount = 0.85;
        }
      }
    }
    if (!this.seated) {
      const forward = (this.keys.has('w') || this.keys.has('arrowup') ? 1 : 0) - (this.keys.has('s') || this.keys.has('arrowdown') ? 1 : 0);
      const strafe = (this.keys.has('d') || this.keys.has('arrowright') ? 1 : 0) - (this.keys.has('a') || this.keys.has('arrowleft') ? 1 : 0);
      const run = this.keys.has('shift') ? 1.75 : 1.0;
      if (forward || strafe) {
        const fx = -Math.sin(this.yaw);
        const fz = -Math.cos(this.yaw);
        const rx = Math.cos(this.yaw);
        const rz = -Math.sin(this.yaw);
        moveX = fx * forward + rx * strafe;
        moveZ = fz * forward + rz * strafe;
        const len = Math.hypot(moveX, moveZ) || 1;
        moveX /= len;
        moveZ /= len;
        const crouchFactor = 1 - 0.42 * this.crouchAmount;
        speed = 1.65 * run * crouchFactor;
      }
    }

    const accel = speed > 0 ? 10 : 13;
    this.velocity.x = damp(this.velocity.x, moveX * speed, accel, dt);
    this.velocity.y = damp(this.velocity.y, moveZ * speed, accel, dt);

    if (!this.seated && (Math.abs(this.velocity.x) > 0.001 || Math.abs(this.velocity.y) > 0.001)) {
      const nx = this.position.x + this.velocity.x * dt;
      const nz = this.position.z + this.velocity.y * dt;
      let x = this.position.x;
      let z = this.position.z;
      const sx = surfaceAt(nx, z, this.groundY);
      if (!this.#collides(nx, z) && sx && Math.abs(sx.y - this.groundY) <= 0.76) x = nx;
      const sz = surfaceAt(x, nz, this.groundY);
      if (!this.#collides(x, nz) && sz && Math.abs(sz.y - this.groundY) <= 0.76) z = nz;
      this.position.x = x;
      this.position.z = z;
    }

    // Follow ramps and terraces. On the flat deck this is a no-op; on the rock
    // stairs it lets the eye height rise with the walking surface.
    if (!this.seated) {
      const surf = surfaceAt(this.position.x, this.position.z, this.groundY);
      if (surf) {
        this.groundY = damp(this.groundY, surf.y, 12, dt);
        this.standingEyeY = this.groundY + this.standHeight;
      }
    }

    // The rope bridge moves under wind; apply its sampled lift and roll with a
    // little body lag so crossing it feels like walking on something alive.
    const bt = this.bridgeTarget;
    const bRate = bt.amount > this.bridgeAmount ? 3.4 : 2.2;
    this.bridgeAmount = damp(this.bridgeAmount, bt.amount, bRate, dt);
    this.bridgeLift = damp(this.bridgeLift, bt.lift, 4.5, dt);
    this.bridgeRoll = damp(this.bridgeRoll, bt.roll, 3.2, dt);

    // Jump / gravity / crouch. Horizontal movement is still clamped to the
    // walkable union, so the air wall around the deck and bridge cannot be
    // jumped through into the sea.
    this.crouchAmount = damp(this.crouchAmount, this.crouching && !this.seated ? 1 : 0, 10, dt);
    this.justLanded = false;
    if (this.jumpQueued) {
      if (this.jumpOffset <= 0.002 && !this.seated) {
        this.jumpVel = 3.15;
        this.jumpOffset = 0.002;
      }
      this.jumpQueued = false;
    }
    if (this.jumpOffset > 0 || this.jumpVel !== 0) {
      this.jumpVel -= 9.5 * dt;
      this.jumpOffset += this.jumpVel * dt;
      if (this.jumpOffset <= 0) {
        this.landingStrength = clamp(Math.abs(this.jumpVel) / 5, 0.15, 1);
        this.jumpOffset = 0;
        this.jumpVel = 0;
        this.justLanded = true;
      }
    }
    const crouchDrop = this.crouchAmount * 0.62;

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.y);
    this.bobPhase += horizSpeed * dt * 7.4;
    const walking = clamp(horizSpeed / 2.2, 0, 1) * (1 - this.crouchAmount * 0.5);
    const bob = Math.sin(this.bobPhase) * 0.025 * walking;
    const sway = Math.cos(this.bobPhase * 0.5) * 0.012 * walking;
    const breathe = Math.sin(time * 1.05) * 0.006;

    this.eyeY = damp(this.eyeY, this.seated ? this.seatedEyeY : this.standingEyeY, 6, dt);

    // Camera trauma from thunder: quick, noisy decay.
    this.trauma = Math.max(0, this.trauma - dt * 1.55);
    const shake = this.trauma * this.trauma;
    const t = time * 11;
    const shakeX = (valueNoise2(t, 1.3) - 0.5) * 0.085 * shake;
    const shakeY = (valueNoise2(t + 9, 4.2) - 0.5) * 0.075 * shake;
    const shakeZ = (valueNoise2(t + 2, 7.2) - 0.5) * 0.05 * shake;
    const shakeRoll = (valueNoise2(t + 4, 2.1) - 0.5) * 0.016 * shake;
    const shakePitch = (valueNoise2(t + 16, 3.3) - 0.5) * 0.014 * shake;

    const windSway = storm * (this.seated ? 0.0018 : 0.0011);
    const roll =
      Math.sin(time * 0.71 + 1.3) * windSway +
      shakeRoll +
      this.bridgeRoll * this.bridgeAmount +
      (this.raftRoll || 0);
    const idleX = Math.sin(time * 0.53) * 0.006 + sway;
    const idleY = breathe + bob;

    this.camera.position.set(
      this.position.x + idleX + shakeX,
      this.eyeY + idleY + shakeY + this.bridgeLift * this.bridgeAmount + (this.raftLift || 0) + this.jumpOffset - crouchDrop,
      this.position.z + shakeZ
    );
    this.camera.rotation.set(
      this.pitch + shakePitch + Math.sin(time * 0.63) * 0.0007 + (this.raftPitch || 0),
      this.yaw,
      roll,
      'YXZ'
    );

    if (this.targetFov !== this.fov) {
      this.fov = damp(this.fov, this.targetFov, 2.0, dt);
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  distanceTo(x, z) {
    return Math.hypot(this.camera.position.x - x, this.camera.position.z - z);
  }
}
