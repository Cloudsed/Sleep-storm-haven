/**
 * StormAudio - the entire storm of "Storm Haven" synthesized at runtime,
 * plus a low-level texture layer from bundled BigSoundBank CC0 recordings.
 *
 * Almost everything is procedural: seeded noise buffers, biquad filters,
 * oscillators and envelopes. The only external assets are the small CC0
 * canopy textures decoded from cc0-samples.js at boot and used as overlapping
 * grains beneath the procedural impacts. The graph is:
 *
 *   rain / wind / sea / roof / umbrella / fire / interior / mast buses
 *   + personal-umbrella, umbrella-mechanism, bridge, leaf/tarp roof, shelter,
 *     candle and CC0 sample buses (all direct-to-mix for easy replacement)
 *     -> mix bus -> transparent safety stages (ratio 1: no gain reduction)
 *     -> soft clip -> resume fade -> master volume -> destination
 *   selected buses + one-shot event sends -> pre-delay -> generated stereo IR
 *     -> reverb wet return -> mix bus
 *
 * The master path is intentionally static so a loud thunder/creature/canopy
 * one-shot can never duck or pump the continuous rain. One-shot categories
 * have their own transient compressors before the mix, and a quiet direct
 * rain-floor bus guarantees rain continuity even through occlusions.
 *
 * Long looping procedural beds (12-20 s) are generated once in init() and
 * reused forever; a 250 ms ticker only fires cheap randomised one-shots.
 * Outside layers are low-passed and pulled down as `inside` rises, while roof /
 * interior / fire layers come up. Window, big/personal umbrella, leaf/tarp
 * roof, bridge and sample buses are independently replaceable.
 *
 * Public API is intentionally small:
 *   init(), setVolume(), setMuted(), getMuted()/muted, setScene(), setStorm(),
 *   thunder(), leviathanCall(), woodCreak(), rainGust(), drip(), footstep(),
 *   lampSwitch(), setWindowOpen(), windowLatch(), setUmbrellaOpen()/umbrellaOpen,
 *   umbrellaShift()/umbrellaToggle(), setPersonalUmbrella()/personalUmbrellaOpen,
 *   bridgeCreak(), setBridgeAmbience()/bridgeWind(), setShelter(), setInside(),
 *   setOverhead(), setUnderCanopy(), dispose(), ready getter.
 *   All setters are safe before init; one-shots are ignored until the context
 *   exists. Location setters use long setTargetAtTime taus (>= 0.4 s).
 */

import { CC0_CANOPY_SAMPLES } from './cc0-samples.js';

const TAU = Math.PI * 2;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v) => clamp(v, 0, 1);
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const randInt = (lo, hi) => Math.floor(rand(lo, hi + 1));

/** Deterministic mulberry32 PRNG, used for all generated buffers. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Soft saturation curve. Output asymptote is 0.88, so after the master gain
 * (<= 1.0) the final peak can never reach 0.9.
 */
function makeSoftClipCurve(size = 2048) {
  const curve = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1;
    curve[i] = 0.88 * Math.tanh(x * 1.25);
  }
  return curve;
}

/** Neutral starting mix; matches the app's "arrival" scene. */
const DEFAULT_SCENE = Object.freeze({
  id: 'arrival',
  inside: 0.1,
  storm: 0.72,
  rain: 0.84,
  wind: 0.66,
  sea: 0.8,
  fire: 0.22,
  roof: 0.32,
  umbrella: 0.16,
  interior: 0.14,
  reverb: 0.32,
  mast: 0.5,
});

const SCENE_KEYS = Object.freeze([
  'inside', 'storm', 'rain', 'wind', 'sea', 'fire',
  'roof', 'umbrella', 'interior', 'reverb', 'mast', 'shelter',
]);
// `shelter` is optional: 0..1 natural-refuge activity. When a preset omits it,
// the leaf/candle/detail layers derive a conservative level from roof exposure.

/**
 * Built-in scene presets. The app may pass a full preset object, a partial
 * object, or just one of these ids ("arrival" | "hearth" | "umbrella" |
 * "abyss" | "dawn") to setScene().
 */
export const STORM_PRESETS = Object.freeze({
  arrival: Object.freeze({
    id: 'arrival', inside: 0.1, storm: 0.72, rain: 0.84, wind: 0.66, sea: 0.8,
    fire: 0.22, roof: 0.32, umbrella: 0.16, interior: 0.14, reverb: 0.32, mast: 0.5,
  }),
  hearth: Object.freeze({
    id: 'hearth', inside: 1, storm: 0.8, rain: 0.88, wind: 0.55, sea: 0.48,
    fire: 0.95, roof: 0.95, umbrella: 0.03, interior: 0.95, reverb: 0.55, mast: 0.38,
  }),
  umbrella: Object.freeze({
    id: 'umbrella', inside: 0.15, storm: 0.94, rain: 0.99, wind: 0.92, sea: 0.9,
    fire: 0.1, roof: 0.18, umbrella: 1, interior: 0.06, reverb: 0.42, mast: 0.62,
  }),
  abyss: Object.freeze({
    id: 'abyss', inside: 0, storm: 1, rain: 1, wind: 1, sea: 1,
    fire: 0.06, roof: 0.08, umbrella: 0.05, interior: 0.02, reverb: 0.82, mast: 0.75,
  }),
  dawn: Object.freeze({
    id: 'dawn', inside: 0, storm: 0.14, rain: 0.24, wind: 0.28, sea: 0.4,
    fire: 0.08, roof: 0.05, umbrella: 0.22, interior: 0.08, reverb: 0.5, mast: 0.2,
  }),
});

export class StormAudio {
  constructor() {
    // Public, lightweight state - nothing touches Web Audio here.
    this._volume = 0.8;
    this._muted = false;
    this._ready = false;
    this._disposed = false;
    this.failed = false;

    this._initPromise = null;
    this._prewarmPromise = null;
    this._prebakedPcm = null;
    this._ctx = null;
    this._buffers = null;
    this._nodes = null;
    this._sources = [];
    this._timers = new Set();
    this._schedulerId = null;
    this._onVisibility = null;

    this._scene = { ...DEFAULT_SCENE };
    this._lastStormApply = -1;
    this._nextWaveAt = 0;
    this._startedAt = 0;

    // Physical window state survives scene changes; only the mix around it
    // morphs. A separate gain pair performs the closed/open crossfade.
    this._windowOpen = false;
    this._windowEngaged = false;
    this._lastWindowToggleAt = -1;

    // Porch umbrella physical state (starts open, matching the standing
    // umbrella). Location-driven extras are remembered until changed.
    this._umbrellaOpen = true;
    this._umbrellaEngaged = false;
    this._bridgeAmbience = 0;
    this._shelterLevel = -1; // -1 => derive from scene preset / roof exposure

    // Location / canopy overlays set by the player state. -1 means "derive
    // from the scene"; explicit values win and are crossfaded, never snapped.
    this._insideAmount = -1;
    this._underCanopyAmount = -1;
    this._overheadType = 'none'; // none | leaf | tarp | glass | tin | burlap
    this._overheadAmount = 0;
    this._personalOpen = false;
    this._personalEngaged = false;
    this._personalExposure = 1; // 0 = sheltered under roof/canopy/cave, 1 = exposed to falling rain
    this._lastPersonalExpApply = -1;
    this._lastEnvApply = -1;

    // Fire is proximity-driven: the hearth should be intimate, not a global
    // bed that follows the walker across the deck. This is smoothed separately
    // from the scene morph so walking away can fade it naturally.
    this._fireProximity = 1;
    this._lastFireApply = -1;

    // Stone rock-cave immersion (0..1): darker exterior rumble, deeper cavern
    // reverb, and slow sparse echoing stone drips.
    this._caveAmount = 0;
    // Under-deck sandy cove immersion (0..1): sea-level rain hitting open water
    // (primary) + overhead wooden deck planks + subtle back-rock alcove echo.
    this._underDeckAmount = 0;
    this._underDeckProfile = {
      seaWide: 1.0,
      seaClose: 1.0,
      woodOverhead: 1.0,
      eaveDrip: 1.0,
      rockEcho: 1.0,
    };
    this._burlapProfile = {
      cloth: 1.0,
      rock: 1.0,
      seaDuck: 1.0,
    };
    // Moored covered fishing raft & fine-sand reef cove acoustics:
    // oilcloth canvas + stretched rain-awning tarp + close sea-surface rain.
    this._raftAmount = 0;
    this._raftProfile = {
      canvas: 1.0,
      tarp: 1.0,
      seaRain: 1.0,
      closeWater: 1.0,
      coveEcho: 0.35,
    };
    // Chapter XI: Cliff Lighthouse Headland acoustics (100 m sea cliff gale,
    // expedition rain-fly tent + crackling campfire, modern glass lighthouse,
    // and density-driven coastal forest rain-on-leaves canopy).
    this._headlandAmount = 0;
    this._headlandProfile = {
      tent: 0.0,
      lighthouse: 0.0,
      fire: 0.0,
      gale: 0.5,
      forest: 0.0,
      forestOverhead: 0.0,
    };

    // Sleep-grade user soundscape mixer overrides (all neutral at default so
    // the spatial scene mix works out-of-the-box, while letting listeners
    // sculpt their ideal sleep rain balance).
    this._mixer = {
      rain: 1.0,       // 0..1.6 overall rain curtain density & level
      surface: 1.15,   // 0..1.8 roof / umbrella / leaf / glass surface patter
      seaWind: 0.85,   // 0..1.5 ocean surf & coastal wind
      fire: 1.0,       // 0..1.6 stove & hearth embers
      thunder: 0.55,   // 0..1.4 distant thunder level (0 = silent pure rain)
      warmth: 0.62,    // 0..1   0 = crisp airy rain, 1 = deep velvet sleep tone
      reverb: 1.0,     // 0..1.6 spatial envelopment / room depth
    };

    // Sleep timer master fade multiplier (1 = awake, smoothly fades to 0).
    this._sleepFade = 1.0;

    // Decoded CC0 canopy texture recordings (layered *under* the procedural
    // impacts as overlapping grains; procedural audio is never replaced).
    this._canopySamplesRequested = false;
    this._canopySamples = null;
    this._canopySamplesPromise = null;
    this._canopyPlayers = null;
  }

  // ------------------------------------------------------------------ public

  /** True once init() has built the graph and started the loops. */
  get ready() {
    return this._ready === true;
  }

  get muted() {
    return this._muted;
  }

  set muted(value) {
    this.setMuted(value);
  }

  /** Convenience property mirror of setVolume(); the documented API is the method. */
  get volume() {
    return this._volume;
  }

  set volume(v01) {
    this.setVolume(v01);
  }

  getMuted() {
    return this._muted;
  }

  /**
   * Pre-compute all procedural stereo PCM buffers off-gesture while the title
   * screen is showing (no AudioContext required). When init() is later called
   * on user click, buffers are copied into Web Audio in < 3 ms instead of
   * stalling the first frames.
   */
  async prewarm({ sampleRate = 48000, onProgress = null } = {}) {
    if (this._disposed) return;
    if (this._prebakedPcm && this._prebakedPcm.sampleRate === sampleRate) {
      onProgress?.(1);
      return;
    }
    if (this._prewarmPromise) return this._prewarmPromise;
    this._prewarmPromise = (async () => {
      try {
        const pcm = await this._generatePcmSet(sampleRate, onProgress);
        if (!this._disposed && pcm) this._prebakedPcm = pcm;
      } catch (_) {
        /* non-fatal; init() will generate lazily if needed */
      } finally {
        this._prewarmPromise = null;
      }
    })();
    return this._prewarmPromise;
  }

  /**
   * Build the audio context and start continuous beds. Must be called from a
   * user gesture. Idempotent and never throws: a construction failure sets
   * `failed` and resolves.
   */
  async init() {
    if (this._disposed) return;
    if (this._initPromise) {
      // Idempotent fast path, but still try to recover a context that an
      // autoplay policy or OS interruption left suspended.
      await this._initPromise;
      if (this._ready && this._ctx && this._ctx.state !== 'running' && typeof this._ctx.resume === 'function') {
        try {
          const resumed = this._ctx.resume();
          if (resumed && typeof resumed.then === 'function') {
            resumed.then(() => this._fadeInAfterResume()).catch(() => {});
          } else {
            this._fadeInAfterResume();
          }
        } catch (e) {
          /* ignore */
        }
      }
      return;
    }
    this._initPromise = this._boot();
    return this._initPromise;
  }

  /** Smooth master volume, 0..1. */
  setVolume(v01) {
    const n = Number(v01);
    if (Number.isFinite(n)) this._volume = clamp01(n);
    this._applyMaster(0.08);
  }

  /** Smooth mute / unmute. */
  setMuted(bool) {
    this._muted = !!bool;
    this._applyMaster(0.05);
  }

  /**
   * Morph into a scene over roughly 2.5 s. Accepts a preset id string, a full
   * preset object, or a partial object (unknown keys ignored).
   */
  setScene(preset) {
    let incoming = null;
    if (typeof preset === 'string') {
      const named = STORM_PRESETS[preset];
      if (!named) return;
      incoming = named;
    } else if (preset && typeof preset === 'object') {
      incoming = preset;
    }
    if (!incoming) return;

    const id = typeof incoming.id === 'string' ? incoming.id : this._scene.id;
    const previousId = this._scene.id;
    const namedBase = STORM_PRESETS[id] || {};
    const next = { ...DEFAULT_SCENE, ...namedBase, id };

    // Only copy known numeric fields; everything else is deliberately ignored.
    for (const key of SCENE_KEYS) {
      const value = incoming[key];
      if (typeof value === 'number' && Number.isFinite(value)) {
        next[key] = clamp01(value);
      }
    }

    this._scene = next;
    // A new chapter resets the "engaged at the window" foreground level; the
    // physical open/closed state itself is deliberately preserved. Pose
    // changes within one chapter (sit/stand) must not drop an engaged window.
    if (id !== previousId) this._windowEngaged = false;
    if (this._ctx && this._ready) this._applyMix(0.8); // ~95% in 2.4 s
  }

  /**
   * Live weather tweak without resetting the scene. Only storm/rain/wind/sea
   * are honoured here. Throttled so a per-frame caller cannot flood the
   * AudioParam automation queues.
   */
  setStorm(updates) {
    if (!updates || typeof updates !== 'object') return;
    let changed = false;
    for (const key of ['storm', 'rain', 'wind', 'sea']) {
      const value = updates[key];
      if (typeof value === 'number' && Number.isFinite(value)) {
        this._scene[key] = clamp01(value);
        changed = true;
      }
    }
    if (!changed || !this._ctx || !this._ready) return;

    const now = this._ctx.currentTime;
    if (now - this._lastStormApply < 0.1) return; // max 10 updates/s
    this._lastStormApply = now;
    this._applyMix(0.7);
  }

  /**
   * Fire loudness follows the player: 1 = at the hearth, 0 = far away. The
   * value is intentionally cheap to call every frame; it only writes the bus
   * about twelve times a second. `setScene()` still supplies the per-chapter
   * fire character, this just scales its distance.
   */
  setFireProximity(amount) {
    const next = clamp01(Number(amount));
    this._fireProximity = Number.isFinite(next) ? next : 0;
    if (!this._ctx || !this._ready || this._disposed || !this._nodes) return;
    const now = this._ctx.currentTime;
    if (now - this._lastFireApply < 0.08) return;
    this._lastFireApply = now;
    const s = this._scene;
    const target = s.fire > 0.05 ? s.fire * this._fireProximity * this._mixer.fire : 0;
    try {
      this._nodes.fireBus.gain.setTargetAtTime(target, now, 0.25);
    } catch (e) {
      /* ignore */
    }
  }

  /**
   * Update user sleep-soundscape mixer overrides smoothly without glitches.
   * Accepted keys: rain, surface, seaWind, fire, thunder, warmth, reverb.
   */
  setMixer(partial = {}) {
    if (!partial || typeof partial !== 'object') return;
    const limits = {
      rain: [0, 1.6],
      surface: [0, 1.8],
      seaWind: [0, 1.5],
      fire: [0, 1.6],
      thunder: [0, 1.4],
      warmth: [0, 1.0],
      reverb: [0, 1.6],
    };
    let changed = false;
    for (const [key, [lo, hi]] of Object.entries(limits)) {
      if (partial[key] !== undefined) {
        const val = Number(partial[key]);
        if (Number.isFinite(val)) {
          const next = clamp(val, lo, hi);
          if (Math.abs(next - this._mixer[key]) > 1e-4) {
            this._mixer[key] = next;
            changed = true;
          }
        }
      }
    }
    if (changed && this._ctx && this._ready && !this._disposed) {
      this._applyMix(0.32);
      this._applyMasterTone(0.32);
    }
  }

  getMixer() {
    return { ...this._mixer };
  }

  /** Smooth sleep-timer fade multiplier, 0..1. */
  setSleepFade(gain01 = 1) {
    const n = Number(gain01);
    if (!Number.isFinite(n)) return;
    this._sleepFade = clamp01(n);
    if (!this._ctx || !this._nodes || !this._nodes.sleepFade) return;
    try {
      this._nodes.sleepFade.gain.setTargetAtTime(this._sleepFade, this._ctx.currentTime, 0.18);
    } catch (e) {
      /* ignore */
    }
  }

  /** Rock-cave interior acoustics (0 = outside/cabin, 1 = inside sea-cliff cave). */
  setCave(amount = 0) {
    const next = clamp01(Number(amount));
    if (!Number.isFinite(next) || Math.abs(next - this._caveAmount) < 1e-4) return;
    this._caveAmount = next;
    this._applyEnvironment(0.65);
  }

  /** Under-deck sandy cove acoustics: rain hitting sea (lead) + overhead wood deck + back rock echo. */
  setUnderDeck(amount = 0, profile = null) {
    const next = clamp01(Number(amount));
    if (!Number.isFinite(next)) return;
    let profChanged = false;
    if (profile && typeof profile === 'object') {
      const p = this._underDeckProfile;
      for (const k of ['seaWide', 'seaClose', 'woodOverhead', 'eaveDrip', 'rockEcho']) {
        if (profile[k] !== undefined && Number.isFinite(Number(profile[k]))) {
          const v = clamp(Number(profile[k]), 0, 2.2);
          if (Math.abs(v - p[k]) > 0.015) {
            p[k] = v;
            profChanged = true;
          }
        }
      }
    }
    if (Math.abs(next - this._underDeckAmount) < 1e-4 && !profChanged) return;
    this._underDeckAmount = next;
    this._applyEnvironment(0.65);
  }

  /** Sculpt burlap-terrace spatial mix (cloth body, wet boulder rock drips, sea ducking). */
  setBurlapProfile(profile = null) {
    if (!profile || typeof profile !== 'object') return;
    let changed = false;
    const p = this._burlapProfile;
    for (const k of ['cloth', 'rock', 'seaDuck']) {
      if (profile[k] !== undefined && Number.isFinite(Number(profile[k]))) {
        const v = clamp(Number(profile[k]), 0, 2.2);
        if (Math.abs(v - p[k]) > 0.01) {
          p[k] = v;
          changed = true;
        }
      }
    }
    if (changed) this._applyEnvironment(0.5);
  }

  /** Moored fishing raft & fine-sand reef cove acoustics (canvas + rain-awning tarp + sea rain). */
  setRaft(amount = 0, profile = null) {
    const next = clamp01(Number(amount));
    if (!Number.isFinite(next)) return;
    let profChanged = false;
    if (profile && typeof profile === 'object') {
      const p = this._raftProfile;
      for (const k of ['canvas', 'tarp', 'seaRain', 'closeWater', 'coveEcho']) {
        if (profile[k] !== undefined && Number.isFinite(Number(profile[k]))) {
          const v = clamp(Number(profile[k]), 0, 2.2);
          if (Math.abs(v - p[k]) > 0.01) {
            p[k] = v;
            profChanged = true;
          }
        }
      }
    }
    if (Math.abs(next - this._raftAmount) < 1e-4 && !profChanged) return;
    this._raftAmount = next;
    this._applyEnvironment(0.65);
  }

  /**
   * Chapter XI Cliff Lighthouse Headland spatial acoustics:
   * - tent: taut expedition waterproof rain-fly drumming + close campfire crackle
   * - lighthouse: panoramic curved storm-glass rain + resonant 115 m lantern tower & gale
   * - cliff: high-altitude 90 m coastal storm wind + deep distant cliff-bottom surf
   */
  setHeadland(amount = 0, profile = null) {
    const next = clamp01(Number(amount));
    if (!Number.isFinite(next)) return;
    let profChanged = false;
    if (profile && typeof profile === 'object') {
      const p = this._headlandProfile;
      for (const k of ['tent', 'lighthouse', 'fire', 'gale', 'forest', 'forestOverhead']) {
        if (profile[k] !== undefined && Number.isFinite(Number(profile[k]))) {
          const v = clamp(Number(profile[k]), 0, k === 'forestOverhead' ? 1.0 : 2.0);
          if (Math.abs(v - p[k]) > 0.01) {
            p[k] = v;
            profChanged = true;
          }
        }
      }
    }
    if (Math.abs(next - this._headlandAmount) < 1e-4 && !profChanged) return;
    this._headlandAmount = next;
    this._applyEnvironment(0.6);
  }

  /**
   * Synthesized thunder. intensity 0..1 (near strikes add a crack; distant
   * ones are almost all low rumble), delaySec 0..30, pan -1..1.
   */
  thunder(intensity = 0.8, delaySec = 0, pan = 0) {
    if (!this._ready || this._disposed || !this._ctx) return;
    const thScale = this._mixer.thunder;
    if (thScale <= 0.01) return;
    const i = clamp((Number.isFinite(Number(intensity)) ? Number(intensity) : 0.8) * thScale, 0, 1);
    const delay = clamp(Number.isFinite(Number(delaySec)) ? Number(delaySec) : 0, 0, 30);
    const p = clamp(Number.isFinite(Number(pan)) ? Number(pan) : 0, -1, 1);
    this._thunderAt(i, p, delay);
  }

  /**
   * A very distant leviathan moan. Deliberately quiet, slow and high-passed:
   * no sub-bass "drum" transient, and its dedicated creature compressor keeps
   * it from ever driving the rain or the master.
   */
  leviathanCall() {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const now = ctx.currentTime + 0.05;
    const panner = this._panner(rand(-0.8, 0.8));
    const bus = this._nodes.creatureBus;
    if (!panner || !bus) return;

    panner.connect(bus);
    // Mostly wet: it should read as weather far out at sea, not a close creature.
    const send = this._gain(0.85 + rand(0, 0.1));
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const nodes = [panner, send];
    const sources = [];

    const f0 = rand(46, 60);
    const dur = rand(8, 12);
    const peak = rand(0.028, 0.05);

    // Dark moving formant, slow downward drift. The high-pass removes the
    // subsonic pressure that used to read as a chest thump.
    const lp = this._filter('lowpass', rand(190, 300), 2.2);
    lp.frequency.setValueAtTime(rand(260, 360), now);
    lp.frequency.exponentialRampToValueAtTime(rand(150, 210), now + dur * 0.75);
    const hp = this._filter('highpass', 42, 0.7);
    lp.connect(hp);

    // Long, gentle swell that never becomes a startle, then an explicit
    // exponential fade so the voices reach silence before they are stopped.
    const env = this._gain(0.0001);
    const attack = rand(2.8, 4.2);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + attack);
    env.gain.setTargetAtTime(peak * 0.7, now + attack + 0.15, 1.2);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    hp.connect(env);
    env.connect(panner);

    // Detuned voices, all above the old sub region.
    const voice = (type, mult, level) => {
      const o = ctx.createOscillator();
      o.type = type;
      const f = f0 * mult;
      o.frequency.setValueAtTime(f, now);
      o.frequency.exponentialRampToValueAtTime(f * rand(1.12, 1.25), now + dur * 0.3);
      o.frequency.exponentialRampToValueAtTime(f * rand(0.7, 0.82), now + dur * 0.82);
      const g = this._gain(level);
      o.connect(g);
      g.connect(lp);
      o.start(now);
      o.stop(now + dur + 0.2);
      nodes.push(o, g);
      sources.push(o);
      return o;
    };
    const v1 = voice('sine', 1, 1.0);
    const v2 = voice('triangle', 2.01, 0.2);
    const v3 = voice('sine', 1.5, 0.16);
    const v4 = voice('sine', 2.5, 0.08);
    nodes.push(lp, hp, env);

    // Slow vibrato on every voice.
    const vib = ctx.createOscillator();
    vib.type = 'sine';
    vib.frequency.value = rand(0.12, 0.22);
    const vibDepth = this._gain(rand(0.5, 1.2));
    vib.connect(vibDepth);
    for (const voiceNode of [v1, v2, v3, v4]) vibDepth.connect(voiceNode.frequency);
    vib.start(now);
    vib.stop(now + dur + 0.2);
    nodes.push(vib, vibDepth);
    sources.push(vib);

