import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createAsset as createRiverBridge } from './main/models/urban-steel-arch-river-061767-default/urban-steel-arch-river-061767.mjs';
import { createAsset as createMetroTrack } from './main/models/paris-m-tro-track-cce0c1-default/paris-m-tro-track-cce0c1.mjs';
import { createAsset as createCurvedTrack } from './main/models/curved-track-819ec6-default/curved-track-819ec6.mjs';
import { createAsset as createRoadTile } from './main/models/kit-generic-world-city-and-8242ad/two-lane-road-tile.mjs';

export const M = 'main/models/';
export const CITY_KIT = M + 'kit-generic-world-city-and-8242ad/';
export const AMER_KIT = M + 'kit-roadside-americana-50d40c/';
export const WATER_Y = -1.2;
export const GROUND_Y = 0.132;
export const TRACK_Y = 0.132;
export const AMER_OFFSET = new THREE.Vector3(-184, -0.17, -12);

const DEG = Math.PI / 180;
const V = THREE.Vector3;

/* Dynamic prop matching & sound selection */
const DYN_RE = /(^|-)(litter-bin|bollard|road-sign-post|traffic-light-pole|park-bench|recycling-bank-bin|fish-tub-stack|round-hay-bale|tumbleweed|tyre-stack|oil-can-rack|ice-chest|motel-shell-chair|pool-lounger|fruit-stand|creosote-bush|mileage-sign-post|speed-limit-sign|route-shield-sign|reflector-post-run|air-water-post|soda-vending-machine|pay-phone-booth|parked-bicycle|barrel|cone|hydrant)(-|$)/;
const ENTERABLE_RE = /shop|super|market|covered-market|open-machine-shed|petrol-station|pump-island-canopy|tower-skybridge/;
const SKIP_CITY_VEH_RE = /^(small-hatchback-car|saloon-car|delivery-van|box-truck|container-truck|single-deck-city-bus|farm-tractor|parked-bicycle)/;
const SKIP_AMER_VEH_RE = /^(patrol-cruiser|pickup-truck|tow-truck|semi-tractor|touring-motorcycle)/;

function soundForProp(name) {
  if (/bin|recycling/.test(name)) return 'hit_bin';
  if (/sign|mileage|speed|route/.test(name)) return 'hit_sign';
  if (/traffic-light|signal/.test(name)) return 'hit_signal';
  if (/barrel|oil-can/.test(name)) return 'hit_barrel';
  if (/bush|tumbleweed|tree|hedge/.test(name)) return 'hit_bush';
  if (/bench|fruit|crate|hay|chair|lounger/.test(name)) return 'hit_wood';
  if (/hydrant/.test(name)) return 'hit_hydrant';
  if (/cone|reflector/.test(name)) return 'hit_cone';
  if (/bike|bicycle/.test(name)) return 'hit_bike';
  if (/glass|phone|vending/.test(name)) return 'hit_glass';
  return 'hit_metal';
}

function makeMaterialKey(src) {
  const c = src.color ? src.color.getHex() : 0xffffff;
  const e = src.emissive ? src.emissive.getHex() : 0x000000;
  return [c, (src.roughness ?? 0.8).toFixed(1), (src.metalness ?? 0).toFixed(1), src.opacity ?? 1, !!src.vertexColors, !!src.flatShading, e].join(',');
}

function extractFlatGeo(srcGeo, matrixWorld) {
  const flat = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo;
  const g = new THREE.BufferGeometry();
  const n = flat.attributes.position.count;
  for (const a of ['position', 'normal', 'color']) {
    const s = flat.attributes[a];
    const arr = new Float32Array(n * 3).fill(1);
    if (s) {
      for (let i = 0; i < n; i++) {
        arr[i * 3] = s.getX(i);
        arr[i * 3 + 1] = s.getY(i);
        arr[i * 3 + 2] = s.getZ(i);
      }
    }
    g.setAttribute(a, new THREE.BufferAttribute(arr, 3));
  }
  if (!flat.attributes.normal) g.computeVertexNormals();
  g.applyMatrix4(matrixWorld);
  return g;
}

/* Compute low-slice collision OBBs (0.25m..2.15m above object base) so canopies/skybridges allow driving underneath */
function computeLowBox(obj, baseY) {
  const out = new THREE.Box3();
  const v = new V();
  const y0 = baseY + 0.25;
  const y1 = baseY + 2.15;
  obj.traverse(o => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const pos = o.geometry.attributes.position;
    const idx = o.geometry.index;
    const count = idx ? idx.count : pos.count;
    const m = o.matrixWorld;
    for (let i = 0; i < count; i++) {
      v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m);
      if (v.y >= y0 && v.y <= y1) out.expandByPoint(v);
    }
  });
  return out;
}

export function createOBBFromBox(box, sound = 'hit_wall', isPier = false) {
  return {
    cx: (box.min.x + box.max.x) / 2,
    cz: (box.min.z + box.max.z) / 2,
    hx: Math.max(0.18, (box.max.x - box.min.x) / 2),
    hz: Math.max(0.18, (box.max.z - box.min.z) / 2),
    cos: 1,
    sin: 0,
    minY: box.min.y,
    maxY: box.max.y,
    sound,
    isPier,
  };
}

export function createRotatedOBB(cx, cz, hx, hz, ry, minY, maxY, sound = 'hit_wall', isPier = false) {
  return { cx, cz, hx, hz, cos: Math.cos(ry), sin: Math.sin(ry), minY, maxY, sound, isPier };
}

