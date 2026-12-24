// 孤屿·雨夜 / Storm Haven
// First-person storm shelter. Everything is procedural and local.

import './style.css';
import * as THREE from 'three';
import { SCENES, SCENE_ORDER, getScene } from './scenes.js';
import { TimeOfDayController, TOD_MODES } from './time-of-day.js';
import { World } from './world/world.js';
import { StormSky } from './world/sky.js';
import { StormOcean } from './world/ocean.js';
import { StormRain } from './world/rain.js';
import { SeaSpray } from './world/spray.js';
import { StormLightning } from './world/lightning.js';
import { Leviathan } from './world/leviathan.js';
import { Player } from './player.js';
import { PostFX } from './post.js';
import { UI } from './ui.js';
import { StormAudio } from './audio/storm-audio.js';
import {
  DECK,
  PORCH,
  CABIN_LIFT,
  WORLD_DECK_Y,
  HUT,
  UPPER_DECK,
  UPPER_DECK_Y,
  GLASS_CANOPY,
  TIN_CANOPY,
  BURLAP_CANOPY,
  REFUGE_RAFT_COVE,
  BEACH_COVE,
  HEADLAND,
  WINDOWS,
  STOVE_LIGHT,
  surfaceAt,
} from './world/layout.js';
import { clamp, damp, lerp, smoothstep, lookAngles } from './util/math.js';
import { preloadTextures } from './util/textures.js';

const params = new URLSearchParams(location.search);
const initialId = SCENES[params.get('scene')] ? params.get('scene') : 'arrival';
const initialTod = TOD_MODES[params.get('tod')] ? params.get('tod') : null;
const autostart = params.has('autostart');
const forcedPixelRatio = Number.parseFloat(params.get('pr') || '');
const hideUiForCapture = params.get('ui') === '0';

let renderer = null;
let scene = null;
let camera = null;
let world = null;
let sky = null;
let ocean = null;
let rain = null;
let spray = null;
let lightning = null;
let leviathan = null;
let player = null;
let post = null;
let audio = null;
let ui = null;
let flashlight = null;
let flashlightBody = null;
let flashBeam = null;
let flashTarget = null;
const flashForward = new THREE.Vector3();
const flashRight = new THREE.Vector3();
let flashlightOn = false;
let altLookActive = false;

let started = false;
let transitioning = false;
let activeScene = getScene(initialId);
let elapsed = 0;
let sceneToken = 0;
let muted = false;
let audioInitPromise = null;
let lastPromptAt = 0;
let creatureTimer = 28;
let audioStormTimer = 0;
let stepDistance = 0;
let bridgeSample = { on: false, amount: 0, lift: 0, roll: 0 };
let bridgeAmbienceOn = false;
let shelterAudioOn = -1;
let insideAudioAmt = -1;
let caveAudioAmt = -1;
let underDeckAudioAmt = -1;
let raftAudioAmt = -1;
let headlandAudioKey = '';
let canopyAudioAmt = -1;
let overheadAudioKey = '';
let dimMode = false;
let timeOfDay = new TimeOfDayController();
let userChosenTod = initialTod;
let lastTodAnimating = false;
let sleepTimerEnd = 0;
let sleepTimerTotal = 0;
let sleepTimerDone = false;
let lastTimerUiSec = -1;
let carriedStool = null;
let currentSitSpot = null;
let collectedShells = 0;
let displayedPrompt = null;
let frameCount = 0;
let rafId = 0;
let windowFocused = typeof document !== 'undefined' && typeof document.hasFocus === 'function' ? document.hasFocus() : true;
let renderPaused = false;
let bgTimerId = null;
let bgTickCount = 0;
let bgThunderTimer = 14;
const intro = {
  active: false,
  time: 0,
  duration: 11.2,
  posCurve: null,
  lookCurve: null,
  strikes: [false, false],
};
const tmpVec = new THREE.Vector2();
const seatEye = new THREE.Vector3(PORCH.seatEye.x, PORCH.seatEye.y + CABIN_LIFT, PORCH.seatEye.z);
const seaLook = new THREE.Vector3(0.7, 6.3 + CABIN_LIFT, 40);

function raised(arr) {
  return [arr[0], arr[1] + CABIN_LIFT, arr[2]];
}

/**
 * Returns 1 if the listener / personal umbrella is exposed to falling rain,
 * or 0 when sheltered indoors, inside the cave, or beneath any roof/canopy.
 */
function computeRainExposure(x, y, z) {
  // 1) 1st-floor cabin + porch overhang beneath the 2nd-floor terrace deck.
  if (
    y < UPPER_DECK_Y - 0.12 &&
    x > UPPER_DECK.minX - 0.08 &&
    x < UPPER_DECK.maxX + 0.08 &&
    z > UPPER_DECK.minZ - 0.08 &&
    z < UPPER_DECK.maxZ + 0.08
  ) {
    return 0;
  }
  // 2) Big open porch umbrella (1st floor).
  if (
    world?.umbrellaOpen &&
    y < PORCH.umbrella.canopyY + CABIN_LIFT + 0.12 &&
    Math.hypot(x - PORCH.umbrella.x, z - PORCH.umbrella.z) < 2.28
  ) {
    return 0;
  }
  // 3) 2nd-floor Glass Skylight Pavilion.
  if (
    y >= UPPER_DECK_Y - 0.35 &&
    y < GLASS_CANOPY.backY + CABIN_LIFT + 0.1 &&
    x > GLASS_CANOPY.minX - 0.08 &&
    x < GLASS_CANOPY.maxX + 0.08 &&
    z > GLASS_CANOPY.minZ - 0.08 &&
    z < GLASS_CANOPY.maxZ + 0.08
  ) {
    return 0;
  }
  // 4) 2nd-floor Corrugated Tin Roof Pavilion.
  if (
    y >= UPPER_DECK_Y - 0.35 &&
    y < TIN_CANOPY.backY + CABIN_LIFT + 0.1 &&
    x > TIN_CANOPY.minX - 0.08 &&
    x < TIN_CANOPY.maxX + 0.08 &&
    z > TIN_CANOPY.minZ - 0.08 &&
    z < TIN_CANOPY.maxZ + 0.08
  ) {
    return 0;
  }
  // 5) Lower boulder banana-leaf lean-to shelter.
  if (y < 10.75 && x > 15.9 && x < 20.34 && z > -0.06 && z < 5.58) {
    return 0;
  }
  // 6) Mid-level sitting nook shielded beneath the expanded 2nd-floor terrace deck.
  if (y < BURLAP_CANOPY.floorY - 0.15 && x > 16.25 && x < 20.95 && z > 6.02 && z < 11.15) {
    return 0;
  }
  // 6b) 2nd-floor boulder woven burlap canopy.
  if (
    y >= BURLAP_CANOPY.floorY - 0.35 &&
    y < BURLAP_CANOPY.ridgeY + 0.1 &&
    x > BURLAP_CANOPY.minX - 0.1 &&
    x < BURLAP_CANOPY.maxX + 0.1 &&
    z > BURLAP_CANOPY.minZ - 0.1 &&
    z < BURLAP_CANOPY.maxZ + 0.1
  ) {
    return 0;
  }
  // 7) Sealed rock cave inside the boulder.
  if (y < 12.1 && x > 20.5 && x < 23.0 && z > 2.65 && z < 5.95) {
    return 0;
  }
  // 8) Sheltered dry sandy cove directly beneath the stilt cabin's wooden deck planks.
  if (
    y < WORLD_DECK_Y - 0.25 &&
    x > DECK.minX - 0.08 &&
    x < DECK.maxX + 0.08 &&
    z > DECK.minZ - 0.08 &&
    z < DECK.maxZ + 0.08
  ) {
    return 0;
  }
  // 9) Moored fishing raft oilcloth canvas rain canopy.
  if (
    y < REFUGE_RAFT_COVE.raft.ridgeY + 0.1 &&
    x > REFUGE_RAFT_COVE.raft.minX - 0.08 &&
    x < REFUGE_RAFT_COVE.raft.maxX + 0.08 &&
    z > REFUGE_RAFT_COVE.raft.minZ - 0.12 &&
    z < REFUGE_RAFT_COVE.raft.maxZ + 0.12
  ) {
    return 0;
  }
  // 10) Dry fine-sand cove underneath the overhanging banana-leaf refuge rock slab.
  if (y < 5.5 && x > 15.55 && x < 21.0 && z > 4.8 && z < 9.65) {
    return 0;
  }
  // 11) Chapter XI: Expedition rain-fly storm tent directly beneath the lighthouse.
  if (
    y >= HEADLAND.tent.floorY - 0.5 &&
    y < HEADLAND.tent.ridgeY + 0.12 &&
    x > HEADLAND.tent.minX - 0.08 &&
    x < HEADLAND.tent.maxX + 0.08 &&
    z > HEADLAND.tent.minZ - 0.08 &&
    z < HEADLAND.tent.maxZ + 0.08
  ) {
    return 0;
  }
  // 12) Chapter XI: Modern lighthouse interior cylindrical stairwell & glass lantern gallery.
  if (
    y >= HEADLAND.lighthouse.plinthY - 0.4 &&
    y < HEADLAND.lighthouse.galleryY + HEADLAND.lighthouse.lanternHeight + 0.2 &&
    Math.hypot(x - HEADLAND.lighthouse.x, z - HEADLAND.lighthouse.z) < HEADLAND.lighthouse.catwalkInnerR - 0.04
  ) {
    return 0;
  }
  return 1;
}

function scenePose(def) {
  if (def.camera.seatSpot) {
    const eye = new THREE.Vector3(...def.camera.position);
    const look = new THREE.Vector3(...def.camera.look);
    const angles = lookAngles(eye, look);
    return { seatSpot: def.camera.seatSpot, eye, yaw: angles.yaw, pitch: angles.pitch, fov: def.camera.fov };
  }
  if (def.camera.seat) {
    const angles = lookAngles(seatEye, new THREE.Vector3(...raised(def.camera.look)));
    return { seat: true, eye: seatEye, yaw: angles.yaw, pitch: angles.pitch, fov: def.camera.fov };
  }
  const position = raised(def.camera.position);
  const look = raised(def.camera.look);
  const eye = new THREE.Vector3(position[0], position[1], position[2]);
  const angles = lookAngles(eye, new THREE.Vector3(look[0], look[1], look[2]));
  return { seat: false, position, look, yaw: angles.yaw, pitch: angles.pitch, fov: def.camera.fov };
}

function applyPlayerPose(def) {
  const pose = scenePose(def);
  if (pose.seatSpot) {
    const spot = world?.sitSpots?.find((s) => s.id === pose.seatSpot) || null;
    const gY = spot?.groundY ?? BEACH_COVE.floorY;
    const sx = spot?.stand ? spot.stand[0] : BEACH_COVE.chair.x;
    const sz = spot?.stand ? spot.stand[2] : BEACH_COVE.chair.z + 1.05;
    const standPos = new THREE.Vector3(sx, gY + player.standHeight, sz);
    player.setPose({ position: [standPos.x, standPos.y, standPos.z], look: [pose.eye.x, standPos.y, pose.eye.z], fov: pose.fov });
    player.groundY = gY;
    player.sitExternal(pose.eye, pose.yaw, pose.pitch, pose.fov);
    currentSitSpot = spot;
  } else if (pose.seat) {
    currentSitSpot = null;
    player.sitAt(pose.eye, pose.yaw, pose.pitch, pose.fov);
  } else {
    currentSitSpot = null;
    player.setPose({ position: pose.position, look: pose.look, fov: pose.fov });
  }
  syncFov(pose.fov);
  return pose;
}

// ---------------------------------------------------------------------------
// frame
// ---------------------------------------------------------------------------

