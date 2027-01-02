import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import {
  M, CITY_KIT, AMER_KIT, WATER_Y, AMER_OFFSET,
  buildWorld, getZoneName, createRotatedOBB,
} from './world.js';
import {
  CHAR_BASES, SKIN_PRESETS, EYE_PRESETS, HAIR_COLORS, CLOTH_COLORS, CUSTOM_DEFAULTS,
  buildCustomizedModel, makeNameplateSprite,
} from './avatar.js';
import { createMultiplayerClient } from './mp.js';

const $ = id => document.getElementById(id);
const V = THREE.Vector3;

/* Renderer, Scene, Camera, Lighting */
const isTouchDevice = () => matchMedia('(hover: none) and (pointer: coarse)').matches || document.body.classList.contains('touchMode');
function tryPointerLock() {
  if (!isTouchDevice() && document.pointerLockElement !== renderer.domElement) {
    try { renderer.domElement.requestPointerLock?.(); } catch {}
  }
}
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.LinearToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9cc4e4);
scene.fog = new THREE.Fog(0x9cc4e4, 70, 260);
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.35, 340);

scene.add(new THREE.HemisphereLight(0xdcecff, 0x55503f, 1.7));
const sun = new THREE.DirectionalLight(0xfff0d0, 2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, far: 190 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

function syncViewport() {
  const w = Math.max(1, Math.round(window.visualViewport?.width || innerWidth));
  const h = Math.max(1, Math.round(window.visualViewport?.height || innerHeight));
  const pr = cfg?.qual === 'low' ? 1 : cfg?.qual === 'high' ? Math.min(devicePixelRatio, 2) : Math.min(devicePixelRatio, 1.5);
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', syncViewport);
window.visualViewport?.addEventListener('resize', syncViewport);
addEventListener('orientationchange', () => { setTimeout(syncViewport, 80); setTimeout(syncViewport, 280); });

/* Settings & Menu State */
const cfg = Object.assign({
  traffic: true,
  god: false,
  subtitles: true,
  voices: true,
  vol: 0.8,
  qual: 'med',
  shadows: true,
  fog: 260,
  sens: 1.0,
}, JSON.parse(localStorage.getItem('freecity_cfg') || '{}'));
let menuOpen = false, dmgFlashT = 0, toastT = 0;
function saveCfg() { try { localStorage.setItem('freecity_cfg', JSON.stringify(cfg)); } catch {} }
function showToast(msg, dur = 2.4) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.style.opacity = '1';
  toastT = dur;
}
function applySettings() {
  if (listener) listener.setMasterVolume(cfg.vol);
  renderer.shadowMap.enabled = cfg.shadows;
  sun.castShadow = cfg.shadows;
  scene.fog.far = cfg.fog;
  scene.fog.near = Math.max(40, cfg.fog * 0.28);
  camera.far = cfg.fog + 90;
  syncViewport();
}

/* Audio */
const listener = new THREE.AudioListener();
camera.add(listener);
listener.setMasterVolume(cfg.vol);
const buffers = {};
const SOUND_NAMES = [
  'car_door', 'footstep', 'skid', 'horn', 'gunshot', 'jump', 'explosion',
  'boat_loop', 'plane_loop', 'heli_loop', 'arrive', 'pickup',
  'hit_person', 'hit_car', 'hit_bike', 'hit_wall', 'hit_bin', 'hit_sign',
  'hit_signal', 'hit_metal', 'hit_wood', 'hit_glass', 'hit_bush', 'hit_tree',
  'hit_barrel', 'hit_cone', 'hit_hydrant',
  'sfx_pistol', 'sfx_deagle', 'sfx_smg', 'sfx_shotgun', 'sfx_rifle',
  'sfx_sniper', 'sfx_melee', 'sfx_cash', 'sfx_siren', 'sfx_busted',
];
const audioLoader = new THREE.AudioLoader();
for (const n of SOUND_NAMES) {
  audioLoader.load(`main/sounds/${n}.wav`, b => { buffers[n] = b; }, undefined, () => {});
}
const sfxNetCool = new Map();
function play(n, vol = 0.6, at = null, sync = true) {
  if (!buffers[n] || listener.context.state !== 'running') return;
  const a = at ? new THREE.PositionalAudio(listener) : new THREE.Audio(listener);
  a.setBuffer(buffers[n]).setVolume(vol);
  if (at) { a.setRefDistance(10); a.position.copy(at); scene.add(a); a.updateMatrixWorld(); }
  a.onEnded = () => { a.isPlaying = false; a.disconnect(); a.removeFromParent(); };
  a.play();
  if (sync && mp?.status.roomCode && n && n !== 'gunshot') {
    const nowMs = performance.now();
    const gap = n === 'footstep' ? 380 : 90;
    if ((sfxNetCool.get(n) || 0) < nowMs) {
      sfxNetCool.set(n, nowMs + gap);
      const pos = at || player?.root?.position;
      if (pos) {
        mp.sendEvent({
          kind: 'sfx',
          n,
          v: +Math.min(1, vol).toFixed(2),
          x: +pos.x.toFixed(1),
          y: +pos.y.toFixed(1),
          z: +pos.z.toFixed(1),
        });
      }
    }
  }
}

let engineLoop = null, engineLoopName = '';
function updateEngineAudio(activeVehicle) {
  const want = !activeVehicle ? '' : activeVehicle.kind === 'boat' ? 'boat_loop' : activeVehicle.kind === 'plane' ? 'plane_loop' : activeVehicle.kind === 'heli' ? 'heli_loop' : '';
  if (want !== engineLoopName) {
    if (engineLoop) { try { engineLoop.stop(); engineLoop.disconnect(); } catch {} engineLoop = null; }
    engineLoopName = want;
    if (want && buffers[want] && listener.context.state === 'running') {
      engineLoop = new THREE.Audio(listener);
      engineLoop.setBuffer(buffers[want]).setLoop(true).setVolume(0.25);
      engineLoop.play();
    }
  }
  if (engineLoop && activeVehicle) {
    const ratio = Math.min(1, Math.abs(activeVehicle.speed) / Math.max(1, activeVehicle.max));
    engineLoop.setVolume(0.16 + ratio * 0.35);
    engineLoop.setPlaybackRate(0.85 + ratio * 0.6);
  }
}

let remoteEngineLoop = null, remoteEngineName = '';
function updateRemoteVehicleAudio() {
  if (driving || !mp?.status.roomCode || listener.context.state !== 'running') {
    if (remoteEngineLoop) { try { remoteEngineLoop.stop(); remoteEngineLoop.disconnect(); } catch {} remoteEngineLoop = null; remoteEngineName = ''; }
    return;
  }
  let bestDist = 52, bestVeh = null;
  for (const v of vehicles) {
    if (!v.remoteDriver || v.dead > 0) continue;
    if (v.kind !== 'heli' && v.kind !== 'boat' && v.kind !== 'plane') continue;
    const d = v.root.position.distanceTo(camera.position);
    if (d < bestDist) { bestDist = d; bestVeh = v; }
  }
  const want = !bestVeh ? '' : bestVeh.kind === 'boat' ? 'boat_loop' : bestVeh.kind === 'plane' ? 'plane_loop' : 'heli_loop';
  if (want !== remoteEngineName) {
    if (remoteEngineLoop) { try { remoteEngineLoop.stop(); remoteEngineLoop.disconnect(); } catch {} remoteEngineLoop = null; }
    remoteEngineName = want;
    if (want && buffers[want]) {
      remoteEngineLoop = new THREE.Audio(listener);
      remoteEngineLoop.setBuffer(buffers[want]).setLoop(true).setVolume(0.05);
      remoteEngineLoop.play();
    }
  }
  if (remoteEngineLoop && bestVeh) {
    const atten = Math.max(0, 1 - bestDist / 52);
    remoteEngineLoop.setVolume(0.28 * atten * atten);
  }
}

/* Voice clips + subtitle toast */
const voiceAudio = new Audio();
let voiceCool = 0, subT = 0;
function speak(prefix, force = false, netBroadcast = true) {
  if (!cfg.voices) return;
  if (!force && voiceCool > 0) return;
  voiceCool = 2.6;
  const maxIdx = /_bye$/.test(prefix) ? 2 : 3;
  const idx = 1 + Math.floor(Math.random() * maxIdx);
  voiceAudio.src = `main/voices/${prefix}_${idx}.mp3`;
  voiceAudio.volume = 0.6 * cfg.vol;
  voiceAudio.play().catch(() => {});
  const text = window.SAY?.[prefix]?.[idx - 1];
  const el = $('sub');
  if (el && text && cfg.subtitles) {
    el.textContent = text;
    el.style.opacity = '1';
    subT = 2.8;
  }
  if (netBroadcast && mp?.status.roomCode && player?.root?.position) {
    const p = player.root.position;
    mp.sendEvent({ kind: 'voice', prefix, x: +p.x.toFixed(1), y: +p.y.toFixed(1), z: +p.z.toFixed(1) });
  }
}

function toggleMenu(force = null, openTab = null) {
  menuOpen = force !== null ? force : !menuOpen;
  const menuEl = $('menu');
  menuEl?.classList.toggle('open', menuOpen);
  if (openTab) {
    document.querySelectorAll('.mTabs button, .mSec').forEach(el => el.classList.remove('act'));
    document.querySelector(`.mTabs button[data-tab="${openTab}"]`)?.classList.add('act');
    $('tab-' + openTab)?.classList.add('act');
  }
  const inCharTab = menuOpen && $('tab-char')?.classList.contains('act');
  menuEl?.classList.toggle('charPreview', !!inCharTab);
  if (menuOpen) {
    for (const k in keys) keys[k] = false;
    if (document.pointerLockElement) document.exitPointerLock();
  }
}

/* Input */
const keys = {};
let yaw = Math.PI / 2, pitch = 0, freeCam = false, ready = false;
const WARPS = {
  Digit1: [-4, -4, 'Downtown City'],
  Digit2: [-57, 18, 'Harbour & Cruisers'],
  Digit3: [-64, -8, 'River Arch Bridge'],
  Digit4: [-168, -8, 'Americana Desert'],
  Digit5: [116, 48, 'East Airport'],
  Digit6: [6, -110, 'Central Train Station'],
  Digit7: [-60, 120, 'Outer Ocean Ferry Pier'],
  Digit8: [30, 119, 'City Hospital'],
  Digit9: [76, 119, 'Police Station'],
  Digit0: [-180, 50, 'Americana Gun Shop'],
};
function press(k) {
  listener.context.resume();
  if (k === 'KeyM') { toggleMenu(); return; }
  if (k === 'KeyB') { toggleShopModal(); return; }
  if (menuOpen || shopOpen) return;
  if (k === 'KeyR') { cycleWeapon(); return; }
  if (k === 'KeyT' && ready && mp?.status.roomCode) {
    const ci = $('chatIn');
    if (ci) {
      $('chatWrap')?.classList.add('show');
      ci.classList.add('open');
      ci.focus();
    }
    return;
  }
  keys[k] = true;
  if (k === 'KeyF') toggleVehicle();
  if (k === 'KeyE') toggleDoors();
  if (k === 'KeyC' || k === 'KeyV') { freeCam = !freeCam; if ($('optCam')) $('optCam').value = freeCam ? 'free' : 'follow'; if (!freeCam && player) yaw = player.root.rotation.y; }
  if (k === 'KeyH' && driving) {
    play('horn');
    for (const n of npcs) {
      if (!n.dead && n.root.position.distanceTo(player.root.position) < 12) {
        speak(n.isFemale ? 'female_angry' : 'male_angry');
        break;
      }
    }
  }
  if (WARPS[k] && !driving) {
    const [wx, wz, label] = WARPS[k];
    player.root.position.set(wx, world.getGroundHeight(wx, wz) + 0.2, wz);
    player.vy = 0;
    vel.set(0, 0, 0);
    play('arrive', 0.45);
    showToast(label, 1.8);
  }
}
addEventListener('keydown', e => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    if (e.code === 'Escape') {
      document.activeElement.blur();
      $('chatIn')?.classList.remove('open');
    }
    return;
  }
  if (e.code === 'KeyT' && !e.repeat && ready && !menuOpen && mp?.status.roomCode) {
    e.preventDefault();
    press('KeyT');
    return;
  }
  if (e.code === 'Space' || e.ctrlKey) e.preventDefault();
  if (!e.repeat && ready) press(e.code);
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
function look(dx, dy) { yaw -= dx * 0.0025 * cfg.sens; pitch = THREE.MathUtils.clamp(pitch + dy * 0.002 * cfg.sens, -0.5, 0.9); }
renderer.domElement.addEventListener('pointerdown', e => {
  listener.context.resume();
  if (menuOpen || e.pointerType !== 'mouse') return;
  if (document.pointerLockElement) keys.Mouse = true;
  else tryPointerLock();
});
addEventListener('pointerup', e => { if (e.pointerType === 'mouse') keys.Mouse = false; });
addEventListener('mousemove', e => { if (document.pointerLockElement) look(e.movementX, e.movementY); });

/* Touch / Mobile Virtual Stick & Camera Drag (preserves full desktop keyboard + mouse) */
const joy = { x: 0, y: 0, pid: null };
const enableTouchUI = () => {
  if (!document.body.classList.contains('touchMode')) {
    document.body.classList.add('touchMode');
  }
};
if (matchMedia('(hover: none) and (pointer: coarse)').matches) enableTouchUI();
let drag = null;
renderer.domElement.addEventListener('touchstart', e => {
  enableTouchUI();
  listener.context.resume();
  if (drag === null && e.changedTouches.length) {
    const t = e.changedTouches[0];
    drag = { id: t.identifier, x: t.clientX, y: t.clientY };
  }
}, { passive: true });
renderer.domElement.addEventListener('touchmove', e => {
  for (const t of e.changedTouches) if (drag && t.identifier === drag.id) {
    const scale = 720 / Math.max(360, innerWidth);
    look((t.clientX - drag.x) * scale * 1.4, (t.clientY - drag.y) * scale * 1.4);
    drag.x = t.clientX; drag.y = t.clientY;
  }
}, { passive: true });
const clearDrag = e => {
  for (const t of e.changedTouches) if (drag && t.identifier === drag.id) drag = null;
};
renderer.domElement.addEventListener('touchend', clearDrag, { passive: true });
renderer.domElement.addEventListener('touchcancel', clearDrag, { passive: true });

const joyWrap = $('joyWrap'), joyKnob = $('joyKnob');
if (joyWrap && joyKnob) {
  const updateJoy = (cx, cy) => {
    const r = joyWrap.getBoundingClientRect();
    const maxR = Math.max(24, r.width * 0.42);
    let dx = cx - (r.left + r.width / 2);
    let dy = cy - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
    joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    const nx = dx / maxR, ny = -dy / maxR;
    joy.x = Math.abs(nx) < 0.12 ? 0 : nx;
    joy.y = Math.abs(ny) < 0.12 ? 0 : ny;
  };
  const resetJoy = () => { joy.pid = null; joy.x = 0; joy.y = 0; joyKnob.style.transform = 'translate(0px, 0px)'; };
  joyWrap.addEventListener('pointerdown', e => {
    e.preventDefault();
    enableTouchUI();
    listener.context.resume();
    joy.pid = e.pointerId;
    joyWrap.setPointerCapture?.(e.pointerId);
    updateJoy(e.clientX, e.clientY);
  });
  joyWrap.addEventListener('pointermove', e => { if (joy.pid === e.pointerId) updateJoy(e.clientX, e.clientY); });
  joyWrap.addEventListener('pointerup', e => { if (joy.pid === e.pointerId) resetJoy(); });
  joyWrap.addEventListener('pointercancel', e => { if (joy.pid === e.pointerId) resetJoy(); });
}

for (const b of document.querySelectorAll('#touch button')) {
  const activePids = new Set();
  const rel = e => {
    activePids.delete(e.pointerId);
    if (!activePids.size) { keys[b.dataset.k] = false; b.classList.remove('down'); }
  };
  b.addEventListener('pointerdown', e => {
    e.preventDefault();
    enableTouchUI();
    listener.context.resume();
    activePids.add(e.pointerId);
    b.setPointerCapture?.(e.pointerId);
    b.classList.add('down');
    if (ready) press(b.dataset.k);
  });
  b.addEventListener('pointerup', rel);
  b.addEventListener('pointercancel', rel);
}

/* Loading */
const manager = new THREE.LoadingManager(), loader = new GLTFLoader(manager);
let done = 0;
const TOTAL = 68;
function load(path) {
  return new Promise(res => {
    const end = g => { $('fill').style.width = Math.min(100, (++done / TOTAL * 100)) + '%'; res(g); };
    loader.load(path, g => { $('msg').textContent = 'Loaded ' + path.split('/').pop(); end(g); }, undefined, e => { console.warn('failed', path, e); end(null); });
  });
}
function prep(o) {
  o.traverse(c => {
    if (c.isMesh) {
      c.castShadow = c.receiveShadow = true;
      if (c.isSkinnedMesh) c.frustumCulled = false;
      if (!c.material) c.material = new THREE.MeshStandardMaterial();
    }
  });
}

/* World & State */
let world;
let player, gun, flash, gunKick = 0, camKick = 0, cool = 0, stepT = 0;
const vel = new V(), npcs = [], vehicles = [], trains = [], particles = [], impacts = [];
let driving = null, mySeatIdx = 0;
let vehAnim = null;
let camTargetY = null;
let charBank = {};
let customProfile = Object.assign({}, CUSTOM_DEFAULTS, JSON.parse(localStorage.getItem('freecity_profile') || '{}'));
const remotePlayers = new Map();
let mp = null;
let netSendT = 0, worldSendT = 0;

/* Weapons, Cash, Gun Shop & GTA Wanted / Police System */
const WEAPONS = [
  { id: 'ThirdPersonM9', name: 'M9 Pistol', cat: 'pistol', price: 0, dmg: 22, cool: 0.24, range: 90, pellets: 1, spread: 0.01, snd: 'sfx_pistol' },
  { id: 'ThirdPersonG18', name: 'G18 Auto', cat: 'pistol', price: 250, dmg: 18, cool: 0.11, range: 85, pellets: 1, spread: 0.02, snd: 'sfx_pistol' },
  { id: 'ThirdPersonDesertEagle', name: 'Desert Eagle', cat: 'pistol', price: 550, dmg: 48, cool: 0.38, range: 110, pellets: 1, spread: 0.008, snd: 'sfx_deagle' },
  { id: 'ThirdPersonM1917', name: 'M1917 Revolver', cat: 'pistol', price: 420, dmg: 42, cool: 0.35, range: 100, pellets: 1, spread: 0.01, snd: 'sfx_deagle' },
  { id: 'ThirdPersonMiniUzi', name: 'Mini Uzi', cat: 'smg', price: 750, dmg: 19, cool: 0.09, range: 85, pellets: 1, spread: 0.026, snd: 'sfx_smg' },
  { id: 'ThirdPersonM1014', name: 'M1014 Shotgun', cat: 'smg', price: 1100, dmg: 16, cool: 0.58, range: 48, pellets: 6, spread: 0.065, snd: 'sfx_shotgun' },
  { id: 'ThirdPersonM1873', name: 'M1873 Lever', cat: 'smg', price: 950, dmg: 46, cool: 0.48, range: 85, pellets: 2, spread: 0.025, snd: 'sfx_shotgun' },
  { id: 'ThirdPersonAK47', name: 'AK-47', cat: 'rifle', price: 1500, dmg: 30, cool: 0.13, range: 120, pellets: 1, spread: 0.016, snd: 'sfx_rifle' },
  { id: 'ThirdPersonM4A1', name: 'M4A1 Carbine', cat: 'rifle', price: 1700, dmg: 28, cool: 0.11, range: 125, pellets: 1, spread: 0.012, snd: 'sfx_rifle' },
  { id: 'ThirdPersonSCARL', name: 'SCAR-L', cat: 'rifle', price: 1950, dmg: 32, cool: 0.12, range: 130, pellets: 1, spread: 0.011, snd: 'sfx_rifle' },
  { id: 'ThirdPersonGROZA', name: 'GROZA', cat: 'rifle', price: 1850, dmg: 31, cool: 0.12, range: 115, pellets: 1, spread: 0.015, snd: 'sfx_rifle' },
  { id: 'AN94  ', name: 'AN-94', cat: 'rifle', price: 1600, dmg: 29, cool: 0.12, range: 120, pellets: 1, spread: 0.013, snd: 'sfx_rifle' },
  { id: 'G36  ', name: 'G36C', cat: 'rifle', price: 1650, dmg: 28, cool: 0.115, range: 120, pellets: 1, spread: 0.013, snd: 'sfx_rifle' },
  { id: 'M249  ', name: 'M249 LMG', cat: 'rifle', price: 2800, dmg: 26, cool: 0.085, range: 130, pellets: 1, spread: 0.022, snd: 'sfx_rifle' },
  { id: 'ThirdPersonM14', name: 'M14 DMR', cat: 'sniper', price: 2200, dmg: 56, cool: 0.34, range: 160, pellets: 1, spread: 0.005, snd: 'sfx_sniper' },
  { id: 'ThirdPersonKAR98K', name: 'Kar98k', cat: 'sniper', price: 2400, dmg: 78, cool: 0.65, range: 185, pellets: 1, spread: 0.003, snd: 'sfx_sniper' },
  { id: 'ThirdPersonM24', name: 'M24 Sniper', cat: 'sniper', price: 2900, dmg: 88, cool: 0.72, range: 200, pellets: 1, spread: 0.002, snd: 'sfx_sniper' },
  { id: 'ThirdPersonAWP', name: 'AWP Magnum', cat: 'sniper', price: 3600, dmg: 110, cool: 0.85, range: 220, pellets: 1, spread: 0.001, snd: 'sfx_sniper' },
  { id: 'ThirdPersonM82B', name: 'M82B .50 Cal', cat: 'sniper', price: 4500, dmg: 135, cool: 0.92, range: 240, pellets: 1, spread: 0.001, snd: 'sfx_sniper' },
  { id: 'ThirdPersonKnife_01', name: 'Combat Knife', cat: 'melee', price: 0, dmg: 34, cool: 0.32, range: 3.4, pellets: 1, spread: 0, snd: 'sfx_melee', melee: true },
  { id: 'ThirdPersonKnife_02', name: 'Tactical Knife', cat: 'melee', price: 120, dmg: 40, cool: 0.30, range: 3.5, pellets: 1, spread: 0, snd: 'sfx_melee', melee: true },
  { id: 'ThirdPersonKnife_03', name: 'Bowie Blade', cat: 'melee', price: 180, dmg: 45, cool: 0.32, range: 3.6, pellets: 1, spread: 0, snd: 'sfx_melee', melee: true },
  { id: 'ThirdPersonBaseballBat', name: 'Baseball Bat', cat: 'melee', price: 220, dmg: 48, cool: 0.38, range: 3.8, pellets: 1, spread: 0, snd: 'sfx_melee', melee: true },
  { id: 'ThirdPersonPoliceBaton_02', name: 'Police Baton', cat: 'melee', price: 260, dmg: 50, cool: 0.35, range: 3.7, pellets: 1, spread: 0, snd: 'sfx_melee', melee: true },
  { id: 'ThirdPersonHammer_01', name: 'Hammer', cat: 'melee', price: 240, dmg: 52, cool: 0.40, range: 3.6, pellets: 1, spread: 0, snd: 'sfx_melee', melee: true },
  { id: 'ThirdPersonPan', name: 'Iron Pan', cat: 'melee', price: 300, dmg: 55, cool: 0.42, range: 3.6, pellets: 1, spread: 0, snd: 'sfx_melee', melee: true },
  { id: 'ThirdPersonShovel', name: 'Trench Shovel', cat: 'melee', price: 340, dmg: 58, cool: 0.44, range: 3.9, pellets: 1, spread: 0, snd: 'sfx_melee', melee: true },
  { id: 'ThirdPersonPickAxe', name: 'Pickaxe', cat: 'melee', price: 420, dmg: 64, cool: 0.46, range: 3.9, pellets: 1, spread: 0, snd: 'sfx_melee', melee: true },
  { id: 'ThirdPersonFireAxe', name: 'Fire Axe', cat: 'melee', price: 480, dmg: 70, cool: 0.48, range: 4.0, pellets: 1, spread: 0, snd: 'sfx_melee', melee: true },
  { id: 'ThirdPersonKatana_01', name: 'Katana', cat: 'melee', price: 650, dmg: 85, cool: 0.34, range: 4.2, pellets: 1, spread: 0, snd: 'sfx_melee', melee: true },
];
const WEAPON_MAP = new Map(WEAPONS.map(w => [w.id, w]));
const weaponBank = {};
let money = Math.max(0, Number(localStorage.getItem('freecity_cash') || 350));
let ownedWeapons = new Set(JSON.parse(localStorage.getItem('freecity_weps') || '["ThirdPersonM9","ThirdPersonKnife_01"]'));
if (!ownedWeapons.has('ThirdPersonM9')) ownedWeapons.add('ThirdPersonM9');
let equippedWeaponId = localStorage.getItem('freecity_eqwep') || 'ThirdPersonM9';
if (!WEAPON_MAP.has(equippedWeaponId) || !ownedWeapons.has(equippedWeaponId)) equippedWeaponId = 'ThirdPersonM9';
let wanted = 0, wantedTimer = 0, bustProg = 0, sirenCool = 0, crimeCount = 0, crimeDecayT = 0, shopOpen = false, shopCat = 'all';

const getEquippedWeapon = () => WEAPON_MAP.get(equippedWeaponId) || WEAPONS[0];
function saveArsenal() {
  try {
    localStorage.setItem('freecity_cash', String(Math.round(money)));
    localStorage.setItem('freecity_weps', JSON.stringify([...ownedWeapons]));
    localStorage.setItem('freecity_eqwep', equippedWeaponId);
  } catch {}
}
function updateEconomyHUD() {
  if ($('cashLbl')) $('cashLbl').textContent = '$' + Math.round(money).toLocaleString();
  if ($('shopCashLbl')) $('shopCashLbl').textContent = '$' + Math.round(money).toLocaleString();
  if ($('wantedLbl')) {
    $('wantedLbl').textContent = '★'.repeat(wanted) + '☆'.repeat(5 - wanted);
    $('wantedLbl').style.color = wanted > 0 ? '#ff4444' : '#ffd21f';
  }
  const w = getEquippedWeapon();
  if ($('wepLbl')) $('wepLbl').textContent = `${w.melee ? '🔪' : '🔫'} ${w.name} (R: Switch)`;
}
function awardCash(amount, reason = '') {
  if (!amount || amount <= 0) return;
  money += amount;
  saveArsenal();
  updateEconomyHUD();
  play('sfx_cash', 0.45, null, false);
  if (reason) showToast(`+$${amount} ${reason}`, 1.7);
}
function addCrime(stars, reason = '') {
  const prev = wanted;
  wanted = Math.min(5, Math.max(wanted + stars, stars));
  wantedTimer = 28;
  updateEconomyHUD();
  if (wanted > prev) {
    play('sfx_siren', 0.45, null, false);
    showToast(`🚨 ${'★'.repeat(wanted)} WANTED! ${reason}`, 2.4);
  }
}
function nearGunShop() {
  if (!player || !world?.gunShops?.length) return null;
  const p = player.root.position;
  for (const gs of world.gunShops) {
    if (Math.hypot(p.x - gs.counterX, p.z - gs.counterZ) < 5.5 && Math.abs(p.y - 0.13) < 3.0) return gs;
  }
  return null;
}
function renderShopModal() {
  const grid = $('shopGrid');
  if (!grid) return;
  updateEconomyHUD();
  grid.innerHTML = '';
  const list = shopCat === 'all' ? WEAPONS : WEAPONS.filter(w => w.cat === shopCat);
  for (const w of list) {
    const owned = ownedWeapons.has(w.id);
    const eq = equippedWeaponId === w.id;
    const card = document.createElement('div');
    card.className = 'shopItem' + (eq ? ' eq' : '');
    const stat = w.melee ? `Melee · DMG ${w.dmg}` : `DMG ${w.dmg} · Range ${w.range}m`;
    card.innerHTML = `<h4>${w.name}</h4><div class="meta">${stat}</div><div class="meta" style="color:${owned ? '#66ee77' : '#ffd21f'}">${owned ? 'Owned' : '$' + w.price.toLocaleString()}</div>`;
    const btn = document.createElement('button');
    if (eq) {
      btn.textContent = 'Equipped';
      btn.disabled = true;
      btn.className = 'own';
    } else if (owned) {
      btn.textContent = 'Equip';
      btn.className = 'own';
      btn.onclick = () => {
        equippedWeaponId = w.id;
        saveArsenal();
        rebuildPlayerWeapon();
        updateEconomyHUD();
        renderShopModal();
      };
    } else {
      btn.textContent = `Buy $${w.price}`;
      btn.disabled = money < w.price;
      btn.onclick = () => {
        if (money < w.price) return;
        money -= w.price;
        ownedWeapons.add(w.id);
        equippedWeaponId = w.id;
        saveArsenal();
        play('sfx_cash', 0.6, null, false);
        rebuildPlayerWeapon();
        updateEconomyHUD();
        renderShopModal();
        showToast(`Purchased & equipped ${w.name}!`, 2.0);
      };
    }
    card.appendChild(btn);
    grid.appendChild(card);
  }
}
function toggleShopModal(force = null) {
  if (force === null && !shopOpen && !nearGunShop()) {
    showToast('Visit the Americana Gun Shop after the River Bridge! (Warp 0)', 2.2);
    return;
  }
  shopOpen = force !== null ? force : !shopOpen;
  $('shopModal')?.classList.toggle('open', shopOpen);
  if (shopOpen) {
    for (const k in keys) keys[k] = false;
    if (document.pointerLockElement) document.exitPointerLock();
    renderShopModal();
  }
}
function cycleWeapon() {
  const list = WEAPONS.filter(w => ownedWeapons.has(w.id));
  if (list.length <= 1) return;
  const idx = list.findIndex(w => w.id === equippedWeaponId);
  equippedWeaponId = list[(idx + 1) % list.length].id;
  saveArsenal();
  rebuildPlayerWeapon();
  updateEconomyHUD();
  showToast(`Equipped: ${getEquippedWeapon().name}`, 1.4);
}
let previewYaw = 0.35;

/* OBB & Sphere Collision Helpers */
function pointHitsOBB(x, z, r, obb) {
  const dx = x - obb.cx, dz = z - obb.cz;
  const lx = dx * obb.cos + dz * obb.sin;
  const lz = -dx * obb.sin + dz * obb.cos;
  const cx = Math.max(-obb.hx, Math.min(obb.hx, lx));
  const cz = Math.max(-obb.hz, Math.min(obb.hz, lz));
  const ex = lx - cx, ez = lz - cz;
  return ex * ex + ez * ez < r * r;
}

function checkStaticCollision(x, z, r, yMin, yMax, isBoat = false) {
  for (const b of world.staticColliders) {
    if (isBoat ? !b.isPier : b.isPier) continue;
    // +0.35m step/roof clearance so landing or walking on a building roof never snags the building box below!
    if (yMax < b.minY || (yMin + 0.35) > b.maxY) continue;
    if (!pointHitsOBB(x, z, r, b)) continue;
    // When on/above a building's own roof terrace, ignore its parapet/trim box beneath the skids/feet
    if (!isBoat && !b.isRailing && b.maxY > 2.4 && yMin >= b.maxY - 2.2) {
      let surfY = world.getGroundHeight(x, z, yMin + 0.8);
      if (surfY <= 1.2) {
        const px = Math.max(b.cx - b.hx + 0.2, Math.min(b.cx + b.hx - 0.2, x));
        const pz = Math.max(b.cz - b.hz + 0.2, Math.min(b.cz + b.hz - 0.2, z));
        surfY = world.getGroundHeight(px, pz, yMin + 0.8);
      }
      if (surfY > 1.8 && yMin >= surfY - 0.45 && b.minY < surfY - 0.8 && b.maxY <= surfY + 2.2) continue;
    }
    return b;
  }
  return null;
}

function circles(v, x, z, a) {
  const s = Math.sin(a), c = Math.cos(a), o = Math.max(0.2, v.half - v.w);
  return [-o, -o * 0.5, 0, o * 0.5, o].map(d => [x + s * d, z + c * d]);
}

const _boatRay = new THREE.Raycaster();
function getBoatDeckAt(x, z, refY) {
  let bestY = null, bestBoat = null;
  for (const v of vehicles) {
    if (v.kind !== 'boat' || v.dead > 0) continue;
    const a = v.root.rotation.y, dx = x - v.root.position.x, dz = z - v.root.position.z;
    const lx = dx * Math.cos(a) - dz * Math.sin(a);
    const lz = dx * Math.sin(a) + dz * Math.cos(a);
    if (Math.abs(lx) > v.w + 0.35 || Math.abs(lz) > v.half + 0.35) continue;
    v.root.updateMatrixWorld(true);
    const topOrigin = refY + 0.85;
    _boatRay.ray.origin.set(x, topOrigin, z);
    _boatRay.ray.direction.set(0, -1, 0);
    _boatRay.far = Math.max(3.0, topOrigin - (WATER_Y - 1.5));
    const hits = _boatRay.intersectObject(v.model, true);
    const hit = hits.find(h => !/glass|window|glaz/i.test(h.object.name || '') && h.point.y >= v.root.position.y - 0.15);
    _boatRay.far = Infinity;
    if (hit && (bestY === null || hit.point.y > bestY)) {
      bestY = hit.point.y;
      bestBoat = v;
    }
  }
  return bestBoat ? { boat: bestBoat, y: bestY } : null;
}

function getSurfaceHeight(x, z, refY = null) {
  let y = world.getGroundHeight(x, z, refY);
  if (refY !== null) {
    const bd = getBoatDeckAt(x, z, refY);
    if (bd && bd.y > y) y = bd.y;
  }
  return y;
}

function checkCollision(x, z, r, self = null, yPos = 0.2) {
  const isBoat = self?.kind === 'boat';
  const hitBox = checkStaticCollision(x, z, r, yPos, yPos + 2.0, isBoat);
  if (hitBox) return hitBox;
  // On-foot entities collide cleanly with upright street props instead of breaking/walking through them
  if (!self && world?.dynProps) {
    for (const dp of world.dynProps) {
      const effH = propEffHalfH(dp);
      if (Math.abs(_upVec.y) < 0.7) continue;
      if (Math.abs((dp.pos.y - effH) - yPos) > 1.5) continue;
      const dx = x - dp.pos.x, dz = z - dp.pos.z;
      const pr = Math.min(0.45, dp.radius * 0.65);
      if (dx * dx + dz * dz < (r + pr) * (r + pr)) return dp;
    }
  }
  for (const v of vehicles) {
    if (v === self || v.dead > 0) continue;
    if (Math.abs(v.root.position.y - yPos) > 4.5) continue;
    // Allow player on foot to stand & walk freely inside/on boat decks; hull still blocks swimmers outside
    if (!self && v.kind === 'boat' && yPos > v.root.position.y + 0.22) continue;
    for (const c of circles(v, v.root.position.x, v.root.position.z, v.root.rotation.y)) {
      if ((x - c[0]) ** 2 + (z - c[1]) ** 2 < (r + v.w) ** 2) return v;
    }
  }
  for (const tr of trains) {
    if (tr === self) continue;
    for (const c of circles(tr, tr.root.position.x, tr.root.position.z, tr.root.rotation.y)) {
      if ((x - c[0]) ** 2 + (z - c[1]) ** 2 < (r + tr.w) ** 2) return tr;
    }
  }
  return null;
}

function blockedVehicle(v, x, z, a) {
  const yPos = v.root.position.y;
  for (const c of circles(v, x, z, a)) {
    const hit = checkCollision(c[0], c[1], v.w, v, yPos);
    if (hit) return hit;
  }
  return null;
}

/* Particles (Sparks, Smoke, Fireballs, Water Wake) */
function spawnParticle(pos, color, size, vy, life, spread = 1.5) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(size, 5, 4),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 })
  );
  m.position.copy(pos);
  scene.add(m);
  particles.push({
    m,
    vel: new V((Math.random() - 0.5) * spread, vy, (Math.random() - 0.5) * spread),
    life,
    maxLife: life,
  });
}