    // Faint breath of water moving over its back.
    const noise = ctx.createBufferSource();
    noise.buffer = this._buffers.white;
    noise.loop = true;
    noise.playbackRate.value = rand(0.4, 0.6);
    const nbp = this._filter('bandpass', rand(220, 380), 4.5);
    const ng = this._gain(0.0001);
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(peak * 0.06, now + 2.5);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.85);
    noise.connect(nbp);
    nbp.connect(ng);
    ng.connect(env);
    noise.start(now, rand(0, 5));
    noise.stop(now + dur + 0.2);
    nodes.push(noise, nbp, ng);
    sources.push(noise);

    this._onAllEnded(sources, nodes);
  }

  /** Short, randomised wooden/rope creak. */
  woodCreak() {
    this._creak(1, false);
  }

  /**
   * A few seconds of stronger wind + rain plus a whoosh and, under the
   * umbrella, fabric flaps. power 0.1..2.
   */
  rainGust(power = 1) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const p = clamp(Number.isFinite(Number(power)) ? Number(power) : 1, 0.05, 2);
    const now = ctx.currentTime;
    const nodes = this._nodes;

    // Swell the wind; do NOT automate the rain gain here. Chrome/Web Audio's
    // `cancelAndHoldAtTime` can hold a stale value from the previous gust's
    // long `setTargetAtTime` curve, which made the rain-gust gain jump to the
    // 0.02 floor and slowly ramp back up — exactly the "rain cuts out for a
    // second" ghost when sitting still at the top terrace. The rain bed stays
    // at unity; the whoosh below still carries the gust physically.
    const dur = 2.4 + 2.0 * p;
    this._pulseParam(nodes.windGust.gain, 1 + 0.4 * p, 0.5 + 0.35 * p, dur * 0.35, 1.1);
    this._pulseParam(nodes.windWhistleBoost.gain, 1 + 1.3 * p, 0.7, dur * 0.35, 1.4);

    // Panned whoosh through the rigging.
    const panner = this._panner(rand(-0.8, 0.8));
    if (!panner) return;
    const bus = nodes.windBus;
    panner.connect(bus);
    const send = this._gain(0.15);
    panner.connect(send);
    send.connect(nodes.reverbSend);

    const src = ctx.createBufferSource();
    src.buffer = this._buffers.pink;
    src.playbackRate.value = rand(0.8, 1.2);
    const bp = this._filter('bandpass', 600, 1.1);
    bp.frequency.setValueAtTime(rand(280, 430), now);
    bp.frequency.exponentialRampToValueAtTime(rand(720, 1100), now + dur * 0.4);
    bp.frequency.exponentialRampToValueAtTime(rand(230, 380), now + dur);
    const g = this._gain(0.0001);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.024 + 0.03 * p, now + 0.6 + 0.3 * p);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(panner);
    src.start(now, rand(0, 5));
    src.stop(now + dur + 0.1);
    this._onAllEnded([src], [panner, send, src, bp, g]);

    // Physical reactions: umbrella flaps, stressed wood.
    if (this._bigCanopyAmount() > 0.2) {
      this._later(() => {
        if (this._ready && this._bigCanopyAmount() > 0.2) {
          this._umbrellaFlap(p * 0.8);
        }
      }, rand(150, 1100));
      this._later(() => {
        if (this._ready && this._bigCanopyAmount() > 0.2) {
          this._canvasImpact(0.8 + rand(0, 0.6), true);
        }
      }, rand(180, 1400));
    }
    if (this._scene.mast > 0.1 && Math.random() < 0.7) {
      this._later(() => this._creak(0.8, false), rand(200, 1300));
    }
    if (this._bridgeAmbience > 0.1 && Math.random() < 0.45) {
      this._later(() => this._bridgeCreak(0.25 + p * 0.2), rand(220, 1200));
    }
    if (this._effectiveInside() > 0.3 && Math.random() < 0.45) {
      this._later(() => this._windowFrameCreak(), rand(250, 1600));
    }
  }

  /** One randomised water droplet plink. */
  drip() {
    this._drip(1);
  }

  /**
   * Soft wooden-deck footstep. A filtered noise thump + a little board knock
   * and a tiny dry creak, all randomised per call. indoor=true darkens and
   * warms it and adds a touch more room; very quiet, never a game click.
   */
  footstep(strength = 0.55, indoor = false) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const st = clamp(Number.isFinite(Number(strength)) ? Number(strength) : 0.55, 0.05, 1.5);
    const sceneInside = this._effectiveInside();
    const insideAmt = clamp01((indoor ? 0.7 : 0) + sceneInside * 0.3);
    const level = st * (indoor ? 0.95 : 1);

    // The walker's real side of the hut wall is a free indoor/outdoor sensor.
    // Use it to foreground the window detail whenever the player is truly
    // inside, even in a chapter whose overall mix is deck-perspective.
    if (indoor && !this._windowEngaged) {
      this._windowEngaged = true;
      this._applyMix(0.7);
    } else if (!indoor && this._windowEngaged && sceneInside < 0.3) {
      this._windowEngaged = false;
      this._applyMix(0.8);
    }

    const now = ctx.currentTime + rand(0.008, 0.03);
    const panner = this._panner(rand(-0.35, 0.35));
    const bus = this._nodes.oneShotBus;
    if (!panner || !bus) return;

    const nodes = [panner];
    const sources = [];

    // Indoor steps lose their top end; a little extra reverb sells the room.
    const tone = this._filter('lowpass', 5200 * Math.pow(0.25, insideAmt), 0.7);
    const send = this._gain(0.1 + 0.12 * insideAmt);
    tone.connect(panner);
    panner.connect(bus);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    nodes.push(tone, send);

    // 1) Low, soft body of the sole meeting the plank (brown noise thud).
    const body = ctx.createBufferSource();
    body.buffer = this._buffers.brown;
    body.playbackRate.value = rand(0.85, 1.15);
    const bodyLP = this._filter('lowpass', rand(180, 280) + 260 * (1 - insideAmt), 0.8);
    const bodyG = this._gain(0.0001);
    const bodyPeak = (0.03 + 0.09 * level) * rand(0.85, 1.15);
    const bodyEnd = now + rand(0.11, 0.18);
    bodyG.gain.setValueAtTime(0.0001, now);
    bodyG.gain.linearRampToValueAtTime(bodyPeak, now + rand(0.006, 0.012));
    bodyG.gain.exponentialRampToValueAtTime(0.0001, bodyEnd);
    body.connect(bodyLP);
    bodyLP.connect(bodyG);
    bodyG.connect(tone);
    body.start(now, rand(0, 7));
    body.stop(bodyEnd + 0.03);
    nodes.push(body, bodyLP, bodyG);
    sources.push(body);

    // 2) Mid board knock: the heel/toe exciting the deck.
    const knock = ctx.createBufferSource();
    knock.buffer = this._buffers.pink;
    knock.playbackRate.value = rand(0.75, 1.3);
    const knockBP = this._filter('bandpass', rand(300, 560), rand(1.1, 2.0));
    knockBP.frequency.setValueAtTime(rand(340, 620), now);
    knockBP.frequency.exponentialRampToValueAtTime(rand(180, 320), now + rand(0.05, 0.09));
    const knockG = this._gain(0.0001);
    const knockPeak = (0.018 + 0.05 * level) * rand(0.75, 1.2);
    const knockEnd = now + rand(0.06, 0.11);
    knockG.gain.setValueAtTime(0.0001, now);
    knockG.gain.linearRampToValueAtTime(knockPeak, now + rand(0.004, 0.01));
    knockG.gain.exponentialRampToValueAtTime(0.0001, knockEnd);
    knock.connect(knockBP);
    knockBP.connect(knockG);
    knockG.connect(tone);
    knock.start(now, rand(0, 7));
    knock.stop(knockEnd + 0.03);
    nodes.push(knock, knockBP, knockG);
    sources.push(knock);

    // 3) A barely-there dry creak as the board settles under the weight.
    const creakAt = now + rand(0.008, 0.045);
    const creak = ctx.createBufferSource();
    creak.buffer = this._buffers.white;
    creak.playbackRate.value = rand(0.65, 1.0);
    const creakBP = this._filter('bandpass', rand(720, 1500), rand(7, 12));
    const creakG = this._gain(0.0001);
    const creakPeak = (0.008 + 0.02 * level) * rand(0.7, 1.1);
    const creakEnd = creakAt + rand(0.04, 0.08);
    creakG.gain.setValueAtTime(0.0001, creakAt);
    creakG.gain.linearRampToValueAtTime(creakPeak, creakAt + 0.006);
    creakG.gain.exponentialRampToValueAtTime(0.0001, creakEnd);
    creak.connect(creakBP);
    creakBP.connect(creakG);
    creakG.connect(tone);
    creak.start(creakAt, rand(0, 7));
    creak.stop(creakEnd + 0.03);
    nodes.push(creak, creakBP, creakG);
    sources.push(creak);

    this._onAllEnded(sources, nodes);
  }

  /**
   * Tiny metal/glass lantern switch. A soft high click + a near-inaudible
   * glass ring, then a short wick/air breath (warmer and slightly longer when
   * switching the lamp on). Deliberately very quiet.
   */
  lampSwitch(on = false) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const isOn = !!on;
    const now = ctx.currentTime + rand(0.005, 0.02);
    const panner = this._panner(rand(-0.22, 0.22));
    const bus = this._nodes.oneShotBus;
    if (!panner || !bus) return;

    const nodes = [panner];
    const sources = [];
    const send = this._gain(0.07);
    panner.connect(bus);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    nodes.push(send);

    // 1) The latch: a short, damped metal/glass tick.
    const click = ctx.createBufferSource();
    click.buffer = this._buffers.white;
    click.playbackRate.value = rand(1.6, 2.6);
    const clickHP = this._filter('highpass', rand(1600, 2400), 0.7);
    const clickBP = this._filter('bandpass', rand(2600, 4200), rand(1.5, 3));
    const clickG = this._gain(0.0001);
    const clickPeak = rand(0.018, 0.03);
    const clickEnd = now + rand(0.02, 0.045);
    clickG.gain.setValueAtTime(0.0001, now);
    clickG.gain.linearRampToValueAtTime(clickPeak, now + 0.002);
    clickG.gain.exponentialRampToValueAtTime(0.0001, clickEnd);
    click.connect(clickHP);
    clickHP.connect(clickBP);
    clickBP.connect(clickG);
    clickG.connect(panner);
    click.start(now, rand(0, 7));
    click.stop(clickEnd + 0.02);
    nodes.push(click, clickHP, clickBP, clickG);
    sources.push(click);

    // 2) Glass ring: almost subliminal, just enough to feel the lantern.
    const ring = ctx.createOscillator();
    ring.type = 'sine';
    const ringF = rand(2600, 3800);
    ring.frequency.setValueAtTime(ringF, now);
    ring.frequency.exponentialRampToValueAtTime(ringF * rand(0.96, 0.99), now + 0.08);
    const ringG = this._gain(0.0001);
    const ringEnd = now + rand(0.05, 0.1);
    ringG.gain.setValueAtTime(0.0001, now);
    ringG.gain.linearRampToValueAtTime(rand(0.003, 0.006), now + 0.003);
    ringG.gain.exponentialRampToValueAtTime(0.0001, ringEnd);
    ring.connect(ringG);
    ringG.connect(panner);
    ring.start(now);
    ring.stop(now + 0.15);
    nodes.push(ring, ringG);
    sources.push(ring);

    // 3) Wick/air: a warm catch when lighting, a shorter whisper when dousing.
    const airAt = now + rand(0.012, 0.03);
    const air = ctx.createBufferSource();
    air.buffer = this._buffers.pink;
    air.playbackRate.value = rand(0.5, 0.8);
    const airBP = this._filter(
      'bandpass',
      isOn ? rand(380, 700) : rand(250, 480),
      rand(0.8, 1.5)
    );
    const airG = this._gain(0.0001);
    const airDur = isOn ? rand(0.16, 0.28) : rand(0.09, 0.16);
    const airPeak = (isOn ? 0.009 : 0.006) + rand(0, 0.003);
    airG.gain.setValueAtTime(0.0001, airAt);
    airG.gain.linearRampToValueAtTime(airPeak, airAt + rand(0.02, 0.04));
    airG.gain.exponentialRampToValueAtTime(0.0001, airAt + airDur);
    air.connect(airBP);
    airBP.connect(airG);
    airG.connect(panner);
    air.start(airAt, rand(0, 7));
    air.stop(airAt + airDur + 0.03);
    nodes.push(air, airBP, airG);
    sources.push(air);

    this._onAllEnded(sources, nodes);
  }

  /**
   * Crossfade the interior window between closed glass/room detail and the
   * bright outdoor rain bed. Roughly 1.5 s; safe before init().
   */
  setWindowOpen(open) {
    const next = !!open;
    const changed = next !== this._windowOpen;
    this._windowOpen = next;
    if (!this._ctx || !this._ready || this._disposed) return;

    // tau 0.45 s => ~95% settled in ~1.35 s: a physical sash-sized crossfade.
    this._applyMix(0.45);

    if (!changed) return;
    const now = this._ctx.currentTime;
    if (now - this._lastWindowToggleAt >= 0.28) {
      this._lastWindowToggleAt = now;
      this._windowSurge(next);
    }
  }

  /** Current physical window state (does not imply audio must be running). */
  get windowOpen() {
    return this._windowOpen;
  }

  /**
   * Quiet wooden sash creak/stick + latch click. open=true is the outward
   * scrape/latch-up gesture, false the inward clunk/latch-down.
   */
  windowLatch(open = false) {
    this._windowLatch(!!open);
  }

  /**
   * Porch umbrella physical state. The rain-on-canvas bed, its occluded
   * outside rain, and the fabric impact bus crossfade over ~1.5 s. Safe
   * before init(); the one-shot umbrellaShift()/umbrellaToggle() is separate
   * so the caller can play the mechanism exactly once per gesture.
   */
  setUmbrellaOpen(open) {
    const next = !!open;
    const changed = next !== this._umbrellaOpen;
    const engagedBefore = this._umbrellaEngaged;
    this._umbrellaOpen = next;
    this._umbrellaEngaged = true;
    if (!this._ctx || !this._ready || this._disposed) return;
    if (changed || !engagedBefore) this._applyMix(0.5);
  }

  /** Current porch umbrella state (does not imply audio must be running). */
  get umbrellaOpen() {
    return this._umbrellaOpen;
  }

  /**
   * One-shot fabric unfurl/collapse snap plus bamboo/wood shaft creak.
   * `open` selects opening (snap + rising unfurl) or closing (falling sweep).
   * Sound only; use umbrellaToggle() or setUmbrellaOpen() for the state.
   */
  umbrellaShift(open = false) {
    this._umbrellaMechanic(!!open);
  }

  /**
   * Convenience interaction callback: applies the physical state (continuous
   * crossfade) and fires the matching mechanism one-shot. Safe to call once per
   * gesture; calling setUmbrellaOpen() separately first is harmless.
   */
  umbrellaToggle(open = false) {
    this.setUmbrellaOpen(open);
    this.umbrellaShift(open);
  }

  /**
   * Quiet randomised rope/wood creak under a foot on the rope bridge.
   * Safe before init(); does nothing while the graph is absent.
   */
  bridgeCreak(strength = 0.5) {
    this._bridgeCreak(strength);
  }

  /**
   * Continuous rope/wood wind moan on the bridge, 0..1. Smoothly targeted and
   * independent of the scene mix; set 0 when leaving the bridge. Uses only the
   * existing seamless noise beds, so it has no loop edge.
   */
  setBridgeAmbience(level = 0) {
    const next = clamp01(Number(level));
    const target = Number.isFinite(next) ? next : 0;
    const changed = Math.abs(target - this._bridgeAmbience) > 1e-6;
    this._bridgeAmbience = target;
    if (!this._ctx || !this._ready || this._disposed || !changed) return;
    this._applyBridgeLevel(0.55);
  }

  /** Alias for setBridgeAmbience(); accepts the same 0..1 level. */
  bridgeWind(level = 0) {
    this.setBridgeAmbience(level);
  }

  get bridgeAmbience() {
    return this._bridgeAmbience;
  }

  /**
   * Location level for the natural leaf/bamboo refuge, 0..1, or null to fall
   * back to the scene preset (optional `shelter` field) and the outdoor-roof
   * heuristic. Very low by design: leaf patter, candle wick, and sparse
   * bamboo/shell/clay details, all on separable direct-to-mix buses.
   */
  setShelter(level = 0) {
    const next = level == null ? -1 : clamp01(Number(level));
    const target = Number.isFinite(next) ? next : -1;
    const changed = target !== this._shelterLevel;
    this._shelterLevel = target;
    if (!this._ctx || !this._ready || this._disposed || !changed) return;
    this._applyMix(0.7);
  }

  get shelterLevel() {
    return this._shelterAmount();
  }

  /**
   * Smoothly override the cabin/inside amount without changing the scene.
   * 0 = fully exposed, 1 = sealed cabin; null clears the override.
   */
  setInside(amount) {
    const next = amount == null ? -1 : clamp01(Number(amount));
    const target = Number.isFinite(next) ? next : -1;
    if (target === this._insideAmount) return;
    this._insideAmount = target;
    this._applyEnvironment(0.6);
  }

  /**
   * Smoothly override how much of the listener is under a big porch umbrella.
   * 0 = outside canopy, 1 = fully under it; null clears the override.
   * The physical setUmbrellaOpen(open) gate still applies.
   */
  setUnderCanopy(amount) {
    const next = amount == null ? -1 : clamp01(Number(amount));
    const target = Number.isFinite(next) ? next : -1;
    if (target === this._underCanopyAmount) return;
    this._underCanopyAmount = target;
    this._applyEnvironment(0.55);
  }

  /**
   * Smoothly set the refuge overhead material. Accepts a number 0..1 or a
   * material string: 'leaf' | 'palm' | 'tent' | 'tarp' | 'canvas' | 'none'.
   * Numeric amounts apply to the current material (default leaf). This drives
   * the leaf/tarp rain bed, its impacts and the tent/tarp texture layer.
   */
  setOverhead(typeOrAmount) {
    let type = this._overheadType;
    let amount = this._overheadAmount;
    let handled = false;

    if (typeOrAmount == null) {
      type = 'none';
      amount = 0;
      handled = true;
    } else if (typeof typeOrAmount === 'string') {
      const name = typeOrAmount.trim().toLowerCase().replace(/[\s_-]+/g, '');
      if (name === 'none' || name === 'open' || name === 'sky' || name === 'off') {
        type = 'none';
        amount = 0;
        handled = true;
      } else if (
        name === 'leaf' || name === 'leaves' || name === 'palm' ||
        name === 'palms' || name === 'fern' || name === 'tent' ||
        name === 'roof' || name === 'refuge' || name === 'leanto'
      ) {
        type = 'leaf';
        amount = 1;
        handled = true;
      } else if (
        name === 'tarp' || name === 'canvas' || name === 'sail' ||
        name === 'tarpaulin'
      ) {
        type = 'tarp';
        amount = 1;
        handled = true;
      } else if (
        name === 'glass' || name === 'skylight' || name === 'glassroof' ||
        name === 'glasscanopy'
      ) {
        type = 'glass';
        amount = 1;
        handled = true;
      } else if (
        name === 'tin' || name === 'metal' || name === 'tinroof' ||
        name === 'metalroof' || name === 'corrugated' || name === 'iron' ||
        name === 'sheetmetal'
      ) {
        type = 'tin';
        amount = 1;
        handled = true;
      } else if (
        name === 'burlap' || name === 'linen' || name === 'cloth' ||
        name === 'woven' || name === 'hemp' || name === 'jute'
      ) {
        type = 'burlap';
        amount = 1;
        handled = true;
      } else if (
        name === 'umbrella' || name === 'bigumbrella' || name === 'canopy' ||
        name === 'porch'
      ) {
        // Convenience alias: this slot is a big umbrella, whose amount is
        // controlled by setUnderCanopy(); clear any refuge-roof material.
        if (this._underCanopyAmount === 1 && this._overheadType === 'none') return;
        this._overheadType = 'none';
        this._overheadAmount = 0;
        this._underCanopyAmount = 1;
        this._applyEnvironment(0.6);
        return;
      } else if (name === 'personal' || name === 'handheld') {
        this.setPersonalUmbrella(true);
        return;
      } else {
        const numeric = Number(name);
        if (Number.isFinite(numeric)) typeOrAmount = numeric;
      }
    }

    if (typeof typeOrAmount === 'number' && Number.isFinite(typeOrAmount)) {
      amount = clamp01(typeOrAmount);
      if (amount <= 0) type = 'none';
      else if (type === 'none') type = 'leaf';
      handled = true;
    } else if (
      typeOrAmount && typeof typeOrAmount === 'object' &&
      typeof typeOrAmount.type === 'string'
    ) {
      const name = typeOrAmount.type.trim().toLowerCase().replace(/[\s_-]+/g, '');
      if (name === 'tarp' || name === 'canvas' || name === 'sail') type = 'tarp';
      else if (name === 'glass' || name === 'skylight' || name === 'glassroof') type = 'glass';
      else if (name === 'tin' || name === 'metal' || name === 'tinroof' || name === 'metalroof') type = 'tin';
      else if (name === 'burlap' || name === 'linen' || name === 'cloth' || name === 'woven') type = 'burlap';
      else if (name === 'none' || name === 'open') type = 'none';
      else type = 'leaf';
      amount = typeOrAmount.amount == null
        ? (type === 'none' ? 0 : 1)
        : clamp01(Number(typeOrAmount.amount));
      if (!Number.isFinite(amount)) amount = type === 'none' ? 0 : 1;
      if (amount <= 0) type = 'none';
      handled = true;
    }

    if (!handled) return;
    if (type === this._overheadType && Math.abs(amount - this._overheadAmount) < 1e-6) {
      return;
    }
    this._overheadType = type;
    this._overheadAmount = type === 'none' ? 0 : clamp01(amount);
    this._applyEnvironment(0.6);
  }

  /**
   * Handheld personal umbrella. The rain-on-canvas bed, occluded outside rain,
   * and its distinct close impacts crossfade over ~1.5 s. Opens/closes with a
   * small fabric/shaft gesture when the state actually changes.
   */
  setPersonalUmbrella(open) {
    const next = !!open;
    const changed = next !== this._personalOpen;
    const engagedBefore = this._personalEngaged;
    this._personalOpen = next;
    this._personalEngaged = true;
    if (!this._ctx || !this._ready || this._disposed) return;
    if (!changed && engagedBefore) return;
    this._applyMix(0.5);
    if (changed) this._personalMechanic(next);
  }

  get personalUmbrellaOpen() {
    return this._personalOpen;
  }

  /** Alias getter matching the setter's name. */
  get personalUmbrella() {
    return this._personalOpen;
  }

  /**
   * How exposed the handheld personal umbrella is to falling rain (0..1).
   * 0 when indoors, inside the cave, or under any roof/big canopy; 1 in open rain.
   * Opening/closing the umbrella indoors still plays the fabric mechanism sound,
   * while rain hitting the umbrella is strictly gated by exposure.
   */
  setPersonalUmbrellaExposure(amount01 = 1) {
    const next = clamp01(Number(amount01));
    if (!Number.isFinite(next)) return;
    const prev = this._personalExposure;
    this._personalExposure = next;
    if (!this._ctx || !this._ready || this._disposed) return;
    if (Math.abs(next - prev) < 0.02) return;
    const now = this._ctx.currentTime;
    if (now - this._lastPersonalExpApply < 0.08) return;
    this._lastPersonalExpApply = now;
    this._applyMix(0.35);
  }

  get personalUmbrellaExposure() {
    return this._personalExposure;
  }

  /** True once at least one CC0 canopy texture decoded. */
  get canopySamplesReady() {
    return !!(this._canopySamples && Object.keys(this._canopySamples).length);
  }

  /** Stop everything and close the context. */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._ready = false;

    if (this._schedulerId != null) {
      clearInterval(this._schedulerId);
      this._schedulerId = null;
    }
    for (const id of this._timers) clearTimeout(id);
    this._timers.clear();

    if (this._onVisibility && typeof document !== 'undefined') {
      try {
        document.removeEventListener('visibilitychange', this._onVisibility);
      } catch (e) {
        /* ignore */
      }
    }
    this._onVisibility = null;

    for (const src of this._sources) {
      try {
        src.stop();
      } catch (e) {
        /* already stopped / never started */
      }
    }
    this._sources.length = 0;

    const ctx = this._ctx;
    this._ctx = null;
    this._nodes = null;
    this._buffers = null;

    if (ctx) {
      try {
        const closing = ctx.close();
        if (closing && typeof closing.catch === 'function') closing.catch(() => {});
      } catch (e) {
        /* ignore */
      }
    }
  }

  // --------------------------------------------------------------- lifecycle

  async _boot() {
    try {
      const Ctor =
        typeof window !== 'undefined'
          ? window.AudioContext || window.webkitAudioContext
          : null;
      if (!Ctor) throw new Error('Web Audio API unavailable');

      let ctx;
      try {
        ctx = new Ctor({ latencyHint: 'interactive' });
      } catch (e) {
        ctx = new Ctor();
      }
      this._ctx = ctx;

      // Safari can lose the "user gesture" permission while we generate
      // buffers; kick resume() synchronously, inside the original gesture.
      try {
        const early = ctx.resume();
        if (early && typeof early.catch === 'function') early.catch(() => {});
      } catch (e) {
        /* ignore */
      }

      // Generating the seamless noise/grain beds takes a moment; yield between
      // buffers so a boot screen animation can keep painting.
      await this._buildBuffers();
      if (this._disposed || !this._ctx) return;

      this._buildGraph();
      if (this._disposed) return;

      this._installVisibility();
      this._startScheduler();

      try {
        await ctx.resume();
      } catch (e) {
        // Not necessarily fatal; a later gesture / visibility change retries.
      }

      // dispose() may have raced with the resume await.
      if (this._disposed || !this._ctx) return;

      this._ready = true;
      this._startedAt = ctx.currentTime;
      this._nextWaveAt = ctx.currentTime + rand(1.5, 3.5);
      this._applyMix(0.35); // soft fade-in of the beds
      this._applyMasterTone(0.35);
      this._applyBridgeLevel(0.25);
      this._applyMaster(0.7); // fade the whole scene up from silence
      // Decode the CC0 recordings in the background; the storm is already
      // running, so a slow Opus decode never blocks the first sample.
      this._loadCanopySamples().catch(() => {});
    } catch (error) {
      this.failed = true;
      this._ready = false;

      // Best-effort teardown: a failed boot must not leave a scheduler or
      // visibility listener running for the rest of the page's life.
      if (this._schedulerId != null) {
        clearInterval(this._schedulerId);
        this._schedulerId = null;
      }
      for (const id of this._timers) clearTimeout(id);
      this._timers.clear();
      if (this._onVisibility && typeof document !== 'undefined') {
        try {
          document.removeEventListener('visibilitychange', this._onVisibility);
        } catch (e) {
          /* ignore */
        }
      }
      this._onVisibility = null;
      for (const src of this._sources) {
        try {
          src.stop();
        } catch (e) {
          /* ignore */
        }
      }
      this._sources.length = 0;
      this._nodes = null;
      this._buffers = null;

      if (this._ctx) {
        const broken = this._ctx;
        this._ctx = null;
        try {
          const closing = broken.close();
          if (closing && typeof closing.catch === 'function') closing.catch(() => {});
        } catch (e) {
          /* ignore */
        }
      }
    }
  }

  _installVisibility() {
    if (typeof document === 'undefined' || !document.addEventListener) return;
    this._onVisibility = () => {
      if (!this._ctx || this._disposed) return;
      const hidden = document.visibilityState
        ? document.visibilityState === 'hidden'
        : !!document.hidden;
      if (hidden) {
        // Sleep use: keep the storm running when the screen locks or the tab is
        // backgrounded. The old behaviour suspended the AudioContext here,
        // which made the rain cut out abruptly and fade back in later. The
        // browser may still auto-suspend on mobile; if it does, the visible
        // path below resumes and fades back in.
        return;
      }
      if (this._ready && this._ctx.state !== 'running') {
        try {
          const p = this._ctx.resume();
          if (p && typeof p.then === 'function') {
            p.then(() => this._fadeInAfterResume()).catch(() => {});
          } else {
            this._fadeInAfterResume();
          }
        } catch (e) {
          /* ignore */
        }
      }
    };
    try {
      document.addEventListener('visibilitychange', this._onVisibility);
    } catch (e) {
      this._onVisibility = null;
    }
  }

  _startScheduler() {
    if (this._schedulerId != null) return;
    this._schedulerId = setInterval(() => {
      try {
        this._tick();
      } catch (e) {
        /* a single bad tick must never break the storm */
      }
    }, 250);
  }

  /**
   * Cheap 4 Hz seasoning. Everything probabilistic; no loops re-created here.
   */
  _tick() {
    if (!this._ready || this._disposed || !this._ctx) return;
    if (this._ctx.state !== 'running') return; // suspended while hidden
    const now = this._ctx.currentTime;
    const s = this._scene;
    const rnd = Math.random;
    const insideNow = this._effectiveInside();
    const overheadCover = Math.max(
      this._leafActivity(),
      this._glassOverheadAmount(),
      this._tinOverheadAmount(),
      this._burlapOverheadAmount(),
      this._bigCanopyAmount(),
      this._personalAmount(),
      this._underDeckAmount,
      this._raftAmount
    );

    // Droplet ticks riding on the rain. Kept sparse and delicate: rising-pitch
    // water bubbles are suppressed under overhead canopies, and inside a sea
    // cave drips stay sparse and soft so they never echo like pipe gurgling.
    const dripChance =
      this._caveAmount > 0.3
        ? 0.015 + 0.025 * s.rain
        : 0.025 + 0.065 * s.rain;
    if (s.rain > 0.04 && overheadCover < 0.2 && rnd() < dripChance) {
      this._drip(0.32 + rnd() * 0.42);
    }
    // Extra close ticks on the cabin roof while indoors.
    if (
      insideNow > 0.35 &&
      overheadCover < 0.2 &&
      s.roof > 0.1 &&
      s.rain > 0.1 &&
      rnd() < 0.015 + 0.04 * s.roof
    ) {
      this._drip(0.3 + rnd() * 0.3);
    }

    // Fire crackle bursts (silent when the player is away from the hearth).
    const fireNow = s.fire * this._fireProximity;
    if (fireNow > 0.05) {
      let count = 0;
      if (rnd() < 0.18 + 0.5 * fireNow) count += 1;
      if (rnd() < 0.06 + 0.2 * fireNow) count += 1;
      for (let k = 0; k < count; k++) this._fireCrackle(rnd() < 0.12 * fireNow);
    }

    // Interior glass: fine pane beads. The open sash keeps only stray ones.
    if (insideNow > 0.25 && overheadCover < 0.2 && s.rain > 0.12) {
      if (!this._windowOpen) {
        if (rnd() < 0.1 + 0.32 * s.rain) this._glassBead(false);
        if (rnd() < 0.01 + 0.04 * s.rain) this._glassBead(true);
      } else if (rnd() < 0.05 + 0.1 * s.rain) {
        this._glassBead(false);
      }
      if (rnd() < 0.005 + 0.012 * s.wind) this._windowFrameCreak();
    }

    // Tin/wood cabin roof detail (subtle soft rain ticks only — no random
    // rising-sine leak bucket pings that read as artificial gurgling).
    if (insideNow > 0.2 && overheadCover < 0.2 && s.roof > 0.1 && s.rain > 0.1) {
      if (rnd() < 0.01 + 0.025 * s.roof * s.rain) this._roofMetalTick();
    }

    // Big porch umbrella: damped modal drops and occasional rim drips. Uses
    // the effective canopy amount (scene / setUnderCanopy / engaged floor) so
    // explicit player state can make the impacts audible.
    const bigCanopy = this._bigCanopyAmount();
    if (bigCanopy > 0.05) {
      const canvasLoad = (0.4 + 0.6 * s.rain) * (0.55 + 0.45 * s.storm);
      if (rnd() < 0.14 + 0.45 * bigCanopy * canvasLoad) {
        this._canvasImpact(0.5 + rnd() * 0.7, rnd() < 0.08 + 0.08 * s.rain);
      }
      if (rnd() < 0.02 + 0.04 * bigCanopy) this._rimDrip();
    }

    // Fabric flaps while the big umbrella is up.
    if (bigCanopy > 0.1 && rnd() < 0.02 + 0.04 * bigCanopy) {
      this._umbrellaFlap(0.5 + rnd() * 0.6);
    }

    // Personal handheld umbrella: close, sharper rain impacts in a tight
    // stereo field — strictly gated by rain exposure (silent when sheltered).
    const personalAmt = this._personalAmount();
    if (personalAmt > 0.05 && s.rain > 0.08) {
      const personalLoad = (0.4 + 0.6 * s.rain) * (0.55 + 0.45 * s.storm) * personalAmt;
      if (rnd() < (0.12 + 0.3 * personalLoad) * personalAmt) {
        this._personalImpact((0.7 + rnd() * 0.5) * personalAmt, rnd() < 0.08 + 0.08 * s.rain);
      }
    }

    // 2nd-floor Glass skylight roof: crisp transparent-pane beads & soft body taps.
    const glassOverhead = this._glassOverheadAmount();
    if (glassOverhead > 0.05 && s.rain > 0.08) {
      const glassLoad = (0.38 + 0.62 * s.rain) * (0.62 + 0.38 * s.storm);
      if (rnd() < 0.14 + 0.36 * glassOverhead * glassLoad) {
        this._glassRoofImpact(rnd() < 0.14 + 0.12 * s.rain);
      }
    }

    // 2nd-floor Corrugated tin roof: resonant galvanized sheet drumming & pings.
    const tinOverhead = this._tinOverheadAmount();
    if (tinOverhead > 0.05 && s.rain > 0.08) {
      const tinLoad = (0.42 + 0.58 * s.rain) * (0.6 + 0.4 * s.storm);
      if (rnd() < 0.18 + 0.42 * tinOverhead * tinLoad) {
        this._tinRoofImpact(rnd() < 0.18 + 0.14 * s.rain);
      }
    }

    // Boulder 2nd-floor Woven Burlap Canopy: soft coarse-linen impacts (primary)
    // + crisp wet-rock mineral raindrop ticks off the giant boulder right beside you.
    const burlapOverhead = this._burlapOverheadAmount();
    if (burlapOverhead > 0.05 && s.rain > 0.08) {
      const bp = this._burlapProfile;
      const burlapLoad = (0.38 + 0.62 * s.rain) * (0.64 + 0.36 * s.storm);
      if (rnd() < (0.16 + 0.38 * burlapOverhead * burlapLoad) * clamp(bp.cloth, 0.25, 1.8)) {
        this._burlapRoofImpact(rnd() < 0.18 + 0.14 * s.rain);
      }
      if (rnd() < (0.10 + 0.24 * burlapOverhead * burlapLoad) * clamp(bp.rock, 0.25, 2.0)) {
        this._rockStoneDrip(0.55 + rnd() * 0.6);
      }
    }

    // Ropes / planks complaining.
    if (s.mast > 0.06 && rnd() < 0.01 + 0.05 * s.mast) this._creak(0.7 + rnd() * 0.5, false);
    if (s.interior > 0.15 && rnd() < 0.008 + 0.02 * s.interior) this._creak(0.35 + rnd() * 0.3, true);

    // Natural refuge details: pure unpitched rain-on-banana-leaf impacts only.
    // Random _bambooCreak() (hollow 180-360 Hz triangle knock) and _potDrip()
    // (420-740 Hz rising-sine clay-pot bubble) are intentionally omitted so the
    // banana-leaf shelter stays 100% lush, smooth and free of gurgling/knocking.
    const shelter = Math.max(this._leafActivity(), this._shelterAmount());
    if (shelter > 0.1 && s.rain > 0.1) {
      const leafLoad = (0.35 + 0.65 * s.rain) * (0.65 + 0.35 * s.storm);
      if (rnd() < 0.04 + 0.24 * shelter * leafLoad) {
        this._leafRoofImpact(rnd() < 0.15 * shelter);
      }
    }

    // Rope bridge: very occasional tension creak while standing on it.
    if (this._bridgeAmbience > 0.05 && rnd() < 0.01 + 0.05 * this._bridgeAmbience) {
      this._bridgeCreak(0.22 + rnd() * 0.3);
    }

    // Under-deck sandy cove: fat raindrops tapping the wooden deck planks overhead
    // + liquid eave/rain drops splashing into the wet shoreline puddles & shallow sea.
    if (this._underDeckAmount > 0.15 && s.rain > 0.08) {
      const prof = this._underDeckProfile;
      const deckLoad = (0.35 + 0.65 * s.rain) * (0.65 + 0.35 * s.storm) * this._underDeckAmount;
      if (rnd() < (0.09 + 0.25 * deckLoad) * clamp(prof.woodOverhead, 0.2, 1.8)) {
        this._deckPlankDrop(0.48 + rnd() * 0.64);
      }
      if (rnd() < (0.12 + 0.30 * deckLoad) * clamp(prof.eaveDrip, 0.2, 1.8)) {
        this._shorePuddleDrop(0.45 + rnd() * 0.65);
      }
    }

    // Moored fishing raft & reef cove: taut canvas/awning raindrops + eave water splashes into the sea.
    if (this._raftAmount > 0.15 && s.rain > 0.08) {
      const rp = this._raftProfile;
      const raftLoad = (0.36 + 0.64 * s.rain) * (0.64 + 0.36 * s.storm) * this._raftAmount;
      const canopyWeight = clamp(0.55 * rp.canvas + 0.45 * rp.tarp, 0.25, 1.9);
      if (rnd() < (0.15 + 0.36 * raftLoad) * canopyWeight) {
        this._raftCanvasImpact(rnd() < 0.22 + 0.14 * s.rain);
      }
      if (rnd() < (0.12 + 0.28 * raftLoad) * clamp(rp.closeWater, 0.2, 1.9)) {
        this._shorePuddleDrop(0.48 + rnd() * 0.62);
      }
    }

    // Headland coastal woods: density-driven rain-on-leaves bursts!
    // Sparse trees = scattered soft leaf taps; dense woods = rich multi-drop
    // enveloping canopy patter + heavier secondary branch-to-leaf drips.
    if (this._headlandAmount > 0.12 && s.rain > 0.08) {
      const hp = this._headlandProfile;
      const headForest = this._headlandAmount * clamp(hp.forest, 0, 1.6);
      if (headForest > 0.05) {
        const headForestOv = this._headlandAmount * clamp01(hp.forestOverhead);
        const fLoad = (0.36 + 0.64 * s.rain) * (0.62 + 0.38 * s.storm);
        const maxDrops = headForest < 0.25 ? 1 : headForest < 0.58 ? 2 : headForest < 0.92 ? 3 : 5;
        const dropProb = clamp(0.18 + 0.52 * headForest * fLoad, 0, 0.94);
        for (let d = 0; d < maxDrops; d++) {
          if (rnd() < dropProb) {
            this._forestLeafDrop(headForest, headForestOv, 0.006 + d * 0.024 + rnd() * 0.09);
          }
        }
      }
    }

    // Occasional larger gust during heavy weather.
    if (s.storm > 0.45 && rnd() < 0.006 + 0.018 * s.storm) {
      this.rainGust(0.6 + rnd() * 0.7);
    }

    // Deep-water swells every 6-10 s.
    if (now >= this._nextWaveAt) {
      this._nextWaveAt = now + 6 + rnd() * 4;
      if (s.sea > 0.03) this._surf();
    }
  }

  // ------------------------------------------------------------- mix control

  /**
   * Natural refuge activity: explicit setShelter(), optional scene `shelter`
   * field, or a conservative outdoor-roof heuristic (high roof + low inside).
   * Kept low by design; only the leaf/candle/detail buses consume it.
   */
  _shelterAmount() {
    if (this._shelterLevel >= 0) return clamp01(this._shelterLevel);
    const s = this._scene;
    if (typeof s.shelter === 'number' && Number.isFinite(s.shelter)) {
      return clamp01(s.shelter);
    }
    return clamp01(
      s.roof *
        Math.pow(1 - this._effectiveInside(), 1.2) *
        (0.35 + 0.65 * clamp01(s.rain))
    );
  }

  /** Scene inside value unless a location override is active. */
  _effectiveInside() {
    return this._insideAmount >= 0 ? this._insideAmount : clamp01(this._scene.inside);
  }

  /**
   * Effective big-umbrella presence. The physical open state gates it; an
   * explicit setUnderCanopy() wins, otherwise the scene weight (with the
   * original engaged floor) is used.
   */
  _bigCanopyAmount() {
    if (!this._umbrellaOpen) return 0;
    if (this._underCanopyAmount >= 0) return clamp01(this._underCanopyAmount);
    const s = this._scene;
    const amount = clamp01(s.umbrella);
    return this._umbrellaEngaged && amount > 0.1 ? Math.max(amount, 0.24) : amount;
  }

  _leafOverheadAmount() {
    return this._overheadType === 'leaf' ? clamp01(this._overheadAmount) : 0;
  }

  _tarpOverheadAmount() {
    return this._overheadType === 'tarp' ? clamp01(this._overheadAmount) : 0;
  }

  _glassOverheadAmount() {
    return this._overheadType === 'glass' ? clamp01(this._overheadAmount) : 0;
  }

  _tinOverheadAmount() {
    return this._overheadType === 'tin' ? clamp01(this._overheadAmount) : 0;
  }

  _burlapOverheadAmount() {
    return this._overheadType === 'burlap' ? clamp01(this._overheadAmount) : 0;
  }

  /** Effective refuge-roof activity, including explicit shelter + overhead. */
  _leafActivity() {
    return clamp01(
      Math.max(this._shelterAmount(), this._leafOverheadAmount(), this._tarpOverheadAmount())
    );
  }

  _personalAmount() {
    return this._personalOpen ? clamp01(this._personalExposure) : 0;
  }

  /** Re-apply the mix after a location/canopy change; tau is never < 0.4 s. */
  _applyEnvironment(tc = 0.6) {
    if (!this._ctx || !this._ready || this._disposed) return;
    this._lastEnvApply = this._ctx.currentTime;
    this._applyMix(Math.max(0.4, tc));
  }

  /** Smoothly target the independent bridge wind/rope bus. */
  _applyBridgeLevel(tc = 0.55) {
    if (!this._ctx || !this._nodes || !this._nodes.bridgeAmbienceBus) return;
    try {
      this._nodes.bridgeAmbienceBus.gain.setTargetAtTime(
        0.7 * clamp01(this._bridgeAmbience),
        this._ctx.currentTime,
        Math.max(0.05, tc)
      );
    } catch (e) {
      /* ignore */
    }
  }

  /** Smoothly retarget every continuous layer. tc is a setTargetAtTime tau. */
  _applyMix(tc = 0.8) {
    if (!this._ctx || !this._nodes) return;
    const n = this._nodes;
    const s = this._scene;
    const now = this._ctx.currentTime;
    const T = Math.max(0.03, tc);

    const set = (param, value) => {
      if (!param) return;
      try {
        param.setTargetAtTime(Number.isFinite(value) ? value : 0, now, T);
      } catch (e) {
        /* ignore */
      }
    };
    const setGain = (node, value) => {
      if (node) set(node.gain, Math.max(0, value));
    };

    const inside = this._effectiveInside();
    const cave = this._caveAmount;
    const storm = s.storm;
    const rain = s.rain;
    const wind = s.wind;
    const sea = s.sea;
    const m = this._mixer;
    const rainMul = m.rain;
    const surfMul = m.surface;
    const seaWindMul = m.seaWind;
    const fireMul = m.fire;
    const revMul = m.reverb;
    const bigCanopy = this._bigCanopyAmount();
    const personal = this._personalAmount();
    const overheadAmount =
      this._overheadType === 'none' ? 0 : clamp01(this._overheadAmount);
    const shelterBase = this._shelterAmount();
    const leafActivity = this._leafActivity() * (1 - 0.85 * cave);
    const glassAmt = this._glassOverheadAmount();
    const tinAmt = this._tinOverheadAmount();
    const burlapAmt = this._burlapOverheadAmount();
    const underDeck = clamp01(this._underDeckAmount);
    const raftAmt = clamp01(this._raftAmount);
    const headAmt = clamp01(this._headlandAmount);
    const hp = this._headlandProfile;
    const headTent = headAmt * clamp01(hp.tent);
    const headLh = headAmt * clamp01(hp.lighthouse);
    const headFire = headAmt * clamp(hp.fire, 0, 1.6);
    const headGale = headAmt * clamp(hp.gale, 0, 1.6);
    const headForest = headAmt * clamp(hp.forest, 0, 1.6);
    const headForestOv = headAmt * clamp01(hp.forestOverhead);
    const canopyRoofMute = clamp01(Math.max(leafActivity, glassAmt, tinAmt, burlapAmt, underDeck, raftAmt, headTent, headLh));
    const anyCanopy = clamp01(Math.max(canopyRoofMute, bigCanopy, personal));
    const bridgeAmt = clamp01(this._bridgeAmbience);
    const bridgeFlowDuck = clamp01(Math.max(personal, bridgeAmt));

    // --- cabin / canopy / cave boundaries ----------------------------------
    // An open window lets some of the outside low-pass open up again; big and
    // personal umbrellas, the refuge roof and the rock cave each sculpt the
    // wider weather with smooth psychoacoustic occlusion. Under the stilt deck
    // on the sandy beach, the front faces wide open to the rainy sea!
    const openCutoff = Math.min(18000, this._ctx.sampleRate * 0.44);
    const windowLift = this._windowOpen ? 1 : 0;
    const exposedInside = clamp01(inside * (1 - 0.62 * windowLift));
    const insideCut = openCutoff * Math.pow(0.055, exposedInside);
    const caveCut = openCutoff * Math.pow(0.095, cave);
    const bigCut = openCutoff * Math.pow(0.24, bigCanopy);
    const personalCut = openCutoff * Math.pow(0.26, personal);
    const overheadCut = openCutoff * Math.pow(0.20, overheadAmount);
    const underDeckCut = openCutoff * Math.pow(0.58, underDeck);
    const raftCut = openCutoff * Math.pow(0.46, raftAmt);
    set(
      n.outsideFilter.frequency,
      Math.min(insideCut, caveCut, bigCut, personalCut, overheadCut, underDeckCut, raftCut)
    );
    setGain(
      n.outsideBus,
      (1 - 0.24 * exposedInside) *
        (1 - 0.20 * cave) *
        (1 - 0.18 * bigCanopy) *
        (1 - 0.28 * personal) *
        (1 - 0.26 * overheadAmount) *
        (1 - 0.18 * underDeck) *
        (1 - 0.20 * raftAmt)
    );

    // --- reverb wet balance --------------------------------------------------
    setGain(
      n.reverbReturn,
      (0.14 + 0.48 * s.reverb + 0.08 * storm + 0.30 * cave + 0.24 * underDeck + 0.16 * raftAmt) * revMul
    );

    // --- rain: silky far curtain / dense mid / water-surface shimmer / deck ---
    // Layered psychoacoustic rainbed designed for deep sleep:
    //  - rainHiss: velvety upper air (smoothly rolled off above ~7.2 kHz)
    //  - rainMid: warm stereo body filling the room without nasal peaks
    //  - rainWash: soft sub-mid fullness (kept warm, ducked on bridge/umbrella so
    //    it never reads as a loud rushing stream beneath the rope bridge)
    //  - rainPatter: wet wood/stone near-field droplets with smooth attacks
    //  - rainWater: subtle ocean-surface rain shimmer (Minnaert micro-bubbles)
    //  - rainFloorBus: uninterrupted linear continuity floor
    const rainStorm = 0.72 + 0.42 * storm;
    const rainBase = rain * rainMul;
    setGain(n.rainHissGain, 0.24 * rainBase * rainStorm);
    setGain(n.rainMidGain, 0.25 * rainBase * rainStorm);
    setGain(
      n.rainWashGain,
      0.30 * rainBase * (0.45 + 0.58 * storm) * (1 - 0.62 * bridgeFlowDuck)
    );
    setGain(n.rainPatterGain, 0.46 * rainBase * (0.65 + 0.52 * storm));
    setGain(
      n.rainWaterGain,
      0.34 *
        rainBase *
        (0.55 + 0.45 * sea) *
        (1 - 0.65 * exposedInside) *
        (1 - 0.88 * Math.max(anyCanopy, bridgeAmt))
    );
    setGain(n.rainFloorBus, 0.065 * rainBase * (0.72 + 0.28 * storm));

    // --- wind: warm coastal body / soft breath / gentle high air ------------
    const windBase = wind * seaWindMul * (1 - 0.28 * burlapAmt) * (1 + 0.36 * headGale);
    setGain(n.windLowGain, 0.36 * windBase * (0.55 + 0.65 * storm));
    setGain(n.windMidGain, 0.20 * windBase * (0.5 + 0.75 * storm));
    const whistleGate = Math.max(0, storm - 0.52) / 0.48;
    setGain(n.windWhistleGain, 0.032 * windBase * whistleGate * whistleGate * (1 + 0.55 * headGale));

    // --- sea: deep oceanic swell / velvety foam -----------------------------
    // High on the rope bridge, inside the cliff cave, on the 90–115 m cliff
    // headland, or sheltered high on the boulder burlap terrace, soften surf.
    const seaBase = sea * seaWindMul;
    const bp = this._burlapProfile;
    const burlapSeaDuck = clamp(bp.seaDuck, 0, 1.2);
    setGain(
      n.seaGain,
      0.78 *
        seaBase *
        (0.5 + 0.55 * storm) *
        (1 - 0.50 * bridgeFlowDuck) *
        (1 - 0.38 * cave) *
        (1 - 0.30 * underDeck) *
        (1 - 0.34 * headAmt) *
        clamp(1 - 0.62 * burlapAmt * burlapSeaDuck, 0.15, 1.0)
    );
    setGain(
      n.seaFoamGain,
      0.075 *
        seaBase *
        (0.35 + 0.65 * storm) *
        (1 - 0.75 * bridgeFlowDuck) *
        (1 - 0.50 * cave) *
        (1 - 0.22 * underDeck) *
        (1 - 0.46 * headAmt) *
        clamp(1 - 0.72 * burlapAmt * burlapSeaDuck, 0.12, 1.0)
    );

    // --- rain drumming on the wooden cabin roof (rich, warm, womb-like indoors) ---
    // Silenced when standing under non-cabin roofs (banana-leaf refuge, glass
    // skylight, corrugated tin) so hollow wooden 95–340 Hz roof drumming never
    // bleeds underneath those materials.
    const roofAmt =
      s.roof *
      (0.38 + 0.62 * rain) *
      (0.28 + 0.72 * inside) *
      (1 - cave) *
      (1 - canopyRoofMute) *
      (0.72 + 0.28 * storm) *
      rainMul *
      surfMul;
    setGain(n.roofGain, 0.88 * roofAmt);
    setGain(n.roofTinGain, 0.12 * roofAmt);

    // --- taut umbrella fabric: woven patter, body mass, modal impact bus ---
    const umbRain = (0.35 + 0.65 * rain) * rainMul;
    const umbStorm = 0.58 + 0.42 * storm;
    setGain(n.umbrellaBus, bigCanopy * surfMul);
    setGain(n.umbrellaFabricGain, 0.14 * umbRain);
    setGain(n.umbrellaWovenGain, 0.42 * umbRain * umbStorm);
    setGain(n.umbrellaBodyGain, 0.46 * umbRain * (0.62 + 0.38 * storm));
    setGain(n.umbrellaChorusGain, 0.06 * umbRain);
    setGain(
      n.umbrellaImpactBus,
      1.55 * bigCanopy * (0.55 + 0.45 * rain) * rainMul * surfMul
    );

    // --- personal handheld umbrella ----------------------------------------
    // Crisp close raindrop taps + real CC0 umbrella recording lead overhead;
    // broadband noise layers kept very low so they never sound like rushing water.
    const personalLoad = (0.35 + 0.65 * rain) * (0.65 + 0.35 * storm) * rainMul;
    setGain(n.personalCanopyBus, personal * 1.15 * surfMul);
    setGain(n.personalPatterGain, 0.70 * personalLoad);
    setGain(n.personalFineGain, 0.045 * personalLoad);
    setGain(n.personalBodyGain, 0.085 * personalLoad);
    setGain(n.personalImpactBus, personal * 1.45 * rainMul * surfMul);

    // --- window: closed glass/room detail vs. open outdoor rain ------------
    const insidePresence = Math.pow(clamp01(inside * (1 - cave) * (1 - canopyRoofMute)), 1.35);
    const engagedPresence = this._windowEngaged ? (this._windowOpen ? 0.9 : 0.55) : 0;
    const winPresence = clamp01(Math.max(insidePresence, engagedPresence, headLh * 0.92));
    const winOpenState = headLh > 0.3 ? 0 : (this._windowOpen ? 1 : 0);
    const winClosedState = 1 - 0.82 * winOpenState;
    setGain(n.windowClosedBus, winPresence * winClosedState);
    setGain(n.windowOpenBus, winPresence * winOpenState);

    const winRain = (0.35 + 0.65 * rain) * rainMul;
    const winStorm = 0.55 + 0.45 * storm;
    setGain(n.winGlassPatterGain, 0.24 * winRain * winStorm * surfMul);
    setGain(n.winGlassLashGain, 0.14 * winRain * winStorm * surfMul);
    setGain(n.winGlassRingGain, 0.16 * winRain * (0.5 + 0.5 * storm) * surfMul);
    setGain(n.winClosedRoarGain, 0.34 * (0.5 + 0.5 * rain) * winStorm * rainMul);
    setGain(n.winRoomGain, 0.12 * (0.35 + 0.65 * inside));

    const winOpenLoad = (0.4 + 0.6 * rain) * winStorm * rainMul;
    setGain(n.winOpenHissGain, 0.22 * winOpenLoad);
    setGain(n.winOpenMidGain, 0.18 * winOpenLoad);
    setGain(n.winOpenWashGain, 0.34 * (0.4 + 0.6 * rain) * (0.6 + 0.4 * storm) * rainMul);
    setGain(n.winOpenWindGain, 0.14 * (0.4 + 0.6 * wind) * (0.65 + 0.35 * storm) * seaWindMul);
    setGain(n.winOpenSeaGain, 0.30 * (0.3 + 0.7 * sea) * (0.55 + 0.45 * storm) * seaWindMul);

    // --- stove / campfire / room tone / mast -------------------------------
    const baseFire = s.fire > 0.05 ? s.fire * this._fireProximity : 0;
    const effectiveFire = Math.max(baseFire, headFire * 0.96);
    setGain(n.fireBus, effectiveFire * fireMul);
    setGain(n.interiorBus, Math.max(s.interior, headLh * 0.12));
    setGain(n.mastBus, Math.max(s.mast, headGale * 0.18) * (0.5 + 0.5 * wind) * seaWindMul);

    // --- natural refuge: banana/palm leaf roof, candle, bamboo/clay detail -
    const tarpRoof = this._overheadType === 'tarp';
    const leafLoad = (0.35 + 0.65 * rain) * (0.65 + 0.35 * storm) * rainMul;
    set(n.leafHP.frequency, tarpRoof ? 280 : 340);
    set(n.leafLP.frequency, tarpRoof ? 3800 : 4800);
    set(n.leafPeak.gain, tarpRoof ? 2.0 : 2.2);
    setGain(n.leafRoofBus, 0.64 * leafActivity * surfMul);
    setGain(n.leafPatterGain, 0.70 * leafLoad);
    setGain(n.leafBodyGain, 0.06 * leafLoad);
    setGain(n.leafImpactBus, 0.78 * leafActivity * rainMul * surfMul);
    const candleRoom = clamp01(Math.max(s.interior, s.fire * 0.7, cave * 0.85));
    setGain(
      n.candleBus,
      0.42 * Math.max(shelterBase, this._overheadAmount, cave * 0.7) * (0.25 + 0.75 * candleRoom) * fireMul
    );
    setGain(n.candleWickGain, 0.08);

    // CC0 real canopy recordings: elevated into a rich, natural acoustic bed
    // beneath the procedural impacts, filtered smoothly for sleep comfort.
    const rp = this._raftProfile;
    const cc0Scale = (0.42 + 0.58 * rain) * rainMul * surfMul;
    setGain(n.sampleUmbrellaBus, Math.max(0.46 * bigCanopy, 0.78 * personal) * cc0Scale);
    setGain(
      n.sampleTarpBus,
      Math.max(0.42 * this._tarpOverheadAmount(), 0.62 * raftAmt * rp.tarp) * cc0Scale
    );
    setGain(
      n.sampleTentBus,
      1.20 * (tarpRoof ? 0 : Math.max(this._leafOverheadAmount(), shelterBase * (1 - cave))) * cc0Scale
    );

    // --- 2nd-floor Glass skylight pavilion & Corrugated tin roof pavilion ---
    // Real CC0 field recordings lead cleanly so each material has its true
    // physical timbre (rigid crystalline glass vs. bright corrugated sheet
    // metal), supported by matched high-frequency procedural droplet detail
    // (zero hollow wood/bamboo knocks, zero canvas/tarp low-mid thumps).
    const pavLoad = (0.36 + 0.64 * rain) * (0.64 + 0.36 * storm) * rainMul;
    setGain(n.glassRoofBus, 0.38 * glassAmt * surfMul);
    setGain(n.glassPatterGain, 0.48 * pavLoad);
    setGain(n.glassImpactBus, 0.64 * glassAmt * rainMul * surfMul);
    setGain(n.sampleGlassBus, 1.12 * glassAmt * cc0Scale);

    setGain(n.tinRoofBus, 0.42 * tinAmt * surfMul);
    setGain(n.tinPatterGain, 0.52 * pavLoad);
    setGain(n.tinImpactBus, 0.66 * tinAmt * rainMul * surfMul);
    setGain(n.sampleTinBus, 1.16 * tinAmt * cc0Scale);

    // --- Boulder 2nd-floor Woven Burlap Canopy (primary) + Wet Rock Drips (secondary) ---
    // Real CC0 canvas/woven-cloth rain recording leads overhead with tactile coarse-weave
    // body, accompanied by real CC0 rain-on-stone drips off the giant boulder beside you
    // while the distant sea stays gentle and low.
    setGain(n.burlapRoofBus, 0.42 * burlapAmt * surfMul * bp.cloth);
    setGain(n.burlapPatterGain, 0.54 * pavLoad);
    setGain(n.burlapImpactBus, 0.72 * burlapAmt * rainMul * surfMul * bp.cloth);
    setGain(
      n.sampleBurlapBus,
      Math.max(1.26 * burlapAmt * bp.cloth, 0.78 * raftAmt * rp.canvas) * cc0Scale
    );
    setGain(n.sampleRockBus, 0.60 * burlapAmt * cc0Scale * bp.rock);
    setGain(n.rockDripImpactBus, 0.58 * burlapAmt * rainMul * surfMul * bp.rock);

    // --- Under-deck sandy cove & Moored Fishing Raft Cove: sea-surface rain +
    // close shallow water splatter + raft oilcloth canvas/awning canopy ---
    const coveRain = (0.40 + 0.60 * rain) * (0.72 + 0.28 * storm) * rainMul;
    const up = this._underDeckProfile;
    const seaScale = Math.max(0.85, surfMul * 0.92);
    setGain(
      n.seaRainBus,
      Math.max(0.92 * underDeck * up.seaWide, 0.64 * raftAmt * rp.seaRain) * coveRain * seaScale
    );
    setGain(
      n.shoreWaterRainBus,
      Math.max(0.78 * underDeck * up.seaClose, 0.56 * raftAmt * rp.closeWater) * coveRain * seaScale
    );
    setGain(
      n.shoreSplashImpactBus,
      Math.max(0.58 * underDeck * up.eaveDrip, 0.42 * raftAmt * rp.closeWater) * rainMul * seaScale
    );
    setGain(n.deckPlankBus, 0.58 * underDeck * coveRain * surfMul * up.woodOverhead);
    setGain(n.deckPlankImpactBus, 0.66 * underDeck * rainMul * surfMul * up.woodOverhead);
    setGain(
      n.rockEchoGain,
      Math.max(0.30 * underDeck * up.rockEcho, 0.18 * raftAmt * rp.coveEcho) * revMul
    );

    // Raft taut oilcloth-canvas + rain-awning procedural body & broadband impacts
    const raftCanopyWeight = 0.55 * rp.canvas + 0.45 * rp.tarp;
    setGain(n.raftCanopyBus, 0.30 * raftAmt * surfMul * raftCanopyWeight);
    setGain(n.raftCanopyPatterGain, 0.56 * pavLoad);
    setGain(n.raftCanopyImpactBus, 0.52 * raftAmt * rainMul * surfMul * raftCanopyWeight);

    // --- Headland Coastal Forest: Density-Driven Rain on Leaves & Wet Bough Rustle ---
    // Denser woodland canopies thicken the shimmering wet-leaf rain chorus, open up
    // crisp upper-mid foliage presence, and intensify wind-driven wet needle/leaf rustle.
    const forestDensCurve = Math.pow(clamp(headForest, 0, 1.5), 1.08);
    const forestRainLoad = (0.35 + 0.65 * rain) * (0.66 + 0.34 * storm) * rainMul;
    const forestWarmth = clamp01(m.warmth);
    const forestLPFreq = (5200 + 3000 * clamp01(headForest * 0.85 + headForestOv * 0.35)) * (1.08 - 0.24 * forestWarmth);
    set(n.forestFoliageLP.frequency, clamp(forestLPFreq, 3400, 9200));
    set(n.forestFoliagePeak.gain, 1.6 + 1.8 * clamp01(headForest));
    setGain(n.forestFoliageBus, 0.72 * forestDensCurve * forestRainLoad * surfMul);
    setGain(n.forestPatterGain, 0.68 + 0.34 * clamp01(headForest));
    setGain(n.forestShimmerGain, 0.24 + 0.28 * clamp01(headForest * 0.9 + headForestOv * 0.25));

    const forestRustleFreq = 760 + 460 * wind + 180 * storm;
    set(n.forestRustleBP.frequency, clamp(forestRustleFreq, 640, 1550));
    setGain(
      n.forestRustleBus,
      0.32 * forestDensCurve * (0.32 + 0.68 * wind) * (0.55 + 0.45 * storm) * seaWindMul
    );
    setGain(
      n.forestImpactBus,
      (0.56 + 0.48 * clamp01(headForest) + 0.26 * headForestOv) * clamp(headForest, 0, 1.4) * rainMul * surfMul
    );
  }

  /**
   * Sleep-grade psychoacoustic tone shaping on the linear master bus.
   * warmth = 0 -> crisp airy rain (~14.8 kHz air, flat lows)
   * warmth = 0.62 (default) -> rich, velvety rain (~7.0 kHz silky roll-off, warm body)
   * warmth = 1 -> deep womb-like brown-velvet sleep rain (~4.4 kHz soft blanket)
   */
  _applyMasterTone(tc = 0.32) {
    if (!this._ctx || !this._nodes) return;
    const n = this._nodes;
    const now = this._ctx.currentTime;
    const T = Math.max(0.05, tc);
    const w = clamp01(this._mixer.warmth);
    const lpFreq = 14800 * Math.pow(0.30, w); // 14800 Hz -> ~7000 Hz -> ~4440 Hz
    const highShelfGain = 1.0 - w * 5.5;      // +1 dB airy -> -4.5 dB velvet
    const lowShelfGain = -0.5 + w * 3.8;      // -0.5 dB clean -> +3.3 dB cozy warm body
    try {
      if (n.masterSleepLP) n.masterSleepLP.frequency.setTargetAtTime(lpFreq, now, T);
      if (n.masterHighShelf) n.masterHighShelf.gain.setTargetAtTime(highShelfGain, now, T);
      if (n.masterLowShelf) n.masterLowShelf.gain.setTargetAtTime(lowShelfGain, now, T);
    } catch (e) {
      /* ignore */
    }
  }

  _applyMaster(tc = 0.08) {
    if (!this._ctx || !this._nodes || !this._nodes.master) return;
    const target = this._muted ? 0 : this._volume;
    try {
      this._nodes.master.gain.setTargetAtTime(target, this._ctx.currentTime, Math.max(0.01, tc));
    } catch (e) {
      /* ignore */
    }
  }

  /** Fade the master back in after a browser/OS suspend, avoiding a resume edge. */
  _fadeInAfterResume() {
    if (!this._ctx || !this._nodes || !this._nodes.resumeFade) return;
    const param = this._nodes.resumeFade.gain;
    const now = this._ctx.currentTime;
    try {
      if (typeof param.cancelAndHoldAtTime === 'function') {
        param.cancelAndHoldAtTime(now);
      } else {
        param.cancelScheduledValues(now);
        param.setValueAtTime(Math.max(0.0001, param.value), now);
      }
      param.setValueAtTime(0.0001, now);
      param.linearRampToValueAtTime(1, now + 0.35);
      // Re-seed the CC0 grains immediately so a resume does not leave a
      // several-second hole before the next scheduled grain.
      if (this._canopyPlayers) {
        for (const name of Object.keys(this._canopyPlayers)) {
          this._spawnCanopyGrain(name);
        }
      }
    } catch (e) {
      /* ignore */
    }
  }

  /** Pulse a gain away from 1 and let it settle back to 1 (for gusts). */
  _pulseParam(param, peak, attack, hold, releaseTc) {
    if (!param || !this._ctx) return;
    const now = this._ctx.currentTime;
    try {
      if (typeof param.cancelAndHoldAtTime === 'function') {
        param.cancelAndHoldAtTime(now);
      } else {
        const cur = param.value;
        param.cancelScheduledValues(now);
        param.setValueAtTime(cur, now);
      }
      param.linearRampToValueAtTime(Math.max(0.02, peak), now + Math.max(0.02, attack));
      param.setTargetAtTime(1, now + attack + Math.max(0.02, hold), Math.max(0.05, releaseTc));
    } catch (e) {
      /* ignore */
    }
  }

  // -------------------------------------------------------------- generation

  _pcmToAudioBuffer(pcm) {
    const ctx = this._ctx;
    const len = pcm[0].length;
    const buffer = ctx.createBuffer(2, len, ctx.sampleRate);
    if (typeof buffer.copyToChannel === 'function') {
      buffer.copyToChannel(pcm[0], 0);
      buffer.copyToChannel(pcm[1], 1);
    } else {
      buffer.getChannelData(0).set(pcm[0]);
      buffer.getChannelData(1).set(pcm[1]);
    }
    return buffer;
  }

  async _generatePcmSet(sr, onProgress = null) {
    const p = { sampleRate: sr };
    const total = 11;
    let step = 0;
    const tick = async () => {
      step++;
      onProgress?.(step / total);
      await this._yield();
    };

    p.white = this._makeNoisePcm(sr, 10, 'white', 0x51f15e);
    await tick();
    if (this._disposed) return null;

    p.pink = this._makeNoisePcm(sr, 10, 'pink', 0x7a11ce);
    await tick();
    if (this._disposed) return null;

    p.brown = this._makeNoisePcm(sr, 12, 'brown', 0x0b0b1e);
    await tick();
    if (this._disposed) return null;

    p.rumble = this._makeNoisePcm(sr, 9, 'brown', 0x5ea1ab);
    await tick();
    if (this._disposed) return null;

    // Pure broadband droplet patter (toneChance: 0 so there are zero synthetic
    // sine-wave pings in any scene).
    p.rainPatter = this._makePatterPcm(sr, 12, 0x9e3779b1, {
      density: 220,
      tauMin: 0.0018,
      tauMax: 0.0072,
      ampMin: 0.16,
      ampMax: 1,
      toneChance: 0.0,
      tickChance: 0.24,
      freqMin: 520,
      freqMax: 1950,
      attackMs: 0.9,
      lpAlpha: 0.42,
    });
    await tick();
    if (this._disposed) return null;

    p.waterRain = this._makeWaterRainPcm(sr, 12, 0x3b72a5d1);
    await tick();
    if (this._disposed) return null;

    p.seaRain = this._makeSeaRainPcm(sr, 12, 0x6a9d2c4f);
    await tick();
    if (this._disposed) return null;

    p.shoreWaterRain = this._makeShoreWaterRainPcm(sr, 12, 0x51c84e93);
    await tick();
    if (this._disposed) return null;

    // Warm muffled wooden cabin roof patter: 100% broadband damped wood-shingle
    // impacts (ZERO 95–340 Hz pitch-dropping sine oscillators, which previously
    // caused hollow "gurgling / bamboo-knocking" artifacts in P2 cabin & P7).
    p.roofPatter = this._makePatterPcm(sr, 12, 0xc0a1b2c3, {
      density: 145,
      tauMin: 0.0028,
      tauMax: 0.0085,
      ampMin: 0.18,
      ampMax: 1,
      toneChance: 0.0,
      tickChance: 0.22,
      freqMin: 140,
      freqMax: 420,
      attackMs: 1.5,
      lpAlpha: 0.16,
      pitchDrop: 0.0,
    });
    await tick();
    if (this._disposed) return null;

    p.leafPatter = this._makeLeafPatterPcm(sr, 12, 0x4f91e2a7);
    await tick();
    if (this._disposed) return null;

    p.surf = this._makeSurfPcm(sr, 4, 0x1d2e3f40);
    p.thunderCrack = this._makeCrackPcm(sr, 1.2, 0x77c0ffee);
    p.crackles = this._makeCracklePcms(sr);
    await tick();
    if (this._disposed) return null;

    p.reverb = this._makeReverbPcm(sr, 3.4);
    onProgress?.(1);
    if (this._disposed) return null;
    return p;
  }

  async _buildBuffers() {
    const ctx = this._ctx;
    if (!ctx) return;

    // Wait briefly if prewarm() is already almost done at matching sampleRate
    if (this._prewarmPromise) {
      await this._prewarmPromise;
      if (this._disposed || !this._ctx) return;
    }

    let pcm = this._prebakedPcm;
    if (!pcm || pcm.sampleRate !== ctx.sampleRate) {
      pcm = await this._generatePcmSet(ctx.sampleRate);
      if (this._disposed || !this._ctx || !pcm) return;
    }

    const b = {
      white: this._pcmToAudioBuffer(pcm.white),
      pink: this._pcmToAudioBuffer(pcm.pink),
      brown: this._pcmToAudioBuffer(pcm.brown),
      rumble: this._pcmToAudioBuffer(pcm.rumble),
      rainPatter: this._pcmToAudioBuffer(pcm.rainPatter),
      waterRain: this._pcmToAudioBuffer(pcm.waterRain),
      seaRain: this._pcmToAudioBuffer(pcm.seaRain),
      shoreWaterRain: this._pcmToAudioBuffer(pcm.shoreWaterRain),
      roofPatter: this._pcmToAudioBuffer(pcm.roofPatter),
      leafPatter: this._pcmToAudioBuffer(pcm.leafPatter),
      surf: this._pcmToAudioBuffer(pcm.surf),
      thunderCrack: this._pcmToAudioBuffer(pcm.thunderCrack),
      crackles: pcm.crackles.map((pair) => this._pcmToAudioBuffer(pair)),
      reverb: this._pcmToAudioBuffer(pcm.reverb),
    };
    // Free raw staging arrays once copied into AudioBuffers
    this._prebakedPcm = null;
    if (this._disposed) return;
    this._buffers = b;
  }

  async _yield() {
    if (typeof requestAnimationFrame === 'function') {
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    } else {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  /**
   * Long looping noise bed. White is flat, pink is the Paul Kellet filter,
   * brown is a leaky integrator. Each bed is generated with extra pre-roll and
   * an equal-power crossfade at the wrap point: the last sample is the natural
   * predecessor of the first, so the loop has no click and no amplitude dip.
   */
  _makeNoisePcm(sr, seconds, kind, seed) {
    const len = Math.max(1, Math.floor(seconds * sr));
    const channels = [new Float32Array(len), new Float32Array(len)];

    const seam = Math.max(1, Math.min(Math.floor(sr * 0.5), Math.floor(len / 4)));
    const warm = Math.max(seam, Math.floor(sr * 0.25));
    const srcLen = warm + len + seam;
    const thetaStep = (Math.PI * 0.5) / Math.max(1, seam - 1);
    const mainLen = len - seam;
    const sig = new Float32Array(srcLen);

    for (let ch = 0; ch < 2; ch++) {
      const data = channels[ch];
      const rnd = mulberry32((seed + ch * 0x9e3779b9) >>> 0);

      if (kind === 'white') {
        for (let i = 0; i < srcLen; i++) sig[i] = rnd() * 2 - 1;
      } else if (kind === 'pink') {
        let b0 = 0;
        let b1 = 0;
        let b2 = 0;
        let b3 = 0;
        let b4 = 0;
        let b5 = 0;
        let b6 = 0;
        for (let i = 0; i < srcLen; i++) {
          const white = rnd() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.969 * b2 + white * 0.153852;
          b3 = 0.8665 * b3 + white * 0.3104856;
          b4 = 0.55 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.016898;
          sig[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
          b6 = white * 0.115926;
        }
      } else {
        let last = 0;
        for (let i = 0; i < srcLen; i++) {
          const white = rnd() * 2 - 1;
          last = (last + 0.02 * white) / 1.02;
          sig[i] = last;
        }
      }

      for (let i = 0; i < mainLen; i++) data[i] = sig[warm + seam + i];
      for (let j = 0; j < seam; j++) {
        const theta = j * thetaStep;
        const c = Math.cos(theta);
        const s = Math.sin(theta);
        data[mainLen + j] = sig[warm + len + j] * c + sig[warm + j] * s;
      }

      let sum = 0;
      for (let i = 0; i < len; i++) sum += data[i];
      const mean = sum / len;
      let peak = 0;
      for (let i = 0; i < len; i++) {
        data[i] -= mean;
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      const scale = peak > 1e-5 ? 0.85 / peak : 1;
      for (let i = 0; i < len; i++) data[i] *= scale;
    }

    return channels;
  }

  /**
   * Sparse grain bed: thousands of tiny decaying noise ticks (plus optional
   * tonal thumps) at seeded random times, circular by construction.
   * Uses multiplicative exponential recurrences (no per-sample Math.exp).
   */
  _makePatterPcm(sr, seconds, seed, opts) {
    const len = Math.max(1, Math.floor(seconds * sr));
    const channels = [new Float32Array(len), new Float32Array(len)];
    const count = Math.max(1, Math.floor(opts.density * seconds));
    const slot = len / count;
    const attackSamples = Math.max(4, Math.floor(((opts.attackMs || 1.0) / 1000) * sr));
    const attackStep = Math.PI / attackSamples;
    const lpAlpha = opts.lpAlpha ?? 0.38;
    const pitchDrop = opts.pitchDrop ?? 0.08;
    const invSr = 1 / sr;

    for (let ch = 0; ch < 2; ch++) {
      const data = channels[ch];
      const rnd = mulberry32((seed + ch * 0x85ebca6b) >>> 0);

      for (let n = 0; n < count; n++) {
        const start = Math.min(len - 1, Math.floor((n + rnd()) * slot));
        let amp = opts.ampMin + rnd() * (opts.ampMax - opts.ampMin);
        amp *= 0.35 + 0.65 * Math.pow(rnd(), 1.6);
        let tau = opts.tauMin + rnd() * (opts.tauMax - opts.tauMin);
        let tone = rnd() < opts.toneChance;
        const tick = rnd() < opts.tickChance;
        if (tick) {
          tau = 0.0018 + rnd() * 0.0042;
          amp *= 0.58;
          tone = false;
        }
        const dur = Math.min(len, Math.max(12, Math.floor(tau * 6.0 * sr)));
        const freq = opts.freqMin + rnd() * (opts.freqMax - opts.freqMin);
        const phase = rnd() * TAU;
        const toneAmt = tone ? 0.42 + rnd() * 0.40 : 0;
        const decayStep = Math.exp(-invSr / tau);
        const pitchStep = toneAmt > 0 ? Math.exp(-invSr / (tau * 1.4)) : 1;
        const harmStep = toneAmt > 0 ? Math.exp(-invSr / (tau * 0.45)) : 1;
        const noiseWeight = 1 - toneAmt * 0.72;
        const baseStep = TAU * freq * invSr;
        let envExp = 1;
        let pitchDec = 1;
        let harmDec = 1;
        let lpState = 0;
        let curPhase = phase;

        for (let k = 0; k < dur; k++) {
          const attack = k < attackSamples ? 0.5 - 0.5 * Math.cos(attackStep * k) : 1;
          const env = attack * envExp;
          envExp *= decayStep;
          const raw = rnd() * 2 - 1;
          lpState += lpAlpha * (raw - lpState);
          let v = lpState;
          if (toneAmt > 0) {
            curPhase += baseStep * (1 - pitchDrop * (1 - pitchDec));
            pitchDec *= pitchStep;
            const body = Math.sin(curPhase) * 0.78 + Math.sin(curPhase * 2.13) * 0.22 * harmDec;
            harmDec *= harmStep;
            v = v * noiseWeight + body * toneAmt;
          }
          const idx = start + k;
          data[idx >= len ? idx - len : idx] += v * env * amp;
        }
      }

      let peak = 0;
      for (let i = 0; i < len; i++) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      const scale = peak > 1e-5 ? 0.85 / peak : 1;
      for (let i = 0; i < len; i++) data[i] *= scale;
    }

    return channels;
  }

  /**
   * Rain falling onto open ocean water: soft micro-bubble Minnaert
   * oscillations blended with velvety splash noise.
   */
  _makeWaterRainPcm(sr, seconds, seed) {
    const len = Math.max(1, Math.floor(seconds * sr));
    const channels = [new Float32Array(len), new Float32Array(len)];
    const count = Math.floor(155 * seconds);
    const slot = len / count;
    const attackSamples = Math.max(6, Math.floor(0.0014 * sr));
    const attackStep = Math.PI / attackSamples;
    const invSr = 1 / sr;

    for (let ch = 0; ch < 2; ch++) {
      const data = channels[ch];
      const rnd = mulberry32((seed + ch * 0x517cc1b7) >>> 0);

      for (let n = 0; n < count; n++) {
        const start = Math.min(len - 1, Math.floor((n + rnd()) * slot));
        const amp = 0.14 + 0.86 * Math.pow(rnd(), 2.0);
        const tau = 0.004 + rnd() * 0.011;
        const dur = Math.min(len, Math.max(16, Math.floor(tau * 5.8 * sr)));
        const f0 = 950 + Math.pow(rnd(), 1.35) * 2300;
        const rise = 0.14 + rnd() * 0.24;
        const bubbleMix = 0.05 + rnd() * 0.08;
        const splashW = 1 - bubbleMix;
        const bubbleW = bubbleMix * 0.55;
        const baseStep = TAU * f0 * invSr;
        const decayStep = Math.exp(-invSr / tau);
        const riseStep = Math.exp(-invSr / (tau * 0.9));
        let envExp = 1;
        let riseDec = 1;
        let phase = rnd() * TAU;
        let lp = 0;

        for (let k = 0; k < dur; k++) {
          const attack = k < attackSamples ? 0.5 - 0.5 * Math.cos(attackStep * k) : 1;
          const env = attack * envExp;
          envExp *= decayStep;
          phase += baseStep * (1 + rise * (1 - riseDec));
          riseDec *= riseStep;
          const w = rnd() * 2 - 1;
          lp += 0.28 * (w - lp);
          const v = lp * splashW + Math.sin(phase) * bubbleW;
          const idx = start + k;
          data[idx >= len ? idx - len : idx] += v * env * amp;
        }
      }

      let peak = 0;
      for (let i = 0; i < len; i++) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      const scale = peak > 1e-5 ? 0.82 / peak : 1;
      for (let i = 0; i < len; i++) data[i] *= scale;
    }

    return channels;
  }

  /**
   * "水打海面" — Dense broadband rain striking open coastal sea water at
   * shoreline level. Pure unpitched water-on-water micro-splash physics
   * (ZERO rising-sine gurgling bubbles): hundreds of layered crisp micro-sprays
   * and gentle mid-band water-sheet splashes create a silky, enveloping
   * open-sea rainfall curtain.
   */
  _makeSeaRainPcm(sr, seconds, seed) {
    const len = Math.max(1, Math.floor(seconds * sr));
    const channels = [new Float32Array(len), new Float32Array(len)];
    const count = Math.floor(295 * seconds);
    const slot = len / count;
    const invSr = 1 / sr;

    for (let ch = 0; ch < 2; ch++) {
      const data = channels[ch];
      const rnd = mulberry32((seed + ch * 0x3c6ef372) >>> 0);

      for (let n = 0; n < count; n++) {
        const start = Math.min(len - 1, Math.floor((n + rnd()) * slot));
        const heavy = rnd() < 0.22;
        const amp = heavy
          ? 0.42 + 0.58 * Math.pow(rnd(), 1.35)
          : 0.14 + 0.52 * Math.pow(rnd(), 1.6);

        // Short crisp water-crown spray (1.2–4.2 ms) + softer water-sheet tail (5–15 ms)
        const sprayTau = heavy ? 0.0024 + rnd() * 0.0022 : 0.0011 + rnd() * 0.0018;
        const sheetTau = heavy ? 0.0075 + rnd() * 0.0085 : 0.0038 + rnd() * 0.0055;
        const dur = Math.min(len, Math.max(20, Math.floor(sheetTau * 4.8 * sr)));
        const attackSamples = Math.max(4, Math.floor((0.0005 + rnd() * 0.0007) * sr));
        const attackStep = Math.PI / attackSamples;

        const sprayDec = Math.exp(-invSr / sprayTau);
        const sheetDec = Math.exp(-invSr / sheetTau);
        // Bandpass coefficients via 1-pole LP - 1-pole HP (pure broadband water splatter)
        const lpA = heavy ? 0.24 + rnd() * 0.18 : 0.36 + rnd() * 0.26;
        const hpA = heavy ? 0.07 + rnd() * 0.06 : 0.12 + rnd() * 0.10;
        let sprayEnv = 1;
        let sheetEnv = 1;
        let lp1 = 0;
        let lp2 = 0;

        for (let k = 0; k < dur; k++) {
          const attack = k < attackSamples ? 0.5 - 0.5 * Math.cos(attackStep * k) : 1;
          const w = rnd() * 2 - 1;
          lp1 += lpA * (w - lp1);
          lp2 += hpA * (lp1 - lp2);
          const splash = lp1 - lp2; // crisp water-surface splash band (~500–5500 Hz)
          const sheet = lp2 * 0.65; // soft lower water-surface body
          const v = splash * sprayEnv * 0.85 + sheet * sheetEnv * 0.35;
          sprayEnv *= sprayDec;
          sheetEnv *= sheetDec;
          const idx = start + k;
          data[idx >= len ? idx - len : idx] += v * attack * amp;
        }
      }

      let peak = 0;
      for (let i = 0; i < len; i++) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      const scale = peak > 1e-5 ? 0.84 / peak : 1;
      for (let i = 0; i < len; i++) data[i] *= scale;
    }

    return channels;
  }

  /**
   * Close liquid raindrop splatter on shallow coastal water & wet-sand tidal
   * puddles right outside the under-deck drip-line. 100% unpitched dual-band
   * liquid broadband bursts (ZERO sine oscillators — pure liquid water-on-water
   * texture without any synthetic bubbling/gurgling).
   */
  _makeShoreWaterRainPcm(sr, seconds, seed) {
    const len = Math.max(1, Math.floor(seconds * sr));
    const channels = [new Float32Array(len), new Float32Array(len)];
    const count = Math.floor(230 * seconds);
    const slot = len / count;
    const invSr = 1 / sr;

    for (let ch = 0; ch < 2; ch++) {
      const data = channels[ch];
      const rnd = mulberry32((seed + ch * 0x517cc1b7) >>> 0);

      for (let n = 0; n < count; n++) {
        const start = Math.min(len - 1, Math.floor((n + rnd()) * slot));
        const fat = rnd() < 0.28;
        const amp = fat
          ? 0.44 + 0.56 * Math.pow(rnd(), 1.3)
          : 0.16 + 0.48 * Math.pow(rnd(), 1.55);

        const crownTau = fat ? 0.0028 + rnd() * 0.0026 : 0.0014 + rnd() * 0.0018;
        const poolTau = fat ? 0.0095 + rnd() * 0.0110 : 0.0048 + rnd() * 0.0065;
        const dur = Math.min(len, Math.max(24, Math.floor(poolTau * 4.6 * sr)));
        const attackSamples = Math.max(5, Math.floor((0.0007 + rnd() * 0.0009) * sr));
        const attackStep = Math.PI / attackSamples;

        const crownDec = Math.exp(-invSr / crownTau);
        const poolDec = Math.exp(-invSr / poolTau);
        // Slightly warmer, closer liquid water band (~360–3800 Hz) than open-sea sheet
        const lpA = fat ? 0.18 + rnd() * 0.14 : 0.28 + rnd() * 0.20;
        const hpA = fat ? 0.045 + rnd() * 0.04 : 0.075 + rnd() * 0.06;
        let crownEnv = 1;
        let poolEnv = 1;
        let lp1 = 0;
        let lp2 = 0;

        for (let k = 0; k < dur; k++) {
          const attack = k < attackSamples ? 0.5 - 0.5 * Math.cos(attackStep * k) : 1;
          const w = rnd() * 2 - 1;
          lp1 += lpA * (w - lp1);
          lp2 += hpA * (lp1 - lp2);
          const crown = lp1 - lp2;
          const body = lp2 * 0.52;
          const v = crown * crownEnv * 0.88 + body * poolEnv * 0.36;
          crownEnv *= crownDec;
          poolEnv *= poolDec;
          const idx = start + k;
          data[idx >= len ? idx - len : idx] += v * attack * amp;
        }
      }

      let peak = 0;
      for (let i = 0; i < len; i++) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      const scale = peak > 1e-5 ? 0.84 / peak : 1;
      for (let i = 0; i < len; i++) data[i] *= scale;
    }

    return channels;
  }

  /**
   * "雨打芭蕉" — Rain falling onto broad wet tropical banana & palm leaves.
   * Pure broadband physics (ZERO pitched sine oscillators — real flat leaves
   * never ring like hollow bamboo tubes!): each drop combines a crisp short
   * waxy-leaf water slap (550 Hz–4.5 kHz band-shaped noise burst) with a soft
   * flexible foliage rustle tail.
   */
  _makeLeafPatterPcm(sr, seconds, seed) {
    const len = Math.max(1, Math.floor(seconds * sr));
    const channels = [new Float32Array(len), new Float32Array(len)];
    const count = Math.floor(138 * seconds);
    const slot = len / count;
    const invSr = 1 / sr;

    for (let ch = 0; ch < 2; ch++) {
      const data = channels[ch];
      const rnd = mulberry32((seed + ch * 0x2c1b3c6d) >>> 0);

      for (let n = 0; n < count; n++) {
        const start = Math.min(len - 1, Math.floor((n + rnd()) * slot));
        const heavy = rnd() < 0.24;
        // Power-law droplet size distribution: many light wet taps, fewer fat leaf slaps
        const amp = heavy
          ? 0.48 + 0.52 * Math.pow(rnd(), 1.2)
          : 0.14 + 0.48 * Math.pow(rnd(), 1.5);
        // Very short, unpitched waxy slap (1.8–5.8 ms) + soft foliage rustle tail (10–28 ms)
        const slapTau = heavy ? 0.0032 + rnd() * 0.0028 : 0.0016 + rnd() * 0.0022;
        const rustleTau = heavy ? 0.015 + rnd() * 0.016 : 0.007 + rnd() * 0.010;
        const dur = Math.min(len, Math.max(24, Math.floor(rustleTau * 5.2 * sr)));
        const attackSamples = Math.max(5, Math.floor((heavy ? 0.0009 : 0.0005) * sr));
        const attackStep = Math.PI / attackSamples;

        // Band-shaped noise via difference of two 1-pole lowpass filters (zero resonant pitch!)
        const hiAlpha = heavy ? 0.34 + rnd() * 0.14 : 0.46 + rnd() * 0.18;
        const loAlpha = heavy ? 0.055 + rnd() * 0.035 : 0.085 + rnd() * 0.045;
        const rustleAlpha = 0.20 + rnd() * 0.12;
        const slapDecay = Math.exp(-invSr / slapTau);
        const rustleDecay = Math.exp(-invSr / rustleTau);
        let slapEnv = 1;
        let rustleEnv = 1;
        let lpHi = 0;
        let lpLo = 0;
        let lpRustle = 0;

        for (let k = 0; k < dur; k++) {
          const attack = k < attackSamples ? 0.5 - 0.5 * Math.cos(attackStep * k) : 1;
          const w = rnd() * 2 - 1;
          lpHi += hiAlpha * (w - lpHi);
          lpLo += loAlpha * (w - lpLo);
          lpRustle += rustleAlpha * (w - lpRustle);
          // Waxy broad-leaf droplet splat + soft foliage rustle (100% atonal)
          const slap = (lpHi - lpLo) * attack * slapEnv;
          const rustle = (lpRustle - lpLo * 0.9) * attack * rustleEnv * (heavy ? 0.42 : 0.26);
          slapEnv *= slapDecay;
          rustleEnv *= rustleDecay;
          const idx = start + k;
          data[idx >= len ? idx - len : idx] += (slap * 0.78 + rustle * 0.48) * amp;
        }
      }

      let peak = 0;
      for (let i = 0; i < len; i++) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      const scale = peak > 1e-5 ? 0.85 / peak : 1;
      for (let i = 0; i < len; i++) data[i] *= scale;
    }

    return channels;
  }

  /** One four-second surf swell, generated with an asymmetric envelope. */
  _makeSurfPcm(sr, seconds, seed) {
    const len = Math.max(1, Math.floor(seconds * sr));
    const channels = [new Float32Array(len), new Float32Array(len)];

    for (let ch = 0; ch < 2; ch++) {
      const data = channels[ch];
      const rnd = mulberry32((seed + ch * 0x27d4eb2f) >>> 0);
      let brown = 0;
      let peak = 0;
      for (let i = 0; i < len; i++) {
        const u = i / len;
        const swell = Math.pow(Math.sin(Math.PI * u), 1.7);
        const white = rnd() * 2 - 1;
        brown = (brown + 0.02 * white) / 1.02;
        const splash = white * 0.22 * swell * swell;
        data[i] = (brown * 2.6 + splash) * swell;
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      const scale = peak > 1e-5 ? 0.85 / peak : 1;
      for (let i = 0; i < len; i++) data[i] *= scale;
    }

    return channels;
  }

  /** Sharp thunder crack buffer: brief tearing transient with a short tail. */
  _makeCrackPcm(sr, seconds, seed) {
    const len = Math.max(1, Math.floor(seconds * sr));
    const channels = [new Float32Array(len), new Float32Array(len)];
    const bodyStep = Math.exp(-1 / (0.16 * sr));
    const atkStep = Math.exp(-1 / (0.008 * sr));

    for (let ch = 0; ch < 2; ch++) {
      const data = channels[ch];
      const rnd = mulberry32((seed + ch * 0x68e31da4) >>> 0);
      let body = 1;
      let attack = 1;
      let peak = 0;
      for (let i = 0; i < len; i++) {
        data[i] = (rnd() * 2 - 1) * (body * 0.62 + attack * 0.5);
        body *= bodyStep;
        attack *= atkStep;
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      const scale = peak > 1e-5 ? 0.9 / peak : 1;
      for (let i = 0; i < len; i++) data[i] *= scale;
    }

    return channels;
  }

  /** Six tiny, dry fire pops. Randomly picked and pitched per crackle. */
  _makeCracklePcms(sr) {
    const list = [];
    const invSr = 1 / sr;

    for (let n = 0; n < 6; n++) {
      const rnd = mulberry32((0xc0ffee + n * 7919) >>> 0);
      const seconds = 0.08 + rnd() * 0.2;
      const len = Math.max(8, Math.floor(seconds * sr));
      const channels = [new Float32Array(len), new Float32Array(len)];
      const pops = 2 + Math.floor(rnd() * 4);

      for (let ch = 0; ch < 2; ch++) {
        const data = channels[ch];
        const crnd = mulberry32((0xc0ffee + n * 7919 + ch * 104729) >>> 0);
        for (let p = 0; p < pops; p++) {
          const start = Math.floor(crnd() * (len - 8));
          const amp = 0.3 + crnd() * 0.7;
          const tau = 0.0008 + crnd() * 0.006;
          const dur = Math.min(len - start, Math.max(8, Math.floor(tau * 6 * sr)));
          const tone = crnd() < 0.35 ? 90 + crnd() * 260 : 0;
          const phase = crnd() * TAU;
          const decayStep = Math.exp(-invSr / tau);
          let env = 1;
          for (let k = 0; k < dur; k++) {
            let v = crnd() * 2 - 1;
            if (tone > 0) v = v * 0.7 + Math.sin(phase + TAU * tone * (k * invSr)) * 0.3;
            data[start + k] += v * env * amp;
            env *= decayStep;
          }
        }

        let peak = 0;
        for (let i = 0; i < len; i++) {
          const a = Math.abs(data[i]);
          if (a > peak) peak = a;
        }
        const scale = peak > 1e-5 ? 0.85 / peak : 1;
        for (let i = 0; i < len; i++) data[i] *= scale;
      }
      list.push(channels);
    }

    return list;
  }

  /** Stereo convolution impulse: 3.4 s of warm, dark air-damped room/bay tail. */
  _makeReverbPcm(sr, seconds) {
    const len = Math.max(1, Math.floor(seconds * sr));
    const channels = [new Float32Array(len), new Float32Array(len)];
    const invSr = 1 / sr;
    const decayStep = Math.exp(-1.38 * invSr);
    const onsetSamples = Math.max(1, Math.floor(0.025 * sr));

    for (let ch = 0; ch < 2; ch++) {
      const data = channels[ch];
      const rnd = mulberry32((0x1badc0de + ch * 0x2545f491) >>> 0);
      let lp1 = 0;
      let lp2 = 0;
      let decay = 1;
      for (let i = 0; i < len; i++) {
        const t = i * invSr;
        const onset = i < onsetSamples ? i / onsetSamples : 1;
        const white = rnd() * 2 - 1;
        const damp = 0.24 / (1 + t * 1.45);
        lp1 += damp * (white - lp1);
        lp2 += damp * (lp1 - lp2);
        data[i] = lp2 * decay * onset;
        decay *= decayStep;
      }

      for (let k = 0; k < 8; k++) {
        const pos = Math.floor((0.01 + rnd() * 0.085) * sr);
        const amp = (rnd() * 2 - 1) * 0.085 * (1 - k * 0.08);
        for (let j = 0; j < 6 && pos + j < len; j++) {
          data[pos + j] += amp * (1 - j / 6);
        }
      }

      let peak = 0;
      for (let i = 0; i < len; i++) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      const scale = peak > 1e-5 ? 0.68 / peak : 1;
      for (let i = 0; i < len; i++) data[i] *= scale;
    }

    return channels;
  }

  // ------------------------------------------------------------------- graph

  _buildGraph() {
    const ctx = this._ctx;
    const b = this._buffers;
    const self = this;

    const gain = (value = 1) => {
      const g = ctx.createGain();
      g.gain.value = value;
      return g;
    };
    const filter = (type, freq, q = 0.7) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      return f;
    };
    const startLoop = (buffer, rate = 1, offset = 0.5) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.playbackRate.value = rate;
      const startAt = ctx.currentTime + 0.03;
      try {
        src.start(startAt, (((offset % 1) + 1) % 1) * buffer.duration);
      } catch (e) {
        try {
          src.start(startAt);
        } catch (err) {
          /* ignore */
        }
      }
      self._sources.push(src);
      return src;
    };
    const startOsc = (freq, type = 'sine') => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      try {
        o.start(ctx.currentTime + 0.03);
      } catch (e) {
        /* ignore */
      }
      self._sources.push(o);
      return o;
    };
    const makeLfo = (freq, targets) => {
      const o = startOsc(freq * (0.85 + Math.random() * 0.3), 'sine');
      for (const [param, depth] of targets) {
        const d = gain(depth);
        o.connect(d);
        d.connect(param);
      }
      return o;
    };

    // ---------------------------------------------------------- master chain
    // No dynamics processing on the master path at all. The old glue
    // compressor and the saturating waveshaper both squashed the rain under a
    // loud thunder envelope, which sounded like the rain cutting out and
    // slowly coming back. A sleep storm needs a linear master:
    // mix -> resume fade -> volume -> destination.
    const mix = gain(0.82);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = 0;
    comp.knee.value = 0;
    comp.ratio.value = 1;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = 0;
    limiter.knee.value = 0;
    limiter.ratio.value = 1;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.1;

    const softClip = ctx.createWaveShaper();
    softClip.curve = makeSoftClipCurve(2048);
    softClip.oversample = '2x';

    // Short fade-in after a visibility/OS suspend so resume never starts with
    // an edge; it is otherwise exactly unity.
    const resumeFade = gain(1);
    const sleepFade = gain(this._sleepFade);

    // Sleep-grade linear velvet tone chain: gently warms the low-mids and
    // softly rolls off fatiguing upper-treble hiss without any compression or
    // pumping. Controlled live by the user's warmth slider.
    const masterLowShelf = filter('lowshelf', 230, 0.7);
    masterLowShelf.gain.value = 1.8;
    const masterHighShelf = filter('highshelf', 3800, 0.7);
    masterHighShelf.gain.value = -2.4;
    const masterSleepLP = filter('lowpass', 6800, 0.55);

    const master = gain(0.0001);
    // Completely linear master path: zero gain-reduction pumping!
    mix.connect(masterLowShelf);
    masterLowShelf.connect(masterHighShelf);
    masterHighShelf.connect(masterSleepLP);
    masterSleepLP.connect(resumeFade);
    resumeFade.connect(sleepFade);
    sleepFade.connect(master);
    master.connect(ctx.destination);

    // ---------------------------------------------------------------- reverb
    const reverbSend = gain(1);
    const preDelay = ctx.createDelay(0.12);
    preDelay.delayTime.value = 0.02;
    const convolver = ctx.createConvolver();
    convolver.normalize = true;
    convolver.buffer = b.reverb;
    const reverbReturn = gain(0.35);
    reverbSend.connect(preDelay);
    preDelay.connect(convolver);
    convolver.connect(reverbReturn);
    reverbReturn.connect(mix);

    // ----------------------------------------------------------------- buses
    const rainBus = gain();
    const windBus = gain();
    const seaBus = gain();
    const roofBus = gain();
    const umbrellaBus = gain();
    const umbrellaImpactBus = gain();
    const umbrellaMechBus = gain();
    const windowClosedBus = gain();
    const windowOpenBus = gain(0);
    const windowDetailBus = gain();
    const bridgeAmbienceBus = gain(0);
    const bridgeDetailBus = gain();
    const leafRoofBus = gain(0);
    const leafImpactBus = gain(0);
    const shelterDetailBus = gain();
    const candleBus = gain(0);
    const personalCanopyBus = gain(0);
    const personalImpactBus = gain(0);
    const rainFloorBus = gain(0);
    const sampleUmbrellaBus = gain(0);
    const sampleTarpBus = gain(0);
    const sampleTentBus = gain(0);
    const glassRoofBus = gain(0);
    const glassImpactBus = gain(0);
    const sampleGlassBus = gain(0);
    const tinRoofBus = gain(0);
    const tinImpactBus = gain(0);
    const sampleTinBus = gain(0);
    const burlapRoofBus = gain(0);
    const burlapImpactBus = gain(0);
    const sampleBurlapBus = gain(0);
    const sampleRockBus = gain(0);
    const rockDripImpactBus = gain(0);
    const raftCanopyBus = gain(0);
    const raftCanopyImpactBus = gain(0);
    const seaRainBus = gain(0);
    const shoreWaterRainBus = gain(0);
    const shoreSplashImpactBus = gain(0);
    const deckPlankBus = gain(0);
    const deckPlankImpactBus = gain(0);
    const forestFoliageBus = gain(0);
    const forestRustleBus = gain(0);
    const forestImpactBus = gain(0);
    const rockEchoGain = gain(0);
    const fireBus = gain();
    const interiorBus = gain();
    const mastBus = gain();
    const thunderBus = gain(0.42);
    const thunderTone = filter('lowpass', 1800, 0.5);
    const creatureBus = gain();
    const oneShotBus = gain();

    // Independent tremolo stages for the new location layers. Their bases stay
    // non-zero so an LFO can never resurrect a zeroed bus.
    const bridgeTrem = gain(0.86);
    const candleTrem = gain(0.8);

    // One-shot transients are tucked *before* the mix. The master itself stays
    // static (see above), so no event can duck the continuous beds, but these
    // keep loud thunder/creature/creak hits from making the soft clip work too
    // hard. Their gain reduction affects only the event bus.
    const eventComp = (threshold, ratio, attack, release) => {
      const c = ctx.createDynamicsCompressor();
      c.threshold.value = threshold;
      c.knee.value = 6;
      c.ratio.value = ratio;
      c.attack.value = attack;
      c.release.value = release;
      return c;
    };
    const thunderComp = eventComp(-12, 4, 0.003, 0.22);
    const creatureComp = eventComp(-16, 3, 0.01, 0.35);
    const oneShotComp = eventComp(-14, 3, 0.004, 0.2);

    const outsideBus = gain();
    const outsideFilter = filter('lowpass', 19000, 0.5);
    outsideBus.connect(outsideFilter);
    outsideFilter.connect(mix);

    // Weather-driven tremolo gains sit after each bed and stay at a non-zero
    // base, so LFO modulation can never resurrect a silenced layer.
    const rainTrem = gain(0.9);
    const rainGust = gain(1);
    rainBus.connect(rainTrem);
    rainTrem.connect(rainGust);
    rainGust.connect(outsideBus);

    const windTrem = gain(0.82);
    const windGust = gain(1);
    windBus.connect(windTrem);
    windTrem.connect(windGust);
    windGust.connect(outsideBus);

    const seaTrem = gain(0.85);
    seaBus.connect(seaTrem);
    seaTrem.connect(outsideBus);

    // Umbrella and window are their own clean seams: both bypass the cabin's
    // outside low-pass so their levels can be re-tuned or sample-replaced
    // independently of the general rain/wind/sea beds.
    umbrellaBus.connect(mix);
    umbrellaImpactBus.connect(mix);
    umbrellaMechBus.connect(mix);

    // Bridge and natural-refuge beds are independent direct-to-mix buses. They
    // bypass the cabin/umbrella filter chain so they can be sample-replaced or
    // re-balanced per location without touching any existing weather bus.
    bridgeAmbienceBus.connect(bridgeTrem);
    bridgeTrem.connect(mix);
    bridgeDetailBus.connect(mix);
    leafRoofBus.connect(mix);
    leafImpactBus.connect(mix);
    shelterDetailBus.connect(mix);
    candleBus.connect(candleTrem);
    candleTrem.connect(mix);
    personalCanopyBus.connect(mix);
    personalImpactBus.connect(mix);

    // Safety floor for the continuous rain. This path bypasses every cabin /
    // canopy / event / compression / soft-clip stage, so no transient, duck or
    // scene crossfade can mute it while the scene still says it is raining. It
    // joins at the resume-fade point, so master volume/mute still apply.
    rainFloorBus.connect(resumeFade);

    // CC0 canopy texture layers (populated after decode at boot).
    sampleUmbrellaBus.connect(mix);
    sampleTarpBus.connect(mix);
    sampleTentBus.connect(mix);
    glassRoofBus.connect(mix);
    glassImpactBus.connect(mix);
    sampleGlassBus.connect(mix);
    tinRoofBus.connect(mix);
    tinImpactBus.connect(mix);
    sampleTinBus.connect(mix);
    burlapRoofBus.connect(mix);
    burlapImpactBus.connect(mix);
    sampleBurlapBus.connect(mix);
    sampleRockBus.connect(mix);
    rockDripImpactBus.connect(mix);
    raftCanopyBus.connect(mix);
    raftCanopyImpactBus.connect(mix);
    seaRainBus.connect(mix);
    shoreWaterRainBus.connect(mix);
    shoreSplashImpactBus.connect(mix);
    deckPlankBus.connect(mix);
    deckPlankImpactBus.connect(mix);
    forestFoliageBus.connect(mix);
    forestRustleBus.connect(mix);
    forestImpactBus.connect(mix);

    // Coastal back-rock alcove echo: 4-tap prime-spaced diffused stone early
    // reflections (27 / 41 / 59 / 81 ms, stone-damped 250–2150 Hz) creating the
    // natural sheltering feel of dark basalt rock right behind the beach chair.
    const rockEchoIn = gain(1);
    const rockEchoHP = filter('highpass', 250, 0.58);
    const rockEchoLP = filter('lowpass', 2150, 0.58);
    rockEchoIn.connect(rockEchoHP);
    rockEchoHP.connect(rockEchoLP);
    const rockTaps = [
      { t: 0.027, pan: -0.56, lvl: 0.62 },
      { t: 0.041, pan: 0.48, lvl: 0.56 },
      { t: 0.059, pan: -0.28, lvl: 0.44 },
      { t: 0.081, pan: 0.34, lvl: 0.36 },
    ];
    const rockDelays = rockTaps.map((tap) => {
      const d = ctx.createDelay(0.16);
      d.delayTime.value = tap.t;
      const g = gain(tap.lvl);
      rockEchoLP.connect(d);
      d.connect(g);
      if (ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = tap.pan;
        g.connect(p);
        p.connect(rockEchoGain);
      } else {
        g.connect(rockEchoGain);
      }
      return d;
    });
    // Gentle cross-diffusion between outer stone reflections (zero metallic ringing)
    const rockDiffA = gain(0.12);
    const rockDiffB = gain(0.11);
    rockDelays[0].connect(rockDiffA);
    rockDiffA.connect(rockDelays[2]);
    rockDelays[1].connect(rockDiffB);
    rockDiffB.connect(rockDelays[3]);
    rockEchoGain.connect(mix);

    const echoFeedSea = gain(0.52);
    const echoFeedShore = gain(0.58);
    const echoFeedShoreImp = gain(0.64);
    const echoFeedDeck = gain(0.76);
    const echoFeedDeckImp = gain(0.88);
    seaRainBus.connect(echoFeedSea);
    echoFeedSea.connect(rockEchoIn);
    shoreWaterRainBus.connect(echoFeedShore);
    echoFeedShore.connect(rockEchoIn);
    shoreSplashImpactBus.connect(echoFeedShoreImp);
    echoFeedShoreImp.connect(rockEchoIn);
    deckPlankBus.connect(echoFeedDeck);
    echoFeedDeck.connect(rockEchoIn);
    deckPlankImpactBus.connect(echoFeedDeckImp);
    echoFeedDeckImp.connect(rockEchoIn);

    const winClosedTrem = gain(0.95);
    const winOpenTrem = gain(0.9);
    windowClosedBus.connect(winClosedTrem);
    winClosedTrem.connect(mix);
    windowOpenBus.connect(winOpenTrem);
    winOpenTrem.connect(mix);
    windowDetailBus.connect(mix);

    mastBus.connect(outsideBus);
    thunderBus.connect(thunderTone);
    thunderTone.connect(thunderComp);
    thunderComp.connect(outsideBus);
    creatureBus.connect(creatureComp);
    creatureComp.connect(outsideBus);

    roofBus.connect(mix);
    fireBus.connect(mix);
    interiorBus.connect(mix);
    oneShotBus.connect(oneShotComp);
    oneShotComp.connect(mix);

    // Reverb sends from the beds (events add their own sends).
    const send = (from, amount) => {
      const g = gain(amount);
      from.connect(g);
      g.connect(reverbSend);
    };
    send(rainBus, 0.1);
    send(windBus, 0.09);
    send(seaBus, 0.17);
    send(roofBus, 0.07);
    send(seaRainBus, 0.24);
    send(shoreWaterRainBus, 0.22);
    send(shoreSplashImpactBus, 0.24);
    send(deckPlankBus, 0.20);
    send(deckPlankImpactBus, 0.26);
    send(forestFoliageBus, 0.16);
    send(forestRustleBus, 0.18);
    send(forestImpactBus, 0.19);
    send(umbrellaBus, 0.05);
    send(umbrellaImpactBus, 0.08);
    send(umbrellaMechBus, 0.13);
    send(bridgeAmbienceBus, 0.1);
    send(bridgeDetailBus, 0.16);
    send(leafRoofBus, 0.08);
    send(leafImpactBus, 0.1);
    send(shelterDetailBus, 0.14);
    send(candleBus, 0.04);
    send(personalCanopyBus, 0.08);
    send(personalImpactBus, 0.12);
    send(rainFloorBus, 0.04);
    send(sampleUmbrellaBus, 0.07);
    send(sampleTarpBus, 0.07);
    send(sampleTentBus, 0.07);
    send(glassRoofBus, 0.11);
    send(glassImpactBus, 0.13);
    send(sampleGlassBus, 0.1);
    send(tinRoofBus, 0.1);
    send(tinImpactBus, 0.12);
    send(sampleTinBus, 0.09);
    send(burlapRoofBus, 0.11);
    send(burlapImpactBus, 0.12);
    send(sampleBurlapBus, 0.10);
    send(sampleRockBus, 0.18);
    send(rockDripImpactBus, 0.22);
    send(raftCanopyBus, 0.12);
    send(raftCanopyImpactBus, 0.14);
    send(windowClosedBus, 0.12);
    send(windowOpenBus, 0.16);
    send(windowDetailBus, 0.1);
    send(fireBus, 0.03);
    send(interiorBus, 0.04);
    send(mastBus, 0.12);
    send(oneShotBus, 0.07);

    // ------------------------------------------------------------ rain: hiss
    // Silky upper-air rain curtain: smoothly band-limited to avoid ear-fatiguing
    // digital white-noise fizz above 7.5 kHz while keeping crisp stereo rain air.
    const rainHissHP = filter('highpass', 1950, 0.55);
    const rainHissLP = filter('lowpass', 7400, 0.5);
    const rainHissGain = gain(0);
    startLoop(b.white, 0.985, 0.13).connect(rainHissHP);
    startLoop(b.pink, 1.015, 0.59).connect(rainHissHP);
    rainHissHP.connect(rainHissLP);
    rainHissLP.connect(rainHissGain);
    rainHissGain.connect(rainBus);

    // --------------------------------------------------- rain: dense mid bed
    const rainMidFilter = filter('bandpass', 1020, 0.62);
    const rainMidGain = gain(0);
    startLoop(b.pink, 0.994, 0.37).connect(rainMidFilter);
    startLoop(b.pink, 1.006, 0.71).connect(rainMidFilter);
    rainMidFilter.connect(rainMidGain);
    rainMidGain.connect(rainBus);

    // ------------------------------------------------------- rain: low wash
    const rainWashFilter = filter('lowpass', 460, 0.65);
    const rainWashGain = gain(0);
    startLoop(b.brown, 0.92, 0.61).connect(rainWashFilter);
    rainWashFilter.connect(rainWashGain);
    rainWashGain.connect(rainBus);

    // Two decorrelated phrases of the 20 s smooth-attack wet-deck/raindrop bed.
    const rainPatterFilter = filter('bandpass', 1750, 0.55);
    const rainPatterGain = gain(0);
    const rainPatterSrc = startLoop(b.rainPatter, 1.0, 0.47);
    const rainPatterSrcB = startLoop(b.rainPatter, 0.9967, 0.13);
    rainPatterSrc.connect(rainPatterFilter);
    rainPatterSrcB.connect(rainPatterFilter);
    rainPatterFilter.connect(rainPatterGain);
    rainPatterGain.connect(rainBus);

    // ---------------------------------------- rain: ocean-surface micro-bubbles
    // Dedicated water-on-water rain shimmer (gentle Minnaert micro-bubbles).
    const rainWaterHP = filter('highpass', 750, 0.6);
    const rainWaterLP = filter('lowpass', 4200, 0.6);
    const rainWaterGain = gain(0);
    const rainWaterSrcA = startLoop(b.waterRain, 1.0, 0.29);
    const rainWaterSrcB = startLoop(b.waterRain, 0.991, 0.73);
    rainWaterSrcA.connect(rainWaterHP);
    rainWaterSrcB.connect(rainWaterHP);
    rainWaterHP.connect(rainWaterLP);
    rainWaterLP.connect(rainWaterGain);
    rainWaterGain.connect(rainBus);

    // ---------------------------------------------------------- wind: body
    const windLowLP = filter('lowpass', 235, 0.75);
    const windLowGain = gain(0);
    startLoop(b.pink, 0.88, 0.21).connect(windLowLP);
    windLowLP.connect(windLowGain);
    windLowGain.connect(windBus);

    // -------------------------------------------------- wind: soft sea breath
    const windMidBP = filter('bandpass', 440, 2.2);
    const windMidGain = gain(0);
    startLoop(b.pink, 1.03, 0.68).connect(windMidBP);
    windMidBP.connect(windMidGain);
    windMidGain.connect(windBus);

    // -------------------------------------------- wind: soft upper air sigh
    // Lower Q (4.2 instead of 14) so heavy wind breathes warmly without shrill whistling.
    const windWhistleBP = filter('bandpass', 1750, 4.2);
    const windWhistleGain = gain(0);
    const windWhistleBoost = gain(1);
    startLoop(b.pink, 0.91, 0.42).connect(windWhistleBP);
    windWhistleBP.connect(windWhistleGain);
    windWhistleGain.connect(windWhistleBoost);
    windWhistleBoost.connect(windBus);

    // ----------------------------------------------------------- sea: swell
    const seaLP = filter('lowpass', 160, 0.9);
    const seaGain = gain(0);
    startLoop(b.brown, 0.82, 0.44).connect(seaLP);
    seaLP.connect(seaGain);
    seaGain.connect(seaBus);

    // ------------------------------------------------------------ sea: foam
    const seaFoamHP = filter('highpass', 900, 0.5);
    const seaFoamLP = filter('lowpass', 5500, 0.5);
    const seaFoamGain = gain(0);
    startLoop(b.white, 0.93, 0.77).connect(seaFoamHP);
    seaFoamHP.connect(seaFoamLP);
    seaFoamLP.connect(seaFoamGain);
    seaFoamGain.connect(seaBus);

    // ------------------------------------------------------ roof: wood patter
    // Smooth, warm muffled timber-roof EQ (no resonant 430 Hz boxy hump).
    const roofPeak = filter('highpass', 150, 0.55);
    const roofLP = filter('lowpass', 1350, 0.55);
    const roofGain = gain(0);
    // Three decorrelated roof phrases over the same 12 s bed: rates/offsets
    // are deliberately non-harmonic so the combined patter has no short loop.
    const roofPatterA = startLoop(b.roofPatter, 0.985, 0.19);
    const roofPatterB = startLoop(b.roofPatter, 1.012, 0.63);
    const roofPatterC = startLoop(b.roofPatter, 1.0, 0.41);
    roofPatterA.connect(roofPeak);
    roofPatterB.connect(roofPeak);
    roofPatterC.connect(roofPeak);
    roofPeak.connect(roofLP);
    roofLP.connect(roofGain);
    roofGain.connect(roofBus);

    // Rain on the tin/wood roof detail: a thin metallic tick bed over the
    // wooden body, plus the scheduled `_roofMetalTick()` pings.
    const roofTinHP = filter('highpass', 1700, 0.7);
    const roofTinBP = filter('bandpass', 3600, 1.2);
    const roofTinGain = gain(0);
    startLoop(b.white, 0.88, 0.66).connect(roofTinHP);
    roofTinHP.connect(roofTinBP);
    roofTinBP.connect(roofTinGain);
    roofTinGain.connect(roofBus);

    // -------------------------------------------- umbrella: taut canvas skin
    // Continuous canvas mass: low-mid body + fine woven patter + a dark
    // tension shimmer. Impacts, flaps and rim drips live on umbrellaImpactBus.
    const umbrellaTrem = gain(0.88);
    umbrellaTrem.connect(umbrellaBus);

    const umbrellaHP = filter('highpass', 300, 0.7);
    const umbrellaLP = filter('lowpass', 2800, 0.6);
    const umbrellaFabricGain = gain(0);
    startLoop(b.white, 1.0, 0.31).connect(umbrellaHP);
    umbrellaHP.connect(umbrellaLP);
    umbrellaLP.connect(umbrellaFabricGain);
    umbrellaFabricGain.connect(umbrellaTrem);

    const umbrellaWovenHP = filter('highpass', 420, 0.6);
    const umbrellaWovenLP = filter('lowpass', 5200, 0.6);
    const umbrellaWovenGain = gain(0);
    const umbrellaWovenSrc = startLoop(b.rainPatter, 1.04, 0.71);
    const umbrellaWovenSrcB = startLoop(b.rainPatter, 1.0325, 0.23);
    umbrellaWovenSrc.connect(umbrellaWovenHP);
    umbrellaWovenSrcB.connect(umbrellaWovenHP);
    umbrellaWovenHP.connect(umbrellaWovenLP);
    umbrellaWovenLP.connect(umbrellaWovenGain);
    umbrellaWovenGain.connect(umbrellaTrem);

    const umbrellaBodyPeak = filter('peaking', 130, 1.1);
    umbrellaBodyPeak.gain.value = 4;
    const umbrellaBodyLP = filter('lowpass', 240, 0.9);
    const umbrellaBodyGain = gain(0);
    startLoop(b.brown, 0.8, 0.43).connect(umbrellaBodyPeak);
    umbrellaBodyPeak.connect(umbrellaBodyLP);
    umbrellaBodyLP.connect(umbrellaBodyGain);
    umbrellaBodyGain.connect(umbrellaBus);

    // Slow tension shimmer: darker and quieter than the old bright hiss.
    const chorusDelay = ctx.createDelay(0.08);
    chorusDelay.delayTime.value = 0.016;
    const umbrellaChorusHP = filter('highpass', 300, 0.6);
    const umbrellaChorusLP = filter('lowpass', 2200, 0.6);
    const umbrellaChorusGain = gain(0);
    startLoop(b.pink, 0.994, 0.83).connect(umbrellaChorusHP);
    umbrellaChorusHP.connect(chorusDelay);
    chorusDelay.connect(umbrellaChorusLP);
    umbrellaChorusLP.connect(umbrellaChorusGain);
    umbrellaChorusGain.connect(umbrellaTrem);

    // ------------------------------------------ personal handheld umbrella
    // Close, tight rain texture; separate bus so it can be replaced or mixed
    // independently of the large porch umbrella. Two decorrelated grain loops
    // keep it continuous while the state crossfade opens/closes the bus.
    const personalPatterHP = filter('highpass', 500, 0.7);
    const personalPatterLP = filter('lowpass', 9500, 0.6);
    const personalPatterGain = gain(0);
    const personalPatterSrc = startLoop(b.rainPatter, 1.075, 0.21);
    const personalPatterSrcB = startLoop(b.rainPatter, 0.948, 0.63);
    personalPatterSrc.connect(personalPatterHP);
    personalPatterSrcB.connect(personalPatterHP);
    personalPatterHP.connect(personalPatterLP);
    personalPatterLP.connect(personalPatterGain);
    personalPatterGain.connect(personalCanopyBus);

    const personalFineHP = filter('highpass', 2400, 0.6);
    const personalFineLP = filter('lowpass', 6800, 0.55);
    const personalFineGain = gain(0);
    startLoop(b.white, 1.16, 0.47).connect(personalFineHP);
    personalFineHP.connect(personalFineLP);
    personalFineLP.connect(personalFineGain);
    personalFineGain.connect(personalCanopyBus);

    const personalBodyLP = filter('lowpass', 420, 0.7);
    const personalBodyGain = gain(0);
    startLoop(b.pink, 0.92, 0.58).connect(personalBodyLP);
    personalBodyLP.connect(personalBodyGain);
    personalBodyGain.connect(personalCanopyBus);

    // --------------------------------------------- rain continuity safety net
    // A deliberately quiet rain layer that bypasses every event, cabin,
    // umbrella, bridge and refuge stage. It is only a floor: the main rain
    // remains the dominant sound.
    const rainFloorHP = filter('highpass', 150, 0.6);
    const rainFloorLP = filter('lowpass', 1200, 0.6);
    const rainFloorGain = gain(0.45);
    startLoop(b.pink, 0.97, 0.33).connect(rainFloorHP);
    startLoop(b.rainPatter, 1.03, 0.77).connect(rainFloorHP);
    rainFloorHP.connect(rainFloorLP);
    rainFloorLP.connect(rainFloorGain);
    rainFloorGain.connect(rainFloorBus);

    // ------------------------------------- CC0 canopy texture input filters
    // Decoded real BigSoundBank CC0 recordings feed these inputs after boot.
    // Smooth sleep-friendly bandwidth preserves real taut-fabric/leaf transients
    // while removing harsh upper-treble bird/mic artifacts.
    const sampleUmbrellaHP = filter('highpass', 110, 0.6);
    const sampleUmbrellaLP = filter('lowpass', 4800, 0.55);
    sampleUmbrellaHP.connect(sampleUmbrellaLP);
    sampleUmbrellaLP.connect(sampleUmbrellaBus);
    const sampleTarpHP = filter('highpass', 155, 0.6);
    const sampleTarpBody = filter('peaking', 480, 0.75);
    sampleTarpBody.gain.value = 1.8;
    const sampleTarpSnap = filter('peaking', 2100, 0.85);
    sampleTarpSnap.gain.value = 1.6;
    const sampleTarpLP = filter('lowpass', 5600, 0.55);
    sampleTarpHP.connect(sampleTarpBody);
    sampleTarpBody.connect(sampleTarpSnap);
    sampleTarpSnap.connect(sampleTarpLP);
    sampleTarpLP.connect(sampleTarpBus);
    const sampleTentHP = filter('highpass', 300, 0.707);
    const sampleTentHP2 = filter('highpass', 240, 0.707);
    const sampleTentLP = filter('lowpass', 5800, 0.55);
    sampleTentHP.connect(sampleTentHP2);
    sampleTentHP2.connect(sampleTentLP);
    sampleTentLP.connect(sampleTentBus);
    const sampleGlassHP = filter('highpass', 260, 0.65);
    const sampleGlassLP = filter('lowpass', 11500, 0.55);
    sampleGlassHP.connect(sampleGlassLP);
    sampleGlassLP.connect(sampleGlassBus);
    const sampleTinHP = filter('highpass', 210, 0.65);
    const sampleTinLP = filter('lowpass', 11000, 0.55);
    sampleTinHP.connect(sampleTinLP);
    sampleTinLP.connect(sampleTinBus);
    // Woven burlap / coarse linen canopy CC0 field recording: warm fibrous weave body.
    const sampleBurlapHP = filter('highpass', 135, 0.6);
    const sampleBurlapBody = filter('peaking', 420, 0.75);
    sampleBurlapBody.gain.value = 2.2;
    const sampleBurlapWeave = filter('peaking', 1650, 0.85);
    sampleBurlapWeave.gain.value = 1.4;
    const sampleBurlapLP = filter('lowpass', 5800, 0.55);
    sampleBurlapHP.connect(sampleBurlapBody);
    sampleBurlapBody.connect(sampleBurlapWeave);
    sampleBurlapWeave.connect(sampleBurlapLP);
    sampleBurlapLP.connect(sampleBurlapBus);
    // Wet basalt boulder raindrop CC0 field recording: crisp stone impact detail.
    const sampleRockHP = filter('highpass', 280, 0.65);
    const sampleRockPeak = filter('peaking', 2100, 0.8);
    sampleRockPeak.gain.value = 1.8;
    const sampleRockLP = filter('lowpass', 7200, 0.55);
    sampleRockHP.connect(sampleRockPeak);
    sampleRockPeak.connect(sampleRockLP);
    sampleRockLP.connect(sampleRockBus);

    // ----------------------------------------- boulder 2nd floor: woven burlap
    // Warm damped coarse-jute/linen weave patter supporting the real CC0 burlap
    // recording (zero metallic ping, zero hollow sine gurgle).
    const burlapPatterHP = filter('highpass', 240, 0.6);
    const burlapPatterBody = filter('peaking', 520, 0.75);
    burlapPatterBody.gain.value = 2.0;
    const burlapPatterLP = filter('lowpass', 3600, 0.55);
    const burlapPatterGain = gain(0);
    const burlapPatterA = startLoop(b.rainPatter, 0.91, 0.23);
    const burlapPatterB = startLoop(b.rainPatter, 0.968, 0.71);
    burlapPatterA.connect(burlapPatterHP);
    burlapPatterB.connect(burlapPatterHP);
    burlapPatterHP.connect(burlapPatterBody);
    burlapPatterBody.connect(burlapPatterLP);
    burlapPatterLP.connect(burlapPatterGain);
    burlapPatterGain.connect(burlapRoofBus);

    // ----------------------------------------- reef cove fishing raft canopy
    // Taut oilcloth-canvas & rain-awning patter supporting real CC0 canvas + tarp
    // field recordings (warm membrane mid-body + crisp stretched awning patters).
    const raftPatterHP = filter('highpass', 210, 0.6);
    const raftPatterBody = filter('peaking', 460, 0.8);
    raftPatterBody.gain.value = 2.1;
    const raftPatterSnap = filter('peaking', 1950, 0.9);
    raftPatterSnap.gain.value = 1.5;
    const raftPatterLP = filter('lowpass', 4800, 0.55);
    const raftCanopyPatterGain = gain(0);
    const raftPatterA = startLoop(b.rainPatter, 0.94, 0.19);
    const raftPatterB = startLoop(b.rainPatter, 1.032, 0.66);
    raftPatterA.connect(raftPatterHP);
    raftPatterB.connect(raftPatterHP);
    raftPatterHP.connect(raftPatterBody);
    raftPatterBody.connect(raftPatterSnap);
    raftPatterSnap.connect(raftPatterLP);
    raftPatterLP.connect(raftCanopyPatterGain);
    raftCanopyPatterGain.connect(raftCanopyBus);

    // ---------------------------- headland coastal forest: wet-leaf rain & rustle
    // Pure broadband wet-foliage canopy shimmer (zero low-mid boxiness or hollow knocks):
    // dual stereo-decorrelated rainPatter loops + soft pink leaf-wash -> HP 860 Hz ->
    // organic wet-leaf presence peak @ 2.35 kHz -> density-modulated LP -> forestFoliageBus.
    const forestFoliageHP = filter('highpass', 860, 0.62);
    const forestFoliagePeak = filter('peaking', 2350, 0.85);
    forestFoliagePeak.gain.value = 2.4;
    const forestFoliageLP = filter('lowpass', 6800, 0.55);
    const forestPatterGain = gain(0.75);
    const forestShimmerGain = gain(0.32);

    const forestPatL = startLoop(b.rainPatter, 1.07, 0.19);
    const forestPatR = startLoop(b.rainPatter, 0.893, 0.63);
    if (ctx.createStereoPanner) {
      const fPanL = ctx.createStereoPanner();
      fPanL.pan.value = -0.68;
      const fPanR = ctx.createStereoPanner();
      fPanR.pan.value = 0.68;
      forestPatL.connect(fPanL);
      fPanL.connect(forestPatterGain);
      forestPatR.connect(fPanR);
      fPanR.connect(forestPatterGain);
    } else {
      forestPatL.connect(forestPatterGain);
      forestPatR.connect(forestPatterGain);
    }
    const forestWashA = startLoop(b.pink, 0.94, 0.31);
    const forestWashB = startLoop(b.pink, 1.08, 0.77);
    forestWashA.connect(forestShimmerGain);
    forestWashB.connect(forestShimmerGain);
    forestPatterGain.connect(forestFoliageHP);
    forestShimmerGain.connect(forestFoliageHP);
    forestFoliageHP.connect(forestFoliagePeak);
    forestFoliagePeak.connect(forestFoliageLP);
    forestFoliageLP.connect(forestFoliageBus);

    // Wind-driven wet pine-bough & leaf-cluster rustle (gentle breathing coastal canopy sigh)
    const forestRustleBP = filter('bandpass', 920, 0.62);
    const forestRustleLP = filter('lowpass', 3600, 0.55);
    const forestRustleA = startLoop(b.pink, 0.78, 0.42);
    const forestRustleB = startLoop(b.pink, 1.14, 0.86);
    if (ctx.createStereoPanner) {
      const rPanL = ctx.createStereoPanner();
      rPanL.pan.value = -0.55;
      const rPanR = ctx.createStereoPanner();
      rPanR.pan.value = 0.55;
      forestRustleA.connect(rPanL);
      rPanL.connect(forestRustleBP);
      forestRustleB.connect(rPanR);
      rPanR.connect(forestRustleBP);
    } else {
      forestRustleA.connect(forestRustleBP);
      forestRustleB.connect(forestRustleBP);
    }
    forestRustleBP.connect(forestRustleLP);
    forestRustleLP.connect(forestRustleBus);

    // ----------------------------------------- 2nd floor: glass skylight roof
    // Clean high-frequency rigid-glass raindrop patter supporting the real CC0
    // skylight field recording (zero low-mid membrane/tarp thump).
    const glassPatterHP = filter('highpass', 1850, 0.65);
    const glassPatterLP = filter('lowpass', 11000, 0.55);
    const glassPatterGain = gain(0);
    const glassPatterA = startLoop(b.rainPatter, 1.12, 0.17);
    const glassPatterB = startLoop(b.rainPatter, 0.963, 0.61);
    glassPatterA.connect(glassPatterHP);
    glassPatterB.connect(glassPatterHP);
    glassPatterHP.connect(glassPatterLP);
    glassPatterLP.connect(glassPatterGain);
    glassPatterGain.connect(glassRoofBus);

    // -------------------------------------- 2nd floor: corrugated tin roof
    // Bright thin-sheet metallic sizzle supporting the real CC0 tin-roof field
    // recording (no hollow wooden roofPatter or booming brown-noise body).
    const tinPatterHP = filter('highpass', 920, 0.65);
    const tinSheetPeak1 = filter('peaking', 2650, 1.35);
    tinSheetPeak1.gain.value = 2.8;
    const tinSheetPeak2 = filter('peaking', 5200, 1.1);
    tinSheetPeak2.gain.value = 2.2;
    const tinPatterLP = filter('lowpass', 10800, 0.55);
    const tinPatterGain = gain(0);
    const tinPatterA = startLoop(b.rainPatter, 1.03, 0.44);
    const tinPatterB = startLoop(b.rainPatter, 0.945, 0.88);
    tinPatterA.connect(tinPatterHP);
    tinPatterB.connect(tinPatterHP);
    tinPatterHP.connect(tinSheetPeak1);
    tinSheetPeak1.connect(tinSheetPeak2);
    tinSheetPeak2.connect(tinPatterLP);
    tinPatterLP.connect(tinPatterGain);
    tinPatterGain.connect(tinRoofBus);

    // ------------------------------------------------- window: closed glass
    // Sample-replacement seams: windowClosedBus / windowOpenBus /
    // windowDetailBus each have an independent gain and reverb send.
    const winGlassPatterHP = filter('highpass', 1650, 0.65);
    const winGlassPatterLP = filter('lowpass', 6400, 0.55);
    const winGlassPatterGain = gain(0);
    const winGlassPatterSrc = startLoop(b.rainPatter, 1.02, 0.22);
    const winGlassPatterSrcB = startLoop(b.rainPatter, 1.0133, 0.67);
    winGlassPatterSrc.connect(winGlassPatterHP);
    winGlassPatterSrcB.connect(winGlassPatterHP);
    winGlassPatterHP.connect(winGlassPatterLP);
    winGlassPatterLP.connect(winGlassPatterGain);
    winGlassPatterGain.connect(windowClosedBus);

    // Soft rain spray against the closed pane (warm, never shrill).
    const winGlassLashBP = filter('bandpass', 2400, 0.85);
    const winGlassLashGain = gain(0);
    startLoop(b.pink, 0.78, 0.57).connect(winGlassLashBP);
    winGlassLashBP.connect(winGlassLashGain);
    winGlassLashGain.connect(windowClosedBus);

    // Gentle low-mid glass pane body vibration (replaces the old Q=10 3400Hz whistle!).
    const winGlassRingBP = filter('bandpass', 310, 1.4);
    const winGlassRingGain = gain(0);
    startLoop(b.roofPatter, 1.18, 0.91).connect(winGlassRingBP);
    winGlassRingBP.connect(winGlassRingGain);
    winGlassRingGain.connect(windowClosedBus);

    // Muffled outside roar + a little room tone behind the closed pane.
    const winClosedRoarLP = filter('lowpass', 250, 0.8);
    const winClosedRoarGain = gain(0);
    startLoop(b.brown, 0.86, 0.48).connect(winClosedRoarLP);
    winClosedRoarLP.connect(winClosedRoarGain);
    winClosedRoarGain.connect(windowClosedBus);

    const winRoomLP = filter('lowpass', 500, 0.7);
    const winRoomGain = gain(0);
    startLoop(b.pink, 0.92, 0.36).connect(winRoomLP);
    winRoomLP.connect(winRoomGain);
    winRoomGain.connect(windowClosedBus);

    // --------------------------------------------------- window: open air
    const winOpenHissHP = filter('highpass', 650, 0.5);
    const winOpenHissLP = filter('lowpass', 11000, 0.5);
    const winOpenHissGain = gain(0);
    startLoop(b.white, 0.74, 0.16).connect(winOpenHissHP);
    winOpenHissHP.connect(winOpenHissLP);
    winOpenHissLP.connect(winOpenHissGain);
    winOpenHissGain.connect(windowOpenBus);

    const winOpenMidBP = filter('bandpass', 1450, 0.7);
    const winOpenMidGain = gain(0);
    startLoop(b.pink, 1.07, 0.63).connect(winOpenMidBP);
    winOpenMidBP.connect(winOpenMidGain);
    winOpenMidGain.connect(windowOpenBus);

    const winOpenWashLP = filter('lowpass', 900, 0.8);
    const winOpenWashGain = gain(0);
    startLoop(b.brown, 0.78, 0.28).connect(winOpenWashLP);
    winOpenWashLP.connect(winOpenWashGain);
    winOpenWashGain.connect(windowOpenBus);

    const winOpenWindBP = filter('bandpass', 480, 1.5);
    const winOpenWindGain = gain(0);
    startLoop(b.pink, 0.9, 0.74).connect(winOpenWindBP);
    winOpenWindBP.connect(winOpenWindGain);
    winOpenWindGain.connect(windowOpenBus);

    const winOpenSeaLP = filter('lowpass', 220, 0.9);
    const winOpenSeaGain = gain(0);
    startLoop(b.brown, 0.68, 0.87).connect(winOpenSeaLP);
    winOpenSeaLP.connect(winOpenSeaGain);
    winOpenSeaGain.connect(windowOpenBus);

    // ------------------------------------------------------- fire: embers
    const fireTrem = gain(1);
    fireTrem.connect(fireBus);
    const emberLP = filter('lowpass', 180, 0.9);
    const emberGain = gain(0.9);
    startLoop(b.brown, 0.7, 0.55).connect(emberLP);
    emberLP.connect(emberGain);
    emberGain.connect(fireTrem);

    // -------------------------------------------------- interior: room tone
    // Warm wooden cabin room air — pure 58/116 Hz mains-like sine oscillators
    // were removed because steady tonal hum is distracting in headphones for sleep.
    const roomLP = filter('lowpass', 340, 0.65);
    const roomGain = gain(0.28);
    startLoop(b.pink, 0.88, 0.27).connect(roomLP);
    roomLP.connect(roomGain);
    roomGain.connect(interiorBus);

    // ------------------------------------------------------ mast: rope hum
    const mastBP = filter('bandpass', 165, 3.8);
    const mastGain = gain(0.42);
    startLoop(b.pink, 0.58, 0.89).connect(mastBP);
    mastBP.connect(mastGain);
    mastGain.connect(mastBus);

    // ------------------------------------------------- bridge: rope/wind
    // The bus gain is the only thing setBridgeAmbience() moves, so these loops
    // stay sample-replaceable and independent of scene weather levels.
    const bridgeRopeBP = filter('bandpass', 210, 4.2);
    const bridgeRopeGain = gain(0.32);
    startLoop(b.pink, 0.93, 0.57).connect(bridgeRopeBP);
    bridgeRopeBP.connect(bridgeRopeGain);
    bridgeRopeGain.connect(bridgeAmbienceBus);

    const bridgeWhistleBP = filter('bandpass', 1250, 9);
    const bridgeWhistleGain = gain(0.03);
    startLoop(b.white, 0.87, 0.29).connect(bridgeWhistleBP);
    bridgeWhistleBP.connect(bridgeWhistleGain);
    bridgeWhistleGain.connect(bridgeAmbienceBus);

    const bridgeBodyLP = filter('lowpass', 240, 0.75);
    const bridgeBodyGain = gain(0.12);
    startLoop(b.brown, 0.84, 0.68).connect(bridgeBodyLP);
    bridgeBodyLP.connect(bridgeBodyGain);
    bridgeBodyGain.connect(bridgeAmbienceBus);

    // ------------------------------------- natural refuge: leaf roof & candle
    // Dedicated "雨打芭蕉" broad-leaf patter buffer through natural, un-boxy EQ
    // (cuts hollow low-mid boom, lifts waxy leaf-surface patter 900 Hz–4.6 kHz).
    const leafHP = filter('highpass', 320, 0.55);
    const leafPeak = filter('peaking', 1350, 0.65);
    leafPeak.gain.value = 2.4;
    const leafLP = filter('lowpass', 4600, 0.55);
    const leafPatterGain = gain(0);
    const leafPatterA = startLoop(b.leafPatter, 1.03, 0.57);
    const leafPatterB = startLoop(b.leafPatter, 0.962, 0.31);
    leafPatterA.connect(leafHP);
    leafPatterB.connect(leafHP);
    leafHP.connect(leafPeak);
    leafPeak.connect(leafLP);
    leafLP.connect(leafPatterGain);
    leafPatterGain.connect(leafRoofBus);

    const leafBodyLP = filter('lowpass', 210, 0.7);
    const leafBodyGain = gain(0);
    startLoop(b.brown, 0.78, 0.36).connect(leafBodyLP);
    leafBodyLP.connect(leafBodyGain);
    leafBodyGain.connect(leafRoofBus);

    // Candle wick air + very low room warmth; candleBus is shelter-gated and
    // candleTrem carries the slow flicker so the bed never fully dies.
    const candleWickBP = filter('bandpass', 2350, 1.1);
    const candleWickGain = gain(0);
    startLoop(b.white, 1.12, 0.79).connect(candleWickBP);
    candleWickBP.connect(candleWickGain);
    candleWickGain.connect(candleBus);

    const candleBodyLP = filter('lowpass', 220, 0.7);
    const candleBodyGain = gain(0.35);
    startLoop(b.brown, 1.03, 0.44).connect(candleBodyLP);
    candleBodyLP.connect(candleBodyGain);
    candleBodyGain.connect(candleBus);

    // ------------------------------- under-deck sandy cove: sea-rain & planks
    // Primary hero bed A: wide open-ocean rainfall curtain across the sea horizon.
    const seaRainHP = filter('highpass', 330, 0.55);
    const seaRainPeak = filter('peaking', 1700, 0.68);
    seaRainPeak.gain.value = 1.8;
    const seaRainLP = filter('lowpass', 6500, 0.55);
    const seaRainA = startLoop(b.seaRain, 1.0, 0.14);
    const seaRainB = startLoop(b.seaRain, 0.983, 0.61);
    seaRainA.connect(seaRainHP);
    seaRainB.connect(seaRainHP);
    seaRainHP.connect(seaRainPeak);
    seaRainPeak.connect(seaRainLP);
    seaRainLP.connect(seaRainBus);

    // Primary hero bed B: close liquid water-on-water splatter on shallow surf & shore puddles.
    const shoreRainHP = filter('highpass', 280, 0.55);
    const shoreRainPeak = filter('peaking', 1120, 0.72);
    shoreRainPeak.gain.value = 1.9;
    const shoreRainLP = filter('lowpass', 4100, 0.55);
    const shoreRainA = startLoop(b.shoreWaterRain, 0.992, 0.21);
    const shoreRainB = startLoop(b.shoreWaterRain, 1.014, 0.73);
    shoreRainA.connect(shoreRainHP);
    shoreRainB.connect(shoreRainHP);
    shoreRainHP.connect(shoreRainPeak);
    shoreRainPeak.connect(shoreRainLP);
    shoreRainLP.connect(shoreWaterRainBus);

    // Secondary layer: rain pattering onto the solid wooden deck boards directly
    // overhead (warm solid-timber plank body + wet wood-surface slap).
    const deckPlankHP = filter('highpass', 165, 0.58);
    const deckPlankPeak = filter('peaking', 520, 0.75);
    deckPlankPeak.gain.value = 2.2;
    const deckPlankSlap = filter('peaking', 1450, 0.85);
    deckPlankSlap.gain.value = 1.3;
    const deckPlankLP = filter('lowpass', 2750, 0.55);
    const deckPlankA = startLoop(b.roofPatter, 0.972, 0.27);
    const deckPlankB = startLoop(b.roofPatter, 1.028, 0.74);
    deckPlankA.connect(deckPlankHP);
    deckPlankB.connect(deckPlankHP);
    deckPlankHP.connect(deckPlankPeak);
    deckPlankPeak.connect(deckPlankSlap);
    deckPlankSlap.connect(deckPlankLP);
    deckPlankLP.connect(deckPlankBus);

    // ---------------------------------------------------------- slow LFOs
    // Gain modulation is always applied through the tremolo nodes above.
    makeLfo(0.043, [
      [rainTrem.gain, 0.07],
      [seaTrem.gain, 0.13],
      [windTrem.gain, 0.15],
      [windLowLP.frequency, 26],
      [windMidBP.frequency, 110],
      [windWhistleBP.frequency, 240],
    ]);
    makeLfo(0.117, [
      [rainTrem.gain, 0.035],
      [seaTrem.gain, 0.05],
      [windTrem.gain, 0.07],
      [seaLP.frequency, 22],
    ]);
    makeLfo(0.071, [[windMidBP.frequency, 55]]);
    makeLfo(1.7, [[fireTrem.gain, 0.18]]);
    makeLfo(9.3, [[umbrellaTrem.gain, 0.1]]);
    makeLfo(0.37, [[chorusDelay.delayTime, 0.0035]]);

    // Window detail LFOs: pane lash shimmer and a slow room-air breath.
    makeLfo(0.091, [
      [winGlassLashBP.frequency, 360],
      [winGlassRingBP.frequency, 42],
      [winOpenWindBP.frequency, 150],
    ]);
    makeLfo(0.137, [
      [winClosedTrem.gain, 0.03],
      [winOpenTrem.gain, 0.06],
    ]);

    // Location beds: slow bridge wind breathing, candle flicker, leaf shimmer.
    makeLfo(0.083, [
      [bridgeRopeBP.frequency, 35],
      [bridgeWhistleBP.frequency, 280],
      [bridgeTrem.gain, 0.07],
    ]);
    makeLfo(0.17, [
      [bridgeBodyLP.frequency, 20],
      [bridgeRopeBP.frequency, 15],
    ]);
    makeLfo(0.63, [
      [candleTrem.gain, 0.08],
      [candleWickBP.frequency, 220],
    ]);
    makeLfo(3.4, [[candleTrem.gain, 0.035]]);
    makeLfo(0.047, [
      [leafPeak.frequency, 90],
      [leafLP.frequency, 160],
      [leafBodyLP.frequency, 18],
    ]);

    // Ultra-slow tape-like drift on the grain beds: the 8 s pattern loop can
    // never land on the same phase twice, and the pitch shift is inaudible.
    makeLfo(0.013, [
      [rainPatterSrc.playbackRate, 0.004],
      [rainPatterSrcB.playbackRate, 0.0035],
      [roofPatterA.playbackRate, 0.006],
      [roofPatterB.playbackRate, 0.006],
      [roofPatterC.playbackRate, 0.005],
      [umbrellaWovenSrc.playbackRate, 0.005],
      [umbrellaWovenSrcB.playbackRate, 0.0045],
      [winGlassPatterSrc.playbackRate, 0.004],
      [winGlassPatterSrcB.playbackRate, 0.0038],
      [leafPatterA.playbackRate, 0.0035],
      [leafPatterB.playbackRate, 0.004],
      [personalPatterSrc.playbackRate, 0.0038],
      [personalPatterSrcB.playbackRate, 0.0032],
      [glassPatterA.playbackRate, 0.0036],
      [glassPatterB.playbackRate, 0.0034],
      [tinPatterA.playbackRate, 0.0035],
      [tinPatterB.playbackRate, 0.0039],
      [burlapPatterA.playbackRate, 0.0036],
      [burlapPatterB.playbackRate, 0.0034],
      [raftPatterA.playbackRate, 0.0037],
      [raftPatterB.playbackRate, 0.0035],
      [seaRainA.playbackRate, 0.0038],
      [seaRainB.playbackRate, 0.0042],
      [shoreRainA.playbackRate, 0.0039],
      [shoreRainB.playbackRate, 0.0043],
      [deckPlankA.playbackRate, 0.0045],
      [deckPlankB.playbackRate, 0.0041],
    ]);

    this._nodes = {
      mix,
      comp,
      limiter,
      softClip,
      masterLowShelf,
      masterHighShelf,
      masterSleepLP,
      resumeFade,
      sleepFade,
      master,
      reverbSend,
      reverbReturn,
      preDelay,
      convolver,
      outsideBus,
      outsideFilter,
      thunderComp,
      creatureComp,
      oneShotComp,
      rainBus,
      rainTrem,
      rainGust,
      rainFloorBus,
      rainFloorGain,
      windBus,
      windTrem,
      windGust,
      seaBus,
      seaTrem,
      roofBus,
      roofGain,
      roofTinGain,
      umbrellaBus,
      umbrellaImpactBus,
      umbrellaMechBus,
      umbrellaFabricGain,
      umbrellaWovenGain,
      umbrellaBodyGain,
      umbrellaChorusGain,
      personalCanopyBus,
      personalImpactBus,
      personalPatterGain,
      personalFineGain,
      personalBodyGain,
      personalPatterHP,
      personalPatterLP,
      personalFineHP,
      personalFineLP,
      personalBodyLP,
      bridgeAmbienceBus,
      bridgeTrem,
      bridgeDetailBus,
      leafRoofBus,
      leafImpactBus,
      leafPatterGain,
      leafBodyGain,
      leafHP,
      leafLP,
      leafPeak,
      leafBodyLP,
      shelterDetailBus,
      candleBus,
      candleTrem,
      candleWickGain,
      sampleUmbrellaBus,
      sampleTarpBus,
      sampleTentBus,
      sampleUmbrellaHP,
      sampleUmbrellaLP,
      sampleTarpHP,
      sampleTarpLP,
      sampleTentHP,
      sampleTentLP,
      glassRoofBus,
      glassImpactBus,
      sampleGlassBus,
      sampleGlassHP,
      sampleGlassLP,
      glassPatterGain,
      tinRoofBus,
      tinImpactBus,
      sampleTinBus,
      burlapRoofBus,
      burlapImpactBus,
      sampleBurlapBus,
      sampleBurlapHP,
      sampleBurlapLP,
      burlapPatterGain,
      sampleRockBus,
      sampleRockHP,
      sampleRockLP,
      rockDripImpactBus,
      raftCanopyBus,
      raftCanopyImpactBus,
      raftCanopyPatterGain,
      seaRainBus,
      shoreWaterRainBus,
      shoreSplashImpactBus,
      deckPlankBus,
      deckPlankImpactBus,
      forestFoliageBus,
      forestRustleBus,
      forestImpactBus,
      forestFoliageLP,
      forestFoliagePeak,
      forestPatterGain,
      forestShimmerGain,
      forestRustleBP,
      rockEchoGain,
      sampleTinHP,
      sampleTinLP,
      tinPatterGain,
      windowClosedBus,
      windowOpenBus,
      windowDetailBus,
      winClosedTrem,
      winOpenTrem,
      winGlassPatterGain,
      winGlassLashGain,
      winGlassRingGain,
      winClosedRoarGain,
      winRoomGain,
      winOpenHissGain,
      winOpenMidGain,
      winOpenWashGain,
      winOpenWindGain,
      winOpenSeaGain,
      winGlassLashBP,
      winOpenWindBP,
      fireBus,
      interiorBus,
      mastBus,
      thunderBus,
      creatureBus,
      oneShotBus,
      rainHissGain,
      rainMidGain,
      rainWashGain,
      rainPatterGain,
      rainWaterGain,
      windLowGain,
      windMidGain,
      windWhistleGain,
      windWhistleBoost,
      windLowLP,
      windMidBP,
      windWhistleBP,
      seaGain,
      seaFoamGain,
      seaLP,
      umbrellaTrem,
      chorusDelay,
    };
  }

  // ----------------------------------------------------------- one-shot fx

  _thunderAt(intensity, pan, delay) {
    const ctx = this._ctx;
    if (!ctx) return;
    const t = ctx.currentTime + 0.02 + Math.max(0, delay);
    const storm = this._scene.storm;
    const panner = this._panner(pan);
    const bus = this._nodes.thunderBus;
    if (!panner || !bus) return;

    panner.connect(bus);
    const send = this._gain(0.25 + 0.5 * intensity + 0.12 * storm);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const nodes = [panner, send];
    const sources = [];

    // 1) The crack: sharp torn-air transient, strong only for close strikes.
    const crack = ctx.createBufferSource();
    crack.buffer = this._buffers.thunderCrack;
    crack.playbackRate.value = rand(0.8, 1.25);
    const crackHP = this._filter('highpass', 120, 0.5);
    const crackLP = this._filter('lowpass', 6500, 0.6);
    const crackGain = this._gain(0.0001);
    // Sleep version: no torn-air crack. The thunder is only a distant rolling
    // body; this removes the sudden transient that could read as a "thud".
    const crackLevel = 0.0015;
    const crackEnd = t + 0.3 + 1.1 * intensity;
    crackGain.gain.setValueAtTime(Math.max(0.0005, crackLevel * 0.5), t);
    crackGain.gain.exponentialRampToValueAtTime(
      Math.max(0.0006, crackLevel),
      t + 0.003 + 0.008 * (1 - intensity)
    );
    crackGain.gain.exponentialRampToValueAtTime(0.0001, crackEnd);
    crack.connect(crackHP);
    crackHP.connect(crackLP);
    crackLP.connect(crackGain);
    crackGain.connect(panner);
    crack.start(t, rand(0, 0.05));
    crack.stop(crackEnd + 0.05);
    nodes.push(crack, crackHP, crackLP, crackGain);
    sources.push(crack);

    // A second, smaller tear bouncing off the cliffs for near strikes.
    if (intensity > 0.5) {
      const echoT = t + rand(0.06, 0.16);
      const echo = ctx.createBufferSource();
      echo.buffer = this._buffers.thunderCrack;
      echo.playbackRate.value = rand(0.55, 0.8);
      const echoLP = this._filter('lowpass', 3200, 0.6);
      const echoGain = this._gain(0.0001);
      const echoEnd = echoT + 0.25 + 0.5 * intensity;
      echoGain.gain.setValueAtTime(Math.max(0.0005, crackLevel * 0.12), echoT);
      echoGain.gain.exponentialRampToValueAtTime(
        Math.max(0.0006, crackLevel * 0.32),
        echoT + 0.004
      );
      echoGain.gain.exponentialRampToValueAtTime(0.0001, echoEnd);
      echo.connect(echoLP);
      echoLP.connect(echoGain);
      echoGain.connect(panner);
      echo.start(echoT, rand(0, 0.15));
      echo.stop(echoEnd + 0.05);
      nodes.push(echo, echoLP, echoGain);
      sources.push(echo);
    }

    // 2) Long rolling body: brown rumble with a falling low-pass sweep.
    const rumble = ctx.createBufferSource();
    rumble.buffer = this._buffers.rumble;
    rumble.playbackRate.value = rand(0.68, 1.05);
    const rumbleLP = this._filter('lowpass', 420, 0.8);
    const rumbleGain = this._gain(0.0001);
    const rumblePeak = 0.11 + 0.22 * intensity;
    const rumbleAttack = 0.35 + 0.3 * (1 - intensity);
    const rumbleBody = 2.8 + 3.2 * intensity;
    rumbleLP.frequency.setValueAtTime(rand(320, 540), t);
    rumbleLP.frequency.exponentialRampToValueAtTime(rand(60, 120), t + rumbleBody);
    rumbleGain.gain.setValueAtTime(0.0001, t);
    rumbleGain.gain.linearRampToValueAtTime(rumblePeak, t + rumbleAttack);
    rumbleGain.gain.exponentialRampToValueAtTime(0.0001, t + rumbleBody);
    rumble.connect(rumbleLP);
    rumbleLP.connect(rumbleGain);
    rumbleGain.connect(panner);
    rumble.start(t, rand(0, 3));
    rumble.stop(t + rumbleBody + 0.05);
    nodes.push(rumble, rumbleLP, rumbleGain);
    sources.push(rumble);

    // 3) A delayed second roll: thunder arriving around the bay.
    if (intensity > 0.18) {
      const d = rand(0.2, 0.9);
      const rollT = t + d;
      const roll = ctx.createBufferSource();
      roll.buffer = this._buffers.rumble;
      roll.playbackRate.value = rand(0.55, 0.88);
      const rollLP = this._filter('lowpass', 280, 0.8);
      const rollGain = this._gain(0.0001);
      const rollPeak = rumblePeak * rand(0.45, 0.7);
      const rollBody = rumbleBody * rand(1.05, 1.35);
      rollLP.frequency.setValueAtTime(rand(260, 380), rollT);
      rollLP.frequency.exponentialRampToValueAtTime(rand(48, 80), rollT + rollBody);
      rollGain.gain.setValueAtTime(0.0001, rollT);
      rollGain.gain.linearRampToValueAtTime(rollPeak, rollT + rand(0.2, 0.6));
      rollGain.gain.exponentialRampToValueAtTime(0.0001, rollT + rollBody);
      roll.connect(rollLP);
      rollLP.connect(rollGain);
      rollGain.connect(panner);
      roll.start(rollT, rand(0, 3));
      roll.stop(rollT + rollBody + 0.05);
      nodes.push(roll, rollLP, rollGain);
      sources.push(roll);
    }

    // 4) No sub-bass pressure. The low sine was the physical "thud" that made
    // the storm feel like it had stopped; distant mid-bass rumble is enough.

    this._onAllEnded(sources, nodes);
  }

  _creak(level = 1, interior = false) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const lv = clamp(Number.isFinite(Number(level)) ? Number(level) : 1, 0.05, 1.5);
    const now = ctx.currentTime + 0.01;
    const panner = this._panner(rand(-0.45, 0.45));
    const bus = this._nodes.oneShotBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(interior ? 0.06 : 0.13);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const nodes = [panner, send];
    const dur = rand(0.18, 0.45);
    const f = rand(500, 1400);

    const src = ctx.createBufferSource();
    src.buffer = this._buffers.white;
    src.playbackRate.value = rand(0.7, 1.15);

    // Two high-Q resonances sliding down = wood fibres sticking and slipping.
    const bp1 = this._filter('bandpass', f, rand(9, 16));
    bp1.frequency.setValueAtTime(f, now);
    bp1.frequency.exponentialRampToValueAtTime(f * rand(0.55, 0.8), now + dur);
    const bp2 = this._filter('bandpass', f * rand(1.8, 2.4), rand(6, 11));

    const trem = this._gain(0.75);
    const lfoOsc = ctx.createOscillator();
    lfoOsc.type = 'sine';
    lfoOsc.frequency.value = rand(20, 38);
    const lfoDepth = this._gain(0.25);
    lfoOsc.connect(lfoDepth);
    lfoDepth.connect(trem.gain);

    const env = this._gain(0.0001);
    const peak = rand(0.032, 0.085) * lv * (interior ? 0.55 : 1);
    const attack = rand(0.015, 0.05);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + attack);
    env.gain.exponentialRampToValueAtTime(peak * 0.35, now + dur * 0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(bp1);
    bp1.connect(bp2);
    bp2.connect(trem);
    trem.connect(env);
    env.connect(panner);

    src.start(now, rand(0, 6));
    src.stop(now + dur + 0.05);
    lfoOsc.start(now);
    lfoOsc.stop(now + dur + 0.05);

    nodes.push(src, bp1, bp2, trem, lfoOsc, lfoDepth, env);
    this._onAllEnded([src, lfoOsc], nodes);
  }

  _drip(level = 1) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const lv = clamp(Number.isFinite(Number(level)) ? Number(level) : 1, 0.05, 1.5);
    const now = ctx.currentTime + 0.01;
    const panner = this._panner(rand(-0.75, 0.75));
    const bus = this._nodes.oneShotBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(0.1);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const nodes = [panner, send];

    // Delicate, brief water-droplet contact splash + ultra-soft short bubble
    // (short decay & subtle level so stone-cave drips sound natural, never like
    // loud hollow pipe gurgling).
    const o = ctx.createOscillator();
    o.type = 'sine';
    const f = rand(920, 1650);
    const dur = rand(0.014, 0.026);
    o.frequency.setValueAtTime(f, now);
    o.frequency.exponentialRampToValueAtTime(f * rand(1.14, 1.24), now + dur * 0.75);
    const g = this._gain(0.0001);
    const peak = rand(0.0028, 0.0065) * lv;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.0018);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g);
    g.connect(panner);
    o.start(now);
    o.stop(now + dur + 0.02);
    nodes.push(o, g);

    // Tiny soft splash contact transient.
    const n = ctx.createBufferSource();
    n.buffer = this._buffers.pink;
    n.playbackRate.value = rand(1.3, 2.0);
    const hp = this._filter('bandpass', rand(1900, 3400), 1.1);
    const ng = this._gain(0.0001);
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(peak * 1.15, now + 0.0015);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.014);
    n.connect(hp);
    hp.connect(ng);
    ng.connect(panner);
    n.start(now, rand(0, 5));
    n.stop(now + 0.04);
    nodes.push(n, hp, ng);

    this._onAllEnded([o, n], nodes);
  }

  _fireCrackle(big = false) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    if (this._scene.fire * this._fireProximity <= 0.05) return;
    const now = ctx.currentTime + 0.005;
    const panner = this._panner(rand(-0.45, 0.45));
    const bus = this._nodes.fireBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(0.06);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const list = this._buffers.crackles;
    const src = ctx.createBufferSource();
    src.buffer = list[randInt(0, list.length - 1)];
    src.playbackRate.value = rand(0.7, 1.4);
    const bp = this._filter(
      'bandpass',
      big ? rand(280, 900) : rand(600, 2400),
      rand(0.6, 2)
    );
    const g = this._gain(0.0001);
    const peak =
      rand(0.04, 0.13) *
      (0.45 + 0.55 * this._scene.fire) *
      (big ? 1.8 : 1);
    const decay = rand(0.06, 0.2);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
    src.connect(bp);
    bp.connect(g);
    g.connect(panner);
    src.start(now, 0);
    src.stop(now + decay + 0.05);
    this._onAllEnded([src], [panner, send, src, bp, g]);
  }

  _umbrellaFlap(power = 1) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed || !this._umbrellaOpen) return;
    if (this._bigCanopyAmount() <= 0.05) return;
    const p = clamp(Number.isFinite(Number(power)) ? Number(power) : 1, 0.05, 2);
    const now = ctx.currentTime + 0.01;
    const panner = this._panner(rand(-0.55, 0.55));
    const bus = this._nodes.umbrellaImpactBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(0.13);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    // Low-mid canvas breath rather than a bright white-noise flap.
    const dur = rand(0.32, 0.7);
    const f = rand(300, 620);
    const src = ctx.createBufferSource();
    src.buffer = this._buffers.pink;
    src.playbackRate.value = rand(0.75, 1.1);

    const bp = this._filter('bandpass', f, rand(0.8, 1.4));
    bp.frequency.setValueAtTime(f, now);
    bp.frequency.exponentialRampToValueAtTime(f * rand(1.4, 2.1), now + dur * 0.4);
    bp.frequency.exponentialRampToValueAtTime(f * rand(0.7, 1.0), now + dur);

    const lp = this._filter('lowpass', 2400, 0.7);
    const env = this._gain(0.0001);
    const peak = rand(0.05, 0.13) * p * (0.5 + 0.5 * this._bigCanopyAmount());
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.03);
    env.gain.exponentialRampToValueAtTime(peak * 0.4, now + dur * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    // Slow slack-fabric flutter, not a hi-hat.
    const trem = this._gain(0.72);
    const flutter = ctx.createOscillator();
    flutter.type = 'sine';
    flutter.frequency.value = rand(7, 13);
    const flutterDepth = this._gain(0.2);
    flutter.connect(flutterDepth);
    flutterDepth.connect(trem.gain);

    src.connect(bp);
    bp.connect(lp);
    lp.connect(env);
    env.connect(trem);
    trem.connect(panner);

    src.start(now, rand(0, 6));
    src.stop(now + dur + 0.06);
    flutter.start(now);
    flutter.stop(now + dur + 0.06);

    this._onAllEnded(
      [src, flutter],
      [panner, send, src, bp, lp, env, trem, flutter, flutterDepth]
    );

    if (p > 0.85) {
      this._later(() => {
        if (this._ready && !this._disposed && this._bigCanopyAmount() > 0.2) {
          this._umbrellaFlap(p * 0.35);
        }
      }, rand(120, 320));
    }
  }

  /**
   * One drop striking taut canvas: a small cluster of damped low-mid modes
   * (80-300 Hz) plus a soft woven noise tap. heavy=true is a fat rim drop.
   */
  _canvasImpact(power = 1, heavy = false) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed || !this._umbrellaOpen) return;
    if (this._bigCanopyAmount() <= 0.05) return;
    const p = clamp(Number.isFinite(Number(power)) ? Number(power) : 1, 0.1, 2);
    const now = ctx.currentTime + rand(0.005, 0.025);
    const panner = this._panner(rand(-0.55, 0.55));
    const bus = this._nodes.umbrellaImpactBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(heavy ? 0.1 : 0.07);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const nodes = [panner, send];
    const sources = [];

    const modes = heavy
      ? [rand(92, 118), rand(145, 190), rand(220, 295)]
      : [rand(105, 138), rand(168, 225)];
    const decayBase = heavy ? rand(0.042, 0.082) : rand(0.026, 0.056);
    const level = (heavy ? 0.024 : 0.014) + 0.022 * p;

    for (let i = 0; i < modes.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const f = modes[i] * (1 + rand(-0.02, 0.02));
      const decay = decayBase * rand(0.7, 1.25);
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * rand(0.84, 0.94), now + decay * 1.4);
      const g = this._gain(0.0001);
      const peak = level * (1 - (i / modes.length) * 0.55) * rand(0.75, 1.15);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(Math.max(0.0005, peak), now + rand(0.0025, 0.0055));
      g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      osc.connect(g);
      g.connect(panner);
      osc.start(now);
      osc.stop(now + decay + 0.03);
      nodes.push(osc, g);
      sources.push(osc);
    }

    // Filtered noise-excited woven canvas impact burst (dominant physical texture).
    const tap = ctx.createBufferSource();
    tap.buffer = this._buffers.pink;
    tap.playbackRate.value = rand(0.85, 1.25);
    const tapBP = this._filter('bandpass', heavy ? rand(480, 1100) : rand(750, 1650), rand(0.9, 1.8));
    const tapG = this._gain(0.0001);
    const tapPeak = (heavy ? 0.042 : 0.028) * p;
    const tapDur = rand(0.018, 0.046);
    tapG.gain.setValueAtTime(0.0001, now);
    tapG.gain.linearRampToValueAtTime(tapPeak, now + 0.0022);
    tapG.gain.exponentialRampToValueAtTime(0.0001, now + tapDur);
    tap.connect(tapBP);
    tapBP.connect(tapG);
    tapG.connect(panner);
    tap.start(now, rand(0, 6));
    tap.stop(now + tapDur + 0.02);
    nodes.push(tap, tapBP, tapG);
    sources.push(tap);

    this._onAllEnded(sources, nodes);
  }

  /** A water bead letting go of the umbrella rim. */
  _rimDrip() {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed || !this._umbrellaOpen) return;
    if (this._bigCanopyAmount() <= 0.1) return;
    const now = ctx.currentTime + rand(0.01, 0.04);
    const panner = this._panner(rand(-0.7, 0.7));
    const bus = this._nodes.umbrellaImpactBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(0.08);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const nodes = [panner, send];
    const sources = [];

    const o = ctx.createOscillator();
    o.type = 'sine';
    const f = rand(680, 1180);
    const dur = rand(0.034, 0.068);
    o.frequency.setValueAtTime(f, now);
    o.frequency.exponentialRampToValueAtTime(f * rand(1.32, 1.54), now + dur * 0.8);
    const g = this._gain(0.0001);
    const peak = rand(0.014, 0.032);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g);
    g.connect(panner);
    o.start(now);
    o.stop(now + dur + 0.04);
    nodes.push(o, g);
    sources.push(o);

    const tick = ctx.createBufferSource();
    tick.buffer = this._buffers.white;
    tick.playbackRate.value = rand(1.4, 2.2);
    const hp = this._filter('highpass', 2600, 0.7);
    const tg = this._gain(0.0001);
    tg.gain.setValueAtTime(0.0001, now);
    tg.gain.linearRampToValueAtTime(peak * 0.35, now + 0.002);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
    tick.connect(hp);
    hp.connect(tg);
    tg.connect(panner);
    tick.start(now, rand(0, 6));
    tick.stop(now + 0.05);
    nodes.push(tick, hp, tg);
    sources.push(tick);

    this._onAllEnded(sources, nodes);
  }

  /**
   * Personal handheld umbrella hit: higher, tighter, shorter modal cluster
   * than the big porch umbrella, plus a tarp/contact tick.
   */
  _personalImpact(power = 1, heavy = false) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed || !this._personalOpen) return;
    if (this._personalAmount() <= 0.03) return;
    if (this._scene.rain <= 0.03) return;
    const p = clamp(Number.isFinite(Number(power)) ? Number(power) : 1, 0.08, 2);
    const now = ctx.currentTime + rand(0.004, 0.018);
    const panner = this._panner(rand(-0.28, 0.28));
    const bus = this._nodes && this._nodes.personalImpactBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(heavy ? 0.11 : 0.08);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    const nodes = [panner, send];
    const sources = [];

    const modes = heavy
      ? [rand(190, 250), rand(300, 390), rand(430, 560)]
      : [rand(215, 295), rand(330, 430), rand(470, 620)];
    const decayBase = heavy ? rand(0.04, 0.075) : rand(0.025, 0.055);
    const level = (heavy ? 0.011 : 0.007) + 0.012 * p;
    for (let i = 0; i < modes.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'triangle' : 'sine';
      const f = modes[i] * (1 + rand(-0.025, 0.025));
      const decay = decayBase * rand(0.75, 1.25);
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * rand(0.92, 0.98), now + decay * 1.4);
      const g = this._gain(0.0001);
      const peak = level * (1 - (i / modes.length) * 0.5) * rand(0.75, 1.15);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(Math.max(0.0004, peak), now + rand(0.0015, 0.004));
      g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      osc.connect(g);
      g.connect(panner);
      osc.start(now);
      osc.stop(now + decay + 0.03);
      nodes.push(osc, g);
      sources.push(osc);
    }

    const tap = ctx.createBufferSource();
    tap.buffer = this._buffers.white;
    tap.playbackRate.value = rand(1.2, 2);
    const bp = this._filter('bandpass', rand(900, 3200), rand(1.2, 3));
    const tg = this._gain(0.0001);
    const tDur = rand(0.012, 0.035);
    tg.gain.setValueAtTime(0.0001, now);
    tg.gain.linearRampToValueAtTime(rand(0.007, 0.018) * p, now + 0.0015);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + tDur);
    tap.connect(bp);
    bp.connect(tg);
    tg.connect(panner);
    tap.start(now, rand(0, 8));
    tap.stop(now + tDur + 0.02);
    nodes.push(tap, bp, tg);
    sources.push(tap);

    this._onAllEnded(sources, nodes);
  }

  /**
   * Soft broad-leaf / tarp roof droplet slap. Pure broadband filtered noise
   * (no tonal sine thump, so banana leaves sound like wet waxy foliage splats
   * rather than hollow bamboo tubes).
   */
  /**
   * Single fat raindrop striking the wooden deck planks directly overhead when
   * seated on the dry sand underneath the stilt cabin. Pure damped broadband
   * wood-board tap + tiny splash (ZERO pitched sine oscillators).
   */
  _deckPlankDrop(strength = 0.65) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const bus = this._nodes && this._nodes.deckPlankImpactBus;
    if (!bus) return;
    const p = clamp(Number.isFinite(Number(strength)) ? Number(strength) : 0.65, 0.1, 1.5);
    const now = ctx.currentTime + rand(0.005, 0.03);
    const panner = this._panner(rand(-0.78, 0.78));
    if (!panner) return;
    panner.connect(bus);
    const send = this._gain(0.18);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const nodes = [panner, send];
    const sources = [];

    // Damped timber-board thump (short filtered noise burst, ~340–820 Hz)
    const wood = ctx.createBufferSource();
    wood.buffer = this._buffers.pink;
    wood.playbackRate.value = rand(0.75, 1.25);
    const wBp = this._filter('bandpass', rand(340, 820), rand(1.1, 1.8));
    const wGain = this._gain(0.0001);
    const wDur = rand(0.012, 0.028);
    const wPeak = rand(0.022, 0.052) * p;
    wGain.gain.setValueAtTime(0.0001, now);
    wGain.gain.linearRampToValueAtTime(wPeak, now + 0.0018);
    wGain.gain.exponentialRampToValueAtTime(0.0001, now + wDur);
    wood.connect(wBp);
    wBp.connect(wGain);
    wGain.connect(panner);
    wood.start(now, rand(0, 6));
    wood.stop(now + wDur + 0.03);
    nodes.push(wood, wBp, wGain);
    sources.push(wood);

    // Brief wet-board surface splash (~1.4–2.6 kHz)
    const spl = ctx.createBufferSource();
    spl.buffer = this._buffers.white;
    spl.playbackRate.value = rand(1.0, 1.6);
    const sBp = this._filter('bandpass', rand(1400, 2600), 1.0);
    const sGain = this._gain(0.0001);
    const sDur = rand(0.007, 0.016);
    sGain.gain.setValueAtTime(0.0001, now);
    sGain.gain.linearRampToValueAtTime(wPeak * 0.42, now + 0.0012);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + sDur);
    spl.connect(sBp);
    sBp.connect(sGain);
    sGain.connect(panner);
    spl.start(now, rand(0, 6));
    spl.stop(now + sDur + 0.03);
    nodes.push(spl, sBp, sGain);
    sources.push(spl);

    this._onAllEnded(sources, nodes);
  }

  /**
   * Unpitched liquid rain/eave droplet splashing into shallow tidal water or
   * wet-sand puddles just beyond the front wooden deck overhang. Pure filtered
   * broadband splash (ZERO sine oscillators — crisp liquid texture, zero gurgle).
   */
  _shorePuddleDrop(strength = 0.6) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const bus = this._nodes && this._nodes.shoreSplashImpactBus;
    if (!bus) return;
    const p = clamp(Number.isFinite(Number(strength)) ? Number(strength) : 0.6, 0.1, 1.5);
    const now = ctx.currentTime + rand(0.005, 0.035);
    const panner = this._panner(rand(-0.85, 0.85));
    if (!panner) return;
    panner.connect(bus);
    const send = this._gain(0.22);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const nodes = [panner, send];
    const sources = [];

    // Liquid water-crown splash (~780–2400 Hz soft broadband droplet)
    const crown = ctx.createBufferSource();
    crown.buffer = this._buffers.pink;
    crown.playbackRate.value = rand(0.9, 1.45);
    const cBp = this._filter('bandpass', rand(780, 2350), rand(1.1, 1.9));
    const cGain = this._gain(0.0001);
    const cDur = rand(0.011, 0.026);
    const cPeak = rand(0.018, 0.046) * p;
    cGain.gain.setValueAtTime(0.0001, now);
    cGain.gain.linearRampToValueAtTime(cPeak, now + 0.0015);
    cGain.gain.exponentialRampToValueAtTime(0.0001, now + cDur);
    crown.connect(cBp);
    cBp.connect(cGain);
    cGain.connect(panner);
    crown.start(now, rand(0, 6));
    crown.stop(now + cDur + 0.03);
    nodes.push(crown, cBp, cGain);
    sources.push(crown);

    // Fine water-spray shimmer (~2.2–4.8 kHz)
    const spray = ctx.createBufferSource();
    spray.buffer = this._buffers.white;
    spray.playbackRate.value = rand(1.0, 1.55);
    const sBp = this._filter('bandpass', rand(2200, 4600), 1.1);
    const sGain = this._gain(0.0001);
    const sDur = rand(0.006, 0.015);
    sGain.gain.setValueAtTime(0.0001, now);
    sGain.gain.linearRampToValueAtTime(cPeak * 0.34, now + 0.001);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + sDur);
    spray.connect(sBp);
    sBp.connect(sGain);
    sGain.connect(panner);
    spray.start(now, rand(0, 6));
    spray.stop(now + sDur + 0.03);
    nodes.push(spray, sBp, sGain);
    sources.push(spray);

    this._onAllEnded(sources, nodes);
  }

  _leafRoofImpact(heavy = false) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const activity = this._leafActivity();
    if (activity <= 0.05) return;
    const tarp = this._tarpOverheadAmount() > 0;
    const now = ctx.currentTime + rand(0.006, 0.025);
    const panner = this._panner(rand(-0.55, 0.55));
    const bus = this._nodes && this._nodes.leafImpactBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(tarp ? 0.12 : 0.08);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    const nodes = [panner, send];
    const sources = [];

    // Short waxy leaf-surface droplet slap (unpitched broadband transient)
    const slap = ctx.createBufferSource();
    slap.buffer = this._buffers.white;
    slap.playbackRate.value = rand(0.85, 1.25);
    const slapBP = this._filter(
      'bandpass',
      tarp ? rand(1200, 2600) : (heavy ? rand(850, 1700) : rand(1250, 2600)),
      tarp ? 1.1 : 0.75
    );
    const sg = this._gain(0.0001);
    const sDur = heavy ? rand(0.012, 0.024) : rand(0.006, 0.014);
    sg.gain.setValueAtTime(0.0001, now);
    sg.gain.linearRampToValueAtTime((heavy ? rand(0.024, 0.044) : rand(0.014, 0.03)) * activity, now + 0.0015);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + sDur);
    slap.connect(slapBP);
    slapBP.connect(sg);
    sg.connect(panner);
    slap.start(now, rand(0, 6));
    slap.stop(now + sDur + 0.015);
    nodes.push(slap, slapBP, sg);
    sources.push(slap);

    // Soft hanging-leaf wet rustle tail
    const rustle = ctx.createBufferSource();
    rustle.buffer = tarp ? this._buffers.white : this._buffers.pink;
    rustle.playbackRate.value = tarp ? rand(1.05, 1.5) : rand(0.85, 1.2);
    const bp = this._filter('bandpass', tarp ? rand(950, 2200) : rand(650, 1850), 0.7);
    const rg = this._gain(0.0001);
    const rDur = heavy ? rand(0.038, 0.075) : rand(0.022, 0.048);
    rg.gain.setValueAtTime(0.0001, now);
    rg.gain.linearRampToValueAtTime((heavy ? rand(0.018, 0.036) : rand(0.011, 0.024)) * activity, now + 0.004);
    rg.gain.exponentialRampToValueAtTime(0.0001, now + rDur);
    rustle.connect(bp);
    bp.connect(rg);
    rg.connect(panner);
    rustle.start(now, rand(0, 6));
    rustle.stop(now + rDur + 0.02);
    nodes.push(rustle, bp, rg);
    sources.push(rustle);

    this._onAllEnded(sources, nodes);
  }

  /**
   * Density-scaled individual raindrop hitting wet forest leaves/needles (100% unpitched
   * broadband transients — crisp leaf micro-slap + soft wet-foliage splash tail + optional
   * heavier branch-to-leaf secondary drip when directly beneath a tree canopy).
   * Zero sine oscillators, zero hollow wood/bamboo knocks, zero gurgling sweeps!
   */
  _forestLeafDrop(density = 0.6, overhead = 0.0, delayOffset = 0.01) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const bus = this._nodes && this._nodes.forestImpactBus;
    if (!bus) return;
    const now = ctx.currentTime + Math.max(0.004, delayOffset);
    // Dense forest surrounds the listener in wide stereo; sparse edge stays softer
    const spread = 0.52 + 0.42 * clamp01(density);
    const panner = this._panner(rand(-spread, spread));
    if (!panner) return;
    panner.connect(bus);
    const send = this._gain(0.10 + 0.08 * clamp01(density));
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    const nodes = [panner, send];
    const sources = [];

    const isHeavyCanopyDrip = overhead > 0.22 && Math.random() < 0.26 + 0.34 * overhead;
    const levelScale = (0.55 + 0.45 * clamp01(density)) * (isHeavyCanopyDrip ? 1.28 : 1.0);

    // 1) Crisp wet-leaf / pine-needle micro-slap (pure broadband white noise transient)
    const slap = ctx.createBufferSource();
    slap.buffer = this._buffers.white;
    slap.playbackRate.value = rand(0.86, 1.32);
    const slapBP = this._filter(
      'bandpass',
      isHeavyCanopyDrip ? rand(1050, 2100) : rand(1550, 4100),
      isHeavyCanopyDrip ? 0.9 : rand(0.95, 1.45)
    );
    const sg = this._gain(0.0001);
    const sDur = isHeavyCanopyDrip ? rand(0.014, 0.026) : rand(0.006, 0.015);
    sg.gain.setValueAtTime(0.0001, now);
    sg.gain.linearRampToValueAtTime(rand(0.016, 0.036) * levelScale, now + 0.0014);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + sDur);
    slap.connect(slapBP);
    slapBP.connect(sg);
    sg.connect(panner);
    slap.start(now, rand(0, 6));
    slap.stop(now + sDur + 0.014);
    nodes.push(slap, slapBP, sg);
    sources.push(slap);

    // 2) Soft wet-leaf bounce / foliage rustle tail (warm pink noise, zero pitch!)
    const tail = ctx.createBufferSource();
    tail.buffer = this._buffers.pink;
    tail.playbackRate.value = rand(0.85, 1.24);
    const tailBP = this._filter(
      'bandpass',
      isHeavyCanopyDrip ? rand(680, 1550) : rand(920, 2450),
      0.72
    );
    const tg = this._gain(0.0001);
    const tDur = isHeavyCanopyDrip ? rand(0.032, 0.062) : rand(0.018, 0.044);
    tg.gain.setValueAtTime(0.0001, now);
    tg.gain.linearRampToValueAtTime(rand(0.010, 0.024) * levelScale, now + 0.0035);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + tDur);
    tail.connect(tailBP);
    tailBP.connect(tg);
    tg.connect(panner);
    tail.start(now, rand(0, 6));
    tail.stop(now + tDur + 0.018);
    nodes.push(tail, tailBP, tg);
    sources.push(tail);

    this._onAllEnded(sources, nodes);
  }

  /** Short personal-umbrella fabric/shaft gesture on open/close. */
  _personalMechanic(open = false) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const bus = this._nodes && this._nodes.umbrellaMechBus;
    if (!bus) return;
    const isOpening = !!open;
    const now = ctx.currentTime + 0.01;
    const panner = this._panner(rand(-0.2, 0.2));
    if (!panner) return;
    panner.connect(bus);
    const send = this._gain(0.1);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    const nodes = [panner, send];
    const sources = [];

    const dur = isOpening ? rand(0.16, 0.28) : rand(0.1, 0.2);
    const src = ctx.createBufferSource();
    src.buffer = this._buffers.pink;
    src.playbackRate.value = rand(0.8, 1.2);
    const bp = this._filter('bandpass', isOpening ? rand(500, 900) : rand(900, 1600), 1.1);
    const f = bp.frequency.value;
    bp.frequency.setValueAtTime(f, now);
    bp.frequency.exponentialRampToValueAtTime(
      isOpening ? rand(1600, 2600) : rand(400, 700),
      now + dur
    );
    const g = this._gain(0.0001);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(rand(0.012, 0.026), now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(panner);
    src.start(now, rand(0, 8));
    src.stop(now + dur + 0.04);
    nodes.push(src, bp, g);
    sources.push(src);

    const tick = ctx.createBufferSource();
    tick.buffer = this._buffers.white;
    tick.playbackRate.value = rand(1.8, 2.6);
    const hp = this._filter('highpass', rand(1800, 2800), 0.7);
    const tg = this._gain(0.0001);
    const tDur = rand(0.008, 0.02);
    tg.gain.setValueAtTime(0.0001, now);
    tg.gain.linearRampToValueAtTime(rand(0.004, 0.01), now + 0.0015);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + tDur);
    tick.connect(hp);
    hp.connect(tg);
    tg.connect(panner);
    tick.start(now, rand(0, 8));
    tick.stop(now + tDur + 0.02);
    nodes.push(tick, hp, tg);
    sources.push(tick);

    this._onAllEnded(sources, nodes);
  }

  /** Overhead tempered glass skylight impact: ultra-crisp hard-glass droplet tap (zero tarp thump). */
  _glassRoofImpact(heavy = false) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const amt = this._glassOverheadAmount();
    if (amt <= 0.05) return;
    const now = ctx.currentTime + rand(0.005, 0.025);
    const panner = this._panner(rand(-0.55, 0.55));
    const bus = this._nodes && this._nodes.glassImpactBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(heavy ? 0.12 : 0.08);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    const nodes = [panner, send];
    const sources = [];

    // Tight, solid water-on-hard-glass contact tick (2.6–7.8 kHz, fast 4–14 ms decay)
    const tap = ctx.createBufferSource();
    tap.buffer = this._buffers.white;
    tap.playbackRate.value = rand(1.6, 2.8);
    const hp = this._filter('highpass', rand(2200, 3200), 0.7);
    const bp = this._filter('bandpass', heavy ? rand(2800, 4800) : rand(3800, 7400), rand(1.2, 2.4));
    const tg = this._gain(0.0001);
    const tPeak = (heavy ? rand(0.018, 0.036) : rand(0.009, 0.02)) * amt;
    const tDur = heavy ? rand(0.01, 0.022) : rand(0.0045, 0.012);
    tg.gain.setValueAtTime(0.0001, now);
    tg.gain.linearRampToValueAtTime(tPeak, now + 0.0008);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + tDur);
    tap.connect(hp);
    hp.connect(bp);
    bp.connect(tg);
    tg.connect(panner);
    tap.start(now, rand(0, 6));
    tap.stop(now + tDur + 0.015);
    nodes.push(tap, hp, bp, tg);
    sources.push(tap);

    // Subtle rigid-glass high micro-tick (fixed pitch, ultra-brief — never a tarp drum)
    if (heavy || Math.random() < 0.3) {
      const tick = ctx.createOscillator();
      tick.type = 'sine';
      const rf = rand(1750, 4100);
      const rDur = rand(0.008, 0.019);
      tick.frequency.setValueAtTime(rf, now);
      const rg = this._gain(0.0001);
      rg.gain.setValueAtTime(0.0001, now);
      rg.gain.linearRampToValueAtTime((heavy ? rand(0.0035, 0.007) : rand(0.0018, 0.0038)) * amt, now + 0.0009);
      rg.gain.exponentialRampToValueAtTime(0.0001, now + rDur);
      tick.connect(rg);
      rg.connect(panner);
      tick.start(now);
      tick.stop(now + rDur + 0.015);
      nodes.push(tick, rg);
      sources.push(tick);
    }

    this._onAllEnded(sources, nodes);
  }

  /** Overhead corrugated tin roof impact: crisp thin-steel splash + fast-damped metallic sheen (zero bamboo knock). */
  _tinRoofImpact(heavy = false) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const amt = this._tinOverheadAmount();
    if (amt <= 0.05) return;
    const now = ctx.currentTime + rand(0.004, 0.022);
    const panner = this._panner(rand(-0.58, 0.58));
    const bus = this._nodes && this._nodes.tinImpactBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(heavy ? 0.12 : 0.08);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    const nodes = [panner, send];
    const sources = [];

    // Sharp galvanized sheet splash transient (1.4–5.4 kHz)
    const tap = ctx.createBufferSource();
    tap.buffer = this._buffers.white;
    tap.playbackRate.value = rand(1.2, 2.2);
    const hp = this._filter('highpass', 1100, 0.7);
    const bp = this._filter('bandpass', heavy ? rand(1500, 3100) : rand(2200, 4800), rand(1.4, 2.8));
    const tg = this._gain(0.0001);
    const tDur = heavy ? rand(0.014, 0.032) : rand(0.007, 0.018);
    tg.gain.setValueAtTime(0.0001, now);
    tg.gain.linearRampToValueAtTime((heavy ? rand(0.02, 0.038) : rand(0.01, 0.022)) * amt, now + 0.001);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + tDur);
    tap.connect(hp);
    hp.connect(bp);
    bp.connect(tg);
    tg.connect(panner);
    tap.start(now, rand(0, 6));
    tap.stop(now + tDur + 0.015);
    nodes.push(tap, hp, bp, tg);
    sources.push(tap);

    // Subtle inharmonic thin-sheet high-frequency plate sparkle (no low pitch-dropping bamboo tone)
    if (heavy || Math.random() < 0.38) {
      const f1 = rand(1150, 2250);
      const f2 = f1 * rand(1.73, 2.18);
      for (let i = 0; i < 2; i++) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        const dur = heavy ? rand(0.014, 0.032) : rand(0.009, 0.02);
        osc.frequency.setValueAtTime(i === 0 ? f1 : f2, now);
        const g = this._gain(0.0001);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime((i === 0 ? rand(0.0028, 0.0055) : rand(0.0014, 0.003)) * amt, now + 0.001);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(g);
        g.connect(panner);
        osc.start(now);
        osc.stop(now + dur + 0.015);
        nodes.push(osc, g);
        sources.push(osc);
      }
    }

    this._onAllEnded(sources, nodes);
  }

  /**
   * Woven burlap / coarse linen canopy raindrop impact: 100% broadband damped
   * fibrous thud (220–780 Hz) + soft woven cloth contact patter (1.1–3.2 kHz).
   * Zero sine oscillators, so it reads as warm, dry textile under steady rain.
   */
  _burlapRoofImpact(heavy = false) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const amt = this._burlapOverheadAmount();
    if (amt <= 0.05) return;
    const now = ctx.currentTime + rand(0.004, 0.022);
    const panner = this._panner(rand(-0.56, 0.56));
    const bus = this._nodes && this._nodes.burlapImpactBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(heavy ? 0.12 : 0.08);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    const nodes = [panner, send];
    const sources = [];

    // 1) Damped coarse-weave fabric body thud (240–720 Hz, short fibrous decay).
    const body = ctx.createBufferSource();
    body.buffer = this._buffers.pink;
    body.playbackRate.value = rand(0.75, 1.12);
    const bodyBP = this._filter('bandpass', heavy ? rand(240, 440) : rand(380, 740), rand(0.85, 1.45));
    const bodyG = this._gain(0.0001);
    const bodyDur = heavy ? rand(0.026, 0.056) : rand(0.014, 0.032);
    bodyG.gain.setValueAtTime(0.0001, now);
    bodyG.gain.linearRampToValueAtTime((heavy ? rand(0.024, 0.044) : rand(0.012, 0.024)) * amt, now + 0.0022);
    bodyG.gain.exponentialRampToValueAtTime(0.0001, now + bodyDur);
    body.connect(bodyBP);
    bodyBP.connect(bodyG);
    bodyG.connect(panner);
    body.start(now, rand(0, 6));
    body.stop(now + bodyDur + 0.015);
    nodes.push(body, bodyBP, bodyG);
    sources.push(body);

    // 2) Tactile jute/linen fibre surface brush (1.1–3.1 kHz).
    const weave = ctx.createBufferSource();
    weave.buffer = this._buffers.white;
    weave.playbackRate.value = rand(0.95, 1.45);
    const weaveBP = this._filter('bandpass', heavy ? rand(1150, 2100) : rand(1550, 3100), rand(0.95, 1.7));
    const weaveG = this._gain(0.0001);
    const weaveDur = heavy ? rand(0.014, 0.028) : rand(0.008, 0.018);
    weaveG.gain.setValueAtTime(0.0001, now);
    weaveG.gain.linearRampToValueAtTime((heavy ? rand(0.015, 0.028) : rand(0.008, 0.016)) * amt, now + 0.0014);
    weaveG.gain.exponentialRampToValueAtTime(0.0001, now + weaveDur);
    weave.connect(weaveBP);
    weaveBP.connect(weaveG);
    weaveG.connect(panner);
    weave.start(now, rand(0, 6));
    weave.stop(now + weaveDur + 0.015);
    nodes.push(weave, weaveBP, weaveG);
    sources.push(weave);

    this._onAllEnded(sources, nodes);
  }

  /**
   * Crisp unpitched wet-rock raindrop splash on the mossy basalt boulder face
   * immediately flanking the 2nd-floor burlap terrace (zero hollow sine bubble).
   */
  _rockStoneDrip(power = 0.8) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const amt = this._burlapOverheadAmount();
    if (amt <= 0.05) return;
    const now = ctx.currentTime + rand(0.006, 0.028);
    const panner = this._panner(rand(-0.78, 0.78));
    const bus = this._nodes && this._nodes.rockDripImpactBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(0.20);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    const nodes = [panner, send];
    const sources = [];

    // Sharp wet-stone mineral contact transient (1.1–4.5 kHz, 6–15 ms).
    const hit = ctx.createBufferSource();
    hit.buffer = this._buffers.white;
    hit.playbackRate.value = rand(1.15, 1.9);
    const hp = this._filter('highpass', 900, 0.7);
    const bp = this._filter('bandpass', rand(1500, 4100), rand(1.1, 2.2));
    const hg = this._gain(0.0001);
    const hDur = rand(0.007, 0.018);
    hg.gain.setValueAtTime(0.0001, now);
    hg.gain.linearRampToValueAtTime(rand(0.012, 0.026) * power * amt, now + 0.001);
    hg.gain.exponentialRampToValueAtTime(0.0001, now + hDur);
    hit.connect(hp);
    hp.connect(bp);
    bp.connect(hg);
    hg.connect(panner);
    hit.start(now, rand(0, 6));
    hit.stop(now + hDur + 0.015);
    nodes.push(hit, hp, bp, hg);
    sources.push(hit);

    this._onAllEnded(sources, nodes);
  }

  /**
   * Moored fishing raft stretched oilcloth-canvas & rain-awning impact:
   * 100% broadband taut-membrane thud (190–640 Hz) + crisp awning contact
   * patter (1.35–3.8 kHz). Zero sine oscillators, zero hollow booming.
   */
  _raftCanvasImpact(heavy = false) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const amt = clamp01(this._raftAmount);
    if (amt <= 0.05) return;
    const now = ctx.currentTime + rand(0.004, 0.022);
    const panner = this._panner(rand(-0.62, 0.62));
    const bus = this._nodes && this._nodes.raftCanopyImpactBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(heavy ? 0.14 : 0.09);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    const nodes = [panner, send];
    const sources = [];

    // 1) Taut weathered oilcloth-canvas membrane body (190–640 Hz)
    const body = ctx.createBufferSource();
    body.buffer = this._buffers.pink;
    body.playbackRate.value = rand(0.72, 1.08);
    const bodyBP = this._filter('bandpass', heavy ? rand(195, 360) : rand(330, 620), rand(0.85, 1.4));
    const bodyG = this._gain(0.0001);
    const bodyDur = heavy ? rand(0.028, 0.058) : rand(0.015, 0.034);
    bodyG.gain.setValueAtTime(0.0001, now);
    bodyG.gain.linearRampToValueAtTime((heavy ? rand(0.026, 0.048) : rand(0.013, 0.026)) * amt, now + 0.0020);
    bodyG.gain.exponentialRampToValueAtTime(0.0001, now + bodyDur);
    body.connect(bodyBP);
    bodyBP.connect(bodyG);
    bodyG.connect(panner);
    body.start(now, rand(0, 6));
    body.stop(now + bodyDur + 0.015);
    nodes.push(body, bodyBP, bodyG);
    sources.push(body);

    // 2) Crisp taut rain-awning surface snap (1.35–3.8 kHz)
    const snap = ctx.createBufferSource();
    snap.buffer = this._buffers.white;
    snap.playbackRate.value = rand(1.05, 1.65);
    const snapBP = this._filter('bandpass', heavy ? rand(1350, 2400) : rand(1950, 3800), rand(1.0, 1.85));
    const snapG = this._gain(0.0001);
    const snapDur = heavy ? rand(0.014, 0.028) : rand(0.007, 0.017);
    snapG.gain.setValueAtTime(0.0001, now);
    snapG.gain.linearRampToValueAtTime((heavy ? rand(0.018, 0.034) : rand(0.009, 0.019)) * amt, now + 0.0012);
    snapG.gain.exponentialRampToValueAtTime(0.0001, now + snapDur);
    snap.connect(snapBP);
    snapBP.connect(snapG);
    snapG.connect(panner);
    snap.start(now, rand(0, 6));
    snap.stop(now + snapDur + 0.015);
    nodes.push(snap, snapBP, snapG);
    sources.push(snap);

    this._onAllEnded(sources, nodes);
  }

  /** A single rain bead on the closed window glass. */
  _glassBead(heavy = false) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const now = ctx.currentTime + rand(0.005, 0.03);
    const panner = this._panner(rand(-0.65, 0.65));
    const bus = this._nodes.windowClosedBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(0.08);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const nodes = [panner, send];
    const sources = [];

    const src = ctx.createBufferSource();
    src.buffer = this._buffers.white;
    src.playbackRate.value = rand(1.4, 2.6);
    const hp = this._filter('highpass', rand(1800, 3000), 0.7);
    const bp = this._filter('bandpass', rand(2800, 6000), rand(1.5, 4));
    const g = this._gain(0.0001);
    const peak = heavy ? rand(0.02, 0.04) : rand(0.008, 0.02);
    const decay = heavy ? rand(0.035, 0.08) : rand(0.012, 0.03);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
    src.connect(hp);
    hp.connect(bp);
    bp.connect(g);
    g.connect(panner);
    src.start(now, rand(0, 6));
    src.stop(now + decay + 0.02);
    nodes.push(src, hp, bp, g);
    sources.push(src);

    if (heavy || Math.random() < 0.22) {
      const ring = ctx.createOscillator();
      ring.type = 'sine';
      const rf = rand(2200, 4800);
      const rDur = heavy ? rand(0.06, 0.16) : rand(0.035, 0.08);
      ring.frequency.setValueAtTime(rf, now);
      ring.frequency.exponentialRampToValueAtTime(rf * rand(0.96, 0.99), now + rDur);
      const rg = this._gain(0.0001);
      const rPeak = heavy ? rand(0.003, 0.006) : rand(0.0015, 0.003);
      rg.gain.setValueAtTime(0.0001, now);
      rg.gain.linearRampToValueAtTime(rPeak, now + 0.003);
      rg.gain.exponentialRampToValueAtTime(0.0001, now + rDur);
      ring.connect(rg);
      rg.connect(panner);
      ring.start(now);
      ring.stop(now + rDur + 0.03);
      nodes.push(ring, rg);
      sources.push(ring);
    }

    this._onAllEnded(sources, nodes);
  }

  /** A quiet wooden window-frame complaint. */
  _windowFrameCreak() {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    if (this._effectiveInside() <= 0.15) return;
    const now = ctx.currentTime + rand(0.01, 0.03);
    const panner = this._panner(rand(-0.35, 0.35));
    const bus = this._nodes.windowDetailBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(0.08);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const dur = rand(0.15, 0.3);
    const f = rand(380, 800);
    const src = ctx.createBufferSource();
    src.buffer = this._buffers.white;
    src.playbackRate.value = rand(0.6, 0.95);

    const bp = this._filter('bandpass', f, rand(7, 12));
    bp.frequency.setValueAtTime(f, now);
    bp.frequency.exponentialRampToValueAtTime(f * rand(0.6, 0.85), now + dur);
    const env = this._gain(0.0001);
    const peak = rand(0.012, 0.028);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + rand(0.02, 0.05));
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const trem = this._gain(0.75);
    const flutter = ctx.createOscillator();
    flutter.type = 'sine';
    flutter.frequency.value = rand(14, 24);
    const flutterDepth = this._gain(0.2);
    flutter.connect(flutterDepth);
    flutterDepth.connect(trem.gain);

    src.connect(bp);
    bp.connect(env);
    env.connect(trem);
    trem.connect(panner);
    src.start(now, rand(0, 6));
    src.stop(now + dur + 0.05);
    flutter.start(now);
    flutter.stop(now + dur + 0.05);

    this._onAllEnded(
      [src, flutter],
      [panner, send, src, bp, env, trem, flutter, flutterDepth]
    );
  }

  /** A single metallic/bright tick from rain hitting the tin roof. */
  _roofMetalTick() {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const now = ctx.currentTime + rand(0.005, 0.03);
    const panner = this._panner(rand(-0.5, 0.5));
    const bus = this._nodes.roofBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(0.05);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const nodes = [panner, send];
    const sources = [];

    const src = ctx.createBufferSource();
    src.buffer = this._buffers.white;
    src.playbackRate.value = rand(1.6, 2.8);
    const hp = this._filter('highpass', rand(1800, 2800), 0.7);
    const bp = this._filter('bandpass', rand(2800, 5200), rand(1.5, 3.5));
    const g = this._gain(0.0001);
    const peak = rand(0.012, 0.03);
    const decay = rand(0.015, 0.04);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
    src.connect(hp);
    hp.connect(bp);
    bp.connect(g);
    g.connect(panner);
    src.start(now, rand(0, 6));
    src.stop(now + decay + 0.02);
    nodes.push(src, hp, bp, g);
    sources.push(src);

    const ring = ctx.createOscillator();
    ring.type = 'sine';
    const rf = rand(1500, 3600);
    const rDur = rand(0.025, 0.08);
    ring.frequency.setValueAtTime(rf, now);
    ring.frequency.exponentialRampToValueAtTime(rf * 0.97, now + rDur);
    const rg = this._gain(0.0001);
    rg.gain.setValueAtTime(0.0001, now);
    rg.gain.linearRampToValueAtTime(rand(0.0015, 0.0035), now + 0.002);
    rg.gain.exponentialRampToValueAtTime(0.0001, now + rDur);
    ring.connect(rg);
    rg.connect(panner);
    ring.start(now);
    ring.stop(now + rDur + 0.02);
    nodes.push(ring, rg);
    sources.push(ring);

    this._onAllEnded(sources, nodes);
  }

  /** A drip falling into the tin bucket / bowl by the stove. */
  _bucketDrip() {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    if (this._effectiveInside() <= 0.2) return;
    const now = ctx.currentTime + rand(0.01, 0.04);
    const panner = this._panner(rand(-0.5, 0.5));
    const bus = this._nodes.oneShotBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(0.06);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const nodes = [panner, send];
    const sources = [];

    const o = ctx.createOscillator();
    o.type = 'sine';
    const f = rand(520, 960);
    const dur = rand(0.042, 0.085);
    o.frequency.setValueAtTime(f, now);
    o.frequency.exponentialRampToValueAtTime(f * rand(1.28, 1.48), now + dur * 0.78);
    const g = this._gain(0.0001);
    const peak = rand(0.01, 0.022);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.0035);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g);
    g.connect(panner);
    o.start(now);
    o.stop(now + dur + 0.04);
    nodes.push(o, g);
    sources.push(o);

    const tick = ctx.createBufferSource();
    tick.buffer = this._buffers.white;
    tick.playbackRate.value = rand(1.3, 2.2);
    const hp = this._filter('highpass', 2200, 0.7);
    const tg = this._gain(0.0001);
    tg.gain.setValueAtTime(0.0001, now);
    tg.gain.linearRampToValueAtTime(peak * 0.3, now + 0.002);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
    tick.connect(hp);
    hp.connect(tg);
    tg.connect(panner);
    tick.start(now, rand(0, 6));
    tick.stop(now + 0.05);
    nodes.push(tick, hp, tg);
    sources.push(tick);

    this._onAllEnded(sources, nodes);
  }

  /** Wooden sash scrape/stick + latch click for opening/closing the window. */
  _windowLatch(open) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const isOpen = !!open;
    // The player is at the sash: foreground this window's detail until the
    // next scene change, even if the chapter's `inside` value is low.
    this._windowEngaged = true;
    this._applyMix(0.4);
    const now = ctx.currentTime + rand(0.005, 0.02);
    const panner = this._panner(rand(-0.3, 0.3));
    const bus = this._nodes.windowDetailBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(0.1);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const nodes = [panner, send];
    const sources = [];

    // The sash scraping the frame, then the latch.
    const creakAt = now + rand(0.005, 0.03);
    const creak = ctx.createBufferSource();
    creak.buffer = this._buffers.white;
    creak.playbackRate.value = rand(0.55, 0.85);
    const creakDur = rand(0.16, 0.34);
    const f0 = rand(320, 620);
    const creakBP = this._filter('bandpass', f0, rand(5, 9));
    creakBP.frequency.setValueAtTime(f0, creakAt);
    creakBP.frequency.exponentialRampToValueAtTime(
      f0 * (isOpen ? rand(1.25, 1.6) : rand(0.6, 0.8)),
      creakAt + creakDur
    );
    const creakLP = this._filter('lowpass', 1200, 0.7);
    const creakG = this._gain(0.0001);
    const creakPeak = rand(0.018, 0.036);
    creakG.gain.setValueAtTime(0.0001, creakAt);
    creakG.gain.linearRampToValueAtTime(creakPeak, creakAt + rand(0.02, 0.04));
    creakG.gain.exponentialRampToValueAtTime(0.0001, creakAt + creakDur);
    creak.connect(creakBP);
    creakBP.connect(creakLP);
    creakLP.connect(creakG);
    creakG.connect(panner);
    creak.start(creakAt, rand(0, 6));
    creak.stop(creakAt + creakDur + 0.03);
    nodes.push(creak, creakBP, creakLP, creakG);
    sources.push(creak);

    const clickAt = creakAt + rand(0.05, 0.16);
    const click = ctx.createBufferSource();
    click.buffer = this._buffers.white;
    click.playbackRate.value = rand(1.8, 2.8);
    const clickHP = this._filter('highpass', rand(1800, 2600), 0.7);
    const clickBP = this._filter('bandpass', rand(3000, 4600), rand(1.8, 3));
    const clickG = this._gain(0.0001);
    const clickPeak = rand(0.02, 0.038);
    const clickDur = rand(0.018, 0.045);
    clickG.gain.setValueAtTime(0.0001, clickAt);
    clickG.gain.linearRampToValueAtTime(clickPeak, clickAt + 0.002);
    clickG.gain.exponentialRampToValueAtTime(0.0001, clickAt + clickDur);
    click.connect(clickHP);
    clickHP.connect(clickBP);
    clickBP.connect(clickG);
    clickG.connect(panner);
    click.start(clickAt, rand(0, 6));
    click.stop(clickAt + clickDur + 0.02);
    nodes.push(click, clickHP, clickBP, clickG);
    sources.push(click);

    const ring = ctx.createOscillator();
    ring.type = 'sine';
    const rf = rand(2600, 4200);
    const rDur = rand(0.05, 0.11);
    ring.frequency.setValueAtTime(rf, clickAt);
    ring.frequency.exponentialRampToValueAtTime(rf * 0.97, clickAt + rDur);
    const ringG = this._gain(0.0001);
    ringG.gain.setValueAtTime(0.0001, clickAt);
    ringG.gain.linearRampToValueAtTime(rand(0.0015, 0.0035), clickAt + 0.003);
    ringG.gain.exponentialRampToValueAtTime(0.0001, clickAt + rDur);
    ring.connect(ringG);
    ringG.connect(panner);
    ring.start(clickAt);
    ring.stop(clickAt + rDur + 0.03);
    nodes.push(ring, ringG);
    sources.push(ring);

    const thunkAt = clickAt + rand(0.02, 0.08);
    const thunk = ctx.createBufferSource();
    thunk.buffer = this._buffers.brown;
    thunk.playbackRate.value = rand(0.7, 1.0);
    const thunkLP = this._filter('lowpass', rand(220, 360), 0.9);
    const thunkG = this._gain(0.0001);
    const thunkPeak = rand(0.018, 0.034) * (isOpen ? 0.85 : 1.15);
    const thunkDur = rand(0.06, 0.12);
    thunkG.gain.setValueAtTime(0.0001, thunkAt);
    thunkG.gain.linearRampToValueAtTime(thunkPeak, thunkAt + 0.004);
    thunkG.gain.exponentialRampToValueAtTime(0.0001, thunkAt + thunkDur);
    thunk.connect(thunkLP);
    thunkLP.connect(thunkG);
    thunkG.connect(panner);
    thunk.start(thunkAt, rand(0, 7));
    thunk.stop(thunkAt + thunkDur + 0.03);
    nodes.push(thunk, thunkLP, thunkG);
    sources.push(thunk);

    this._onAllEnded(sources, nodes);
  }

  /** Brief air pressure whoosh when the sash opens or closes. */
  _windowSurge(opening = true) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const now = ctx.currentTime + 0.01;
    const isOpening = !!opening;
    const panner = this._panner(rand(-0.55, 0.55));
    const bus = this._nodes.windowDetailBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(0.14);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const dur = isOpening ? rand(1.1, 1.8) : rand(0.6, 1.0);
    const src = ctx.createBufferSource();
    src.buffer = this._buffers.pink;
    src.playbackRate.value = rand(0.8, 1.15);
    const bp = this._filter('bandpass', 500, 1.1);
    const f0 = isOpening ? rand(280, 420) : rand(700, 1000);
    bp.frequency.setValueAtTime(f0, now);
    bp.frequency.exponentialRampToValueAtTime(
      isOpening ? rand(900, 1500) : rand(260, 400),
      now + dur * 0.55
    );
    bp.frequency.exponentialRampToValueAtTime(f0 * 0.7, now + dur);
    const lp = this._filter('lowpass', 3000, 0.7);
    const g = this._gain(0.0001);
    const peak = (isOpening ? rand(0.025, 0.045) : rand(0.018, 0.03));
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + (isOpening ? rand(0.12, 0.3) : rand(0.05, 0.12)));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(bp);
    bp.connect(lp);
    lp.connect(g);
    g.connect(panner);
    src.start(now, rand(0, 6));
    src.stop(now + dur + 0.05);
    this._onAllEnded([src], [panner, send, src, bp, lp, g]);
  }

  /**
   * Porch umbrella mechanism one-shot. Bamboo/wood shaft stick-slip, taut
   * cloth unfurl/collapse sweep, a short fabric snap and a few rib ticks.
   * Sound only; the caller drives setUmbrellaOpen() for the bed crossfade.
   */
  _umbrellaMechanic(open = false) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const bus = this._nodes && this._nodes.umbrellaMechBus;
    if (!bus) return;
    const isOpening = !!open;
    const t0 = ctx.currentTime + 0.012;
    const panner = this._panner(rand(-0.3, 0.3));
    if (!panner) return;
    panner.connect(bus);
    const send = this._gain(isOpening ? 0.15 : 0.11);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    const nodes = [panner, send];
    const sources = [];

    // Shaft / bamboo stick-slip, quiet and narrow.
    const shaftDur = isOpening ? rand(0.2, 0.38) : rand(0.26, 0.46);
    const shaftAt = t0 + rand(0, 0.035);
    const shaft = ctx.createBufferSource();
    shaft.buffer = this._buffers.white;
    shaft.playbackRate.value = rand(0.55, 0.85);
    const shaftBP = this._filter('bandpass', rand(260, 620), rand(6, 11));
    const sf = shaftBP.frequency.value;
    shaftBP.frequency.setValueAtTime(sf, shaftAt);
    shaftBP.frequency.exponentialRampToValueAtTime(
      sf * rand(0.7, 0.9),
      shaftAt + shaftDur
    );
    const shaftG = this._gain(0.0001);
    const shaftPeak = rand(0.016, 0.034) * (isOpening ? 1 : 0.85);
    shaftG.gain.setValueAtTime(0.0001, shaftAt);
    shaftG.gain.linearRampToValueAtTime(shaftPeak, shaftAt + rand(0.02, 0.05));
    shaftG.gain.exponentialRampToValueAtTime(0.0001, shaftAt + shaftDur);
    const shaftTrem = this._gain(0.7);
    const shaftFlutter = ctx.createOscillator();
    shaftFlutter.type = 'sine';
    shaftFlutter.frequency.value = rand(9, 16);
    const shaftDepth = this._gain(0.2);
    shaftFlutter.connect(shaftDepth);
    shaftDepth.connect(shaftTrem.gain);
    shaft.connect(shaftBP);
    shaftBP.connect(shaftG);
    shaftG.connect(shaftTrem);
    shaftTrem.connect(panner);
    shaft.start(shaftAt, rand(0, 8));
    shaft.stop(shaftAt + shaftDur + 0.04);
    shaftFlutter.start(shaftAt);
    shaftFlutter.stop(shaftAt + shaftDur + 0.04);
    nodes.push(shaft, shaftBP, shaftG, shaftTrem, shaftFlutter, shaftDepth);
    sources.push(shaft, shaftFlutter);

    // Opening snap at the start, closing snap near the end of the collapse.
    const snapAt = isOpening ? t0 + rand(0, 0.03) : t0 + rand(0.26, 0.4);
    const snapDur = rand(0.035, 0.07);
    const snap = ctx.createBufferSource();
    snap.buffer = this._buffers.white;
    snap.playbackRate.value = rand(0.9, 1.5);
    const snapBP = this._filter('bandpass', rand(420, 1400), rand(1, 2.4));
    const snapG = this._gain(0.0001);
    snapG.gain.setValueAtTime(0.0001, snapAt);
    snapG.gain.linearRampToValueAtTime(rand(0.024, 0.05), snapAt + 0.002);
    snapG.gain.exponentialRampToValueAtTime(0.0001, snapAt + snapDur);
    snap.connect(snapBP);
    snapBP.connect(snapG);
    snapG.connect(panner);
    snap.start(snapAt, rand(0, 8));
    snap.stop(snapAt + snapDur + 0.02);
    nodes.push(snap, snapBP, snapG);
    sources.push(snap);

    // Taut-cloth unfurl or collapse: band-passed noise sweeping in pitch.
    const clothDur = isOpening ? rand(0.5, 0.8) : rand(0.38, 0.62);
    const clothAt = isOpening ? t0 + rand(0.015, 0.05) : t0 + rand(0.01, 0.03);
    const clothF0 = isOpening ? rand(420, 620) : rand(1200, 1800);
    const clothF1 = isOpening ? rand(1500, 2300) : rand(380, 560);
    const cloth = ctx.createBufferSource();
    cloth.buffer = this._buffers.pink;
    cloth.playbackRate.value = rand(0.85, 1.2);
    const clothBP = this._filter('bandpass', clothF0, 1.1);
    clothBP.frequency.setValueAtTime(clothF0, clothAt);
    clothBP.frequency.exponentialRampToValueAtTime(clothF1, clothAt + clothDur * 0.55);
    clothBP.frequency.exponentialRampToValueAtTime(clothF1 * 0.8, clothAt + clothDur);
    const clothLP = this._filter('lowpass', 3200, 0.7);
    const clothG = this._gain(0.0001);
    const clothPeak = isOpening ? rand(0.02, 0.04) : rand(0.016, 0.032);
    clothG.gain.setValueAtTime(0.0001, clothAt);
    clothG.gain.linearRampToValueAtTime(
      clothPeak,
      clothAt + (isOpening ? rand(0.04, 0.1) : rand(0.02, 0.05))
    );
    clothG.gain.exponentialRampToValueAtTime(0.0001, clothAt + clothDur);
    const clothTrem = this._gain(0.72);
    const clothFlutter = ctx.createOscillator();
    clothFlutter.type = 'sine';
    clothFlutter.frequency.value = rand(7, 12);
    const clothDepth = this._gain(0.22);
    clothFlutter.connect(clothDepth);
    clothDepth.connect(clothTrem.gain);
    cloth.connect(clothBP);
    clothBP.connect(clothLP);
    clothLP.connect(clothG);
    clothG.connect(clothTrem);
    clothTrem.connect(panner);
    cloth.start(clothAt, rand(0, 8));
    cloth.stop(clothAt + clothDur + 0.05);
    clothFlutter.start(clothAt);
    clothFlutter.stop(clothAt + clothDur + 0.05);
    nodes.push(cloth, clothBP, clothLP, clothG, clothTrem, clothFlutter, clothDepth);
    sources.push(cloth, clothFlutter);

    // A couple of tiny rib ticks as the canopy extends/collapses.
    const ticks = randInt(2, 4);
    for (let i = 0; i < ticks; i++) {
      const tickAt = t0 + rand(0.03, 0.55);
      const tickDur = rand(0.006, 0.016);
      const tick = ctx.createBufferSource();
      tick.buffer = this._buffers.white;
      tick.playbackRate.value = rand(1.8, 3.2);
      const hp = this._filter('highpass', rand(1800, 3200), 0.7);
      const tg = this._gain(0.0001);
      tg.gain.setValueAtTime(0.0001, tickAt);
      tg.gain.linearRampToValueAtTime(
        rand(0.003, 0.01) * (1 - i * 0.12),
        tickAt + 0.0015
      );
      tg.gain.exponentialRampToValueAtTime(0.0001, tickAt + tickDur);
      tick.connect(hp);
      hp.connect(tg);
      tg.connect(panner);
      tick.start(tickAt, rand(0, 8));
      tick.stop(tickAt + tickDur + 0.02);
      nodes.push(tick, hp, tg);
      sources.push(tick);
    }

    this._onAllEnded(sources, nodes);
  }

  /** Quiet randomized rope/wood complaint under a foot on the bridge. */
  _bridgeCreak(strength = 0.5) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const bus = this._nodes && this._nodes.bridgeDetailBus;
    if (!bus) return;
    const p = clamp(Number.isFinite(Number(strength)) ? Number(strength) : 0.5, 0.02, 1.5);
    const now = ctx.currentTime + rand(0.01, 0.035);
    const panner = this._panner(rand(-0.45, 0.45));
    if (!panner) return;
    panner.connect(bus);
    const send = this._gain(0.15);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    const nodes = [panner, send];
    const sources = [];

    // Split wood/rope stick-slip.
    const dur = rand(0.16, 0.34);
    const src = ctx.createBufferSource();
    src.buffer = this._buffers.white;
    src.playbackRate.value = rand(0.6, 0.95);
    const bp = this._filter('bandpass', rand(320, 780), rand(6, 12));
    const f = bp.frequency.value;
    bp.frequency.setValueAtTime(f, now);
    bp.frequency.exponentialRampToValueAtTime(f * rand(0.72, 0.9), now + dur);
    const g = this._gain(0.0001);
    const peak = rand(0.012, 0.028) * p;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + rand(0.015, 0.04));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    const trem = this._gain(0.72);
    const flutter = ctx.createOscillator();
    flutter.type = 'sine';
    flutter.frequency.value = rand(12, 22);
    const fg = this._gain(0.2);
    flutter.connect(fg);
    fg.connect(trem.gain);
    src.connect(bp);
    bp.connect(g);
    g.connect(trem);
    trem.connect(panner);
    src.start(now, rand(0, 8));
    src.stop(now + dur + 0.04);
    flutter.start(now);
    flutter.stop(now + dur + 0.04);
    nodes.push(src, bp, g, trem, flutter, fg);
    sources.push(src, flutter);

    // Thin rope rub, quieter and shorter.
    const rubDur = rand(0.1, 0.22);
    const rubAt = now + rand(0, 0.03);
    const rub = ctx.createBufferSource();
    rub.buffer = this._buffers.pink;
    rub.playbackRate.value = rand(0.9, 1.3);
    const rubBP = this._filter('bandpass', rand(1300, 2800), 3);
    const rubG = this._gain(0.0001);
    rubG.gain.setValueAtTime(0.0001, rubAt);
    rubG.gain.linearRampToValueAtTime(rand(0.003, 0.009) * p, rubAt + rand(0.005, 0.02));
    rubG.gain.exponentialRampToValueAtTime(0.0001, rubAt + rubDur);
    rub.connect(rubBP);
    rubBP.connect(rubG);
    rubG.connect(panner);
    rub.start(rubAt, rand(0, 9));
    rub.stop(rubAt + rubDur + 0.03);
    nodes.push(rub, rubBP, rubG);
    sources.push(rub);

    // Low tension knock in the planks.
    const knock = ctx.createOscillator();
    knock.type = 'sine';
    const kf = rand(85, 150);
    const kDur = rand(0.06, 0.12);
    knock.frequency.setValueAtTime(kf, now);
    knock.frequency.exponentialRampToValueAtTime(kf * 0.7, now + kDur);
    const kg = this._gain(0.0001);
    kg.gain.setValueAtTime(0.0001, now);
    kg.gain.linearRampToValueAtTime(rand(0.004, 0.012) * p, now + 0.004);
    kg.gain.exponentialRampToValueAtTime(0.0001, now + kDur);
    knock.connect(kg);
    kg.connect(panner);
    knock.start(now);
    knock.stop(now + kDur + 0.03);
    nodes.push(knock, kg);
    sources.push(knock);

    this._onAllEnded(sources, nodes);
  }

  /** One quiet hollow bamboo creak in the leaf lean-to. */
  _bambooCreak(strength = 0.55) {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    if (this._shelterAmount() <= 0.03) return;
    const bus = this._nodes && this._nodes.shelterDetailBus;
    if (!bus) return;
    const p = clamp(Number.isFinite(Number(strength)) ? Number(strength) : 0.55, 0.05, 1.5);
    const now = ctx.currentTime + rand(0.015, 0.05);
    const panner = this._panner(rand(-0.4, 0.4));
    if (!panner) return;
    panner.connect(bus);
    const send = this._gain(0.16);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    const nodes = [panner, send];
    const sources = [];

    const dur = rand(0.12, 0.3);
    const src = ctx.createBufferSource();
    src.buffer = this._buffers.white;
    src.playbackRate.value = rand(0.5, 0.85);
    const bp = this._filter('bandpass', rand(480, 1200), rand(8, 16));
    const f = bp.frequency.value;
    bp.frequency.setValueAtTime(f, now);
    bp.frequency.exponentialRampToValueAtTime(f * rand(0.62, 0.82), now + dur);
    const g = this._gain(0.0001);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(rand(0.006, 0.018) * p, now + rand(0.02, 0.05));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    const trem = this._gain(0.7);
    const flutter = ctx.createOscillator();
    flutter.type = 'sine';
    flutter.frequency.value = rand(15, 26);
    const fd = this._gain(0.22);
    flutter.connect(fd);
    fd.connect(trem.gain);
    src.connect(bp);
    bp.connect(g);
    g.connect(trem);
    trem.connect(panner);
    src.start(now, rand(0, 8));
    src.stop(now + dur + 0.04);
    flutter.start(now);
    flutter.stop(now + dur + 0.04);
    nodes.push(src, bp, g, trem, flutter, fd);
    sources.push(src, flutter);

    // Hollow knock, like a bamboo node settling.
    const knock = ctx.createOscillator();
    knock.type = 'triangle';
    const kf = rand(180, 360);
    const kDur = rand(0.05, 0.12);
    knock.frequency.setValueAtTime(kf, now + 0.01);
    knock.frequency.exponentialRampToValueAtTime(kf * 0.8, now + 0.01 + kDur);
    const kg = this._gain(0.0001);
    kg.gain.setValueAtTime(0.0001, now + 0.01);
    kg.gain.linearRampToValueAtTime(rand(0.002, 0.007) * p, now + 0.014);
    kg.gain.exponentialRampToValueAtTime(0.0001, now + 0.01 + kDur);
    knock.connect(kg);
    kg.connect(panner);
    knock.start(now + 0.01);
    knock.stop(now + 0.01 + kDur + 0.03);
    nodes.push(knock, kg);
    sources.push(knock);

    this._onAllEnded(sources, nodes);
  }

  /** Very quiet shell/bamboo wind chime, two or three inharmonic partials. */
  _shellChime() {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    if (this._shelterAmount() <= 0.04) return;
    const bus = this._nodes && this._nodes.shelterDetailBus;
    if (!bus) return;
    const now = ctx.currentTime + rand(0.02, 0.08);
    const panner = this._panner(rand(-0.7, 0.7));
    if (!panner) return;
    panner.connect(bus);
    const send = this._gain(0.26);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    const nodes = [panner, send];
    const sources = [];

    const base = rand(520, 1100);
    const ratios = [1, rand(2.35, 2.7), rand(3.8, 4.15)];
    for (let i = 0; i < ratios.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      const f = base * ratios[i] * (1 + rand(-0.012, 0.012));
      const dur = rand(0.45, 1.15) * (1 - i * 0.16);
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * rand(0.995, 1.002), now + dur);
      const g = this._gain(0.0001);
      const peak = (i === 0 ? rand(0.0015, 0.0035) : rand(0.0004, 0.0012)) *
        (0.8 + 0.4 * this._shelterAmount());
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peak, now + rand(0.004, 0.015));
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(g);
      g.connect(panner);
      osc.start(now + rand(0, 0.012));
      osc.stop(now + dur + 0.03);
      nodes.push(osc, g);
      sources.push(osc);
    }

    // Tiny strike transient so it reads as a shell, not a pure tone.
    const hit = ctx.createBufferSource();
    hit.buffer = this._buffers.white;
    hit.playbackRate.value = rand(1.4, 2.4);
    const hp = this._filter('highpass', rand(2400, 3800), 0.7);
    const hg = this._gain(0.0001);
    const hDur = rand(0.008, 0.02);
    hg.gain.setValueAtTime(0.0001, now);
    hg.gain.linearRampToValueAtTime(rand(0.0008, 0.0022), now + 0.0015);
    hg.gain.exponentialRampToValueAtTime(0.0001, now + hDur);
    hit.connect(hp);
    hp.connect(hg);
    hg.connect(panner);
    hit.start(now, rand(0, 8));
    hit.stop(now + hDur + 0.02);
    nodes.push(hit, hp, hg);
    sources.push(hit);

    this._onAllEnded(sources, nodes);
  }

  /** Water drop into a fired clay pot: warm, damp, much softer than a bucket. */
  _potDrip() {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    if (this._shelterAmount() <= 0.04) return;
    const bus = this._nodes && this._nodes.shelterDetailBus;
    if (!bus) return;
    const now = ctx.currentTime + rand(0.01, 0.04);
    const panner = this._panner(rand(-0.5, 0.5));
    if (!panner) return;
    panner.connect(bus);
    const send = this._gain(0.13);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);
    const nodes = [panner, send];
    const sources = [];

    // Clay vessel drop: warm water-bubble upward glide inside fired clay cavity.
    const body = ctx.createOscillator();
    body.type = 'sine';
    const f = rand(420, 740);
    const dur = rand(0.048, 0.095);
    body.frequency.setValueAtTime(f, now);
    body.frequency.exponentialRampToValueAtTime(f * rand(1.25, 1.44), now + dur * 0.8);
    const bg = this._gain(0.0001);
    bg.gain.setValueAtTime(0.0001, now);
    bg.gain.linearRampToValueAtTime(rand(0.007, 0.015), now + 0.003);
    bg.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    body.connect(bg);
    bg.connect(panner);
    body.start(now);
    body.stop(now + dur + 0.03);
    nodes.push(body, bg);
    sources.push(body);

    // Inharmonic clay partial, very low.
    const ring = ctx.createOscillator();
    ring.type = 'triangle';
    const rf = f * rand(2.2, 2.8);
    const rDur = rand(0.04, 0.09);
    ring.frequency.setValueAtTime(rf, now);
    ring.frequency.exponentialRampToValueAtTime(rf * 0.93, now + rDur);
    const rg = this._gain(0.0001);
    rg.gain.setValueAtTime(0.0001, now);
    rg.gain.linearRampToValueAtTime(rand(0.0018, 0.0045), now + 0.002);
    rg.gain.exponentialRampToValueAtTime(0.0001, now + rDur);
    ring.connect(rg);
    rg.connect(panner);
    ring.start(now);
    ring.stop(now + rDur + 0.03);
    nodes.push(ring, rg);
    sources.push(ring);

    // Water contact tick.
    const tick = ctx.createBufferSource();
    tick.buffer = this._buffers.white;
    tick.playbackRate.value = rand(1.6, 2.6);
    const hp = this._filter('highpass', rand(2400, 3600), 0.7);
    const tg = this._gain(0.0001);
    tg.gain.setValueAtTime(0.0001, now);
    tg.gain.linearRampToValueAtTime(rand(0.002, 0.006), now + 0.0012);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + rand(0.008, 0.018));
    tick.connect(hp);
    hp.connect(tg);
    tg.connect(panner);
    tick.start(now, rand(0, 8));
    tick.stop(now + 0.04);
    nodes.push(tick, hp, tg);
    sources.push(tick);

    this._onAllEnded(sources, nodes);
  }

  _surf() {
    const ctx = this._ctx;
    if (!ctx || !this._ready || this._disposed) return;
    const now = ctx.currentTime + 0.02;
    const s = this._scene;
    const panner = this._panner(rand(-0.85, 0.85));
    const bus = this._nodes.seaBus;
    if (!panner || !bus) return;
    panner.connect(bus);
    const send = this._gain(0.24);
    panner.connect(send);
    send.connect(this._nodes.reverbSend);

    const buffer = this._buffers.surf;
    const rate = rand(0.72, 1.12);
    const offset = rand(0, Math.max(0, buffer.duration - 0.5));
    const playLen = (buffer.duration - offset) / rate;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;

    const lp = this._filter('lowpass', rand(280, 650), 0.7);
    const g = this._gain(0.0001);
    const peak = rand(0.1, 0.2) * (0.45 + 0.55 * s.sea) * (0.6 + 0.55 * s.storm);
    const attack = rand(0.35, 0.85);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + attack);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * 0.5), now + Math.max(attack + 0.1, playLen * 0.6));
    g.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(playLen, attack + 0.2));
    src.connect(lp);
    lp.connect(g);
    g.connect(panner);
    src.start(now, offset);
    src.stop(now + Math.max(playLen, attack + 0.2) + 0.05);
    const nodes = [panner, send, src, lp, g];
    const sources = [src];

    // Storm surf throws a bright spray of foam on top of the swell.
    if (s.storm > 0.45 && Math.random() < s.storm) {
      const splashDur = rand(0.35, 0.8);
      const splash = ctx.createBufferSource();
      splash.buffer = this._buffers.white;
      splash.playbackRate.value = rand(0.9, 1.4);
      const shp = this._filter('highpass', rand(1100, 2000), 0.7);
      const slp = this._filter('lowpass', rand(5000, 8000), 0.5);
      const sg = this._gain(0.0001);
      const splashPeak = rand(0.012, 0.035) * s.storm;
      sg.gain.setValueAtTime(0.0001, now + attack * 0.5);
      sg.gain.linearRampToValueAtTime(splashPeak, now + attack * 0.5 + 0.08);
      sg.gain.exponentialRampToValueAtTime(0.0001, now + attack * 0.5 + splashDur);
      const sp = this._panner(rand(-0.9, 0.9));
      sp.connect(bus);
      splash.connect(shp);
      shp.connect(slp);
      slp.connect(sg);
      sg.connect(sp);
      splash.start(now + attack * 0.5, rand(0, 5));
      splash.stop(now + attack * 0.5 + splashDur + 0.05);
      nodes.push(sp, splash, shp, slp, sg);
      sources.push(splash);
    }

    this._onAllEnded(sources, nodes);
  }

  /**
   * Decode the CC0 canopy recordings once, then start overlapping grains.
   * Samples are only a low-level texture beneath the procedural impacts; a
   * decode failure simply leaves the procedural engine untouched.
   */
  async _loadCanopySamples() {
    if (this._disposed || !this._ctx) return this._canopySamples || null;
    if (this._canopySamples) return this._canopySamples;
    if (this._canopySamplesPromise) return this._canopySamplesPromise;
    this._canopySamplesPromise = (async () => {
      const ctx = this._ctx;
      if (!ctx || typeof ctx.decodeAudioData !== 'function') return null;
      const out = {};
      this._canopySamples = out;
      this._canopyPlayers = {};
      const names = ['umbrella', 'tarp', 'tent', 'glass', 'tin', 'burlap', 'rock'];
      // Decode sequentially with frame yields so Opus decoding + normalization
      // never causes a frame drop right after entering the scene.
      for (const name of names) {
        if (this._disposed || !this._ctx) return null;
        const data = CC0_CANOPY_SAMPLES && CC0_CANOPY_SAMPLES[name];
        if (!data) continue;
        try {
          const arrayBuffer = this._dataUrlToArrayBuffer(data);
          const decoded = await this._decodeAudio(arrayBuffer);
          if (this._disposed || !this._ctx) return null;
          if (
            decoded && decoded.numberOfChannels >= 1 &&
            decoded.duration > 1 && decoded.length > 1000
          ) {
            this._normalizeCanopyBuffer(decoded);
            out[name] = decoded;
            this._startCanopySampleType(name);
          }
        } catch (e) {
          /* one bad/Ogg-unsupported sample must not break the storm */
        }
        await this._yield();
      }
      return out;
    })();
    try {
      return await this._canopySamplesPromise;
    } finally {
      if (this._disposed) this._canopySamplesPromise = null;
    }
  }

  _dataUrlToArrayBuffer(data) {
    if (data instanceof ArrayBuffer) return data;
    if (ArrayBuffer.isView(data)) {
      return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    }
    if (typeof data !== 'string') throw new Error('unsupported sample data');
    const comma = data.indexOf(',');
    const b64 = comma >= 0 ? data.slice(comma + 1) : data;
    if (typeof atob !== 'function') throw new Error('base64 decoder unavailable');
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  /** Normalize decoded textures in place (no second copy, no extra memory). */
  _normalizeCanopyBuffer(buffer) {
    let peak = 0;
    const channels = [];
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      channels.push(data);
      for (let i = 0; i < data.length; i++) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
    }
    if (peak <= 1e-5) return;
    const scale = 0.7 / peak;
    if (scale >= 0.999 && scale <= 1.001) return;
    for (const data of channels) {
      for (let i = 0; i < data.length; i++) data[i] *= scale;
    }
  }

  _decodeAudio(arrayBuffer) {
    const ctx = this._ctx;
    return new Promise((resolve, reject) => {
      let done = false;
      const ok = (buffer) => {
        if (done) return;
        done = true;
        resolve(buffer);
      };
      const fail = (error) => {
        if (done) return;
        done = true;
        reject(error || new Error('decode failed'));
      };
      try {
        const result = ctx.decodeAudioData(arrayBuffer, ok, fail);
        if (result && typeof result.then === 'function') result.then(ok, fail);
      } catch (e) {
        fail(e);
      }
    });
  }

  _startCanopySampleType(name) {
    const buffer = this._canopySamples && this._canopySamples[name];
    if (!buffer || !this._canopyPlayers || this._canopyPlayers[name]) return;
    const nodeName = 'sample' + name.charAt(0).toUpperCase() + name.slice(1) + 'HP';
    const input = this._nodes && this._nodes[nodeName];
    if (!input) return;
    this._canopyPlayers[name] = { buffer, input };
    this._spawnCanopyGrain(name);
    this._scheduleCanopyGrain(name, rand(1800, 3000));
  }

  _scheduleCanopyGrain(name, delayMs) {
    if (this._disposed) return;
    this._later(() => {
      if (
        this._disposed || !this._ctx || !this._canopyPlayers ||
        !this._canopyPlayers[name]
      ) {
        return;
      }
      // While hidden/suspended, do not queue a pile of grains that would all
      // start at the frozen currentTime on resume.
      if (this._ctx.state === 'running') this._spawnCanopyGrain(name);
      this._scheduleCanopyGrain(name, rand(2400, 3500));
    }, Math.max(200, delayMs));
  }

  /**
   * One overlapping grain from a CC0 recording. No hard loop: a random slice
   * fades in/out with equal-power curves, then disconnects. Three grains
   * overlap continuously so the real fabric rain texture is dense and seamless.
   */
  _spawnCanopyGrain(name) {
    const ctx = this._ctx;
    const player = this._canopyPlayers && this._canopyPlayers[name];
    if (!ctx || !this._ready || this._disposed || !player || ctx.state !== 'running') {
      return;
    }
    const buffer = player.buffer;
    const grainDur = Math.min(
      rand(8.2, 10.6),
      Math.max(2, buffer.duration - 0.35)
    );
    const fade = Math.min(rand(1.8, 2.3), Math.max(0.25, grainDur * 0.36));
    const maxOffset = Math.max(0, buffer.duration - grainDur - 0.05);
    const offset = rand(0, maxOffset);
    const start = ctx.currentTime + 0.025;
    const amp = rand(0.28, 0.40);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = false;
    src.playbackRate.value = rand(0.995, 1.005);
    const g = this._gain(0.0001);
    const up = this._equalPowerCurve(amp, true);
    const down = this._equalPowerCurve(amp, false);
    const holdStart = start + fade + 0.005;
    const outStart = start + grainDur - fade;
    g.gain.setValueCurveAtTime(up, start, fade);
    g.gain.setValueAtTime(amp, holdStart);
    g.gain.setValueCurveAtTime(down, Math.max(outStart, holdStart), fade);
    src.connect(g);
    g.connect(player.input);
    src.start(start, offset);
    src.stop(start + grainDur + 0.04);
    this._onAllEnded([src], [src, g]);
  }

  _equalPowerCurve(amp, fadingIn) {
    const n = 64;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const shape = fadingIn ? Math.sin(t * Math.PI * 0.5) : Math.cos(t * Math.PI * 0.5);
      curve[i] = Math.max(0.0001, amp * shape);
    }
    return curve;
  }

  // ------------------------------------------------------------- utilities

  _panner(pan = 0) {
    const ctx = this._ctx;
    if (!ctx) return null;
    const p = clamp(Number.isFinite(Number(pan)) ? Number(pan) : 0, -1, 1);
    if (typeof ctx.createStereoPanner === 'function') {
      const node = ctx.createStereoPanner();
      node.pan.value = p;
      return node;
    }
    // Very old browsers: fall back to an unpanned pass-through.
    return ctx.createGain();
  }

  _gain(value = 1) {
    const ctx = this._ctx;
    if (!ctx) return null;
    const g = ctx.createGain();
    g.gain.value = value;
    return g;
  }

  _filter(type, freq, q = 0.7) {
    const ctx = this._ctx;
    if (!ctx) return null;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  _later(fn, ms) {
    if (this._disposed) return null;
    const id = setTimeout(() => {
      this._timers.delete(id);
      if (this._disposed) return;
      try {
        fn();
      } catch (e) {
        /* ignore */
      }
    }, Math.max(0, ms));
    this._timers.add(id);
    return id;
  }

  /**
   * Disconnect a one-shot's nodes only after every source has ended. This is
   * what keeps node count flat over an hours-long session.
   */
  _onAllEnded(sources, nodes) {
    let remaining = sources.length;
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      for (const node of nodes) {
        try {
          node.disconnect();
        } catch (e) {
          /* already gone */
        }
      }
    };
    const done = () => {
      remaining -= 1;
      if (remaining <= 0) cleanup();
    };
    if (remaining <= 0) {
      cleanup();
      return;
    }
    for (const src of sources) {
      try {
        src.onended = done;
      } catch (e) {
        remaining -= 1;
      }
    }
    if (remaining <= 0) cleanup();
  }
}