function frame(now) {
  if (renderPaused) {
    rafId = 0;
    return;
  }
  rafId = requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.0001, (now - frame.last) / 1000));
  frame.last = now;
  elapsed += dt;
  if (!renderer) return;

  const helpOpen = !!ui?.helpOpen;
  const mixerOpen = !!ui?.mixerOpen;
  player.enabled = started && !transitioning && !helpOpen && !mixerOpen && !intro.active;
  if (world?.bridge || world?.skyBridge || world?.headland) {
    const b1 = world.bridge ? world.bridge.sample(player.position.x, player.position.z) : { on: false, amount: 0, fade: 0, lift: 0, roll: 0 };
    const b2 = world.skyBridge
      ? world.skyBridge.sampleBridge(player.position.x, player.position.z)
      : world.headland
        ? world.headland.sampleBridge(player.position.x, player.position.z)
        : { on: false, amount: 0, fade: 0, lift: 0, roll: 0 };
    bridgeSample = b2.on ? b2 : b1;
    // sample.fade is the 0..1 camera weight (peaks on the span); sample.amount is
    // progress along the bridge, used for footsteps/audio.
    player.setBridgeState({ amount: bridgeSample.fade ?? 0, lift: bridgeSample.lift, roll: bridgeSample.roll * 1.35 });
  }
  // Zone-Partitioned Streaming Trigger #1: stepping onto the ascending sky ladder
  // smoothly escalates background streaming to 'climb' pace (still zero-freeze!).
  if (
    started &&
    world &&
    !world.headlandLoaded &&
    player.position.x < -7.0 &&
    player.groundY >= UPPER_DECK_Y - 1.5
  ) {
    if (!world.headlandLoading) {
      world.ensureHeadlandLoaded({ camera, pace: 'climb' }).catch(() => {});
    } else {
      world.setHeadlandPace('climb');
    }
  }
  player.update(dt, { time: elapsed, storm: activeScene.weather.storm });
  if (!player.seated && currentSitSpot) {
    currentSitSpot = null;
  }
  if (player.justLanded) {
    const inside =
      player.groundY < UPPER_DECK_Y - 0.5 &&
      player.position.x > HUT.minX + 0.1 &&
      player.position.x < HUT.maxX - 0.1 &&
      player.position.z < HUT.maxZ - 0.12 &&
      player.position.z > HUT.minZ + 0.1;
    audio?.footstep?.(0.35 + player.landingStrength * 0.35, inside);
    player.addShake(player.landingStrength * 0.06);
  }
  if (intro.active) updateIntro(dt);

  if (started && audio?.ready && player.enabled && !player.seated && !intro.active) {
    const speed = Math.hypot(player.velocity.x, player.velocity.y);
    if (speed > 0.25) {
      stepDistance += speed * dt;
      if (stepDistance >= 0.76) {
        stepDistance = 0;
        const inside =
          player.groundY < UPPER_DECK_Y - 0.5 &&
          player.position.x > HUT.minX + 0.1 &&
          player.position.x < HUT.maxX - 0.1 &&
          player.position.z < HUT.maxZ - 0.12 &&
          player.position.z > HUT.minZ + 0.1;
        if (bridgeSample.on) audio.bridgeCreak?.(0.38 + Math.sin(Math.PI * bridgeSample.amount) * 0.44);
        else audio.footstep?.(0.48, inside);
      }
    } else {
      stepDistance = Math.min(stepDistance, 0.55);
    }
  }

  // Bridge wind/rope ambience only while actually on the span; the leaf-shelter
  // roof tone follows the player onto the rock ledge.
  if (started && audio?.ready) {
    const onBridge = bridgeSample.on && bridgeSample.amount > 0.02 && bridgeSample.amount < 0.98;
    if (onBridge !== bridgeAmbienceOn) {
      bridgeAmbienceOn = onBridge;
      const setBridge = audio.setBridgeAmbience || audio.bridgeWind;
      setBridge?.call(audio, onBridge ? 0.62 : 0);
    }
    const inShelter =
      player.groundY >= 6.4 &&
      player.groundY < 8.8 &&
      player.position.x > 14.7 &&
      player.position.x < 21.5 &&
      player.position.z > 0.2 &&
      player.position.z < 6.6;
    const shelterTarget = inShelter ? 1 : 0;
    if (shelterTarget !== shelterAudioOn) {
      shelterAudioOn = shelterTarget;
      audio.setShelter?.(shelterTarget);
    }

    // The actual listening position, not just the chapter preset. Walking in
    // from the deck must darken the outside gradually; walking under the big
    // umbrella must lean on the canvas without a hard cut.
    const onUpperFloor = player.groundY >= UPPER_DECK_Y - 0.5;
    const onBeachLevel = player.groundY < 4.0;
    const inHutForAudio =
      !onUpperFloor &&
      !onBeachLevel &&
      player.position.x > HUT.minX + 0.08 &&
      player.position.x < HUT.maxX - 0.08 &&
      player.position.z < HUT.maxZ - 0.08;
    const inCaveForAudio =
      player.position.x > 20.55 &&
      player.position.x < 22.9 &&
      player.position.z > 2.7 &&
      player.position.z < 5.85 &&
      Math.abs(player.groundY - (world.refuge?.anchors?.caveCenter?.y ?? 9.35)) < 0.6;
    // Chapter XI: Cliff Lighthouse Headland spatial audio zones (storm tent + fire, lighthouse glass, sheer cliff)
    const onHeadlandZone = player.position.x < -122 && player.groundY > 74;
    const inHeadlandTent =
      onHeadlandZone &&
      player.position.x > HEADLAND.tent.minX - 0.35 &&
      player.position.x < HEADLAND.tent.maxX + 0.35 &&
      player.position.z > HEADLAND.tent.minZ - 0.35 &&
      player.position.z < HEADLAND.tent.maxZ + 0.35 &&
      Math.abs(player.groundY - HEADLAND.tent.floorY) < 1.5;
    const distLh = Math.hypot(player.position.x - HEADLAND.lighthouse.x, player.position.z - HEADLAND.lighthouse.z);
    const inLighthouseInterior =
      onHeadlandZone &&
      player.groundY >= HEADLAND.lighthouse.plinthY - 0.4 &&
      distLh < HEADLAND.lighthouse.catwalkInnerR - 0.04;
    const inLighthouseGallery =
      inLighthouseInterior && player.groundY >= HEADLAND.lighthouse.galleryY - 1.2;
    const distTentFire = Math.hypot(
      player.position.x - HEADLAND.tent.firePos[0],
      player.position.z - HEADLAND.tent.firePos[2]
    );
    const tentFireProx = onHeadlandZone && Math.abs(player.groundY - HEADLAND.tent.floorY) < 3.0
      ? clamp(1 - (distTentFire - 1.8) / 8.5, 0, 1)
      : 0;
    const canopy = onHeadlandZone && world.headland?.sampleForestCanopy
      ? world.headland.sampleForestCanopy(player.position.x, player.position.z, player.groundY)
      : { density: 0, overhead: 0, nearbyCount: 0 };
    const forestAtten = inLighthouseGallery ? 0.24 : inLighthouseInterior ? 0.10 : inHeadlandTent ? 0.56 : 1.0;
    const forestOvAtten = inLighthouseInterior ? 0.0 : inHeadlandTent ? 0.30 : 1.0;
    const forestDensity = clamp(canopy.density * forestAtten, 0, 1.5);
    const forestOverhead = clamp(canopy.overhead * forestOvAtten, 0, 1.0);
    const hlProfile = !onHeadlandZone
      ? { amt: 0, tent: 0, lh: 0, fire: 0, gale: 0, forest: 0, forestOverhead: 0 }
      : inHeadlandTent
        ? { amt: 1, tent: 1, lh: 0, fire: 1.12, gale: 0.52, forest: forestDensity, forestOverhead }
        : inLighthouseGallery
          ? { amt: 1, tent: 0, lh: 1, fire: 0, gale: 0.92, forest: forestDensity, forestOverhead }
          : inLighthouseInterior
            ? { amt: 1, tent: 0, lh: 0.85, fire: 0, gale: 0.45, forest: forestDensity, forestOverhead }
            : { amt: 1, tent: 0, lh: 0, fire: tentFireProx * 0.85, gale: 1.15, forest: forestDensity, forestOverhead };
    const nextHlKey = `${hlProfile.amt}:${hlProfile.tent}:${hlProfile.lh}:${hlProfile.fire.toFixed(1)}:${hlProfile.gale.toFixed(1)}:${(Math.round(hlProfile.forest * 20) / 20).toFixed(2)}:${(Math.round(hlProfile.forestOverhead * 10) / 10).toFixed(1)}`;
    if (nextHlKey !== headlandAudioKey) {
      headlandAudioKey = nextHlKey;
      audio.setHeadland?.(hlProfile.amt, {
        tent: hlProfile.tent,
        lighthouse: hlProfile.lh,
        fire: hlProfile.fire,
        gale: hlProfile.gale,
        forest: hlProfile.forest,
        forestOverhead: hlProfile.forestOverhead,
      });
    }
    const insideTarget = inHutForAudio ? 1 : inCaveForAudio ? 0.62 : inLighthouseInterior ? (inLighthouseGallery ? 0.42 : 0.72) : 0;
    if (Math.abs(insideTarget - insideAudioAmt) > 0.02) {
      insideAudioAmt = insideTarget;
      audio.setInside?.(insideTarget);
    }
    const caveTarget = inCaveForAudio ? 1 : 0;
    if (Math.abs(caveTarget - caveAudioAmt) > 0.02) {
      caveAudioAmt = caveTarget;
      audio.setCave?.(caveTarget);
    }
    // Under-deck sandy cove acoustics: full under the wooden deck planks,
    // easing naturally as you stroll out onto the open wet beach shore, with
    // natural spatial balance between close sea splatter, wood planks & back rock.
    let underDeckTarget = 0;
    if (
      onBeachLevel &&
      player.position.x > DECK.minX - 1.2 &&
      player.position.x < DECK.maxX + 0.8 &&
      player.position.z > -2.6 &&
      player.position.z < 8.8
    ) {
      underDeckTarget =
        player.position.z <= 5.0
          ? 1.0
          : clamp(1.0 - (player.position.z - 5.0) / 3.8, 0.42, 1.0);
    }
    const shoreT = onBeachLevel ? clamp((player.position.z - 0.5) / 5.5, 0, 1) : 0;
    const stairT = onBeachLevel ? clamp((-2.6 - player.position.x) / 2.4, 0, 1) : 0;
    const rockT = onBeachLevel ? clamp((2.2 - player.position.z) / 2.8, 0, 1) : 0;
    if (Math.abs(underDeckTarget - underDeckAudioAmt) > 0.02 || (underDeckTarget > 0.05 && frameCount % 12 === 0)) {
      underDeckAudioAmt = underDeckTarget;
      audio.setUnderDeck?.(underDeckTarget, {
        seaWide: 1.02 + 0.12 * shoreT,
        seaClose: 0.90 + 0.46 * shoreT,
        woodOverhead: (0.98 - 0.30 * shoreT) + 0.30 * stairT,
        eaveDrip: 0.85 + 0.48 * shoreT * (1 - 0.4 * Math.max(0, shoreT - 0.7)),
        rockEcho: 0.45 + 0.75 * rockT,
      });
    }
    // Moored fishing raft & fine-sand reef cove acoustics (canvas + rain-awning tarp + sea rain).
    let raftTarget = 0;
    const onRefugeRaftZone =
      player.groundY < 4.6 &&
      player.position.x > 9.2 &&
      player.position.x < 22.8 &&
      player.position.z > 5.0 &&
      player.position.z < 16.8;
    if (onRefugeRaftZone) {
      raftTarget = player.groundY <= 2.4 ? 1.0 : clamp(1.0 - (player.groundY - 2.4) / 2.2, 0.25, 1.0);
    }
    const onRaftDeck =
      player.seated && (currentSitSpot?.id === 'raftSeaSeat' || currentSitSpot?.id === 'raftCabinSeat')
        ? 1
        : player.position.x < 13.4 && player.groundY < 1.15
          ? 1
          : 0;
    if (Math.abs(raftTarget - raftAudioAmt) > 0.02 || (raftTarget > 0.05 && frameCount % 12 === 0)) {
      raftAudioAmt = raftTarget;
      if (currentSitSpot?.id === 'refugeCoveSeat' || (!onRaftDeck && onRefugeRaftZone)) {
        // Under banana-leaf house beside moored raft: hero canvas rain + overhanging rock cove depth
        audio.setRaft?.(raftTarget, { canvas: 1.48, tarp: 0.96, seaRain: 0.76, closeWater: 0.72, coveEcho: 0.92 });
      } else if (currentSitSpot?.id === 'raftCabinSeat') {
        // Seated inside raft looking back at original stilt cabin: cozy awning + calm bay water rain
        audio.setRaft?.(raftTarget, { canvas: 1.32, tarp: 1.14, seaRain: 0.98, closeWater: 0.94, coveEcho: 0.28 });
      } else {
        // Seated inside raft facing open reefs & stormy sea: overhead canvas/tarp + wide sea rain
        audio.setRaft?.(raftTarget, { canvas: 1.24, tarp: 1.38, seaRain: 1.28, closeWater: 1.22, coveEcho: 0.18 });
      }
    }
    const bigCanopy =
      !onUpperFloor &&
      !onBeachLevel &&
      world.umbrellaOpen &&
      player.distanceTo(PORCH.umbrella.x, PORCH.umbrella.z) < 2.15;
    const canopyTarget = bigCanopy ? 1 : 0;
    if (Math.abs(canopyTarget - canopyAudioAmt) > 0.02) {
      canopyAudioAmt = canopyTarget;
      audio.setUnderCanopy?.(canopyTarget);
    }

    // Gate handheld personal umbrella rain audio strictly on real rain exposure
    // (silent when indoors, in cave, or under any canopy/roof).
    const rainExposed = computeRainExposure(player.position.x, player.groundY, player.position.z);
    audio.setPersonalUmbrellaExposure?.(rainExposed);

    // Overhead shelter material: 2nd-floor Glass Roof / Corrugated Tin Roof,
    // or boulder leaf roof / mid awning.
    const underGlassRoof =
      onUpperFloor &&
      player.position.x > GLASS_CANOPY.minX - 0.06 &&
      player.position.x < GLASS_CANOPY.maxX + 0.06 &&
      player.position.z > GLASS_CANOPY.minZ - 0.06 &&
      player.position.z < GLASS_CANOPY.maxZ + 0.06;
    const underTinRoof =
      onUpperFloor &&
      player.position.x > TIN_CANOPY.minX - 0.06 &&
      player.position.x < TIN_CANOPY.maxX + 0.06 &&
      player.position.z > TIN_CANOPY.minZ - 0.06 &&
      player.position.z < TIN_CANOPY.maxZ + 0.06;
    const underLowerLeaves =
      player.position.x > 16.0 &&
      player.position.x < 20.3 &&
      player.position.z > 0.2 &&
      player.position.z < 5.85 &&
      player.groundY < 8.4;
    const underBurlapCanopy =
      player.groundY >= BURLAP_CANOPY.floorY - 0.45 &&
      player.position.x > BURLAP_CANOPY.minX - 0.15 &&
      player.position.x < BURLAP_CANOPY.maxX + 0.15 &&
      player.position.z > BURLAP_CANOPY.minZ - 0.15 &&
      player.position.z < BURLAP_CANOPY.maxZ + 0.15;
    const onBurlapSeat =
      player.seated && (currentSitSpot?.id === 'burlapCabinSeat' || currentSitSpot?.id === 'burlapSeaSeat');
    const underMidAwning =
      player.position.x > 18.6 &&
      player.position.x < 21.3 &&
      player.position.z > 5.9 &&
      player.position.z < 8.05 &&
      Math.abs(player.groundY - (world.refuge?.anchors?.midCenter?.y ?? 9.35)) < 0.6;
    const overheadKey = player.seated && currentSitSpot?.id === 'caveSeat'
      ? 'none'
      : inHeadlandTent
        ? 'tarp:1'
        : inLighthouseGallery
          ? 'glass:1'
          : onBurlapSeat || underBurlapCanopy
            ? 'burlap:1'
            : (player.seated && currentSitSpot?.id === 'glassSeat') || underGlassRoof
              ? 'glass:1'
              : (player.seated && currentSitSpot?.id === 'tinSeat') || underTinRoof
                ? 'tin:1'
                : underLowerLeaves
                  ? 'leaf:1'
                  : underMidAwning
                    ? 'leaf:0.72'
                    : 'none';
    if (overheadKey !== overheadAudioKey) {
      overheadAudioKey = overheadKey;
      const [type, amount] = overheadKey.split(':');
      audio.setOverhead?.({ type, amount: type === 'none' ? 0 : Number(amount) });
    }
  }

  const auto = started && !transitioning && !helpOpen && !intro.active && activeScene.weather.autoLightning;
  const flash = clamp(lightning.update(dt, { auto }) * 0.76, 0, 1);

  const gust = 0.84 + Math.sin(elapsed * 0.21) * 0.11 + Math.sin(elapsed * 0.57 + 2.1) * 0.06;
  const wind = clamp(activeScene.weather.wind * gust, 0.05, 1.2);
  const rainAmount = clamp(activeScene.weather.rain * (0.94 + Math.sin(elapsed * 0.33 + 1.2) * 0.07), 0.02, 1);
  player.setWind(wind);

  if (world?.personalUmbrella) {
    world.personalUmbrella.update(dt, { camera, yaw: player.yaw, wind });
  }
  updateCarriedStool();
  // The carried umbrella's dry pocket follows the camera. The rain module owns
  // the actual soft shield; calling this every frame is cheap (uniform write).
  rain.setPersonalCanopy?.(
    camera.position.x,
    camera.position.y + 1.54,
    camera.position.z,
    1.12,
    !!(world?.personalUmbrellaOpen && world.personalUmbrella?.amount > 0.35)
  );
  if (post && activeScene) {
    let lensScale = 1;
    if (player.seated) lensScale = currentSitSpot?.id === 'caveSeat' ? 0.08 : 0.28;
    if (world?.personalUmbrellaOpen) lensScale = Math.min(lensScale, 0.16);
    post.setLensRain(activeScene.post.lensRain * lensScale);
  }

  if (flashlight && flashTarget) {
    camera.getWorldDirection(flashForward);
    flashRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    flashlight.position
      .copy(camera.position)
      .addScaledVector(flashForward, 0.32)
      .addScaledVector(flashRight, 0.2);
    flashlight.position.y -= 0.2;
    flashTarget.position.copy(camera.position).addScaledVector(flashForward, 14);
    flashTarget.position.y -= 0.28;
    flashTarget.updateMatrixWorld();
  }

  if (camera.position.x < -118 && camera.position.y > 70 && world?.lampAnchors?.tentFire) {
    if (camera.position.y > 106) {
      rain.setLampPosition(world.lampAnchors.lighthouseTop);
      rain.setSecondaryLampPosition?.(world.lampAnchors.tentFire);
    } else {
      rain.setLampPosition(world.lampAnchors.tentFire);
      rain.setSecondaryLampPosition?.(world.lampAnchors.tentLamp);
    }
  } else if (camera.position.x > 10.2 && camera.position.y < 5.4 && world?.lampAnchors?.raft) {
    rain.setLampPosition(world.lampAnchors.raft);
    rain.setSecondaryLampPosition?.(world.lampAnchors.refugeShore);
  } else if (camera.position.y < 5.4 && world?.lampAnchors?.coveEave) {
    rain.setLampPosition(world.lampAnchors.coveEave);
    rain.setSecondaryLampPosition?.(world.lampAnchors.cove);
  } else if (camera.position.x > 14.0 && camera.position.y > 10.6 && world?.lampAnchors?.burlap) {
    rain.setLampPosition(world.lampAnchors.burlap);
    rain.setSecondaryLampPosition?.(world.lampAnchors.burlapCanopy);
  } else if (world?.lampAnchors?.porch) {
    rain.setLampPosition(world.lampAnchors.porch);
    rain.setSecondaryLampPosition?.(world.lampAnchors.eave);
  }
  const todState = timeOfDay.update(dt, {
    scene,
    renderer,
    sky,
    ocean,
    rain,
    world,
    post,
    lightning,
    activeScene,
  });
  if (todState.animating || lastTodAnimating) {
    lastTodAnimating = todState.animating;
    ui?.setTimeOfDay?.(timeOfDay.mode, todState);
  }
  sky.update(dt, elapsed, camera, flash);
  ocean.update(dt, camera, flash, rainAmount);
  world.update(dt, {
    camera,
    flash,
    wind,
    rain: rainAmount,
    scenePreset: activeScene,
    sitting: player.seated,
    active: started,
    ocean,
  });

  // Sync the curved boat canopy's rain shield & viewer eye/cradle sway smoothly with lightweight buoyancy!
  const raftMotion = world.getRaftMotion?.() || { deltaY: world.getRaftDeltaY?.() || 0, roll: 0, pitch: 0 };
  rain.setRaftHeightOffset?.(raftMotion.deltaY);
  const ridingRaft =
    (player.seated && (currentSitSpot?.id === 'raftSeaSeat' || currentSitSpot?.id === 'raftCabinSeat')) ||
    (!player.seated &&
      player.groundY < 1.15 &&
      player.position.x >= REFUGE_RAFT_COVE.raft.minX &&
      player.position.x <= REFUGE_RAFT_COVE.raft.maxX &&
      player.position.z >= REFUGE_RAFT_COVE.raft.minZ &&
      player.position.z <= REFUGE_RAFT_COVE.raft.maxZ);
  if (ridingRaft) {
    // Include subtle deck heave at the player's local offset from the boat pivot + soothing cradle roll/pitch!
    const lx = player.position.x - REFUGE_RAFT_COVE.raft.x;
    const lz = player.position.z - REFUGE_RAFT_COVE.raft.z;
    const localHeave = raftMotion.deltaY + lz * raftMotion.pitch - lx * raftMotion.roll;
    player.setRaftMotion?.({
      lift: localHeave,
      roll: raftMotion.roll * 0.72,
      pitch: raftMotion.pitch * 0.62,
    });
  } else {
    player.setRaftMotion?.({ lift: 0, roll: 0, pitch: 0 });
  }

  rain.update(dt, { camera, wind, rain: rainAmount, flash });
  rain.setPointScale(rainPointScale());
  spray.update(dt, {
    camera,
    flash,
    storm: activeScene.weather.storm,
    pointScale: rainPointScale(),
  });
  leviathan.update(dt, { flash, camera });

  if (started && audio?.ready) {
    creatureTimer -= dt;
    if (creatureTimer <= 0) {
      // The creature is now a vague submerged shape; no sub-bass call. The old
      // low boom was masking the rain and being mistaken for the rain dropping
      // out. Keep the silence: the deep sea should not announce itself.
      creatureTimer = activeScene.id === 'abyss' ? 40 + Math.random() * 20 : 60 + Math.random() * 40;
    }
    audioStormTimer -= dt;
    if (audioStormTimer <= 0) {
      audioStormTimer = 1.1;
      audio.setStorm({
        storm: clamp(activeScene.weather.storm * (0.94 + (gust - 0.84) * 0.5), 0.04, 1),
        rain: rainAmount,
        wind,
        sea: clamp((activeScene.audio.sea ?? 0.8) * (0.9 + (gust - 0.84) * 0.5), 0.05, 1),
      });
    }
    const fireX = activeScene.id === 'refuge' ? 18.0 : STOVE_LIGHT.x;
    const fireZ = activeScene.id === 'refuge' ? 4.55 : STOVE_LIGHT.z;
    const fireDist = Math.hypot(player.position.x - fireX, player.position.z - fireZ);
    const fireProximity = clamp(1 - Math.max(0, fireDist - 0.9) / 4.4, 0.02, 1);
    audio.setFireProximity?.(fireProximity);
  }

  updateSleepTimer(now);

  post.setFlash(flash);
  post.render(dt);

  if (started) updatePrompt(now);
  frameCount++;
}
frame.last = performance.now();