function triggerExplosion(v, byPlayer = false, sync = true) {
  if (v.exploded) return;
  v.exploded = true;
  v.dead = 12;
  v.speed = 0;
  play('explosion', 0.9, v.root.position, sync);
  if (sync && mp?.status.roomCode) {
    const vi = vehicles.indexOf(v);
    if (vi >= 0) mp.sendEvent({ kind: 'veh_event', op: 'explode', idx: vi });
  }
  for (let i = 0; i < 18; i++) {
    spawnParticle(v.root.position.clone().add(new V(0, 1, 0)), i % 2 ? 0xff6611 : 0x333333, 0.45 + Math.random() * 0.6, 3 + Math.random() * 6, 1.1, 7);
  }
  const blastDist = player.root.position.distanceTo(v.root.position);
  if (driving === v) {
    driving = null;
    mySeatIdx = 0;
    player.root.position.set(v.root.position.x + 3, world.getGroundHeight(v.root.position.x + 3, v.root.position.z) + 0.5, v.root.position.z);
    player.root.visible = gun.visible = true;
    setAnim(player, 'Idle');
    damagePlayer(45);
  } else if (blastDist < 12) {
    damagePlayer(Math.round((12 - blastDist) * 4));
  }
  for (const n of npcs) {
    if (!n.dead && n.root.position.distanceTo(v.root.position) < 12) {
      knockNPC(n, v.root.position, 14, byPlayer);
    }
  }
}

let drivingJson = null, rideJson = null;

function jsonToClip(raw, name, model) {
  if (!raw) return null;
  const bones = {};
  model.traverse(o => { if (o.isBone && !bones[o.name]) bones[o.name] = o; });
  const hips = bones.Hips;
  if (!hips) return null;
  const tracks = [];
  for (const [bone, values] of Object.entries(raw.tracks)) {
    const b = bones[bone];
    if (!b || !values.length) continue;
    tracks.push(new THREE.QuaternionKeyframeTrack(`${b.uuid}.quaternion`, raw.times.slice(), Float32Array.from(values)));
  }
  const rest = hips.position.clone();
  const ratio = (rest.y || 0.95) / 0.95;
  const pos = new Float32Array(raw.hips.length);
  for (let i = 0; i < raw.hips.length; i += 3) {
    pos[i] = rest.x + raw.hips[i] * ratio;
    pos[i + 1] = rest.y + raw.hips[i + 1] * ratio;
    pos[i + 2] = rest.z + raw.hips[i + 2] * ratio;
  }
  tracks.push(new THREE.VectorKeyframeTrack(`${hips.uuid}.position`, raw.times.slice(), pos));
  return new THREE.AnimationClip(name, -1, tracks);
}

/* Build seated motorcycle / bicycle handlebar-grip clip */
function buildTwoWheelRideClip(gltf, model, isBicycle) {
  const idle = THREE.AnimationClip.findByName(gltf.animations, 'Idle') || gltf.animations[0];
  if (!idle) return null;
  const bones = {};
  model.traverse(o => { if (o.isBone) bones[o.name] = o; });
  const hips = bones.Hips;
  const q = (x, y, z, w) => new THREE.Quaternion(x, y, z, w).normalize();
  const mulQ = (a, b) => a.clone().multiply(b).normalize();
  const qY = a => new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), a);
  const qZ = a => new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), a);
  const qX = a => new THREE.Quaternion().setFromAxisAngle(new V(1, 0, 0), a);

  const overrides = isBicycle ? {
    Hips: qX(0.12),
    Spine: qX(0.10),
    Spine1: qX(0.14),
    Spine2: qX(0.12),
    Neck: qX(-0.22),
    Head: qX(-0.10),
    // Hands reach forward onto narrow bicycle grips (x=±0.28, y=1.00, z=0.28)
    LeftArm: mulQ(qY(-1.26), qZ(-0.10)),
    RightArm: mulQ(qY(1.26), qZ(0.10)),
    LeftForeArm: qY(-0.55),
    RightForeArm: qY(0.55),
    LeftHand: qX(0.15),
    RightHand: qX(0.15),
    LeftUpLeg: qX(-0.95),
    RightUpLeg: qX(-0.50),
    LeftLeg: qX(1.15),
    RightLeg: qX(0.65),
  } : {
    Hips: qX(0.06),
    Spine: qX(0.08),
    Spine1: qX(0.12),
    Spine2: qX(0.10),
    Neck: qX(-0.18),
    Head: qX(-0.08),
    // Hands reach forward onto wide cruiser motorcycle handlebars (x=±0.42, y=1.03, z=0.25)
    LeftArm: mulQ(qY(-1.05), qZ(0.08)),
    RightArm: mulQ(qY(1.05), qZ(-0.08)),
    LeftForeArm: qY(-0.22),
    RightForeArm: qY(0.22),
    LeftHand: qX(0.12),
    RightHand: qX(0.12),
    // Straddle wide tank/engine onto cruiser footrests
    LeftUpLeg: mulQ(qX(-0.85), qZ(0.24)),
    RightUpLeg: mulQ(qX(-0.85), qZ(-0.24)),
    LeftLeg: qX(1.18),
    RightLeg: qX(1.18),
  };

  const tracks = [];
  for (const tr of idle.tracks) {
    const dot = tr.name.lastIndexOf('.');
    const nodeName = dot >= 0 ? tr.name.slice(0, dot) : tr.name;
    const prop = dot >= 0 ? tr.name.slice(dot + 1) : '';
    if (nodeName === 'Hips' && prop === 'position') {
      const hy = hips ? hips.position.y * (isBicycle ? 0.72 : 0.68) : 0.60;
      tracks.push(new THREE.VectorKeyframeTrack(tr.name, [0, 1], [0, hy, -0.02, 0, hy, -0.02]));
    } else if (prop === 'quaternion' && overrides[nodeName]) {
      const oq = overrides[nodeName];
      tracks.push(new THREE.QuaternionKeyframeTrack(tr.name, [0, 1], [oq.x, oq.y, oq.z, oq.w, oq.x, oq.y, oq.z, oq.w]));
    } else {
      tracks.push(tr.clone());
    }
  }
  return new THREE.AnimationClip(isBicycle ? 'BikeRide' : 'MotoRide', 1, tracks);
}

/* Build a procedural seated driving clip fallback when JSON clips are unavailable */
function buildSitClip(gltf, model) {
  const idle = THREE.AnimationClip.findByName(gltf.animations, 'Idle') || gltf.animations[0];
  if (!idle) return null;
  const bones = {};
  model.traverse(o => { if (o.isBone) bones[o.name] = o; });
  const hips = bones.Hips;
  const q = (x, y, z, w) => new THREE.Quaternion(x, y, z, w).normalize();
  const qEuler = (rx, ry, rz) => new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
  const overrides = {
    Hips: qEuler(0.06, 0, 0),
    Spine1: qEuler(0.08, 0, 0),
    LeftUpLeg: qEuler(-1.32, 0, 0.08),
    RightUpLeg: qEuler(-1.32, 0, -0.08),
    LeftLeg: qEuler(1.38, 0, 0),
    RightLeg: qEuler(1.38, 0, 0),
    LeftArm: q(0.121, -0.53, -0.187, 0.818),
    RightArm: q(0.121, 0.53, 0.187, 0.818),
    LeftForeArm: qEuler(0, -0.45, 0),
    RightForeArm: qEuler(0, 0.45, 0),
  };
  const tracks = [];
  for (const tr of idle.tracks) {
    const dot = tr.name.lastIndexOf('.');
    const nodeName = dot >= 0 ? tr.name.slice(0, dot) : tr.name;
    const prop = dot >= 0 ? tr.name.slice(dot + 1) : '';
    if (nodeName === 'Hips' && prop === 'position') {
      const hy = hips ? hips.position.y * 0.52 : 0.44;
      tracks.push(new THREE.VectorKeyframeTrack(tr.name, [0, 1], [0, hy, -0.05, 0, hy, -0.05]));
    } else if (prop === 'quaternion' && overrides[nodeName]) {
      const oq = overrides[nodeName];
      tracks.push(new THREE.QuaternionKeyframeTrack(tr.name, [0, 1], [oq.x, oq.y, oq.z, oq.w, oq.x, oq.y, oq.z, oq.w]));
    } else {
      tracks.push(tr.clone());
    }
  }
  return new THREE.AnimationClip('Sit', 1, tracks);
}

/* Build keyframed skeletal Climb, Swim (freestyle crawl) and SwimIdle (tread water) clips */
function buildActionClips(gltf, model) {
  const idle = THREE.AnimationClip.findByName(gltf.animations, 'Idle') || gltf.animations[0];
  if (!idle) return {};
  const bones = {};
  model.traverse(o => { if (o.isBone) bones[o.name] = o; });
  const hips = bones.Hips;
  const hy0 = hips ? hips.position.y : 0.84;
  const mulQ = (...qs) => qs.reduce((a, b) => a.clone().multiply(b)).normalize();
  const qX = a => new THREE.Quaternion().setFromAxisAngle(new V(1, 0, 0), a);
  const qY = a => new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), a);
  const qZ = a => new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), a);

  function buildCycleClip(name, times, hipPosFn, poseMap) {
    const tracks = [];
    for (const tr of idle.tracks) {
      const dot = tr.name.lastIndexOf('.');
      const nodeName = dot >= 0 ? tr.name.slice(0, dot) : tr.name;
      const prop = dot >= 0 ? tr.name.slice(dot + 1) : '';
      if (nodeName === 'Hips' && prop === 'position') {
        const vals = [];
        for (const t of times) vals.push(...hipPosFn(t));
        tracks.push(new THREE.VectorKeyframeTrack(tr.name, times, vals));
      } else if (prop === 'quaternion' && poseMap[nodeName]) {
        const vals = [];
        for (const q of poseMap[nodeName]) vals.push(q.x, q.y, q.z, q.w);
        tracks.push(new THREE.QuaternionKeyframeTrack(tr.name, times, vals));
      } else {
        tracks.push(tr.clone());
      }
    }
    return new THREE.AnimationClip(name, times[times.length - 1], tracks);
  }

  // 1. Climbing animation: alternating high reach & pull-up with opposite knee drive
  const cT = [0, 0.25, 0.5, 0.75, 1.0];
  const LHigh = mulQ(qX(0.55), qZ(1.38)), LPull = mulQ(qY(-1.25), qZ(-0.25));
  const RHigh = mulQ(qX(0.55), qZ(-1.38)), RPull = mulQ(qY(1.25), qZ(0.25));
  const LMid = mulQ(qY(-1.1), qZ(0.55)), RMid = mulQ(qY(1.1), qZ(-0.55));
  const climbClip = buildCycleClip(
    'Climb',
    cT,
    t => [0, hy0 * (0.94 + Math.sin(t * Math.PI * 4) * 0.05), 0.06],
    {
      Hips: [qX(0.22), qX(0.20), qX(0.22), qX(0.20), qX(0.22)],
      Spine: [qX(-0.06), qX(-0.04), qX(-0.06), qX(-0.04), qX(-0.06)],
      Neck: [qX(-0.24), qX(-0.24), qX(-0.24), qX(-0.24), qX(-0.24)],
      LeftArm: [LHigh, LMid, LPull, LMid, LHigh],
      RightArm: [RPull, RMid, RHigh, RMid, RPull],
      LeftForeArm: [qZ(0.45), qZ(0.95), qZ(1.25), qZ(0.75), qZ(0.45)],
      RightForeArm: [qZ(-1.25), qZ(-0.75), qZ(-0.45), qZ(-0.95), qZ(-1.25)],
      LeftUpLeg: [qX(-0.35), qX(-0.85), qX(-1.25), qX(-0.70), qX(-0.35)],
      RightUpLeg: [qX(-1.25), qX(-0.70), qX(-0.35), qX(-0.85), qX(-1.25)],
      LeftLeg: [qX(0.45), qX(1.05), qX(1.45), qX(0.85), qX(0.45)],
      RightLeg: [qX(1.45), qX(0.85), qX(0.45), qX(1.05), qX(1.45)],
    }
  );

  // 2. Freestyle Swim animation: prone body + head lifted forward + alternating crawl stroke + flutter kick
  const sT = [0, 0.25, 0.5, 0.75, 1.0];
  const sL0 = mulQ(qX(0.15), qZ(1.42));           // Reach overhead ahead in water
  const sL1 = mulQ(qX(1.25), qZ(0.35));           // Pull down through water
  const sL2 = mulQ(qX(1.65), qZ(-0.95));          // Finish push past hip
  const sL3 = mulQ(qX(-0.75), qZ(0.45));          // Recover elbow up over surface
  const sR0 = mulQ(qX(1.65), qZ(0.95));
  const sR1 = mulQ(qX(-0.75), qZ(-0.45));
  const sR2 = mulQ(qX(0.15), qZ(-1.42));
  const sR3 = mulQ(qX(1.25), qZ(-0.35));
  const swimClip = buildCycleClip(
    'Swim',
    sT,
    t => [0, hy0 * 0.92 + Math.sin(t * Math.PI * 2) * 0.04, 0.05],
    {
      Hips: [
        mulQ(qX(1.18), qY(-0.14)),
        mulQ(qX(1.20), qY(0)),
        mulQ(qX(1.18), qY(0.14)),
        mulQ(qX(1.20), qY(0)),
        mulQ(qX(1.18), qY(-0.14)),
      ],
      Spine1: [qX(-0.18), qX(-0.16), qX(-0.18), qX(-0.16), qX(-0.18)],
      Neck: [qX(-0.45), qX(-0.42), qX(-0.45), qX(-0.42), qX(-0.45)],
      Head: [qX(-0.36), qX(-0.36), qX(-0.36), qX(-0.36), qX(-0.36)],
      LeftArm: [sL0, sL1, sL2, sL3, sL0],
      RightArm: [sR0, sR1, sR2, sR3, sR0],
      LeftForeArm: [qY(-0.15), qY(-0.55), qY(-0.15), qZ(0.75), qY(-0.15)],
      RightForeArm: [qY(0.15), qZ(-0.75), qY(0.15), qY(0.55), qY(0.15)],
      LeftUpLeg: [qX(-0.28), qX(0.05), qX(0.28), qX(-0.05), qX(-0.28)],
      RightUpLeg: [qX(0.28), qX(-0.05), qX(-0.28), qX(0.05), qX(0.28)],
      LeftLeg: [qX(0.22), qX(0.42), qX(0.20), qX(0.38), qX(0.22)],
      RightLeg: [qX(0.20), qX(0.38), qX(0.22), qX(0.42), qX(0.20)],
    }
  );

  // 3. Treading Water (SwimIdle) animation: gentle vertical bob + sculling arms + frog/flutter legs
  const swimIdleClip = buildCycleClip(
    'SwimIdle',
    [0, 0.5, 1.0],
    t => [0, hy0 * 0.88 + Math.sin(t * Math.PI * 2) * 0.04, 0],
    {
      Hips: [qX(0.12), qX(0.16), qX(0.12)],
      Spine1: [qX(-0.06), qX(-0.08), qX(-0.06)],
      LeftArm: [mulQ(qY(-0.75), qZ(-0.55)), mulQ(qY(-0.25), qZ(-0.75)), mulQ(qY(-0.75), qZ(-0.55))],
      RightArm: [mulQ(qY(0.25), qZ(0.75)), mulQ(qY(0.75), qZ(0.55)), mulQ(qY(0.25), qZ(0.75))],
      LeftForeArm: [qY(-0.65), qY(-0.45), qY(-0.65)],
      RightForeArm: [qY(0.45), qY(0.65), qY(0.45)],
      LeftUpLeg: [qX(-0.42), qX(-0.72), qX(-0.42)],
      RightUpLeg: [qX(-0.72), qX(-0.42), qX(-0.72)],
      LeftLeg: [qX(0.65), qX(1.05), qX(0.65)],
      RightLeg: [qX(1.05), qX(0.65), qX(1.05)],
    }
  );

  return { Climb: climbClip, Swim: swimClip, SwimIdle: swimIdleClip };
}

/* Characters */
function makeCharacter(gltf, profile = null) {
  const root = new THREE.Group();
  let model, mixer = null, animSource = gltf;
  const acts = {};
  if (profile && Object.keys(charBank).length) {
    const built = buildCustomizedModel(charBank, profile, prep);
    if (built) {
      model = built.model;
      animSource = built.sourceGltf || gltf;
    }
  }
  if (!model && gltf) {
    model = cloneSkinned(gltf.scene);
    const b = new THREE.Box3().setFromObject(model);
    model.scale.multiplyScalar(1.7 / Math.max(0.1, b.max.y - b.min.y));
  }
  if (model && animSource) {
    mixer = new THREE.AnimationMixer(model);
    const find = n => THREE.AnimationClip.findByName(animSource.animations, n);
    for (const n of ['Idle', 'Walk', 'Run']) {
      const clip = find(n) || animSource.animations[0];
      if (clip) acts[n] = mixer.clipAction(clip);
    }
    const driveClip = jsonToClip(drivingJson, 'Driving', model) || find('Sit') || buildSitClip(animSource, model);
    if (driveClip) acts.Driving = acts.Sit = mixer.clipAction(driveClip);
    const rideClip = jsonToClip(rideJson, 'Ride', model);
    if (rideClip) acts.Ride = mixer.clipAction(rideClip);
    const motoClip = buildTwoWheelRideClip(animSource, model, false);
    if (motoClip) acts.MotoRide = mixer.clipAction(motoClip);
    const bikeClip = buildTwoWheelRideClip(animSource, model, true);
    if (bikeClip) acts.BikeRide = mixer.clipAction(bikeClip);
    const extraClips = buildActionClips(animSource, model);
    for (const [k, clip] of Object.entries(extraClips)) {
      if (clip) acts[k] = mixer.clipAction(clip);
    }
  } else if (!model) {
    model = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.7, 8).translate(0, 0.85, 0), new THREE.MeshStandardMaterial({ color: 0x3366aa }));
  }
  prep(model);
  root.add(model);
  scene.add(root);
  const bones = {};
  model.traverse(o => { if (o.isBone && !bones[o.name]) bones[o.name] = o; });
  const ch = { root, model, mixer, acts, bones, cur: null, curName: 'Idle', vy: 0, kvx: 0, kvz: 0 };
  setAnim(ch, 'Idle', true);
  return ch;
}
function setAnim(ch, n, instant = false) {
  ch.curName = n;
  const a = ch.acts[n];
  if (!a) { ch.model.position.y = n === 'Idle' ? 0 : Math.abs(Math.sin(performance.now() / 120)) * 0.08; return; }
  if (a === ch.cur) return;
  if (instant) {
    ch.cur?.stop();
    a.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
  } else {
    a.reset().fadeIn(0.2).play();
    ch.cur?.fadeOut(0.2);
  }
  ch.cur = a;
}

function makeGunMesh(weaponId = equippedWeaponId) {
  const grp = new THREE.Group();
  const tpl = weaponBank[weaponId];
  let muzZ = 0.36;
  if (tpl) {
    const model = tpl.clone();
    grp.add(model);
    muzZ = tpl.userData.muzzleZ || 0.42;
  } else {
    const m = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.8, roughness: 0.35 });
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.36), m); barrel.position.z = 0.14;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.08), m); grip.position.y = -0.09;
    grp.add(barrel, grip);
  }
  const fl = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffd050 }));
  fl.position.z = muzZ;
  fl.visible = false;
  grp.add(fl);
  return { grp, fl };
}

function rebuildPlayerWeapon() {
  if (!scene) return;
  if (gun) gun.removeFromParent();
  const built = makeGunMesh(equippedWeaponId);
  gun = built.grp;
  flash = built.fl;
  scene.add(gun);
}

function setupPlayer(gltf) {
  player = makeCharacter(gltf, customProfile);
  player.hp = 100;
  player.maxHp = 100;
  player.invulnT = 0;
  player.root.position.set(-4, world.getGroundHeight(-4, -4), -4);
  player.root.rotation.y = yaw;
  updateHealthHUD();
  updateEconomyHUD();
  rebuildPlayerWeapon();
  player.hand = player.model.getObjectByName('RightHand');
}

function saveCustomProfile() {
  try { localStorage.setItem('freecity_profile', JSON.stringify(customProfile)); } catch {}
}

function rebuildPlayerAppearance() {
  if (!player) return;
  const oldPos = player.root.position.clone();
  const oldRotY = player.root.rotation.y;
  const oldHp = player.hp;
  const oldMax = player.maxHp;
  const oldVis = player.root.visible;
  player.root.removeFromParent();
  player = makeCharacter(charBank[customProfile.face] || charBank.teen, customProfile);
  player.hp = oldHp;
  player.maxHp = oldMax;
  player.invulnT = 0;
  player.root.position.copy(oldPos);
  player.root.rotation.y = oldRotY;
  player.root.visible = oldVis;
  player.hand = player.model.getObjectByName('RightHand');
  if (driving) seatPlayerIn(driving, true);
  if (mp?.status.roomCode) mp.sendProfile(customProfile.name, customProfile);
}

function updateHealthHUD() {
  if (!player) return;
  const pct = Math.max(0, Math.min(100, Math.round(player.hp)));
  const fill = $('hpFill'), num = $('hpNum');
  if (fill) {
    fill.style.width = pct + '%';
    fill.style.background = pct > 60 ? '#44dd66' : pct > 30 ? '#ffbb22' : '#ff3344';
  }
  if (num) num.textContent = pct;
}

function respawnAtHospital(msg = '🏥 Recovered at City Hospital!') {
  if (driving) {
    if (driving.kind !== 'train' && mySeatIdx === 0) driving.speed = 0;
    driving = null;
    mySeatIdx = 0;
  }
  vehAnim = null;
  wanted = 0;
  wantedTimer = 0;
  bustProg = 0;
  player.hp = player.maxHp;
  player.invulnT = 1.5;
  player.vy = 0;
  vel.set(0, 0, 0);
  const hx = 30, hz = 119;
  player.root.position.set(hx, world.getGroundHeight(hx, hz) + 0.15, hz);
  player.root.rotation.set(0, 0, 0);
  player.root.visible = gun.visible = true;
  setAnim(player, 'Idle', true);
  updateEngineAudio(null);
  updateHealthHUD();
  updateEconomyHUD();
  play('arrive', 0.5);
  showToast(msg, 2.5);
}

