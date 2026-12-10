// Shared materials + tiny geometry-batching helpers.
// Everything in the cabin is made from boxes and cylinders merged per material
// so the dense timber detail stays cheap to draw.
//
// Two things make the weathered look work:
//  1. Geometry UVs are re-mapped to *world metres* here (in attachColor), so one
//     wood texture covers every plank, post and shingle at the same texel
//     density. Grain always runs along the longest side of a piece, which is
//     what a carpenter would give you.
//  2. Materials carry a colour map, a bump map and a wet/dry roughness map, so
//     lantern light breaks on grain, splits and puddles instead of sliding over
//     flat plastic.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getTextures, tiled } from '../util/textures.js';
import { loadCc0RockMaps } from '../util/cc0-textures.js';
import { PORCH } from './layout.js';

const tmpEuler = new THREE.Euler();
const tmpMatrix = new THREE.Matrix4();
const tmpColor = new THREE.Color();

// Shared holder for the asynchronously decoded CC0 rock maps (see
// util/cc0-textures.js). Until they arrive every rock material samples the
// procedural fallbacks, so there is never a missing-texture frame.
const photoRock = { maps: null, sinks: [] };

function subscribePhotoRock(uniforms) {
  photoRock.sinks.push({ uniforms });
  if (photoRock.maps) applyPhotoRock(uniforms);
}

function applyPhotoRock(uniforms) {
  const maps = photoRock.maps;
  if (!maps) return;
  uniforms.uRockColor.value = maps.diffuse;
  uniforms.uRockRough.value = maps.rough;
  uniforms.uRockAO.value = maps.ao;
  uniforms.uRockHeight.value = maps.height;
}

loadCc0RockMaps((maps) => {
  if (!maps) {
    console.warn('[materials] CC0 rock maps unavailable, keeping procedural stone.');
    return;
  }
  photoRock.maps = maps;
  for (const sink of photoRock.sinks) applyPhotoRock(sink.uniforms);
});


// One wood texture tile spans 2.5 m of board. The texture repeats per metre of
// UV, so every material uses this same pitch for a consistent grain size.
const WOOD_PITCH = 0.4;

/**
 * Give a freshly made primitive world-scale UVs (in metres).
 * Grayscale detail maps are indexed by these UVs with a per-material repeat, so
 * this keeps texel density constant across 9 m planks and 5 cm slats alike.
 */
function remapUvToMeters(geometry) {
  if (geometry.userData.worldUv) return;
  geometry.userData.worldUv = true;
  const uv = geometry.getAttribute('uv');
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  if (!uv || !position) return;
  const params = geometry.parameters || {};

  if (geometry.type === 'BoxGeometry') {
    const w = params.width ?? 1;
    const h = params.height ?? 1;
    const d = params.depth ?? 1;
    for (let i = 0; i < uv.count; i++) {
      const nx = normal ? Math.abs(normal.getX(i)) : 0;
      const ny = normal ? Math.abs(normal.getY(i)) : 1;
      const nz = normal ? Math.abs(normal.getZ(i)) : 0;
      let u;
      let v;
      if (nx >= ny && nx >= nz) {
        // ±X face: plane (y, z)
        if (d >= h) {
          u = position.getZ(i);
          v = position.getY(i);
        } else {
          u = position.getY(i);
          v = position.getZ(i);
        }
      } else if (ny >= nx && ny >= nz) {
        // ±Y face: plane (x, z)
        if (d >= w) {
          u = position.getZ(i);
          v = position.getX(i);
        } else {
          u = position.getX(i);
          v = position.getZ(i);
        }
      } else {
        // ±Z face: plane (x, y)
        if (w >= h) {
          u = position.getX(i);
          v = position.getY(i);
        } else {
          u = position.getY(i);
          v = position.getX(i);
        }
      }
      uv.setXY(i, u, v);
    }
    uv.needsUpdate = true;
    return;
  }

  if (geometry.type === 'CylinderGeometry' || geometry.type === 'ConeGeometry') {
    const height = params.height ?? 1;
    const rTop = params.radiusTop ?? params.radius ?? 0.5;
    const rBottom = params.radiusBottom ?? params.radius ?? 0.5;
    const circumference = Math.PI * (rTop + rBottom);
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      if (normal && Math.abs(normal.getY(i)) > 0.9) {
        // End caps: planar projection so the grain does not spiral.
        uv.setXY(i, position.getX(i), position.getZ(i));
      } else {
        // u runs along the shaft (grain along the pole), v around it.
        uv.setXY(i, (v - 0.5) * height, u * circumference);
      }
    }
    uv.needsUpdate = true;
    return;
  }

  if (geometry.type === 'TorusGeometry') {
    const radius = params.radius ?? 0.5;
    const tube = params.tube ?? 0.2;
    const major = Math.PI * 2 * radius;
    const minor = Math.PI * 2 * tube;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      uv.setXY(i, v * major, u * minor);
    }
    uv.needsUpdate = true;
  }
}

