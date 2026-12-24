// Cinematic grade for 孤屿·雨夜 / Storm Haven.
//
// Pipeline: HDR RenderPass (MSAA half-float) -> UnrealBloomPass blur chain with a
// custom tight-lobe composite -> one display-space final pass. The final pass
// does the ACES-style tonemap itself (the renderer stays in linear space:
// NoToneMapping + LinearSRGBColorSpace), then adds a two-scale unsharp mask /
// local-contrast pass, a filmic grade, restrained grain and a very subtle
// wet-lens treatment.
//
// Design notes for the storm look:
//  - Film-grade clarity, not muddy darkness: a multiplicative lift of the dark
//    midtones (sea, surf, distant island silhouettes) plus the contrast S-curve
//    and 1px/3px sharpening keeps the storm readable while the sky stays heavy.
//    The lift is zero at true black, so night blacks stay inky instead of grey.
//  - Cool shadows / warm lanterns: a multiplicative split-tone leans shadows
//    cold and lantern/moon highlights warm, on top of each scene's cfg tint.
//  - Highlights roll off cleanly: ACES RRT/ODT plus a soft shoulder above the
//    knee keeps lantern cores from clipping into flat white holes, and bloom is
//    recombined from the UnrealBloomPass mip chain so it stays SMALL and HOT.
//  - Sharpness is done in display space (after tonemap) to avoid HDR halo
//    explosions: a 1px unsharp mask for micro detail and a ~3px local-contrast
//    term for the haze; both are masked from near-black/near-white and limited.
//  - Lens rain is sparse micro-beads that only bend ~1px near the frame edge; no
//    big refractive blobs. CA is a few tenths of a pixel and grows with flash.
//  - Lightning: a short exposure/veiling pulse in the shader and a controlled
//    bloom strength/threshold surge driven from render().
//
// All artistic constants live in GRADE below (parameter-only retuning).
// Config compatibility: every field the old class accepted (exposure, vignette,
// grain, ca, lensRain, saturation, contrast, tint[3], lift[3], warmth,
// bloomStrength, bloomRadius, bloomThreshold) still works. Two new optional
// fields are understood: sharpness (1px detail, default 0.68) and clarity
// (~3px local contrast, default 0.55); scenes that do not pass them get the
// defaults. Bloom strength/threshold/radius are remapped internally so the
// existing scene presets produce tight, highlight-only glow.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// ---------------------------------------------------------------------------
// GRADE - the tuning knobs for the storm look. Everything artistic lives here so
// the look can be re-tuned without touching the pipeline: exposure, midtone
// visibility over the sea, contrast, cool-shadow / warm-highlight separation,
// highlight rolloff, bloom mapping, sharpening, vignette, grain and lens rain.
// (Parameter-only knob. The scene presets still come from scenes.js cfg and are
// remapped by the bloom values below.)
// ---------------------------------------------------------------------------
const GRADE = {
  // --- exposure / tone -----------------------------------------------------
  exposureGain: 1.46, // ACES RRT/ODT gain on top of cfg.exposure
  flashExposure: 0.28, // extra exposure while lightning flashes
  highlightShoulder: 0.26, // creamy filmic highlight rolloff for lantern cores
  highlightKnee: 1.42, // HDR value where the shoulder starts
  // Multiplicative lift of the dark midtones (sea, distant islands, wet wood).
  // Zero at true black, so contrast still feels deep and night keeps its bite.
  midLift: 0.34,
  midLiftStart: 0.005,
  midLiftPeak: 0.048,
  midLiftEnd: 0.28,
  // Filmic S-curve: amount = base + (cfg.contrast - 1) * scale.
  contrastBase: 0.18,
  contrastScale: 1.18,
  saturationGain: 1.02,
  vibrance: 0.16,

  // --- cool shadows / warm highlights --------------------------------------
  // Multiplicative split-tone: deep indigo-slate storm shadows paired with
  // authentic candlelight amber highlights (never neon-orange).
  shadowCool: 0.58,
  shadowCoolColor: [0.87, 0.97, 1.12],
  shadowCoolStart: 0.03,
  shadowCoolEnd: 0.42,
  highlightWarm: 0.17,
  highlightWarmColor: [1.04, 1.0, 0.94],
  highlightWarmStart: 0.48,
  highlightWarmEnd: 0.94,

  // --- sharpening ----------------------------------------------------------
  // 1px unsharp mask + ~3px local contrast, applied after the tonemap.
  detailMaskStart: 0.002, // low enough to crisp up dark sea/island edges
  detailMaskEnd: 0.035,
  detailMaxGain: 1.78,

  // --- vignette / grain / lens --------------------------------------------
  vignetteScale: 0.74,
  vignetteStart: 0.42,
  vignetteEnd: 1.14,
  grainScale: 0.38,
  dropletBend: 2.8, // texels of refraction at full lensRain
  dropletGlint: 0.038,
  dropletDarken: 0.012,

  // --- bloom remap (scene cfg -> actual bloom) -----------------------------
  bloomThresholdBase: 0.44,
  bloomThresholdScale: 0.72,
  bloomStrengthScale: 0.84,
  bloomHaloMin: 0.22, // wide-lobe gain at cfg.bloomRadius = 0
  bloomHaloMax: 1.16, // wide-lobe gain at cfg.bloomRadius = 1
  flashBloomGain: 1.35, // bloom strength while lightning flashes
  flashThresholdDrop: 0.22,
};