function arrestPlayer() {
  if (driving) {
    if (driving.kind !== 'train' && mySeatIdx === 0) driving.speed = 0;
    driving = null;
    mySeatIdx = 0;
  }
  vehAnim = null;
  wanted = 0;
  wantedTimer = 0;
  bustProg = 0;
  const bail = Math.min(money, 50);
  if (bail > 0) {
    money -= bail;
    saveArsenal();
  }
  player.hp = player.maxHp;
  player.invulnT = 2.0;
  player.vy = 0;
  vel.set(0, 0, 0);
  const px = 76, pz = 119;
  player.root.position.set(px, world.getGroundHeight(px, pz) + 0.15, pz);
  player.root.rotation.set(0, Math.PI, 0);
  player.root.visible = gun.visible = true;
  setAnim(player, 'Idle', true);
  updateEngineAudio(null);
  updateHealthHUD();
  updateEconomyHUD();
  play('sfx_busted', 0.85, null, false);
  showToast(bail > 0 ? `🚔 BUSTED! -$${bail} bail · Released at Police Station` : '🚔 BUSTED! Released at Police Station', 2.8);
}

function damagePlayer(amount, attackerName = null) {
  if (!player || cfg.god || amount <= 0 || player.invulnT > 0) return;
  player.hp = Math.max(0, player.hp - amount);
  player.invulnT = 0.65;
  dmgFlashT = 0.35;
  $('dmgFlash') && ($('dmgFlash').style.opacity = '1');
  updateHealthHUD();
  play('hit_person', 0.65);
  if (player.hp <= 0) {
    if (attackerName && mp?.status.roomCode) {
      mp.sendEvent({ kind: 'kill_feed', killer: attackerName, victim: customProfile.name || 'Player' });
    }
    respawnAtHospital(attackerName ? `💥 Eliminated by ${attackerName}!` : '🏥 Downed! Treated at City Hospital');
  }
}

function updateHospitalHeart(dt, now) {
  const hh = world.hospitalHeart;
  if (!hh) return;
  hh.group.rotation.y += dt * 2.1;
  hh.group.position.y = hh.pos.y + Math.sin(now * 3.0) * 0.14;
  if (hh.cool > 0) {
    hh.cool -= dt;
    hh.group.scale.setScalar(0.55);
    hh.mat.emissiveIntensity = 0.2;
    hh.ringMat.opacity = 0.15;
    hh.light.intensity = 0.4;
    return;
  }
  hh.group.scale.setScalar(1.0);
  hh.mat.emissiveIntensity = 0.75 + Math.sin(now * 4.5) * 0.35;
  hh.ringMat.opacity = 0.45 + Math.sin(now * 4.5) * 0.2;
  hh.light.intensity = 2.4 + Math.sin(now * 4.5) * 0.8;

  const p = driving ? driving.root.position : player.root.position;
  if (p.distanceTo(hh.pos) < 2.5 && player.hp < player.maxHp) {
    player.hp = player.maxHp;
    updateHealthHUD();
    play('pickup', 0.85);
    for (let i = 0; i < 14; i++) {
      spawnParticle(hh.pos.clone(), i % 2 ? 0xff4477 : 0xffd21f, 0.16, 2.5 + Math.random() * 3, 0.75, 4);
    }
    showToast('❤️ Health Refilled (100%)', 2.4);
    hh.cool = 8.0;
  }
}

function createNPC(entry, x, z, opts = {}) {
  const gltf = entry?.gltf || entry;
  const isFemale = !!entry?.isFemale;
  const n = makeCharacter(gltf);
  n.root.position.set(x, world.getGroundHeight(x, z), z);
  if (opts.yaw !== undefined) n.root.rotation.y = opts.yaw;
  Object.assign(n, {
    home: new V(x, 0, z),
    target: null,
    wait: Math.random() * 3,
    dead: 0,
    isFemale,
    isPolice: !!opts.isPolice,
    guard: !!opts.guard,
    guardYaw: opts.yaw ?? 0,
    patrolRadius: opts.patrolRadius ?? 20,
  });
  npcs.push(n);
  return n;
}

function knockNPC(n, fromPos, force = 8, byPlayer = true, sync = true) {
  if (!n) return;
  const wasDead = n.dead > 0;
  n.dead = 7;
  const d = n.root.position.clone().sub(fromPos);
  d.y = 0;
  if (d.lengthSq() < 0.01) d.set(1, 0, 0);
  d.normalize();
  n.kvx = d.x * force;
  n.kvz = d.z * force;
  n.vy = 4.5 + Math.min(5, force * 0.35);
  n.root.rotation.x = -Math.PI / 2;
  play('hit_person', 0.75, n.root.position, sync);
  if (byPlayer && !wasDead) {
    speak(n.isFemale ? 'female_hit' : 'male_hit', false, sync);
    const reward = n.isPolice ? 120 : (45 + Math.floor(Math.random() * 50));
    awardCash(reward, n.isPolice ? 'Officer Down' : 'NPC Eliminated');
    crimeCount++;
    crimeDecayT = 22;
    if (n.isPolice) {
      addCrime(2, 'Assaulted Police Officer');
    } else {
      const copNear = npcs.some(c => c !== n && c.isPolice && !c.dead && c.root.position.distanceTo(n.root.position) < 28);
      if (copNear || crimeCount >= 2) addCrime(1, copNear ? 'Crime Witnessed by Police' : 'Multiple Crimes');
    }
  }
  if (sync && mp?.status.roomCode) {
    const idx = npcs.indexOf(n);
    if (idx >= 0) {
      mp.sendEvent({
        kind: 'npc_hit', idx,
        fx: +fromPos.x.toFixed(1), fy: +fromPos.y.toFixed(1), fz: +fromPos.z.toFixed(1),
        force: +force.toFixed(1), byPlayer: !!byPlayer,
      });
    }
  }
}

/* Vehicles, Boats, Trains, Airliner */
function setupVehicle(gltf, spec, driverGltf = null) {
  const [color, x, z, rot, max, opts = {}] = spec;
  const kind = opts.kind || 'car';
  const root = new THREE.Group();
  let model;
  if (gltf) {
    model = gltf.scene.clone(true);
    model.traverse(c => {
      if (c.isMesh && c.material && c.material.metalness !== undefined && !/glass|tyre|tire|wheel/i.test(c.name + c.material.name)) {
        c.material = c.material.clone();
        c.material.metalness = Math.max(c.material.metalness, 0.35);
        c.material.roughness = Math.min(c.material.roughness, 0.5);
      }
    });
  } else {
    model = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.4, 4.4).translate(0, 0.7, 0), new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.4 }));
  }
  prep(model);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model), size = box.getSize(new V());
  const centre = n => { const o = model.getObjectByName(n); return o ? new THREE.Box3().setFromObject(o).getCenter(new V()).z : null; };
  const fz = centre('steer-fl') ?? centre('steer-front') ?? centre('steer-f') ?? centre('steer-n') ?? centre('wheel-f') ?? centre('wheel-front') ?? centre('bogie-front');
  const rz = centre('wheel-rl') ?? centre('wheel-r') ?? centre('wheel-rear') ?? centre('wheel-mr') ?? centre('bogie-rear');
  const f = (fz !== null && rz !== null && fz < rz) ? -1 : 1;

  const found = [];
  model.traverse(o => { const re = /door|porta|porte|tür|ramp/i; if (re.test(o.name) && !re.test(o.parent?.name || '')) found.push(o); });
  const doors = found.map(d => {
    const b = new THREE.Box3().setFromObject(d), c = b.getCenter(new V()), s = Math.sign(c.x) || 1;
    const name = (d.name || '').toLowerCase();
    if (kind === 'heli') {
      // Helicopter cabin doors slide aft along local Z (-0.95m)
      return { node: d, baseZ: d.position.z, slideZ: -0.95, side: s, frontScore: c.z * f, isRearOrTrunk: false, isDriverHint: s > 0, name };
    }
    const pivot = new THREE.Group();
    pivot.position.set(s > 0 ? b.max.x : b.min.x, c.y, f > 0 ? b.max.z : b.min.z);
    model.add(pivot); pivot.updateMatrixWorld(true); pivot.attach(d);
    // Front score: higher means closer to the front of the vehicle (skip rear doors/trunks when choosing driverDoor)
    const frontScore = c.z * f;
    const isRearOrTrunk = /rear|back|boot|trunk|tailgate|hatch|ramp/.test(name);
    const isDriverHint = /fl\b|front-?l|driver|left/.test(name);
    return { pivot, side: s, frontScore, isRearOrTrunk, isDriverHint, name, angle: -f * s * 1.18 };
  });
  // Pick the SINGLE driver door matching seatLat side (in model space, inner rotation flips x when f < 0)
  const wantSide = f * Math.sign((opts.seatLat ?? (size.x < 1.3 ? 0 : 0.34)) || 1);
  const sideDoors = doors.filter(d => !d.isRearOrTrunk && Math.abs(d.side) > 0);
  const driverDoor =
    sideDoors.find(d => d.side === wantSide && d.isDriverHint) ||
    sideDoors.filter(d => d.side === wantSide).sort((a, b) => b.frontScore - a.frontScore)[0] ||
    sideDoors.sort((a, b) => b.frontScore - a.frontScore)[0] ||
    doors[0] || null;

  // Boats keep their authored waterline (y=0); land vehicles rest their lowest point at y=0
  if (kind !== 'boat') model.position.y = -box.min.y;
  const inner = new THREE.Group();
  inner.add(model);
  if (f < 0) inner.rotation.y = Math.PI;
  root.add(inner);

  const isTwoWheel = opts.seatAnim === 'BikeRide' || opts.seatAnim === 'MotoRide';
  const sLat = opts.seatLat ?? (kind === 'boat' ? -0.35 : (size.x < 1.3 ? 0 : 0.34));
  const sOff = opts.seatOffset ?? (kind === 'boat' ? 0.2 : kind === 'plane' ? 2.5 : 0.2);
  const sH = opts.seatHeight ?? (kind === 'boat' ? 0.55 : kind === 'plane' ? 1.8 : -0.10);
  let seats = opts.seats;
  if (!seats) {
    if (opts.seatAnim === 'BikeRide') {
      seats = [{ lat: sLat, off: sOff, h: sH, side: 1 }];
    } else if (opts.seatAnim === 'MotoRide') {
      seats = [
        { lat: 0, off: sOff, h: sH, side: 1 },
        { lat: 0, off: sOff - 0.54, h: sH + 0.06, side: -1 },
      ];
    } else if (kind === 'heli') {
      seats = [
        { lat: sLat, off: sOff, h: sH, side: 1 },
        { lat: -sLat, off: sOff, h: sH, side: -1 },
        { lat: 0.42, off: sOff - 1.05, h: sH, side: 1 },
        { lat: -0.42, off: sOff - 1.05, h: sH, side: -1 },
      ];
    } else if (kind === 'boat') {
      seats = [
        { lat: sLat, off: sOff, h: sH, side: -1 },
        { lat: -sLat || 0.35, off: sOff, h: sH, side: 1 },
        { lat: -0.42, off: sOff - 1.05, h: sH, side: -1 },
        { lat: 0.42, off: sOff - 1.05, h: sH, side: 1 },
      ];
    } else if (kind === 'plane') {
      seats = [
        { lat: sLat, off: sOff, h: sH, side: 1 },
        { lat: -sLat, off: sOff, h: sH, side: -1 },
        { lat: sLat, off: sOff - 1.6, h: sH, side: 1 },
        { lat: -sLat, off: sOff - 1.6, h: sH, side: -1 },
      ];
    } else if (size.z > 6.5) {
      seats = [
        { lat: sLat, off: sOff, h: sH, side: 1 },
        { lat: -sLat, off: sOff - 1.5, h: sH, side: -1 },
        { lat: sLat, off: sOff - 1.5, h: sH, side: 1 },
        { lat: -sLat, off: sOff - 3.0, h: sH, side: -1 },
        { lat: sLat, off: sOff - 3.0, h: sH, side: 1 },
      ];
    } else {
      const dSign = Math.sign(sLat) || 1;
      seats = [
        { lat: sLat, off: sOff, h: sH, side: dSign },
        { lat: -sLat, off: sOff, h: sH, side: -dSign },
      ];
      if (size.z > 3.7 && !/truck|semi|tow|tractor/.test(path)) {
        seats.push(
          { lat: sLat, off: sOff - 0.88, h: sH, side: dSign },
          { lat: -sLat, off: sOff - 0.88, h: sH, side: -dSign }
        );
      }
    }
  }
  const v = {
    root, inner, model, doors, driverDoor, activeDoor: driverDoor, kind, isTwoWheel,
    open: false, openDriver: false, doorCloseT: 0, speed: 0, max,
    w: kind === 'heli' ? 1.35 : Math.min(size.x / 2, kind === 'plane' ? 3.5 : size.x / 2),
    half: kind === 'heli' ? 3.2 : size.z / 2,
    stolen: false, skid: 0,
    wheels: [], steerNodes: [], props: [], cranks: null, bikeLean: null, kickstand: null,
    rotorMain: model.getObjectByName('rotor-main') || null,
    rotorTail: model.getObjectByName('rotor-tail') || null,
    rotorSpeed: 0,
    crankAngle: 0, lean: isTwoWheel ? 0.09 : 0, steerAngle: 0,
    wheelDir: f,
    seatLat: sLat,
    seatOffset: sOff,
    seatHeight: sH,
    seats,
    occupants: {},
    seatAnim: opts.seatAnim ?? (size.x < 1.3 ? 'MotoRide' : 'Driving'),
    mass: opts.mass ?? (kind === 'boat' ? 5 : kind === 'plane' ? 8 : size.x * size.z * 0.14),
    hp: 100, kvx: 0, kvz: 0, angVel: 0, vy: 0, pitch: 0, roll: 0,
    dead: 0, exploded: false,
    phase: Math.random() * 6.28,
    home: { x, z, rot },
    ai: opts.ai || null,
  };

  if (v.ai && driverGltf) {
    const dGltf = driverGltf.gltf || driverGltf;
    const driver = makeCharacter(dGltf);
    driver.isFemale = !!driverGltf.isFemale;
    driver.root.position.set(v.seatLat, v.seatHeight, v.seatOffset);
    setAnim(driver, v.seatAnim, true);
    root.add(driver.root);
    v.aiDriver = driver;
    v.passengers = v.ai.isBus ? 2 : 0;
  }
  // Flashing red/blue lightbar spheres on patrolling police vehicles!
  if (v.ai?.isPolice) {
    const lbY = size.y + 0.08;
    const redL = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff2222 }));
    const blueL = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 4), new THREE.MeshBasicMaterial({ color: 0x2288ff }));
    redL.position.set(-0.34, lbY, 0);
    blueL.position.set(0.34, lbY, 0);
    root.add(redL, blueL);
    v.lightbar = { redL, blueL };
  }

  /* Collect wheels, steering knuckles, cranks, bike-lean, and propellers */
  const wheelNodes = [];
  model.traverse(o => {
    const nm = o.name || '';
    if (/^steer-/i.test(nm)) v.steerNodes.push(o);
    if (/^cranks$/i.test(nm)) v.cranks = o;
    if (/^bike-lean$/i.test(nm)) v.bikeLean = o;
    if (/^prop/i.test(nm) && !/blades/i.test(nm)) v.props.push(o);
    if (/wheel|tyre|tire/i.test(nm) && !/mount|column|mesh/i.test(nm)) {
      let hasMesh = false;
      o.traverse(c => { if (c.isMesh) hasMesh = true; });
      if (hasMesh) wheelNodes.push(o);
    }
  });

  /* Attach exact live handlebar-grip & pedal/footpeg anchors for 2-bone IK */
  if (isTwoWheel) {
    if (v.bikeLean) v.bikeLean.rotation.z = 0;
    root.updateMatrixWorld(true);
    const makeAnchor = (parent, wx, wy, wz) => {
      const a = new THREE.Object3D();
      const local = parent.worldToLocal(new V(wx, wy, wz));
      a.position.copy(local);
      parent.add(a);
      return a;
    };
    const steerParent = v.steerNodes[0] || model;
    if (opts.seatAnim === 'BikeRide') {
      v.gripL = makeAnchor(steerParent, 0.286, 0.966, 0.207);
      v.gripR = makeAnchor(steerParent, -0.286, 0.966, 0.207);
      if (v.cranks) {
        v.pedalL = makeAnchor(v.cranks, 0.141, 0.144, 0.022);
        v.pedalR = makeAnchor(v.cranks, -0.141, 0.406, -0.142);
      }
    } else {
      v.gripL = makeAnchor(steerParent, 0.462, 1.139, 0.163);
      v.gripR = makeAnchor(steerParent, -0.462, 1.139, 0.163);
      const footParent = v.bikeLean || model;
      v.pedalL = makeAnchor(footParent, 0.28, 0.30, -0.25);
      v.pedalR = makeAnchor(footParent, -0.28, 0.30, -0.25);
    }
    if (v.bikeLean) v.bikeLean.rotation.z = v.lean;

    /* Build animated kickstand (stand ON when parked, stand OFF when riding) */
    const ksPivot = new THREE.Group();
    ksPivot.position.set(-0.07, 0.25, -0.18);
    ksPivot.rotation.order = 'ZYX';
    const ksMat = new THREE.MeshStandardMaterial({ color: 0x2a2d32, metalness: 0.7, roughness: 0.4 });
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.29, 0.025), ksMat);
    leg.position.y = -0.145;
    leg.castShadow = true;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.02, 0.055), ksMat);
    foot.position.y = -0.285;
    ksPivot.add(leg, foot);
    (v.bikeLean || model).add(ksPivot);
    ksPivot.rotation.set(0.42, 0, -0.34);
    v.kickstand = ksPivot;
  }
  root.updateMatrixWorld(true);
  for (const n of wheelNodes.filter(n => !wheelNodes.includes(n.parent))) {
    const wb = new THREE.Box3().setFromObject(n);
    const radius = Math.max(0.1, (wb.max.y - wb.min.y) / 2);
    v.wheels.push({ node: n, radius });
  }

  let px = x, pz = z;
  if (kind !== 'boat') {
    for (let i = 0; i < 40 && blockedVehicle(v, px, pz, rot); i++) {
      const r = 1 + i * 0.5;
      px = x + Math.cos(i * 1.7) * r;
      pz = z + Math.sin(i * 1.7) * r;
    }
    root.position.set(px, world.getGroundHeight(px, pz), pz);
  } else {
    root.position.set(px, WATER_Y, pz);
  }
  root.rotation.order = 'YXZ';
  root.rotation.y = rot;
  scene.add(root);
  vehicles.push(v);
  return v;
}

function setupTrain(gltf, startS, cruiseSpeed, maxSpeed, label) {
  const root = new THREE.Group();
  const cars = [];
  function addCar(carRoot) {
    const model = gltf ? gltf.scene.clone(true) : new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.4, 16), new THREE.MeshStandardMaterial({ color: 0x337755 }));
    prep(model);
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model), size = box.getSize(new V());
    let wheelMinY = Infinity;
    model.traverse(o => {
      if (/wheel|bogie/i.test(o.name || '') && o.isMesh) {
        const b = new THREE.Box3().setFromObject(o);
        wheelMinY = Math.min(wheelMinY, b.min.y);
      }
    });
    if (!Number.isFinite(wheelMinY)) wheelMinY = box.min.y;
    model.position.y = -wheelMinY;
    carRoot.add(model);

    const wheels = [];
    model.updateMatrixWorld(true);
    model.traverse(o => {
      if (/wheel/i.test(o.name || '') && !/mesh/i.test(o.name || '')) {
        const wb = new THREE.Box3().setFromObject(o);
        wheels.push({ node: o, radius: Math.max(0.25, (wb.max.y - wb.min.y) / 2) });
      }
    });
    cars.push({ root: carRoot, wheels, offset: 0 });
    return size;
  }
  const size = addCar(root);
  const spacing = size.z + 1.5;
  for (const offset of [-spacing, -2 * spacing]) {
    const coach = new THREE.Group();
    addCar(coach);
    cars[cars.length - 1].offset = offset;
    coach.rotation.order = 'YXZ';
    scene.add(coach);
  }

  root.rotation.order = 'YXZ';
  scene.add(root);
  const tr = {
    root, kind: 'train', label,
    s: startS, speed: cruiseSpeed, cruise: cruiseSpeed, max: maxSpeed,
    w: size.x / 2, half: 2 * spacing + size.z / 2,
    mass: 15, seatOffset: size.z * 0.32, seatHeight: 1.2,
    cars, hornCool: 0,
    doors: [], open: false, waitT: 0,
  };
  trains.push(tr);
  return tr;
}

function nearest() {
  let best = null, d = 1e9;
  for (const v of [...vehicles, ...trains]) {
    if (v.dead > 0) continue;
    const q = v.root.position.distanceTo(player.root.position) - v.half + 2;
    if (q < d) { d = q; best = v; }
  }
  return [best, d];
}

function getSeatSpec(v, seatIdx = 0) {
  return v.seats?.[seatIdx] || { lat: v.seatLat || 0, off: v.seatOffset || 0, h: v.seatHeight || 0, side: Math.sign(v.seatLat || 1) || 1 };
}

function getDoorForSeat(v, seatIdx = 0) {
  if (!v?.doors?.length) return null;
  if (seatIdx === 0) return v.driverDoor;
  const spec = getSeatSpec(v, seatIdx);
  const wantSide = (v.wheelDir || 1) * (Math.sign(spec.side || -1) || -1);
  const sideDoors = v.doors.filter(d => !d.isRearOrTrunk && Math.abs(d.side) > 0);
  const sameSide = sideDoors.filter(d => d.side === wantSide).sort((a, b) => a.frontScore - b.frontScore);
  if (sameSide.length) return seatIdx >= 2 ? sameSide[0] : sameSide[sameSide.length - 1];
  return sideDoors[0] || v.driverDoor;
}

function getFreeSeatIndex(v) {
  if (!v) return -1;
  if (!v.remoteDriver) return 0;
  const total = v.seats?.length || 1;
  for (let i = 1; i < total; i++) {
    if (!v.occupants?.[i]) return i;
  }
  return -1;
}

function getDoorStandPos(v, side = 1, seatIdx = 0) {
  const a = v.root.rotation.y, p = v.root.position;
  const spec = getSeatSpec(v, seatIdx);
  const dist = v.w + (v.kind === 'heli' ? 0.65 : 0.95);
  const off = v.kind === 'heli' ? (seatIdx >= 2 ? -0.35 : -0.15) : (spec.off || 0);
  const ex = p.x + Math.cos(a) * dist * side + Math.sin(a) * off;
  const ez = p.z - Math.sin(a) * dist * side + Math.cos(a) * off;
  let gy = world.getGroundHeight(ex, ez, p.y);
  if (v.kind === 'heli' && p.y > 1.5 && gy < p.y - 1.2) {
    const ox = p.x - Math.cos(a) * dist * side + Math.sin(a) * off;
    const oz = p.z + Math.sin(a) * dist * side + Math.cos(a) * off;
    const ogy = world.getGroundHeight(ox, oz, p.y);
    if (ogy >= p.y - 1.2) return new V(ox, ogy, oz);
    gy = Math.max(gy, p.y - 0.15);
  }
  return new V(ex, v.kind === 'boat' ? Math.max(gy, WATER_Y - 1.1) : gy, ez);
}

function getSeatWorldPos(v, seatIdx = 0) {
  const a = v.root.rotation.y, sf = Math.sin(a), cf = Math.cos(a);
  const spec = getSeatSpec(v, seatIdx);
  return new V(
    v.root.position.x + sf * spec.off + cf * spec.lat,
    v.root.position.y + spec.h,
    v.root.position.z + cf * spec.off - sf * spec.lat
  );
}

function findSafeExitPos(v, seatIdx = 0) {
  const a = v.root.rotation.y, p = v.root.position;
  const spec = getSeatSpec(v, seatIdx);
  if (v.kind === 'boat') {
    const off = spec.off || 0;
    const oppSide = spec.lat ? -Math.sign(spec.lat) * 0.5 : 0.4;
    const boatSpots = [
      [0.15, off - 1.35],
      [0, off - 1.7],
      [-0.25, off - 1.35],
      [oppSide, off - 0.85],
      [0, off - 2.3],
      [0.85, off - 1.2],
      [-0.85, off - 1.2],
    ];
    for (const [lx, lz] of boatSpots) {
      const ex = p.x + Math.sin(a) * lz + Math.cos(a) * lx;
      const ez = p.z + Math.cos(a) * lz - Math.sin(a) * lx;
      const bd = getBoatDeckAt(ex, ez, p.y + spec.h + 0.6);
      if (bd && bd.boat === v && bd.y >= p.y - 0.15 && bd.y <= p.y + spec.h + 0.45) {
        return new V(ex, bd.y, ez);
      }
    }
    const ex = p.x + Math.sin(a) * (off - 1.45);
    const ez = p.z + Math.cos(a) * (off - 1.45);
    return new V(ex, p.y + Math.max(0.48, spec.h - 0.15), ez);
  }
  const sPref = Math.sign(spec.side || spec.lat || 1) || 1;
  let fallback = null;
  const candidates = v.kind === 'heli'
    ? [
        [sPref, -0.15, v.w + 0.65], [-sPref, -0.15, v.w + 0.65],
        [sPref, 0, v.w + 1.05], [-sPref, 0, v.w + 1.05],
        [0, 1, 2.2], [0, -1, 2.2],
        [0, 1, v.half + 1.0], [0, -1, v.half + 1.0],
      ]
    : [[sPref, 0, v.w + 1.05], [-sPref, 0, v.w + 1.05], [0, -1, v.half + 1.2], [0, 1, v.half + 1.2]];
  for (const [s, f, dist] of candidates) {
    const ex = p.x + Math.cos(a) * dist * s + Math.sin(a) * dist * f;
    const ez = p.z - Math.sin(a) * dist * s + Math.cos(a) * dist * f;
    if (checkStaticCollision(ex, ez, 0.45, p.y, p.y + 1.7)) continue;
    const gy = world.getGroundHeight(ex, ez, p.y);
    const pos = new V(ex, gy, ez);
    // When parked on a rooftop, prefer an exit spot that stays on the roof instead of stepping off the edge
    if (Math.abs(gy - p.y) < 1.2 && gy > WATER_Y + 0.1) return pos;
    if (!fallback && gy > WATER_Y + 0.1) fallback = pos;
  }
  return fallback || new V(p.x, p.y + 0.25, p.z);
}

function ejectAIDriver(v, fromPos = null, closeDoorAfter = false) {
  if (!v || !v.aiDriver) return null;
  const driver = v.aiDriver;
  v.aiDriver = null;
  v.ai = null;
  v.speed *= 0.15;

  const side = Math.sign(v.seatLat || 1) || 1;
  const seatPos = getSeatWorldPos(v);
  const standPos = getDoorStandPos(v, side);
  const a = v.root.rotation.y;
  // Slightly step further out so the NPC doesn't overlap the player standing at the door
  const outPos = standPos.clone();
  outPos.x += Math.cos(a) * 0.65 * side;
  outPos.z -= Math.sin(a) * 0.65 * side;
  outPos.y = world.getGroundHeight(outPos.x, outPos.z);

  // Detach from vehicle and re-parent to world scene
  scene.add(driver.root);
  driver.root.visible = true;
  driver.root.position.copy(seatPos);
  driver.root.rotation.set(0, a, 0);

  if (v.driverDoor && !v.openDriver) {
    v.openDriver = true;
    play('car_door');
  }
  if (closeDoorAfter && v.driverDoor) {
    v.doorCloseT = 0.75;
  }

  // Flee direction away from the player / car
  const away = outPos.clone().sub(fromPos || v.root.position);
  away.y = 0;
  if (away.lengthSq() < 0.01) away.set(Math.cos(a) * side, 0, -Math.sin(a) * side);
  away.normalize();
  const fleeTarget = new V(outPos.x + away.x * 26, 0, outPos.z + away.z * 26);

  Object.assign(driver, {
    home: outPos.clone(),
    target: fleeTarget,
    wait: 0,
    dead: 0,
    isFemale: !!driver.isFemale,
    fleeT: 4.5,
    bail: {
      t: 0,
      dur: 0.36,
      fromPos: seatPos,
      toPos: outPos,
    },
  });
  setAnim(driver, 'Walk', true);
  npcs.push(driver);
  return driver;
}

