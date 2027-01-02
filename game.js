import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import {
  M, CITY_KIT, AMER_KIT, WATER_Y, AMER_OFFSET,
  buildWorld, getZoneName, createRotatedOBB,
} from './world.js';

const $ = id => document.getElementById(id);
const V = THREE.Vector3;

/* Renderer, Scene, Camera, Lighting */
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

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

/* Audio */
const listener = new THREE.AudioListener();
camera.add(listener);
const buffers = {};
const SOUND_NAMES = [
  'car_door', 'footstep', 'skid', 'horn', 'gunshot', 'jump', 'explosion',
  'boat_loop', 'plane_loop', 'arrive', 'pickup',
  'hit_person', 'hit_car', 'hit_bike', 'hit_wall', 'hit_bin', 'hit_sign',
  'hit_signal', 'hit_metal', 'hit_wood', 'hit_glass', 'hit_bush', 'hit_tree',
  'hit_barrel', 'hit_cone', 'hit_hydrant',
];
const audioLoader = new THREE.AudioLoader();
for (const n of SOUND_NAMES) {
  audioLoader.load(`main/sounds/${n}.wav`, b => { buffers[n] = b; }, undefined, () => {});
}
function play(n, vol = 0.6, at = null) {
  if (!buffers[n] || listener.context.state !== 'running') return;
  const a = at ? new THREE.PositionalAudio(listener) : new THREE.Audio(listener);
  a.setBuffer(buffers[n]).setVolume(vol);
  if (at) { a.setRefDistance(10); a.position.copy(at); scene.add(a); a.updateMatrixWorld(); }
  a.onEnded = () => { a.isPlaying = false; a.disconnect(); a.removeFromParent(); };
  a.play();
}

let engineLoop = null, engineLoopName = '';
function updateEngineAudio(activeVehicle) {
  const want = !activeVehicle ? '' : activeVehicle.kind === 'boat' ? 'boat_loop' : activeVehicle.kind === 'plane' ? 'plane_loop' : '';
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

/* Voice clips */
const voiceAudio = new Audio();
let voiceCool = 0;
function speak(prefix) {
  if (voiceCool > 0) return;
  voiceCool = 3.5;
  const idx = 1 + Math.floor(Math.random() * 3);
  voiceAudio.src = `main/voices/${prefix}_${idx}.mp3`;
  voiceAudio.volume = 0.55;
  voiceAudio.play().catch(() => {});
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
};
function press(k) {
  listener.context.resume();
  keys[k] = true;
  if (k === 'KeyF') toggleVehicle();
  if (k === 'KeyE') toggleDoors();
  if (k === 'KeyC' || k === 'KeyV') { freeCam = !freeCam; if (!freeCam && player) yaw = player.root.rotation.y; }
  if (k === 'KeyH' && driving) play('horn');
  if (WARPS[k] && !driving) {
    const [wx, wz, label] = WARPS[k];
    player.root.position.set(wx, world.getGroundHeight(wx, wz) + 0.2, wz);
    player.vy = 0;
    vel.set(0, 0, 0);
    play('arrive', 0.45);
    $('msg') && ($('msg').textContent = label);
  }
}
addEventListener('keydown', e => {
  if (e.code === 'Space' || e.ctrlKey) e.preventDefault();
  if (!e.repeat && ready) press(e.code);
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
function look(dx, dy) { yaw -= dx * 0.0025; pitch = THREE.MathUtils.clamp(pitch + dy * 0.002, -0.5, 0.9); }
renderer.domElement.addEventListener('pointerdown', e => {
  listener.context.resume();
  if (e.pointerType !== 'mouse') return;
  if (document.pointerLockElement) keys.Mouse = true;
  else renderer.domElement.requestPointerLock();
});
addEventListener('pointerup', e => { if (e.pointerType === 'mouse') keys.Mouse = false; });
addEventListener('mousemove', e => { if (document.pointerLockElement) look(e.movementX, e.movementY); });
let drag = null;
renderer.domElement.addEventListener('touchstart', e => { const t = e.changedTouches[0]; drag = { id: t.identifier, x: t.clientX, y: t.clientY }; }, { passive: true });
renderer.domElement.addEventListener('touchmove', e => {
  for (const t of e.changedTouches) if (drag && t.identifier === drag.id) {
    look((t.clientX - drag.x) * 2, (t.clientY - drag.y) * 2);
    drag.x = t.clientX; drag.y = t.clientY;
  }
}, { passive: true });
for (const b of document.querySelectorAll('#touch button')) {
  b.onpointerdown = e => { e.preventDefault(); if (ready) press(b.dataset.k); };
  b.onpointerup = b.onpointercancel = b.onpointerleave = () => { keys[b.dataset.k] = false; };
}

/* Loading */
const manager = new THREE.LoadingManager(), loader = new GLTFLoader(manager);
let done = 0;
const TOTAL = 65;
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
let driving = null;
let vehAnim = null;
let camTargetY = null;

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
    if (yMax < b.minY || yMin > b.maxY) continue;
    if (pointHitsOBB(x, z, r, b)) return b;
  }
  return null;
}

function circles(v, x, z, a) {
  const s = Math.sin(a), c = Math.cos(a), o = Math.max(0.2, v.half - v.w);
  return [-o, -o * 0.5, 0, o * 0.5, o].map(d => [x + s * d, z + c * d]);
}

function checkCollision(x, z, r, self = null, yPos = 0.2) {
  const isBoat = self?.kind === 'boat';
  const hitBox = checkStaticCollision(x, z, r, yPos, yPos + 2.0, isBoat);
  if (hitBox) return hitBox;
  for (const v of vehicles) {
    if (v === self || v.dead > 0) continue;
    if (Math.abs(v.root.position.y - yPos) > 4.5) continue;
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

function triggerExplosion(v) {
  if (v.exploded) return;
  v.exploded = true;
  v.dead = 12;
  v.speed = 0;
  play('explosion', 0.9, v.root.position);
  for (let i = 0; i < 18; i++) {
    spawnParticle(v.root.position.clone().add(new V(0, 1, 0)), i % 2 ? 0xff6611 : 0x333333, 0.45 + Math.random() * 0.6, 3 + Math.random() * 6, 1.1, 7);
  }
  if (driving === v) {
    driving = null;
    player.root.position.set(v.root.position.x + 3, world.getGroundHeight(v.root.position.x + 3, v.root.position.z) + 0.5, v.root.position.z);
    player.root.visible = gun.visible = true;
    setAnim(player, 'Idle');
  }
  for (const n of npcs) {
    if (!n.dead && n.root.position.distanceTo(v.root.position) < 12) {
      knockNPC(n, v.root.position, 14);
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

/* Characters */
function makeCharacter(gltf) {
  const root = new THREE.Group();
  let model, mixer = null;
  const acts = {};
  if (gltf) {
    model = cloneSkinned(gltf.scene);
    const b = new THREE.Box3().setFromObject(model);
    model.scale.multiplyScalar(1.7 / Math.max(0.1, b.max.y - b.min.y));
    mixer = new THREE.AnimationMixer(model);
    const find = n => THREE.AnimationClip.findByName(gltf.animations, n);
    for (const n of ['Idle', 'Walk', 'Run']) {
      const clip = find(n) || gltf.animations[0];
      if (clip) acts[n] = mixer.clipAction(clip);
    }
    const driveClip = jsonToClip(drivingJson, 'Driving', model) || find('Sit') || buildSitClip(gltf, model);
    if (driveClip) acts.Driving = acts.Sit = mixer.clipAction(driveClip);
    const rideClip = jsonToClip(rideJson, 'Ride', model);
    if (rideClip) acts.Ride = mixer.clipAction(rideClip);
    const motoClip = buildTwoWheelRideClip(gltf, model, false);
    if (motoClip) acts.MotoRide = mixer.clipAction(motoClip);
    const bikeClip = buildTwoWheelRideClip(gltf, model, true);
    if (bikeClip) acts.BikeRide = mixer.clipAction(bikeClip);
  } else {
    model = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.7, 8).translate(0, 0.85, 0), new THREE.MeshStandardMaterial({ color: 0x3366aa }));
  }
  prep(model);
  root.add(model);
  scene.add(root);
  const bones = {};
  model.traverse(o => { if (o.isBone && !bones[o.name]) bones[o.name] = o; });
  const ch = { root, model, mixer, acts, bones, cur: null, vy: 0, kvx: 0, kvz: 0 };
  setAnim(ch, 'Idle', true);
  return ch;
}
function setAnim(ch, n, instant = false) {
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

function setupPlayer(gltf) {
  player = makeCharacter(gltf);
  player.root.position.set(-4, world.getGroundHeight(-4, -4), -4);
  player.root.rotation.y = yaw;
  gun = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.8, roughness: 0.35 });
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.36), m); barrel.position.z = 0.14;
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.08), m); grip.position.y = -0.09;
  flash = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffd050 }));
  flash.position.z = 0.38; flash.visible = false;
  gun.add(barrel, grip, flash);
  scene.add(gun);
  player.hand = player.model.getObjectByName('RightHand');
}