function attachColor(geometry, hex, variation = 0) {
  const color = tmpColor.set(hex);
  if (variation) {
    const f = 1 + (Math.random() * 2 - 1) * variation;
    color.multiplyScalar(f);
  }
  const count = geometry.getAttribute('position').count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = color.r;
    arr[i * 3 + 1] = color.g;
    arr[i * 3 + 2] = color.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  remapUvToMeters(geometry);
  return geometry;
}

/** Create a transformed box geometry ready to be merged. */
export function box(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0, color = '#ffffff', variation = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  attachColor(g, color, variation);
  if (rx || ry || rz) {
    tmpEuler.set(rx, ry, rz, 'YXZ');
    g.applyMatrix4(tmpMatrix.makeRotationFromEuler(tmpEuler));
  }
  g.translate(x, y, z);
  return g;
}

/** Create a transformed cylinder geometry ready to be merged. */
export function cylinder(rt, rb, h, segments, x, y, z, rx = 0, ry = 0, rz = 0, color = '#ffffff', variation = 0, openEnded = false) {
  const g = new THREE.CylinderGeometry(rt, rb, h, segments, 1, openEnded);
  attachColor(g, color, variation);
  if (rx || ry || rz) {
    tmpEuler.set(rx, ry, rz, 'YXZ');
    g.applyMatrix4(tmpMatrix.makeRotationFromEuler(tmpEuler));
  }
  g.translate(x, y, z);
  return g;
}

export function merge(geometries) {
  const list = geometries.filter(Boolean);
  if (!list.length) return null;
  const merged = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  return merged;
}

export function meshFrom(geometries, material, { cast = true, receive = true, name = '' } = {}) {
  const geometry = Array.isArray(geometries) ? merge(geometries) : geometries;
  if (!geometry) return null;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  if (name) mesh.name = name;
  return mesh;
}

/** A bag that groups loose geometries by material name, then merges them. */
export class GeometryBag {
  constructor() {
    this.groups = new Map();
  }
  add(materialName, geometry) {
    if (!geometry) return;
    // Every merged geometry must share the same attribute layout. Some
    // primitives are added raw (torus handles, etc.); give them a color so they
    // can join the vertex-coloured timber batches.
    if (!geometry.getAttribute('color')) attachColor(geometry, '#ffffff', 0);
    if (!this.groups.has(materialName)) this.groups.set(materialName, []);
    this.groups.get(materialName).push(geometry);
  }
  build(materials, parent, { cast = true, receive = true } = {}) {
    for (const [name, list] of this.groups) {
      const material = materials[name];
      if (!material) continue;
      const mesh = meshFrom(list, material, { cast, receive, name: 'merged-' + name });
      if (mesh) parent.add(mesh);
    }
    this.groups.clear();
  }
}

// ---------------------------------------------------------------------------
// Canopy mapping
// ---------------------------------------------------------------------------

/**
 * The umbrella canopy geometry exposes a degenerate UV (both axes encode radius),
 * so a texture looks like a one-dimensional smear. Rebuild the UVs in the shader
 * from the object-space position: u = normalised radius, v = angle. The ten
 * panel seams painted into the fabric map then land on the ten ribs, and the
 * canvas weave actually reads around the canopy.
 *
 * This only affects materials.fabric, which is used by the canopy alone.
 */