function toggleVehicle() {
  if (vehAnim) return; // ignore double-press mid get-in / get-out animation
  if (driving) {
    const v = driving;
    const isPass = mySeatIdx > 0;
    const maxExitSpd = isPass ? 18 : 9;
    if (v.kind !== 'boat' && v.kind !== 'plane' && v.kind !== 'heli' && Math.abs(v.speed) > maxExitSpd) {
      if (isPass) showToast('Slow down slightly to jump out safely!', 1.5);
      return;
    }
    const groundAt = world.getGroundHeight(v.root.position.x, v.root.position.z, v.root.position.y);
    if ((v.kind === 'plane' || v.kind === 'heli') && v.root.position.y > groundAt + 2.6) {
      showToast('Land near ground or a building roof before exiting!', 1.8);
      return;
    }
    if (!isPass && v.kind === 'heli') {
      v.root.position.y = groundAt;
      v.vy = 0; v.pitch = 0; v.roll = 0; v.speed = 0;
      v.root.rotation.set(0, v.root.rotation.y, 0);
    }
    const exitTo = findSafeExitPos(v, mySeatIdx);
    const door = getDoorForSeat(v, mySeatIdx);
    const hasDoors = v.kind !== 'boat' && !!door;
    if (hasDoors) {
      v.activeDoor = door;
      v.openDriver = true;
      play('car_door');
    }
    if (!isPass) {
      if (v.kind === 'boat') v.speed = 0;
      else if (v.kind !== 'train') v.speed *= 0.2;
    }
    player.root.visible = true;
    gun.visible = false;
    setAnim(player, 'Idle');
    vehAnim = {
      mode: 'exit',
      v,
      seatIdx: mySeatIdx,
      t: 0,
      dur: hasDoors ? 0.55 : 0.35,
      fromPos: getSeatWorldPos(v, mySeatIdx),
      toPos: exitTo,
      doorCloseDelay: hasDoors ? 0.35 : 0,
    };
  } else {
    const [v, d] = nearest();
    const maxEnterDist = v?.remoteDriver ? 9.5 : 7.5;
    if (!v || d > maxEnterDist) return;
    const seatIdx = getFreeSeatIndex(v);
    if (seatIdx < 0) {
      showToast(`${v.remoteDriver || 'Vehicle'} is full — no free seats!`, 1.8);
      return;
    }
    const isPass = seatIdx > 0;
    const hadDriver = !isPass && !!v.aiDriver;
    if (!isPass) v.ai = null; // hijacked!
    vel.set(0, 0, 0);
    const onThisBoatDeck = v.kind === 'boat' && getBoatDeckAt(player.root.position.x, player.root.position.z, player.root.position.y)?.boat === v;
    const door = getDoorForSeat(v, seatIdx);
    const hasDoors = v.kind !== 'boat' && !!door;
    if (hasDoors) {
      v.activeDoor = door;
      v.openDriver = true;
      play('car_door');
    }
    // Make the AI driver visibly get off / bail out through the open driver door!
    if (hadDriver) {
      ejectAIDriver(v, player.root.position, false);
    }
    const spec = getSeatSpec(v, seatIdx);
    const side = Math.sign(spec.side || spec.lat || 1) || 1;
    const standPos = onThisBoatDeck ? player.root.position.clone() : getDoorStandPos(v, side, seatIdx);
    player.root.visible = v.kind !== 'train' && v.kind !== 'plane' && v.half < 8;
    gun.visible = false;
    setAnim(player, 'Walk');
    vehAnim = {
      mode: 'enter',
      phase: hasDoors && !onThisBoatDeck ? 'to-door' : 'to-seat',
      v,
      seatIdx,
      side,
      t: 0,
      dur: hadDriver ? 0.48 : (hasDoors && !onThisBoatDeck ? 0.30 : 0.34),
      fromPos: player.root.position.clone(),
      doorPos: standPos,
      toPos: getSeatWorldPos(v, seatIdx),
    };
    if (hadDriver && !v.stolen && v.kind === 'car') {
      v.stolen = true;
      speak('driver_stolen');
    }
    if (mp?.status.roomCode) {
      const vi = vehicles.indexOf(v);
      if (vi >= 0) mp.sendEvent({ kind: 'veh_event', op: isPass ? 'door_open' : 'hijack', idx: vi, openDriver: v.openDriver });
    }
  }
}

function updateVehicleAnim(dt) {
  if (!vehAnim) return;
  const a = vehAnim, v = a.v, seatIdx = a.seatIdx || 0;
  a.t += dt;
  if (a.mode === 'enter') {
    if (v.remoteDriver) {
      a.doorPos = getDoorStandPos(v, a.side || 1, seatIdx);
    }
    if (a.phase === 'to-door') {
      const k = Math.min(1, a.t / a.dur);
      const ease = k * k * (3 - 2 * k);
      player.root.position.lerpVectors(a.fromPos, a.doorPos, ease);
      const dx = v.root.position.x - player.root.position.x;
      const dz = v.root.position.z - player.root.position.z;
      if (dx * dx + dz * dz > 0.01) player.root.rotation.y = turnTo(player.root.rotation.y, Math.atan2(dx, dz), dt * 12);
      player.mixer?.update(dt);
      if (k >= 1) {
        a.phase = 'to-seat';
        a.t = 0;
        a.dur = 0.38;
        a.fromPos = player.root.position.clone();
        setAnim(player, (v.seatAnim && player.acts[v.seatAnim]) ? v.seatAnim : 'Sit');
      }
    } else {
      const k = Math.min(1, a.t / a.dur);
      const ease = k * k * (3 - 2 * k);
      const seatNow = getSeatWorldPos(v, seatIdx);
      player.root.position.lerpVectors(a.fromPos, seatNow, ease);
      if (v.isTwoWheel) player.root.position.y += Math.sin(k * Math.PI) * 0.42;
      player.root.rotation.y = turnTo(player.root.rotation.y, v.root.rotation.y, dt * 10);
      player.mixer?.update(dt);
      if (k >= 1) {
        let finalSeat = seatIdx;
        if (finalSeat === 0 && v.remoteDriver) finalSeat = getFreeSeatIndex(v);
        else if (finalSeat > 0 && v.occupants?.[finalSeat] && !v.occupants[finalSeat].isSelf) finalSeat = getFreeSeatIndex(v);
        if (finalSeat < 0) {
          v.openDriver = false;
          player.root.position.copy(findSafeExitPos(v, seatIdx));
          player.root.visible = gun.visible = true;
          setAnim(player, 'Idle');
          vehAnim = null;
          showToast('That seat was just taken!', 1.8);
          return;
        }
        driving = v;
        mySeatIdx = finalSeat;
        if (mySeatIdx === 0) v.vy = 0;
        yaw = v.root.rotation.y;
        pitch = 0;
        player.root.visible = v.kind !== 'train' && v.kind !== 'plane' && v.half < 8;
        const door = v.activeDoor || getDoorForSeat(v, mySeatIdx);
        if (door) {
          v.openDriver = false;
          v.doorCloseT = 0;
          play('car_door', 0.45);
        }
        seatPlayerIn(v, true, 0, mySeatIdx);
        vehAnim = null;
      }
    }
  } else {
    // Exiting: step smoothly out through the open door to the ground or rooftop
    const k = Math.min(1, a.t / a.dur);
    const ease = k * k * (3 - 2 * k);
    player.root.position.lerpVectors(a.fromPos, a.toPos, ease);
    if (v.isTwoWheel) player.root.position.y += Math.sin(k * Math.PI) * 0.38;
    player.root.rotation.set(0, v.root.rotation.y, 0);
    player.mixer?.update(dt);
    if (k >= 1) {
      driving = null;
      mySeatIdx = 0;
      player.vy = 0;
      vel.set(0, 0, 0);
      player.root.position.y = Math.max(a.toPos.y, getSurfaceHeight(player.root.position.x, player.root.position.z, a.toPos.y + 0.5));
      yaw = v.root.rotation.y;
      player.root.visible = gun.visible = true;
      setAnim(player, 'Idle');
      updateEngineAudio(null);
      if ((v.activeDoor || v.driverDoor) && v.kind !== 'boat') {
        v.doorCloseT = a.doorCloseDelay || 0.35;
      }
      vehAnim = null;
    }
  }
}

const _ikA = new V(), _ikB = new V(), _ikC = new V(), _ikDir = new V(), _ikNorm = new V(), _ikBend = new V();
const _ikDesB = new V(), _ikCurDir = new V(), _ikDesDir = new V(), _ikQ1 = new THREE.Quaternion(), _ikPQ = new THREE.Quaternion();

function solveTwoBoneIK(upper, lower, end, targetW, poleHintW) {
  if (!upper || !lower || !end) return;
  upper.parent.updateMatrixWorld(true);
  upper.getWorldPosition(_ikA);
  lower.getWorldPosition(_ikB);
  end.getWorldPosition(_ikC);

  const l1 = _ikA.distanceTo(_ikB);
  const l2 = _ikB.distanceTo(_ikC);
  if (l1 < 0.01 || l2 < 0.01) return;

  _ikDir.subVectors(targetW, _ikA);
  const rawD = _ikDir.length();
  const d = THREE.MathUtils.clamp(rawD, Math.abs(l1 - l2) + 0.015, l1 + l2 - 0.01);
  if (rawD < 1e-4) return;
  _ikDir.multiplyScalar(1 / rawD);

  _ikNorm.crossVectors(_ikDir, poleHintW);
  if (_ikNorm.lengthSq() < 1e-5) _ikNorm.set(0, 1, 0).cross(_ikDir);
  _ikNorm.normalize();
  _ikBend.crossVectors(_ikNorm, _ikDir).normalize();

  const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _ikDesB.copy(_ikA).addScaledVector(_ikDir, cosA * l1).addScaledVector(_ikBend, sinA * l1);

  _ikCurDir.subVectors(_ikB, _ikA).normalize();
  _ikDesDir.subVectors(_ikDesB, _ikA).normalize();
  _ikQ1.setFromUnitVectors(_ikCurDir, _ikDesDir);
  upper.parent.getWorldQuaternion(_ikPQ);
  upper.quaternion.premultiply(_ikPQ).premultiply(_ikQ1).premultiply(_ikPQ.clone().invert()).normalize();

  upper.updateMatrixWorld(true);
  lower.getWorldPosition(_ikB);
  end.getWorldPosition(_ikC);
  _ikCurDir.subVectors(_ikC, _ikB).normalize();
  _ikDesDir.subVectors(targetW, _ikB).normalize();
  _ikQ1.setFromUnitVectors(_ikCurDir, _ikDesDir);
  lower.parent.getWorldQuaternion(_ikPQ);
  lower.quaternion.premultiply(_ikPQ).premultiply(_ikQ1).premultiply(_ikPQ.clone().invert()).normalize();
}

const _ikTarget = new V(), _ikPole = new V();

function seatPlayerIn(v, instant = false, dt = 0, seatIdx = mySeatIdx) {
  const a = v.root.rotation.y, sf = Math.sin(a), cf = Math.cos(a);
  const spec = getSeatSpec(v, seatIdx);
  player.root.rotation.order = 'YXZ';
  player.root.position.set(
    v.root.position.x + sf * spec.off + cf * spec.lat,
    v.root.position.y + spec.h,
    v.root.position.z + cf * spec.off - sf * spec.lat
  );
  player.root.rotation.y = a;
  player.root.rotation.z = v.isTwoWheel ? (v.lean || 0) : 0;
  if (player.mixer) {
    const clip = seatIdx === 0 && v.seatAnim && player.acts[v.seatAnim]
      ? v.seatAnim
      : (v.isTwoWheel && player.acts.MotoRide ? 'MotoRide' : (player.acts.Driving ? 'Driving' : player.acts.Sit ? 'Sit' : 'Idle'));
    setAnim(player, clip, instant);
    player.mixer.update(dt);
  }
  // Exact 2-bone IK locking driver hands to live handlebar grips & feet to rotating pedals / footboards
  const b = player.bones;
  if (b && v.isTwoWheel && seatIdx === 0) {
    v.root.updateMatrixWorld(true);
    player.root.updateMatrixWorld(true);
    if (v.gripL) {
      v.gripL.getWorldPosition(_ikTarget);
      _ikPole.set(cf * 0.5 - sf * 0.7, -0.5, -sf * 0.5 - cf * 0.7).normalize();
      solveTwoBoneIK(b.LeftArm, b.LeftForeArm, b.LeftHand, _ikTarget, _ikPole);
    }
    if (v.gripR) {
      v.gripR.getWorldPosition(_ikTarget);
      _ikPole.set(-cf * 0.5 - sf * 0.7, -0.5, sf * 0.5 - cf * 0.7).normalize();
      solveTwoBoneIK(b.RightArm, b.RightForeArm, b.RightHand, _ikTarget, _ikPole);
    }
    if (v.pedalL) {
      v.pedalL.getWorldPosition(_ikTarget);
      _ikPole.set(sf, 0.25, cf).normalize();
      solveTwoBoneIK(b.LeftUpLeg, b.LeftLeg, b.LeftFoot, _ikTarget, _ikPole);
    }
    if (v.pedalR) {
      v.pedalR.getWorldPosition(_ikTarget);
      _ikPole.set(sf, 0.25, cf).normalize();
      solveTwoBoneIK(b.RightUpLeg, b.RightLeg, b.RightFoot, _ikTarget, _ikPole);
    }
  }
}

function toggleDoors() {
  const [n, d] = nearest(), v = driving || (d <= 7.5 ? n : null);
  if (v && v.doors?.length) {
    v.open = !v.open;
    play('car_door');
    if (mp?.status.roomCode) {
      const vi = vehicles.indexOf(v);
      if (vi >= 0) mp.sendEvent({ kind: 'veh_event', op: 'doors', idx: vi, open: v.open });
    }
  }
}

/* Helpers */
const axis = (a, b) => {
  const kb = (keys[a] ? 1 : 0) - (keys[b] ? 1 : 0);
  const jv = (a === 'KeyW' && b === 'KeyS') ? joy.y : 0;
  return THREE.MathUtils.clamp(kb + jv, -1, 1);
};
const axis2 = (a1, a2, b1, b2) => {
  const kb = ((keys[a1] || keys[a2]) ? 1 : 0) - ((keys[b1] || keys[b2]) ? 1 : 0);
  let jv = 0;
  if (a1 === 'KeyW' && b1 === 'KeyS') jv = joy.y;
  else if (a1 === 'KeyD' && b1 === 'KeyA') jv = joy.x;
  else if (a1 === 'KeyA' && b1 === 'KeyD') jv = -joy.x;
  return THREE.MathUtils.clamp(kb + jv, -1, 1);
};
const turnTo = (cur, to, k) => cur + Math.atan2(Math.sin(to - cur), Math.cos(to - cur)) * Math.min(1, k);

function moveEntity(o, dx, dz, r, yPos) {
  const p = o.position;
  if (!checkCollision(p.x + dx, p.z, r, null, yPos)) p.x += dx;
  if (!checkCollision(p.x, p.z + dz, r, null, yPos)) p.z += dz;
}

function findClimbTarget(p, ux, uz) {
  const insideRoom = world.interiors?.some(rm => p.x >= rm.minX && p.x <= rm.maxX && p.z >= rm.minZ && p.z <= rm.maxZ);
  if (insideRoom) return null;
  const blockedAhead = inWater || !!checkCollision(p.x + ux * 0.65, p.z + uz * 0.65, 0.48, null, p.y);
  if (!blockedAhead) return null;
  for (const dist of [0.65, 1.0, 1.4, 1.85]) {
    const tx = p.x + ux * dist;
    const tz = p.z + uz * dist;
    if (world.interiors?.some(rm => tx >= rm.minX && tx <= rm.maxX && tz >= rm.minZ && tz <= rm.maxZ)) continue;
    let topY = getSurfaceHeight(tx, tz, p.y + 3.35);
    // Allow vaulting over standalone low barriers (containers, piers, low walls/fences) — never tall house/building wall colliders
    for (const b of world.staticColliders) {
      if (b.isPier || b.isRailing || /tree|lamp|sign/.test(b.sound || '') || b.hx <= 0.30 || b.hz <= 0.30) continue;
      if (b.maxY >= p.y + 0.40 && b.maxY <= p.y + 2.85 && pointHitsOBB(tx, tz, 0.25, b) && b.maxY > topY) {
        topY = b.maxY;
      }
    }
    if (topY < p.y + 0.40 || topY > p.y + 3.35) continue;
    // Reject spots underneath a taller building roof or inside hollow house shells
    const openSkyCheck = world.getGroundHeight(tx, tz, p.y + 36);
    if (openSkyCheck > topY + 0.45) continue;
    if (checkCollision(tx, tz, 0.38, null, topY + 0.08)) continue;
    return new V(tx, topY, tz);
  }
  return null;
}

/* Player Update (Walk, Run, Jump, Climb, Swim, Shoot, Prop Bump) */
let inWater = false;
function updatePlayer(dt) {
  const r = player.root, p = r.position;
  if (player.climb) {
    const c = player.climb;
    c.t += dt;
    const k = Math.min(1, c.t / c.dur);
    const liftK = Math.min(1, k / 0.55);
    const pullK = Math.max(0, (k - 0.32) / 0.68);
    p.x = THREE.MathUtils.lerp(c.from.x, c.to.x, pullK);
    p.z = THREE.MathUtils.lerp(c.from.z, c.to.z, pullK);
    p.y = k < 0.55 ? THREE.MathUtils.lerp(c.from.y, c.midY, liftK * (2 - liftK)) : THREE.MathUtils.lerp(c.midY, c.to.y, (k - 0.55) / 0.45);
    const cdx = c.to.x - c.from.x, cdz = c.to.z - c.from.z;
    if (cdx * cdx + cdz * cdz > 0.001) r.rotation.y = turnTo(r.rotation.y, Math.atan2(cdx, cdz), dt * 16);
    setAnim(player, player.acts.Climb ? 'Climb' : 'Run');
    player.mixer?.update(dt * 1.35);
    r.updateMatrixWorld(true);
    gun.visible = false;
    if (k >= 1) {
      p.copy(c.to);
      player.vy = 0;
      vel.set(0, 0, 0);
      player.climb = null;
    }
    return;
  }

  const f = axis2('KeyW', 'ArrowUp', 'KeyS', 'ArrowDown'), s = axis2('KeyD', 'ArrowRight', 'KeyA', 'ArrowLeft'), run = keys.ShiftLeft || keys.ShiftRight;
  const want = new V(Math.sin(yaw) * f - Math.cos(yaw) * s, 0, Math.cos(yaw) * f + Math.sin(yaw) * s);
  const boatUnder = getBoatDeckAt(p.x, p.z, p.y);
  const surfGround = Math.max(world.getGroundHeight(p.x, p.z, p.y), boatUnder ? boatUnder.y : -999);
  const ground = surfGround;
  inWater = ground <= WATER_Y - 0.15 && p.y <= WATER_Y + 0.15;

  if (want.lengthSq()) want.normalize().multiplyScalar(inWater ? (run ? 4.8 : 2.8) : (run ? 7.5 : 3.5));
  vel.lerp(want, Math.min(1, dt * 10));

  // Keep player on deck without clipping into high cabin bulkheads, while allowing <=0.55m step-ups
  let moveY = p.y;
  const stepX = vel.x * dt, stepZ = vel.z * dt;
  const blockedAtFeet = checkCollision(p.x + stepX, p.z + stepZ, 0.45, null, p.y);
  if (blockedAtFeet && !checkCollision(p.x + stepX, p.z + stepZ, 0.45, null, p.y + 0.55)) {
    const stepSurf = getSurfaceHeight(p.x + stepX, p.z + stepZ, p.y + 0.6);
    if (stepSurf <= p.y + 0.55) moveY = p.y + 0.55;
  }
  const prevX = p.x, prevZ = p.z;
  moveEntity(r, stepX, stepZ, 0.45, moveY);
  if (boatUnder && p.y <= boatUnder.y + 0.25) {
    const nextBoat = getBoatDeckAt(p.x, p.z, p.y);
    if (nextBoat && nextBoat.y > p.y + 0.85) { p.x = prevX; p.z = prevZ; }
  }

  // Climb onto reachable buildings, ledges, containers, piers, or boats when pressing Space
  if (keys.Space) {
    const hasMove = want.lengthSq() > 0.01;
    const ux = hasMove ? want.x / want.length() : Math.sin(r.rotation.y);
    const uz = hasMove ? want.z / want.length() : Math.cos(r.rotation.y);
    const ct = findClimbTarget(p, ux, uz);
    if (ct) {
      player.climb = { t: 0, dur: Math.min(0.68, 0.36 + (ct.y - p.y) * 0.09), from: p.clone(), to: ct, midY: ct.y + 0.32 };
      player.vy = 0;
      vel.set(0, 0, 0);
      setAnim(player, player.acts.Climb ? 'Climb' : 'Run', true);
      play('jump', 0.45);
      return;
    }
  }

  // Knock small dynamic props ONLY when driving a vehicle (not on foot!)
  const pSpeed = Math.hypot(vel.x, vel.z);
  // Play male/female voice ONLY when the player actually disturbs / bumps into an NPC
  for (const n of npcs) {
    if (n.dead || n.bail) continue;
    const dist = n.root.position.distanceTo(p);
    if (dist < 1.05 && pSpeed > 1.8 && (!n.voiceCool || n.voiceCool <= 0)) {
      n.voiceCool = 4.5;
      n.wait = 1.6;
      const dx = p.x - n.root.position.x, dz = p.z - n.root.position.z;
      n.root.rotation.y = Math.atan2(dx, dz);
      speak(n.isFemale ? (pSpeed > 4.5 ? 'female_hit' : 'female_angry') : (pSpeed > 4.5 ? 'male_hit' : 'male_angry'));
      break;
    }
  }

    if (inWater) {
    const swimOffset = pSpeed > 0.25 ? -0.58 : -0.92;
    const swimSurface = WATER_Y + swimOffset + Math.sin(performance.now() * 0.003) * 0.04;
    if (keys.Space) {
      // Hop onto nearby dock/quay/boat if close
      player.vy = 5.0;
    } else {
      player.vy = (swimSurface - p.y) * 6;
    }
    p.y += player.vy * dt;
    if (pSpeed > 0.5 && Math.random() < dt * 8) {
      spawnParticle(new V(p.x, WATER_Y + 0.04, p.z), 0xdff5ff, 0.16, 1.2, 0.55, 1.2);
    }
  } else {
    const onGround = p.y <= ground + 0.12;
    if (keys.Space && onGround) { player.vy = 6.0; play('jump', 0.4); }
    player.vy -= 16 * dt;
    p.y += player.vy * dt;
    if (p.y <= ground) {
      if (player.vy < -13) damagePlayer(Math.round((-player.vy - 12) * 5));
      p.y = ground;
      player.vy = 0;
    } else if (boatUnder && p.y <= ground + 0.14 && player.vy <= 0 && !keys.Space) {
      p.y = ground;
      player.vy = 0;
    }
  }

  const shooting = keys.Mouse || keys.ControlLeft || keys.ControlRight;
  if (shooting) r.rotation.y = turnTo(r.rotation.y, yaw, dt * 16);
  else if (pSpeed > 0.25) r.rotation.y = turnTo(r.rotation.y, Math.atan2(vel.x, vel.z), dt * 12);
  else if (!freeCam) r.rotation.y = turnTo(r.rotation.y, yaw, dt * 8);

  const airborne = !inWater && p.y > ground + 0.32;
  if (inWater) {
    setAnim(player, pSpeed > 0.25 ? (player.acts.Swim ? 'Swim' : 'Run') : (player.acts.SwimIdle ? 'SwimIdle' : 'Idle'));
  } else if (airborne && player.acts.Jump) {
    setAnim(player, 'Jump');
  } else {
    setAnim(player, pSpeed > 4.5 ? 'Run' : pSpeed > 0.3 ? 'Walk' : 'Idle');
  }
  if (pSpeed > 0.5 && !inWater && p.y <= ground + 0.06 && (stepT -= dt) <= 0) {
    play('footstep', 0.35);
    stepT = pSpeed > 4.5 ? 0.3 : 0.48;
  }
  player.mixer?.update(inWater && pSpeed > 0.25 ? dt * (run ? 1.45 : 1.05) : dt);
  if (shooting && cool <= 0 && !inWater) shoot();

  r.updateMatrixWorld(true);
  gun.visible = !inWater;
  if (player.hand) player.hand.getWorldPosition(gun.position);
  else gun.position.set(p.x - Math.cos(r.rotation.y) * 0.35, p.y + 1, p.z + Math.sin(r.rotation.y) * 0.35);
  gun.rotation.set(-gunKick * 0.6, r.rotation.y, 0, 'YXZ');
  gun.translateZ(-gunKick * 0.1);
}

/* Shooting & Bullet Physics (30 Weapons + Melee + Realistic Weapon Sounds) */
function shoot() {
  const wep = getEquippedWeapon();
  cool = wep.cool;
  gunKick = wep.melee ? 1.3 : 1.0;
  camKick = wep.melee ? 0.015 : (wep.dmg >= 70 ? 0.06 : 0.035);
  play(wep.snd || 'gunshot', 0.55, null, false);
  const ray = new THREE.Raycaster();
  const pellets = wep.pellets || 1;
  let anyPoint = null, anySound = wep.snd || 'hit_wall', anyHitId = null, anyHitVehIdx = -1;

  for (let pi = 0; pi < pellets; pi++) {
    const sx = (Math.random() - 0.5) * (wep.spread || 0);
    const sy = (Math.random() - 0.5) * (wep.spread || 0);
    ray.setFromCamera({ x: sx, y: sy }, camera);
    const o = ray.ray.origin, dir = ray.ray.direction, hit = new V();
    let best = wep.range || 140, point = null, sound = null, victim = null, hitVeh = null, hitProp = null, hitRemoteId = null;
    const skip = wep.melee ? 0.4 : o.distanceTo(player.root.position);
    const test = (pt, snd, n, v, dp, rpId = null) => {
      const d = o.distanceTo(pt);
      if (d < best && d > skip * 0.8) { best = d; point = pt.clone(); sound = snd; victim = n; hitVeh = v; hitProp = dp; hitRemoteId = rpId; }
    };

    for (const b of world.staticColliders) {
      const box = new THREE.Box3(new V(b.cx - b.hx, b.minY, b.cz - b.hz), new V(b.cx + b.hx, b.maxY, b.cz + b.hz));
      if (ray.ray.intersectBox(box, hit)) test(hit, b.sound || 'hit_wall');
    }
    for (const dp of world.dynProps) {
      if (ray.ray.intersectSphere(new THREE.Sphere(dp.pos, dp.radius * 1.1), hit)) test(hit, dp.sound, null, null, dp);
    }
    for (const v of vehicles) {
      if (v.dead > 0) continue;
      const i = ray.intersectObject(v.root, true)[0];
      if (i) test(i.point, v.kind === 'boat' ? 'hit_wood' : 'hit_car', null, v);
    }
    for (const [id, rp] of remotePlayers) {
      if (!rp.ch?.root?.visible) continue;
      const c = rp.ch.root.position;
      for (const y of [0.45, 0.95, 1.45]) {
        if (ray.ray.intersectSphere(new THREE.Sphere(new V(c.x, c.y + y, c.z), 0.38), hit)) test(hit, 'hit_person', null, null, null, id);
      }
    }
    for (const n of npcs) {
      if (n.dead) continue;
      const c = n.root.position;
      for (const y of [0.4, 0.9, 1.45]) {
        if (ray.ray.intersectSphere(new THREE.Sphere(new V(c.x, c.y + y, c.z), 0.35), hit)) test(hit, 'hit_person', n);
      }
    }
    const g = ray.intersectObjects(world.groundMeshes, false)[0];
    if (g) test(g.point, 'hit_wall');
    if (!point) continue;

    anyPoint = point;
    anySound = sound;
    if (hitRemoteId) anyHitId = hitRemoteId;
    if (hitVeh) anyHitVehIdx = vehicles.indexOf(hitVeh);

    if (pi === 0) play(sound, 0.55, point, false);
    if (victim) {
      knockNPC(victim, o, wep.melee ? 7 : Math.min(14, 4 + wep.dmg * 0.08));
    }
    if (hitProp) {
      hitProp.vel.addScaledVector(dir, 9);
      hitProp.vel.y += 3.2;
      hitProp.angVel.set((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10);
    }
    if (hitVeh && !hitVeh.exploded) {
      hitVeh.hp -= Math.max(10, Math.round(wep.dmg * 0.65));
      hitVeh.kvx += dir.x * 2.5;
      hitVeh.kvz += dir.z * 2.5;
      spawnParticle(point, 0xffaa33, 0.14, 2, 0.35, 3);
      if (hitVeh.hp < 65 && hitVeh.aiDriver) {
        ejectAIDriver(hitVeh, o, true);
        speak('driver_crash');
      }
      if (hitVeh.hp <= 0) triggerExplosion(hitVeh, true);
    }
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.08, 5, 4), new THREE.MeshBasicMaterial({ color: victim ? 0xaa1111 : 0xffcc55 }));
    m.position.copy(point);
    scene.add(m);
    impacts.push({ m, t: 1.2 });
  }

  if (!wep.melee) {
    // Firing a gun right next to a police officer triggers a 1-star wanted response!
    const pPos = player.root.position;
    if (wanted === 0 && npcs.some(n => n.isPolice && !n.dead && n.root.position.distanceTo(pPos) < 22)) {
      addCrime(1, 'Shots Fired Near Police');
    } else if (anyPoint) {
      for (const n of npcs) {
        if (!n.dead && !n.bail && n.root.position.distanceTo(pPos) < 16) {
          n.fleeT = 4.5;
          speak(n.isFemale ? 'female_rob' : 'male_rob');
          break;
        }
      }
    }
  }
  if (mp?.status.roomCode && anyPoint) {
    mp.sendShoot({
      ox: +gun.position.x.toFixed(2), oy: +gun.position.y.toFixed(2), oz: +gun.position.z.toFixed(2),
      hx: +anyPoint.x.toFixed(2), hy: +anyPoint.y.toFixed(2), hz: +anyPoint.z.toFixed(2),
      snd: wep.snd || anySound,
      hitVehIdx: anyHitVehIdx,
      hitId: anyHitId, dmg: anyHitId ? Math.min(45, Math.max(15, Math.round(wep.dmg * 0.7))) : 0,
    });
  }
}