function createNPC(gltf, x, z, isFemale = false) {
  const n = makeCharacter(gltf);
  n.root.position.set(x, world.getGroundHeight(x, z), z);
  Object.assign(n, { home: new V(x, 0, z), target: null, wait: Math.random() * 3, dead: 0, isFemale });
  npcs.push(n);
}

function knockNPC(n, fromPos, force = 8) {
  n.dead = 7;
  const d = n.root.position.clone().sub(fromPos);
  d.y = 0;
  if (d.lengthSq() < 0.01) d.set(1, 0, 0);
  d.normalize();
  n.kvx = d.x * force;
  n.kvz = d.z * force;
  n.vy = 4.5 + Math.min(5, force * 0.35);
  n.root.rotation.x = -Math.PI / 2;
  play('hit_person', 0.75, n.root.position);
  speak(n.isFemale ? 'female_hit' : 'male_hit');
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
    const pivot = new THREE.Group();
    pivot.position.set(s > 0 ? b.max.x : b.min.x, c.y, f > 0 ? b.max.z : b.min.z);
    model.add(pivot); pivot.updateMatrixWorld(true); pivot.attach(d);
    // Front score: higher means closer to the front of the vehicle (skip rear doors/trunks when choosing driverDoor)
    const frontScore = c.z * f;
    const name = (d.name || '').toLowerCase();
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

  const marker = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshBasicMaterial({ color: kind === 'boat' ? 0x33ddff : kind === 'plane' ? 0xff6633 : 0xffd21f }));
  marker.position.y = (kind === 'boat' ? box.max.y : size.y) + 1.1;
  root.add(marker);

  const isTwoWheel = opts.seatAnim === 'BikeRide' || opts.seatAnim === 'MotoRide';
  const v = {
    root, inner, model, doors, driverDoor, marker, kind, isTwoWheel,
    open: false, openDriver: false, doorCloseT: 0, speed: 0, max,
    w: Math.min(size.x / 2, kind === 'plane' ? 3.5 : size.x / 2),
    half: size.z / 2,
    stolen: false, skid: 0,
    wheels: [], steerNodes: [], props: [], cranks: null, bikeLean: null, kickstand: null,
    crankAngle: 0, lean: isTwoWheel ? 0.09 : 0, steerAngle: 0,
    wheelDir: f,
    seatLat: opts.seatLat ?? (kind === 'boat' ? -0.35 : (size.x < 1.3 ? 0 : 0.34)),
    seatOffset: opts.seatOffset ?? (kind === 'boat' ? 0.2 : kind === 'plane' ? 2.5 : 0.2),
    seatHeight: opts.seatHeight ?? (kind === 'boat' ? 0.55 : kind === 'plane' ? 1.8 : -0.10),
    seatAnim: opts.seatAnim ?? (size.x < 1.3 ? 'MotoRide' : 'Driving'),
    mass: opts.mass ?? (kind === 'boat' ? 5 : kind === 'plane' ? 8 : size.x * size.z * 0.14),
    hp: 100, kvx: 0, kvz: 0, angVel: 0, vy: 0, pitch: 0, roll: 0,
    dead: 0, exploded: false,
    phase: Math.random() * 6.28,
    home: { x, z, rot },
    ai: opts.ai || null,
  };

  if (v.ai && driverGltf) {
    const driver = makeCharacter(driverGltf);
    driver.root.position.set(v.seatLat, v.seatHeight, v.seatOffset);
    setAnim(driver, v.seatAnim, true);
    root.add(driver.root);
    v.aiDriver = driver;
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

  const marker = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), new THREE.MeshBasicMaterial({ color: 0x55ff77 }));
  marker.position.y = size.y + 1.2;
  root.add(marker);

  root.rotation.order = 'YXZ';
  scene.add(root);
  const tr = {
    root, marker, kind: 'train', label,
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

function getDoorStandPos(v, side = 1) {
  const a = v.root.rotation.y, p = v.root.position;
  const dist = v.w + 0.95;
  const off = v.seatOffset || 0;
  const ex = p.x + Math.cos(a) * dist * side + Math.sin(a) * off;
  const ez = p.z - Math.sin(a) * dist * side + Math.cos(a) * off;
  const gy = world.getGroundHeight(ex, ez);
  return new V(ex, v.kind === 'boat' ? Math.max(gy, WATER_Y - 1.1) : gy, ez);
}

function getSeatWorldPos(v) {
  const a = v.root.rotation.y, sf = Math.sin(a), cf = Math.cos(a);
  const lat = v.seatLat || 0;
  return new V(
    v.root.position.x + sf * v.seatOffset + cf * lat,
    v.root.position.y + v.seatHeight,
    v.root.position.z + cf * v.seatOffset - sf * lat
  );
}

function findSafeExitPos(v) {
  const a = v.root.rotation.y, p = v.root.position;
  for (const [s, f] of [[1, 0], [-1, 0], [0, -1], [0, 1]]) {
    const dist = s ? v.w + 1.05 : v.half + 1.2;
    const ex = p.x + Math.cos(a) * dist * s + Math.sin(a) * dist * f;
    const ez = p.z - Math.sin(a) * dist * s + Math.cos(a) * dist * f;
    if (v.kind !== 'boat' && checkStaticCollision(ex, ez, 0.45, p.y, p.y + 1.7)) continue;
    const gy = world.getGroundHeight(ex, ez);
    return new V(ex, v.kind === 'boat' ? Math.max(gy, WATER_Y - 1.1) : gy, ez);
  }
  return new V(p.x, p.y + 1.8, p.z);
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
    isFemale: false,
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
    if (v.kind !== 'boat' && v.kind !== 'plane' && Math.abs(v.speed) > 9) return;
    if (v.kind === 'plane' && v.root.position.y > world.getGroundHeight(v.root.position.x, v.root.position.z) + 2) return;
    const exitTo = findSafeExitPos(v);
    const hasDoors = !!v.driverDoor;
    if (hasDoors) {
      v.openDriver = true;
      play('car_door');
    }
    if (v.kind !== 'train') v.speed *= 0.2;
    player.root.visible = true;
    gun.visible = false;
    setAnim(player, 'Idle');
    vehAnim = {
      mode: 'exit',
      v,
      t: 0,
      dur: hasDoors ? 0.55 : 0.35,
      fromPos: getSeatWorldPos(v),
      toPos: exitTo,
      doorCloseDelay: hasDoors ? 0.35 : 0,
    };
  } else {
    const [v, d] = nearest();
    if (!v || d > 7.5) return;
    const hadDriver = !!v.aiDriver;
    v.ai = null; // hijacked!
    vel.set(0, 0, 0);
    const hasDoors = !!v.driverDoor;
    if (hasDoors) {
      v.openDriver = true;
      play('car_door');
    }
    // Make the AI driver visibly get off / bail out through the open driver door!
    if (hadDriver) {
      ejectAIDriver(v, player.root.position, false);
    }
    const side = Math.sign(v.seatLat || 1) || 1;
    const standPos = getDoorStandPos(v, side);
    player.root.visible = v.kind !== 'train' && v.kind !== 'plane' && v.half < 8;
    gun.visible = false;
    setAnim(player, 'Walk');
    vehAnim = {
      mode: 'enter',
      phase: hasDoors ? 'to-door' : 'to-seat',
      v,
      t: 0,
      dur: hadDriver ? 0.48 : (hasDoors ? 0.32 : 0.38),
      fromPos: player.root.position.clone(),
      doorPos: standPos,
      toPos: getSeatWorldPos(v),
    };
    if (!v.stolen && v.kind === 'car') {
      v.stolen = true;
      speak('driver_stolen');
    }
  }
}