function updateSleepTimer(now) {
  // Sleep timer countdown & ultra-gentle final 60-second audio + screen fade.
  if (sleepTimerEnd <= 0) return;
  const rem = Math.max(0, (sleepTimerEnd - now) / 1000);
  const secBucket = Math.ceil(rem);
  if (secBucket !== lastTimerUiSec) {
    lastTimerUiSec = secBucket;
    ui?.updateSleepTimer?.(rem, rem > 0);
  }
  if (rem <= 0 && !sleepTimerDone) {
    sleepTimerDone = true;
    sleepTimerEnd = 0;
    audio?.setSleepFade?.(0);
    post?.setSleepDim?.(0.05);
    ui?.toast('晚安。雨声已缓缓归于静谧。', 3600);
  } else if (rem > 0) {
    const fadeWindow = Math.min(60, sleepTimerTotal * 0.25);
    const fade01 = rem < fadeWindow ? clamp(rem / Math.max(1, fadeWindow), 0, 1) : 1;
    const smoothFade = fade01 * fade01 * (3 - 2 * fade01);
    audio?.setSleepFade?.(smoothFade);
    const baseDim = dimMode ? 0.22 : 1.0;
    post?.setSleepDim?.(lerp(0.05, baseDim, smoothFade));
  }
}

function backgroundAudioTick() {
  if (!renderPaused) return;
  const now = performance.now();
  updateSleepTimer(now);
  if (!started || !audio?.ready) return;

  bgTickCount++;
  // Gently keep wind/rain breathing in background audio-only mode every ~3 s
  if (bgTickCount % 3 === 0) {
    const t = now * 0.001;
    const gust = 0.86 + 0.14 * Math.sin(t * 0.27) + 0.08 * Math.sin(t * 0.63 + 1.1);
    const w = activeScene.weather;
    audio.setStorm({
      storm: clamp(w.storm * (0.94 + (gust - 0.84) * 0.5), 0.04, 1),
      rain: clamp(w.rain * (0.92 + 0.12 * gust), 0.05, 1),
      wind: clamp(w.wind * gust, 0.05, 1),
      sea: clamp((activeScene.audio.sea ?? 0.8) * (0.9 + (gust - 0.84) * 0.5), 0.05, 1),
    });
  }

  // Keep soft distant thunder rolling in background when enabled in the scene
  if (activeScene.weather.autoLightning) {
    bgThunderTimer -= 1;
    if (bgThunderTimer <= 0) {
      const freq = Math.max(0.08, activeScene.weather.lightningFreq || 0.4);
      bgThunderTimer = (10 + Math.random() * 14) / freq;
      const strength = (0.38 + Math.random() * 0.45) * 0.5;
      audio.thunder(strength, 0.9 + Math.random() * 1.4, (Math.random() - 0.5) * 1.2);
    }
  }
}