const _upVec = new V(), _tipAxis = new V(), _tipQ = new THREE.Quaternion();
function propEffHalfH(dp) {
  _upVec.set(0, 1, 0).applyQuaternion(dp.mesh.quaternion);
  const upDot = Math.abs(_upVec.y);
  return upDot * dp.halfH + (1 - upDot) * (dp.flatHalfH ?? dp.halfH * 0.3);
}

/* Dynamic Knockable Street Props Physics (Orientation-Aware Gravity, Flat Ground Resting, Bounce, Prop-to-Prop Chain Hits) */
function updateDynProps(dt) {
  const props = world.dynProps;
  for (let i = 0; i < props.length; i++) {
    const dp = props[i];
    if (dp.hitCool > 0) dp.hitCool -= dt;
    const speedSq = dp.vel.lengthSq();
    const effH = propEffHalfH(dp);
    const upDot = Math.abs(_upVec.y);
    const gy = world.getGroundHeight(dp.pos.x, dp.pos.z) + effH;
    const onFloor = dp.pos.y <= gy + 0.05;
    const needsTip = upDot > 0.06 && upDot < 0.96 && dp.halfH > (dp.flatHalfH ?? 0.3) * 1.6;
    if (speedSq < 0.002 && onFloor && dp.angVel.lengthSq() < 0.01 && !needsTip) continue;

    // Realistic gravity & air drag
    dp.vel.y -= 24 * dt;
    dp.vel.x *= Math.exp(-0.25 * dt);
    dp.vel.z *= Math.exp(-0.25 * dt);
    dp.pos.addScaledVector(dp.vel, dt);
    if (dp.angVel.lengthSq() > 0.0001) {
      const angSpeed = dp.angVel.length();
      _tipAxis.copy(dp.angVel).multiplyScalar(1 / angSpeed);
      _tipQ.setFromAxisAngle(_tipAxis, angSpeed * dt);
      dp.mesh.quaternion.premultiply(_tipQ).normalize();
    }

    // Tipped tall poles/lamps naturally fall flat onto the ground instead of hovering diagonally
    if (needsTip && (dp.vel.y <= 0.5 || onFloor)) {
      _upVec.set(0, 1, 0).applyQuaternion(dp.mesh.quaternion);
      _tipAxis.set(-_upVec.z, 0, _upVec.x);
      if (_tipAxis.lengthSq() < 1e-4) _tipAxis.set(1, 0, 0);
      _tipAxis.normalize();
      const sign = _upVec.y >= 0 ? -1 : 1;
      const tipStep = Math.min(Math.abs(_upVec.y) * 0.9, dt * 4.8);
      _tipQ.setFromAxisAngle(_tipAxis, sign * tipStep);
      dp.mesh.quaternion.premultiply(_tipQ).normalize();
    }

    // Prop-to-prop chain collision so flying barrels/bollards knock nearby props!
    if (speedSq > 2.25) {
      for (let j = 0; j < props.length; j++) {
        if (i === j) continue;
        const op = props[j];
        if (op.hitCool > 0) continue;
        const dx = op.pos.x - dp.pos.x, dz = op.pos.z - dp.pos.z, dy = op.pos.y - dp.pos.y;
        const minR = dp.radius + op.radius;
        const d2 = dx * dx + dz * dz + dy * dy;
        if (d2 < minR * minR && d2 > 0.0001) {
          const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
          const mRatio = dp.mass / (dp.mass + op.mass);
          op.vel.x += dp.vel.x * 0.7 * mRatio + nx * 1.8;
          op.vel.z += dp.vel.z * 0.7 * mRatio + nz * 1.8;
          op.vel.y += 1.6;
          op.angVel.set(nz * 5, (Math.random() - 0.5) * 3, -nx * 5);
          op.hitCool = 0.25;
          dp.vel.x *= 0.65; dp.vel.z *= 0.65;
          play(op.sound, 0.4, op.pos);
        }
      }
    }

    const nextEffH = propEffHalfH(dp);
    const groundRaw = world.getGroundHeight(dp.pos.x, dp.pos.z);
    const nextGy = groundRaw + nextEffH;
    // Splash/sink into river or ocean
    if (groundRaw < WATER_Y + 0.05 && dp.pos.y <= WATER_Y + 0.1) {
      spawnParticle(new V(dp.pos.x, WATER_Y + 0.05, dp.pos.z), 0xdff5ff, 0.32, 2.2, 0.6, 2.2);
      dp.vel.y *= 0.2;
      dp.vel.x *= 0.5;
      dp.vel.z *= 0.5;
      if (dp.pos.y < WATER_Y - 3.5) {
        dp.pos.copy(dp.homePos);
        dp.mesh.quaternion.copy(dp.homeQuat);
        dp.vel.set(0, 0, 0);
        dp.angVel.set(0, 0, 0);
      }
      continue;
    }

    if (dp.pos.y <= nextGy) {
      dp.pos.y = nextGy;
      if (dp.vel.y < -2.2) {
        dp.vel.y *= -0.35;
        play(dp.sound, Math.min(0.65, Math.abs(dp.vel.y) * 0.08), dp.pos);
        spawnParticle(dp.pos, 0xcabca4, 0.14, 1.0, 0.3, 1.8);
      } else {
        dp.vel.y = 0;
      }
      dp.vel.x *= Math.exp(-6.5 * dt);
      dp.vel.z *= Math.exp(-6.5 * dt);
      dp.angVel.multiplyScalar(Math.exp(-8.5 * dt));
    }
    if (dp.pos.y < WATER_Y - 12) {
      dp.pos.copy(dp.homePos);
      dp.mesh.quaternion.copy(dp.homeQuat);
      dp.vel.set(0, 0, 0);
      dp.angVel.set(0, 0, 0);
    }
  }
}

/* Prop Collision for Moving Vehicles / Trains */
function collideVehicleWithProps(v, vx, vz) {
  const speed = Math.hypot(vx, vz);
  if (speed < 0.8) return;
  const p = v.root.position;
  for (const dp of world.dynProps) {
    if (dp.hitCool > 0 || Math.abs((dp.pos.y - propEffHalfH(dp)) - p.y) > 2.0) continue;
    const dx = dp.pos.x - p.x, dz = dp.pos.z - p.z;
    const reach = v.half + dp.radius;
    if (dx * dx + dz * dz > reach * reach) continue;
    for (const c of circles(v, p.x, p.z, v.root.rotation.y)) {
      const cx = dp.pos.x - c[0], cz = dp.pos.z - c[1];
      const dist = Math.hypot(cx, cz);
      if (dist < v.w + dp.radius) {
        const nx = dist > 0.01 ? cx / dist : Math.sin(v.root.rotation.y);
        const nz = dist > 0.01 ? cz / dist : Math.cos(v.root.rotation.y);
        const impulse = Math.max(4, speed * 1.15);
        dp.vel.x += nx * impulse + vx * 0.35;
        dp.vel.z += nz * impulse + vz * 0.35;
        dp.vel.y += 1.8 + Math.min(4, speed * 0.2);
        // Tip over cleanly in the direction of impact (around perpendicular horizontal axis)
        dp.angVel.set(nz * Math.min(8, 3.5 + speed * 0.3), (Math.random() - 0.5) * 2, -nx * Math.min(8, 3.5 + speed * 0.3));
        dp.hitCool = 0.35;
        play(dp.sound, Math.min(0.85, 0.25 + speed * 0.04), dp.pos);
        // Glass/spark burst when smashing traffic lights, street lamps, or signs!
        if (/lamp|traffic-light|signal|sign|phone|vending/.test(dp.name)) {
          for (let s = 0; s < 5; s++) {
            spawnParticle(dp.pos.clone().add(new V(0, dp.halfH * 0.6, 0)), s % 2 ? 0xffe066 : 0xffffff, 0.12, 2 + Math.random() * 3, 0.45, 4);
          }
        }
        break;
      }
    }
  }
}

/* Vehicle-to-Vehicle Momentum Transfer & Damage */
function resolveVehicleImpact(A, B, speedA) {
  const d = B.root.position.clone().sub(A.root.position);
  d.y = 0;
  if (d.lengthSq() < 0.01) d.set(1, 0, 0);
  d.normalize();
  const totalM = A.mass + B.mass;
  const pushB = (2 * A.mass / totalM) * Math.max(3, Math.abs(speedA)) * 0.75;
  B.kvx += d.x * pushB;
  B.kvz += d.z * pushB;
  B.angVel += (Math.random() - 0.5) * Math.min(4, Math.abs(speedA) * 0.25);
  B.root.position.x += d.x * 0.25;
  B.root.position.z += d.z * 0.25;

  const impactForce = Math.abs(speedA);
  if (impactForce > 3.5) {
    play(B.w < 0.6 ? 'hit_bike' : B.kind === 'boat' ? 'hit_wood' : 'hit_car', Math.min(0.9, impactForce * 0.06), B.root.position);
    if (impactForce > 10 && B.kind === 'car' && !B.exploded) {
      B.hp -= impactForce * 1.4;
      A.hp -= impactForce * 0.6;
      spawnParticle(B.root.position.clone().add(new V(0, 1, 0)), 0xffcc44, 0.16, 2.5, 0.4, 4);
      if (B.hp <= 0) triggerExplosion(B, A === driving);
      if (A.hp <= 0 && A.kind === 'car') triggerExplosion(A, A === driving);
    }
    if (B.ai && A === driving) speak('driver_crash');
  }
}

/* Bus Stops & Train Stations for NPC pickup / drop-off */
const BUS_STOPS = [
  { name: 'Downtown Bus Stop', x: 16, z: -8 },
  { name: 'North Blvd Stop', x: -12, z: -88 },
  { name: 'East Ave Stop', x: 36, z: 16 },
  { name: 'Harbour Quay Stop', x: -60, z: 18 },
];

const TRAIN_STATIONS = [
  { name: 'Central Station', x: 6, z: -104, platZ: -109 },
  { name: 'Desert Rail Halt', x: -248, z: -8, platX: -242 },
];

/* AI Road Waypoints — clean U-turn-free closed loops strictly along paved road centerlines */
const AI_ROUTE = [
  [-12, -88], [-12, -8], [36, -8], [36, 40], [92, 40], [92, -88],
  [-60, -88], [-60, -8], [-168, -8], [-168, 48], [-232, 48], [-232, -88],
  [-168, -88], [-168, -8], [-60, -8], [-60, 112], [-12, 112], [-12, 72],
  [92, 72], [92, -88],
];

const BUS_ROUTE = [
  [16, -8], [36, -8], [36, 40], [92, 40], [92, -88],
  [-60, -88], [-60, 72], [-12, 72], [-12, -8],
];

const AMER_PATROL_ROUTE = [
  [-168, -88], [-168, -64], [-232, -64], [-232, 80], [-168, 80], [-168, 48], [-232, 48], [-232, -88],
];

const OUTER_CITY_ROUTE = [
  [-12, -88], [244, -88], [244, 152], [-12, 152],
];

const RARE_PATROL_ROUTE = [
  [244, -88], [244, 152], [52, 152], [52, 112], [-60, 112], [-60, -8], [-168, -8], [-168, 80],
  [-232, 80], [-232, -88], [-168, -88], [-168, -8], [-60, -8], [-60, -88],
];

function getRouteFor(v) {
  if (v.ai.isBus) return BUS_ROUTE;
  if (v.ai.route === 'amer') return AMER_PATROL_ROUTE;
  if (v.ai.route === 'outer') return OUTER_CITY_ROUTE;
  if (v.ai.route === 'rare') return RARE_PATROL_ROUTE;
  return AI_ROUTE;
}

/* Pure-pursuit road follower: projects car onto current road segment [prev -> cur] and aims 6.5m ahead along right lane */
function aiLaneTarget(idx, route, pos) {
  const cur = route[idx % route.length];
  const prev = route[(idx - 1 + route.length) % route.length];
  const next = route[(idx + 1) % route.length];
  let dx = cur[0] - prev[0], dz = cur[1] - prev[1];
  const segLen = Math.hypot(dx, dz) || 1;
  dx /= segLen; dz /= segLen;
  // Right-hand lane offset (+2.0m right of road centerline: driver side right in +X/+Z world)
  const rx = -dz, rz = dx;
  const lane = 2.0;
  let ndx = next[0] - cur[0], ndz = next[1] - cur[1];
  const nl = Math.hypot(ndx, ndz) || 1;
  ndx /= nl; ndz /= nl;
  const turnDot = dx * ndx + dz * ndz;
  const cross = dx * ndz - dz * ndx; // >0 = right turn (shorter radius), <0 = left turn
  const s = (pos.x - prev[0]) * dx + (pos.z - prev[1]) * dz;
  const rem = segLen - s;
  const switchDist = cross > 0.3 ? 3.2 : 1.6;
  const lookS = Math.min(segLen, Math.max(0, s) + 6.5);
  return {
    x: prev[0] + dx * lookS + rx * lane,
    z: prev[1] + dz * lookS + rz * lane,
    rem,
    sharp: turnDot < 0.7,
    advance: rem <= switchDist,
  };
}

/* Update Vehicles, Boats, Airliner */
function updateVehicles(dt, now) {
  for (const v of vehicles) {
    // Respawn destroyed vehicles after timer
    if (v.dead > 0) {
      if (v.aiDriver) v.aiDriver.root.visible = false;
      if ((v.dead -= dt) <= 0) {
        v.dead = 0; v.exploded = false; v.hp = 100; v.speed = 0;
        v.kvx = v.kvz = v.angVel = 0;
        v.root.position.set(v.home.x, v.kind === 'boat' ? WATER_Y : world.getGroundHeight(v.home.x, v.home.z), v.home.z);
        v.root.rotation.set(0, v.home.rot, 0);
        if (v.aiDriver) v.aiDriver.root.visible = v !== driving;
      }
      continue;
    }

    if (v.doorCloseT > 0 && (v.doorCloseT -= dt) <= 0) {
      v.openDriver = false;
      v.activeDoor = v.driverDoor;
      play('car_door', 0.4);
    }
    for (const d of v.doors) {
      const shouldOpen = v.open || (v.openDriver && d === (v.activeDoor || v.driverDoor));
      if (d.node) {
        d.node.position.z = THREE.MathUtils.lerp(d.node.position.z, d.baseZ + (shouldOpen ? d.slideZ : 0), Math.min(1, dt * 8));
      } else {
        d.pivot.rotation.y = THREE.MathUtils.lerp(d.pivot.rotation.y, shouldOpen ? d.angle : 0, Math.min(1, dt * 7));
      }
    }
    if (v.kind === 'heli') {
      const targetRpm = (v === driving || v.remoteDriver) ? 18 : 0;
      v.rotorSpeed = THREE.MathUtils.lerp(v.rotorSpeed || 0, targetRpm, Math.min(1, dt * (targetRpm > 0 ? 2.2 : 0.9)));
      if (v.rotorMain) v.rotorMain.rotation.y += v.rotorSpeed * dt;
      if (v.rotorTail) v.rotorTail.rotation.x += v.rotorSpeed * 3.0 * dt;
    }
    if (v.aiDriver) v.aiDriver.root.visible = v !== driving && !v.remoteDriver;

    // Damage smoke when HP < 45
    if (v.hp < 45 && Math.random() < dt * 7) {
      spawnParticle(v.root.position.clone().add(new V(0, 1.1, 0)), 0x444444, 0.28, 2.2, 0.85, 1.2);
    }

    // Wheel rotation
    if (v.wheels.length) {
      const roll = v.speed * dt * v.wheelDir;
      for (const wh of v.wheels) wh.node.rotation.x += roll / wh.radius;
    }

    // Two-wheeler kickstand & rest-lean physics (stand ON when parked, stand OFF when riding)
    if (v.isTwoWheel) {
      const ridden = v === driving || !!v.remoteDriver;
      const moveLean = Math.abs(v.speed) > 0.5 ? -v.steerAngle * 0.22 * Math.min(1, Math.abs(v.speed) / 6) : 0;
      const targetLean = ridden ? moveLean : 0.09;
      v.lean = THREE.MathUtils.lerp(v.lean, targetLean, Math.min(1, dt * 9));
      if (v.bikeLean) v.bikeLean.rotation.z = v.lean;
      else v.inner.rotation.z = v.lean;
      if (v.kickstand) {
        const kx = ridden ? -1.45 : 0.42;
        const kz = ridden ? 0 : -0.34;
        v.kickstand.rotation.x = THREE.MathUtils.lerp(v.kickstand.rotation.x, kx, Math.min(1, dt * 12));
        v.kickstand.rotation.z = THREE.MathUtils.lerp(v.kickstand.rotation.z, kz, Math.min(1, dt * 12));
      }
      if (!ridden && v.steerNodes.length) {
        v.steerAngle = THREE.MathUtils.lerp(v.steerAngle, 0.22, Math.min(1, dt * 4));
        for (const sn of v.steerNodes) sn.rotation.y = v.steerAngle;
      }
    }

    // Boat Buoyancy & Floating Physics (even when parked!)
    if (v.kind === 'boat') {
      const p = v.root.position;
      const heave = Math.sin(now * 1.9 + v.phase) * 0.085 + Math.cos(now * 1.2 + p.x * 0.1) * 0.04;
      const wavePitch = Math.sin(now * 1.4 + v.phase) * 0.025 - Math.min(0.09, Math.max(-0.04, v.speed * 0.005));
      const waveRoll = Math.cos(now * 1.6 + v.phase) * 0.035;
      p.y = WATER_Y + heave;
      v.root.rotation.x = THREE.MathUtils.lerp(v.root.rotation.x, wavePitch, Math.min(1, dt * 6));
      v.root.rotation.z = THREE.MathUtils.lerp(v.root.rotation.z, waveRoll, Math.min(1, dt * 6));
      if (Math.abs(v.speed) > 1.5 && Math.random() < dt * 16) {
        const wake = p.clone().add(new V(-Math.sin(v.root.rotation.y) * v.half, 0.1, -Math.cos(v.root.rotation.y) * v.half));
        wake.y = WATER_Y + 0.05;
        spawnParticle(wake, 0xdff5ff, 0.3 + Math.random() * 0.25, 0.5, 0.75, 2.0);
      }
    }

    // Flashing police lightbar while patrolling or pursuing wanted player
    if (v.lightbar) {
      const on = (!!v.ai || wanted > 0) && v !== driving;
      const flip = Math.sin(now * 10 + v.phase) > 0;
      v.lightbar.redL.visible = on && flip;
      v.lightbar.blueL.visible = on && !flip;
      if (v.ai?.isPolice && wanted > 0 && v !== driving && !v.remoteDriver) {
        const dp = v.root.position.distanceTo(player.root.position);
        if (dp < 65 && (sirenCool -= dt) <= 0) {
          sirenCool = 4.2;
          play('sfx_siren', 0.38, v.root.position, false);
        }
      }
    }

    // Ambient AI traffic cars (simulated by Host/solo; smooth-synced on Non-Host peers!)
    const isGuest = mp?.status.roomCode && !mp.status.isHost;
    if (isGuest && v.aiTarget && v !== driving && !v.remoteDriver) {
      if (!cfg.traffic) { v.root.visible = false; continue; }
      v.root.visible = true;
      if (v.aiDriver) {
        v.aiDriver.root.visible = true;
        v.aiDriver.mixer?.update(dt);
      }
      const kAi = Math.min(1, dt * 10);
      v.root.position.x = THREE.MathUtils.lerp(v.root.position.x, v.aiTarget.x, kAi);
      v.root.position.z = THREE.MathUtils.lerp(v.root.position.z, v.aiTarget.z, kAi);
      const gy = world.getGroundHeight(v.root.position.x, v.root.position.z);
      v.root.position.y = THREE.MathUtils.lerp(v.root.position.y, gy, Math.min(1, dt * 16));
      v.root.rotation.y = turnTo(v.root.rotation.y, v.aiTarget.ry, kAi);
      v.speed = v.aiTarget.spd || 0;
    } else if (!isGuest && v.ai && v !== driving && !v.remoteDriver) {
      if (!cfg.traffic) { v.root.visible = false; continue; }
      v.root.visible = true;
      if (v.aiDriver?.mixer) v.aiDriver.mixer.update(dt);
      const route = getRouteFor(v);
      let busStopped = false;

      if (v.stopCool > 0) v.stopCool -= dt;
      if (v.ai.isBus && v.stopT > 0) {
        v.stopT -= dt;
        v.open = true;
        busStopped = true;
        if (v.stopT <= 0) {
          v.open = false;
          v.stopCool = 12;
          const drop = v.passengers > 0 && Math.random() < 0.6;
          if (drop) {
            v.passengers = Math.max(0, v.passengers - 1);
            const near = npcs.find(n => !n.dead && !n.bail && n.root.position.distanceTo(v.root.position) > 45);
            if (near) {
              const side = Math.sign(v.seatLat || 1) || 1;
              const out = getDoorStandPos(v, side);
              near.root.position.copy(out);
              near.home.copy(out);
              near.target = new V(out.x + (Math.random() - 0.5) * 10, 0, out.z + (Math.random() - 0.5) * 10);
            }
          } else {
            v.passengers = Math.min(8, (v.passengers || 0) + 1);
          }
        }
      } else if (v.ai.isBus && !v.stopCool) {
        const stop = BUS_STOPS.find(bs => Math.hypot(bs.x - v.root.position.x, bs.z - v.root.position.z) < 4.5);
        if (stop) {
          v.stopT = 3.0;
          v.open = true;
          busStopped = true;
          play('car_door', 0.45, v.root.position);
        }
      }

      let tgt = aiLaneTarget(v.ai.idx, route, v.root.position);
      if (tgt.advance) {
        v.ai.idx = (v.ai.idx + 1) % route.length;
        tgt = aiLaneTarget(v.ai.idx, route, v.root.position);
      }
      const dx = tgt.x - v.root.position.x, dz = tgt.z - v.root.position.z;
      const wantYaw = Math.atan2(dx, dz);
      const yawErr = Math.abs(Math.atan2(Math.sin(wantYaw - v.root.rotation.y), Math.cos(wantYaw - v.root.rotation.y)));
      if (!busStopped) v.root.rotation.y = turnTo(v.root.rotation.y, wantYaw, dt * 5.2);
      const fx = Math.sin(v.root.rotation.y), fz = Math.cos(v.root.rotation.y);

      // Slow down for corners or sharp upcoming turns so cars hug the road smoothly
      let targetSpeed = busStopped ? 0 : v.ai.speed * (tgt.sharp && tgt.rem < 11 ? 0.45 : yawErr > 0.35 ? 0.45 : 1.0);

      // Downtown Crossroads (-12, -8) traffic signal cycle (18s period: 0..9s E-W green, 9..18s N-S green)
      const ewGreen = (now % 18) < 9;
      const distCrossX = -12 - v.root.position.x, distCrossZ = -8 - v.root.position.z;
      const alongCross = distCrossX * fx + distCrossZ * fz;
      const perpCross = Math.abs(-distCrossX * fz + distCrossZ * fx);
      if (alongCross > 5.5 && alongCross < 13.5 && perpCross < 4.2) {
        const headingEW = Math.abs(fx) > Math.abs(fz);
        if ((headingEW && !ewGreen) || (!headingEW && ewGreen)) targetSpeed = 0;
      }

      // True BUMPER-TO-BUMPER forward radar (prevents nose-to-tail pileups!)
      const checkGap = (ox, oz, otherHalf, halfLaneW) => {
        const ax = ox - v.root.position.x, az = oz - v.root.position.z;
        const along = ax * fx + az * fz;
        const across = Math.abs(-ax * fz + az * fx);
        if (along <= 0 || across >= halfLaneW) return Infinity;
        return along - v.half - otherHalf;
      };
      let minGap = Infinity;
      let blockedByPlayer = false;
      const pGap = checkGap(player.root.position.x, player.root.position.z, 0.5, v.w + 1.2);
      if (pGap < minGap) { minGap = pGap; blockedByPlayer = pGap < 4.0; }
      for (const n of npcs) {
        if (n.dead) continue;
        minGap = Math.min(minGap, checkGap(n.root.position.x, n.root.position.z, 0.45, v.w + 1.0));
      }
      for (const ov of vehicles) {
        if (ov === v || ov.dead > 0 || ov.kind === 'boat' || ov.kind === 'plane') continue;
        // Ignore vehicles traveling in the opposite direction on the other side of the road!
        const sameHeading = (fx * Math.sin(ov.root.rotation.y) + fz * Math.cos(ov.root.rotation.y)) > -0.35;
        const g = checkGap(ov.root.position.x, ov.root.position.z, ov.half, sameHeading ? (v.w + ov.w + 0.7) : (v.w + ov.w * 0.5));
        minGap = Math.min(minGap, g);
      }
      for (const tr of trains) {
        for (const car of tr.cars) {
          minGap = Math.min(minGap, checkGap(car.root.position.x, car.root.position.z, 3.0, v.w + tr.w + 1.2));
        }
      }

      if (v.speed > 5 && !driving && pGap < 1.0 && Math.abs(player.root.position.y - v.root.position.y) < 1.8) {
        damagePlayer(Math.round(v.speed * 1.4));
      }
      if (minGap < 2.6) targetSpeed = 0;
      else if (minGap < 9.5) targetSpeed *= (minGap - 2.6) / 6.9;

      // Honk gently if player intentionally blocks road; never shout random driver_crash voices unless actually hit
      if (targetSpeed === 0 && !busStopped) {
        v.waitJamT = (v.waitJamT || 0) + dt;
        if (blockedByPlayer && v.waitJamT > 1.6 && (!v.hornSpam || v.hornSpam <= 0)) {
          v.hornSpam = 6.0;
          play('horn', 0.3, v.root.position);
        }
      } else {
        v.waitJamT = 0;
      }
      if (v.hornSpam > 0) v.hornSpam -= dt;

      v.speed = THREE.MathUtils.lerp(v.speed, targetSpeed, Math.min(1, dt * (targetSpeed < v.speed ? 7.5 : 3.0)));
      const nextX = v.root.position.x + fx * v.speed * dt;
      const nextZ = v.root.position.z + fz * v.speed * dt;
      const hit = blockedVehicle(v, nextX, nextZ, v.root.rotation.y);
      if (hit && !hit.root) v.stuckT = (v.stuckT || 0) + dt;
      else v.stuckT = 0;
      if (!hit || ((v.waitJamT > 3.2 || v.stuckT > 2.2) && !hit.root)) {
        const gy = world.getGroundHeight(nextX, nextZ);
        const fAhead = world.getGroundHeight(nextX + fx * 1.4, nextZ + fz * 1.4);
        const fBehind = world.getGroundHeight(nextX - fx * 1.4, nextZ - fz * 1.4);
        v.root.position.set(nextX, THREE.MathUtils.lerp(v.root.position.y, gy, Math.min(1, dt * 16)), nextZ);
        v.root.rotation.x = THREE.MathUtils.lerp(v.root.rotation.x, -Math.atan2(fAhead - fBehind, 2.8), Math.min(1, dt * 10));
        collideVehicleWithProps(v, fx * v.speed, fz * v.speed);
      } else {
        v.speed = THREE.MathUtils.lerp(v.speed, 0, Math.min(1, dt * 10));
      }
    }

    // Knockback sliding physics for bumped/parked vehicles
    if (v !== driving && !v.remoteDriver && (Math.abs(v.kvx) > 0.05 || Math.abs(v.kvz) > 0.05 || Math.abs(v.angVel) > 0.01)) {
      const nx = v.root.position.x + v.kvx * dt;
      const nz = v.root.position.z + v.kvz * dt;
      const na = v.root.rotation.y + v.angVel * dt;
      const okWater = v.kind !== 'boat' || world.getLandHeight(nx, nz) < WATER_Y + 0.12;
      if (okWater && !blockedVehicle(v, nx, nz, na)) {
        v.root.position.x = nx;
        v.root.position.z = nz;
        if (v.kind !== 'boat') v.root.position.y = world.getGroundHeight(nx, nz, v.root.position.y);
        v.root.rotation.y = na;
        collideVehicleWithProps(v, v.kvx, v.kvz);
      } else {
        v.kvx *= -0.3; v.kvz *= -0.3;
      }
      v.kvx *= Math.exp(-3.8 * dt);
      v.kvz *= Math.exp(-3.8 * dt);
      v.angVel *= Math.exp(-4.5 * dt);
    }
  }

  const v = driving;
  if (!v || v.kind === 'train') return;
  updateEngineAudio(v);
  if (mySeatIdx > 0) return;

  const gas = axis2('KeyW', 'ArrowUp', 'KeyS', 'ArrowDown'), steer = axis2('KeyA', 'ArrowLeft', 'KeyD', 'ArrowRight'), brake = keys.Space;
  if (gas) v.speed += gas * (gas * v.speed < 0 ? 22 : (v.kind === 'plane' || v.kind === 'heli' ? 14 : 11)) * dt;
  v.speed *= Math.exp(-(brake && v.kind !== 'plane' && v.kind !== 'heli' ? 2.6 : gas ? 0.14 : 0.75) * dt);
  v.speed = THREE.MathUtils.clamp(v.speed, v.kind === 'boat' ? -6 : v.kind === 'heli' ? -14 : -8, v.max * (keys.ShiftLeft ? 1.25 : 1));

  // Visual steering wheel, front fork/knuckle, and bicycle cranks
  v.steerAngle = THREE.MathUtils.lerp(v.steerAngle || 0, steer * 0.45, Math.min(1, dt * 10));
  for (const sn of v.steerNodes) sn.rotation.y = v.steerAngle;
  if (v.cranks) {
    v.crankAngle += (v.speed / 0.31) * dt * v.wheelDir;
    v.cranks.rotation.x = v.crankAngle;
  }

  const r = v.root;
  if (v.kind === 'heli') {
    const ground = world.getGroundHeight(r.position.x, r.position.z, r.position.y);
    const lift = (keys.Space ? 1 : (keys.KeyQ || keys.KeyZ) ? -1 : 0);
    const airborne = r.position.y > ground + 0.08 || lift > 0;
    const turnRate = steer * 1.5;
    const a = r.rotation.y + turnRate * dt;
    if (airborne) {
      const boost = keys.ShiftLeft || keys.ShiftRight ? 1.35 : 1;
      // Fast responsive liftoff from ground or rooftop, smooth hover, and reliable re-takeoff after landing
      const wantVy = lift > 0 ? 12 * boost : lift < 0 ? -10 * boost : 0;
      v.vy = lift > 0 && r.position.y <= ground + 0.45
        ? Math.max(v.vy || 0, 7.5)
        : THREE.MathUtils.lerp(v.vy || 0, wantVy, Math.min(1, dt * 5.0));
      v.pitch = THREE.MathUtils.lerp(v.pitch, THREE.MathUtils.clamp(gas * 0.24, -0.25, 0.25), Math.min(1, dt * 5));
      v.roll = THREE.MathUtils.lerp(v.roll, -steer * 0.28, Math.min(1, dt * 5));
      const nx = r.position.x + Math.sin(a) * v.speed * dt;
      const nz = r.position.z + Math.cos(a) * v.speed * dt;
      const ny = r.position.y + v.vy * dt;
      if (ny < ground + 1.4 && blockedVehicle(v, nx, nz, a)) {
        if (!blockedVehicle(v, nx, r.position.z, a)) r.position.x = nx;
        else if (!blockedVehicle(v, r.position.x, nz, a)) r.position.z = nz;
        else v.speed *= -0.15;
      } else {
        r.position.x = nx;
        r.position.z = nz;
      }
      const nextGround = world.getGroundHeight(r.position.x, r.position.z, Math.max(r.position.y, ny));
      r.position.y = Math.max(nextGround, Math.min(120, ny));
      if (r.position.y <= nextGround + 0.05 && lift <= 0) {
        r.position.y = nextGround;
        v.vy = 0; v.pitch = 0; v.roll = 0; v.speed *= Math.exp(-6 * dt);
      }
      r.rotation.set(v.pitch, a, v.roll);
      yaw += turnRate * dt;
    } else {
      v.vy = 0; v.pitch = 0; v.roll = 0; v.speed *= 0.85;
      r.position.y = ground;
      r.rotation.set(0, a, 0);
      yaw += turnRate * dt;
    }
    seatPlayerIn(v, false, dt);
    return;
  }

  if (v.kind === 'plane') {
    for (const pr of v.props) pr.rotation.z += dt * (4 + Math.abs(v.speed) * 1.4);
    const ground = world.getGroundHeight(r.position.x, r.position.z);
    const airborne = r.position.y > ground + 0.35 || (v.speed > 18 && keys.Space);
    const turnRate = steer * (airborne ? 1.15 : 0.9 * THREE.MathUtils.clamp(v.speed / 8, -1, 1));
    const a = r.rotation.y + turnRate * dt;
    if (airborne) {
      const climb = (keys.Space || keys.ArrowUp ? 1 : keys.KeyQ || keys.ArrowDown ? -1 : 0);
      v.pitch = THREE.MathUtils.clamp(v.pitch + climb * 0.65 * dt - v.pitch * 0.3 * dt, -0.45, 0.45);
      v.roll = THREE.MathUtils.lerp(v.roll, -steer * 0.45, Math.min(1, dt * 4));
      r.position.x += Math.sin(a) * v.speed * dt;
      r.position.z += Math.cos(a) * v.speed * dt;
      r.position.y = Math.max(ground, r.position.y + (Math.sin(v.pitch) * v.speed + (v.speed > 18 ? 1.2 : -3.5)) * dt);
      r.rotation.set(-v.pitch, a, v.roll);
      yaw += turnRate * dt;
    } else {
      const nx = r.position.x + Math.sin(a) * v.speed * dt, nz = r.position.z + Math.cos(a) * v.speed * dt;
      if (blockedVehicle(v, nx, nz, a)) { v.speed *= -0.25; play('hit_metal', 0.6); }
      else { r.position.set(nx, ground, nz); r.rotation.set(0, a, 0); yaw += turnRate * dt; }
      v.pitch = 0; v.roll = 0;
    }
    seatPlayerIn(v, false, dt);
    return;
  }

  if (v.kind === 'boat') {
    const turn = steer * 1.45 * THREE.MathUtils.clamp(Math.abs(v.speed) / 4 + 0.35, 0.35, 1.1) * Math.sign(v.speed || 1) * dt;
    const a = r.rotation.y + turn;
    const nx = r.position.x + Math.sin(a) * v.speed * dt;
    const nz = r.position.z + Math.cos(a) * v.speed * dt;
    const boatHits = (bx, bz) =>
      circles(v, bx, bz, a).some(c => world.getLandHeight(c[0], c[1]) > WATER_Y + 0.14) ||
      blockedVehicle(v, bx, bz, a);
    const hitFull = boatHits(nx, nz);
    if (hitFull) {
      // Allow smooth sliding along quay/pontoon edges instead of locking up!
      if (!boatHits(nx, r.position.z)) {
        r.position.x = nx; r.rotation.y = a; yaw += turn;
      } else if (!boatHits(r.position.x, nz)) {
        r.position.z = nz; r.rotation.y = a; yaw += turn;
      } else {
        if (hitFull.root) resolveVehicleImpact(v, hitFull, v.speed);
        else if (Math.abs(v.speed) > 2.5) play('hit_wood', 0.6, r.position);
        v.speed *= -0.3;
        r.rotation.y = a;
        yaw += turn;
      }
    } else {
      r.position.x = nx;
      r.position.z = nz;
      r.rotation.y = a;
      r.rotation.z = THREE.MathUtils.lerp(r.rotation.z, -steer * 0.12 * Math.min(1, Math.abs(v.speed) / 10), Math.min(1, dt * 5));
      yaw += turn;
    }
    seatPlayerIn(v, false, dt);
    return;
  }

  // Ground Car / Bike / Truck / Bus
  const turn = steer * (brake ? 2.4 : 1.7) * THREE.MathUtils.clamp(v.speed / 7, -1, 1) * dt;
  const a = r.rotation.y + turn;
  const nx = r.position.x + Math.sin(a) * v.speed * dt;
  const nz = r.position.z + Math.cos(a) * v.speed * dt;
  const hit = blockedVehicle(v, nx, nz, a);

  if (hit) {
    if (hit.root) {
      resolveVehicleImpact(v, hit, v.speed);
      const ratio = hit.mass / (v.mass + hit.mass);
      v.speed *= -0.35 * ratio;
    } else {
      if (Math.abs(v.speed) > 4) play(hit.sound || 'hit_car', Math.min(0.8, Math.abs(v.speed) * 0.05));
      v.speed *= -0.25;
    }
  } else {
    const gy = world.getGroundHeight(nx, nz);
    // Water slowdown if car drives into deep river/sea
    if (gy < WATER_Y + 0.05) {
      v.speed *= Math.exp(-3.5 * dt);
      r.position.set(nx, Math.max(WATER_Y - 0.6, gy), nz);
    } else {
      const fAhead = world.getGroundHeight(nx + Math.sin(a) * 1.4, nz + Math.cos(a) * 1.4);
      const fBehind = world.getGroundHeight(nx - Math.sin(a) * 1.4, nz - Math.cos(a) * 1.4);
      const slopePitch = Math.atan2(fAhead - fBehind, 2.8);
      r.position.x = nx;
      r.position.z = nz;
      r.position.y = THREE.MathUtils.lerp(r.position.y, gy, Math.min(1, dt * 18));
      r.rotation.x = THREE.MathUtils.lerp(r.rotation.x, -slopePitch, Math.min(1, dt * 10));
      r.rotation.z = v.isTwoWheel ? 0 : THREE.MathUtils.lerp(r.rotation.z, -steer * 0.06 * Math.min(1, Math.abs(v.speed) / 15), Math.min(1, dt * 8));
    }
    r.rotation.y = a;
    yaw += turn;
    collideVehicleWithProps(v, Math.sin(a) * v.speed, Math.cos(a) * v.speed);
  }

  if (brake && Math.abs(v.speed) > 6 && (v.skid -= dt) <= 0) { play('skid', 0.4); v.skid = 0.7; }
  seatPlayerIn(v, false, dt);
  for (const n of npcs) {
    if (!n.dead && Math.abs(v.speed) > 2.5 && n.root.position.distanceTo(r.position) < v.half + 0.6) {
      knockNPC(n, r.position, Math.max(6, Math.abs(v.speed) * 0.75));
    }
  }
}