function updateVehicleAnim(dt) {
  if (!vehAnim) return;
  const a = vehAnim, v = a.v;
  a.t += dt;
  if (a.mode === 'enter') {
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
        a.dur = 0.42;
        a.fromPos = player.root.position.clone();
        setAnim(player, (v.seatAnim && player.acts[v.seatAnim]) ? v.seatAnim : 'Sit');
      }
    } else {
      const k = Math.min(1, a.t / a.dur);
      const ease = k * k * (3 - 2 * k);
      const seatNow = getSeatWorldPos(v);
      player.root.position.lerpVectors(a.fromPos, seatNow, ease);
      if (v.isTwoWheel) player.root.position.y += Math.sin(k * Math.PI) * 0.42;
      player.root.rotation.y = turnTo(player.root.rotation.y, v.root.rotation.y, dt * 10);
      player.mixer?.update(dt);
      if (k >= 1) {
        driving = v;
        yaw = v.root.rotation.y;
        pitch = 0;
        player.root.visible = v.kind !== 'train' && v.kind !== 'plane' && v.half < 8;
        if (v.driverDoor) {
          v.openDriver = false;
          v.doorCloseT = 0;
          play('car_door', 0.45);
        }
        seatPlayerIn(v, true);
        vehAnim = null;
      }
    }
  } else {
    // Exiting: step smoothly out through the open door to the ground
    const k = Math.min(1, a.t / a.dur);
    const ease = k * k * (3 - 2 * k);
    player.root.position.lerpVectors(a.fromPos, a.toPos, ease);
    if (v.isTwoWheel) player.root.position.y += Math.sin(k * Math.PI) * 0.38;
    player.root.rotation.set(0, v.root.rotation.y, 0);
    player.mixer?.update(dt);
    if (k >= 1) {
      driving = null;
      yaw = v.root.rotation.y;
      player.root.visible = gun.visible = true;
      setAnim(player, 'Idle');
      updateEngineAudio(null);
      if (v.driverDoor) {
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

function seatPlayerIn(v, instant = false, dt = 0) {
  const a = v.root.rotation.y, sf = Math.sin(a), cf = Math.cos(a);
  const lat = v.seatLat || 0;
  player.root.rotation.order = 'YXZ';
  player.root.position.set(
    v.root.position.x + sf * v.seatOffset + cf * lat,
    v.root.position.y + v.seatHeight,
    v.root.position.z + cf * v.seatOffset - sf * lat
  );
  player.root.rotation.y = a;
  player.root.rotation.z = v.isTwoWheel ? (v.lean || 0) : 0;
  if (player.mixer) {
    const clip = (v.seatAnim && player.acts[v.seatAnim]) ? v.seatAnim : (player.acts.Driving ? 'Driving' : player.acts.Sit ? 'Sit' : 'Idle');
    setAnim(player, clip, instant);
    player.mixer.update(dt);
  }
  // Exact 2-bone IK locking hands to live handlebar grips & feet to rotating pedals / footboards
  const b = player.bones;
  if (b && v.isTwoWheel) {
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
  if (v && v.doors?.length) { v.open = !v.open; play('car_door'); }
}

/* Helpers */
const axis = (a, b) => (keys[a] ? 1 : 0) - (keys[b] ? 1 : 0);
const axis2 = (a1, a2, b1, b2) => ((keys[a1] || keys[a2]) ? 1 : 0) - ((keys[b1] || keys[b2]) ? 1 : 0);
const turnTo = (cur, to, k) => cur + Math.atan2(Math.sin(to - cur), Math.cos(to - cur)) * Math.min(1, k);

function moveEntity(o, dx, dz, r, yPos) {
  const p = o.position;
  if (!checkCollision(p.x + dx, p.z, r, null, yPos)) p.x += dx;
  if (!checkCollision(p.x, p.z + dz, r, null, yPos)) p.z += dz;
}

/* Player Update (Walk, Run, Jump, Swim, Shoot, Prop Bump) */
let inWater = false;
function updatePlayer(dt) {
  const f = axis2('KeyW', 'ArrowUp', 'KeyS', 'ArrowDown'), s = axis2('KeyD', 'ArrowRight', 'KeyA', 'ArrowLeft'), run = keys.ShiftLeft || keys.ShiftRight;
  const want = new V(Math.sin(yaw) * f - Math.cos(yaw) * s, 0, Math.cos(yaw) * f + Math.sin(yaw) * s);
  const r = player.root, p = r.position;
  const ground = world.getGroundHeight(p.x, p.z);
  inWater = ground <= WATER_Y - 0.15 && p.y <= WATER_Y + 0.15;

  if (want.lengthSq()) want.normalize().multiplyScalar(inWater ? (run ? 4.8 : 2.8) : (run ? 7.5 : 3.5));
  vel.lerp(want, Math.min(1, dt * 10));
  moveEntity(r, vel.x * dt, vel.z * dt, 0.45, p.y);

  // Knock small dynamic props if sprinting into them
  const pSpeed = Math.hypot(vel.x, vel.z);
  if (pSpeed > 2.5) {
    for (const dp of world.dynProps) {
      if (dp.hitCool > 0 || Math.abs(dp.pos.y - p.y - 0.6) > 1.5) continue;
      const dx = dp.pos.x - p.x, dz = dp.pos.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist < dp.radius + 0.55 && dist > 0.001) {
        dp.vel.x += (dx / dist) * pSpeed * 0.85;
        dp.vel.z += (dz / dist) * pSpeed * 0.85;
        dp.vel.y += 1.4;
        dp.angVel.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
        dp.hitCool = 0.25;
        play(dp.sound, 0.45, dp.pos);
      }
    }
  }

  if (inWater) {
    const swimSurface = WATER_Y - 1.05 + Math.sin(performance.now() * 0.003) * 0.04;
    if (keys.Space) {
      // Hop onto nearby dock/quay if close
      player.vy = 5.0;
    } else {
      player.vy = (swimSurface - p.y) * 6;
    }
    p.y += player.vy * dt;
  } else {
    const onGround = p.y <= ground + 0.06;
    if (keys.Space && onGround) { player.vy = 6.0; play('jump', 0.4); }
    player.vy -= 16 * dt;
    p.y += player.vy * dt;
    if (p.y <= ground) { p.y = ground; player.vy = 0; }
  }

  const shooting = keys.Mouse || keys.ControlLeft || keys.ControlRight;
  if (shooting) r.rotation.y = turnTo(r.rotation.y, yaw, dt * 16);
  else if (pSpeed > 0.25) r.rotation.y = turnTo(r.rotation.y, Math.atan2(vel.x, vel.z), dt * 12);
  else if (!freeCam) r.rotation.y = turnTo(r.rotation.y, yaw, dt * 8);

  setAnim(player, pSpeed > 4.5 ? 'Run' : pSpeed > 0.3 ? 'Walk' : 'Idle');
  if (pSpeed > 0.5 && !inWater && p.y <= ground + 0.06 && (stepT -= dt) <= 0) {
    play('footstep', 0.35);
    stepT = pSpeed > 4.5 ? 0.3 : 0.48;
  }
  player.mixer?.update(dt);
  if (shooting && cool <= 0 && !inWater) shoot();

  r.updateMatrixWorld(true);
  gun.visible = !inWater;
  if (player.hand) player.hand.getWorldPosition(gun.position);
  else gun.position.set(p.x - Math.cos(r.rotation.y) * 0.35, p.y + 1, p.z + Math.sin(r.rotation.y) * 0.35);
  gun.rotation.set(-gunKick * 0.6, r.rotation.y, 0, 'YXZ');
  gun.translateZ(-gunKick * 0.1);
}

/* Shooting & Bullet Physics */
function shoot() {
  cool = 0.22;
  gunKick = 1;
  camKick = 0.035;
  play('gunshot', 0.5);
  const ray = new THREE.Raycaster();
  ray.setFromCamera({ x: 0, y: 0 }, camera);
  const o = ray.ray.origin, dir = ray.ray.direction, hit = new V();
  let best = 140, point = null, sound = null, victim = null, hitVeh = null, hitProp = null;
  const skip = o.distanceTo(player.root.position);
  const test = (pt, snd, n, v, dp) => {
    const d = o.distanceTo(pt);
    if (d < best && d > skip * 0.8) { best = d; point = pt.clone(); sound = snd; victim = n; hitVeh = v; hitProp = dp; }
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
    const i = ray.intersectObject(v.root, true).find(i => i.object !== v.marker);
    if (i) test(i.point, v.kind === 'boat' ? 'hit_wood' : 'hit_car', null, v);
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
  if (!point) return;

  play(sound, 0.7, point);
  if (victim) knockNPC(victim, o, 5);
  if (hitProp) {
    hitProp.vel.addScaledVector(dir, 9);
    hitProp.vel.y += 3.2;
    hitProp.angVel.set((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10);
  }
  if (hitVeh && !hitVeh.exploded) {
    hitVeh.hp -= 16;
    hitVeh.kvx += dir.x * 2.5;
    hitVeh.kvz += dir.z * 2.5;
    spawnParticle(point, 0xffaa33, 0.14, 2, 0.35, 3);
    if (hitVeh.hp < 65 && hitVeh.aiDriver) {
      ejectAIDriver(hitVeh, o, true);
      speak('driver_crash');
    }
    if (hitVeh.hp <= 0) triggerExplosion(hitVeh);
  }

  const m = new THREE.Mesh(new THREE.SphereGeometry(0.08, 5, 4), new THREE.MeshBasicMaterial({ color: victim ? 0xaa1111 : 0xffcc55 }));
  m.position.copy(point);
  scene.add(m);
  impacts.push({ m, t: 1.2 });
}

/* Dynamic Knockable Street Props Physics */
function updateDynProps(dt) {
  for (const dp of world.dynProps) {
    if (dp.hitCool > 0) dp.hitCool -= dt;
    const speedSq = dp.vel.lengthSq();
    const gy = world.getGroundHeight(dp.pos.x, dp.pos.z) + dp.halfH;
    const onFloor = dp.pos.y <= gy + 0.04;
    if (speedSq < 0.002 && onFloor && dp.angVel.lengthSq() < 0.01) continue;

    dp.vel.y -= 18 * dt;
    dp.pos.addScaledVector(dp.vel, dt);
    dp.mesh.rotation.x += dp.angVel.x * dt;
    dp.mesh.rotation.y += dp.angVel.y * dt;
    dp.mesh.rotation.z += dp.angVel.z * dt;

    const nextGy = world.getGroundHeight(dp.pos.x, dp.pos.z) + dp.halfH;
    if (dp.pos.y <= nextGy) {
      dp.pos.y = nextGy;
      if (dp.vel.y < -2.2) {
        dp.vel.y *= -0.35;
        play(dp.sound, Math.min(0.6, Math.abs(dp.vel.y) * 0.07), dp.pos);
      } else {
        dp.vel.y = 0;
      }
      dp.vel.x *= Math.exp(-5 * dt);
      dp.vel.z *= Math.exp(-5 * dt);
      dp.angVel.multiplyScalar(Math.exp(-5 * dt));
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
    if (dp.hitCool > 0 || Math.abs(dp.pos.y - p.y - 0.8) > 2.4) continue;
    const dx = dp.pos.x - p.x, dz = dp.pos.z - p.z;
    const reach = v.half + dp.radius;
    if (dx * dx + dz * dz > reach * reach) continue;
    for (const c of circles(v, p.x, p.z, v.root.rotation.y)) {
      const cx = dp.pos.x - c[0], cz = dp.pos.z - c[1];
      const dist = Math.hypot(cx, cz);
      if (dist < v.w + dp.radius) {
        const nx = dist > 0.01 ? cx / dist : Math.sin(v.root.rotation.y);
        const nz = dist > 0.01 ? cz / dist : Math.cos(v.root.rotation.y);
        const impulse = Math.max(4, speed * 1.25);
        dp.vel.x += nx * impulse + vx * 0.4;
        dp.vel.z += nz * impulse + vz * 0.4;
        dp.vel.y += 2.6 + Math.min(5, speed * 0.28);
        dp.angVel.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9);
        dp.hitCool = 0.25;
        play(dp.sound, Math.min(0.85, 0.25 + speed * 0.04), dp.pos);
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
      if (B.hp <= 0) triggerExplosion(B);
      if (A.hp <= 0 && A.kind === 'car') triggerExplosion(A);
    }
    if (B.ai) speak('driver_crash');
  }
}

/* AI Road Waypoints — clean closed loops on actual paved roads (zero dead ends or building clips) */
const AI_ROUTE = [
  [-12, -52], [-12, -8], [36, -8], [36, 40], [92, 40],
  [92, -88], [36, -88], [-12, -88], [-60, -88],
  [-60, -8], [-138, -8], [-168, -8], [-168, 20], [-168, -8],
  [-138, -8], [-60, -8], [-60, 112], [-12, 112], [-12, -8],
];

function aiLaneTarget(idx) {
  const cur = AI_ROUTE[idx];
  const prev = AI_ROUTE[(idx - 1 + AI_ROUTE.length) % AI_ROUTE.length];
  const next = AI_ROUTE[(idx + 1) % AI_ROUTE.length];
  let dx = next[0] - cur[0], dz = next[1] - cur[1];
  const dl = Math.hypot(dx, dz) || 1;
  dx /= dl; dz /= dl;
  // Right-hand lane offset perpendicular to travel direction (+1.85m right side of center line)
  const rx = -dz, rz = dx;
  const px = cur[0] - prev[0], pz = cur[1] - prev[1];
  const pl = Math.hypot(px, pz) || 1;
  const turnDot = (px / pl) * dx + (pz / pl) * dz;
  const lane = 1.85;
  return { x: cur[0] + rx * lane, z: cur[1] + rz * lane, sharp: turnDot < 0.7 };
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
      play('car_door', 0.4);
    }
    for (const d of v.doors) {
      const shouldOpen = v.open || (v.openDriver && d === v.driverDoor);
      d.pivot.rotation.y = THREE.MathUtils.lerp(d.pivot.rotation.y, shouldOpen ? d.angle : 0, Math.min(1, dt * 7));
    }
    v.marker.visible = v !== driving && !v.ai;
    if (v.aiDriver) v.aiDriver.root.visible = v !== driving;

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
      const ridden = v === driving;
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

    // Ambient AI traffic cars (right-hand lane, safe following distance, pedestrian yield, corner slowdown)
    if (v.ai && v !== driving) {
      if (v.aiDriver?.mixer) v.aiDriver.mixer.update(dt);
      const tgt = aiLaneTarget(v.ai.idx);
      const dx = tgt.x - v.root.position.x, dz = tgt.z - v.root.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 4.2) v.ai.idx = (v.ai.idx + 1) % AI_ROUTE.length;
      const wantYaw = Math.atan2(dx, dz);
      const yawErr = Math.abs(Math.atan2(Math.sin(wantYaw - v.root.rotation.y), Math.cos(wantYaw - v.root.rotation.y)));
      v.root.rotation.y = turnTo(v.root.rotation.y, wantYaw, dt * 3.8);
      const fx = Math.sin(v.root.rotation.y), fz = Math.cos(v.root.rotation.y);

      // Slow down for corners or sharp upcoming turns
      let targetSpeed = v.ai.speed * (tgt.sharp && dist < 10 ? 0.55 : yawErr > 0.35 ? 0.5 : 1.0);

      // Traffic rule lookahead: yield to player, pedestrians, and vehicles in front in the same lane
      const lookMax = v.half + 9.5;
      const checkAhead = (ox, oz, minClear) => {
        const ax = ox - v.root.position.x, az = oz - v.root.position.z;
        const along = ax * fx + az * fz;
        const across = Math.abs(-ax * fz + az * fx);
        return along > 0.4 && along < lookMax && across < minClear ? along : Infinity;
      };
      let closest = checkAhead(player.root.position.x, player.root.position.z, v.w + 1.4);
      for (const n of npcs) {
        if (n.dead) continue;
        closest = Math.min(closest, checkAhead(n.root.position.x, n.root.position.z, v.w + 1.1));
      }
      for (const ov of vehicles) {
        if (ov === v || ov.dead > 0 || ov.kind === 'boat' || ov.kind === 'plane') continue;
        closest = Math.min(closest, checkAhead(ov.root.position.x, ov.root.position.z, v.w + ov.w + 0.6));
      }
      for (const tr of trains) {
        closest = Math.min(closest, checkAhead(tr.root.position.x, tr.root.position.z, tr.w + 3.0));
      }
      if (closest < v.half + 4.8) targetSpeed = 0;
      else if (closest < lookMax) targetSpeed *= Math.max(0.15, (closest - (v.half + 4.8)) / 4.7);

      const nx = v.root.position.x + fx * v.speed * dt;
      const nz = v.root.position.z + fz * v.speed * dt;
      const hit = blockedVehicle(v, nx, nz, v.root.rotation.y);
      if (!hit) {
        v.speed = THREE.MathUtils.lerp(v.speed, targetSpeed, Math.min(1, dt * (targetSpeed < v.speed ? 6.0 : 2.8)));
        const nextX = v.root.position.x + fx * v.speed * dt;
        const nextZ = v.root.position.z + fz * v.speed * dt;
        const gy = world.getGroundHeight(nextX, nextZ);
        const fAhead = world.getGroundHeight(nextX + fx * 1.4, nextZ + fz * 1.4);
        const fBehind = world.getGroundHeight(nextX - fx * 1.4, nextZ - fz * 1.4);
        v.root.position.set(nextX, THREE.MathUtils.lerp(v.root.position.y, gy, Math.min(1, dt * 16)), nextZ);
        v.root.rotation.x = THREE.MathUtils.lerp(v.root.rotation.x, -Math.atan2(fAhead - fBehind, 2.8), Math.min(1, dt * 10));
        collideVehicleWithProps(v, fx * v.speed, fz * v.speed);
      } else {
        v.speed = THREE.MathUtils.lerp(v.speed, 0, Math.min(1, dt * 8));
      }
    }

    // Knockback sliding physics for bumped/parked vehicles
    if (v !== driving && (Math.abs(v.kvx) > 0.05 || Math.abs(v.kvz) > 0.05 || Math.abs(v.angVel) > 0.01)) {
      const nx = v.root.position.x + v.kvx * dt;
      const nz = v.root.position.z + v.kvz * dt;
      const na = v.root.rotation.y + v.angVel * dt;
      const okWater = v.kind !== 'boat' || world.getLandHeight(nx, nz) < WATER_Y + 0.12;
      if (okWater && !blockedVehicle(v, nx, nz, na)) {
        v.root.position.x = nx;
        v.root.position.z = nz;
        if (v.kind !== 'boat') v.root.position.y = world.getGroundHeight(nx, nz);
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

  const gas = axis2('KeyW', 'ArrowUp', 'KeyS', 'ArrowDown'), steer = axis2('KeyA', 'ArrowLeft', 'KeyD', 'ArrowRight'), brake = keys.Space;
  if (gas) v.speed += gas * (gas * v.speed < 0 ? 22 : (v.kind === 'plane' ? 14 : 11)) * dt;
  v.speed *= Math.exp(-(brake && v.kind !== 'plane' ? 2.6 : gas ? 0.14 : 0.75) * dt);
  v.speed = THREE.MathUtils.clamp(v.speed, v.kind === 'boat' ? -6 : -8, v.max * (keys.ShiftLeft ? 1.25 : 1));

  // Visual steering wheel, front fork/knuckle, and bicycle cranks
  v.steerAngle = THREE.MathUtils.lerp(v.steerAngle || 0, steer * 0.45, Math.min(1, dt * 10));
  for (const sn of v.steerNodes) sn.rotation.y = v.steerAngle;
  if (v.cranks) {
    v.crankAngle += (v.speed / 0.31) * dt * v.wheelDir;
    v.cranks.rotation.x = v.crankAngle;
  }

  const r = v.root;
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
    const hitLand = circles(v, nx, nz, a).some(c => world.getLandHeight(c[0], c[1]) > WATER_Y + 0.14);
    const hitObj = blockedVehicle(v, nx, nz, a);
    if (hitLand || hitObj) {
      if (hitObj && hitObj.root) resolveVehicleImpact(v, hitObj, v.speed);
      else if (Math.abs(v.speed) > 2.5) play('hit_wood', 0.6, r.position);
      v.speed *= -0.3;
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

/* Closed-Loop Trains (Autonomous + Drivable + Heavy Momentum) */
function updateTrains(dt) {
  const sp = world.trackSpline;
  for (const tr of trains) {
    tr.marker.visible = tr !== driving;
    // Smooth autonomous schedule with brief station stops near Central (6, -104) and Desert (-248, -8)
    const curPos = sp.sample(tr.s);
    if (tr.hornCool > 0) tr.hornCool -= dt;
    if (driving === tr) {
      updateEngineAudio(tr);
      const gas = axis('KeyW', 'KeyS'), brake = keys.Space;
      if (gas) tr.speed += gas * 10 * dt;
      tr.speed *= Math.exp(-(brake ? 2.5 : gas ? 0.08 : 0.35) * dt);
      tr.speed = THREE.MathUtils.clamp(tr.speed, -10, tr.max * (keys.ShiftLeft ? 1.25 : 1));
    } else {
      const atStation = (Math.abs(curPos.x - 6) < 3 && Math.abs(curPos.z - (-104)) < 3) || (Math.abs(curPos.x - (-248)) < 3 && Math.abs(curPos.z - (-8)) < 3);
      if (tr.waitT > 0) {
        tr.waitT -= dt;
        tr.speed = THREE.MathUtils.lerp(tr.speed, 0, Math.min(1, dt * 6));
      } else {
        if (atStation && Math.abs(tr.speed) > 3 && Math.random() < 0.03) tr.waitT = 2.5;
        tr.speed = THREE.MathUtils.lerp(tr.speed, tr.cruise, Math.min(1, dt * 2.5));
      }
      // Subtle horn at level crossings when near player
      const nearCrossing = (Math.abs(curPos.x - (-12)) < 6 || Math.abs(curPos.x - 80) < 6);
      if (nearCrossing && tr.hornCool <= 0 && curPos && player.root.position.distanceTo(tr.root.position) < 55) {
        play('horn', 0.28, tr.root.position);
        tr.hornCool = 6;
      }
    }

    for (const car of tr.cars) {
      for (const wh of car.wheels) wh.node.rotation.x += (tr.speed * dt) / wh.radius;
    }

    tr.s = (tr.s + tr.speed * dt + sp.totalLength) % sp.totalLength;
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
            play('hit_person', 0.6);
            break;
          }
        }
      }
      for (const v of vehicles) {
        if (v.dead > 0 || v.kind === 'boat') continue;
        if (v.root.position.distanceTo(tr.root.position) < tr.half + v.w + 0.5) {
          resolveVehicleImpact(tr, v, Math.max(12, Math.abs(tr.speed) * 1.4));
        }
      }
      for (const n of npcs) {
        if (!n.dead && n.root.position.distanceTo(tr.root.position) < tr.half + 0.8) {
          knockNPC(n, tr.root.position, Math.max(10, Math.abs(tr.speed)));
        }
      }
    }
  }
}

/* NPCs Update */
function updateNPCs(dt) {
  for (const n of npcs) {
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
        p.set(n.home.x, world.getGroundHeight(n.home.x, n.home.z), n.home.z);
        n.target = null;
      }
      continue;
    }
    // Smooth bail-out step when ejected from a hijacked or damaged car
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
    if (p.distanceToSquared(camera.position) > 130 * 130) { r.visible = false; continue; }
    r.visible = true;
    const fleeing = n.fleeT > 0;
    if (fleeing) n.fleeT -= dt;
    if (n.wait > 0 && !fleeing) { n.wait -= dt; setAnim(n, 'Idle'); }
    else if (!n.target) n.target = new V(n.home.x + (Math.random() - 0.5) * 20, 0, n.home.z + (Math.random() - 0.5) * 20);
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
}

/* Camera */
const camRay = new THREE.Ray(), camPos = new V(), head = new V(), tmp = new V();
function updateCamera(dt) {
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
  const floorY = v && (v.kind === 'boat' || v.kind === 'plane') ? WATER_Y + 0.4 : Math.max(WATER_Y + 0.3, world.getGroundHeight(camPos.x, camPos.z) + 0.35);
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
  // Map transform: world x in [-280..170] (450m), z in [-150..195] (345m)
  const mx = wx => ((wx + 280) / 450) * w;
  const mz = wz => ((wz + 150) / 345) * h;

  // Map 2 Americana Desert
  mmCtx.fillStyle = '#c89b69';
  mmCtx.fillRect(mx(-256), mz(-120), mx(-136) - mx(-256), mz(110) - mz(-120));
  // Map 1 City + Extensions
  mmCtx.fillStyle = '#738953';
  mmCtx.fillRect(mx(-64), mz(-135), mx(155) - mx(-64), mz(114) - mz(-135));
  // Airport Runway
  mmCtx.fillStyle = '#4a4e54';
  mmCtx.fillRect(mx(115), mz(-54), mx(149) - mx(115), mz(86) - mz(-54));

  // Main Roads & Bridges
  mmCtx.strokeStyle = '#33383e';
  mmCtx.lineWidth = 3;
  mmCtx.beginPath();
  mmCtx.moveTo(mx(-184), mz(-8)); mmCtx.lineTo(mx(36), mz(-8));   // E-W + Road Bridge to x=36
  mmCtx.moveTo(mx(-58), mz(-88)); mmCtx.lineTo(mx(92), mz(-88));  // North Blvd to Airport Rd
  mmCtx.moveTo(mx(92), mz(-88)); mmCtx.lineTo(mx(92), mz(48));    // Airport Perimeter Rd
  mmCtx.moveTo(mx(92), mz(48)); mmCtx.lineTo(mx(116), mz(48));    // Airport Apron Connector
  mmCtx.moveTo(mx(-12), mz(-120)); mmCtx.lineTo(mx(-12), mz(112)); // N-S City
  mmCtx.moveTo(mx(36), mz(40)); mmCtx.lineTo(mx(92), mz(40)); // South farm bypass to Airport
  mmCtx.moveTo(mx(-12), mz(112)); mmCtx.lineTo(mx(-60), mz(112)); // Outer Ferry Pier Road
  mmCtx.moveTo(mx(-60), mz(-88)); mmCtx.lineTo(mx(-60), mz(112)); // Closed Waterfront Quay Loop!
  mmCtx.moveTo(mx(-168), mz(-88)); mmCtx.lineTo(mx(-168), mz(80)); // Americana Hwy full N-S
  mmCtx.moveTo(mx(-232), mz(-88)); mmCtx.lineTo(mx(-168), mz(-88)); // Desert North Loop
  mmCtx.moveTo(mx(-232), mz(80)); mmCtx.lineTo(mx(-168), mz(80));   // Desert South Loop
  mmCtx.moveTo(mx(-232), mz(-88)); mmCtx.lineTo(mx(-232), mz(80));  // Desert West Perimeter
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
    mmCtx.fillStyle = v.kind === 'boat' ? '#33e0ff' : v.kind === 'plane' ? '#ff6633' : '#ffd21f';
    mmCtx.fillRect(mx(v.root.position.x) - 1.5, mz(v.root.position.z) - 1.5, 3, 3);
  }
  for (const tr of trains) {
    mmCtx.fillStyle = '#44ff66';
    mmCtx.fillRect(mx(tr.root.position.x) - 2.5, mz(tr.root.position.z) - 2.5, 5, 5);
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

/* Main Loop */
const clock = new THREE.Clock();
let fps = 60, hudT = 0;
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.08);
  const now = clock.elapsedTime;
  cool -= dt; voiceCool -= dt;
  gunKick = Math.max(0, gunKick - dt * 8);
  camKick = Math.max(0, camKick - dt * 0.25);

  for (const a of world.animatedProps) a.update(now, dt);
  if (vehAnim) updateVehicleAnim(dt);
  else if (!driving) updatePlayer(dt);
  updateVehicles(dt, now);
  updateTrains(dt);
  updateDynProps(dt);
  updateNPCs(dt);
  updateCamera(dt);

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
    const modeText = driving
      ? (driving.kind === 'boat' ? 'Sailing Boat' : driving.kind === 'train' ? `Driving ${driving.label}` : driving.kind === 'plane' ? 'Piloting Airliner' : 'Driving')
      : inWater ? 'Swimming'
      : (keys.Mouse || keys.ControlLeft || cool > 0) ? 'Aiming'
      : d <= 7.5 ? `On Foot (F: ${nearVeh.kind === 'boat' ? 'Board Boat' : nearVeh.kind === 'train' ? 'Board Train' : nearVeh.kind === 'plane' ? 'Board Plane' : 'Enter'})`
      : 'On Foot';
    $('mode').textContent = modeText;
    const insideRoom = world.interiors?.find(rm => p.x >= rm.minX && p.x <= rm.maxX && p.z >= rm.minZ && p.z <= rm.maxZ);
    $('zone').textContent = insideRoom ? insideRoom.name : getZoneName(p.x, p.z);
    $('speed').style.display = driving ? 'block' : 'none';
    if (driving) $('speed').textContent = Math.round(Math.abs(driving.speed) * 3.6) + ' km/h';
    $('dbg').textContent = `FPS ${fps.toFixed(0)}  draws ${renderer.info.render.calls}\nEntities ${1 + npcs.length + vehicles.length + trains.length}  Props ${world.dynProps.length}\nNearest ${d.toFixed(1)} m\nPos ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}`;
    drawMinimap(p);
  }
}

/* Boot */
const CARS = [
  // Map 1 City — Parked Vehicles in designated PARKING AREAS (never blocking active roads!)
  ['police-patrol-car-1ad7b3-default/police-patrol-car-1ad7b3.glb', 0x2244aa, 12, 36, Math.PI, 32],
  ['small-hatchback-car-7e8ab3-default/small-hatchback-car-7e8ab3.glb', 0x22aa66, 17, 36, Math.PI, 24],
  ['trabant-601-style-east-04721c-default/trabant-601-style-east-04721c.glb', 0xd8c98a, 22, 36, Math.PI, 18],
  ['cairo-white-microbus-d1fd4f-default/cairo-white-microbus-d1fd4f.glb', 0xeeeeee, 27, 36, Math.PI, 22, { seatLat: 0.36, seatOffset: 0.7, seatHeight: 0.20 }],
  ['berlin-ivory-taxi-8b5577-default/berlin-ivory-taxi-8b5577.glb', 0xe8d9a0, 14, -60, 0, 28],
  ['box-delivery-truck-4b4d0a-default/box-delivery-truck-4b4d0a.glb', 0xcccccc, 48, -22, 0, 20, { mass: 3.5, seatLat: 0.45, seatOffset: 2.0, seatHeight: 0.62 }],
  ['paris-city-bus-c59063-default/paris-city-bus-c59063.glb', 0x2a8f6a, 4, -14.5, Math.PI / 2, 18, { mass: 4.5, seatLat: 0.55, seatOffset: 4.8, seatHeight: 0.72 }],

  // Active AI Traffic Vehicles — spawned cleanly IN their right-hand lane facing travel direction!
  ['saloon-car-06e7d9-default/saloon-car-06e7d9.glb', 0xaa2222, 12, -6.15, Math.PI / 2, 28, { ai: { idx: 2, speed: 10.5 } }],
  ['berlin-ivory-taxi-8b5577-default/berlin-ivory-taxi-8b5577.glb', 0xe8d9a0, -40, -9.85, -Math.PI / 2, 29, { ai: { idx: 10, speed: 11.5 } }],
  ['touring-motorcycle-3b1ad3-default/touring-motorcycle-3b1ad3.glb', 0x333333, -13.85, -34, 0, 34, { mass: 0.4, seatLat: 0, seatOffset: -0.36, seatHeight: 0.30, seatAnim: 'MotoRide', ai: { idx: 1, speed: 12 } }],
  ['shared-dockless-bicycle-57e1d1-default/shared-dockless-bicycle-57e1d1.glb', 0x33aa55, 60, 41.85, Math.PI / 2, 10, { mass: 0.25, seatLat: 0, seatOffset: -0.33, seatHeight: 0.14, seatAnim: 'BikeRide', ai: { idx: 4, speed: 7 } }],
  ['saloon-car-06e7d9-default/saloon-car-06e7d9.glb', 0x3355aa, 18, -89.85, -Math.PI / 2, 28, { ai: { idx: 7, speed: 10 } }],

  // Map 2 Americana Desert Vehicles — Parked cleanly in Diner/Motel/Gas parking lots!
  ['kit-roadside-americana-50d40c/patrol-cruiser.glb', 0x222222, -166.15, 6, 0, 34, { ai: { idx: 12, speed: 11 } }],
  ['kit-roadside-americana-50d40c/pickup-truck.glb', 0x3ca0a0, -182, 12, -Math.PI / 2, 26, { seatLat: 0.35, seatOffset: 0.30, seatHeight: 0.22 }],
  ['kit-roadside-americana-50d40c/tow-truck.glb', 0xc94038, -176, 18, Math.PI / 2, 22, { mass: 2.5, seatLat: 0.38, seatOffset: 1.35, seatHeight: 0.35 }],
  ['kit-roadside-americana-50d40c/semi-tractor.glb', 0xb83333, -178, -26, 0, 22, { mass: 4.5, seatLat: 0.45, seatOffset: 0.95, seatHeight: 0.92 }],
  ['kit-roadside-americana-50d40c/touring-motorcycle.glb', 0x444444, -146, -18, 0, 34, { mass: 0.4, seatLat: 0, seatOffset: -0.36, seatHeight: 0.30, seatAnim: 'MotoRide' }],

  // Floating & Drivable Boats in Water (WATER_Y = -1.2)
  // Small cruisers inside Harbour (can sail underneath all 3 river bridges!)
  ['motor-cruiser-79b1a7-default/motor-cruiser-79b1a7.glb', 0xffffff, -76, 18, Math.PI, 20, { kind: 'boat', mass: 3.5, seatLat: -0.35, seatOffset: 0.2, seatHeight: 0.65 }],
  ['kit-generic-world-city-and-8242ad/motor-cruiser.glb', 0xaa3333, -76, 36, Math.PI, 22, { kind: 'boat', mass: 3.5, seatLat: -0.35, seatOffset: 0.2, seatHeight: 0.65 }],
  // Big Boats OUTSIDE the bridges in the open ocean (boardable from Outer Ferry Pier, Key 7)
  ['kit-generic-world-city-and-8242ad/tug-boat.glb', 0x36383b, -91, 112, -Math.PI / 2, 16, { kind: 'boat', mass: 10, seatOffset: 1.5, seatHeight: 2.8 }],
  ['kit-generic-world-city-and-8242ad/car-ferry.glb', 0x47729b, -87, 152, 0, 15, { kind: 'boat', mass: 18, seatOffset: 10, seatHeight: 8.0 }],
  ['kit-generic-world-city-and-8242ad/tug-boat.glb', 0x883322, -100, -132, -Math.PI / 2, 16, { kind: 'boat', mass: 10, seatOffset: 1.5, seatHeight: 2.8 }],

  // Airport Airliner (Flyable!)
  ['four-engined-propeller-airliner-deb00a-default/four-engined-propeller-airliner-deb00a.glb', 0xeeeeee, 132, 40, Math.PI, 48, { kind: 'plane', mass: 12, seatOffset: 10, seatHeight: 2.5 }],
];

const PEOPLE = [
  'man-walking', 'office-worker-in-a-light-suit', 'woman-with-shopping-bag',
  'elderly-woman-with-an-umbrella', 'older-person-with-stick',
];

async function start() {
  const fetchJson = p => fetch(p).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const [dClip, rClip, builtWorld, playerGltf, metroGltf, ...carResults] = await Promise.all([
    fetchJson('main/assets/anim-driving.json'),
    fetchJson('main/assets/anim-ride.json'),
    buildWorld({ scene, load, prep }),
    load(M + 'teen-in-streetwear-base-default/teen-in-streetwear-base.glb'),
    load(M + 's-o-paulo-metro-a43124-default/s-o-paulo-metro-a43124.glb'),
    ...CARS.map(async ([path, ...spec]) => [await load(M + path), spec]),
  ]);
  drivingJson = dClip;
  rideJson = rClip;
  const peopleGltfs = (await Promise.all(PEOPLE.map(n => load(`${M}${n}-base-default/${n}-base.glb`)))).filter(Boolean);

  world = builtWorld;
  setupPlayer(playerGltf || peopleGltfs[0]);

  for (let i = 0; i < carResults.length; i++) {
    const [gltf, spec] = carResults[i];
    setupVehicle(gltf, spec, peopleGltfs[i % peopleGltfs.length] || playerGltf);
  }
  setupTrain(metroGltf, 200, 12, 24, 'Metro Express');

  const npcCoords = [
    [-6, -2, false], [6, -3, false], [-8, 10, true], [8, 30, true], [-4, 38, false],
    [-30, 0, true], [14, -13, false], [-40, 8, true],
    [-12, -96, true], [-28, -96, false], [-54, 18, false], [-54, 34, true],
    [-160, -10, true], [-174, -22, false], [-182, 14, true], [108, 10, false],
  ];
  npcCoords.forEach(([x, z, fem], i) => createNPC(peopleGltfs[i % peopleGltfs.length] || playerGltf, x, z, fem));

  ready = true;
  $('load').remove();
  loop();
}
start();