/* Bridge deck height profile matching urban-steel-arch-river-061767.mjs */
export function bridgeRoadYAt(localX, span = 28, approach = 24, approachB = 24, clearance = 3.8) {
  const halfSpan = span / 2;
  const apronW = Math.min(1.0, approach * 0.16);
  const apronE = Math.min(1.0, approachB * 0.16);
  const xWestRamp = -(halfSpan + approach) + apronW;
  const xEastRamp = +(halfSpan + approachB) - apronE;
  if (localX >= -halfSpan && localX <= halfSpan) return clearance;
  if (localX < -halfSpan) {
    if (localX <= xWestRamp) return 0.05;
    return 0.05 + (clearance - 0.05) * ((localX - xWestRamp) / (-halfSpan - xWestRamp));
  }
  if (localX >= xEastRamp) return 0.05;
  return 0.05 + (clearance - 0.05) * ((xEastRamp - localX) / (xEastRamp - halfSpan));
}

/* Closed-loop railway track spline (clear of all City & Americana buildings, mesas, and hills):
   North (-232..64, z=-104, +X) -> NE corner (64,-104)->(80,-88)
   -> East (x=80, -88..80, +Z) -> SE corner (80,80)->(64,96)
   -> South (64..-232, z=96, -X) -> SW corner (-232,96)->(-248,80)
   -> West (x=-248, 80..-88, -Z) -> NW corner (-248,-88)->(-232,-104) */
export function buildTrackSpline() {
  const R = 16;
  const arcLen = (Math.PI / 2) * R;
  const segs = [
    { type: 'line', x0: -232, z0: -104, x1: 64, z1: -104, len: 296, dx: 1, dz: 0, yaw: Math.PI / 2 },
    { type: 'arc', cx: 64, cz: -88, a0: -Math.PI / 2, a1: 0, len: arcLen },
    { type: 'line', x0: 80, z0: -88, x1: 80, z1: 80, len: 168, dx: 0, dz: 1, yaw: 0 },
    { type: 'arc', cx: 64, cz: 80, a0: 0, a1: Math.PI / 2, len: arcLen },
    { type: 'line', x0: 64, z0: 96, x1: -232, z1: 96, len: 296, dx: -1, dz: 0, yaw: -Math.PI / 2 },
    { type: 'arc', cx: -232, cz: 80, a0: Math.PI / 2, a1: Math.PI, len: arcLen },
    { type: 'line', x0: -248, z0: 80, x1: -248, z1: -88, len: 168, dx: 0, dz: -1, yaw: Math.PI },
    { type: 'arc', cx: -232, cz: -88, a0: Math.PI, a1: 1.5 * Math.PI, len: arcLen },
  ];
  let totalLength = 0;
  for (const s of segs) {
    s.start = totalLength;
    totalLength += s.len;
    s.end = totalLength;
  }

  function railElevationAt(x, z) {
    const baseRailY = TRACK_Y + 0.35;
    const onNorthBridge = Math.abs(z - (-104)) < 4 && x > -139 && x < -61;
    const onSouthBridge = Math.abs(z - 96) < 4 && x > -139 && x < -61;
    if (onNorthBridge || onSouthBridge) {
      const lx = x - (-100);
      const yDeck = 0.08 + bridgeRoadYAt(lx, 28, 24, 24, 3.8);
      return Math.max(baseRailY, yDeck + 0.35);
    }
    return baseRailY;
  }

  function sample(s) {
    const d = ((s % totalLength) + totalLength) % totalLength;
    let seg = segs[segs.length - 1];
    for (const q of segs) {
      if (d < q.end) { seg = q; break; }
    }
    const u = d - seg.start;
    let x, z, dirX, dirZ, yaw;
    if (seg.type === 'line') {
      x = seg.x0 + seg.dx * u;
      z = seg.z0 + seg.dz * u;
      dirX = seg.dx;
      dirZ = seg.dz;
      yaw = seg.yaw;
    } else {
      const t = u / seg.len;
      const a = seg.a0 + (seg.a1 - seg.a0) * t;
      x = seg.cx + R * Math.cos(a);
      z = seg.cz + R * Math.sin(a);
      dirX = -Math.sin(a);
      dirZ = Math.cos(a);
      yaw = Math.atan2(dirX, dirZ);
    }
    const y = railElevationAt(x, z);
    const step = 1.5;
    const xAhead = x + dirX * step, zAhead = z + dirZ * step;
    const xBehind = x - dirX * step, zBehind = z - dirZ * step;
    const pitch = Math.atan2(railElevationAt(xAhead, zAhead) - railElevationAt(xBehind, zBehind), step * 2);
    return { x, y, z, dirX, dirZ, yaw, pitch };
  }

  return { totalLength, sample, railElevationAt };
}

export function getZoneName(x, z) {
  if (x > -138 && x < -62) {
    if (Math.abs(z - (-8)) < 8) return 'River Arch Bridge';
    if (Math.abs(z - (-104)) < 7 || Math.abs(z - 96) < 7) return 'River Rail Bridge';
    if (z >= 106) return 'Outer Ocean & Ferry Pier';
    if (z <= -110) return 'North Open Sea';
    return 'River Channel';
  }
  if (z >= 108 && x < -45) return 'Outer Ocean & Ferry Pier';
  if (x <= -138) return 'Americana Desert (Route 66)';
  if (x >= 88) return 'East Airport & Runway';
  if (z <= -64) return 'North Downtown & Ferris Plaza';
  if (x <= -48 && z < 66) return 'West Harbour & Docks';
  if (z >= 64) return 'South Suburbs & Rail Line';
  return 'Downtown City';
}