function applyCanopyMapping(material, radius) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCanopyRadius = { value: radius };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uCanopyRadius;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        {
          float canopyRad = clamp(length(position.xz) / uCanopyRadius, 0.0, 1.0);
          float canopyAng = atan(position.z, position.x) * 0.15915494309189535 + 0.5;
          vec2 canopyUv = vec2(canopyRad, canopyAng);
          #ifdef USE_MAP
            vMapUv = canopyUv;
          #endif
          #ifdef USE_BUMPMAP
            vBumpMapUv = canopyUv;
          #endif
          #ifdef USE_ROUGHNESSMAP
            vRoughnessMapUv = canopyUv;
          #endif
        }`
      );
  };
  material.customProgramCacheKey = () => 'canopy-cylindrical-uv-1';
}

// ---------------------------------------------------------------------------
// Photoreal boulder stone
// ---------------------------------------------------------------------------

/**
 * Triplanar, world-space stone material for the island rocks and the giant
 * refuge boulder.
 *
 * Why triplanar: the boulder and island are deformed icosahedra with baked
 * geometry and no usable tangent-space UVs. Mapping every stone surface in
 * world space kills UV stretching, pole pinching and the "one obvious tile"
 * look, and lets the embedded CC0 photo maps (util/cc0-textures.js, Poly Haven
 * "coast_sand_rocks_02", CC0) share one texel density across 0.3 m stones and a
 * 12 m sea stack.
 *
 * Layering (so a single stone tile never repeats visibly):
 *   photo colour at 1x                                    6 samples
 *   photo colour at 0.36x, offset + different orientation   (same 3 pairs)
 *   photo AO at very low frequency (macro tonal drift)     3 samples
 *   CC0-normal-derived height + procedural crack detail    6 samples
 *   photo roughness (wet/dry varied specular)              3 samples
 *   procedural moss / lichen masks on up-facing rock       3 samples
 * ...plus a wet splash band that darkens and smooths near the sea.
 */
function createRockMaterial(t, { distant = false } = {}) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    color: '#ffffff',
    roughness: 1,
    metalness: 0,
    envMapIntensity: distant ? 0.25 : 0.45,
  });

  const uniforms = {
    uRockColor: { value: tiled(t.rockMap, 1, 1) },
    uRockRough: { value: tiled(t.rockRough, 1, 1) },
    uRockAO: { value: tiled(t.rockMacro, 1, 1) },
    uRockDetail: { value: tiled(t.rockBump, 1, 1) },
    uRockHeight: { value: tiled(t.rockBump, 1, 1) },
    uRockLichen: { value: tiled(t.rockLichen, 1, 1) },
    // Tiles per metre. Photo detail tile ~6.2 m, second octave ~17 m, lichen
    // clumps ~11 m so the patterns never line up with each other.
    uRockColorScale: { value: distant ? 0.1 : 0.16 },
    uRockColorScale2: { value: distant ? 0.036 : 0.058 },
    uRockDetailScale: { value: distant ? 0.45 : 0.95 },
    uRockMacroScale: { value: 0.022 },
    uRockLichenScale: { value: distant ? 0.05 : 0.09 },
    uRockBump: { value: distant ? 0.022 : 0.042 },
    uRockTint: { value: new THREE.Color('#bfc5bc') },
    uMossTint: { value: new THREE.Color('#58683c') },
    uLichenTint: { value: new THREE.Color('#a8ab96') },
    uWetTint: { value: new THREE.Color('#22302f') },
    uLichenAmount: { value: distant ? 0.3 : 1.0 },
    uWetAmount: { value: distant ? 0.55 : 0.95 },
    uWetTop: { value: -0.6 },
    uWetFade: { value: 3.4 },
    uDetailAmount: { value: distant ? 0.5 : 1.0 },
  };
  material.userData.rockUniforms = uniforms;
  subscribePhotoRock(uniforms);

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNormal;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        {
          vec4 rockWorld = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            rockWorld = instanceMatrix * rockWorld;
            vRockWorldNormal = normalize( mat3( modelMatrix ) * mat3( instanceMatrix ) * objectNormal );
          #else
            vRockWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
          #endif
          vRockWorldPos = ( modelMatrix * rockWorld ).xyz;
        }`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNormal;
        uniform sampler2D uRockColor;
        uniform sampler2D uRockRough;
        uniform sampler2D uRockAO;
        uniform sampler2D uRockDetail;
        uniform sampler2D uRockHeight;
        uniform sampler2D uRockLichen;
        uniform float uRockColorScale;
        uniform float uRockColorScale2;
        uniform float uRockDetailScale;
        uniform float uRockMacroScale;
        uniform float uRockLichenScale;
        uniform float uRockBump;
        uniform vec3 uRockTint;
        uniform vec3 uMossTint;
        uniform vec3 uLichenTint;
        uniform vec3 uWetTint;
        uniform float uLichenAmount;
        uniform float uWetAmount;
        uniform float uWetTop;
        uniform float uWetFade;
        uniform float uDetailAmount;

        float gRockWet = 0.0;
        float gRockMoss = 0.0;
        float gRockCrust = 0.0;
        float gRockDetail = 0.0;
        vec3 gRockN = vec3( 0.0, 1.0, 0.0 );
        vec3 gRockW = vec3( 0.0, 1.0, 0.0 );

        vec3 rockTriWeight( vec3 n ) {
          vec3 w = pow( abs( n ), vec3( 6.0 ) );
          return w / max( w.x + w.y + w.z, 1e-4 );
        }
        vec4 rockTriSample( sampler2D map, vec3 p, vec3 w ) {
          return texture2D( map, p.yz ) * w.x
               + texture2D( map, p.xz ) * w.y
               + texture2D( map, p.xy ) * w.z;
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          gRockN = normalize( vRockWorldNormal );
          gRockW = rockTriWeight( gRockN );
          vec3 rp = vRockWorldPos;

          // Two photo octaves at different scales and offsets: kills the
          // obvious single-tile repeat on the big boulder.
          vec3 colA = rockTriSample( uRockColor, rp * uRockColorScale, gRockW ).rgb;
          vec3 colB = rockTriSample(
            uRockColor,
            rp * uRockColorScale2 + vec3( 7.3, 2.1, 5.7 ),
            gRockW
          ).rgb;
          vec3 rockCol = mix( colA, colB, 0.42 );

          // Very low frequency CC0 AO drives macro tonal drift and crevices.
          float macro = rockTriSample(
            uRockAO,
            rp * uRockMacroScale + vec3( 1.7, 9.1, 4.3 ),
            gRockW
          ).r;
          rockCol *= mix( 0.52, 1.38, macro );

          gRockDetail = rockTriSample( uRockDetail, rp * uRockDetailScale, gRockW ).r;
          rockCol *= mix( 0.78, 1.18, gRockDetail );

          // Lichen + damp moss in the cracks, on upward faces only.
          vec3 lichen = rockTriSample(
            uRockLichen,
            rp * uRockLichenScale + vec3( 3.1, 0.7, 8.9 ),
            gRockW
          ).rgb;
          float up = clamp( gRockN.y, 0.0, 1.0 );
          float mossRaw = smoothstep( 0.3, 0.7, lichen.r ) * smoothstep( 0.0, 0.8, up );
          float crustRaw = smoothstep( 0.38, 0.82, lichen.g ) * smoothstep( 0.15, 0.7, up );
          gRockMoss = clamp( mossRaw * uLichenAmount, 0.0, 1.0 );
          gRockCrust = clamp( crustRaw * uLichenAmount, 0.0, 1.0 );
          rockCol = mix( rockCol, uMossTint * ( 0.7 + 0.6 * gRockDetail ), gRockMoss * 0.85 );
          rockCol = mix( rockCol, uLichenTint * ( 0.8 + 0.35 * lichen.b ), gRockCrust * 0.75 );

          // Wet splash zone near the sea line: soaked, darker, less diffuse.
          float wetBand = 1.0 - smoothstep( uWetTop, uWetTop + uWetFade, rp.y );
          gRockWet = clamp( wetBand * uWetAmount, 0.0, 1.0 );
          rockCol = mix( rockCol, rockCol * uWetTint, gRockWet );

          diffuseColor.rgb *= uRockTint * rockCol;
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        {
          float photoRough = rockTriSample(
            uRockRough,
            vRockWorldPos * uRockColorScale * 1.9,
            gRockW
          ).g;
          // Wet/dry variation: rough dry stone, smoother where water films it.
          float rough = mix( 0.72, 1.08, photoRough );
          rough = mix( rough, 0.97, gRockMoss );       // moss is fuzzy, never gloss
          rough = mix( rough, 0.92, gRockCrust * 0.5 );
          rough = mix( rough, 0.46, gRockWet * 0.72 );  // soaked stone carries sheen without looking like plastic
          roughnessFactor = clamp( rough * ( 0.9 + 0.16 * gRockDetail ), 0.34, 1.0 );
        }`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          // Perturb the smooth interpolated vertex normal gRockN (never the flat
          // per-triangle face normal cross(dPdx, dPdy), which caused blocky
          // faceted shading on the boulder and cave walls).
          vec3 rp = vRockWorldPos;
          float h = rockTriSample( uRockHeight, rp * uRockColorScale * 0.55, gRockW ).r * 0.72;
          h += rockTriSample( uRockDetail, rp * uRockDetailScale * 0.85, gRockW ).r * 0.38 * uDetailAmount;

          vec3 dPdx = dFdx( rp );
          vec3 dPdy = dFdy( rp );
          vec3 R1 = cross( dPdy, gRockN );
          vec3 R2 = cross( gRockN, dPdx );
          float det = dot( dPdx, R1 );
          float absDet = max( abs( det ), 1e-6 );
          vec3 surfGrad = sign( det ) * ( dFdx( h ) * R1 + dFdy( h ) * R2 ) / absDet;
          float gLen = length( surfGrad );
          surfGrad *= min( 1.0, 2.2 / max( gLen, 1e-4 ) );
          vec3 bumped = normalize( gRockN - surfGrad * uRockBump );
          normal = normalize( mat3( viewMatrix ) * bumped );
        }`
      );
  };
  material.customProgramCacheKey = () => (distant ? 'photo-rock-distant-1' : 'photo-rock-1');
  return material;
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------

