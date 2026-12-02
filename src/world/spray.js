// Wind-torn spray and salt haze around the rocks at the waterline. Deliberately
// sparse and dim: it should read at the edge of vision, not as a particle show.

import * as THREE from 'three';
import { mulberry32, randRange, TAU } from '../util/math.js';

const vertexShader = /* glsl */ `
  precision highp float;
  attribute vec3 aBase;
  attribute vec2 aSeed;
  uniform float uTime;
  uniform float uStorm;
  uniform float uFlash;
  uniform float uPointScale;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    float cycle = fract(uTime * (0.24 + aSeed.x * 0.34) + aSeed.y * 7.13);
    vec3 p = aBase;
    p.y += cycle * (1.8 + aSeed.x * 4.2) * (0.25 + uStorm * 0.9);
    p.x += sin(cycle * 6.283 + aSeed.y * 9.0) * (0.5 + uStorm * 1.5) * cycle;
    p.z += cos(cycle * 5.1 + aSeed.x * 12.0) * (0.4 + uStorm * 1.2) * cycle;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = (0.03 + cycle * 0.16) * uPointScale / max(1.0, -mv.z);
    vAlpha = smoothstep(0.0, 0.09, cycle) * (1.0 - smoothstep(0.58, 1.0, cycle)) *
      (0.06 + uStorm * 0.19) * (0.35 + aSeed.x * 0.65);
    vColor = mix(vec3(0.38, 0.46, 0.48), vec3(0.62, 0.76, 0.79), uStorm) +
      uFlash * vec3(0.42, 0.5, 0.58);
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d = length(p);
    float a = smoothstep(1.0, 0.1, d) * vAlpha;
    if (a < 0.002) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

export class SeaSpray {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'sea-spray';
    scene.add(this.group);

    const rng = mulberry32(606);
    const count = 1550;
    const base = new Float32Array(count * 3);
    const seed = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const a = rng() * TAU;
      // Inner waterline spray (r 11..19 m) + soft mid-ground reef salt mist (r 22..56 m)
      const isMidMist = i >= 1200;
      const r = isMidMist ? randRange(rng, 22, 58) : randRange(rng, 11, 19);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      base[i * 3] = x;
      base[i * 3 + 1] = isMidMist ? randRange(rng, 0.3, 2.4) : randRange(rng, 0.1, 1.3);
      base[i * 3 + 2] = z;
      seed[i * 2] = rng();
      seed[i * 2 + 1] = rng();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(base, 3));
    geo.setAttribute('aBase', new THREE.BufferAttribute(base, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 2));

    this.uniforms = {
      uTime: { value: 0 },
      uStorm: { value: 0.8 },
      uFlash: { value: 0 },
      uPointScale: { value: 700 },
    };
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.points = new THREE.Points(geo, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.group.add(this.points);
  }

  update(dt, { camera, flash = 0, storm = 0.8, pointScale = 700 } = {}) {
    this.uniforms.uTime.value += dt;
    this.uniforms.uFlash.value = flash;
    this.uniforms.uStorm.value += (storm - this.uniforms.uStorm.value) * Math.min(1, dt * 0.7);
    this.uniforms.uPointScale.value = pointScale;
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