function syncRenderPowerState() {
  // Pause 3D WebGL rendering completely whenever the user leaves this window
  // (tab hidden, minimized, screen locked, or switched to another app) while
  // keeping Web Audio + sleep timer running for low-power white-noise listening.
  const shouldPause = started && (document.hidden || (!autostart && !windowFocused));
  if (shouldPause === renderPaused) return;
  renderPaused = shouldPause;

  const pill = document.getElementById('bg-sleep-pill');
  if (renderPaused) {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    player?.keys.clear();
    if (!bgTimerId) bgTimerId = setInterval(backgroundAudioTick, 1000);
    pill?.classList.add('is-visible');
    document.body.dataset.renderPaused = '1';
  } else {
    if (bgTimerId) {
      clearInterval(bgTimerId);
      bgTimerId = null;
    }
    pill?.classList.remove('is-visible');
    document.body.dataset.renderPaused = '0';
    frame.last = performance.now();
    if (!rafId && renderer) rafId = requestAnimationFrame(frame);
  }
}

// ---------------------------------------------------------------------------
// scenes
// ---------------------------------------------------------------------------

function applyScene(def, { silent = true } = {}) {
  activeScene = def;
  const w = def.weather;
  sceneToken++;
  const token = sceneToken;

  // Fog / clear colour.
  scene.fog.color.set(def.fogColor);
  scene.fog.density = w.fogDensity;
  renderer.setClearColor(def.fogColor, 1);

  // Sky + sea.
  sky.setPalette({ ...def.sky, storm: w.storm });
  ocean.setPalette({
    ...def.ocean,
    fog: def.fogColor,
    fogDensity: w.fogDensity,
    storm: w.storm,
    biolum: def.ocean.biolum,
  });
  ocean.targetStorm = w.storm;
  rain.setPalette({ ...def.rain, rain: w.rain });
  rain.targetRain = w.rain;
  if (def.id === 'raft' && world.lampAnchors.raft) {
    rain.setLampPosition(world.lampAnchors.raft);
    rain.setSecondaryLampPosition?.(world.lampAnchors.refugeShore);
  } else if (def.id === 'underdeck' && world.lampAnchors.coveEave) {
    rain.setLampPosition(world.lampAnchors.coveEave);
    rain.setSecondaryLampPosition?.(world.lampAnchors.cove);
  } else if (def.id === 'burlap' && world.lampAnchors.burlap) {
    rain.setLampPosition(world.lampAnchors.burlap);
    rain.setSecondaryLampPosition?.(world.lampAnchors.burlapCanopy);
  } else {
    rain.setLampPosition(world.lampAnchors.porch);
    rain.setSecondaryLampPosition?.(world.lampAnchors.eave);
  }

  lightning.setFrequency(w.lightningFreq);
  lightning.setAuto(w.autoLightning);

  leviathan.setMode(def.leviathan);

  post.setConfig(def.post);
  post.setLensRain(player?.seated ? def.post.lensRain * 0.32 : def.post.lensRain);

  world.setLamp(true);
  world.setScenePreset(def);
  world.porch.puddleUniforms.uLampPos.value.copy(world.lampAnchors.porch);
  world.hut.windows.uniforms.uRain.value = def.windows.rain;
  world.hut.windows.uniforms.uDay.value = def.windows.day;

  // Apply active Time-of-Day atmosphere (Chapter V defaults to daylight storm;
  // other chapters preserve the user's chosen night / dusk / day mood seamlessly!)
  const targetTod = def.id === 'dawn' ? 'day' : (userChosenTod || 'night');
  timeOfDay.setMode(targetTod, { instant: true });
  timeOfDay.update(0, { scene, renderer, sky, ocean, rain, world, post, lightning, activeScene: def });
  ui?.setTimeOfDay?.(timeOfDay.mode, { animating: false, progress: 1, clockText: timeOfDay.clockText });

  // Pose.
  applyPlayerPose(def);
  player.setWind(w.wind);
  player.addShake(0.02);

  underDeckAudioAmt = -1;
  raftAudioAmt = -1;
  headlandAudioKey = '';
  overheadAudioKey = '';
  if (audio) {
    audio.setScene(def.audio);
    audio.setUnderDeck?.(def.id === 'underdeck' ? 1 : 0);
    audio.setRaft?.(def.id === 'raft' ? 1 : 0);
    audio.setHeadland?.(def.id === 'headland' ? 1 : 0, { tent: 1, lighthouse: 0, fire: 1.12, gale: 0.52 });
    if (def.id === 'burlap') {
      overheadAudioKey = 'burlap:1';
      audio.setOverhead?.({ type: 'burlap', amount: 1 });
    } else {
      audio.setOverhead?.({ type: 'none', amount: 0 });
    }
  }
  if (audio?.ready) {
    syncWindowAudio();
    syncUmbrellaAudio();
  }
  ui.updateScene(def);
  if (!silent) ui.showTitle(def);
  if (started) scheduleSceneEvents(def, token);
}