export async function buildWorld({ scene, load, prep }) {
  const groundMeshes = [];
  const landMeshes = [];
  const staticColliders = [];
  const dynProps = [];
  const animatedProps = [];
  const heights = new Map();
  const landHeights = new Map();
  const down = new THREE.Raycaster(new V(), new V(0, -1, 0));

  function probeRay(meshes, x, z) {
    down.ray.origin.set(x, 120, z);
    const hit = down.intersectObjects(meshes, false)[0];
    return hit ? hit.point.y : null;
  }

  function getGroundHeight(x, z) {
    const k = Math.round(x * 4) + ',' + Math.round(z * 4);
    let h = heights.get(k);
    if (h === undefined) {
      let y = probeRay(groundMeshes, x, z);
      // Guard against zero-width tile seams (e.g. z=-4.0 between pavement and road)
      if (y === null || y < 0.14) {
        for (const [ox, oz] of [[0.04, 0.04], [-0.04, -0.04], [0.04, -0.04], [-0.04, 0.04]]) {
          const sy = probeRay(groundMeshes, x + ox, z + oz);
          if (sy !== null && (y === null || sy > y)) y = sy;
        }
      }
      h = y !== null ? y : WATER_Y - 3;
      heights.set(k, h);
    }
    return h;
  }

  function getLandHeight(x, z) {
    const k = Math.round(x * 4) + ',' + Math.round(z * 4);
    let h = landHeights.get(k);
    if (h === undefined) {
      let y = probeRay(landMeshes, x, z);
      if (y === null || y < 0.14) {
        for (const [ox, oz] of [[0.04, 0.04], [-0.04, -0.04]]) {
          const sy = probeRay(landMeshes, x + ox, z + oz);
          if (sy !== null && (y === null || sy > y)) y = sy;
        }
      }
      h = y !== null ? y : WATER_Y - 3;
      landHeights.set(k, h);
    }
    return h;
  }

  /* Merge batch accumulator for static extensions */
  const extGroups = new Map();
  const extMats = new Map();
  function addToMergeBatch(obj, { addGround = false, addLand = false, addCollider = false, colliderSound = 'hit_wall' } = {}) {
    obj.updateMatrixWorld(true);
    const boxObj = new THREE.Box3().setFromObject(obj);
    if (addCollider) {
      const low = computeLowBox(obj, obj.position.y);
      const useBox = low.isEmpty() ? boxObj : low;
      if (useBox.max.y - useBox.min.y > 0.35) {
        staticColliders.push(createOBBFromBox(useBox, colliderSound));
      }
    }
    obj.traverse(o => {
      if (!o.isMesh || o.isSkinnedMesh) return;
      const src = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!src || !src.color) return;
      if (addGround) {
        const g = new THREE.Mesh(o.geometry, src);
        g.matrixWorld.copy(o.matrixWorld);
        groundMeshes.push(g);
      }
      if (addLand) {
        const g = new THREE.Mesh(o.geometry, src);
        g.matrixWorld.copy(o.matrixWorld);
        landMeshes.push(g);
      }
      const key = makeMaterialKey(src);
      if (!extMats.has(key)) extMats.set(key, src);
      const geo = extractFlatGeo(o.geometry, o.matrixWorld);
      const c = new THREE.Box3().setFromObject(o).getCenter(new V());
      const chunk = key + '|' + Math.floor(c.x / 64) + ',' + Math.floor(c.z / 64);
      if (!extGroups.has(chunk)) extGroups.set(chunk, { key, list: [] });
      extGroups.get(chunk).list.push(geo);
    });
  }

  function addPad(cx, cz, w, d, topY, color, depth = 3.2) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0 });
    const geo = new THREE.BoxGeometry(w, depth, d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(cx, topY - depth / 2, cz);
    mesh.receiveShadow = true;
    mesh.updateMatrixWorld(true);
    scene.add(mesh);
    groundMeshes.push(mesh);
    landMeshes.push(mesh);
    return mesh;
  }

  /* 1. Animated Water Surface across River, Harbour, and Surrounding Sea */
  const waterGeo = new THREE.PlaneGeometry(900, 640, 72, 52);
  waterGeo.rotateX(-Math.PI / 2);
  const waterPos = waterGeo.attributes.position;
  const waterBaseY = new Float32Array(waterPos.count);
  for (let i = 0; i < waterPos.count; i++) waterBaseY[i] = waterPos.getY(i);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x2f748f,
    roughness: 0.18,
    metalness: 0.12,
    transparent: true,
    opacity: 0.86,
    flatShading: true,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(-50, WATER_Y, 0);
  waterMesh.receiveShadow = true;
  scene.add(waterMesh);
  animatedProps.push({
    update(t) {
      for (let i = 0; i < waterPos.count; i++) {
        const x = waterPos.getX(i), z = waterPos.getZ(i);
        waterPos.setY(i, waterBaseY[i] + Math.sin(x * 0.09 + t * 1.7) * 0.07 + Math.cos(z * 0.11 + t * 1.35) * 0.06);
      }
      waterPos.needsUpdate = true;
    },
  });

  /* 2. Ground Pads for Extended Districts (well below 0.132 roads to eliminate any Z-fighting) */
  addPad(14, -104, 156, 76, 0.095, 0x7e8e5c);     // North Downtown & Plaza
  addPad(118, -12, 110, 250, 0.095, 0x7c8a5a);    // East Airport & Rail corridor
  addPad(14, 94, 156, 40, 0.095, 0x849858);       // South Suburbs & Rail corridor (south of farm fields)
  addPad(-55, -2, 18, 136, 0.095, 0x7e7d78);      // West Harbour Quay Apron
  addPad(-199, -82, 122, 76, 0.095, 0xcea070);    // Americana North Desert Rail Extension
  addPad(-199, 78, 122, 68, 0.095, 0xcea070);     // Americana South Desert Rail Extension
  addPad(-244, 0, 32, 100, 0.095, 0xcea070);      // Americana West Desert Rail Corridor (clear of mesa)

  /* Airport Runway & Apron markings */
  const apronMat = new THREE.MeshStandardMaterial({ color: 0x4b5056, roughness: 0.9, metalness: 0 });
  const runway = new THREE.Mesh(new THREE.BoxGeometry(34, 0.08, 140), apronMat);
  runway.position.set(132, 0.125, 16);
  runway.receiveShadow = true;
  runway.updateMatrixWorld(true);
  scene.add(runway);
  groundMeshes.push(runway);
  landMeshes.push(runway);
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf0efe9, roughness: 0.85 });
  for (let z = -46; z <= 78; z += 12) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.02, 6), stripeMat);
    s.position.set(132, 0.176, z);
    scene.add(s);
  }

  /* 3. Load Map 1: Original City (kit-generic-world-city-and-8242ad/scene.glb) + Map 2: Americana (kit-roadside-americana-50d40c/scene.glb) */
  async function ingestSceneKit(gltf, offset, skipVehRe, isAmer) {
    if (!gltf) return;
    gltf.scene.position.copy(offset);
    gltf.scene.updateMatrixWorld(true);
    let root = gltf.scene;
    while (root.children.length === 1) root = root.children[0];
    const groups = new Map(), mats = new Map();
    for (const obj of root.children) {
      const name = obj.name.toLowerCase();
      let skinned = false;
      obj.traverse(o => { if (o.isSkinnedMesh) skinned = true; });
      if (skinned) continue;
      if (skipVehRe.test(name)) {
        if (!(isAmer && name === 'pickup-truck' && obj.position.y > 0.8)) continue;
      }
      // Clear two gravel shoulders at Americana east exit where connecting highway joins the River Bridge
      if (isAmer && name === 'gravel-shoulder-tile' && obj.position.x > 34 && Math.abs(obj.position.z - 4) < 5) continue;
      // Replace the 3 City dead-end cul-de-sac tiles where extended roads continue seamlessly
      if (!isAmer && name === 'two-lane-road-tile') {
        const rx = obj.position.x, rz = obj.position.z;
        if ((Math.abs(rx - (-44)) < 1 && Math.abs(rz - (-8)) < 1) ||
            (Math.abs(rx - (-12)) < 1 && Math.abs(rz - (-64)) < 1) ||
            (Math.abs(rx - (-12)) < 1 && Math.abs(rz - 48) < 1)) continue;
      }
      // Clear the two small quay-edge hedges so the Waterfront Quay road connects continuously
      if (!isAmer && name === 'hedgerow-run' && obj.position.x < -55 && Math.abs(obj.position.z - 4) < 4) continue;

      /* Keep dynamic small props separate so cars/bullets knock them flying */
      const isDyn = DYN_RE.test(name);
      if (isDyn) {
        const cloned = obj.clone(true);
        const worldPos = new V(), worldQuat = new THREE.Quaternion(), worldScale = new V();
        obj.updateMatrixWorld(true);
        obj.matrixWorld.decompose(worldPos, worldQuat, worldScale);
        const box = new THREE.Box3().setFromObject(obj);
        const size = box.getSize(new V());
        const center = box.getCenter(new V());
        const pivot = new THREE.Group();
        pivot.position.copy(center);
        pivot.quaternion.copy(worldQuat);
        cloned.position.copy(worldPos).sub(center);
        cloned.position.applyQuaternion(worldQuat.clone().invert());
        cloned.quaternion.identity();
        cloned.scale.copy(worldScale);
        prep(cloned);
        pivot.add(cloned);
        scene.add(pivot);
        dynProps.push({
          name,
          mesh: pivot,
          pos: pivot.position,
          vel: new V(),
          angVel: new V(),
          radius: Math.max(0.28, Math.min(1.4, Math.max(size.x, size.z) * 0.45)),
          halfH: Math.max(0.25, size.y / 2),
          mass: Math.max(6, Math.min(90, size.x * size.y * size.z * 28)),
          sound: soundForProp(name),
          homePos: center.clone(),
          homeQuat: worldQuat.clone(),
          hitCool: 0,
        });
        continue;
      }

      const isGround = /tile|terrain|high-desert|bridge|cattle-grid|highway-culvert|desert-floor|parking-lot|gravel-shoulder/.test(name);
      const isThinTree = /tree|lamp|pole|sign|turbine|pylon|cactus|joshua|post/.test(name);
      const isEnterable = ENTERABLE_RE.test(name);

      if (!isGround) {
        const worldBox = new THREE.Box3().setFromObject(obj);
        const baseY = worldBox.min.y;
        const low = isEnterable ? computeLowBox(obj, baseY) : worldBox;
        if (!low.isEmpty() && low.max.y > baseY + 0.35 && low.min.y < baseY + 2.2) {
          if (isThinTree) {
            const c = obj.getWorldPosition(new V());
            staticColliders.push(createOBBFromBox(new THREE.Box3(new V(c.x - 0.32, low.min.y, c.z - 0.32), new V(c.x + 0.32, low.max.y, c.z + 0.32)), /tree|cactus|joshua/.test(name) ? 'hit_tree' : 'hit_metal'));
          } else if (/building|tower|house|office|block|motel|diner|warehouse|barn|shed|garage|school|supermarket|apartment|mesa|outcrop/.test(name)) {
            staticColliders.push(createOBBFromBox(low, 'hit_wall'));
          } else if (!/water|stream|crop|field|flower|bed/.test(name)) {
            staticColliders.push(createOBBFromBox(low, /fence|wall/.test(name) ? 'hit_wood' : 'hit_wall'));
          }
        }
      }

      obj.traverse(o => {
        if (!o.isMesh || !o.geometry) return;
        const src = Array.isArray(o.material) ? o.material[0] : o.material;
        if (!src || !src.color) return;
        if (isGround) {
          const gm = new THREE.Mesh(o.geometry, src);
          gm.matrixWorld.copy(o.matrixWorld);
          groundMeshes.push(gm);
          landMeshes.push(gm);
        }
        const key = makeMaterialKey(src);
        if (!mats.has(key)) mats.set(key, src);
        const g = extractFlatGeo(o.geometry, o.matrixWorld);
        const c = new THREE.Box3().setFromObject(o).getCenter(new V());
        const chunk = key + '|' + Math.floor(c.x / 56) + ',' + Math.floor(c.z / 56);
        if (!groups.has(chunk)) groups.set(chunk, { key, list: [] });
        groups.get(chunk).list.push(g);
      });
    }
    for (const { key, list } of groups.values()) {
      const mesh = new THREE.Mesh(mergeGeometries(list), mats.get(key));
      mesh.castShadow = !mesh.material.transparent;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
  }

  const [cityGltf, amerGltf] = await Promise.all([
    load(CITY_KIT + 'scene.glb'),
    load(AMER_KIT + 'scene.glb'),
  ]);
  await ingestSceneKit(cityGltf, new V(0, 0, 0), SKIP_CITY_VEH_RE, false);
  await ingestSceneKit(amerGltf, AMER_OFFSET, SKIP_AMER_VEH_RE, true);

  /* 4. Three Steel Arch River Bridges connecting Map 1 (City) <-> Map 2 (Americana) across x = -138..-62 */
  function placeRiverBridge(zCenter, colorway, isRailBridge) {
    const br = createRiverBridge({
      colorway,
      archStyle: 'tied-arch',
      span: 28,
      approach: 24,
      approachB: 24,
      clearance: 3.8,
      deckWidth: isRailBridge ? 8 : 10,
      lamps: true,
    });
    br.position.set(-100, 0.08, zCenter);
    br.updateMatrixWorld(true);
    prep(br);
    scene.add(br);
    // Add bridge meshes ONLY to groundMeshes (NOT landMeshes) so boats can sail underneath!
    br.traverse(o => {
      if (o.isMesh) {
        const gm = new THREE.Mesh(o.geometry, o.material);
        gm.matrixWorld.copy(o.matrixWorld);
        groundMeshes.push(gm);
      }
    });
    // Side parapet railings along the 76m bridge so cars/players don't fall off sides
    const railOffsetZ = isRailBridge ? 3.55 : 3.65;
    for (const s of [-1, 1]) {
      staticColliders.push(createOBBFromBox(new THREE.Box3(
        new V(-138, 0, zCenter + s * railOffsetZ - 0.35),
        new V(-62, 6, zCenter + s * railOffsetZ + 0.35)
      ), 'hit_metal', false));
    }
    // Bridge water piers (x = -114 and x = -86) so boats collide with piers, leaving x = -112..-88 channel clear
    const halfW = isRailBridge ? 4.2 : 5.2;
    for (const px of [-138, -115, -85, -62]) {
      const wSpan = (px === -115 || px === -85) ? 2.2 : 12;
      const cx = px === -138 ? -126 : px === -62 ? -74 : px;
      staticColliders.push(createOBBFromBox(new THREE.Box3(
        new V(cx - wSpan / 2, WATER_Y - 2, zCenter - halfW),
        new V(cx + wSpan / 2, 3.6, zCenter + halfW)
      ), 'hit_wall', true));
    }
  }
  placeRiverBridge(-8, 'vermilion-red', false);     // Main Road Bridge
  placeRiverBridge(-104, 'river-blue', true);       // North Rail Bridge
  placeRiverBridge(96, 'river-blue', true);         // South Rail Bridge

  /* 5. Closed-Loop Train Track Network (paris-m-tro-track + curved-track, clear of all buildings/hills) */
  function addTrackSegment(len, x, y, z, ry, pitch = 0) {
    const t = createMetroTrack({ length: len, colorway: 'modern-concrete', sleeperMaterial: 'concrete', thirdRail: 'left' });
    t.position.set(x, y, z);
    t.rotation.order = 'YXZ';
    t.rotation.y = ry;
    t.rotation.x = pitch;
    addToMergeBatch(t, { addGround: true, addCollider: false });
  }
  function addCurveSegment(x, y, z, ry) {
    const c = createCurvedTrack({ radius: 16, angle: 45, colorway: 'grey-ballast', wear: 0.25 });
    c.position.set(x, y + 0.05, z);
    c.rotation.y = ry;
    addToMergeBatch(c, { addGround: true, addCollider: false });
  }
  // North Straight (z = -104, x: -232 .. +64)
  addTrackSegment(48, -208, TRACK_Y, -104, Math.PI / 2);
  addTrackSegment(48, -160, TRACK_Y, -104, Math.PI / 2);
  const rampSlope = Math.atan2(3.75, 23);
  addTrackSegment(24, -126, TRACK_Y + 3.75 / 2, -104, Math.PI / 2, -rampSlope);
  addTrackSegment(28, -100, 3.88, -104, Math.PI / 2, 0);
  addTrackSegment(24, -74, TRACK_Y + 3.75 / 2, -104, Math.PI / 2, rampSlope);
  addTrackSegment(48, -38, TRACK_Y, -104, Math.PI / 2);
  addTrackSegment(48, 10, TRACK_Y, -104, Math.PI / 2);
  addTrackSegment(32, 50, TRACK_Y, -104, Math.PI / 2);

  // South Straight (z = +96, x: +64 .. -232)
  addTrackSegment(32, 50, TRACK_Y, 96, -Math.PI / 2);
  addTrackSegment(48, 10, TRACK_Y, 96, -Math.PI / 2);
  addTrackSegment(48, -38, TRACK_Y, 96, -Math.PI / 2);
  addTrackSegment(24, -74, TRACK_Y + 3.75 / 2, 96, -Math.PI / 2, -rampSlope);
  addTrackSegment(28, -100, 3.88, 96, -Math.PI / 2, 0);
  addTrackSegment(24, -126, TRACK_Y + 3.75 / 2, 96, -Math.PI / 2, rampSlope);
  addTrackSegment(48, -160, TRACK_Y, 96, -Math.PI / 2);
  addTrackSegment(48, -208, TRACK_Y, 96, -Math.PI / 2);

  // East Straight (x = +80, z: -88 .. +80)
  addTrackSegment(48, 80, TRACK_Y, -64, 0);
  addTrackSegment(48, 80, TRACK_Y, -16, 0);
  addTrackSegment(48, 80, TRACK_Y, 32, 0);
  addTrackSegment(24, 80, TRACK_Y, 68, 0);

  // West Straight (x = -248, z: +80 .. -88, west of mesa-backdrop)
  addTrackSegment(24, -248, TRACK_Y, 68, Math.PI);
  addTrackSegment(48, -248, TRACK_Y, 32, Math.PI);
  addTrackSegment(48, -248, TRACK_Y, -16, Math.PI);
  addTrackSegment(48, -248, TRACK_Y, -64, Math.PI);

  // 4 Rounded 90° Corners (R=16, two 45° pieces each)
  const s45 = Math.SQRT1_2, d1 = 16 * (1 - s45), d2 = 16 * s45;
  addCurveSegment(64, TRACK_Y, -104, Math.PI / 2);
  addCurveSegment(64 + d2, TRACK_Y, -104 + d1, Math.PI / 4);
  addCurveSegment(80, TRACK_Y, 80, 0);
  addCurveSegment(80 - d1, TRACK_Y, 80 + d2, -Math.PI / 4);
  addCurveSegment(-232, TRACK_Y, 96, -Math.PI / 2);
  addCurveSegment(-232 - d2, TRACK_Y, 96 - d1, -3 * Math.PI / 4);
  addCurveSegment(-248, TRACK_Y, -88, Math.PI);
  addCurveSegment(-248 + d1, TRACK_Y, -88 - d2, 3 * Math.PI / 4);

  /* 6. Extended City & Americana Models (Roads, Harbour, Downtown, Plaza, Airport, Stations) */
  const extAssetPaths = [
    ['road', CITY_KIT + 'two-lane-road-tile.glb'],
    ['pave', CITY_KIT + 'pavement-tile.glb'],
    ['plaza', CITY_KIT + 'plaza-paving-tile.glb'],
    ['highway', AMER_KIT + 'highway-tile.glb'],
    ['quay', CITY_KIT + 'quay-wall-run.glb'],
    ['pontoon', CITY_KIT + 'floating-pontoon.glb'],
    ['breakwater', CITY_KIT + 'breakwater-run.glb'],
    ['lighthouse', CITY_KIT + 'harbour-lighthouse.glb'],
    ['warehouse', CITY_KIT + 'brick-harbour-warehouse.glb'],
    ['portOffice', CITY_KIT + 'port-authority-office.glb'],
    ['crane', CITY_KIT + 'gantry-crane.glb'],
    ['container', CITY_KIT + 'shipping-container.glb'],
    ['curvedTower', CITY_KIT + 'providencia-curved-glass-tower.glb'],
    ['glassTower', CITY_KIT + 'glass-office-tower.glb'],
    ['aptTower', CITY_KIT + 'apartment-tower.glb'],
    ['officeBlock', CITY_KIT + 'office-block.glb'],
    ['carPark', CITY_KIT + 'multi-storey-car-park.glb'],
    ['marketHall', CITY_KIT + 'covered-market-hall.glb'],
    ['fountain', CITY_KIT + 'plaza-fountain.glb'],
    ['pergola', CITY_KIT + 'patio-pergola-pavilion.glb'],
    ['ferris', CITY_KIT + 'ferris-wheel.glb'],
    ['shed', CITY_KIT + 'light-industrial-shed.glb'],
    ['petrol', CITY_KIT + 'petrol-station.glb'],
    ['turbine', CITY_KIT + 'wind-turbine.glb'],
    ['terrace', CITY_KIT + 'small-house-terrace.glb'],
    ['house', CITY_KIT + 'larger-detached-house.glb'],
    ['lamp', CITY_KIT + 'contemporary-street-lamp.glb'],
    ['tree', CITY_KIT + 'street-tree-in-grate.glb'],
    ['bench', CITY_KIT + 'park-bench.glb'],
    ['shelter', CITY_KIT + 'bus-stop-shelter.glb'],
    ['sign', CITY_KIT + 'road-sign-post.glb'],
    ['buoy', CITY_KIT + 'mooring-buoy.glb'],
    ['fishTub', CITY_KIT + 'fish-tub-stack.glb'],
  ];
  const extModels = {};
  await Promise.all(extAssetPaths.map(async ([k, p]) => { extModels[k] = await load(p); }));

  function placeExt(key, x, y, z, ryDeg = 0, opts = {}) {
    const gltf = extModels[key];
    if (!gltf) return null;
    const o = gltf.scene.clone(true);
    prep(o);
    o.position.set(x, y, z);
    o.rotation.y = ryDeg * DEG;
    if (opts.scale) o.scale.setScalar(opts.scale);
    if (opts.animateRotor) {
      scene.add(o);
      const box = new THREE.Box3().setFromObject(o);
      if (opts.addCollider) staticColliders.push(createOBBFromBox(computeLowBox(o, o.position.y), opts.sound || 'hit_metal'));
      return o;
    }
    addToMergeBatch(o, opts);
    return o;
  }

  /* Extended Roads (clean 8 m grid with proper bends/crossroads and zero overlapping tiles) */
  function placeRoad(piece, x, z, ryDeg = 0) {
    const r = createRoadTile({ piece, markings: 'dashed', wear: 0 });
    r.position.set(x, GROUND_Y, z);
    r.rotation.y = ryDeg * DEG;
    addToMergeBatch(r, { addGround: true, addLand: true });
  }
  // Replace the 3 skipped cul-de-sac dead-ends + extend West to River Bridge & Waterfront Quay
  placeRoad('straight', -44, -8, 90);
  placeRoad('straight', -52, -8, 90);
  placeRoad('crossroads', -60, -8, 0);
  // Connect Americana highway from cattle-grid (-152) cleanly to River Road Bridge (-138)
  placeExt('highway', -144, GROUND_Y, -8, 90, { addGround: true, addLand: true });
  placeExt('highway', -140, GROUND_Y + 0.002, -8, 90, { addGround: true, addLand: true });
  // North Avenue (x = -12, z = -64..-120) + East-West North Boulevard (z = -88)
  for (const z of [-64, -72, -80, -96, -104, -112, -120]) placeRoad('straight', -12, z, 0);
  placeRoad('crossroads', -12, -88, 0);
  placeRoad('bend', -60, -88, 0);
  for (const x of [-52, -44, -36, -28, -20, -4, 4, 12, 20, 28, 36, 44, 52, 60, 68, 76, 84]) placeRoad('straight', x, -88, 90);
  placeRoad('bend', 92, -88, -90);
  // South Avenue extension (x = -12, z = 48..104) + West turn to Outer Ocean Ferry Pier (-60, 112)
  for (const z of [48, 56, 64, 72, 80, 88, 96, 104]) placeRoad('straight', -12, z, 0);
  placeRoad('bend', -12, 112, 180);
  for (const x of [-20, -28, -36, -44, -52]) placeRoad('straight', x, 112, 90);
  placeRoad('straight', -60, 112, 90);
  // Outer Ocean Ferry Terminal Quay & Pontoons (south of South Rail Bridge z=96, open sea!)
  for (let z = 110; z <= 130; z += 4) placeExt('quay', -63, 0.1, z, -90, { addGround: true, addLand: true, addCollider: false });
  addPad(-60, 120, 10, 22, 0.095, 0x7e7d78);
  staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-64, 0, 110), new V(-62.2, 2.5, 117)), 'hit_wall', true));
  staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-64, 0, 123), new V(-62.2, 2.5, 130)), 'hit_wall', true));
  // Ramp + L-shaped Outer Floating Pontoons for boarding Tug Boat & Car Ferry outside bridges
  const outerRamp = new THREE.Mesh(new THREE.BoxGeometry(8, 0.35, 3.2), new THREE.MeshStandardMaterial({ color: 0xb59f6f, roughness: 0.9 }));
  outerRamp.position.set(-64.5, -0.35, 120);
  outerRamp.rotation.z = 0.16;
  outerRamp.receiveShadow = outerRamp.castShadow = true;
  outerRamp.updateMatrixWorld(true);
  scene.add(outerRamp);
  groundMeshes.push(outerRamp);
  landMeshes.push(outerRamp);
  placeExt('pontoon', -70, WATER_Y + 0.1, 120, 90, { addGround: true, addLand: true, addCollider: false });
  placeExt('pontoon', -76, WATER_Y + 0.1, 132, 0, { addGround: true, addLand: true, addCollider: false });
  staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-77.8, WATER_Y - 1, 126), new V(-74.2, WATER_Y + 2, 138)), 'hit_wood', true));
  staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-76, WATER_Y - 1, 118.2), new V(-64, WATER_Y + 2, 121.8)), 'hit_wood', true));
  // East Airport Perimeter Road along x = 92 (z = -80..40) turning east onto runway apron at (92, 48)
  for (let z = -80; z <= 40; z += 8) placeRoad('straight', 92, z, 0);
  placeRoad('bend', 92, 48, 90);
  for (const x of [100, 108, 116]) placeRoad('straight', x, 48, 90);
  // Waterfront Quay Road along x = -60 (continuous from z = -80 to z = 56, crossing (-60, -8))
  for (let z = -80; z <= 56; z += 8) if (z !== -8) placeRoad('straight', -60, z, 0);

  /* West Harbour Quay Walls, Floating Pontoons, Lighthouse, Warehouses, Cranes, Buoys */
  for (let z = 6; z <= 64; z += 4) placeExt('quay', -63, 0.1, z, -90, { addGround: true, addLand: true, addCollider: false });
  for (let z = -56; z <= -20; z += 4) placeExt('quay', -63, 0.1, z, -90, { addGround: true, addLand: true, addCollider: false });
  // Invisible curb guard along quay edge (leaving gap at pontoons z=18 and z=36 so player can walk onto pontoons!)
  staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-64, 0, -56), new V(-62.2, 2.5, -18)), 'hit_wall', true));
  staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-64, 0, 6), new V(-62.2, 2.5, 14)), 'hit_wall', true));
  staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-64, 0, 22), new V(-62.2, 2.5, 32)), 'hit_wall', true));
  staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-64, 0, 40), new V(-62.2, 2.5, 64)), 'hit_wall', true));

  // Floating Wooden Pontoons extending into water so player can walk to boats
  for (const pz of [18, 36]) {
    placeExt('pontoon', -70, WATER_Y + 0.1, pz, 90, { addGround: true, addLand: true, addCollider: false });
    // Connect quay to pontoon with flat timber ramp
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(8, 0.35, 3.2), new THREE.MeshStandardMaterial({ color: 0xb59f6f, roughness: 0.9 }));
    ramp.position.set(-64.5, -0.35, pz);
    ramp.rotation.z = 0.16;
    ramp.receiveShadow = true;
    ramp.castShadow = true;
    ramp.updateMatrixWorld(true);
    scene.add(ramp);
    groundMeshes.push(ramp);
    landMeshes.push(ramp);
  }

  placeExt('breakwater', -64, WATER_Y - 0.1, 70, 0, { addGround: true, addLand: true, addCollider: true });
  placeExt('lighthouse', -63, 0.13, 66, 0, { addCollider: true });
  placeExt('warehouse', -42, 0.13, 82, 0, { addCollider: true });
  placeExt('portOffice', -45, 0.13, -34, 90, { addCollider: true });
  placeExt('crane', -57, 0.13, 26, 90, { addCollider: true });
  placeExt('container', -47, 0.13, -50, 0, { addCollider: true, sound: 'hit_metal' });
  placeExt('container', -47, 2.72, -50, 0, { addCollider: false });
  placeExt('container', -44, 0.13, -50, 0, { addCollider: true, sound: 'hit_metal' });
  placeExt('fishTub', -61, 0.13, 12, 0, { addCollider: true, sound: 'hit_wood' });
  placeExt('fishTub', -61, 0.13, 28, 90, { addCollider: true, sound: 'hit_wood' });

  // Floating Mooring Buoys in the channel
  for (const [bx, bz] of [[-78, -32], [-122, 18], [-82, 42], [-124, -46]]) {
    const b = placeExt('buoy', bx, WATER_Y - 0.15, bz, 0, { animateRotor: true, addCollider: true, sound: 'hit_metal' });
    if (b) animatedProps.push({ update(t) { b.position.y = WATER_Y - 0.15 + Math.sin(t * 2 + bx) * 0.08; b.rotation.z = Math.sin(t * 1.5 + bz) * 0.07; } });
  }

  /* North Downtown Skyline, Central Train Station & Ferris Wheel Plaza */
  placeExt('curvedTower', 28, 0.13, -124, 0, { addCollider: true });
  placeExt('glassTower', 52, 0.13, -124, 0, { addCollider: true });
  placeExt('aptTower', 56, 0.13, -72, 0, { addCollider: true });
  placeExt('officeBlock', -36, 0.13, -72, 0, { addCollider: true });
  placeExt('carPark', 14, 0.13, -74, 0, { addCollider: true });
  // Central Metro Station beside North track (z = -104 -> station building at z = -120)
  placeExt('marketHall', 6, 0.13, -120, 90, { addCollider: true });
  for (let px = -4; px <= 16; px += 4) placeExt('pave', px, GROUND_Y, -109, 0, { addGround: true, addLand: true });
  placeExt('shelter', 6, 0.18, -110, 0, { addCollider: true, sound: 'hit_metal' });
  // Desert Rail Halt beside West track (x = -248 -> station shelter at x = -241, z = -8)
  for (let pz = -16; pz <= 0; pz += 4) placeExt('pave', -242, GROUND_Y, pz, 0, { addGround: true, addLand: true });
  placeExt('shelter', -241, 0.18, -8, -90, { addCollider: true, sound: 'hit_metal' });

  // Ferris Wheel & Plaza at (-48, -124)
  for (let px = -64; px <= -28; px += 4) {
    for (let pz = -132; pz <= -94; pz += 4) {
      placeExt('plaza', px, GROUND_Y, pz, 0, { addGround: true, addLand: true });
    }
  }
  placeExt('fountain', -32, 0.18, -97, 0, { addCollider: true });
  placeExt('pergola', -50, 0.18, -97, 0, { addCollider: true });
  const ferrisObj = placeExt('ferris', -48, 0.18, -124, 0, { animateRotor: true, addCollider: false });
  if (ferrisObj) {
    const fb = new THREE.Box3().setFromObject(ferrisObj);
    ferrisObj.position.y += 0.18 - fb.min.y;
    const wheelNode = ferrisObj.getObjectByName('wheel');
    if (wheelNode) animatedProps.push({ update(t, dt) { wheelNode.rotation.z += dt * 0.18; } });
    staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-58, 0, -132), new V(-38, 4, -116)), 'hit_metal'));
  }

  // Street lamps & trees along extended avenues
  for (const z of [-74, -98, -116]) {
    placeExt('lamp', -18, 0.13, z, 90, { addCollider: true, sound: 'hit_metal' });
    placeExt('tree', -6, 0.13, z, 0, { addCollider: true, sound: 'hit_tree' });
  }
  for (const x of [-40, -24, 4, 24, 48]) {
    placeExt('lamp', x, 0.13, -82, 0, { addCollider: true, sound: 'hit_metal' });
    placeExt('tree', x + 4, 0.13, -94, 0, { addCollider: true, sound: 'hit_tree' });
  }

  /* East Airport Buildings & Wind Turbines */
  placeExt('shed', 105, 0.13, -24, 90, { addCollider: true });
  placeExt('portOffice', 105, 0.13, -48, 90, { addCollider: true });
  placeExt('petrol', 105, 0.13, -72, 90, { addCollider: true });
  for (const tz of [-72, 72]) {
    const wt = placeExt('turbine', 158, 0.13, tz, -90, { animateRotor: true, addCollider: true, sound: 'hit_metal' });
    if (wt) {
      const rotor = wt.getObjectByName('rotor');
      if (rotor) animatedProps.push({ update(t, dt) { rotor.rotation.z += dt * 1.1; } });
    }
  }

  /* South Suburbs */
  placeExt('terrace', -28, 0.13, 82, 180, { addCollider: true });
  placeExt('house', 10, 0.13, 82, 180, { addCollider: true });
  placeExt('house', 32, 0.13, 82, 180, { addCollider: true });

  /* Level crossing warning signs */
  for (const [sx, sz] of [[-17, -100], [-7, -108], [-17, 100], [-7, 92], [75, -13], [85, -3]]) {
    placeExt('sign', sx, 0.13, sz, 0, { addCollider: true, sound: 'hit_sign' });
  }

  /* Finalize merged extension meshes */
  for (const { key, list } of extGroups.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(list), extMats.get(key));
    mesh.castShadow = !mesh.material.transparent;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  const trackSpline = buildTrackSpline();

  return {
    groundMeshes,
    landMeshes,
    staticColliders,
    dynProps,
    animatedProps,
    waterMesh,
    trackSpline,
    getGroundHeight,
    getLandHeight,
  };
}