export function createMaterials() {
  const t = getTextures();
  const common = {
    vertexColors: true,
    envMapIntensity: 0.55,
  };

  // Wood: one texture pitch everywhere, offset so adjacent piece types catch
  // different grain. map/bump/roughness share one tiling per material.
  const wood = (colorKey, roughKey, { ox = 0, oy = 0, rotate = 0, clearcoat = false } = {}) => {
    const bumpKey = colorKey === 'warmMap' ? 'woodBumpWarm' : 'woodBump';
    const maps = {
      map: tiled(t[colorKey], WOOD_PITCH, WOOD_PITCH, rotate, ox, oy),
      bumpMap: tiled(t[bumpKey], WOOD_PITCH, WOOD_PITCH, rotate, ox, oy),
    };
    if (roughKey) {
      const rough = tiled(t[roughKey], WOOD_PITCH, WOOD_PITCH, rotate, ox, oy);
      maps.roughnessMap = rough;
      if (clearcoat) maps.clearcoatRoughnessMap = rough;
    }
    return maps;
  };

  const stone = (colorKey, bumpKey, roughKey, repeat) => {
    const maps = {
      map: tiled(t[colorKey], repeat, repeat),
      bumpMap: tiled(t[bumpKey], repeat, repeat),
    };
    if (roughKey) maps.roughnessMap = tiled(t[roughKey], repeat, repeat);
    return maps;
  };

  const materials = {
    deck: new THREE.MeshPhysicalMaterial({
      ...common,
      ...wood('weatheredMap', 'woodRough', { ox: 0.13, oy: 0.41, clearcoat: true }),
      bumpScale: 0.085,
      color: '#cfc2ae',
      roughness: 1,
      metalness: 0,
      clearcoat: 0.9,
      clearcoatRoughness: 1,
      envMapIntensity: 1.0,
    }),
    wall: new THREE.MeshStandardMaterial({
      ...common,
      ...wood('weatheredMap', 'woodRough', { ox: 0.57, oy: 0.08 }),
      bumpScale: 0.06,
      color: '#d3c2ab',
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.55,
    }),
    interior: new THREE.MeshStandardMaterial({
      ...common,
      ...wood('warmMap', 'woodSheen', { ox: 0.22, oy: 0.66 }),
      bumpScale: 0.036,
      color: '#c5b096',
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.42,
    }),
    roof: new THREE.MeshPhysicalMaterial({
      ...common,
      ...wood('weatheredMap', 'woodRough', { ox: 0.77, oy: 0.19, clearcoat: true }),
      bumpScale: 0.09,
      color: '#b4a793',
      roughness: 1,
      metalness: 0,
      clearcoat: 0.9,
      clearcoatRoughness: 1,
      envMapIntensity: 1.2,
    }),
    timber: new THREE.MeshStandardMaterial({
      ...common,
      ...wood('weatheredMap', 'woodRough', { ox: 0.33, oy: 0.84 }),
      bumpScale: 0.065,
      color: '#d6c5ac',
      roughness: 1,
      envMapIntensity: 0.6,
    }),
    timberDark: new THREE.MeshStandardMaterial({
      ...common,
      ...wood('weatheredMap', 'woodRough', { ox: 0.62, oy: 0.52 }),
      bumpScale: 0.07,
      color: '#b6a68f',
      roughness: 1,
      envMapIntensity: 0.58,
    }),
    furniture: new THREE.MeshStandardMaterial({
      ...common,
      ...wood('warmMap', 'woodSheen', { ox: 0.46, oy: 0.24 }),
      bumpScale: 0.032,
      color: '#c8ae8d',
      roughness: 1,
      envMapIntensity: 0.45,
    }),
    furnitureDark: new THREE.MeshStandardMaterial({
      ...common,
      ...wood('warmMap', 'woodSheen', { ox: 0.09, oy: 0.71 }),
      bumpScale: 0.032,
      color: '#bb9771',
      roughness: 1,
      envMapIntensity: 0.42,
    }),
    chair: new THREE.MeshPhysicalMaterial({
      ...common,
      ...wood('warmMap', 'woodSheen', { ox: 0.71, oy: 0.33 }),
      bumpScale: 0.032,
      color: '#d0aa7c',
      roughness: 1,
      metalness: 0,
      clearcoat: 0.4,
      clearcoatRoughness: 0.55,
      envMapIntensity: 0.85,
    }),
    metal: new THREE.MeshStandardMaterial({
      color: '#3b3c39',
      metalness: 0.82,
      roughness: 0.34,
      envMapIntensity: 1.2,
    }),
    iron: new THREE.MeshStandardMaterial({
      ...stone('rockMap', 'rockBump', 'rockRough', 2.2),
      color: '#6a6359',
      metalness: 0.55,
      roughness: 0.7,
      bumpScale: 0.02,
      envMapIntensity: 0.85,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: '#9c8052',
      metalness: 0.78,
      roughness: 0.3,
      envMapIntensity: 1.05,
    }),
    darkIron: new THREE.MeshStandardMaterial({
      ...common,
      color: '#25292e',
      metalness: 0.78,
      roughness: 0.42,
      envMapIntensity: 0.9,
    }),
    tinRoof: new THREE.MeshPhysicalMaterial({
      ...common,
      ...stone('rockMap', 'rockBump', 'rockRough', 1.25),
      color: '#7d888e',
      metalness: 0.72,
      roughness: 0.42,
      bumpScale: 0.014,
      clearcoat: 0.62,
      clearcoatRoughness: 0.26,
      side: THREE.DoubleSide,
      envMapIntensity: 1.2,
    }),
    rope: new THREE.MeshPhysicalMaterial({
      map: tiled(t.fabricMap, 2.4, 2.4),
      bumpMap: tiled(t.fabricBump, 2.4, 2.4),
      bumpScale: 0.05,
      color: '#94815f',
      roughness: 1,
      metalness: 0,
      sheen: 0.4,
      sheenColor: new THREE.Color('#b7a482'),
      sheenRoughness: 0.9,
      envMapIntensity: 0.25,
    }),
    rock: createRockMaterial(t),
    distantRock: createRockMaterial(t, { distant: true }),
    moss: new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      map: tiled(t.mossMap, 1.6, 1.6),
      bumpMap: tiled(t.mossBump, 1.6, 1.6),
      bumpScale: 0.055,
      color: '#93a371',
      metalness: 0,
      roughness: 1,
      // Velvety damp fuzz instead of a dark glossy paint: no clearcoat, almost
      // no reflection, sheen spread very wide.
      sheen: 0.6,
      sheenColor: new THREE.Color('#77894f'),
      sheenRoughness: 1,
      clearcoat: 0,
      envMapIntensity: 0.08,
    }),
    // --- vegetation -----------------------------------------------------
    // Card-cut foliage for the refuge's ferns / ivy / storm flowers plus wet
    // woody stems. These are additive shared keys: world.js can pass them into
    // createRefuge(sharedMaterials) so the refuge's local cards can be replaced
    // without editing its geometry. Alpha-tested, never transparent (cheaper
    // sorting, and works with the post stack's depth pass).
    fern: new THREE.MeshStandardMaterial({
      map: t.fernMap,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      color: '#cfd8b4',
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.16,
    }),
    leaf: new THREE.MeshStandardMaterial({
      map: t.leafMap,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      color: '#c8d2a9',
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.2,
    }),
    flower: new THREE.MeshStandardMaterial({
      map: t.flowerMap,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      color: '#efe9d6',
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.22,
    }),
    branch: new THREE.MeshStandardMaterial({
      map: tiled(t.barkMap, 0.9, 0.9),
      bumpMap: tiled(t.barkBump, 0.9, 0.9),
      bumpScale: 0.03,
      color: '#a08a6b',
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.22,
    }),
    vine: new THREE.MeshStandardMaterial({
      map: tiled(t.barkMap, 1.4, 1.4),
      bumpMap: tiled(t.barkBump, 1.4, 1.4),
      bumpScale: 0.022,
      color: '#84945f',
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.18,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#b8d2d8',
      metalness: 0,
      roughness: 0.08,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      envMapIntensity: 1.8,
      depthWrite: false,
    }),
    lampGlass: new THREE.MeshStandardMaterial({
      color: '#ffd6a1',
      emissive: '#ff9848',
      emissiveIntensity: 1.08,
      transparent: true,
      opacity: 0.76,
      roughness: 0.24,
      metalness: 0,
    }),
    ember: new THREE.MeshStandardMaterial({
      color: '#ff7a2e',
      emissive: '#ff5a16',
      emissiveIntensity: 2.4,
      roughness: 0.9,
    }),
    fabric: new THREE.MeshPhysicalMaterial({
      map: tiled(t.fabricMap, 1, 1),
      bumpMap: tiled(t.fabricBump, 1, 1),
      bumpScale: 0.075,
      roughnessMap: tiled(t.fabricRough, 1, 1),
      color: '#a06e50',
      roughness: 1,
      metalness: 0,
      side: THREE.DoubleSide,
      sheen: 0.55,
      sheenColor: new THREE.Color('#c98c62'),
      sheenRoughness: 0.85,
      clearcoat: 0.14,
      clearcoatRoughness: 0.82,
      envMapIntensity: 0.35,
    }),
    fabricDark: new THREE.MeshPhysicalMaterial({
      map: tiled(t.fabricMap, 0.8, 0.8),
      bumpMap: tiled(t.fabricBump, 0.8, 0.8),
      bumpScale: 0.045,
      roughnessMap: tiled(t.fabricRough, 0.8, 0.8),
      color: '#635142',
      roughness: 1,
      metalness: 0,
      side: THREE.DoubleSide,
      sheen: 0.35,
      sheenColor: new THREE.Color('#8d6554'),
      envMapIntensity: 0.3,
    }),
    blanket: new THREE.MeshStandardMaterial({
      map: tiled(t.plaidMap, 1.4, 1.4),
      bumpMap: tiled(t.plaidBump, 1.4, 1.4),
      bumpScale: 0.03,
      roughnessMap: tiled(t.plaidRough, 1.4, 1.4),
      color: '#d6c8b1',
      roughness: 1,
      side: THREE.DoubleSide,
      envMapIntensity: 0.25,
    }),
    rug: new THREE.MeshStandardMaterial({
      map: tiled(t.rugMap, 1, 1),
      bumpMap: tiled(t.rugBump, 1, 1),
      bumpScale: 0.035,
      roughnessMap: tiled(t.rugRough, 1, 1),
      color: '#c9c0ad',
      roughness: 1,
      side: THREE.DoubleSide,
      envMapIntensity: 0.22,
    }),
    paper: new THREE.MeshStandardMaterial({
      map: tiled(t.paperMap, 1, 1),
      bumpMap: tiled(t.paperBump, 1, 1),
      bumpScale: 0.008,
      roughnessMap: tiled(t.paperRough, 1, 1),
      color: '#ddcdab',
      roughness: 1,
      side: THREE.DoubleSide,
      envMapIntensity: 0.3,
    }),
    ceramic: new THREE.MeshStandardMaterial({
      color: '#7e7f76',
      roughness: 0.34,
      metalness: 0.02,
      envMapIntensity: 0.9,
    }),
    ceramicDark: new THREE.MeshStandardMaterial({
      color: '#464741',
      roughness: 0.45,
      metalness: 0.05,
      envMapIntensity: 0.8,
    }),
    candle: new THREE.MeshStandardMaterial({
      color: '#d8c59d',
      roughness: 0.8,
      emissive: '#ffbd7a',
      emissiveIntensity: 0.35,
    }),
    // Coastal sandy beach under the stilt cabin: dry matte warm sand where
    // sheltered by the overhead deck, darkening to glossy wet tidal sand near
    // the shoreline (driven smoothly via vertex colors + shader wetness).
    sand: new THREE.MeshStandardMaterial({
      map: tiled(t.sandMap, 9, 9),
      bumpMap: tiled(t.sandBump, 9, 9),
      bumpScale: 0.055,
      roughnessMap: tiled(t.sandRough, 9, 9),
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
      envMapIntensity: 0.55,
    }),
  };

  // Dry sand under the cabin stays soft matte; outside the deck eaves & near
  // the shoreline waves, roughness drops smoothly for natural wet tidal sheen.
  materials.sand.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSandWorldPos;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvSandWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSandWorldPos;')
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float inDryX = smoothstep(-5.35, -4.65, vSandWorldPos.x) * (1.0 - smoothstep(4.65, 5.35, vSandWorldPos.x));
        float inDryZ = smoothstep(-5.15, -4.25, vSandWorldPos.z) * (1.0 - smoothstep(4.55, 5.45, vSandWorldPos.z));
        float dryShelter = inDryX * inDryZ * smoothstep(1.15, 1.48, vSandWorldPos.y);
        float shoreWet = 1.0 - smoothstep(0.35, 1.42, vSandWorldPos.y);
        float wetAmt = clamp(max(1.0 - dryShelter, shoreWet), 0.0, 1.0);
        roughnessFactor = mix(0.94, 0.24, wetAmt);`
      );
  };

  // The canopy is the only user of materials.fabric, so it is safe to rebuild
  // its UVs from the local geometry (see applyCanopyMapping).
  applyCanopyMapping(materials.fabric, PORCH.umbrella.radius);

  return materials;
}

export { attachColor };