/* Closed-Loop Trains (Autonomous on Host + Synced across all roommates) */
function updateTrains(dt) {
  const sp = world.trackSpline;
  const isGuest = mp?.status.roomCode && !mp.status.isHost;
  for (let trIdx = 0; trIdx < trains.length; trIdx++) {
    const tr = trains[trIdx];
    const curPos = sp.sample(tr.s);
    if (tr.hornCool > 0) tr.hornCool -= dt;
    let remoteTrainDriver = null;
    for (const rp of remotePlayers.values()) {
      if (rp.trainIdx === trIdx) { remoteTrainDriver = rp; break; }
    }
    if (driving === tr) {
      updateEngineAudio(tr);
      const gas = axis('KeyW', 'KeyS'), brake = keys.Space;
      if (gas) tr.speed += gas * 10 * dt;
      tr.speed *= Math.exp(-(brake ? 2.5 : gas ? 0.08 : 0.35) * dt);
      tr.speed = THREE.MathUtils.clamp(tr.speed, -10, tr.max * (keys.ShiftLeft ? 1.25 : 1));
    } else if (remoteTrainDriver) {
      tr.speed = remoteTrainDriver.trSpd || 0;
      let ds = remoteTrainDriver.trS - tr.s;
      if (ds > sp.totalLength * 0.5) ds -= sp.totalLength;
      if (ds < -sp.totalLength * 0.5) ds += sp.totalLength;
      tr.s = (tr.s + ds * Math.min(1, dt * 10) + sp.totalLength) % sp.totalLength;
    } else if (isGuest && typeof tr.netS === 'number') {
      tr.speed = tr.netSpd ?? tr.speed;
      let ds = tr.netS - tr.s;
      if (ds > sp.totalLength * 0.5) ds -= sp.totalLength;
      if (ds < -sp.totalLength * 0.5) ds += sp.totalLength;
      tr.s = (tr.s + ds * Math.min(1, dt * 8) + sp.totalLength) % sp.totalLength;
    } else {
      const st = TRAIN_STATIONS.find(s => Math.hypot(curPos.x - s.x, curPos.z - s.z) < 4.0);
      if (tr.stopCool > 0) tr.stopCool -= dt;
      if (tr.waitT > 0) {
        tr.waitT -= dt;
        tr.speed = THREE.MathUtils.lerp(tr.speed, 0, Math.min(1, dt * 6));
        tr.open = true;
        if (tr.waitT <= 0) {
          tr.open = false;
          tr.stopCool = 14;
          tr.passengers = Math.max(0, Math.min(16, (tr.passengers ?? 4) + (Math.random() < 0.5 ? 2 : -1)));
        }
      } else {
        if (st && !tr.stopCool && Math.abs(tr.speed) > 2) {
          tr.waitT = 4.0;
          tr.open = true;
          play('horn', 0.3, tr.root.position);
          const drop = npcs.find(n => !n.dead && !n.bail && n.root.position.distanceTo(tr.root.position) > 65);
          if (drop) {
            const px = st.platX ?? st.x;
            const pz = st.platZ ?? st.z;
            drop.root.position.set(px, world.getGroundHeight(px, pz), pz);
            drop.home.copy(drop.root.position);
            drop.target = null;
          }
        }
        tr.speed = THREE.MathUtils.lerp(tr.speed, tr.cruise, Math.min(1, dt * 2.5));
      }
      const nearCrossing = (Math.abs(curPos.x - (-12)) < 6 || Math.abs(curPos.x - 80) < 6);
      if (nearCrossing && tr.hornCool <= 0 && curPos && player.root.position.distanceTo(tr.root.position) < 55) {
        play('horn', 0.28, tr.root.position);
        tr.hornCool = 6;
      }
    }

    for (const car of tr.cars) {
      for (const wh of car.wheels) wh.node.rotation.x += (tr.speed * dt) / wh.radius;
    }

    if (!remoteTrainDriver && !(isGuest && typeof tr.netS === 'number' && driving !== tr)) {
      tr.s = (tr.s + tr.speed * dt + sp.totalLength) % sp.totalLength;
    }
    for (const car of tr.cars) {
      const pose = sp.sample(tr.s + car.offset);
      car.root.position.set(pose.x, pose.y, pose.z);
      car.root.rotation.y = pose.yaw;
      car.root.rotation.x = -pose.pitch;
    }
    const pose = sp.sample(tr.s);

    if (driving === tr) seatPlayerIn(tr);

    // Train heavy impact against cars, props, NPCs, and player on tracks
    if (Math.abs(tr.speed) > 1.5) {
      const vx = pose.dirX * tr.speed, vz = pose.dirZ * tr.speed;
      collideVehicleWithProps(tr, vx, vz);
      if (driving !== tr && Math.abs(player.root.position.y - tr.root.position.y) < 3) {
        for (const c of circles(tr, tr.root.position.x, tr.root.position.z, tr.root.rotation.y)) {
          const dx = player.root.position.x - c[0], dz = player.root.position.z - c[1];
          const dist = Math.hypot(dx, dz);
          if (dist < tr.w + 0.55) {
            const nx = dist > 0.01 ? dx / dist : 1, nz = dist > 0.01 ? dz / dist : 0;
            vel.set(nx * 14 + vx * 0.5, 0, nz * 14 + vz * 0.5);
            player.vy = 5;
            damagePlayer(28);
            break;
          }
        }
      }
      for (const v of vehicles) {
        if (v.trainHitCool > 0) v.trainHitCool -= dt;
        if (v.dead > 0 || v.kind === 'boat' || v.trainHitCool > 0) continue;
        if (Math.abs(v.root.position.y - tr.root.position.y) > 3.5) continue;
        // Check ACTUAL per-car proximity (NOT giant 45m tr.half bubble!)
        let touched = false;
        for (const car of tr.cars) {
          const cp = car.root.position;
          const dx = v.root.position.x - cp.x, dz = v.root.position.z - cp.z;
          const hitDist = tr.w + v.w + 0.35;
          if (dx * dx + dz * dz < hitDist * hitDist) {
            touched = true;
            // Gentle safe bump clear of the rails with cooldown so the car doesn't explode in one crossing!
            const d = Math.hypot(dx, dz) || 1;
            const nx = dx / d, nz = dz / d;
            v.kvx += nx * Math.max(6, Math.abs(tr.speed) * 0.8);
            v.kvz += nz * Math.max(6, Math.abs(tr.speed) * 0.8);
            v.root.position.x += nx * 0.8;
            v.root.position.z += nz * 0.8;
            v.trainHitCool = 0.9;
            if (!v.exploded) {
              v.hp = Math.max(v === driving ? 20 : 0, v.hp - 12);
              spawnParticle(v.root.position.clone().add(new V(0, 1, 0)), 0xffcc44, 0.16, 2.5, 0.4, 4);
              play('hit_car', 0.8, v.root.position);
              if (v !== driving && v.hp <= 0) triggerExplosion(v);
            }
            break;
          }
        }
        if (touched) continue;
      }
      for (const n of npcs) {
        if (n.dead) continue;
        for (const car of tr.cars) {
          if (n.root.position.distanceTo(car.root.position) < tr.w + 2.5) {
            knockNPC(n, car.root.position, Math.max(10, Math.abs(tr.speed)), driving === tr);
            break;
          }
        }
      }
    }
  }
}

/* NPCs Update (Authoritative on Host/solo; synced on roommates + GTA Police Pursuit/Shoot/Arrest) */
function updateNPCs(dt) {
  const isGuest = mp?.status.roomCode && !mp.status.isHost;
  if (crimeDecayT > 0 && (crimeDecayT -= dt) <= 0) crimeCount = 0;

  let copNearLocal = false;
  for (const n of npcs) {
    if (n.voiceCool > 0) n.voiceCool -= dt;
    if (n.shootCool > 0) n.shootCool -= dt;
    const r = n.root, p = r.position;
    if (n.dead) {
      if (Math.abs(n.kvx) > 0.05 || Math.abs(n.kvz) > 0.05 || n.vy !== 0) {
        n.vy -= 18 * dt;
        p.x += n.kvx * dt;
        p.z += n.kvz * dt;
        p.y += n.vy * dt;
        const gy = world.getGroundHeight(p.x, p.z);
        if (p.y <= gy) { p.y = gy; n.vy = 0; n.kvx *= Math.exp(-6 * dt); n.kvz *= Math.exp(-6 * dt); }
      }
      if ((n.dead -= dt) <= 0) {
        n.dead = 0; n.kvx = n.kvz = n.vy = 0;
        r.rotation.x = 0;
        if (!isGuest) p.set(n.home.x, world.getGroundHeight(n.home.x, n.home.z), n.home.z);
        n.target = null;
      }
      continue;
    }
    if (n.bail) {
      r.visible = true;
      n.bail.t += dt;
      const k = Math.min(1, n.bail.t / n.bail.dur);
      const ease = k * k * (3 - 2 * k);
      p.lerpVectors(n.bail.fromPos, n.bail.toPos, ease);
      setAnim(n, 'Walk');
      n.mixer?.update(dt);
      if (k >= 1) n.bail = null;
      continue;
    }

    // Police pursue & shoot ONLY players who have wanted > 0 (peaceful players are never disturbed)
    if (n.isPolice && wanted > 0 && player) {
      const pPos = player.root.position;
      const dp = p.distanceTo(pPos);
      if (dp < 60 && Math.abs(pPos.y - p.y) < 8) {
        copNearLocal = copNearLocal || dp < 36;
        r.visible = true;
        const dx = pPos.x - p.x, dz = pPos.z - p.z;
        r.rotation.y = turnTo(r.rotation.y, Math.atan2(dx, dz), dt * 10);
        if (dp > 2.2) {
          const spd = 4.6;
          const sx = (dx / dp) * spd * dt, sz = (dz / dp) * spd * dt;
          if (!checkCollision(p.x + sx * 4, p.z + sz * 4, 0.45, null, p.y)) {
            p.x += sx; p.z += sz;
            p.y = world.getGroundHeight(p.x, p.z);
          }
          setAnim(n, 'Run');
        } else {
          setAnim(n, 'Idle');
        }
        const canBust = !driving || (Math.abs(driving.speed) < 2.2 && driving.kind !== 'heli' && driving.kind !== 'plane');
        if (dp < 2.6 && canBust) {
          bustProg += dt * 1.1;
          if (bustProg >= 1.4) { arrestPlayer(); return; }
        } else if (dp < 26 && (!n.shootCool || n.shootCool <= 0)) {
          n.shootCool = Math.max(0.75, 1.8 - wanted * 0.2);
          play('sfx_pistol', 0.42, p, false);
          spawnParticle(p.clone().add(new V(0, 1.35, 0)), 0xffd050, 0.12, 1.5, 0.18, 2);
          if (!checkStaticCollision((p.x + pPos.x) * 0.5, (p.z + pPos.z) * 0.5, 0.2, p.y + 0.8, p.y + 1.5)) {
            damagePlayer(8 + wanted * 2, 'Police');
          }
        }
        n.mixer?.update(dt);
        continue;
      }
    }

    if (isGuest && n.netTarget) {
      const nt = n.netTarget;
      const kNp = Math.min(1, dt * 10);
      p.x = THREE.MathUtils.lerp(p.x, nt.x, kNp);
      p.z = THREE.MathUtils.lerp(p.z, nt.z, kNp);
      p.y = THREE.MathUtils.lerp(p.y, nt.y ?? world.getGroundHeight(p.x, p.z), kNp);
      r.rotation.y = turnTo(r.rotation.y, nt.ry, kNp);
      if (nt.ac === 3) {
        r.rotation.x = -Math.PI / 2;
      } else {
        r.rotation.x = 0;
        const clip = nt.ac === 2 ? 'Run' : nt.ac === 1 ? 'Walk' : 'Idle';
        setAnim(n, clip);
      }
      r.visible = p.distanceToSquared(camera.position) <= 130 * 130;
      if (r.visible && nt.ac !== 3) n.mixer?.update(dt);
      continue;
    }
    if (p.distanceToSquared(camera.position) > 130 * 130) { r.visible = false; continue; }
    r.visible = true;
    const fleeing = n.fleeT > 0;
    if (fleeing) n.fleeT -= dt;
    if (n.guard) {
      // Guard officers stand alert at their post and scan the area
      setAnim(n, 'Idle');
      r.rotation.y = n.guardYaw + Math.sin(performance.now() * 0.0009 + n.home.x) * 0.45;
      n.mixer?.update(dt);
      continue;
    }
    if (n.wait > 0 && !fleeing) { n.wait -= dt; setAnim(n, 'Idle'); }
    else if (!n.target) n.target = new V(n.home.x + (Math.random() - 0.5) * n.patrolRadius, 0, n.home.z + (Math.random() - 0.5) * n.patrolRadius);
    else {
      const moveSpd = fleeing ? 4.2 : 1.4;
      const dx = n.target.x - p.x, dz = n.target.z - p.z, d = Math.hypot(dx, dz);
      const sx = (dx / d) * moveSpd * dt, sz = (dz / d) * moveSpd * dt;
      const nx = p.x + sx * 12, nz = p.z + sz * 12;
      const nextY = world.getGroundHeight(nx, nz);
      const nearTrack = Math.abs(nz - (-104)) < 4.5 || Math.abs(nz - 96) < 4.5 || Math.abs(nx - 80) < 4.5 || Math.abs(nx - (-248)) < 4.5;
      if (d < 0.6 || nearTrack || nextY < WATER_Y + 0.1 || checkCollision(p.x + sx * 18, p.z + sz * 18, 0.45, null, p.y)) {
        n.target = null; n.wait = fleeing ? 0 : 1 + Math.random() * 2;
      } else {
        p.x += sx; p.z += sz; p.y = world.getGroundHeight(p.x, p.z);
        r.rotation.y = turnTo(r.rotation.y, Math.atan2(dx, dz), dt * (fleeing ? 10 : 6));
        setAnim(n, fleeing ? 'Run' : 'Walk');
      }
    }
    n.mixer?.update(dt);
  }
  if (wanted > 0) {
    if (!copNearLocal) {
      bustProg = Math.max(0, bustProg - dt);
      if ((wantedTimer -= dt) <= 0) {
        wanted = 0;
        bustProg = 0;
        updateEconomyHUD();
        showToast('⭐ Wanted Level Cleared!', 2.0);
      }
    } else {
      wantedTimer = Math.max(wantedTimer, 12);
    }
  }
}

/* Camera */
const camRay = new THREE.Ray(), camPos = new V(), head = new V(), tmp = new V();
function updateCamera(dt) {
  if (menuOpen && $('tab-char')?.classList.contains('act') && player) {
    previewYaw += dt * 0.55;
    const p = player.root.position;
    player.root.visible = true;
    const baseFacing = yaw + Math.PI;
    player.root.rotation.y = baseFacing + Math.sin(previewYaw * 0.8) * 0.45;
    const dist = 2.55;
    const fx = Math.sin(baseFacing), fz = Math.cos(baseFacing);
    camPos.set(p.x + fx * dist, p.y + 1.18, p.z + fz * dist);
    const targetLook = new V(p.x, p.y + 0.96, p.z);
    if (innerWidth > 760) {
      camera.setViewOffset(innerWidth, innerHeight, innerWidth * 0.16, 0, innerWidth, innerHeight);
    } else if (innerHeight <= 480) {
      camera.setViewOffset(innerWidth, innerHeight, innerWidth * 0.22, 0, innerWidth, innerHeight);
    } else {
      camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.22, innerWidth, innerHeight);
    }
    camera.position.lerp(camPos, Math.min(1, dt * 12));
    camera.lookAt(targetLook);
    sun.position.set(p.x + fx * 6 + 4, p.y + 10, p.z + fz * 6 + 4);
    sun.target.position.copy(p);
    return;
  }
  if (camera.view?.enabled) camera.clearViewOffset();
  const v = driving, p = (v ? v.root : player.root).position;
  if (v && !freeCam && Math.abs(v.speed) > 1) yaw = turnTo(yaw, v.root.rotation.y, dt * 1.6);
  const rawHeadY = p.y + (v ? (v.kind === 'boat' || v.kind === 'plane' ? 4.2 : 2.1) : 1.6);
  if (camTargetY === null) camTargetY = rawHeadY;
  // Smooth vertical camera tracking so driving across bridges and ramps never shakes!
  camTargetY = THREE.MathUtils.lerp(camTargetY, rawHeadY, Math.min(1, dt * 10));
  head.set(p.x, camTargetY, p.z);
  if (!v && !freeCam) { head.x -= Math.cos(yaw) * 0.55; head.z += Math.sin(yaw) * 0.55; }
  const dist = v ? Math.min(26, v.half * 1.9 + 5.5) : freeCam ? 5 : 6.5;
  const el = pitch + camKick + (v ? 0.22 : 0.1);
  camPos.set(-Math.sin(yaw) * Math.cos(el), Math.sin(el), -Math.cos(yaw) * Math.cos(el));
  camRay.set(head, camPos);
  let d = dist;
  for (const b of world.staticColliders) {
    // Skip piers and thin bridge side railings so camera never snaps on bridges
    if (b.isPier || b.isRailing) continue;
    const box = new THREE.Box3(new V(b.cx - b.hx, b.minY, b.cz - b.hz), new V(b.cx + b.hx, b.maxY, b.cz + b.hz));
    const h = camRay.intersectBox(box, tmp);
    if (h) d = Math.min(d, Math.max(0.8, head.distanceTo(h) - 0.35));
  }
  camPos.multiplyScalar(d).add(head);
  const floorY = v && (v.kind === 'boat' || v.kind === 'plane' || v.kind === 'heli') ? WATER_Y + 0.4 : Math.max(WATER_Y + 0.3, world.getGroundHeight(camPos.x, camPos.z, p.y) + 0.35);
  camPos.y = Math.max(camPos.y, floorY);
  camera.position.lerp(camPos, Math.min(1, dt * (d < dist ? 20 : 12)));
  camera.rotation.set(-(pitch + camKick), yaw + Math.PI, 0, 'YXZ');
  sun.position.set(p.x + 35, 55, p.z + 25);
  sun.target.position.copy(p);
}