function syncFov(fov) {
  if (!player || !camera) return;
  player.fov = fov;
  player.targetFov = fov;
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

function scheduleSceneEvents(def, token) {
  const guard = (fn, ms) => {
    setTimeout(() => {
      if (token !== sceneToken || !started || transitioning) return;
      fn();
    }, ms);
  };
  if (def.id === 'abyss') {
    guard(() => {
      lightning.strike(1, { distance: 0.55, pan: 0.25, bolt: true });
      player.addShake(0.48);
    }, 3000);
    guard(() => {
      lightning.strike(0.72, { distance: 0.45, pan: -0.2, bolt: false });
      player.addShake(0.22);
    }, 10800);
  } else if (def.id === 'umbrella') {
    guard(() => lightning.strike(0.74, { distance: 0.72, pan: 0.15 }), 4400);
  } else if (def.id === 'arrival') {
    guard(() => lightning.strike(0.62, { distance: 0.85, pan: -0.24 }), 5200);
  }
}

// ---------------------------------------------------------------------------
// opening cinematic: a slow approach from the black water to the lit porch
// ---------------------------------------------------------------------------

function introEnabled() {
  if (params.get('nointro') === '1') return false;
  if (autostart) return false;
  try {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  } catch (_) {
    /* ignore */
  }
  return true;
}

function beginIntro(force = false) {
  if (!force && !introEnabled()) return false;
  if (intro.active) return true;
  if (activeScene.id !== 'arrival') return false;
  const pose = scenePose(activeScene);
  const endPos = new THREE.Vector3(...(pose.position || [0, 0, 0]));
  const endLook = new THREE.Vector3(...raised(activeScene.camera.look));

  const posPoints = [
    new THREE.Vector3(-19.5, 3.4, 26),
    new THREE.Vector3(-17.2, 4.5, 20.5),
    new THREE.Vector3(-10.5, 7.5, 13.2),
    new THREE.Vector3(-4.3, 9.05, 6.3),
    endPos,
  ];
  const lookPoints = [
    new THREE.Vector3(0, 10.9, 0),
    new THREE.Vector3(0, 10.6, 0),
    new THREE.Vector3(0, 9.85, 0.4),
    new THREE.Vector3(0.9, 9.15, 3.4),
    endLook,
  ];
  intro.posCurve = new THREE.CatmullRomCurve3(posPoints, false, 'centripetal', 0.5);
  intro.lookCurve = new THREE.CatmullRomCurve3(lookPoints, false, 'centripetal', 0.5);
  intro.active = true;
  intro.time = 0;
  intro.duration = 10.4;
  intro.strikes = [false, false];

  player.enabled = false;
  ui.hideTitle();
  ui.hideHudForIntro();
  ui.showIntroHint();
  post.setLensRain(activeScene.post.lensRain * 0.55);
  camera.fov = 54;
  camera.updateProjectionMatrix();
  camera.position.copy(intro.posCurve.getPoint(0));
  camera.lookAt(intro.lookCurve.getPoint(0));
  return true;
}

function updateIntro(dt) {
  if (!intro.active) return;
  intro.time += dt;
  const raw = clamp(intro.time / intro.duration, 0, 1);
  const t = raw * raw * (3 - 2 * raw);
  const pos = intro.posCurve.getPoint(t);
  const look = intro.lookCurve.getPoint(t);

  const drift = Math.sin(elapsed * 0.75) * 0.02 + Math.sin(elapsed * 2.1) * 0.006;
  const gust = Math.sin(elapsed * 0.46 + 1.4) * 0.02;
  camera.position.set(pos.x + drift, pos.y + gust, pos.z);
  camera.lookAt(look.x, look.y + Math.sin(elapsed * 0.61) * 0.03, look.z);

  const fov = lerp(54, activeScene.camera.fov, smoothstep(0.35, 0.95, raw));
  if (Math.abs(camera.fov - fov) > 0.01) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  if (!intro.strikes[0] && intro.time > 2.7) {
    intro.strikes[0] = true;
    lightning.strike(0.98, { distance: 0.5, pan: -0.18, bolt: true });
  }
  if (!intro.strikes[1] && intro.time > 6.3) {
    intro.strikes[1] = true;
    lightning.strike(0.72, { distance: 0.62, pan: 0.2, bolt: true });
  }
  if (raw >= 1) finishIntro(true);
}

function finishIntro(soft = false) {
  if (!intro.active) return;
  intro.active = false;
  ui.hideIntroHint();
  ui.showHudForIntroEnd();
  applyPlayerPose(activeScene);
  player.enabled = started && !transitioning && !ui.helpOpen;
  player.addShake(soft ? 0.015 : 0.07);
  post.setLensRain(activeScene.post.lensRain);
  ui.showTitle(activeScene, 5200);
  scheduleSceneEvents(activeScene, sceneToken);
  displayedPrompt = null;
  setTimeout(() => {
    if (!player.pointerLocked && !document.pointerLockElement) {
      ui.toast('点击画面捕捉目光 · 按住左键拖拽也可环顾', 3400);
    }
  }, 900);
  setTimeout(() => {
    if (activeScene.id === 'arrival' && !player.seated) {
      ui.toast('廊的尽头有一把椅子 · 走近后按 E 坐下', 3800);
    }
  }, 3300);
}



function changeScene(id) {
  if (!started || transitioning) return;
  const def = getScene(id);
  if (def.id === activeScene.id) return;
  if (ui.helpOpen) ui.closeHelp();
  transitioning = true;
  ui.hideTitle();
  const needsHeadlandLoad = def.id === 'headland' && world && !world.headlandLoaded;
  const fadeEl = document.getElementById('fade');
  const veilEl = document.getElementById('zone-veil');
  const veilStatus = document.getElementById('zone-veil-status');

  if (needsHeadlandLoad && veilEl) {
    // Artistic AAA Storm-Mist Interlude Veil: living CSS mist + rain streaks keep gliding
    // on the compositor thread so the transition feels atmospheric and alive, NEVER frozen!
    if (veilStatus) veilStatus.textContent = '远处百米峭壁与灯塔光束正在雨幕中浮现…';
    veilEl.classList.add('is-on');
  } else {
    fadeEl.style.transition = 'opacity 560ms ease-in';
    fadeEl.classList.add('is-on');
  }

  setTimeout(async () => {
    if (needsHeadlandLoad) {
      const prevPaused = renderPaused;
      renderPaused = true;
      try {
        await world.ensureHeadlandLoaded({
          camera,
          pace: 'urgent',
          onStatus: (msg) => {
            if (veilStatus) veilStatus.textContent = `${msg}…`;
          },
        });
      } catch (_) {
        /* non-fatal */
      } finally {
        renderPaused = prevPaused;
        if (!renderPaused && !rafId) {
          frame.last = performance.now();
          rafId = requestAnimationFrame(frame);
        }
      }
    }
    applyScene(def, { silent: false });
    player.enabled = true;
    const out = () => {
      if (needsHeadlandLoad && veilEl) {
        veilEl.classList.remove('is-on');
      } else {
        fadeEl.style.transition = 'opacity 900ms ease-out';
        fadeEl.classList.remove('is-on');
      }
      setTimeout(() => {
        transitioning = false;
      }, 650);
    };
    setTimeout(out, needsHeadlandLoad ? 320 : 260);
  }, needsHeadlandLoad ? 560 : 620);
}

// ---------------------------------------------------------------------------
// interaction
// ---------------------------------------------------------------------------

function nearChair() {
  return player && player.groundY > 5.0 && player.groundY < UPPER_DECK_Y - 0.5 && player.distanceTo(PORCH.chair.x, PORCH.chair.z) < 1.72;
}

function nearUmbrella() {
  return player && player.groundY > 5.0 && player.groundY < UPPER_DECK_Y - 0.5 && player.distanceTo(PORCH.umbrella.x, PORCH.umbrella.z) < 3.25;
}

function syncUmbrellaAudio() {
  if (!audio?.ready || !world) return;
  audio.setUmbrellaOpen?.(world.umbrellaOpen);
  audio.setPersonalUmbrella?.(world.personalUmbrellaOpen);
}

function toggleUmbrella() {
  if (!started || !world || !nearUmbrella()) return;
  const open = world.toggleUmbrella();
  rain?.setUmbrellaOpen?.(open);
  syncUmbrellaAudio();
  if (audio?.ready) {
    const shift = audio.umbrellaShift || audio.umbrellaToggle;
    shift?.call(audio, open);
  }
  player.addShake(open ? 0.02 : 0.012);
  ui.toast(open ? '伞撑开了。雨被挡在帆布上面。' : '伞收了。雨落在肩上。', 2200);
  displayedPrompt = null;
}

function togglePersonalUmbrella() {
  if (!started || !world) return;
  const open = world.togglePersonalUmbrella();
  const exposed = computeRainExposure(player.position.x, player.groundY, player.position.z);
  audio?.setPersonalUmbrellaExposure?.(exposed);
  audio?.setPersonalUmbrella?.(open);
  if (audio?.ready) {
    audio.personalUmbrellaShift?.(open);
  }
  player.addShake(open ? 0.014 : 0.01);
  if (open) {
    ui.toast(
      exposed > 0.5
        ? '随身小伞撑开了。雨点轻轻敲在伞面上。'
        : '随身小伞撑开了（屋檐下淋不到雨，走到露天甲板或二楼空地可听雨打伞面）。',
      2200
    );
  } else {
    ui.toast('小伞收进怀里。', 1800);
  }
  displayedPrompt = null;
}

// --- refuge props and extra seats ------------------------------------------------

function propLevelOk(group) {
  return group && Math.abs(player.groundY - group.position.y) < 1.25;
}

function nearSitSpot() {
  if (!world?.sitSpots) return null;
  for (const s of world.sitSpots) {
    if (Math.abs(player.groundY - s.groundY) > 0.9) continue;
    if (player.distanceTo(s.x, s.z) < 1.35) return s;
  }
  return null;
}

function nearStool() {
  if (!world?.movableStools || carriedStool) return null;
  for (const g of world.movableStools) {
    if (!g.visible || !propLevelOk(g)) continue;
    if (player.distanceTo(g.position.x, g.position.z) < 1.2) return g;
  }
  return null;
}

function nearLooseProp() {
  if (!world?.refugeProps) return null;
  const p = world.refugeProps;
  const candidates = [
    { id: 'topLantern', g: p.topLantern, label: '提灯', dist: 1.25 },
    { id: 'midBasket', g: p.midBasket, label: '篮子', dist: 1.25 },
    { id: 'topBasket', g: p.topBasket, label: '篮子', dist: 1.25 },
    { id: 'caveBasket', g: p.caveBasket, label: '篮子', dist: 1.25 },
    { id: 'chime', g: p.chime, label: '贝壳风铃', dist: 1.4, float: true },
    { id: 'shellMid', g: p.shellMid, label: '贝壳', dist: 1.05 },
    { id: 'shellTop', g: p.shellTop, label: '贝壳', dist: 1.05 },
  ];
  for (const c of candidates) {
    if (!c.g || !c.g.visible) continue;
    if (!c.float && !propLevelOk(c.g)) continue;
    if (player.distanceTo(c.g.position.x, c.g.position.z) < c.dist) return c;
  }
  return null;
}

function pickUpStool(group) {
  carriedStool = group;
  group.visible = true;
  group.scale.setScalar(0.9);
  ui.toast('搬起木凳。按 E 在脚边放下。', 1800);
  displayedPrompt = null;
}

function placeCarriedStool() {
  if (!carriedStool) return;
  const fx = -Math.sin(player.yaw);
  const fz = -Math.cos(player.yaw);
  const x = player.position.x + fx * 0.9;
  const z = player.position.z + fz * 0.9;
  const surf = surfaceAt(x, z, player.groundY);
  if (!surf || Math.abs(surf.y - player.groundY) > 0.8) {
    ui.toast('这里放不下。再往里走一点。', 1600);
    return;
  }
  const g = carriedStool;
  g.position.set(x, surf.y, z);
  g.rotation.set(0, player.yaw + 0.4, 0);
  g.scale.setScalar(1);
  g.visible = true;
  carriedStool = null;
  audio?.woodCreak?.();
  ui.toast('木凳放下了。', 1300);
  displayedPrompt = null;
}

function updateCarriedStool() {
  if (!carriedStool) return;
  const fx = -Math.sin(player.yaw);
  const fz = -Math.cos(player.yaw);
  const rx = Math.cos(player.yaw);
  const rz = -Math.sin(player.yaw);
  carriedStool.visible = true;
  carriedStool.position.set(
    camera.position.x + fx * 0.48 + rx * 0.38,
    camera.position.y - 0.58,
    camera.position.z + fz * 0.48 + rz * 0.38
  );
  carriedStool.rotation.set(0.1, player.yaw - 0.3, 0.08);
  carriedStool.scale.setScalar(0.9);
}

function sitAtRefuge(spot) {
  if (player.seated) return;
  const angles = lookAngles(spot.eye, spot.look);
  const seatFov = spot.fov || 70;
  player.sitExternal(spot.eye, angles.yaw, angles.pitch, seatFov);
  currentSitSpot = spot;
  syncFov(seatFov);
  const isPavilion = spot.id === 'glassSeat' || spot.id === 'tinSeat';
  const isUnderDeck = spot.id === 'underDeckSeat';
  const isBurlap = spot.id === 'burlapCabinSeat' || spot.id === 'burlapSeaSeat';
  const isRaftCove = spot.id === 'refugeCoveSeat' || spot.id === 'raftSeaSeat' || spot.id === 'raftCabinSeat';
  post.setLensRain(
    activeScene.post.lensRain * (spot.id === 'caveSeat' || isUnderDeck || isBurlap || isRaftCove ? 0.08 : isPavilion ? 0.14 : 0.2)
  );
  player.addShake(0.008);
  if (audio?.ready) {
    audio.woodCreak?.();
    audio.setScene({
      ...activeScene.audio,
      inside: spot.id === 'caveSeat' ? 0.62 : isUnderDeck || isBurlap || isRaftCove ? 0.0 : isPavilion ? 0.08 : 0.16,
      roof: spot.id === 'caveSeat' ? 0.18 : isUnderDeck || isBurlap || isRaftCove ? 0.0 : isPavilion ? 0.05 : 0.45,
      umbrella: isPavilion || isUnderDeck || isBurlap || isRaftCove ? 0.0 : Math.max(0.1, activeScene.audio.umbrella || 0),
      sea: isBurlap ? 0.32 : isRaftCove ? 0.62 : activeScene.audio.sea,
    });
    if (spot.id === 'glassSeat') {
      overheadAudioKey = 'glass:1';
      audio.setOverhead?.({ type: 'glass', amount: 1 });
      audio.setPersonalUmbrellaExposure?.(0);
    } else if (spot.id === 'tinSeat') {
      overheadAudioKey = 'tin:1';
      audio.setOverhead?.({ type: 'tin', amount: 1 });
      audio.setPersonalUmbrellaExposure?.(0);
    } else if (isBurlap) {
      overheadAudioKey = 'burlap:1';
      audio.setOverhead?.({ type: 'burlap', amount: 1 });
      audio.setPersonalUmbrellaExposure?.(0);
    } else if (isRaftCove) {
      raftAudioAmt = 1;
      const prof =
        spot.id === 'refugeCoveSeat'
          ? { canvas: 1.48, tarp: 0.96, seaRain: 0.76, closeWater: 0.72, coveEcho: 0.92 }
          : spot.id === 'raftCabinSeat'
            ? { canvas: 1.32, tarp: 1.14, seaRain: 0.98, closeWater: 0.94, coveEcho: 0.28 }
            : { canvas: 1.24, tarp: 1.38, seaRain: 1.28, closeWater: 1.22, coveEcho: 0.18 };
      audio.setRaft?.(1, prof);
      audio.setPersonalUmbrellaExposure?.(0);
    } else if (isUnderDeck) {
      underDeckAudioAmt = 1;
      audio.setUnderDeck?.(1);
      audio.setPersonalUmbrellaExposure?.(0);
    }
    syncWindowAudio();
    syncUmbrellaAudio();
  }
  ui.toast(spot.toast, 2600);
  stepDistance = 0;
  displayedPrompt = null;
}

function useLooseProp(c) {
  if (!c?.g) return;
  if (c.id === 'topLantern') {
    const on = !(world.topLanternLight && world.topLanternLight.intensity > 0.01);
    if (world.topLanternLight) world.topLanternLight.intensity = on ? 2.4 : 0;
    const flame = c.g.userData?.flame;
    const halo = c.g.userData?.halo;
    if (flame) flame.visible = on;
    if (halo) halo.visible = on;
    audio?.lampSwitch?.(on);
    ui.toast(on ? '提灯亮了。一小团火在风里。' : '提灯灭了。', 1600);
  } else if (c.id.includes('Basket')) {
    c.g.userData.searched = true;
    const finds = [
      '篮底有干海藻、两枚小贝壳和一段旧绳。',
      '篮子是用棕榈叶编的，里面有半块干鱼。',
      '翻出一枚磨圆的玻璃珠，像很久以前的东西。',
    ];
    ui.toast(finds[Math.floor(Math.random() * finds.length)], 2400);
  } else if (c.id === 'chime') {
    if (audio?.ready) audio?._shellChime?.();
    player.addShake(0.01);
    ui.toast('贝壳和竹片碰了一下，声音被风带走。', 1800);
  } else if (c.id.startsWith('shell')) {
    c.g.visible = false;
    collectedShells++;
    ui.toast(`捡起一枚贝壳。口袋里有 ${collectedShells} 枚了。`, 1800);
  }
  displayedPrompt = null;
}

// Pick the thing the player is both close to and actually looking at. This
// matters at the crowded top bench: the lantern, basket, shell and bench can
// all be within a metre of each other.
function chooseRefugeAction() {
  if (!started || !world) return null;
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  const cpos = camera.position;
  const candidates = [];

  if (world.sitSpots) {
    for (const s of world.sitSpots) {
      if (Math.abs(player.groundY - s.groundY) > 0.9) continue;
      if (player.distanceTo(s.eye.x, s.eye.z) > 1.5) continue;
      candidates.push({
        kind: 'sit',
        ref: s,
        point: new THREE.Vector3(s.eye.x, s.groundY + 0.62, s.eye.z),
      });
    }
  }

  // Interactive Marine Beacon Power Switch Console on the Lighthouse Observatory central pedestal
  if (HEADLAND.lighthouse?.beaconSwitchPos && Math.abs(player.groundY - HEADLAND.lighthouse.galleryY) < 1.1) {
    const [bx, by, bz] = HEADLAND.lighthouse.beaconSwitchPos;
    if (player.distanceTo(bx, bz) <= 2.65) {
      candidates.push({
        kind: 'beaconSwitch',
        ref: { id: 'lighthouseBeaconSwitch' },
        point: new THREE.Vector3(bx, by, bz),
      });
    }
  }

  if (world.movableStools && !carriedStool) {
    for (const g of world.movableStools) {
      if (!g.visible || !propLevelOk(g)) continue;
      if (player.distanceTo(g.position.x, g.position.z) > 1.3) continue;
      candidates.push({
        kind: 'stool',
        ref: g,
        point: new THREE.Vector3(g.position.x, g.position.y + 0.25, g.position.z),
      });
    }
  }

  const props = world.refugeProps;
  if (props) {
    const list = [
      { id: 'topLantern', g: props.topLantern, dist: 1.35 },
      { id: 'midBasket', g: props.midBasket, dist: 1.35 },
      { id: 'topBasket', g: props.topBasket, dist: 1.35 },
      { id: 'caveBasket', g: props.caveBasket, dist: 1.35 },
      { id: 'chime', g: props.chime, dist: 1.5, float: true },
      { id: 'shellMid', g: props.shellMid, dist: 1.15 },
      { id: 'shellTop', g: props.shellTop, dist: 1.15 },
    ];
    for (const c of list) {
      if (!c.g || !c.g.visible) continue;
      if (!c.float && !propLevelOk(c.g)) continue;
      if (player.distanceTo(c.g.position.x, c.g.position.z) > c.dist) continue;
      candidates.push({
        kind: 'prop',
        ref: c,
        point: new THREE.Vector3(c.g.position.x, c.g.position.y + 0.12, c.g.position.z),
      });
    }
  }

  let best = null;
  let bestScore = Infinity;
  let fallbackSit = null;
  let fallbackSitDist = Infinity;
  for (const c of candidates) {
    const to = new THREE.Vector3().subVectors(c.point, cpos);
    const dist = to.length();
    if (dist < 0.15) continue;
    to.normalize();
    const angle = Math.acos(clamp(dir.dot(to), -1, 1));
    if (c.kind === 'sit' && dist < fallbackSitDist) {
      fallbackSitDist = dist;
      fallbackSit = c;
    }
    if (angle > 0.95) continue;
    const score = angle * 1.35 + dist * 0.08;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  if (!best && fallbackSit && fallbackSitDist < 1.05) return fallbackSit;
  return best;
}

function nearWindow() {
  if (!player || player.seated || !world) return false;
  if (player.groundY >= UPPER_DECK_Y - 0.5) return false;
  const wx = (WINDOWS.back.minX + WINDOWS.back.maxX) / 2;
  const wz = WINDOWS.back.z + 0.35;
  const inside = player.position.z < 0.35;
  return inside && player.distanceTo(wx, wz) < 2.05;
}

function syncWindowAudio() {
  if (!audio?.ready || !world) return;
  audio.setWindowOpen?.(world.windowOpen);
}

function toggleWindow() {
  if (!started || !world) return;
  const open = world.toggleWindow();
  syncWindowAudio();
  if (audio?.ready) audio.windowLatch?.(open);
  player.addShake(open ? 0.045 : 0.018);
  ui.toast(open ? '窗被推开了。风和雨一起灌进来。' : '窗关上了。雨被隔在玻璃外面。', 2400);
  stepDistance = 0;
  displayedPrompt = null;
}

function sitDown() {
  if (player.seated) return;
  const angles = lookAngles(seatEye, seaLook);
  player.sitAt(seatEye, angles.yaw, angles.pitch, 70);
  syncFov(70);
  post.setLensRain(activeScene.post.lensRain * 0.32);
  player.addShake(0.01);
  if (audio?.ready) {
    audio.woodCreak?.();
    audio.setScene({
      ...activeScene.audio,
      inside: 0.08,
      umbrella: Math.max(0.8, activeScene.audio.umbrella || 0),
      roof: 0.12,
      mast: 0.62,
    });
    syncWindowAudio();
    syncUmbrellaAudio();
  }
  stepDistance = 0;
}

function standUp() {
  if (!player.seated) return;
  player.stand();
  currentSitSpot = null;
  overheadAudioKey = '';
  player.targetFov = activeScene.camera.fov;
  syncFov(activeScene.camera.fov);
  post.setLensRain(activeScene.post.lensRain);
  if (audio?.ready) {
    audio.woodCreak?.();
    audio.setScene(activeScene.audio);
    syncWindowAudio();
    syncUmbrellaAudio();
  }
  stepDistance = 0;
}

function interact() {
  if (!started || transitioning || ui.helpOpen) return;
  if (carriedStool) {
    placeCarriedStool();
  } else if (player.seated) {
    standUp();
  } else {
    const act = chooseRefugeAction();
    if (act) {
      if (act.kind === 'beaconSwitch') toggleLighthouseBeacon();
      else if (act.kind === 'sit') sitAtRefuge(act.ref);
      else if (act.kind === 'stool') pickUpStool(act.ref);
      else useLooseProp(act.ref);
      return;
    }
    if (nearWindow()) toggleWindow();
    else if (nearChair()) sitDown();
  }
}

function toggleLighthouseBeacon() {
  if (!started || !world) return;
  const on = world.toggleLighthouseBeacon();
  if (audio?.ready) audio.lampSwitch?.(on);
  player?.addShake?.(0.006);
  ui.toast(on ? '灯塔探照灯已开启，光束重新划破雨夜。' : '灯塔探照灯已关闭，观雨台归于静谧。', 2100);
  displayedPrompt = null;
}

function toggleLamp() {
  if (!started || !world) return;
  // When inside the lighthouse observatory (or seated there), L directly toggles the lighthouse beacon!
  const inGallery =
    currentSitSpot?.id === 'lighthouseGallerySeat' ||
    (player &&
      Math.hypot(player.position.x - HEADLAND.lighthouse.x, player.position.z - HEADLAND.lighthouse.z) < 6.2 &&
      player.groundY > HEADLAND.lighthouse.galleryY - 1.2);
  if (inGallery) {
    toggleLighthouseBeacon();
    return;
  }
  const on = world.toggleLamp();
  if (audio?.ready) audio.lampSwitch?.(on);
  ui.toast(on ? '灯亮了' : '灯熄了。只剩风和海。', 1900);
  displayedPrompt = null;
}

function toggleFlashlight() {
  if (!started || !flashlight) return;
  flashlightOn = !flashlightOn;
  flashlight.visible = true;
  flashlight.intensity = flashlightOn ? 115 : 0;
  // Keep the first-person flashlight body/beam out of the camera view; the
  // lit world and the warm rim it throws are the visual feedback.
  if (flashlightBody) flashlightBody.visible = false;
  if (flashBeam) flashBeam.visible = false;
  if (audio?.ready) audio.lampSwitch?.(flashlightOn);
  player.addShake(flashlightOn ? 0.008 : 0.004);
  ui.toast(flashlightOn ? '手电筒亮了。雨线被照成一条斜斜的白。' : '手电筒收进怀里。', 1800);
  displayedPrompt = null;
}

function toggleFullscreen() {
  const root = document.documentElement;
  if (!document.fullscreenElement) {
    root.requestFullscreen?.().catch(() => {});
    ui.toast('按 Shift+F 退出全屏', 1400);
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}

function setAltLookMode(active) {
  if (!started || !player) return;
  if (active === altLookActive) return;
  altLookActive = active;
  player.setMouseLookPaused(active);
  document.body.dataset.altLook = active ? '1' : '0';
  if (active) {
    player.releaseLock();
    document.body.classList.add('alt-look');
  } else {
    document.body.classList.remove('alt-look');
    if (!ui.helpOpen && !transitioning && !intro.active) player.requestLock();
  }
}

function updatePrompt(now) {
  const hidden = transitioning || ui.helpOpen || ui.hud.classList.contains('is-hidden');
  if (hidden) {
    if (displayedPrompt !== null) {
      ui.showPrompt(null);
      displayedPrompt = null;
    }
    return;
  }
  if (now - lastPromptAt < 110) return;
  lastPromptAt = now;
  let text = null;
  if (carriedStool) {
    text = '<kbd>E</kbd> 放下木凳';
  } else if (player.seated) {
    const onUpper =
      currentSitSpot?.id === 'glassSeat' ||
      currentSitSpot?.id === 'tinSeat' ||
      currentSitSpot?.id === 'underDeckSeat' ||
      currentSitSpot?.id === 'burlapCabinSeat' ||
      currentSitSpot?.id === 'burlapSeaSeat' ||
      currentSitSpot?.id === 'refugeCoveSeat' ||
      currentSitSpot?.id === 'raftSeaSeat' ||
      currentSitSpot?.id === 'raftCabinSeat';
    if (currentSitSpot?.id === 'lighthouseGallerySeat') {
      text = `<kbd>E</kbd> 起身 · <kbd>L</kbd> ${world.lighthouseBeaconOn ? '关闭灯塔探照灯' : '开启灯塔探照灯'}`;
    } else {
      text = onUpper
        ? `<kbd>E</kbd> 起身 · <kbd>G</kbd> ${world.personalUmbrellaOpen ? '收小伞' : '撑小伞'}`
        : `<kbd>E</kbd> 起身 · <kbd>U</kbd> ${world.umbrellaOpen ? '收大伞' : '撑大伞'} · <kbd>G</kbd> ${world.personalUmbrellaOpen ? '收小伞' : '撑小伞'}`;
    }
  } else {
    const act = chooseRefugeAction();
    if (act?.kind === 'beaconSwitch') {
      text = `<kbd>E</kbd> ${world.lighthouseBeaconOn ? '关闭灯塔探照灯' : '开启灯塔探照灯'}`;
    } else if (act?.kind === 'stool') {
      text = '<kbd>E</kbd> 搬起木凳';
    } else if (act?.kind === 'sit') {
      text = `<kbd>E</kbd> 坐在${act.ref.name} · <kbd>G</kbd> ${world.personalUmbrellaOpen ? '收小伞' : '撑小伞'}`;
    } else if (act?.kind === 'prop') {
      const id = act.ref.id;
      const verb = id === 'topLantern' ? '拨弄提灯' : id.includes('Basket') ? '翻看篮子' : id === 'chime' ? '拨响风铃' : '捡起贝壳';
      text = `<kbd>E</kbd> ${verb}`;
    } else if (nearWindow()) {
      text = world.windowOpen ? '<kbd>E</kbd> 关上窗' : '<kbd>E</kbd> 推开窗，听雨';
    } else if (nearChair()) {
      text = `<kbd>E</kbd> 坐下 · <kbd>U</kbd> ${world.umbrellaOpen ? '收伞' : '撑伞'}`;
    } else if (nearUmbrella()) {
      text = `<kbd>U</kbd> ${world.umbrellaOpen ? '收伞' : '撑伞'}`;
    }
  }
  if (text !== displayedPrompt) {
    ui.showPrompt(text);
    displayedPrompt = text;
  }
}

// ---------------------------------------------------------------------------
// audio
// ---------------------------------------------------------------------------

function audioPreset() {
  if (player?.seated && !currentSitSpot) {
    return {
      ...activeScene.audio,
      inside: 0.08,
      umbrella: Math.max(0.8, activeScene.audio.umbrella || 0),
      roof: 0.12,
      mast: 0.62,
    };
  }
  return activeScene.audio;
}

function initAudio() {
  if (!audio || audio.ready) {
    if (audio?.ready) {
      audio.setScene(audioPreset());
      audio.setMuted(muted);
      audio.setVolume(0.85);
      syncWindowAudio();
      syncUmbrellaAudio();
    }
    return Promise.resolve();
  }
  if (audioInitPromise) return audioInitPromise;
  audioInitPromise = audio
    .init()
    .then(() => {
      audio.setScene(audioPreset());
      audio.setVolume(0.85);
      audio.setMuted(muted);
      syncWindowAudio();
      syncUmbrellaAudio();
    })
    .catch((err) => {
      console.warn('Audio could not start', err);
      ui.toast('声音没能醒来。点击画面可以再试一次。', 3200);
    })
    .finally(() => {
      audioInitPromise = null;
    });
  return audioInitPromise;
}

function toggleMute() {
  if (!started) return;
  muted = !muted;
  ui.setMuted(muted);
  if (!muted) initAudio();
  if (audio?.ready) audio.setMuted(muted);
  ui.toast(muted ? '声音已关闭，只剩画面' : '雨声回来了', 1500);
}

// ---------------------------------------------------------------------------
// start / help / input
// ---------------------------------------------------------------------------

function start() {
  if (started) return;
  started = true;
  windowFocused = true;
  syncRenderPowerState();
  player.requestLock();
  ui.finishBoot();
  initAudio();
  if (!beginIntro()) {
    player.enabled = true;
    ui.showTitle(activeScene, 5200);
    scheduleSceneEvents(activeScene, sceneToken);
  }
}

function setHelpOpen(open) {
  if (!started) return;
  if (open) {
    player.releaseLock();
    player.enabled = false;
    ui.showPrompt(null);
    displayedPrompt = null;
  } else {
    player.enabled = !transitioning && !intro.active && !ui.mixerOpen;
    if (!ui.mixerOpen) player.requestLock();
  }
}

function setMixerOpen(open) {
  if (!started) return;
  if (open) {
    player.releaseLock();
    player.enabled = false;
    ui.showPrompt(null);
    displayedPrompt = null;
  } else {
    player.enabled = !transitioning && !intro.active && !ui.helpOpen;
    if (!ui.helpOpen) player.requestLock();
  }
}

function applyMixerChange(partial) {
  if (!partial) return;
  if (audio) audio.setMixer?.(partial);
}

function setSleepTimer(minutes) {
  const mins = Number(minutes) || 0;
  if (mins <= 0) {
    sleepTimerEnd = 0;
    sleepTimerTotal = 0;
    sleepTimerDone = false;
    lastTimerUiSec = -1;
    audio?.setSleepFade?.(1);
    post?.setSleepDim?.(dimMode ? 0.22 : 1.0);
    ui?.updateSleepTimer?.(0, false);
    ui?.toast('助眠定时已关闭', 1600);
    return;
  }
  sleepTimerTotal = mins * 60;
  sleepTimerEnd = performance.now() + sleepTimerTotal * 1000;
  sleepTimerDone = false;
  lastTimerUiSec = -1;
  audio?.setSleepFade?.(1);
  post?.setSleepDim?.(dimMode ? 0.22 : 1.0);
  ui?.updateSleepTimer?.(sleepTimerTotal, true);
  ui?.toast(`助眠定时已设：${mins} 分钟后平滑渐弱`, 2400);
}

function toggleDimMode() {
  if (!started) return;
  dimMode = !dimMode;
  post?.setSleepDim?.(dimMode ? 0.22 : 1.0);
  ui?.setDimMode?.(dimMode);
  ui?.toast(dimMode ? '护眼暗屏已开启 · 适合闭眼听雨' : '画面亮度已恢复', 1900);
}

function setTimeOfDay(mode, { instant = false, silent = false, duration = null } = {}) {
  const def = TOD_MODES[mode];
  if (!def) return false;
  userChosenTod = mode;
  const changed = timeOfDay.setMode(mode, { instant, duration });
  if (instant) {
    timeOfDay.update(0, { scene, renderer, sky, ocean, rain, world, post, lightning, activeScene });
  }
  ui?.setTimeOfDay?.(timeOfDay.mode, {
    animating: !instant && timeOfDay.animating,
    progress: instant ? 1 : 0.02,
    clockText: timeOfDay.clockText,
  });
  if (!silent && changed) {
    ui?.toast(def.toast, 2400);
  }
  return changed;
}

function cycleTimeOfDay() {
  if (!started) return;
  const next = timeOfDay.cycle({ instant: false });
  userChosenTod = next.id;
  ui?.setTimeOfDay?.(next.id, { animating: timeOfDay.animating, progress: 0.02, clockText: timeOfDay.clockText });
  ui?.toast(next.toast, 2400);
}

function bindGlobalInput() {
  addEventListener('keydown', (e) => {
    if (!started) return;
    if (intro.active) {
      if (e.repeat) return;
      if (['shift', 'control', 'alt', 'meta'].includes(e.key.toLowerCase())) return;
      e.preventDefault();
      finishIntro(false);
      return;
    }
    const k = e.key.toLowerCase();
    if (e.key === 'Alt') {
      // Hold Alt to get the cursor back without moving the camera. The pointer
      // lock is released while held, then re-requested on release.
      e.preventDefault();
      if (!e.repeat) setAltLookMode(true);
      return;
    }
    if (e.repeat) return;
    if (k === 'h') {
      if (ui.helpOpen) {
        ui.closeHelp();
        return;
      }
      const visible = ui.toggleHud();
      if (!visible) ui.toast('按 H 唤回界面', 1600);
      return;
    }
    if (k === 'm') {
      toggleMute();
      return;
    }
    if (k === 'p') {
      ui.toggleMixer();
      return;
    }
    if (k === 'n') {
      toggleDimMode();
      return;
    }
    if (k === 't') {
      cycleTimeOfDay();
      return;
    }
    if (k === 'e') {
      interact();
      return;
    }
    if (k === 'l') {
      toggleLamp();
      return;
    }
    if (k === 'u') {
      toggleUmbrella();
      return;
    }
    if (k === 'g') {
      togglePersonalUmbrella();
      return;
    }
    if (k === '?' || e.key === '/') {
      if (ui.helpOpen) ui.closeHelp();
      else ui.openHelp();
      return;
    }
    if (k === 'escape') {
      if (ui.helpOpen) ui.closeHelp();
      else if (ui.mixerOpen) ui.closeMixer();
      return;
    }
    if (k === 'f') {
      if (e.shiftKey) toggleFullscreen();
      else toggleFlashlight();
      return;
    }
    if (/^[0-9]$/.test(k)) {
      const idx = k === '0' ? 9 : Number(k) - 1;
      const id = SCENE_ORDER[idx];
      if (id) changeScene(id);
    }
    if (k === '-') {
      const id = SCENE_ORDER[10];
      if (id) changeScene(id);
    }
  });

  // Pointer lock state is only used to know whether to re-request it.
  document.addEventListener('pointerlockchange', () => {
    document.body.dataset.locked = document.pointerLockElement ? '1' : '0';
  });

  addEventListener('keyup', (e) => {
    if (e.key === 'Alt') {
      e.preventDefault();
      if (started) setAltLookMode(false);
    }
  });

  addEventListener('blur', () => {
    windowFocused = false;
    player?.keys.clear();
    if (altLookActive) {
      altLookActive = false;
      player?.setMouseLookPaused(false);
      document.body.dataset.altLook = '0';
      document.body.classList.remove('alt-look');
    }
    syncRenderPowerState();
  });

  addEventListener('focus', () => {
    windowFocused = true;
    syncRenderPowerState();
  });

  // A second gesture can always wake the audio context if the browser was strict.
  renderer.domElement.addEventListener('pointerdown', () => {
    if (!windowFocused) {
      windowFocused = true;
      syncRenderPowerState();
    }
    if (intro.active) {
      if (intro.time > 0.7) finishIntro(false);
      return;
    }
    if (started && audio && !audio.ready) initAudio();
  });

  addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) player?.keys.clear();
    syncRenderPowerState();
  });
}