const num = (v) => Number(v).toFixed(4);
const glslVec3 = (a) => `vec3(${num(a[0])}, ${num(a[1])}, ${num(a[2])})`;

// ---------------------------------------------------------------------------
// Tight bloom composite (replacement for UnrealBloomPass' own composite).
// blurTexture1 is the sharpest mip, 5 the widest. Keep the uniform names the
// pass writes each frame (bloomStrength / bloomRadius / bloomTintColors) so the
// stock render() keeps working untouched.
// ---------------------------------------------------------------------------
const bloomCompositeShader = {
  uniforms: {
    blurTexture1: { value: null },
    blurTexture2: { value: null },
    blurTexture3: { value: null },
    blurTexture4: { value: null },
    blurTexture5: { value: null },
    bloomStrength: { value: 1 },
    bloomRadius: { value: 0.7 },
    bloomTintColors: {
      value: [
        new THREE.Vector3(1, 1, 1),
        new THREE.Vector3(1, 1, 1),
        new THREE.Vector3(1, 1, 1),
        new THREE.Vector3(1, 1, 1),
        new THREE.Vector3(1, 1, 1),
      ],
    },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D blurTexture1;
    uniform sampler2D blurTexture2;
    uniform sampler2D blurTexture3;
    uniform sampler2D blurTexture4;
    uniform sampler2D blurTexture5;
    uniform float bloomStrength;
    uniform float bloomRadius;
    uniform vec3 bloomTintColors[5];

    void main() {
      // Hot core: the first mips are only ~6 / ~12 / ~24 px wide at 1080p, so
      // lanterns and flames stay legible instead of smearing.
      vec3 core = texture2D(blurTexture1, vUv).rgb * 1.0
                + texture2D(blurTexture2, vUv).rgb * 0.50
                + texture2D(blurTexture3, vUv).rgb * 0.16;

      // Just enough wide glow to feel like air, not like fog on the lens.
      vec3 halo = texture2D(blurTexture4, vUv).rgb * 0.060
                + texture2D(blurTexture5, vUv).rgb * 0.025;
      float haloGain = mix(${num(GRADE.bloomHaloMin)}, ${num(GRADE.bloomHaloMax)}, clamp(bloomRadius, 0.0, 1.0));

      vec3 bloom = (core + halo * haloGain) * bloomStrength * bloomTintColors[0];
      gl_FragColor = vec4(bloom, 1.0);
    }
  `,
};

// ---------------------------------------------------------------------------
// Final grade shader.
// ---------------------------------------------------------------------------
const finalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uFlash: { value: 0 },
    uExposure: { value: 1.12 },
    uVignette: { value: 0.7 },
    uGrain: { value: 0.035 },
    uCA: { value: 0.7 },
    uLensRain: { value: 0.3 },
    uSaturation: { value: 0.95 },
    uContrast: { value: 1.06 },
    uWarmth: { value: 0.04 },
    uSharpness: { value: 0.68 },
    uClarity: { value: 0.55 },
    uSleepDim: { value: 1.0 },
    uTint: { value: new THREE.Color(0.94, 1.0, 1.06) },
    uLift: { value: new THREE.Vector3(0.003, 0.008, 0.012) },
    uShadowTint: { value: new THREE.Vector3(...GRADE.shadowCoolColor) },
    uHighlightTint: { value: new THREE.Vector3(...GRADE.highlightWarmColor) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;

    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uFlash;
    uniform float uExposure;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uCA;
    uniform float uLensRain;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uWarmth;
    uniform float uSharpness;
    uniform float uClarity;
    uniform float uSleepDim;
    uniform vec3 uTint;
    uniform vec3 uLift;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;

    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

    // Exposure gain that keeps the scene's authored exposure values looking the
    // same now that we use the ACES RRT+ODT fit instead of the old approximation.
    const float EXPOSURE_GAIN = ${num(GRADE.exposureGain)};
    const float FLASH_EXPOSURE = ${num(GRADE.flashExposure)};
    const float HIGHLIGHT_SHOULDER = ${num(GRADE.highlightShoulder)};
    const float HIGHLIGHT_KNEE = ${num(GRADE.highlightKnee)};
    // Slight overall chroma lift: the ACES RRT/ODT fit is a touch more
    // desaturating than the old approximation, and the storm needs rich warm
    // lantern light against cold blue shadow.
    const float SATURATION_GAIN = ${num(GRADE.saturationGain)};
    const float VIBRANCE = ${num(GRADE.vibrance)};
    const float MIDLIFT = ${num(GRADE.midLift)};
    const float MIDLIFT_START = ${num(GRADE.midLiftStart)};
    const float MIDLIFT_PEAK = ${num(GRADE.midLiftPeak)};
    const float MIDLIFT_END = ${num(GRADE.midLiftEnd)};
    const float SHADOW_COOL = ${num(GRADE.shadowCool)};
    const vec3 SHADOW_COOL_COLOR = ${glslVec3(GRADE.shadowCoolColor)};
    const float SHADOW_COOL_START = ${num(GRADE.shadowCoolStart)};
    const float SHADOW_COOL_END = ${num(GRADE.shadowCoolEnd)};
    const float HIGHLIGHT_WARM = ${num(GRADE.highlightWarm)};
    const vec3 HIGHLIGHT_WARM_COLOR = ${glslVec3(GRADE.highlightWarmColor)};
    const float HIGHLIGHT_WARM_START = ${num(GRADE.highlightWarmStart)};
    const float HIGHLIGHT_WARM_END = ${num(GRADE.highlightWarmEnd)};

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    // ACES fitted (Stephen Hill / sRGB -> AP1 -> RRT+ODT -> sRGB), the same fit
    // three.js uses, minus its extra 1/0.6 viewing brightness.
    const mat3 ACES_INPUT = mat3(
      vec3(0.59719, 0.07600, 0.02840),
      vec3(0.35458, 0.90834, 0.13383),
      vec3(0.04823, 0.01566, 0.83777)
    );
    const mat3 ACES_OUTPUT = mat3(
      vec3( 1.60475, -0.10208, -0.00327),
      vec3(-0.53108,  1.10813, -0.07276),
      vec3(-0.07367, -0.00605,  1.07602)
    );

    vec3 RRTAndODTFit(vec3 v) {
      vec3 a = v * (v + 0.0245786) - 0.000090537;
      vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
      return a / b;
    }

    vec3 acesFilmic(vec3 color) {
      color = ACES_INPUT * color;
      color = RRTAndODTFit(color);
      color = ACES_OUTPUT * color;
      return clamp(color, 0.0, 1.0);
    }

    vec3 toSRGB(vec3 c) {
      vec3 lo = c * 12.92;
      vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), c));
    }

    // Map one HDR sample to the display-referred image, exactly like the centre
    // pixel: exposure, white balance, warmth and the lightning exposure pulse.
    // Used for the sharpening neighbourhood so the unsharp mask happens after the
    // tonemap and cannot blow up around the lantern core.
    vec3 toDisplay(vec3 hdr) {
      float ev = uExposure * EXPOSURE_GAIN * (1.0 + uFlash * FLASH_EXPOSURE);
      vec3 p = max(hdr, vec3(0.0)) * uTint * ev;
      p += uWarmth * vec3(0.010, 0.0055, 0.0012);
      // Soft shoulder above the knee: keeps the lantern cores from clipping to a
      // flat white hole, so they roll off with some structure (clean highlights).
      p = p / (1.0 + HIGHLIGHT_SHOULDER * max(p - vec3(HIGHLIGHT_KNEE), vec3(0.0)));
      return acesFilmic(max(p, vec3(0.0)));
    }

    float displayLuma(vec2 suv) {
      vec2 c = clamp(suv, vec2(0.0), vec2(1.0));
      return dot(toDisplay(texture2D(tDiffuse, c).rgb), LUMA);
    }

    void main() {
      vec2 uv = vUv;
      vec2 res = uResolution;
      vec2 texel = 1.0 / res;
      float aspect = res.x / max(1.0, res.y);

      // ---------------------------------------------------------------------
      // Wet lens: a handful of tiny beads that bend the image by about a pixel,
      // denser toward the frame edges. No big blurry refractive blobs.
      // ---------------------------------------------------------------------
      float edge = smoothstep(0.26, 0.72, length((uv - 0.5) * vec2(aspect * 0.62, 1.0)));

      vec2 distort = vec2(0.0);
      float glint = 0.0;
      float wet = 0.0;
      for (int layer = 0; layer < 2; layer++) {
        float fi = float(layer);
        vec2 gridP = uv * vec2(aspect, 1.0) * (14.0 + fi * 7.0);
        gridP.y += uTime * (0.09 + fi * 0.06); // beads slowly run down the glass
        vec2 id = floor(gridP);
        vec2 f = fract(gridP) - 0.5;
        float rnd = hash12(id + 11.7 + fi * 29.0);
        vec2 off = vec2(hash12(id + 3.1), hash12(id + 8.9)) - 0.5;
        off *= 0.62;
        float radius = (layer == 0 ? 0.16 : 0.11) + fract(rnd * 7.31) * 0.10;
        vec2 d = f - off;
        float bead = smoothstep(radius, radius * 0.60, length(d * vec2(1.0, 1.12))) * step(0.56, rnd);
        float spark = smoothstep(radius * 0.52, 0.0, length(d + vec2(-0.03, 0.04))) * bead;
        distort += normalize(d + vec2(0.0001)) * bead * (layer == 0 ? 1.0 : 0.55);
        glint += spark * (layer == 0 ? 1.0 : 0.6);
        wet += bead * (layer == 0 ? 1.0 : 0.6);
      }
      // 4 texels * lensRain(0.26..0.52) => at most ~1..2 px of bending, and only
      // near the edges where a real lens would actually collect water.
      distort *= texel * ${num(GRADE.dropletBend)} * uLensRain * edge;
      glint *= uLensRain * edge;

      // ---------------------------------------------------------------------
      // Scene sample: tiny radial chromatic aberration (no colour smearing).
      // ---------------------------------------------------------------------
      vec2 sampleUv = clamp(uv + distort, vec2(0.0), vec2(1.0));
      vec2 radial = sampleUv - 0.5;
      float caAmt = uCA * 0.0011 * (0.35 + 0.40 * uFlash);
      vec2 caOffset = radial * caAmt;
      vec3 hdr;
      hdr.r = texture2D(tDiffuse, clamp(sampleUv + caOffset, vec2(0.0), vec2(1.0))).r;
      hdr.g = texture2D(tDiffuse, sampleUv).g;
      hdr.b = texture2D(tDiffuse, clamp(sampleUv - caOffset, vec2(0.0), vec2(1.0))).b;

      // Lightning scatters a little light through the lens. Keep it dark.
      hdr += uFlash * vec3(0.005, 0.0065, 0.009);

      vec3 col = toDisplay(hdr);
      float Lc = dot(col, LUMA);

      // ---------------------------------------------------------------------
      // Sharpening: 1px unsharp mask for material/rain micro detail plus a
      // ~3px local-contrast term that removes the hazy midtone veil. Both are
      // hue-preserving (gain on the colour), soft-limited and masked away from
      // near black and near white so they never add halos or noise.
      // ---------------------------------------------------------------------
      vec2 o1 = texel * 1.0;
      float fineL = 0.25 * (
        displayLuma(sampleUv + vec2(o1.x, 0.0)) +
        displayLuma(sampleUv - vec2(o1.x, 0.0)) +
        displayLuma(sampleUv + vec2(0.0, o1.y)) +
        displayLuma(sampleUv - vec2(0.0, o1.y))
      );

      vec2 o3 = texel * 3.0;
      float coarseL = 0.25 * (
        displayLuma(sampleUv + o3) +
        displayLuma(sampleUv - o3) +
        displayLuma(sampleUv + vec2(o3.x, -o3.y)) +
        displayLuma(sampleUv + vec2(-o3.x, o3.y))
      );

      float fineDetail = (Lc - fineL) / (1.0 + 9.0 * abs(Lc - fineL));
      float coarseDetail = (Lc - coarseL) / (1.0 + 5.0 * abs(Lc - coarseL));
      float detailMask = smoothstep(${num(GRADE.detailMaskStart)}, ${num(GRADE.detailMaskEnd)}, Lc) * (1.0 - 0.70 * smoothstep(0.70, 0.99, Lc));
      float gain = 1.0 + (fineDetail * uSharpness + coarseDetail * uClarity) * detailMask / max(Lc, 0.018);
      col *= clamp(gain, 0.55, ${num(GRADE.detailMaxGain)});

      // ---------------------------------------------------------------------
      // Shadow tint: a breath of blue in the low shadows, but the very bottom
      // of the range stays pure black - the mask is zero at black so the night
      // sea and the void keep their depth.
      // ---------------------------------------------------------------------
      float shadowMix = 1.0 - smoothstep(0.0, 0.30, Lc);
      float tintMask = shadowMix * shadowMix * smoothstep(0.0, 0.05, Lc);
      col += uLift * (0.55 * tintMask);

      // ---------------------------------------------------------------------
      // Visibility + separation: lift the dark midtones so the sea, the surf and
      // the distant islands read clearly (without touching true black), then
      // split-tone cold shadows against warm lantern highlights. Both are
      // multiplicative, so night blacks stay black instead of going grey.
      // ---------------------------------------------------------------------
      float midW = smoothstep(MIDLIFT_START, MIDLIFT_PEAK, Lc) * (1.0 - smoothstep(MIDLIFT_PEAK, MIDLIFT_END, Lc));
      col *= 1.0 + MIDLIFT * midW;

      float coolW = 1.0 - smoothstep(SHADOW_COOL_START, SHADOW_COOL_END, Lc);
      col *= mix(vec3(1.0), uShadowTint, coolW * SHADOW_COOL);
      float warmW = smoothstep(HIGHLIGHT_WARM_START, HIGHLIGHT_WARM_END, Lc);
      col *= mix(vec3(1.0), uHighlightTint, warmW * HIGHLIGHT_WARM);

      // Saturation with a vibrance bias: muted night colours (sky, wet wood,
      // distant sea) get a little richer while the already-saturated lantern
      // cores stay clean. Then a filmic S-curve anchored at both ends.
      float Lg = dot(col, LUMA);
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float chromaN = clamp((maxC - minC) / max(maxC, 0.001), 0.0, 1.0);
      float vib = 1.0 + (1.0 - chromaN) * VIBRANCE;
      col = mix(vec3(Lg), col, min(uSaturation * SATURATION_GAIN * vib, 1.25));

      float sAmount = clamp((uContrast - 1.0) * ${num(GRADE.contrastScale)} + ${num(GRADE.contrastBase)}, 0.0, 0.5);
      vec3 sCurve = col * col * (3.0 - 2.0 * col);
      col = mix(col, sCurve, sAmount);
      col = max(col, vec3(0.0));

      // Lens vignette (aspect-corrected, smooth all the way into the corners).
      float vig = smoothstep(${num(GRADE.vignetteStart)}, ${num(GRADE.vignetteEnd)}, length((uv - 0.5) * vec2(aspect, 1.0)));
      col *= 1.0 - vig * uVignette * ${num(GRADE.vignetteScale)};

      // Wet beads read as a few crisp pin-pricks of light, not grey blobs.
      col += glint * ${num(GRADE.dropletGlint)} * vec3(0.82, 0.90, 1.0) * (0.25 + 0.75 * Lg);
      col *= 1.0 - wet * ${num(GRADE.dropletDarken)};

      // Restrained 24fps grain: fine, monochrome, strongest in the midtones.
      float t = floor(uTime * 24.0);
      float grain = hash12(uv * res * 0.85 + t * 17.31) + hash12(uv * res * 1.13 - t * 7.77) - 1.0;
      float grainMask = smoothstep(0.004, 0.045, Lg) * (1.0 - 0.55 * smoothstep(0.60, 1.0, Lg));
      col += grain * uGrain * ${num(GRADE.grainScale)} * grainMask;

      // Triangular-ish dither so the dark gradients do not band after sRGB.
      col += (hash12(uv * res + fract(uTime) * 41.7) - 0.5) * 0.0022;
      col *= clamp(uSleepDim, 0.02, 1.0);

      gl_FragColor = vec4(toSRGB(clamp(col, 0.0, 1.0)), 1.0);
    }
  `,
};

const DEFAULT_CONFIG = {
  exposure: 1.12,
  vignette: 0.7,
  grain: 0.035,
  ca: 0.7,
  lensRain: 0.25,
  saturation: 0.95,
  contrast: 1.06,
  warmth: 0.04,
  tint: [0.94, 1.0, 1.06],
  lift: [0.003, 0.008, 0.012],
  bloomStrength: 0.5,
  bloomRadius: 0.7,
  bloomThreshold: 0.5,
  sharpness: 0.68,
  clarity: 0.55,
};

export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.time = 0;
    this.flash = 0;
    this.sleepDim = 1.0;
    this.targetSleepDim = 1.0;
    this.size = renderer.getDrawingBufferSize(new THREE.Vector2());

    // HDR scene target with MSAA (resolved automatically by the composer).
    const target = new THREE.WebGLRenderTarget(this.size.x, this.size.y, {
      type: THREE.HalfFloatType,
      samples: renderer.capabilities.isWebGL2 ? 4 : 0,
    });
    this.composer = new EffectComposer(renderer, target);
    this.renderPass = new RenderPass(scene, camera);

    // UnrealBloomPass gives us an efficient mip blur chain; its wide composite
    // is replaced below so highlights bloom tightly instead of washing the frame.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(this.size.x, this.size.y), 0.5, 0.7, 0.5);
    this.bloom.nMips = 5;
    this.bloom.highPassUniforms.smoothWidth.value = 0.06;
    this._installTightBloomComposite();

    this.finalPass = new ShaderPass(finalShader);
    this.finalPass.renderToScreen = true;

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.finalPass);

    this.uniforms = this.finalPass.material.uniforms;
    this.uniforms.uResolution.value.copy(this.size);

    this.baseBloomStrength = this.bloom.strength;
    this.baseBloomThreshold = this.bloom.threshold;
    this.config = {};
    this.setConfig({});
  }

  // Swap UnrealBloomPass' stock composite for the tight two-lobe version.
  _installTightBloomComposite() {
    const old = this.bloom.compositeMaterial;
    const composite = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(bloomCompositeShader.uniforms),
      vertexShader: bloomCompositeShader.vertexShader,
      fragmentShader: bloomCompositeShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    const vertical = this.bloom.renderTargetsVertical;
    for (let i = 0; i < 5; i++) {
      composite.uniforms['blurTexture' + (i + 1)].value = vertical[i] ? vertical[i].texture : null;
    }
    composite.uniforms.bloomStrength.value = this.bloom.strength;
    composite.uniforms.bloomRadius.value = this.bloom.radius;
    composite.uniforms.bloomTintColors.value = this.bloom.bloomTintColors;
    this.bloom.compositeMaterial = composite;
    if (old) old.dispose();
  }

  setSize(width, height, pixelRatio = this.renderer.getPixelRatio()) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    const db = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.size.copy(db);
    this.uniforms.uResolution.value.copy(db);
    this.bloom.setSize(db.x, db.y);
  }

  setConfig(cfg = {}) {
    this.config = { ...this.config, ...cfg };
    const c = { ...DEFAULT_CONFIG, ...this.config };
    const u = this.uniforms;

    const n = (value, fallback) => (Number.isFinite(value) ? value : fallback);

    u.uExposure.value = n(c.exposure, DEFAULT_CONFIG.exposure);
    u.uVignette.value = n(c.vignette, DEFAULT_CONFIG.vignette);
    u.uGrain.value = n(c.grain, DEFAULT_CONFIG.grain);
    u.uCA.value = n(c.ca, DEFAULT_CONFIG.ca);
    u.uLensRain.value = n(c.lensRain, DEFAULT_CONFIG.lensRain);
    u.uSaturation.value = n(c.saturation, DEFAULT_CONFIG.saturation);
    u.uContrast.value = n(c.contrast, DEFAULT_CONFIG.contrast);
    u.uWarmth.value = n(c.warmth, DEFAULT_CONFIG.warmth);
    u.uSharpness.value = n(c.sharpness, DEFAULT_CONFIG.sharpness);
    u.uClarity.value = n(c.clarity, DEFAULT_CONFIG.clarity);

    const tint = Array.isArray(c.tint) && c.tint.length >= 3 ? c.tint : DEFAULT_CONFIG.tint;
    u.uTint.value.setRGB(tint[0], tint[1], tint[2]);
    const lift = Array.isArray(c.lift) && c.lift.length >= 3 ? c.lift : DEFAULT_CONFIG.lift;
    u.uLift.value.set(lift[0], lift[1], lift[2]);
    const st = Array.isArray(c.shadowTint) && c.shadowTint.length >= 3 ? c.shadowTint : GRADE.shadowCoolColor;
    u.uShadowTint.value.set(st[0], st[1], st[2]);
    const ht = Array.isArray(c.highlightTint) && c.highlightTint.length >= 3 ? c.highlightTint : GRADE.highlightWarmColor;
    u.uHighlightTint.value.set(ht[0], ht[1], ht[2]);

    // Scene configs were authored against the old, very wide bloom composite.
    // Remap them into "only true highlights glow" territory; keep the relative
    // ordering between scenes (hearth/abyss bloom more than dawn).
    const threshold = n(c.bloomThreshold, DEFAULT_CONFIG.bloomThreshold);
    this.bloom.threshold = GRADE.bloomThresholdBase + threshold * GRADE.bloomThresholdScale;
    this.bloom.strength = n(c.bloomStrength, DEFAULT_CONFIG.bloomStrength) * GRADE.bloomStrengthScale;
    this.bloom.radius = n(c.bloomRadius, DEFAULT_CONFIG.bloomRadius);
    this.baseBloomThreshold = this.bloom.threshold;
    this.baseBloomStrength = this.bloom.strength;
  }

  setFlash(flash) {
    this.flash = Number.isFinite(flash) ? Math.max(0, flash) : 0;
    this.uniforms.uFlash.value = this.flash;
  }

  setLensRain(value) {
    this.uniforms.uLensRain.value = Number.isFinite(value) ? Math.max(0, value) : 0;
  }

  setSleepDim(value) {
    if (Number.isFinite(value)) this.targetSleepDim = Math.max(0.04, Math.min(1, value));
  }

  setFade(value) {
    // kept for completeness; fades are handled by the DOM overlay
  }

  render(dt) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    this.sleepDim += (this.targetSleepDim - this.sleepDim) * Math.min(1, dt * 2.2);
    this.uniforms.uSleepDim.value = this.sleepDim;

    // Lightning: the flash momentarily punches the bloom up and drops its
    // threshold a little, then settles back without any state drift.
    const flash = this.flash;
    this.bloom.strength = this.baseBloomStrength * (1.0 + flash * GRADE.flashBloomGain);
    this.bloom.threshold = Math.max(0.18, this.baseBloomThreshold * (1.0 - flash * GRADE.flashThresholdDrop));

    this.composer.render(dt);
  }

  dispose() {
    this.composer.dispose();
    if (this.finalPass.dispose) this.finalPass.dispose();
    else this.finalPass.material.dispose();
    this.bloom.dispose();
  }
}