/* Minimap Drawing */
const mmCtx = $('minimap').getContext('2d');
function drawMinimap(p) {
  const w = 196, h = 140;
  mmCtx.fillStyle = '#153a54';
  mmCtx.fillRect(0, 0, w, h);
  // Map transform: world x in [-265..265] (530m), z in [-145..180] (325m)
  const mx = wx => ((wx + 265) / 530) * w;
  const mz = wz => ((wz + 145) / 325) * h;

  // Map 2 Americana Desert
  mmCtx.fillStyle = '#c89b69';
  mmCtx.fillRect(mx(-256), mz(-120), mx(-136) - mx(-256), mz(110) - mz(-120));
  // Map 1 City + Extensions
  mmCtx.fillStyle = '#738953';
  mmCtx.fillRect(mx(-64), mz(-135), mx(255) - mx(-64), mz(164) - mz(-135));
  // Airport Runway
  mmCtx.fillStyle = '#4a4e54';
  mmCtx.fillRect(mx(115), mz(-54), mx(149) - mx(115), mz(86) - mz(-54));

  // Main Roads & Bridges
  mmCtx.strokeStyle = '#33383e';
  mmCtx.lineWidth = 3;
  mmCtx.beginPath();
  mmCtx.moveTo(mx(-184), mz(-8)); mmCtx.lineTo(mx(36), mz(-8));   // E-W + Road Bridge to x=36
  mmCtx.moveTo(mx(-58), mz(-88)); mmCtx.lineTo(mx(92), mz(-88));  // North Blvd to Airport Rd
  mmCtx.moveTo(mx(92), mz(-88)); mmCtx.lineTo(mx(92), mz(152));   // Airport & Civic N-S Ave
  mmCtx.moveTo(mx(92), mz(48)); mmCtx.lineTo(mx(116), mz(48));    // Airport Apron Connector
  mmCtx.moveTo(mx(-12), mz(-120)); mmCtx.lineTo(mx(-12), mz(152)); // Central N-S Ave
  mmCtx.moveTo(mx(36), mz(40)); mmCtx.lineTo(mx(92), mz(40));     // South farm bypass to Airport
  mmCtx.moveTo(mx(-12), mz(112)); mmCtx.lineTo(mx(-60), mz(112)); // Outer Ferry Pier Road
  mmCtx.moveTo(mx(-60), mz(-88)); mmCtx.lineTo(mx(-60), mz(112)); // Closed Waterfront Quay Loop!
  mmCtx.moveTo(mx(-168), mz(-88)); mmCtx.lineTo(mx(-168), mz(80)); // Americana Hwy full N-S
  mmCtx.moveTo(mx(-232), mz(-88)); mmCtx.lineTo(mx(-168), mz(-88)); // Desert North Loop
  mmCtx.moveTo(mx(-232), mz(-64)); mmCtx.lineTo(mx(-168), mz(-64)); // Desert North Cross-St
  mmCtx.moveTo(mx(-232), mz(80)); mmCtx.lineTo(mx(-168), mz(80));   // Desert South Loop
  mmCtx.moveTo(mx(-232), mz(-88)); mmCtx.lineTo(mx(-232), mz(80));  // Desert West Perimeter
  // East Outer Horizon Loop, South Civic Ring & Neighborhood Streets
  mmCtx.moveTo(mx(92), mz(-88)); mmCtx.lineTo(mx(244), mz(-88));
  mmCtx.moveTo(mx(244), mz(-88)); mmCtx.lineTo(mx(244), mz(152));
  mmCtx.moveTo(mx(196), mz(-88)); mmCtx.lineTo(mx(196), mz(152));
  mmCtx.moveTo(mx(220), mz(40)); mmCtx.lineTo(mx(220), mz(152));
  mmCtx.moveTo(mx(52), mz(112)); mmCtx.lineTo(mx(52), mz(152));
  mmCtx.moveTo(mx(-12), mz(112)); mmCtx.lineTo(mx(244), mz(112));
  mmCtx.moveTo(mx(-12), mz(152)); mmCtx.lineTo(mx(244), mz(152));
  mmCtx.moveTo(mx(92), mz(40)); mmCtx.lineTo(mx(244), mz(40));
  mmCtx.moveTo(mx(-60), mz(24)); mmCtx.lineTo(mx(-12), mz(24));
  mmCtx.moveTo(mx(-36), mz(24)); mmCtx.lineTo(mx(-36), mz(72));
  mmCtx.moveTo(mx(-60), mz(72)); mmCtx.lineTo(mx(92), mz(72));
  mmCtx.moveTo(mx(-232), mz(48)); mmCtx.lineTo(mx(-156), mz(48));
  mmCtx.stroke();

  // Road Arch Bridge highlight
  mmCtx.strokeStyle = '#be675c';
  mmCtx.lineWidth = 3.5;
  mmCtx.beginPath();
  mmCtx.moveTo(mx(-138), mz(-8)); mmCtx.lineTo(mx(-62), mz(-8));
  mmCtx.stroke();

  // Train Loop
  mmCtx.strokeStyle = '#d8d8d8';
  mmCtx.lineWidth = 1.4;
  mmCtx.strokeRect(mx(-248), mz(-104), mx(80) - mx(-248), mz(96) - mz(-104));

  // Boats (cyan), Cars (gold), Trains (green)
  for (const v of vehicles) {
    if (v.dead > 0) continue;
    mmCtx.fillStyle = v.kind === 'boat' ? '#33e0ff' : (v.kind === 'plane' || v.kind === 'heli') ? '#ff6633' : '#ffd21f';
    mmCtx.fillRect(mx(v.root.position.x) - 1.5, mz(v.root.position.z) - 1.5, 3, 3);
  }
  for (const tr of trains) {
    mmCtx.fillStyle = '#44ff66';
    mmCtx.fillRect(mx(tr.root.position.x) - 2.5, mz(tr.root.position.z) - 2.5, 5, 5);
  }

  // Hospital (red H), Police Station (blue P) & Gun Shop (amber G) markers
  mmCtx.fillStyle = '#dd2222';
  mmCtx.fillRect(mx(30) - 3.5, mz(130) - 3.5, 7, 7);
  mmCtx.fillStyle = '#2277ff';
  mmCtx.fillRect(mx(76) - 3.5, mz(130) - 3.5, 7, 7);
  mmCtx.fillStyle = '#ffaa11';
  mmCtx.fillRect(mx(-180) - 4, mz(62) - 4, 8, 8);
  mmCtx.fillStyle = '#102436';
  mmCtx.font = 'bold 8px sans-serif';
  mmCtx.textAlign = 'center';
  mmCtx.textBaseline = 'middle';
  mmCtx.fillText('G', mx(-180), mz(62));

  // Multiplayer remote friend dots
  for (const rp of remotePlayers.values()) {
    const pos = rp.ch?.root?.position;
    if (!pos) continue;
    mmCtx.fillStyle = '#33e8ff';
    mmCtx.beginPath();
    mmCtx.arc(mx(pos.x), mz(pos.z), 3.6, 0, Math.PI * 2);
    mmCtx.fill();
    mmCtx.strokeStyle = '#ffffff';
    mmCtx.lineWidth = 1.2;
    mmCtx.stroke();
  }

  // Player dot
  mmCtx.fillStyle = '#ff2244';
  mmCtx.beginPath();
  mmCtx.arc(mx(p.x), mz(p.z), 3.6, 0, Math.PI * 2);
  mmCtx.fill();
  mmCtx.strokeStyle = '#fff';
  mmCtx.lineWidth = 1;
  mmCtx.stroke();
}

function addChatLine(sender, text, sys = false) {
  const wrap = $('chatWrap'), log = $('chatLog');
  if (!wrap || !log) return;
  wrap.classList.add('show');
  const row = document.createElement('div');
  row.style.color = sys ? '#ffd21f' : '#eef7ff';
  row.innerHTML = sys ? `<i>${text.replace(/</g, '&lt;')}</i>` : `<b>${String(sender).replace(/</g, '&lt;')}:</b> ${String(text).replace(/</g, '&lt;')}`;
  log.appendChild(row);
  while (log.children.length > 14) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
}

function buildLocalNetState() {
  const v = driving;
  const isTr = v?.kind === 'train';
  const p = player.root.position;
  return {
    x: +p.x.toFixed(2),
    y: +p.y.toFixed(2),
    z: +p.z.toFixed(2),
    ry: +(v ? v.root.rotation.y : player.root.rotation.y).toFixed(3),
    anim: player.curName || 'Idle',
    wep: equippedWeaponId,
    wanted,
    inWater: !!inWater,
    hp: Math.round(player.hp),
    zone: $('zone')?.textContent || 'FreeCity',
    drivingIdx: (v && !isTr) ? vehicles.indexOf(v) : -1,
    seatIdx: (v && !isTr) ? mySeatIdx : -1,
    trainIdx: isTr ? trains.indexOf(v) : -1,
    trS: isTr ? +v.s.toFixed(2) : 0,
    trSpd: isTr ? +v.speed.toFixed(2) : 0,
    vx: (v && !isTr) ? +v.root.position.x.toFixed(2) : 0,
    vy: (v && !isTr) ? +v.root.position.y.toFixed(2) : 0,
    vz: (v && !isTr) ? +v.root.position.z.toFixed(2) : 0,
    vpitch: (v && !isTr) ? +(v.root.rotation.x || 0).toFixed(3) : 0,
    vroll: (v && !isTr) ? +(v.root.rotation.z || 0).toFixed(3) : 0,
    vspeed: (v && !isTr) ? +(v.speed || 0).toFixed(2) : 0,
  };
}

function buildWorldState() {
  const tr = trains.map(t => [+t.s.toFixed(2), +t.speed.toFixed(2), t.waitT > 0 ? 1 : 0]);
  const av = [];
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v.ai || v.dead > 0 || v === driving || v.remoteDriver) continue;
    av.push([i, +v.root.position.x.toFixed(2), +v.root.position.z.toFixed(2), +v.root.rotation.y.toFixed(3), +v.speed.toFixed(2), v.ai.idx]);
  }
  const np = [];
  for (let i = 0; i < npcs.length; i++) {
    const n = npcs[i];
    const ac = n.dead > 0 ? 3 : n.curName === 'Run' ? 2 : n.curName === 'Walk' ? 1 : 0;
    np.push([i, +n.root.position.x.toFixed(2), +n.root.position.z.toFixed(2), +n.root.rotation.y.toFixed(3), ac, +n.dead.toFixed(1), +n.root.position.y.toFixed(2)]);
  }
  return { tr, av, np };
}

function applyWorldState(w) {
  if (!w) return;
  if (Array.isArray(w.tr)) {
    for (let i = 0; i < w.tr.length && i < trains.length; i++) {
      const [s, spd, wait] = w.tr[i];
      trains[i].netS = s;
      trains[i].netSpd = spd;
      trains[i].open = !!wait;
    }
  }
  if (Array.isArray(w.av)) {
    for (const row of w.av) {
      const [idx, x, z, ry, spd, aiIdx] = row;
      const v = vehicles[idx];
      if (!v || v === driving || v.remoteDriver) continue;
      v.aiTarget = { x, z, ry, spd, aiIdx };
    }
  }
  if (Array.isArray(w.np)) {
    for (const row of w.np) {
      const [idx, x, z, ry, ac, dead, y] = row;
      const n = npcs[idx];
      if (!n) continue;
      n.netTarget = { x, z, ry, ac, dead, y };
      if (dead > 0 && !n.dead) n.dead = dead;
    }
  }
}

function attachRemoteGun(ch, weaponId = 'ThirdPersonM9') {
  if (ch.gun) ch.gun.removeFromParent();
  const built = makeGunMesh(weaponId);
  scene.add(built.grp);
  ch.gun = built.grp;
  ch.flash = built.fl;
  ch.wepId = weaponId;
  ch.hand = ch.model?.getObjectByName('RightHand') || null;
}

function spawnOrUpdateRemotePlayer(info) {
  if (!info || info.id === mp?.status.selfId) return;
  let rp = remotePlayers.get(info.id);
  if (!rp) {
    const ch = makeCharacter(charBank[info.avatar?.face] || charBank.teen, info.avatar || CUSTOM_DEFAULTS);
    const nameplate = makeNameplateSprite(info.name || 'Friend', '#33d0ff');
    ch.root.add(nameplate);
    attachRemoteGun(ch);
    rp = {
      id: info.id,
      name: info.name || 'Friend',
      avatar: info.avatar || { ...CUSTOM_DEFAULTS },
      ch,
      nameplate,
      targetPos: new V(-2, world.getGroundHeight(-2, -2), -2),
      targetYaw: 0,
      anim: 'Idle',
      drivingIdx: -1,
      seatIdx: -1,
      trainIdx: -1,
      trS: 0,
      trSpd: 0,
      shootT: 0,
      vTargetPos: new V(),
      vTargetRot: new V(),
      vSpeed: 0,
      zone: 'City',
    };
    remotePlayers.set(info.id, rp);
  }
  if (info.name) {
    rp.name = info.name;
    rp.nameplate?.userData.updateLabel?.(rp.name, info.id === mp?.status.hostId ? '#ffd21f' : '#33d0ff');
  }
  if (info.avatar && JSON.stringify(info.avatar) !== JSON.stringify(rp.avatar)) {
    rp.avatar = info.avatar;
    const pos = rp.ch.root.position.clone();
    const ry = rp.ch.root.rotation.y;
    rp.ch.gun?.removeFromParent();
    rp.ch.root.removeFromParent();
    rp.ch = makeCharacter(charBank[info.avatar.face] || charBank.teen, info.avatar);
    rp.ch.root.position.copy(pos);
    rp.ch.root.rotation.y = ry;
    rp.nameplate = makeNameplateSprite(rp.name, info.id === mp?.status.hostId ? '#ffd21f' : '#33d0ff');
    rp.ch.root.add(rp.nameplate);
    attachRemoteGun(rp.ch);
  }
  if (info.state) applyRemoteState(rp, info.state);
}

function applyRemoteState(rp, st) {
  if (!rp || !st) return;
  rp.targetPos.set(st.x || 0, st.y || 0, st.z || 0);
  rp.targetYaw = st.ry || 0;
  rp.anim = st.anim || 'Idle';
  if (st.wep && rp.ch && rp.ch.wepId !== st.wep) attachRemoteGun(rp.ch, st.wep);
  rp.wanted = st.wanted || 0;
  rp.inWater = !!st.inWater;
  rp.zone = st.zone || 'FreeCity';
  rp.drivingIdx = typeof st.drivingIdx === 'number' ? st.drivingIdx : -1;
  rp.seatIdx = rp.drivingIdx >= 0 ? (typeof st.seatIdx === 'number' ? st.seatIdx : 0) : -1;
  rp.trainIdx = typeof st.trainIdx === 'number' ? st.trainIdx : -1;
  rp.trS = st.trS || 0;
  rp.trSpd = st.trSpd || 0;
  if (rp.drivingIdx >= 0) {
    rp.vTargetPos.set(st.vx || 0, st.vy || 0, st.vz || 0);
    rp.vTargetRot.set(st.vpitch || 0, st.ry || 0, st.vroll || 0);
    rp.vSpeed = st.vspeed || 0;
  }
}

function removeRemotePlayer(id) {
  const rp = remotePlayers.get(id);
  if (!rp) return;
  if (rp.drivingIdx >= 0 && vehicles[rp.drivingIdx]) {
    if (vehicles[rp.drivingIdx].remoteDriver === rp.name) vehicles[rp.drivingIdx].remoteDriver = null;
  }
  rp.ch?.gun?.removeFromParent();
  rp.ch?.root?.removeFromParent();
  remotePlayers.delete(id);
}

function updateRemotePlayers(dt) {
  for (const v of vehicles) {
    v.remoteDriver = null;
    v.occupants = {};
  }
  if (driving && vehicles.includes(driving)) {
    driving.occupants[mySeatIdx] = { id: mp?.status.selfId || 'self', name: customProfile.name || 'You', isSelf: true };
  }
  const k = Math.min(1, dt * 14);
  // Pass 1: update vehicle transforms driven by remote drivers + on-foot remote players
  for (const rp of remotePlayers.values()) {
    if (rp.shootT > 0) rp.shootT = Math.max(0, rp.shootT - dt);
    if (rp.drivingIdx >= 0 && vehicles[rp.drivingIdx]) {
      const v = vehicles[rp.drivingIdx];
      const sIdx = Math.max(0, Math.min((v.seats?.length || 1) - 1, rp.seatIdx ?? 0));
      if (sIdx === 0 && !(driving === v && mySeatIdx === 0)) {
        v.remoteDriver = rp.name;
        v.ai = null;
        v.aiTarget = null;
        if (v.aiDriver) v.aiDriver.root.visible = false;
        v.root.position.lerp(rp.vTargetPos, k);
        v.root.rotation.y = turnTo(v.root.rotation.y, rp.vTargetRot.y, k);
        v.root.rotation.x = THREE.MathUtils.lerp(v.root.rotation.x, rp.vTargetRot.x, k);
        v.root.rotation.z = THREE.MathUtils.lerp(v.root.rotation.z, rp.vTargetRot.z, k);
        v.speed = rp.vSpeed;
      }
      v.occupants[sIdx] = { id: rp.id, name: rp.name, isSelf: false };
    } else {
      rp.ch.root.visible = rp.trainIdx < 0;
      rp.ch.root.position.lerp(rp.targetPos, k);
      rp.ch.root.rotation.y = turnTo(rp.ch.root.rotation.y, rp.targetYaw, dt * 14);
      setAnim(rp.ch, rp.anim);
    }
  }
  // Pass 2: lock seated remote players & sync visible remote gun/muzzle flash
  for (const rp of remotePlayers.values()) {
    if (rp.drivingIdx >= 0 && vehicles[rp.drivingIdx]) {
      const v = vehicles[rp.drivingIdx];
      const sIdx = Math.max(0, Math.min((v.seats?.length || 1) - 1, rp.seatIdx ?? 0));
      const seatPos = getSeatWorldPos(v, sIdx);
      rp.ch.root.position.copy(seatPos);
      rp.ch.root.rotation.y = v.root.rotation.y;
      rp.ch.root.rotation.z = v.isTwoWheel ? (v.lean || 0) : 0;
      rp.ch.root.visible = v.kind !== 'plane' && v.half < 8;
      setAnim(rp.ch, rp.anim);
    }
    rp.ch.mixer?.update(dt);
    if (rp.ch.gun) {
      const showGun = rp.ch.root.visible && rp.drivingIdx < 0 && rp.trainIdx < 0 && !rp.inWater;
      rp.ch.gun.visible = showGun;
      if (showGun) {
        rp.ch.root.updateMatrixWorld(true);
        if (rp.ch.hand) rp.ch.hand.getWorldPosition(rp.ch.gun.position);
        else rp.ch.gun.position.set(rp.ch.root.position.x, rp.ch.root.position.y + 1, rp.ch.root.position.z);
        rp.ch.gun.rotation.set(-(rp.shootT > 0.06 ? 0.5 : 0), rp.ch.root.rotation.y, 0, 'YXZ');
        if (rp.ch.flash) rp.ch.flash.visible = rp.shootT > 0.07;
      }
    }
  }
}

function renderMultiplayerUI() {
  if (!mp) return;
  const st = mp.status;
  const inRoom = !!st.roomCode;
  if ($('btnTouchChat')) $('btnTouchChat').style.display = inRoom ? 'inline-block' : 'none';
  if ($('mpLobbyBox')) $('mpLobbyBox').style.display = inRoom ? 'none' : 'flex';
  if ($('mpRoomBox')) $('mpRoomBox').style.display = inRoom ? 'flex' : 'none';
  if ($('mpRoomCodeLbl')) $('mpRoomCodeLbl').textContent = st.roomCode || '------';
  if ($('mpModeLbl')) $('mpModeLbl').textContent = st.mode === 'ws' ? 'Online Server' : 'Local Tab Sync';
  if ($('mpPingLbl')) $('mpPingLbl').textContent = st.mode === 'ws' ? `${st.pingMs || 1}ms` : 'Local';
  if ($('mpRoomPvp')) {
    $('mpRoomPvp').checked = !!st.pvp;
    $('mpRoomPvp').disabled = !st.isHost;
  }
  const count = 1 + remotePlayers.size;
  if ($('mpCountLbl')) $('mpCountLbl').textContent = count;
  if ($('mpBadge')) {
    $('mpBadge').textContent = inRoom
      ? `🌐 Room ${st.roomCode} · ${count} Player${count === 1 ? '' : 's'}${st.mode === 'ws' ? ` · ${st.pingMs || 1}ms` : ' · Local Tabs'}`
      : '🌐 Solo · Play with Friends';
  }
  const roster = $('mpRoster');
  if (roster) {
    roster.innerHTML = '';
    const addItem = (id, name, zone, isSelf) => {
      const row = document.createElement('div');
      row.className = 'mpPeer';
      const crown = id === st.hostId ? '👑 ' : '';
      const safeName = String(name || 'Player').replace(/</g, '&lt;');
      const safeZone = String(zone || '').replace(/</g, '&lt;');
      row.innerHTML = `<span>${crown}<b>${safeName}</b>${isSelf ? ' (You)' : ''} · <span style="color:#9ec5df">${safeZone}</span></span>`;
      if (!isSelf) {
        const tp = document.createElement('button');
        tp.className = 'mBtn sec';
        tp.style.padding = '3px 8px';
        tp.style.fontSize = '11px';
        tp.textContent = 'TP';
        tp.onclick = () => {
          const r = remotePlayers.get(id);
          if (!r?.ch?.root?.position) return;
          if (driving) { if (mySeatIdx === 0) driving.speed = 0; driving = null; mySeatIdx = 0; player.root.visible = gun.visible = true; updateEngineAudio(null); }
          player.root.position.copy(r.ch.root.position).add(new V(1.6, 0.2, 1.6));
          player.vy = 0; vel.set(0, 0, 0);
          toggleMenu(false);
          showToast(`Warped to ${r.name}!`, 1.8);
        };
        row.appendChild(tp);
      }
      roster.appendChild(row);
    };
    addItem(st.selfId, customProfile.name, $('zone')?.textContent || 'City', true);
    for (const rp of remotePlayers.values()) addItem(rp.id, rp.name, rp.zone, false);
  }
}

/* Main Loop */
const clock = new THREE.Clock();
let fps = 60, hudT = 0;
function loop() {
  requestAnimationFrame(loop);
  const dt = menuOpen ? 0 : Math.min(clock.getDelta(), 0.08);
  if (menuOpen) clock.getDelta();
  const now = clock.elapsedTime;
  cool -= dt; voiceCool -= dt;
  if (player?.invulnT > 0) player.invulnT -= dt;
  if (dmgFlashT > 0 && (dmgFlashT -= dt) <= 0) { const df = $('dmgFlash'); if (df) df.style.opacity = '0'; }
  if (toastT > 0 && (toastT -= dt) <= 0) { const ts = $('toast'); if (ts) ts.style.opacity = '0'; }
  if (subT > 0 && (subT -= dt) <= 0) { const el = $('sub'); if (el) el.style.opacity = '0'; }
  gunKick = Math.max(0, gunKick - dt * 8);
  camKick = Math.max(0, camKick - dt * 0.25);

  if (!menuOpen) {
    for (const a of world.animatedProps) a.update(now, dt);
    updateHospitalHeart(dt, now);
    if (vehAnim) updateVehicleAnim(dt);
    else if (!driving) updatePlayer(dt);
    updateVehicles(dt, now);
    updateTrains(dt);
    updateDynProps(dt);
    updateNPCs(dt);
  } else if ($('tab-char')?.classList.contains('act')) {
    player?.mixer?.update(0.016);
  }
  updateRemotePlayers(Math.max(dt, 0.016));
  updateRemoteVehicleAudio();
  if (!menuOpen && !vehAnim && driving && mySeatIdx > 0) {
    seatPlayerIn(driving, false, dt, mySeatIdx);
  }
  if (mp?.status.roomCode) {
    const step = Math.max(dt, 0.016);
    if ((netSendT -= step) <= 0) {
      netSendT = 0.05; // 20 Hz player state sync
      mp.sendState(buildLocalNetState());
    }
    if (mp.status.isHost && (worldSendT -= step) <= 0) {
      worldSendT = 0.125; // 8 Hz authoritative AI traffic, NPCs & trains sync
      mp.sendWorld(buildWorldState());
    }
  }
  updateCamera(Math.max(dt, 0.016));

  flash.visible = gunKick > 0.6;
  for (let i = impacts.length; i--;) {
    if ((impacts[i].t -= dt) <= 0) {
      scene.remove(impacts[i].m); impacts[i].m.geometry.dispose(); impacts[i].m.material.dispose(); impacts.splice(i, 1);
    }
  }
  for (let i = particles.length; i--;) {
    const pt = particles[i];
    if ((pt.life -= dt) <= 0) {
      scene.remove(pt.m); pt.m.geometry.dispose(); pt.m.material.dispose(); particles.splice(i, 1);
    } else {
      pt.m.position.addScaledVector(pt.vel, dt);
      pt.m.material.opacity = pt.life / pt.maxLife;
    }
  }

  renderer.render(scene, camera);
  fps += (1 / Math.max(dt, 0.001) - fps) * 0.05;

  if ((hudT -= dt) < 0) {
    hudT = 0.16;
    const [nearVeh, d] = nearest();
    const p = player.root.position;
    let modeText;
    if (driving) {
      const occ = Object.keys(driving.occupants || {}).length || 1;
      const cap = driving.seats?.length || 1;
      const seatSuffix = mp?.status.roomCode && cap > 1 ? ` · ${occ}/${cap} seats` : '';
      if (mySeatIdx > 0) {
        modeText = `Passenger${driving.remoteDriver ? ` (${driving.remoteDriver})` : ''}${seatSuffix}`;
      } else {
        const base = driving.kind === 'boat' ? 'Sailing Boat' : driving.kind === 'train' ? `Driving ${driving.label}` : driving.kind === 'plane' ? 'Piloting Airliner' : driving.kind === 'heli' ? 'Piloting Helicopter' : 'Driving';
        modeText = base + seatSuffix;
      }
    } else if (inWater) {
      modeText = 'Swimming';
    } else if (keys.Mouse || keys.ControlLeft || cool > 0) {
      modeText = 'Aiming';
    } else if (nearVeh && d <= (nearVeh.remoteDriver ? 9.5 : 7.5)) {
      if (nearVeh.remoteDriver) {
        const total = nearVeh.seats?.length || 1;
        let free = 0;
        for (let i = 1; i < total; i++) if (!nearVeh.occupants?.[i]) free++;
        modeText = free > 0
          ? `On Foot (F: Ride w/ ${nearVeh.remoteDriver} · ${free} seat${free === 1 ? '' : 's'})`
          : `On Foot (${nearVeh.remoteDriver}'s vehicle full)`;
      } else {
        modeText = `On Foot (F: ${nearVeh.kind === 'boat' ? 'Board Boat' : nearVeh.kind === 'train' ? 'Board Train' : nearVeh.kind === 'plane' ? 'Board Plane' : nearVeh.kind === 'heli' ? 'Board Helicopter' : 'Enter'})`;
      }
    } else {
      modeText = 'On Foot';
    }
    $('mode').textContent = modeText;
    const insideRoom = world.interiors?.find(rm => p.x >= rm.minX && p.x <= rm.maxX && p.z >= rm.minZ && p.z <= rm.maxZ);
    $('zone').textContent = insideRoom ? insideRoom.name : getZoneName(p.x, p.z);
    const atShop = !driving && !!nearGunShop();
    if ($('btnTouchShop')) $('btnTouchShop').style.display = atShop ? 'inline-block' : 'none';
    if (atShop && !shopOpen && toastT <= 0) showToast('🔫 Press B (or Shop) to buy Weapons & Guns', 1.6);
    $('speed').style.display = driving ? 'block' : 'none';
    if (driving) $('speed').textContent = Math.round(Math.abs(driving.speed) * 3.6) + ' km/h';
    $('dbg').textContent = `FPS ${fps.toFixed(0)}  draws ${renderer.info.render.calls}\nEntities ${1 + npcs.length + vehicles.length + trains.length}  Props ${world.dynProps.length}\nNearest ${d.toFixed(1)} m\nPos ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}`;
    drawMinimap(p);
  }
}