// ---------------------------------------------------------------------------
// renderer / resize
// ---------------------------------------------------------------------------

function resize() {
  if (!renderer || !camera || !post) return;
  const w = innerWidth;
  const h = innerHeight;
  const dpr = Number.isFinite(forcedPixelRatio) && forcedPixelRatio > 0
    ? forcedPixelRatio
    : Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  post.setSize(w, h, dpr);
  rain.setPointScale(rainPointScale());
}

function rainPointScale() {
  renderer.getDrawingBufferSize(tmpVec);
  return tmpVec.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
}

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------

function fatal(message) {
  console.error(message);
  const el = document.getElementById('error');
  const text = document.getElementById('error-text');
  if (el && text) {
    text.textContent = message;
    el.hidden = false;
    document.getElementById('boot')?.classList.add('is-gone');
  }
}

function yieldPaint() {
  if (autostart) return Promise.resolve();
  // Single rAF + macrotask yields cleanly to the browser paint compositor
  // without burning extra idle frames between fast boot stages.
  return new Promise((resolve) =>
    requestAnimationFrame(() => setTimeout(resolve, 0))
  );
}

async function boot() {
  try {
    audio = new StormAudio();
    ui = new UI({
      onEnter: start,
      onScene: changeScene,
      onToggleMute: toggleMute,
      onHelp: setHelpOpen,
      onMixerOpen: setMixerOpen,
      onMixerChange: applyMixerChange,
      onSleepTimer: setSleepTimer,
      onToggleDim: toggleDimMode,
      onTimeOfDay: (mode) => setTimeOfDay(mode),
    });
    ui.syncMixerValues(audio.getMixer());

    // Priority #1: Paint the title screen & live progress bar cleanly FIRST
    // before touching WebGL, textures, geometry, or audio!
    ui.setProgress(0.03, '正在唤醒孤屿雨夜');
    await yieldPaint();

    ui.setProgress(0.06, '正在点亮画布');
    await yieldPaint();

    const app = document.getElementById('app');
    renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(
      Number.isFinite(forcedPixelRatio) && forcedPixelRatio > 0
        ? forcedPixelRatio
        : Math.min(window.devicePixelRatio || 1, 1.5)
    );
    renderer.setSize(innerWidth, innerHeight);
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.setAttribute('tabindex', '0');
    app.appendChild(renderer.domElement);
    ui.setProgress(0.10, '正在绘制雨夜材质');
    await yieldPaint();

    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2('#09131b', 0.0046);
    camera = new THREE.PerspectiveCamera(66, innerWidth / innerHeight, 0.065, 4500);
    // Camera children are used for the held flashlight. Keeping the camera in
    // the scene graph lets the spot target and the first-person body render.
    scene.add(camera);

    // First-person flashlight. The light always exists (intensity 0 when off)
    // so toggling it never changes the scene's light count and forces Three.js
    // to recompile every material.
    flashlight = new THREE.SpotLight('#ffe1b6', 0, 28, 0.56, 0.96, 1.35);
    flashlight.position.set(-0.27, -0.29, -0.46);
    flashlight.castShadow = false;
    flashlight.visible = true;
    flashTarget = new THREE.Object3D();
    scene.add(flashTarget);
    scene.add(flashlight);
    flashlight.target = flashTarget;

    // A small held torch body at the lower-left edge. The spot itself lives in
    // world space and is re-aimed after the camera each frame.
    flashlightBody = new THREE.Group();
    flashlightBody.position.set(-0.36, -0.36, -0.62);
    flashlightBody.rotation.set(0.03, 0.03, 0.05);
    flashlightBody.scale.setScalar(0.55);
    flashlightBody.visible = false;
    const flashMetal = new THREE.MeshStandardMaterial({
      color: '#292c2f',
      roughness: 0.42,
      metalness: 0.7,
    });
    const flashCan = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.041, 0.22, 10), flashMetal);
    flashCan.rotation.x = Math.PI / 2;
    flashlightBody.add(flashCan);
    const flashHead = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.033, 0.07, 10), flashMetal);
    flashHead.rotation.x = Math.PI / 2;
    flashHead.position.z = -0.14;
    flashlightBody.add(flashHead);
    const flashLens = new THREE.Mesh(
      new THREE.CircleGeometry(0.03, 14),
      new THREE.MeshStandardMaterial({
        color: '#ffe2b3',
        emissive: '#ffd18a',
        emissiveIntensity: 0.55,
        roughness: 0.35,
      })
    );
    flashLens.position.z = -0.176;
    flashlightBody.add(flashLens);
    camera.add(flashlightBody);

    // A faint light shaft in the rain. It is deliberately a soft additive
    // cylinder with no hard end cap, so it reads as a torch beam rather than a
    // glowing plastic cone.
    flashBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 2.15, 11.5, 28, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#ffe0b4',
        transparent: true,
        opacity: 0.045,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: true,
      })
    );
    flashBeam.rotation.x = Math.PI / 2;
    flashBeam.position.set(-0.24, -0.3, -5.95);
    flashBeam.visible = false;
    camera.add(flashBeam);

    if (!autostart) {
      await preloadTextures((p) => {
        ui.setProgress(0.10 + p * 0.24, '正在绘制雨夜材质');
      });
    }

    world = new World(scene, renderer, { deferred: !autostart, includeHeadland: true });
    if (!autostart) {
      await world.buildAsync({
        includeHeadland: true,
        yieldStep: yieldPaint,
        onProgress: (p, label) => {
          ui.setProgress(0.34 + p * 0.34, label || '正在构筑全岛与悬崖灯塔');
        },
      });
    }

    ui.setProgress(0.69, '正在铺开夜空与海面');
    await yieldPaint();
    sky = new StormSky(scene);
    ocean = new StormOcean(scene);

    ui.setProgress(0.73, '正在落下暴雨与海雾');
    await yieldPaint();
    rain = new StormRain(scene);
    spray = new SeaSpray(scene);
    leviathan = new Leviathan(scene);
    lightning = new StormLightning(scene, {
      onStrike: ({ strength, delay, pan }) => {
        // Sleep-friendly storm: distant, soft rolling thunder only. A close
        // crack is the one sound most likely to wake someone up, so the
        // intensity is deliberately capped well below the visual flash.
        if (audio?.ready) audio.thunder(strength * 0.5, delay + 0.35, pan);
        player?.addShake(0.06 + strength * 0.15);
      },
    });
    player = new Player(camera, renderer.domElement);
    player.enabled = false;
    post = new PostFX(renderer, scene, camera);

    ui.setProgress(0.76, '正在预热光影与着色器');
    await yieldPaint();

    world.personalUmbrella.prewarm?.(renderer, scene, camera);
    bindGlobalInput();
    applyScene(activeScene, { silent: true });
    world.syncLightPool?.(camera);
    resize();
    ui.updateScene(activeScene);

    // Time-sliced parallel shader warmup + concurrent audio PCM prewarm:
    // ANGLE compiles shaders on background GPU threads while JS bakes audio
    // buffers on CPU, keeping the progress bar gliding smoothly at ~60fps!
    let audioPrewarmDone = false;
    try {
      if (!autostart) {
        const seenVariants = new Set();
        const compileQueue = [];
        scene.traverseVisible((obj) => {
          if (!obj.material || obj.isLight) return;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          let needsCompile = false;
          for (const m of mats) {
            if (!m) continue;
            const customKey = typeof m.customProgramCacheKey === 'function' ? m.customProgramCacheKey() : '';
            const key = [
              m.type,
              customKey,
              m.map ? 1 : 0,
              m.bumpMap ? 1 : 0,
              m.roughnessMap ? 1 : 0,
              m.vertexColors ? 1 : 0,
              m.transparent ? 1 : 0,
              m.alphaTest > 0 ? 1 : 0,
              m.side ?? 0,
              m.fog === false ? 0 : 1,
              obj.isInstancedMesh ? 1 : 0,
              obj.isPoints ? 1 : 0,
              obj.isSprite ? 1 : 0,
              obj.receiveShadow ? 1 : 0,
            ].join('|');
            if (!seenVariants.has(key)) {
              seenVariants.add(key);
              needsCompile = true;
            }
          }
          if (needsCompile) compileQueue.push(obj);
        });

        let shaderFrac = 0;
        let audioFrac = 0;
        let lastUiPct = 0.76;
        const updateCombinedProgress = () => {
          const pct = Math.max(lastUiPct, 0.76 + (shaderFrac * 0.68 + audioFrac * 0.32) * 0.21);
          lastUiPct = pct;
          const label = shaderFrac < 1 ? '正在预热光影与着色器' : '正在编织雨声与潮汐';
          ui.setProgress(pct, label);
        };

        // Start procedural audio baking concurrently while GPU compiles shaders!
        const audioTask = audio.prewarm({
          sampleRate: 48000,
          onProgress: (p) => {
            audioFrac = p;
            updateCombinedProgress();
          },
        });

        const totalQ = Math.max(1, compileQueue.length);
        if (typeof renderer.compileAsync === 'function') {
          // Concurrent sliding window keeps ANGLE's background shader compiler pool
          // fully saturated while updating the live progress bar smoothly at 60fps!
          const CONCURRENCY = 12;
          let nextIdx = 0;
          let completed = 0;
          const worker = async () => {
            while (nextIdx < compileQueue.length) {
              const obj = compileQueue[nextIdx++];
              await renderer.compileAsync(obj, camera, scene);
              completed++;
              shaderFrac = completed / totalQ;
              updateCombinedProgress();
            }
          };
          const workers = [];
          for (let w = 0; w < Math.min(CONCURRENCY, compileQueue.length); w++) {
            workers.push(worker());
          }
          await Promise.all(workers);
        } else {
          for (let i = 0; i < compileQueue.length; i++) {
            renderer.compile(compileQueue[i], camera, scene);
            shaderFrac = (i + 1) / totalQ;
            updateCombinedProgress();
            if (i % 4 === 3) await yieldPaint();
          }
        }
        await audioTask;
        audioPrewarmDone = true;
      } else {
        renderer.compile(scene, camera);
      }
    } catch (_) {
      /* compile hints are not fatal */
    }

    if (autostart) {
      started = true;
      player.enabled = true;
      ui.skipBoot();
      ui.setMuted(false);
      ui.updateScene(activeScene);
      if (params.get('intro') === '1') {
        player.enabled = false;
        beginIntro(true);
      } else {
        player.enabled = true;
        if (params.get('nocard') !== '1') ui.showTitle(activeScene, 5000);
        scheduleSceneEvents(activeScene, sceneToken);
      }
    }
    if (hideUiForCapture) ui.hideHud();

    window.__storm = {
      get scene() {
        return activeScene.id;
      },
      setTimeOfDay: (mode, opts = {}) => setTimeOfDay(mode, opts),
      getTimeOfDay: () => ({
        mode: timeOfDay.mode,
        hour: +timeOfDay.currentHour.toFixed(3),
        clockText: timeOfDay.clockText,
        animating: timeOfDay.animating,
        timelapseSkyMul: +timeOfDay.timelapseSkyMul.toFixed(3),
        sunDir: [
          +sky.uniforms.uGlowDir.value.x.toFixed(3),
          +sky.uniforms.uGlowDir.value.y.toFixed(3),
          +sky.uniforms.uGlowDir.value.z.toFixed(3),
        ],
        moonDir: sky.uniforms.uMoonDir
          ? [
              +sky.uniforms.uMoonDir.value.x.toFixed(3),
              +sky.uniforms.uMoonDir.value.y.toFixed(3),
              +sky.uniforms.uMoonDir.value.z.toFixed(3),
            ]
          : null,
      }),
      setScene: (id) => {
        if (started) changeScene(id);
        else applyScene(getScene(id), { silent: true });
      },
      applySceneNow: (id) => {
        if (id === 'headland' && world && !world.headlandLoaded) {
          world.loadHeadlandSync();
        }
        transitioning = false;
        const fadeEl = document.getElementById('fade');
        if (fadeEl) fadeEl.classList.remove('is-on');
        applyScene(getScene(id), { silent: true });
        player.enabled = false;
        ui.hideTitle();
        return activeScene.id;
      },
      get headlandLoaded() {
        return !!world?.headlandLoaded;
      },
      ensureHeadlandLoaded: () => world?.ensureHeadlandLoaded?.({ camera, pace: 'urgent' }),
      strike: (strength = 1) => lightning.strike(strength),
      sit: sitDown,
      sitSpot: (id) => {
        const spot = world?.sitSpots?.find((s) => s.id === id);
        if (!spot) return false;
        if (player.seated) standUp();
        sitAtRefuge(spot);
        return true;
      },
      computeRainExposure: (x, y, z) => computeRainExposure(x, y, z),
      stand: standUp,
      skipIntro: () => finishIntro(false),
      setIntroProgress: (p) => {
        if (!intro.active) return false;
        intro.time = clamp(p, 0, 0.985) * intro.duration;
        return true;
      },
      get introActive() {
        return intro.active;
      },
      get player() {
        return player;
      },
      get world() {
        return world;
      },
      get camera() {
        return camera;
      },
      get threeScene() {
        return scene;
      },
      get post() {
        return post;
      },
      get sky() {
        return sky;
      },
      get ocean() {
        return ocean;
      },
      get rain() {
        return rain;
      },
      get lightning() {
        return lightning;
      },
      get leviathan() {
        return leviathan;
      },
      get ui() {
        return ui;
      },
      get audio() {
        return audio;
      },
      get renderer() {
        return renderer;
      },
      get started() {
        return started;
      },
      get renderPaused() {
        return renderPaused;
      },
      get frameCount() {
        return frameCount;
      },
    };

    if (autostart) {
      if (!renderPaused && !rafId) rafId = requestAnimationFrame(frame);
      ui.setReady();
      audio.prewarm({ sampleRate: 48000 }).catch(() => {});
    } else {
      if (!audioPrewarmDone) {
        ui.setProgress(0.84, '正在编织雨声与潮汐');
        await yieldPaint();
        await audio.prewarm({
          sampleRate: 48000,
          onProgress: (p) => {
            ui.setProgress(0.84 + p * 0.12, '正在编织雨声与潮汐');
          },
        });
      }
      ui.setProgress(0.95, '正在预渲染全岛视角与显存纹理');
      await yieldPaint();
      // Multi-vantage hidden GPU warm-up pass: renders lower islands, refuge/raft cove,
      // cliff lighthouse, and mountain forest once during boot so every texture, VBO,
      // shadow map & InstancedMesh is uploaded to VRAM BEFORE gameplay starts (0 stutters!).
      try {
        const savedPos = camera.position.clone();
        const savedQuat = camera.quaternion.clone();
        const savedFov = camera.fov;
        const warmVantages = [
          [[-3.0, 9.1, 2.2], [1.2, 8.8, 5.0]],
          [[14.5, 9.5, 4.5], [19.0, 8.5, 4.5]],
          [[-141.0, 93.0, 6.0], [-153.0, 102.0, 14.0]],
          [[-166.0, 98.0, 22.0], [-215.0, 118.0, -8.0]],
        ];
        for (let vi = 0; vi < warmVantages.length; vi++) {
          const [vp, vl] = warmVantages[vi];
          camera.position.set(vp[0], vp[1], vp[2]);
          camera.lookAt(vl[0], vl[1], vl[2]);
          camera.updateMatrixWorld();
          world.syncLightPool?.(camera);
          post.render(0.016);
          ui.setProgress(0.95 + ((vi + 1) / warmVantages.length) * 0.045, '正在预渲染全岛视角与显存纹理');
          await yieldPaint();
        }
        camera.position.copy(savedPos);
        camera.quaternion.copy(savedQuat);
        camera.fov = savedFov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        world.syncLightPool?.(camera);
        post.render(0.016);
      } catch (_) {
        /* non-fatal */
      }
      ui.setProgress(1.0, '雨已经落下 · 可推门而入');
      await yieldPaint();
      if (!renderPaused && !rafId) rafId = requestAnimationFrame(frame);
      ui.setReady();
    }
  } catch (err) {
    fatal(err?.stack || err?.message || String(err));
  }
}

boot();
