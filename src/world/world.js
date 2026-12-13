// Assembles the island, the cabin, the porch and all of its light, and exposes
// one update/setScene surface to main.js.

import * as THREE from 'three';
import { getTextures, createEnvironmentMap } from '../util/textures.js';
import { createMaterials } from './materials.js';
import { StormIsland } from './island.js';
import { createHut } from './hut.js';
import { createPorch } from './porch.js';
import { createBridge } from './bridge.js';
import { createRefuge } from './refuge.js';
import { createPersonalUmbrella } from './personal-umbrella.js';
import {
  DECK,
  PORCH,
  FURNITURE,
  STOVE_LIGHT,
  INTERIOR_LAMP,
  CABIN_LIFT,
  COLLIDERS,
  UPPER_DECK_Y,
  GLASS_CANOPY,
  TIN_CANOPY,
  BURLAP_CANOPY,
  REFUGE_RAFT_COVE,
  STAIRS_UP,
  BEACH_COVE,
  STAIRS_BEACH,
} from './layout.js';
import { clamp, damp } from '../util/math.js';

export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.textures = getTextures();
    this.materials = createMaterials();
    scene.environment = createEnvironmentMap(renderer);
    scene.environmentIntensity = 0.55;

    this.island = new StormIsland(scene, this.materials);
    this.hut = createHut(this.materials, this.textures);
    this.hut.group.position.y = CABIN_LIFT;
    this.windowOpen = false;
    this.hut.setWindow(false);
    this.umbrellaOpen = true;
    scene.add(this.hut.group);
    this.porch = createPorch(this.materials, this.textures);
    this.porch.group.position.y = CABIN_LIFT;
    scene.add(this.porch.group);

    // The rope bridge and the older, hand-built refuge on the far boulder.
    this.bridge = createBridge(this.materials, this.textures);
    scene.add(this.bridge.group);
    this.refuge = createRefuge(this.materials, this.textures);
    scene.add(this.refuge.group);
    if (this.refuge.colliders) COLLIDERS.push(...this.refuge.colliders);
    this.personalUmbrella = createPersonalUmbrella(this.materials);
    this.personalUmbrellaOpen = false;
    scene.add(this.personalUmbrella.group);

    const a = this.refuge.anchors;
    this.refugeProps = {
      midStool: this.refuge.group.getObjectByName('refuge-stool-mid'),
      topStool: this.refuge.group.getObjectByName('refuge-stool-top'),
      midBasket: this.refuge.group.getObjectByName('refuge-basket-mid'),
      topBasket: this.refuge.group.getObjectByName('refuge-basket-top'),
      caveBasket: this.refuge.group.getObjectByName('refuge-basket-cave'),
      topLantern: this.refuge.group.getObjectByName('refuge-lantern-top'),
      chime: this.refuge.group.getObjectByName('refuge-chime-nook'),
      shellMid: this.refuge.group.getObjectByName('refuge-shell-mid'),
      shellTop: this.refuge.group.getObjectByName('refuge-shell-top'),
    };
    this.movableStools = [this.refugeProps.midStool, this.refugeProps.topStool].filter(Boolean);
    if (this.refugeProps.topLantern) {
      this.topLanternLight = new THREE.PointLight('#ffb066', 0, 4.2, 2);
      this.topLanternLight.position.set(0, 0.18, 0);
      this.refugeProps.topLantern.add(this.topLanternLight);
      if (this.refugeProps.topLantern.userData?.flame) this.refugeProps.topLantern.userData.flame.visible = false;
      if (this.refugeProps.topLantern.userData?.halo) this.refugeProps.topLantern.userData.halo.visible = false;
    }
    this.sitSpots = [
      {
        id: 'burlapCabinSeat',
        x: BURLAP_CANOPY.cabinSeat.x,
        z: BURLAP_CANOPY.cabinSeat.z,
        groundY: BURLAP_CANOPY.floorY,
        fov: BURLAP_CANOPY.cabinSeat.fov,
        stand: [18.95, BURLAP_CANOPY.floorY, 9.45],
        eye: new THREE.Vector3(...BURLAP_CANOPY.cabinSeat.eye),
        look: new THREE.Vector3(...BURLAP_CANOPY.cabinSeat.look),
        name: '麻布下 · 远眺木屋座',
        toast: '坐在编织麻布下。雨滴敲在粗麻布与巨石上，远处高桩木屋在雨幕中亮着暖灯。',
      },
      {
        id: 'burlapSeaSeat',
        x: BURLAP_CANOPY.seaSeat.x,
        z: BURLAP_CANOPY.seaSeat.z,
        groundY: BURLAP_CANOPY.floorY,
        fov: BURLAP_CANOPY.seaSeat.fov,
        stand: [18.45, BURLAP_CANOPY.floorY, 9.55],
        eye: new THREE.Vector3(...BURLAP_CANOPY.seaSeat.eye),
        look: new THREE.Vector3(...BURLAP_CANOPY.seaSeat.look),
        name: '麻布下 · 临崖观海座',
        toast: '背靠湿润巨石坐在麻布下。雨声叩响编织布与岩石，远海在低处轻轻翻涌。',
      },
      {
        id: 'caveSeat',
        x: 21.0,
        z: 3.85,
        groundY: a.caveCenter.y,
        eye: new THREE.Vector3(21.15, a.caveCenter.y + 1.02, 3.15),
        look: new THREE.Vector3(22.4, a.caveCenter.y + 0.55, 2.95),
        name: '岩洞里的石凳',
        toast: '在岩洞的石凳上坐下。外面很远，滴水声很近。',
      },
      {
        id: 'glassSeat',
        x: GLASS_CANOPY.chair.x,
        z: GLASS_CANOPY.chair.z,
        groundY: UPPER_DECK_Y,
        eye: new THREE.Vector3(
          GLASS_CANOPY.seatEye.x,
          GLASS_CANOPY.seatEye.y + CABIN_LIFT,
          GLASS_CANOPY.seatEye.z
        ),
        look: new THREE.Vector3(-1.3, UPPER_DECK_Y + 2.45, 5.4),
        name: '玻璃顶下的木椅',
        toast: '坐在玻璃顶下。抬头可见雨珠滑过天窗，雨声清脆透亮。',
      },
      {
        id: 'tinSeat',
        x: TIN_CANOPY.chair.x,
        z: TIN_CANOPY.chair.z,
        groundY: UPPER_DECK_Y,
        eye: new THREE.Vector3(
          TIN_CANOPY.seatEye.x,
          TIN_CANOPY.seatEye.y + CABIN_LIFT,
          TIN_CANOPY.seatEye.z
        ),
        look: new THREE.Vector3(1.4, UPPER_DECK_Y + 2.05, 6.2),
        name: '铁皮顶下的木椅',
        toast: '坐在铁皮顶下。雨点敲在波纹铁皮上，噼啪连成一片。',
      },
      {
        id: 'underDeckSeat',
        x: BEACH_COVE.chair.x,
        z: BEACH_COVE.chair.z,
        groundY: BEACH_COVE.floorY,
        fov: 82,
        eye: new THREE.Vector3(BEACH_COVE.seatEye.x, BEACH_COVE.seatEye.y, BEACH_COVE.seatEye.z),
        look: new THREE.Vector3(BEACH_COVE.seatLook.x, BEACH_COVE.seatLook.y, BEACH_COVE.seatLook.z),
        name: '桩下干沙木椅',
        toast: '坐在屋底的干沙上。背靠礁石，头顶木板挡雨，正前方是一整片雨海。',
      },
      {
        id: 'refugeCoveSeat',
        x: REFUGE_RAFT_COVE.coveSeat.x,
        z: REFUGE_RAFT_COVE.coveSeat.z,
        groundY: REFUGE_RAFT_COVE.floorY,
        fov: REFUGE_RAFT_COVE.coveSeat.fov,
        stand: REFUGE_RAFT_COVE.coveSeat.stand,
        eye: new THREE.Vector3(...REFUGE_RAFT_COVE.coveSeat.eye),
        look: new THREE.Vector3(...REFUGE_RAFT_COVE.coveSeat.look),
        name: '房子下 · 细沙观筏座',
        toast: '坐在芭蕉屋下方的干细沙上。绑在礁石边的帆布木筏随浪轻晃，雨点密密打在帆布棚上。',
      },
      {
        id: 'raftSeaSeat',
        x: REFUGE_RAFT_COVE.raftSeaSeat.x,
        z: REFUGE_RAFT_COVE.raftSeaSeat.z,
        groundY: REFUGE_RAFT_COVE.raft.deckY,
        fov: REFUGE_RAFT_COVE.raftSeaSeat.fov,
        stand: REFUGE_RAFT_COVE.raftSeaSeat.stand,
        eye: new THREE.Vector3(...REFUGE_RAFT_COVE.raftSeaSeat.eye),
        look: new THREE.Vector3(...REFUGE_RAFT_COVE.raftSeaSeat.look),
        name: '木筏内 · 棚下观海座',
        toast: '坐在木筏帆布雨棚下。雨滴敲响头顶帆布与雨棚，眼前是暗礁与落雨的大海。',
      },
      {
        id: 'raftCabinSeat',
        x: REFUGE_RAFT_COVE.raftCabinSeat.x,
        z: REFUGE_RAFT_COVE.raftCabinSeat.z,
        groundY: REFUGE_RAFT_COVE.raft.deckY,
        fov: REFUGE_RAFT_COVE.raftCabinSeat.fov,
        stand: REFUGE_RAFT_COVE.raftCabinSeat.stand,
        eye: new THREE.Vector3(...REFUGE_RAFT_COVE.raftCabinSeat.eye),
        look: new THREE.Vector3(...REFUGE_RAFT_COVE.raftCabinSeat.look),
        name: '木筏内 · 回望木屋座',
        toast: '坐在帆布雨棚下回望海湾。雨打帆布与海面，远处的高桩小木屋在雨夜里暖暖亮着。',
      },
    ];

    this.#buildLights();
    this.time = 0;
    this.lampOn = true;
    this.preset = null;
    this.base = {
      hemiIntensity: 0.55,
      moonIntensity: 0.85,
      sunIntensity: 0,
      porch: 1,
      interior: 1,
      stove: 0.55,
      refugeKey: 0,
      refugeFill: 0,
      landingFill: 0,
    };
    this.flash = 0;
    this.porchLampWorld = new THREE.Vector3(PORCH.hangingLamp.x, PORCH.hangingLamp.y, PORCH.hangingLamp.z);
  }

  #buildLights() {
    const scene = this.scene;
    this.hemi = new THREE.HemisphereLight('#365462', '#05090c', 0.55);
    scene.add(this.hemi);

    this.moon = new THREE.DirectionalLight('#8ba7bc', 0.85);
    this.moon.position.set(-38, 58 + CABIN_LIFT, 66);
    this.moon.target.position.set(0, 3.5 + CABIN_LIFT, 0);
    scene.add(this.moon, this.moon.target);

    this.sun = new THREE.DirectionalLight('#ffd2a1', 0);
    this.sun.position.set(-20, 40 + CABIN_LIFT, 130);
    this.sun.target.position.set(0, 3.5 + CABIN_LIFT, 20);
    scene.add(this.sun, this.sun.target);

    this.flashLight = new THREE.DirectionalLight('#c7dcff', 0);
    this.flashLight.position.set(-18, 82, -48);
    this.flashLight.target.position.set(4, 8, 70);
    scene.add(this.flashLight, this.flashLight.target);

    // A cool sea-wind key and a warm candle spill for the natural refuge on the
    // far boulder. Both stay at zero in the cabin scenes; the shelter is only
    // lit by its own candles, moon and storm light otherwise.
    this.refugeKey = new THREE.DirectionalLight('#a5bfd0', 0);
    this.refugeKey.position.set(6, 26, 18);
    this.refugeKey.target.position.set(18.7, 8.4, 3.0);
    scene.add(this.refugeKey, this.refugeKey.target);

    this.refugeFill = new THREE.DirectionalLight('#ffbd7e', 0);
    this.refugeFill.position.set(10, 15, 8);
    this.refugeFill.target.position.set(18.6, 8.5, 2.8);
    scene.add(this.refugeFill, this.refugeFill.target);

    this.landingFill = new THREE.PointLight('#ffa45c', 0, 10, 2);
    this.landingFill.position.set(15.25, 9.0, 3.25);
    scene.add(this.landingFill);

    // Hanging porch lantern. This is the hero light: it must rake the rain,
    // pour over the chair and leave the black sea black.
    this.porchSpot = new THREE.SpotLight('#ffb56e', 30, 19, 0.88, 0.72, 2.0);
    this.porchSpot.position.set(PORCH.hangingLamp.x, PORCH.hangingLamp.y + 0.1 + CABIN_LIFT, PORCH.hangingLamp.z);
    this.porchSpot.target.position.set(1.5, 4.55 + CABIN_LIFT, 4.1);
    this.porchSpot.castShadow = true;
    this.porchSpot.shadow.mapSize.set(1024, 1024);
    this.porchSpot.shadow.camera.near = 0.5;
    this.porchSpot.shadow.camera.far = 18;
    this.porchSpot.shadow.bias = -0.0005;
    this.porchSpot.shadow.normalBias = 0.025;
    scene.add(this.porchSpot, this.porchSpot.target);

    this.porchPoint = new THREE.PointLight('#ffab62', 7, 8, 2);
    this.porchPoint.position.set(PORCH.hangingLamp.x, PORCH.hangingLamp.y + 0.05 + CABIN_LIFT, PORCH.hangingLamp.z);
    scene.add(this.porchPoint);

    // Interior hanging light — warm kerosene amber without blowing out the cabin wood.
    this.interiorSpot = new THREE.SpotLight('#ffd09e', 19, 14, 1.22, 0.85, 2);
    this.interiorSpot.position.set(INTERIOR_LAMP.x, 6.35 + CABIN_LIFT, INTERIOR_LAMP.z);
    this.interiorSpot.target.position.set(0.15, 4.2 + CABIN_LIFT, -1.95);
    this.interiorSpot.castShadow = true;
    this.interiorSpot.shadow.mapSize.set(1024, 1024);
    this.interiorSpot.shadow.camera.near = 0.4;
    this.interiorSpot.shadow.camera.far = 10;
    this.interiorSpot.shadow.bias = -0.0004;
    this.interiorSpot.shadow.normalBias = 0.02;
    scene.add(this.interiorSpot, this.interiorSpot.target);

    this.interiorPoint = new THREE.PointLight('#ffc78f', 5.2, 9.5, 1.9);
    this.interiorPoint.position.set(INTERIOR_LAMP.x + 0.2, 5.95 + CABIN_LIFT, INTERIOR_LAMP.z + 0.1);
    scene.add(this.interiorPoint);

    this.tablePoint = new THREE.PointLight('#ffbd7a', 2.4, 5.8, 2);
    const tableAnchor = this.hut.anchors.tableLamp;
    this.tablePoint.position.set(tableAnchor.x, tableAnchor.y + 0.12 + CABIN_LIFT, tableAnchor.z);
    scene.add(this.tablePoint);

    // The little lantern on the porch side table, sitting just under the
    // umbrella. This is what actually makes the shelter feel warm.
    this.porchTablePoint = new THREE.PointLight('#ffbe78', 9.5, 6.8, 2);
    this.porchTablePoint.position.set(PORCH.smallLamp.x, PORCH.smallLamp.y + 0.03 + CABIN_LIFT, PORCH.smallLamp.z);
    scene.add(this.porchTablePoint);

    this.stovePoint = new THREE.PointLight('#ff793c', 5.8, 6.8, 2);
    this.stovePoint.position.set(STOVE_LIGHT.x, STOVE_LIGHT.y + CABIN_LIFT, STOVE_LIGHT.z);
    scene.add(this.stovePoint);

    // 2nd-floor Glass Pavilion, Tin Pavilion & stair-landing warm lanterns
    // (always present in the scene graph; intensity modulated cleanly).
    this.upperGlassPoint = new THREE.PointLight('#ffbf7d', 7.2, 7.4, 2);
    this.upperGlassPoint.position.set(
      GLASS_CANOPY.lamp.x,
      GLASS_CANOPY.lamp.y + 0.12 + CABIN_LIFT,
      GLASS_CANOPY.lamp.z
    );
    scene.add(this.upperGlassPoint);

    this.upperTinPoint = new THREE.PointLight('#ffb56e', 8.2, 8.2, 1.85);
    this.upperTinPoint.position.set(
      TIN_CANOPY.lamp.x + 0.15,
      TIN_CANOPY.lamp.y + 0.48 + CABIN_LIFT,
      TIN_CANOPY.lamp.z + 0.08
    );
    scene.add(this.upperTinPoint);

    this.upperStairPoint = new THREE.PointLight('#ffb770', 4.2, 5.8, 2);
    this.upperStairPoint.position.set(
      STAIRS_UP.minX + 0.16,
      UPPER_DECK_Y + 1.25,
      STAIRS_UP.landingMinZ + 0.22
    );
    scene.add(this.upperStairPoint);

    // Under-deck sandy cove table lantern + hanging eave lantern + alcove rock bounce + stair lights.
    this.coveLampPoint = new THREE.PointLight('#ffba73', 9.2, 11.5, 1.75);
    this.coveLampPoint.position.set(BEACH_COVE.lamp.x, BEACH_COVE.lamp.y, BEACH_COVE.lamp.z);
    scene.add(this.coveLampPoint);

    this.coveUnderDeckFill = new THREE.PointLight('#ffb66b', 9.6, 13.5, 1.55);
    this.coveUnderDeckFill.position.set(
      BEACH_COVE.eaveLamp.x,
      BEACH_COVE.eaveLamp.y - 0.08,
      BEACH_COVE.eaveLamp.z
    );
    scene.add(this.coveUnderDeckFill);

    this.coveAlcoveFill = new THREE.PointLight('#ffa95e', 4.6, 9.2, 1.7);
    this.coveAlcoveFill.position.set(-0.35, 3.35, -0.45);
    scene.add(this.coveAlcoveFill);

    this.beachStairPoint = new THREE.PointLight('#ffb870', 4.8, 7.6, 2);
    this.beachStairPoint.position.set(
      STAIRS_BEACH.midMaxX - 0.05,
      STAIRS_BEACH.midY + 1.15,
      STAIRS_BEACH.midMinZ + 0.05
    );
    scene.add(this.beachStairPoint);

    this.beachGatePoint = new THREE.PointLight('#ffb870', 4.2, 6.0, 2);
    this.beachGatePoint.position.set(DECK.minX + 0.12, DECK.topY + 1.32 + CABIN_LIFT, STAIRS_BEACH.gateMinZ);
    scene.add(this.beachGatePoint);

    this.lampAnchors = {
      porch: new THREE.Vector3(PORCH.smallLamp.x, PORCH.smallLamp.y + 0.06 + CABIN_LIFT, PORCH.smallLamp.z),
      eave: new THREE.Vector3(PORCH.hangingLamp.x, PORCH.hangingLamp.y + 0.05 + CABIN_LIFT, PORCH.hangingLamp.z),
      table: new THREE.Vector3(tableAnchor.x, tableAnchor.y + 0.15 + CABIN_LIFT, tableAnchor.z),
      interior: new THREE.Vector3(INTERIOR_LAMP.x, 5.98 + CABIN_LIFT, INTERIOR_LAMP.z),
      stove: new THREE.Vector3(STOVE_LIGHT.x, STOVE_LIGHT.y + CABIN_LIFT, STOVE_LIGHT.z),
      cove: new THREE.Vector3(BEACH_COVE.lamp.x, BEACH_COVE.lamp.y + 0.08, BEACH_COVE.lamp.z),
      coveEave: new THREE.Vector3(BEACH_COVE.eaveLamp.x, BEACH_COVE.eaveLamp.y, BEACH_COVE.eaveLamp.z),
      burlap: new THREE.Vector3(BURLAP_CANOPY.lamp.x, BURLAP_CANOPY.lamp.y + 0.08, BURLAP_CANOPY.lamp.z),
      burlapCanopy: new THREE.Vector3(BURLAP_CANOPY.table.x, BURLAP_CANOPY.floorY + 2.25, BURLAP_CANOPY.table.z),
      raft: new THREE.Vector3(REFUGE_RAFT_COVE.raft.lamp.x, REFUGE_RAFT_COVE.raft.lamp.y, REFUGE_RAFT_COVE.raft.lamp.z),
      refugeShore: new THREE.Vector3(REFUGE_RAFT_COVE.shoreLamp.x, REFUGE_RAFT_COVE.shoreLamp.y, REFUGE_RAFT_COVE.shoreLamp.z),
    };
  }

  setScenePreset(preset) {
    this.preset = preset;
    const L = preset.lights || {};
    this.base.hemiIntensity = L.hemiIntensity ?? 0.55;
    this.base.moonIntensity = L.moonIntensity ?? 0.85;
    this.base.refugeKey = L.refugeKey ?? 0;
    this.base.refugeFill = L.refugeFill ?? 0;
    this.base.landingFill = L.landingFill ?? 0;
    this.base.sunIntensity = L.sunIntensity ?? 0;
    this.base.porch = L.porch ?? 1;
    this.base.interior = L.interior ?? 1;
    this.base.stove = L.stove ?? 0.5;
    if (L.hemiSky) this.hemi.color.set(L.hemiSky);
    if (L.hemiGround) this.hemi.groundColor.set(L.hemiGround);
    if (L.moonColor) this.moon.color.set(L.moonColor);
    if (L.sunColor) this.sun.color.set(L.sunColor);
    if (L.lampOn !== undefined) this.lampOn = !!L.lampOn;

    if (preset.windows) {
      this.hut.windows.uniforms.uRain.value = preset.windows.rain ?? 0.8;
      this.hut.windows.uniforms.uDay.value = preset.windows.day ?? 0;
    }
    if (preset.rain) {
      this.porch.puddleUniforms.uRain.value = preset.weather?.rain ?? 0.8;
      this.porch.puddleUniforms.uSky.value.set(preset.puddleSky || '#243b45');
      this.porch.puddleUniforms.uLampColor.value.set(preset.rain.lampColor || '#ffb46e');
    }
    // Window glow is dominated by the interior lamp colour.
    this.hut.windows.uniforms.uWarmColor.value.set(preset.rain?.lampColor || '#ffb066');
    this.porch.puddleUniforms.uLampIntensity.value = this.lampOn ? this.base.porch : 0.1;
  }

  setLamp(on) {
    this.lampOn = !!on;
    if (this.preset && this.preset.rain) {
      this.porch.puddleUniforms.uLampIntensity.value = this.lampOn ? this.base.porch : 0.08;
    }
  }

  toggleLamp() {
    this.setLamp(!this.lampOn);
    return this.lampOn;
  }

  setWindow(open) {
    this.windowOpen = !!open;
    this.hut.setWindow(this.windowOpen);
    return this.windowOpen;
  }

  toggleWindow() {
    return this.setWindow(!this.windowOpen);
  }

  setUmbrellaOpen(open) {
    this.umbrellaOpen = !!open;
    this.porch.setUmbrellaOpen(this.umbrellaOpen);
    return this.umbrellaOpen;
  }

  toggleUmbrella() {
    return this.setUmbrellaOpen(!this.umbrellaOpen);
  }

  setPersonalUmbrella(open) {
    this.personalUmbrellaOpen = !!open;
    this.personalUmbrella.setOpen(this.personalUmbrellaOpen);
    return this.personalUmbrellaOpen;
  }

  togglePersonalUmbrella() {
    return this.setPersonalUmbrella(!this.personalUmbrellaOpen);
  }

  update(dt, { camera, flash = 0, wind = 0.7, rain = 0.8, scenePreset = null, sitting = false, active = true, ocean = null } = {}) {
    this.time += dt;
    this.flash = flash;
    const t = this.time;
    const p = scenePreset || this.preset || { lights: this.base, weather: { rain } };
    const lights = p.lights || this.base;

    // Flicker: lamps breathe, the stove has a faster, redder pulse.
    const lampFlicker = 0.94 + Math.sin(t * 8.7) * 0.025 + Math.sin(t * 19.1 + 0.3) * 0.018 + Math.sin(t * 3.1) * 0.012;
    const stoveFlicker = 0.8 + Math.sin(t * 11.3) * 0.08 + Math.sin(t * 23.7 + 1.1) * 0.055 + Math.random() * 0.035;
    const lampScale = this.lampOn ? 1 : 0;

    this.hemi.intensity = this.base.hemiIntensity * (1 + flash * 0.36);
    this.moon.intensity = this.base.moonIntensity * (1 + flash * 0.28);
    this.sun.intensity = this.base.sunIntensity;
    this.flashLight.intensity = flash * 8.5;
    this.flashLight.color.setRGB(0.78, 0.88, 1.0);
    this.refugeKey.intensity = this.base.refugeKey * (1 + flash * 0.35);
    this.refugeFill.intensity = this.base.refugeFill * (1 + flash * 0.22);
    this.landingFill.intensity = this.base.landingFill * (0.94 + Math.sin(t * 7.7) * 0.04 + Math.sin(t * 17.1) * 0.025);

    this.porchSpot.intensity = 28 * this.base.porch * lampScale * lampFlicker;
    this.porchPoint.intensity = 6.5 * this.base.porch * lampScale * lampFlicker;
    this.porchTablePoint.intensity = 6.5 * this.base.porch * lampScale * (0.9 + lampFlicker * 0.1);
    this.interiorSpot.intensity = 18.5 * this.base.interior * lampScale * lampFlicker;
    this.interiorPoint.intensity = 5.4 * this.base.interior * lampScale * lampFlicker;
    this.tablePoint.intensity = 2.2 * this.base.interior * lampScale * lampFlicker;
    this.stovePoint.intensity = 5.6 * this.base.stove * (0.5 + stoveFlicker * 0.72);
    this.stovePoint.color.setRGB(1.0, 0.42 + stoveFlicker * 0.09, 0.18);
    this.upperGlassPoint.intensity = 7.4 * this.base.porch * lampScale * lampFlicker;
    this.upperTinPoint.intensity = 7.6 * this.base.porch * lampScale * (0.94 + lampFlicker * 0.06);
    this.upperStairPoint.intensity = 4.2 * this.base.porch * lampScale * lampFlicker;
    this.coveLampPoint.intensity = 9.6 * Math.max(0.7, this.base.porch) * lampScale * lampFlicker;
    this.coveUnderDeckFill.intensity = 9.8 * Math.max(0.7, this.base.porch) * lampScale * (0.94 + lampFlicker * 0.06);
    this.coveAlcoveFill.intensity = 4.6 * Math.max(0.7, this.base.porch) * lampScale * lampFlicker;
    this.beachStairPoint.intensity = 4.8 * Math.max(0.65, this.base.porch) * lampScale * lampFlicker;
    this.beachGatePoint.intensity = 4.2 * Math.max(0.6, this.base.porch) * lampScale * lampFlicker;

    // Windows: warm from inside, dirty with rain, brighter in daylight.
    this.hut.windows.uniforms.uTime.value += dt;
    this.hut.windows.uniforms.uFlash.value = flash;
    this.hut.windows.uniforms.uWarmth.value = (0.18 + this.base.interior * 0.82) * (this.lampOn ? 1 : 0.12);
    this.hut.windows.uniforms.uRain.value = p.windows?.rain ?? 0.8;

    // Puddles reflect the sky and the lamp; lightning makes them mirrors.
    this.porch.puddleUniforms.uTime.value += dt;
    this.porch.puddleUniforms.uFlash.value = flash;
    this.porch.puddleUniforms.uLampIntensity.value = (this.lampOn ? this.base.porch : 0.08) * (1 + flash * 0.5);

    this.hut.setWindowFlash(flash);
    this.hut.update(dt, {
      wind,
      lamp: (this.lampOn ? this.base.interior : 0.08) * lampFlicker,
      stove: this.base.stove,
      rain,
      flash,
      day: p.windows?.day ?? 0,
    });
    this.porch.update(dt, {
      wind,
      lamp: (this.lampOn ? this.base.porch : 0.05) * lampFlicker,
      rain,
    });
    this.bridge.update(dt, { time: t, wind: clamp(wind * 1.8, 0, 1.5), rain });
    let waterY = 0;
    let waterSlopeX = 0;
    let waterSlopeZ = 0;
    if (ocean?.sampleHeight) {
      const rx = REFUGE_RAFT_COVE.raft.x;
      const rz = REFUGE_RAFT_COVE.raft.z;
      const hC = ocean.sampleHeight(rx, rz);
      const hPx = ocean.sampleHeight(rx + 1.4, rz);
      const hMx = ocean.sampleHeight(rx - 1.4, rz);
      const hPz = ocean.sampleHeight(rx, rz + 1.8);
      const hMz = ocean.sampleHeight(rx, rz - 1.8);
      // 5-point hull-averaged water elevation filters tiny ripples so the 4.5m boat floats smoothly!
      waterY = (hC * 2 + hPx + hMx + hPz + hMz) / 6;
      waterSlopeX = (hPx - hMx) / 2.8;
      waterSlopeZ = (hPz - hMz) / 3.6;
    }
    this.refuge.update(dt, { time: t, wind, rain, flash, waterY, waterSlopeX, waterSlopeZ });
    this.island.update?.(dt, { time: t, day: p.windows?.day ?? 0, flash, rain, lampOn: this.lampOn });

    return { lampOn: this.lampOn };
  }

  getRaftDeltaY() {
    return this.refuge?.getRaftDeltaY?.() || 0;
  }

  dispose() {
    this.island.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
  }
}