/* Boot */
const CARS = [
  // Handful of Parked Vehicles in designated PARKING AREAS (never blocking active roads!)
  ['small-hatchback-car-7e8ab3-default/small-hatchback-car-7e8ab3.glb', 0x22aa66, 17, 36, Math.PI, 24],
  ['berlin-ivory-taxi-8b5577-default/berlin-ivory-taxi-8b5577.glb', 0xe8d9a0, 142, -62, 0, 28],
  ['kit-roadside-americana-50d40c/pickup-truck.glb', 0x3ca0a0, -182, 12, -Math.PI / 2, 26, { seatLat: 0.35, seatOffset: 0.30, seatHeight: 0.22 }],
  ['kit-roadside-americana-50d40c/touring-motorcycle.glb', 0x444444, -146, -18, 0, 34, { mass: 0.4, seatLat: 0, seatOffset: -0.36, seatHeight: 0.30, seatAnim: 'MotoRide' }],

  // Everyday NPC-Driven Civilian Traffic across ALL vehicle types (strictly on right-hand road lanes matching idx!)
  ['saloon-car-06e7d9-default/saloon-car-06e7d9.glb', 0xaa2222, 34.0, 14, 0, 28, { ai: { idx: 3, speed: 10.5 } }],
  ['saloon-car-06e7d9-default/saloon-car-06e7d9.glb', 0x3355aa, 40, -90.0, -Math.PI / 2, 28, { ai: { idx: 6, speed: 10 } }],
  ['small-hatchback-car-7e8ab3-default/small-hatchback-car-7e8ab3.glb', 0x22aa66, 242.0, -30, 0, 24, { ai: { idx: 2, speed: 10.5, route: 'outer' } }],
  ['trabant-601-style-east-04721c-default/trabant-601-style-east-04721c.glb', 0xd8c98a, 120, 150.0, -Math.PI / 2, 18, { ai: { idx: 3, speed: 9.5, route: 'outer' } }],
  ['cairo-white-microbus-d1fd4f-default/cairo-white-microbus-d1fd4f.glb', 0xeeeeee, 140, -86.0, Math.PI / 2, 22, { seatLat: 0.36, seatOffset: 0.7, seatHeight: 0.20, ai: { idx: 1, speed: 10, route: 'outer' } }],
  ['box-delivery-truck-4b4d0a-default/box-delivery-truck-4b4d0a.glb', 0xcccccc, 94.0, 0, Math.PI, 20, { mass: 3.5, seatLat: 0.45, seatOffset: 2.0, seatHeight: 0.62, ai: { idx: 5, speed: 9 } }],
  ['berlin-ivory-taxi-8b5577-default/berlin-ivory-taxi-8b5577.glb', 0xe8d9a0, -144, -10.0, -Math.PI / 2, 29, { ai: { idx: 8, speed: 11.5 } }],
  ['touring-motorcycle-3b1ad3-default/touring-motorcycle-3b1ad3.glb', 0x333333, 94.0, -50, Math.PI, 34, { mass: 0.4, seatLat: 0, seatOffset: -0.36, seatHeight: 0.30, seatAnim: 'MotoRide', ai: { idx: 5, speed: 12 } }],
  ['shared-dockless-bicycle-57e1d1-default/shared-dockless-bicycle-57e1d1.glb', 0x33aa55, -62.0, 48, 0, 10, { mass: 0.25, seatLat: 0, seatOffset: -0.33, seatHeight: 0.14, seatAnim: 'BikeRide', ai: { idx: 15, speed: 7 } }],

  // Americana Desert NPC Traffic
  ['kit-roadside-americana-50d40c/pickup-truck.glb', 0x3ca0a0, -170.0, -76, 0, 26, { seatLat: 0.35, seatOffset: 0.30, seatHeight: 0.22, ai: { idx: 1, speed: 11, route: 'amer' } }],
  ['kit-roadside-americana-50d40c/tow-truck.glb', 0xc94038, -230.0, 20, Math.PI, 22, { mass: 2.5, seatLat: 0.38, seatOffset: 1.35, seatHeight: 0.35, ai: { idx: 7, speed: 9.5, route: 'amer' } }],
  ['kit-roadside-americana-50d40c/semi-tractor.glb', 0xb83333, -195, -86.0, Math.PI / 2, 22, { mass: 4.5, seatLat: 0.45, seatOffset: 0.95, seatHeight: 0.92, ai: { idx: 0, speed: 9, route: 'amer' } }],

  // Rare Police Car & Rare City Bus (1 each, patrolling wide outer routes!)
  ['police-patrol-car-1ad7b3-default/police-patrol-car-1ad7b3.glb', 0x2244aa, 242.0, 60, 0, 32, { ai: { idx: 1, speed: 11, isPolice: true, route: 'rare' } }],
  ['paris-city-bus-c59063-default/paris-city-bus-c59063.glb', 0x2a8f6a, 54, 42.0, Math.PI / 2, 18, { mass: 4.5, seatLat: 0.55, seatOffset: 4.8, seatHeight: 0.72, ai: { idx: 3, speed: 8.5, isBus: true } }],

  // Floating & Drivable Boats in Water (WATER_Y = -1.2) — moored cleanly alongside pontoons in open water!
  // Small cruisers inside Harbour (can sail underneath all 3 river bridges!)
  ['motor-cruiser-79b1a7-default/motor-cruiser-79b1a7.glb', 0xffffff, -70.5, 13.8, Math.PI / 2, 20, { kind: 'boat', mass: 3.5, seatLat: -0.35, seatOffset: 0.2, seatHeight: 0.65 }],
  ['kit-generic-world-city-and-8242ad/motor-cruiser.glb', 0xaa3333, -70.5, 31.8, Math.PI / 2, 22, { kind: 'boat', mass: 3.5, seatLat: -0.35, seatOffset: 0.2, seatHeight: 0.65 }],
  // Big Boats OUTSIDE the bridges in the open ocean (boardable from Outer Ferry Pier, Key 7)
  ['kit-generic-world-city-and-8242ad/tug-boat.glb', 0x36383b, -88, 126, Math.PI, 16, { kind: 'boat', mass: 10, seatOffset: 1.5, seatHeight: 2.8 }],
  ['kit-generic-world-city-and-8242ad/car-ferry.glb', 0x47729b, -88, 170, 0, 15, { kind: 'boat', mass: 18, seatOffset: 10, seatHeight: 8.0 }],
  ['kit-generic-world-city-and-8242ad/tug-boat.glb', 0x883322, -100, -132, -Math.PI / 2, 16, { kind: 'boat', mass: 10, seatOffset: 1.5, seatHeight: 2.8 }],

  // Airport Airliner & Charter Helicopter on dedicated H Helipad (Flyable!)
  ['four-engined-propeller-airliner-deb00a-default/four-engined-propeller-airliner-deb00a.glb', 0xeeeeee, 132, 40, Math.PI, 48, { kind: 'plane', mass: 12, seatOffset: 10, seatHeight: 2.5 }],
  ['helicopter-9d1986/helicopter-9d1986.glb', 0x497aa2, 126, -24, -Math.PI / 2, 30, { kind: 'heli', mass: 6, seatLat: 0.32, seatOffset: 1.25, seatHeight: 0.55 }],
];

const PEOPLE = [
  { file: 'man-walking-base-default/man-walking-base.glb', isFemale: false },
  { file: 'office-worker-in-a-light-suit-base-default/office-worker-in-a-light-suit-base.glb', isFemale: false },
  { file: 'woman-with-shopping-bag-base-default/woman-with-shopping-bag-base.glb', isFemale: true },
  { file: 'elderly-woman-with-an-umbrella-base-default/elderly-woman-with-an-umbrella-base.glb', isFemale: true },
  { file: 'older-person-with-stick-base-default/older-person-with-stick-base.glb', isFemale: false },
  { file: 'singapore-uncle-with-takeaway-kopi-base/singapore-uncle-with-takeaway-kopi-base.glb', isFemale: false },
];

async function start() {
  const fetchJson = p => fetch(p).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const [dClip, rClip, builtWorld, playerGltf, metroGltf, officerMainGltf, officerPatrolGltf, truckerGltf, farmGltf, weaponsGltf, ...carResults] = await Promise.all([
    fetchJson('main/assets/anim-driving.json'),
    fetchJson('main/assets/anim-ride.json'),
    buildWorld({ scene, load, prep }),
    load(M + 'teen-in-streetwear-base-default/teen-in-streetwear-base.glb'),
    load(M + 's-o-paulo-metro-a43124-default/s-o-paulo-metro-a43124.glb'),
    load(M + 'police-officer-base/police-officer-base.glb'),
    load(M + 'police-officer-1cc379/police-officer-1cc379.glb'),
    load(AMER_KIT + 'trucker.glb'),
    load(CITY_KIT + 'farm-worker-with-spade.glb'),
    load(M + 'weapons packs/weapons_pack_lowpoly_pro.glb'),
    ...CARS.map(async ([path, ...spec]) => [await load(M + path), spec]),
  ]);
  if (weaponsGltf?.scene) {
    weaponsGltf.scene.updateMatrixWorld(true);
    for (const w of WEAPONS) {
      const node = weaponsGltf.scene.getObjectByName(w.id) || weaponsGltf.scene.getObjectByName(w.id.trim());
      if (!node) continue;
      const g = new THREE.Group();
      const clone = node.clone(true);
      clone.position.set(0, 0, 0);
      clone.rotation.set(0, -Math.PI / 2, 0);
      clone.scale.setScalar(0.01);
      prep(clone);
      g.add(clone);
      g.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(g);
      const c = b.getCenter(new V());
      clone.position.set(-c.x, -c.y + 0.02, -c.z + (b.max.z - b.min.z) * 0.18);
      g.updateMatrixWorld(true);
      const b2 = new THREE.Box3().setFromObject(g);
      g.userData.muzzleZ = Math.max(0.28, b2.max.z + 0.02);
      weaponBank[w.id] = g;
    }
  }
  drivingJson = dClip;
  rideJson = rClip;
  const peopleEntries = (await Promise.all(PEOPLE.map(async p => ({ gltf: await load(`${M}${p.file}`), isFemale: p.isFemale, file: p.file })))).filter(e => e.gltf);
  const byFile = key => peopleEntries.find(e => e.file.includes(key))?.gltf || null;
  charBank = {
    teen: playerGltf,
    casual: byFile('man-walking'),
    office: byFile('office-worker'),
    woman: byFile('woman-with-shopping-bag'),
    elderly: byFile('older-person-with-stick'),
    elderlyWoman: byFile('elderly-woman'),
    police: officerMainGltf,
    police2: officerPatrolGltf,
    uncle: byFile('singapore-uncle'),
    trucker: truckerGltf,
    farmWorker: farmGltf,
  };
  const uncleEntry = peopleEntries.find(e => e.file.includes('singapore-uncle')) || peopleEntries[0];
  const officerEntry = officerMainGltf ? { gltf: officerMainGltf, isFemale: false } : peopleEntries[0];
  const officerPatrolEntry = officerPatrolGltf ? { gltf: officerPatrolGltf, isFemale: false } : officerEntry;

  world = builtWorld;
  // Mount 3D display guns on the Gun Shop's green wall rack!
  if (world.gunShops?.length && Object.keys(weaponBank).length) {
    const rackIds = ['ThirdPersonAWP', 'ThirdPersonM1014', 'ThirdPersonM82B', 'ThirdPersonM4A1', 'ThirdPersonKAR98K', 'ThirdPersonSCARL', 'ThirdPersonAK47', 'ThirdPersonGROZA', 'ThirdPersonM14', 'ThirdPersonMiniUzi', 'ThirdPersonDesertEagle', 'ThirdPersonKatana_01'];
    for (const gs of world.gunShops) {
      rackIds.forEach((wid, idx) => {
        const tpl = weaponBank[wid];
        if (!tpl) return;
        const disp = tpl.clone();
        const col = idx % 4, row = Math.floor(idx / 4);
        disp.position.set(gs.x - 3.3 + col * 2.2, 3.05 - row * 0.68, gs.rackZ);
        disp.rotation.set(0, Math.PI / 2, 0);
        disp.scale.setScalar(1.35);
        scene.add(disp);
      });
    }
  }
  setupPlayer(playerGltf || peopleEntries[0]?.gltf);

  for (let i = 0; i < carResults.length; i++) {
    const [gltf, spec] = carResults[i];
    const opts = spec[4] || {};
    const driver = opts.ai?.isPolice ? officerEntry : (peopleEntries[i % peopleEntries.length] || { gltf: playerGltf, isFemale: false });
    setupVehicle(gltf, spec, driver);
  }
  setupTrain(metroGltf, 200, 12, 24, 'Metro Express');

  const npcCoords = [
    [-6, -2], [6, -3], [-8, 10], [8, 30], [-4, 38],
    [-30, 0], [14, -13], [-40, 8],
    [-12, -96], [-28, -96], [-54, 18], [-54, 34],
    [-160, -10], [-174, -22], [-182, 14], [108, 10],
  ];
  npcCoords.forEach(([x, z], i) => createNPC(peopleEntries[i % peopleEntries.length] || { gltf: playerGltf, isFemale: false }, x, z));

  // Dedicated Singapore Uncle NPCs strolling Downtown, Market, Café, and South Blvd
  if (uncleEntry) {
    for (const [ux, uz] of [[10, 22], [14, -80], [-24, -92], [16, 120]]) {
      createNPC(uncleEntry, ux, uz, { patrolRadius: 16 });
    }
  }

  // Police Officers outside Police Station (standing guard + patrolling), Downtown City, and East Airport
  createNPC(officerEntry, 71, 121.5, { isPolice: true, guard: true, yaw: Math.PI });
  createNPC(officerPatrolEntry, 81, 121.5, { isPolice: true, patrolRadius: 14 });
  createNPC(officerPatrolEntry, -10, -14, { isPolice: true, patrolRadius: 18 });
  createNPC(officerEntry, 6, -108, { isPolice: true, guard: true, yaw: 0 });
  createNPC(officerPatrolEntry, 112, 42, { isPolice: true, patrolRadius: 18 });
  createNPC(officerEntry, 168, -12, { isPolice: true, guard: true, yaw: -Math.PI / 2 });

  ready = true;
  $('load').remove();
  applySettings();

  // Wire Main Menu & Settings controls
  for (const tabBtn of document.querySelectorAll('.mTabs button')) {
    tabBtn.onclick = () => {
      document.querySelectorAll('.mTabs button, .mSec').forEach(el => el.classList.remove('act'));
      tabBtn.classList.add('act');
      $('tab-' + tabBtn.dataset.tab)?.classList.add('act');
      $('menu')?.classList.toggle('charPreview', tabBtn.dataset.tab === 'char');
    };
  }
  $('menuBtn').onclick = () => toggleMenu();
  $('mpBadge').onclick = () => toggleMenu(true, 'mp');
  $('btnGoCustom').onclick = () => toggleMenu(true, 'char');
  $('btnPlay').onclick = () => { toggleMenu(false); tryPointerLock(); };
  $('btnCloseShop').onclick = () => { toggleShopModal(false); tryPointerLock(); };
  for (const sb of document.querySelectorAll('#shopTabs button')) {
    sb.onclick = () => {
      document.querySelectorAll('#shopTabs button').forEach(x => x.classList.remove('act'));
      sb.classList.add('act');
      shopCat = sb.dataset.cat || 'all';
      renderShopModal();
    };
  }
  $('btnRespawn').onclick = () => { toggleMenu(false); respawnAtHospital(); };
  $('btnWarp').onclick = () => {
    const k = $('optWarp').value;
    toggleMenu(false);
    if (driving) { if (mySeatIdx === 0) driving.speed = 0; driving = null; mySeatIdx = 0; player.root.visible = gun.visible = true; updateEngineAudio(null); }
    press(k);
  };
  const syncUI = () => {
    $('optTraffic').checked = cfg.traffic;
    $('optGod').checked = cfg.god;
    $('optSub').checked = cfg.subtitles;
    $('optVoices').checked = cfg.voices;
    $('optVol').value = Math.round(cfg.vol * 100);
    $('lblVol').textContent = Math.round(cfg.vol * 100);
    $('optQual').value = cfg.qual;
    $('optShadows').checked = cfg.shadows;
    $('optFog').value = cfg.fog;
    $('lblFog').textContent = cfg.fog;
    $('optSens').value = cfg.sens;
    $('lblSens').textContent = cfg.sens.toFixed(1);
    $('optCam').value = freeCam ? 'free' : 'follow';
  };
  syncUI();
  $('optTraffic').onchange = e => { cfg.traffic = e.target.checked; saveCfg(); };
  $('optGod').onchange = e => { cfg.god = e.target.checked; saveCfg(); };
  $('optSub').onchange = e => { cfg.subtitles = e.target.checked; saveCfg(); };
  $('optVoices').onchange = e => { cfg.voices = e.target.checked; saveCfg(); };
  $('optVol').oninput = e => { cfg.vol = e.target.value / 100; $('lblVol').textContent = e.target.value; applySettings(); saveCfg(); };
  $('optQual').onchange = e => { cfg.qual = e.target.value; applySettings(); saveCfg(); };
  $('optShadows').onchange = e => { cfg.shadows = e.target.checked; applySettings(); saveCfg(); };
  $('optFog').oninput = e => { cfg.fog = +e.target.value; $('lblFog').textContent = e.target.value; applySettings(); saveCfg(); };
  $('optSens').oninput = e => { cfg.sens = +e.target.value; $('lblSens').textContent = cfg.sens.toFixed(1); saveCfg(); };
  $('optCam').onchange = e => { freeCam = e.target.value === 'free'; if (!freeCam && player) yaw = player.root.rotation.y; };

  // Character Customization Studio wiring (mix Face/Base, Skin, Eye, Hair, Hat, Facial Hair, Dress Top/Bottom/Shoes + Name)
  const fillOpts = (id, entries) => {
    const sel = $(id);
    if (!sel) return;
    sel.innerHTML = entries.map(([val, lbl]) => `<option value="${val}">${lbl}</option>`).join('');
  };
  const baseEntries = CHAR_BASES.map(c => [c.id, c.label]);
  const capTitle = k => k[0].toUpperCase() + k.slice(1);
  fillOpts('charFace', baseEntries);
  fillOpts('charSkin', Object.keys(SKIN_PRESETS).map(k => [k, capTitle(k)]));
  fillOpts('charEye', Object.keys(EYE_PRESETS).map(k => [k, capTitle(k)]));
  fillOpts('charHair', [['none', 'None (Bald)'], ...baseEntries]);
  fillOpts('charHairColor', Object.keys(HAIR_COLORS).map(k => [k, capTitle(k)]));
  fillOpts('charHat', [
    ['none', 'No Hat'],
    ['teen', 'Streetwear Beanie'],
    ['police', 'Police Chief Cap'],
    ['police2', 'Patrol Officer Cap'],
    ['elderly', 'Senior Flat Cap'],
    ['elderlyWoman', 'Sun Hat'],
    ['trucker', 'Trucker Cap'],
  ]);
  fillOpts('charFacial', [
    ['none', 'Clean'],
    ['sunglasses', 'Sunglasses'],
    ['moustache', 'Moustache'],
    ['beard', 'Full Beard'],
    ['moustache_shades', 'Moustache + Shades'],
    ['beard_shades', 'Full Beard + Shades'],
  ]);
  fillOpts('charTop', [['none', 'Shirtless'], ...baseEntries]);
  fillOpts('charTopColor', Object.keys(CLOTH_COLORS).map(k => [k, capTitle(k)]));
  fillOpts('charBottom', baseEntries);
  fillOpts('charBottomColor', Object.keys(CLOTH_COLORS).map(k => [k, capTitle(k)]));
  fillOpts('charShoes', baseEntries);

  const syncCustomUI = () => {
    $('mpName').value = customProfile.name || 'Player';
    $('charName').value = customProfile.name || 'Player';
    for (const [id, key] of [
      ['charFace', 'face'], ['charSkin', 'skin'], ['charEye', 'eye'],
      ['charHair', 'hair'], ['charHairColor', 'hairColor'],
      ['charHat', 'hat'], ['charFacial', 'facial'],
      ['charTop', 'top'], ['charTopColor', 'topColor'],
      ['charBottom', 'bottom'], ['charBottomColor', 'bottomColor'],
      ['charShoes', 'shoes'],
    ]) {
      if ($(id)) $(id).value = customProfile[key] || CUSTOM_DEFAULTS[key];
    }
  };
  syncCustomUI();

  const onNameChange = val => {
    customProfile.name = (val || 'Player').trim().slice(0, 18) || 'Player';
    $('mpName').value = customProfile.name;
    $('charName').value = customProfile.name;
    saveCustomProfile();
    if (mp?.status.roomCode) mp.sendProfile(customProfile.name, customProfile);
    renderMultiplayerUI();
  };
  $('mpName').oninput = e => { customProfile.name = e.target.value.slice(0, 18); $('charName').value = customProfile.name; };
  $('mpName').onchange = e => onNameChange(e.target.value);
  $('charName').oninput = e => { customProfile.name = e.target.value.slice(0, 18); $('mpName').value = customProfile.name; };
  $('charName').onchange = e => onNameChange(e.target.value);

  for (const [id, key] of [
    ['charFace', 'face'], ['charSkin', 'skin'], ['charEye', 'eye'],
    ['charHair', 'hair'], ['charHairColor', 'hairColor'],
    ['charHat', 'hat'], ['charFacial', 'facial'],
    ['charTop', 'top'], ['charTopColor', 'topColor'],
    ['charBottom', 'bottom'], ['charBottomColor', 'bottomColor'],
    ['charShoes', 'shoes'],
  ]) {
    $(id).onchange = e => {
      customProfile[key] = e.target.value;
      saveCustomProfile();
      rebuildPlayerAppearance();
    };
  }
  $('btnCharMatch').onclick = () => {
    const b = customProfile.face || 'teen';
    Object.assign(customProfile, { hair: b, hat: b, top: b, bottom: b, shoes: b, hairColor: 'original', topColor: 'original', bottomColor: 'original' });
    syncCustomUI(); saveCustomProfile(); rebuildPlayerAppearance();
  };
  $('btnCharRand').onclick = () => {
    const pick = arr => arr[Math.floor(Math.random() * arr.length)];
    const ids = CHAR_BASES.map(c => c.id);
    Object.assign(customProfile, {
      face: pick(ids),
      skin: pick(Object.keys(SKIN_PRESETS)),
      eye: pick(Object.keys(EYE_PRESETS)),
      hair: pick(['none', ...ids]),
      hairColor: pick(Object.keys(HAIR_COLORS)),
      hat: pick(['none', 'none', 'teen', 'police', 'police2', 'elderly', 'elderlyWoman', 'trucker']),
      facial: pick(['none', 'none', 'sunglasses', 'moustache', 'beard', 'moustache_shades', 'beard_shades']),
      top: pick(ids),
      topColor: pick(Object.keys(CLOTH_COLORS)),
      bottom: pick(ids),
      bottomColor: pick(Object.keys(CLOTH_COLORS)),
      shoes: pick(ids),
    });
    syncCustomUI(); saveCustomProfile(); rebuildPlayerAppearance();
  };
  $('btnCharReset').onclick = () => {
    Object.assign(customProfile, { ...CUSTOM_DEFAULTS, name: customProfile.name });
    syncCustomUI(); saveCustomProfile(); rebuildPlayerAppearance();
  };

  // Multiplayer Room Client & Events
  mp = createMultiplayerClient({
    onJoined(info) {
      for (const id of [...remotePlayers.keys()]) removeRemotePlayer(id);
      for (const p of info.players || []) spawnOrUpdateRemotePlayer(p);
      renderMultiplayerUI();
      addChatLine('', `Joined room ${info.roomCode} (${info.mode === 'ws' ? 'Online Server' : 'Local Tabs'})`, true);
      showToast(`🌐 Joined Room ${info.roomCode}!`, 2.4);
    },
    onLeft() {
      for (const id of [...remotePlayers.keys()]) removeRemotePlayer(id);
      $('chatWrap')?.classList.remove('show');
      renderMultiplayerUI();
    },
    onDisconnected() {
      for (const id of [...remotePlayers.keys()]) removeRemotePlayer(id);
      renderMultiplayerUI();
      showToast('Disconnected from room server', 2.4);
    },
    onError(msg) { showToast(msg, 3.0); },
    onPing() { renderMultiplayerUI(); },
    onPlayerJoined(p) {
      spawnOrUpdateRemotePlayer(p);
      renderMultiplayerUI();
      addChatLine('', `${p.name || 'Friend'} joined the room`, true);
      showToast(`👋 ${p.name || 'Friend'} joined!`, 2.0);
    },
    onPlayerLeft(id, name) {
      removeRemotePlayer(id);
      renderMultiplayerUI();
      addChatLine('', `${name || 'Friend'} left the room`, true);
    },
    onHostChanged(hid, hName) {
      renderMultiplayerUI();
      addChatLine('', `${hName || 'Player'} is now room host`, true);
    },
    onSettings(s) {
      renderMultiplayerUI();
      addChatLine('', `Room PvP: ${s.pvp ? 'ON' : 'OFF'}`, true);
    },
    onPlayerProfile(id, name, avatar) {
      spawnOrUpdateRemotePlayer({ id, name, avatar });
      renderMultiplayerUI();
    },
    onState(id, st) {
      const rp = remotePlayers.get(id);
      if (rp) applyRemoteState(rp, st);
    },
    onShoot(m) {
      const at = new V(m.ox, m.oy, m.oz);
      const hp = new V(m.hx, m.hy, m.hz);
      const shooter = remotePlayers.get(m.id);
      if (shooter) shooter.shootT = 0.14;
      play('gunshot', 0.45, at, false);
      if (m.snd) play(m.snd, 0.55, hp, false);
      spawnParticle(hp, m.hitId ? 0xaa1111 : 0xffcc55, 0.14, 1.5, 0.35, 2.5);
      if (m.hitVehIdx >= 0 && vehicles[m.hitVehIdx] && !vehicles[m.hitVehIdx].exploded) {
        const hv = vehicles[m.hitVehIdx];
        hv.hp -= 16;
        if (hv.hp < 65 && hv.aiDriver) ejectAIDriver(hv, at, true);
        if (hv.hp <= 0) triggerExplosion(hv, false, false);
      }
      if (m.hitId && m.hitId === mp.status.selfId && m.dmg > 0) {
        damagePlayer(m.dmg, shooter?.name || 'Player');
      }
    },
    onWorldState(w) {
      if (!mp.status.isHost) applyWorldState(w);
    },
    onEvent(id, ev) {
      if (!ev) return;
      if (ev.kind === 'sfx') {
        const pos = new V(ev.x || 0, ev.y || 0, ev.z || 0);
        if (ev.n === 'explosion' || ev.n === 'arrive' || pos.distanceTo(camera.position) < 65) {
          play(ev.n, ev.v ?? 0.5, pos, false);
        }
      } else if (ev.kind === 'voice') {
        const pos = new V(ev.x || 0, ev.y || 0, ev.z || 0);
        if (pos.distanceTo(camera.position) < 35) speak(ev.prefix, true, false);
      } else if (ev.kind === 'npc_hit') {
        const n = npcs[ev.idx];
        if (n) knockNPC(n, new V(ev.fx || 0, ev.fy || 0, ev.fz || 0), ev.force || 8, !!ev.byPlayer, false);
      } else if (ev.kind === 'veh_event') {
        const v = vehicles[ev.idx];
        if (!v) return;
        if (ev.op === 'doors') {
          v.open = !!ev.open;
          play('car_door', 0.5, v.root.position, false);
        } else if (ev.op === 'hijack') {
          v.ai = null;
          v.aiTarget = null;
          if (v.aiDriver) ejectAIDriver(v, v.root.position, false);
          if (v.driverDoor) { v.activeDoor = v.driverDoor; v.openDriver = true; v.doorCloseT = 0.65; }
        } else if (ev.op === 'door_open') {
          v.openDriver = true;
          v.doorCloseT = 0.65;
        } else if (ev.op === 'explode') {
          triggerExplosion(v, false, false);
        }
      } else if (ev.kind === 'kill_feed') {
        addChatLine('', `💥 ${ev.killer} eliminated ${ev.victim}`, true);
        showToast(`💥 ${ev.killer} eliminated ${ev.victim}!`, 2.2);
      }
    },
    onChat(m) { addChatLine(m.name, m.text, false); },
  });

  $('btnCreateRoom').onclick = () => mp.createRoom({
    name: customProfile.name || 'Player',
    avatar: customProfile,
    state: buildLocalNetState(),
    pvp: $('mpPvpOpt')?.checked,
    serverUrl: $('mpServerUrl')?.value.trim(),
  });
  $('btnJoinRoom').onclick = () => mp.joinRoom({
    roomCode: $('mpJoinCode')?.value,
    name: customProfile.name || 'Player',
    avatar: customProfile,
    state: buildLocalNetState(),
    serverUrl: $('mpServerUrl')?.value.trim(),
  });
  $('btnLeaveRoom').onclick = () => mp.leaveRoom();
  $('btnCopyInvite').onclick = () => {
    const code = mp.status.roomCode;
    if (!code) return;
    const url = `${location.origin}${location.pathname}?room=${code}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    showToast(`Copied invite link for Room ${code}!`, 2.2);
  };
  $('mpRoomPvp').onchange = e => mp.setPvp(e.target.checked);
  const sendMenuChat = () => {
    const inp = $('mpMenuChatIn');
    if (!inp?.value.trim()) return;
    mp.sendChat(inp.value);
    inp.value = '';
  };
  $('btnMenuChat').onclick = sendMenuChat;
  $('mpMenuChatIn').onkeydown = e => { if (e.key === 'Enter') sendMenuChat(); };
  $('chatIn').onkeydown = e => {
    if (e.key === 'Enter') {
      const ci = $('chatIn');
      if (ci.value.trim()) mp.sendChat(ci.value);
      ci.value = '';
      ci.classList.remove('open');
      ci.blur();
      tryPointerLock();
    }
  };
  renderMultiplayerUI();

  // Open Friends / Room tab automatically if launched via ?room=CODE invite URL
  const inviteRoom = new URLSearchParams(location.search).get('room');
  if (inviteRoom && $('mpJoinCode')) {
    $('mpJoinCode').value = inviteRoom.toUpperCase();
    toggleMenu(true, 'mp');
  } else {
    toggleMenu(true); // Show Main Menu on start
  }
  loop();
}
start();
