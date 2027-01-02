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
const DYN_RE = /(^|-)(litter-bin|bollard|road-sign-post|traffic-light-pole|contemporary-street-lamp|street-lamp|lamp-post|lamppost|parking-meter|park-bench|recycling-bank-bin|fish-tub-stack|round-hay-bale|tumbleweed|tyre-stack|oil-can-rack|ice-chest|motel-shell-chair|pool-lounger|fruit-stand|creosote-bush|mileage-sign-post|speed-limit-sign|route-shield-sign|reflector-post-run|air-water-post|soda-vending-machine|pay-phone-booth|parked-bicycle|barrel|cone|hydrant)(-|$)/;
const ENTERABLE_RE = /shop|super|market|covered-market|open-machine-shed|petrol-station|pump-island-canopy|tower-skybridge|service-bay-garage|streamline-diner-car|bus-stop-shelter|patio-pergola-pavilion|multi-storey-car-park/;
const OPEN_WALKTHROUGH_RE = /covered-market|open-machine-shed|petrol-station|pump-island-canopy|tower-skybridge|bus-stop-shelter|patio-pergola-pavilion|service-bay-garage|streamline-diner-car|diner-counter|diner-booth|hydraulic-car-lift/;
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
  if (/glass|phone|vending|lamp|lantern/.test(name)) return 'hit_glass';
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

/* Rasterize triangle waist slice (0.35m..1.85m above base) into tight wall/stall OBBs so doorways/arches stay open while walls stay solid */
function addWaistSliceColliders(obj, baseY, staticColliders, cell = 0.85, sound = 'hit_wall') {
  obj.updateMatrixWorld(true);
  const y0 = baseY + 0.35;
  const y1 = baseY + 1.85;
  const occ = new Map();
  const a = new V(), b = new V(), c = new V();

  obj.traverse(o => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const pos = o.geometry.attributes.position;
    const idx = o.geometry.index;
    const count = idx ? idx.count : pos.count;
    const m = o.matrixWorld;
    for (let k = 0; k < count; k += 3) {
      a.fromBufferAttribute(pos, idx ? idx.getX(k) : k).applyMatrix4(m);
      b.fromBufferAttribute(pos, idx ? idx.getX(k + 1) : k + 1).applyMatrix4(m);
      c.fromBufferAttribute(pos, idx ? idx.getX(k + 2) : k + 2).applyMatrix4(m);
      const minY = Math.min(a.y, b.y, c.y);
      const maxY = Math.max(a.y, b.y, c.y);
      if (maxY < y0 || minY > y1) continue;
      const len = Math.max(Math.hypot(b.x - a.x, b.z - a.z), Math.hypot(c.x - a.x, c.z - a.z), Math.hypot(c.x - b.x, c.z - b.z));
      const steps = Math.max(1, Math.min(18, Math.ceil(len / (cell * 0.45))));
      for (let i = 0; i <= steps; i++) {
        for (let j = 0; j <= steps - i; j++) {
          const u = i / steps, v = j / steps, w = 1 - u - v;
          const py = a.y * w + b.y * u + c.y * v;
          if (py < y0 || py > y1) continue;
          const px = a.x * w + b.x * u + c.x * v;
          const pz = a.z * w + b.z * u + c.z * v;
          const gx = Math.floor(px / cell), gz = Math.floor(pz / cell);
          let row = occ.get(gz);
          if (!row) occ.set(gz, (row = new Set()));
          row.add(gx);
        }
      }
    }
  });

  for (const [gz, row] of occ) {
    const xs = [...row].sort((p, q) => p - q);
    let start = xs[0], prev = xs[0];
    for (let i = 1; i <= xs.length; i++) {
      if (i < xs.length && xs[i] === prev + 1) {
        prev = xs[i];
      } else {
        staticColliders.push(createOBBFromBox(new THREE.Box3(
          new V(start * cell, baseY, gz * cell),
          new V((prev + 1) * cell, baseY + 2.4, (gz + 1) * cell)
        ), sound));
        if (i < xs.length) start = prev = xs[i];
      }
    }
  }
}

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

export function createOBBFromBox(box, sound = 'hit_wall', isPier = false, isRailing = false) {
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
    isRailing,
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
  const roofMeshes = [];
  const staticColliders = [];
  const dynProps = [];
  const animatedProps = [];
  const interiors = [];
  const bridges = [];
  const heights = new Map();
  const landHeights = new Map();
  const down = new THREE.Raycaster(new V(), new V(0, -1, 0));

  function probeRay(meshes, x, z) {
    down.ray.origin.set(x, 120, z);
    const hit = down.intersectObjects(meshes, false)[0];
    return hit ? hit.point.y : null;
  }

  function bridgeHeightAt(x, z) {
    for (const br of bridges) {
      if (x >= br.xMin && x <= br.xMax && Math.abs(z - br.zCenter) <= br.halfW) {
        const lx = x - br.cx;
        let y = br.baseY + bridgeRoadYAt(lx, br.span, br.approach, br.approachB, br.clearance);
        if (!br.isRail && Math.abs(z - br.zCenter) >= 3.35) {
          const halfSpan = br.span / 2;
          const xWestRamp = -(halfSpan + br.approach) + Math.min(1.0, br.approach * 0.16);
          const xEastRamp = +(halfSpan + br.approachB) - Math.min(1.0, br.approachB * 0.16);
          let kerb = 0;
          if (lx >= -halfSpan && lx <= halfSpan) kerb = 0.12;
          else if (lx < -halfSpan && lx > xWestRamp) kerb = 0.12 * ((lx - xWestRamp) / (-halfSpan - xWestRamp));
          else if (lx > halfSpan && lx < xEastRamp) kerb = 0.12 * ((xEastRamp - lx) / (xEastRamp - halfSpan));
          y += kerb;
        }
        return y;
      }
    }
    return null;
  }

  function getGroundHeight(x, z, refY = null) {
    // Exact smooth analytical deck height on bridges: eliminates 0.25m stair-stepping and overhead arch ray hits!
    const bh = bridgeHeightAt(x, z);
    let gY;
    if (bh !== null) {
      gY = bh;
    } else {
      const k = Math.round(x * 4) + ',' + Math.round(z * 4);
      gY = heights.get(k);
      if (gY === undefined) {
        let y = probeRay(groundMeshes, x, z);
        // Guard against zero-width tile seams (e.g. z=-4.0 between pavement and road)
        if (y === null || y < 0.14) {
          for (const [ox, oz] of [[0.04, 0.04], [-0.04, -0.04], [0.04, -0.04], [-0.04, 0.04]]) {
            const sy = probeRay(groundMeshes, x + ox, z + oz);
            if (sy !== null && (y === null || sy > y)) y = sy;
          }
        }
        gY = y !== null ? y : WATER_Y - 3;
        heights.set(k, gY);
      }
    }
    // Check building roofs only when player/aircraft is near or above roof elevation (prevents snapping up from street!)
    if (refY !== null && refY > gY + 0.8 && roofMeshes.length) {
      down.ray.origin.set(x, refY + 1.8, z);
      down.far = Math.max(2.5, refY - gY + 2.5);
      const hit = down.intersectObjects(roofMeshes, false)[0];
      down.far = Infinity;
      if (hit && hit.point.y > gY) return hit.point.y;
    }
    return gY;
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
  function addToMergeBatch(obj, { addGround = false, addLand = false, addRoof = false, addCollider = false, sliceCollider = false, colliderSound = 'hit_wall' } = {}) {
    obj.updateMatrixWorld(true);
    const boxObj = new THREE.Box3().setFromObject(obj);
    const autoRoof = addRoof || ((addCollider || sliceCollider) && boxObj.max.y - obj.position.y > 2.6 && !/sign|lamp|tree|buoy|turbine|ferris/.test(colliderSound));
    if (addCollider) {
      const low = computeLowBox(obj, obj.position.y);
      const useBox = low.isEmpty() ? boxObj : low;
      if (useBox.max.y - useBox.min.y > 0.35) {
        staticColliders.push(createOBBFromBox(useBox, colliderSound));
      }
    } else if (sliceCollider) {
      addWaistSliceColliders(obj, obj.position.y, staticColliders, 0.8, colliderSound);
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
      if (autoRoof) {
        const g = new THREE.Mesh(o.geometry, src);
        g.matrixWorld.copy(o.matrixWorld);
        roofMeshes.push(g);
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
  addPad(14, -104, 168, 84, 0.095, 0x7e8e5c);     // North Downtown & Plaza (wide roadside margin)
  addPad(176, 16, 232, 324, 0.095, 0x7c8a5a);    // East Airport, East Horizon Blvd (x=244) & MCP Expansion
  addPad(14, 94, 164, 44, 0.095, 0x849858);       // South Suburbs & Rail corridor
  addPad(96, 134, 324, 108, 0.095, 0x7e8e5c);     // South-East Civic Ring (z=112..152, Hospital, Police, Estates)
  addPad(-34, 134, 72, 68, 0.095, 0x7e8e5c);      // South-West roadside apron linking Pier Road to Civic Ring
  addPad(-56, 20, 24, 212, 0.095, 0x7e7d78);      // West Harbour Quay Apron extended North & South past Ferry Pier
  addPad(16, 53, 128, 70, 0.095, 0x849858);       // Fill the inland city basin without covering the harbour
  addPad(14, -22, 134, 92, 0.095, 0x849858);      // Fill ALL Downtown City terrain holes (z=-68..24)
  // One continuous solid Americana Desert pad (eliminates the water trench between North, South, and West desert!)
  addPad(-210, -4, 152, 260, 0.095, 0xcea070);
  // Concrete taxiway apron connecting Airport Road (116,48) seamlessly onto the runway
  const taxiPad = new THREE.Mesh(new THREE.BoxGeometry(22, 0.08, 32), new THREE.MeshStandardMaterial({ color: 0x4b5056, roughness: 0.9 }));
  taxiPad.position.set(121, 0.125, 48);
  taxiPad.receiveShadow = true;
  taxiPad.updateMatrixWorld(true);
  scene.add(taxiPad);
  groundMeshes.push(taxiPad);
  landMeshes.push(taxiPad);

  /* Airport Runway, Markings & Dedicated Helicopter Pad (128, -24) */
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
  const ahCan = document.createElement('canvas');
  ahCan.width = 256; ahCan.height = 256;
  const ahCtx = ahCan.getContext('2d');
  ahCtx.fillStyle = '#4b5056';
  ahCtx.fillRect(0, 0, 256, 256);
  ahCtx.strokeStyle = '#ffd21f';
  ahCtx.lineWidth = 14;
  ahCtx.beginPath();
  ahCtx.arc(128, 128, 96, 0, Math.PI * 2);
  ahCtx.stroke();
  ahCtx.fillStyle = '#ffd21f';
  ahCtx.fillRect(82, 66, 22, 124);
  ahCtx.fillRect(152, 66, 22, 124);
  ahCtx.fillRect(82, 117, 92, 22);
  const airHeliPad = new THREE.Mesh(new THREE.PlaneGeometry(11, 11), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(ahCan), roughness: 0.9 }));
  airHeliPad.rotation.x = -Math.PI / 2;
  airHeliPad.position.set(126, 0.175, -24);
  scene.add(airHeliPad);

  /* 3. Load Map 1: Original City (kit-generic-world-city-and-8242ad/scene.glb) + Map 2: Americana (kit-roadside-americana-50d40c/scene.glb) */
  async function ingestSceneKit(gltf, offset, skipVehRe, isAmer) {
    if (!gltf) return;
    gltf.scene.position.copy(offset);
    gltf.scene.updateMatrixWorld(true);
    let root = gltf.scene;
    while (root.children.length === 1) root = root.children[0];
    const groups = new Map(), mats = new Map();
    for (const obj of root.children) {
      const name = obj.name.toLowerCase().replace(/_\d+$/, '');
      let skinned = false;
      obj.traverse(o => { if (o.isSkinnedMesh) skinned = true; });
      if (skinned) continue;
      if (skipVehRe.test(name)) {
        if (!(isAmer && name === 'pickup-truck' && obj.position.y > 0.8)) continue;
      }
      // Clear gravel shoulders, roadside hedges/trees obstructing bridge exits & extended city road sides
      if (isAmer && name === 'gravel-shoulder-tile' && obj.position.x > 34 && Math.abs(obj.position.z - 4) < 5) continue;
      if (isAmer && name === 'joshua-tree' && obj.position.x > 38 && Math.abs(obj.position.z - 11.5) < 4) continue;
      // Skip Americana box-trailer blocking Highway (x=-168)
      if (isAmer && name === 'box-trailer' && Math.abs(obj.position.x - 14) < 4 && Math.abs(obj.position.z - (-17.8)) < 4) continue;
      // Skip City objects sitting on extended roads & new residential streets (z=24, x=-36, z=72, z=40)
      if (!isAmer && name === 'open-machine-shed' && Math.abs(obj.position.x - 46.5) < 2 && Math.abs(obj.position.z - 41.5) < 2) continue;
      if (!isAmer && name === 'single-track-lane-tile' && Math.abs(obj.position.x - 36) < 2 && Math.abs(obj.position.z - 42) < 3) continue;
      if (!isAmer && name === 'allotment-plot-tile' && obj.position.z > 19) continue;
      if (!isAmer && name === 'round-hay-bale' && (obj.position.z > 67 || (Math.abs(obj.position.x - (-12)) < 9 && obj.position.z > 62))) continue;
      if (!isAmer && name === 'orchard-fruit-tree' && obj.position.z > 66.5) continue;
      if (!isAmer && name === 'grazing-cow' && (obj.position.z > 66.5 || (obj.position.x > -39 && obj.position.x < -21 && obj.position.z > 22 && obj.position.z < 37))) continue;
      if (!isAmer && name === 'grazing-sheep' && obj.position.x < -31.5 && obj.position.z > 38 && obj.position.z < 55) continue;
      if (!isAmer && name === 'contemporary-street-lamp' && Math.abs(obj.position.x - 32.5) < 1 && obj.position.z > 0 && obj.position.z < 30) continue;
      if (!isAmer && name === 'hedgerow-run' && obj.position.x > 22 && obj.position.x < 30 && Math.abs(obj.position.z - 41.4) < 1.2) continue;
      if (!isAmer && name === 'hedgerow-run' && obj.position.x > -46 && obj.position.x < -29 && obj.position.z > 24 && obj.position.z < 40) continue;
      if (!isAmer && name === 'post-and-rail-fence' && Math.abs(obj.position.x - (-16.3)) < 1 && obj.position.z > 20 && obj.position.z < 28) continue;
      // Replace the City dead-end / overlapping road tiles where extended roads & residential streets join seamlessly
      if (!isAmer && name === 'two-lane-road-tile') {
        const rx = obj.position.x, rz = obj.position.z;
        if ((Math.abs(rx - (-44)) < 1 && Math.abs(rz - (-8)) < 1) ||
            (Math.abs(rx - (-12)) < 1 && Math.abs(rz - (-64)) < 1) ||
            (Math.abs(rx - (-12)) < 1 && Math.abs(rz - 24) < 1) ||
            (Math.abs(rx - (-12)) < 1 && Math.abs(rz - 48) < 1) ||
            (Math.abs(rx - 36) < 1 && Math.abs(rz - 30) < 1) ||
            (Math.abs(rx - 36) < 1 && Math.abs(rz - 36) < 1)) continue;
      }
      // Clear quay-edge hedges along x=-57.4 (z=2, 6, 10) so Waterfront Quay roadside is open after bridge
      if (!isAmer && name === 'hedgerow-run' && obj.position.x < -55 && obj.position.z > -1 && obj.position.z < 12) continue;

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
          flatHalfH: Math.max(0.14, Math.min(0.45, Math.min(size.x, size.z) * 0.35)),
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
      const isOpenWalkthrough = OPEN_WALKTHROUGH_RE.test(name);
      const isRoofable = !isGround && !isThinTree && /building|tower|house|office|block|motel|diner|warehouse|barn|shed|garage|school|supermarket|apartment|covered-market|car-park|port-authority|station|hall|shelter|service|store|shop|hangar|terminal|hotel|museum/.test(name);

      if (!isGround) {
        const worldBox = new THREE.Box3().setFromObject(obj);
        const baseY = worldBox.min.y;
        if (isOpenWalkthrough) {
          addWaistSliceColliders(obj, baseY, staticColliders, 0.8, 'hit_wall');
        } else {
          const low = isEnterable ? computeLowBox(obj, baseY) : worldBox;
          if (!low.isEmpty() && low.max.y > baseY + 0.35 && low.min.y < baseY + 2.2) {
            if (isThinTree) {
              const c = obj.getWorldPosition(new V());
              staticColliders.push(createOBBFromBox(new THREE.Box3(new V(c.x - 0.32, low.min.y, c.z - 0.32), new V(c.x + 0.32, low.max.y, c.z + 0.32)), /tree|cactus|joshua/.test(name) ? 'hit_tree' : 'hit_metal'));
            } else if (/mesa|outcrop/.test(name)) {
              // Tapered desert mesas & outcrops: use tight waist-height slices at ground level so rotated AABB corners never overhang roads!
              addWaistSliceColliders(obj, GROUND_Y, staticColliders, 1.1, 'hit_wall');
            } else if (/building|tower|house|office|block|motel|diner|warehouse|barn|shed|garage|school|supermarket|apartment/.test(name)) {
              staticColliders.push(createOBBFromBox(low, 'hit_wall'));
            } else if (!/water|stream|crop|field|flower|bed/.test(name)) {
              staticColliders.push(createOBBFromBox(low, /fence|wall/.test(name) ? 'hit_wood' : 'hit_wall'));
            }
          }
        }
      }

      const flattenTerrain = name === 'generic-world-city-and-countryside-terrain' || name === 'roadside-americana-terrain';
      obj.traverse(o => {
        if (!o.isMesh || !o.geometry) return;
        const src = Array.isArray(o.material) ? o.material[0] : o.material;
        if (!src || !src.color) return;
        let srcGeo = o.geometry;
        if (flattenTerrain && srcGeo.attributes?.position) {
          const flatGeo = srcGeo.clone();
          const pos = flatGeo.attributes.position;
          const invM = o.matrixWorld.clone().invert();
          const wp = new V();
          let changed = false;
          for (let i = 0; i < pos.count; i++) {
            wp.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            if (wp.y <= 0.095) continue;
            const clamp = !isAmer
              ? (wp.x > -64 && wp.x < 72 && wp.z > -80 && wp.z < 80)
              : ((Math.abs(wp.z - (-8)) < 6.5 && wp.x > -246 && wp.x < -134) ||
                 Math.abs(wp.z - (-88)) < 5.5 || Math.abs(wp.z - (-64)) < 5.5 ||
                 Math.abs(wp.z - 48) < 5.5 || Math.abs(wp.z - 80) < 5.5 ||
                 Math.abs(wp.x - (-232)) < 5.5 || Math.abs(wp.x - (-168)) < 5.5);
            if (clamp) {
              wp.y = 0.095;
              wp.applyMatrix4(invM);
              pos.setXYZ(i, wp.x, wp.y, wp.z);
              changed = true;
            }
          }
          if (changed) {
            pos.needsUpdate = true;
            flatGeo.computeVertexNormals();
            flatGeo.computeBoundingBox();
            flatGeo.computeBoundingSphere();
            srcGeo = flatGeo;
          }
        }
        if (isGround && name !== 'cattle-grid') {
          const gm = new THREE.Mesh(srcGeo, src);
          gm.matrixWorld.copy(o.matrixWorld);
          groundMeshes.push(gm);
          landMeshes.push(gm);
        } else if (isRoofable) {
          const rm = new THREE.Mesh(srcGeo, src);
          rm.matrixWorld.copy(o.matrixWorld);
          roofMeshes.push(rm);
        }
        const key = makeMaterialKey(src);
        if (!mats.has(key)) mats.set(key, src);
        const g = extractFlatGeo(srcGeo, o.matrixWorld);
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
    // Register analytical bridge deck + sidewalk profile across full deck width
    const deckHalfW = isRailBridge ? 3.85 : 4.85;
    bridges.push({
      cx: -100,
      xMin: -138,
      xMax: -62,
      zCenter,
      halfW: deckHalfW,
      isRail: isRailBridge,
      span: 28,
      approach: 24,
      approachB: 24,
      clearance: 3.8,
      baseY: 0.08,
    });
    // Outer iron parapet railings at the true bridge edge (leaves BOTH 1.4m sidewalks 100% open to walk!)
    const railOffsetZ = isRailBridge ? 3.92 : 4.92;
    for (const s of [-1, 1]) {
      staticColliders.push(createOBBFromBox(new THREE.Box3(
        new V(-138, 0, zCenter + s * railOffsetZ - 0.16),
        new V(-62, 5.5, zCenter + s * railOffsetZ + 0.16)
      ), 'hit_metal', false, true));
      // Twin parabolic arch girders sit only over the central river span ([-114..-86]) between road and sidewalk
      const ribZ = isRailBridge ? 2.36 : 3.18;
      staticColliders.push(createOBBFromBox(new THREE.Box3(
        new V(-114.2, 0, zCenter + s * ribZ - 0.22),
        new V(-85.8, 5.5, zCenter + s * ribZ + 0.22)
      ), 'hit_metal', false, true));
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
    // curved-track rail top is 0.30m vs paris-m-tro-track 0.48m -> +0.18m makes rails sit flush!
    c.position.set(x, y + 0.18, z);
    c.rotation.y = ry;
    addToMergeBatch(c, { addGround: true, addCollider: false });
  }
  // North Straight (z = -104, x: -232 .. +64) — exact zero-gap alignment!
  addTrackSegment(48, -208, TRACK_Y, -104, Math.PI / 2);          // [-232, -184]
  addTrackSegment(48, -160, TRACK_Y, -104, Math.PI / 2);          // [-184, -136] (flush under west bridge apron)
  const rampSlope = Math.atan2(3.75, 23);
  addTrackSegment(24, -126, TRACK_Y + 3.75 / 2, -104, Math.PI / 2, -rampSlope);
  addTrackSegment(28, -100, 3.88, -104, Math.PI / 2, 0);
  addTrackSegment(24, -74, TRACK_Y + 3.75 / 2, -104, Math.PI / 2, rampSlope);
  addTrackSegment(48, -38, TRACK_Y, -104, Math.PI / 2);           // [-62, -14]
  addTrackSegment(48, 10, TRACK_Y, -104, Math.PI / 2);            // [-14, 34]
  addTrackSegment(32, 48, TRACK_Y, -104, Math.PI / 2);            // [32, 64] (zero gap!)

  // South Straight (z = +96, x: +64 .. -232) — exact zero-gap alignment!
  addTrackSegment(32, 48, TRACK_Y, 96, -Math.PI / 2);             // [32, 64] (zero gap!)
  addTrackSegment(48, 10, TRACK_Y, 96, -Math.PI / 2);             // [-14, 34]
  addTrackSegment(48, -38, TRACK_Y, 96, -Math.PI / 2);            // [-62, -14]
  addTrackSegment(24, -74, TRACK_Y + 3.75 / 2, 96, -Math.PI / 2, -rampSlope);
  addTrackSegment(28, -100, 3.88, 96, -Math.PI / 2, 0);
  addTrackSegment(24, -126, TRACK_Y + 3.75 / 2, 96, -Math.PI / 2, rampSlope);
  addTrackSegment(48, -160, TRACK_Y, 96, -Math.PI / 2);           // [-184, -136]
  addTrackSegment(48, -208, TRACK_Y, 96, -Math.PI / 2);           // [-232, -184]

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
    // New Polyfork MCP expansion assets (CC BY 4.0)
    ['mcpTower', M + 'mcp/control-tower-c95a65.glb'],
    ['mcpAirFire', M + 'mcp/airport-fire-station-92c6b7.glb'],
    ['mcpCargo', M + 'mcp/cargo-shed-bcb2a8.glb'],
    ['mcpCityFire', M + 'mcp/fire-station-e2b756.glb'],
    ['mcpGoogie', M + 'mcp/los-angeles-googie-coffee-4f2a6e.glb'],
    ['mcpOsaka', M + 'mcp/osaka-corner-cafe-building-405208.glb'],
    ['school', CITY_KIT + 'school-teaching-block.glb'],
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
    if (opts.isDyn) {
      o.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(o);
      const size = box.getSize(new V());
      const center = box.getCenter(new V());
      const pivot = new THREE.Group();
      pivot.position.copy(center);
      pivot.quaternion.copy(o.quaternion);
      o.position.sub(center);
      o.position.applyQuaternion(pivot.quaternion.clone().invert());
      o.quaternion.identity();
      pivot.add(o);
      scene.add(pivot);
      dynProps.push({
        name: key,
        mesh: pivot,
        pos: pivot.position,
        vel: new V(),
        angVel: new V(),
        radius: Math.max(0.28, Math.min(1.4, Math.max(size.x, size.z) * 0.45)),
        halfH: Math.max(0.25, size.y / 2),
        flatHalfH: Math.max(0.14, Math.min(0.45, Math.min(size.x, size.z) * 0.35)),
        mass: Math.max(6, Math.min(90, size.x * size.y * size.z * 28)),
        sound: soundForProp(key),
        homePos: center.clone(),
        homeQuat: pivot.quaternion.clone(),
        hitCool: 0,
      });
      return pivot;
    }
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
  // Connect bridge sidewalks seamlessly to Waterfront Quay pavements on both North & South sides
  for (const px of [-62, -58, -54]) {
    placeExt('pave', px, GROUND_Y, -14, 0, { addGround: true, addLand: true });
    placeExt('pave', px, GROUND_Y, -2, 0, { addGround: true, addLand: true });
  }
  // Connect Americana highway seamlessly from cattle-grid (-152) right into West Bridge approach (-138)
  placeExt('highway', -144, GROUND_Y, -8, 90, { addGround: true, addLand: true });
  placeExt('highway', -139, GROUND_Y, -8, 90, { addGround: true, addLand: true });
  for (const px of [-146, -142, -138]) {
    placeExt('pave', px, GROUND_Y, -14, 0, { addGround: true, addLand: true });
    placeExt('pave', px, GROUND_Y, -2, 0, { addGround: true, addLand: true });
  }
  // North Avenue (x = -12, z = -64..-112) + East-West North Boulevard (z = -88)
  for (const z of [-64, -72, -80, -96, -104, -112]) placeRoad('straight', -12, z, 0);
  // Paved Station Forecourt Turnaround at (-12, -120) so North Avenue ends in a proper plaza loop, not a bare dead end
  for (let px = -20; px <= -4; px += 4) {
    for (let pz = -124; pz <= -116; pz += 4) {
      placeExt('plaza', px, GROUND_Y, pz, 0, { addGround: true, addLand: true });
    }
  }
  placeRoad('crossroads', -12, -88, 0);
  placeRoad('bend', -60, -88, 0);
  for (const x of [-52, -44, -36, -28, -20, -4, 4, 12, 20, 28, 36, 44, 52, 60, 68, 76, 84]) placeRoad('straight', x, -88, 90);
  placeRoad('t-junction', 92, -88, -90);
  // Extended North Blvd & Far-East Horizon Loop (x = 92 -> 196 -> 244)
  for (let x = 100; x <= 236; x += 8) if (x !== 196) placeRoad('straight', x, -88, 90);
  placeRoad('t-junction', 196, -88, -90);
  placeRoad('bend', 244, -88, -90);
  for (let z = -80; z <= 32; z += 8) placeRoad('straight', 196, z, 0);
  placeRoad('crossroads', 196, 40, 0);
  for (let z = 48; z <= 144; z += 8) if (z !== 112) placeRoad('straight', 196, z, 0);
  placeRoad('crossroads', 196, 112, 0);
  placeRoad('t-junction', 196, 152, 90);
  // Far-East Horizon Blvd (x = 244, z = -88..152) + East Cross-Lane (x = 220, z = 40..152)
  for (let z = -80; z <= 144; z += 8) if (z !== 40 && z !== 112) placeRoad('straight', 244, z, 0);
  placeRoad('t-junction', 244, 40, 180);
  placeRoad('t-junction', 244, 112, 180);
  placeRoad('bend', 244, 152, 180);
  for (let x = 204; x <= 236; x += 8) if (x !== 220) placeRoad('straight', x, 40, 90);
  placeRoad('t-junction', 220, 40, -90);
  for (let z = 48; z <= 144; z += 8) if (z !== 112) placeRoad('straight', 220, z, 0);
  placeRoad('crossroads', 220, 112, 0);
  placeRoad('t-junction', 220, 152, 90);
  // East Airport Ave (z = 40, x = 92..196)
  for (let x = 100; x <= 188; x += 8) placeRoad('straight', x, 40, 90);
  // South Avenue extension (x = -12, z = 48..144) + Civic Ring Road (z = 152) + Hospital-Police Blvd (x = 52)
  for (const z of [48, 56, 64, 80, 88, 96, 104, 120, 128, 136, 144]) placeRoad('straight', -12, z, 0);
  placeRoad('t-junction', -12, 24, 180);
  placeRoad('crossroads', -12, 72, 0);
  placeRoad('crossroads', -12, 112, 0);
  placeRoad('bend', -12, 152, 90);
  for (const x of [-20, -28, -36, -44, -52]) placeRoad('straight', x, 112, 90);
  placeRoad('bend', -60, 112, 90);
  // South Boulevard (z = 112, x = -12..244) & South Civic Rear Blvd (z = 152, x = -12..244)
  for (let x = -4; x <= 236; x += 8) if (x !== 52 && x !== 92 && x !== 196 && x !== 220) placeRoad('straight', x, 112, 90);
  placeRoad('t-junction', 52, 112, -90);
  for (const z of [120, 128, 136, 144]) placeRoad('straight', 52, z, 0);
  placeRoad('t-junction', 52, 152, 90);
  for (let x = -4; x <= 236; x += 8) if (x !== 52 && x !== 92 && x !== 196 && x !== 220) placeRoad('straight', x, 152, 90);

  // Neighborhood Streets directly serving residential houses & inner blocks:
  // 1. West Residential Ave (z = 24, x = -60..-12) & Residential Lane (x = -36, z = 24..72)
  placeRoad('t-junction', -60, 24, 0);
  for (const x of [-52, -44, -28, -20]) placeRoad('straight', x, 24, 90);
  placeRoad('t-junction', -36, 24, -90);
  for (const z of [32, 40, 48, 56, 64]) placeRoad('straight', -36, z, 0);
  // 2. South Suburbs Street (z = 72, x = -60..92) passing in front of the 3 South Suburbs houses
  placeRoad('t-junction', -60, 72, 0);
  for (const x of [-52, -44, -28, -20, -4, 4, 12, 20, 28, 36, 44, 52, 60, 68, 76, 84]) placeRoad('straight', x, 72, 90);
  placeRoad('t-junction', -36, 72, 90);
  placeRoad('t-junction', 92, 72, 180);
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
  // Connect the existing east avenue to the airport perimeter north of the farm (zero overlapping tiles!)
  placeRoad('straight', 36, 32, 0);
  placeRoad('bend', 36, 40, 90);
  for (const x of [44, 52, 60, 68, 76, 84]) placeRoad('straight', x, 40, 90);
  placeRoad('crossroads', 92, 40, 0);
  // East Airport Perimeter Road & South Civic Link along x = 92 (z = -80..152)
  for (let z = -80; z <= 32; z += 8) placeRoad('straight', 92, z, 0);
  placeRoad('t-junction', 92, 48, 0);
  for (const x of [100, 108, 116]) placeRoad('straight', x, 48, 90);
  for (let z = 56; z <= 144; z += 8) if (z !== 72 && z !== 112) placeRoad('straight', 92, z, 0);
  placeRoad('crossroads', 92, 112, 0);
  placeRoad('t-junction', 92, 152, 90);
  // Waterfront Quay Road along x = -60 (continuous CLOSED loop from z = -80 all the way to z = 104!)
  for (let z = -80; z <= 104; z += 8) if (z !== -8 && z !== 24 && z !== 72) placeRoad('straight', -60, z, 0);

  // Americana Desert Perimeter Road Loop + Desert North Street (z = -64) + Desert Homes Cross-Street (z = 48)
  for (const z of [32, 40, 56, 64, 72]) placeRoad('straight', -168, z, 0);
  for (const z of [-56, -72, -80]) placeRoad('straight', -168, z, 0);
  placeRoad('t-junction', -232, -64, 0);
  for (const x of [-224, -216, -208, -200, -192, -184, -176]) placeRoad('straight', x, -64, 90);
  placeRoad('t-junction', -168, -64, 180);
  placeRoad('t-junction', -232, 48, 0);
  for (const x of [-224, -216, -208, -200, -192, -184, -176]) placeRoad('straight', x, 48, 90);
  placeRoad('crossroads', -168, 48, 0);
  placeRoad('straight', -160, 48, 90);
  for (const px of [-154, -150]) {
    for (const pz of [46, 50]) placeExt('plaza', px, GROUND_Y, pz, 0, { addGround: true, addLand: true });
  }
  placeRoad('bend', -168, 80, 180);
  placeRoad('bend', -168, -88, -90);
  for (const x of [-176, -184, -192, -200, -208, -216, -224]) {
    placeRoad('straight', x, 80, 90);
    placeRoad('straight', x, -88, 90);
  }
  placeRoad('bend', -232, 80, 90);
  placeRoad('bend', -232, -88, 0);
  for (let z = -80; z <= 72; z += 8) if (z !== 48 && z !== -64) placeRoad('straight', -232, z, 0);

  /* West Harbour Quay Walls, Floating Pontoons, Lighthouse, Warehouses, Cranes, Buoys */
  for (let z = 6; z <= 64; z += 4) placeExt('quay', -63, 0.1, z, -90, { addGround: true, addLand: true, addCollider: false });
  for (let z = -56; z <= -20; z += 4) placeExt('quay', -63, 0.1, z, -90, { addGround: true, addLand: true, addCollider: false });
  // Invisible curb guard along quay edge (placed cleanly at x=-64.8..-63.4 clear of x=-60 asphalt road, leaving gaps at pontoons z=18 and z=36!)
  staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-64.8, 0, -56), new V(-63.4, 2.5, -18)), 'hit_wall', true));
  staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-64.8, 0, 6), new V(-63.4, 2.5, 14)), 'hit_wall', true));
  staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-64.8, 0, 22), new V(-63.4, 2.5, 32)), 'hit_wall', true));
  staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-64.8, 0, 40), new V(-63.4, 2.5, 64)), 'hit_wall', true));

  // Floating Wooden Pontoons extending into water so player can walk to boats
  for (const pz of [18, 36]) {
    placeExt('pontoon', -70, WATER_Y + 0.1, pz, 90, { addGround: true, addLand: true, addCollider: false });
    staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-76, WATER_Y - 1, pz - 1.7), new V(-64, WATER_Y + 2.5, pz + 1.7)), 'hit_wood', true));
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

  // Offshore Breakwater Rock Island & Harbour Lighthouse out in open ocean water (south-west of South Rail Bridge)
  placeExt('breakwater', -124, WATER_Y - 0.25, 148, 0, { addGround: true, addLand: true, addCollider: true });
  placeExt('lighthouse', -124, WATER_Y + 1.55, 148, 0, { addCollider: true });
  staticColliders.push(createOBBFromBox(new THREE.Box3(new V(-128.5, WATER_Y - 1, 142), new V(-119.5, WATER_Y + 14, 154)), 'hit_wall', true));
  placeExt('warehouse', 168, 0.13, -108, 0, { addCollider: true });
  placeExt('portOffice', -45, 0.13, -34, 90, { addCollider: true });
  placeExt('crane', -46, 0.13, 56, 90, { addCollider: true });
  placeExt('container', -47, 0.13, -50, 0, { addCollider: true, sound: 'hit_metal' });
  placeExt('container', -47, 2.72, -50, 0, { addCollider: false });
  placeExt('container', -44, 0.13, -50, 0, { addCollider: true, sound: 'hit_metal' });
  placeExt('fishTub', -53, 0.13, 12, 0, { addCollider: true, sound: 'hit_wood' });
  placeExt('fishTub', -53, 0.13, 120, 90, { addCollider: true, sound: 'hit_wood' });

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
  placeExt('carPark', 142, 0.13, -74, 0, { addCollider: true });
  // Central Metro Station beside North track (z = -104 -> station building at z = -120)
  // Slice-collided walls so players enter strictly through real doorways/arches, never through brick walls!
  placeExt('marketHall', 6, 0.13, -120, 90, { sliceCollider: true });
  for (let px = -4; px <= 16; px += 4) placeExt('pave', px, GROUND_Y, -109, 0, { addGround: true, addLand: true });
  placeExt('shelter', 6, 0.18, -110, 0, { sliceCollider: true, colliderSound: 'hit_metal' });
  // Polyfork MCP City Fire Station beside North Downtown Car Park
  placeExt('mcpCityFire', 34, 0.13, -74, 0, { addCollider: true });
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
    placeExt('lamp', -18, 0.13, z, 90, { isDyn: true });
    placeExt('tree', -6, 0.13, z, 0, { addCollider: true, sound: 'hit_tree' });
  }
  for (const x of [-40, -24, 4, 24, 48]) {
    placeExt('lamp', x, 0.13, -82, 0, { isDyn: true });
    placeExt('tree', x + 4, 0.13, -94, 0, { addCollider: true, sound: 'hit_tree' });
  }

  /* East Airport Buildings, Polyfork MCP Expansion & Wind Turbines */
  placeExt('shed', 110, 0.13, -24, 90, { addCollider: true });
  placeExt('portOffice', 110, 0.13, -48, 90, { addCollider: true });
  placeExt('petrol', 110, 0.13, -72, 90, { sliceCollider: true }); // Walkable canopy, solid building & pumps!
  // Polyfork MCP Airport Expansion (Control Tower, Cargo Shed, Airport Fire Station)
  placeExt('mcpTower', 176, 0.13, -10, -90, { addCollider: true });
  placeExt('mcpAirFire', 178, 0.13, 18, -90, { addCollider: true });
  placeExt('mcpCargo', 178, 0.13, -52, -90, { addCollider: true });
  // Additional Polyfork MCP street expansion buildings along new East Loop & Desert Loop
  placeExt('mcpOsaka', 164, 0.13, -74, 0, { addCollider: true });
  placeExt('school', 216, 0.13, -12, -90, { addCollider: true });
  for (const px of [200, 204, 208]) {
    for (const pz of [-14, -10]) placeExt('pave', px, GROUND_Y, pz, 0, { addGround: true, addLand: true });
  }
  placeExt('mcpGoogie', -192, 0.13, 36, 0, { addCollider: true });
  for (const tz of [-72, 72]) {
    const wt = placeExt('turbine', 158, 0.13, tz, -90, { animateRotor: true, addCollider: true, sound: 'hit_metal' });
    if (wt) {
      const rotor = wt.getObjectByName('rotor');
      if (rotor) animatedProps.push({ update(t, dt) { rotor.rotation.z += dt * 1.1; } });
    }
  }

  /* Enterable Open-Door Building Interiors (real walls, doorway opening, floor, ceiling, warm light & furniture!) */
  function addEnterableInterior({ name, cx, cz, w, d, h = 4.2, doorSide = 'south', doorW = 3.2, wallColor = 0xe8e2d5, floorColor = 0x6f685f, accentColor = 0x2e6f95 }) {
    const g = new THREE.Group();
    const y0 = GROUND_Y + 0.02;
    const t = 0.28;
    const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.85, metalness: 0.02 });
    const floorMat = new THREE.MeshStandardMaterial({ color: floorColor, roughness: 0.78 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x3b444c, roughness: 0.8 });
    const accentMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.55 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffd25a });

    const box = (bx, by, bz, sx, sy, sz, mat, coll = false, snd = 'hit_wall') => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      m.position.set(bx, by, bz);
      m.castShadow = m.receiveShadow = true;
      m.updateMatrixWorld(true);
      g.add(m);
      if (coll) {
        staticColliders.push(createOBBFromBox(new THREE.Box3(
          new V(bx - sx / 2, by - sy / 2, bz - sz / 2),
          new V(bx + sx / 2, by + sy / 2, bz + sz / 2)
        ), snd));
      }
      return m;
    };

    // Floor & roof (roof registered for helicopter landing & rooftop viewing)
    const floor = box(cx, y0 + 0.04, cz, w, 0.08, d, floorMat, false);
    groundMeshes.push(floor);
    landMeshes.push(floor);
    const roof = box(cx, y0 + h + 0.14, cz, w + 0.6, 0.28, d + 0.6, roofMat, false);
    g.updateMatrixWorld(true);
    roofMeshes.push(roof);

    // Build 4 walls, leaving a wide walkable doorway on `doorSide`
    const hw = w / 2, hd = d / 2, midY = y0 + h / 2;
    const addSplitWall = (horizontal, fixedCoord, spanLen) => {
      const segLen = Math.max(0.5, (spanLen - doorW) / 2);
      if (horizontal) {
        box(cx - doorW / 2 - segLen / 2, midY, fixedCoord, segLen, h, t, wallMat, true);
        box(cx + doorW / 2 + segLen / 2, midY, fixedCoord, segLen, h, t, wallMat, true);
        // Header lintel above doorway + glowing welcome threshold strip
        box(cx, y0 + h - 0.55, fixedCoord, doorW, 1.1, t, accentMat, false);
        box(cx, y0 + 0.09, fixedCoord, doorW - 0.1, 0.03, 0.5, glowMat, false);
      } else {
        box(fixedCoord, midY, cz - doorW / 2 - segLen / 2, t, h, segLen, wallMat, true);
        box(fixedCoord, midY, cz + doorW / 2 + segLen / 2, t, h, segLen, wallMat, true);
        box(fixedCoord, y0 + h - 0.55, cz, t, 1.1, doorW, accentMat, false);
        box(fixedCoord, y0 + 0.09, cz, 0.5, 0.03, doorW - 0.1, glowMat, false);
      }
    };

    if (doorSide === 'south') addSplitWall(true, cz + hd, w);
    else box(cx, midY, cz + hd, w, h, t, wallMat, true);
    if (doorSide === 'north') addSplitWall(true, cz - hd, w);
    else box(cx, midY, cz - hd, w, h, t, wallMat, true);
    if (doorSide === 'east') addSplitWall(false, cx + hw, d);
    else box(cx + hw, midY, cz, t, h, d, wallMat, true);
    if (doorSide === 'west') addSplitWall(false, cx - hw, d);
    else box(cx - hw, midY, cz, t, h, d, wallMat, true);

    // Simple interior counter/table furnishing so going inside feels alive
    box(cx, y0 + 0.55, cz - (doorSide === 'north' ? -hd + 1.8 : hd - 1.8), Math.min(4.2, w * 0.55), 0.95, 0.9, accentMat, true, 'hit_wood');
    // Warm interior ceiling lamp
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.12, 0.5), new THREE.MeshBasicMaterial({ color: 0xfff2c2 }));
    lamp.position.set(cx, y0 + h - 0.08, cz);
    g.add(lamp);
    const pLight = new THREE.PointLight(0xffe4aa, 2.2, Math.max(w, d) * 1.4, 1.6);
    pLight.position.set(cx, y0 + h - 0.5, cz);
    g.add(pLight);

    scene.add(g);
    interiors.push({ name, minX: cx - hw, maxX: cx + hw, minZ: cz - hd, maxZ: cz + hd });
  }

  // 1. Downtown Corner Café (open lot on North Blvd, clear of all buildings!)
  addEnterableInterior({ name: 'Downtown Café (Inside)', cx: 14, cz: -74, w: 10, d: 8, h: 4.0, doorSide: 'north', doorW: 3.0, wallColor: 0xf1e6d2, floorColor: 0x7b634b, accentColor: 0xb85a3a });
  // 2. Harbour Boathouse Office (South Ferry Quay apron, clear of z=24 residential road)
  addEnterableInterior({ name: 'Harbour Boathouse (Inside)', cx: -48, cz: 126, w: 8, d: 9, h: 4.2, doorSide: 'west', doorW: 3.2, wallColor: 0xdce4ea, floorColor: 0x625a4f, accentColor: 0x2c6d92 });
  // 3. Airport Terminal Lounge (walk in from Airport Apron!)
  addEnterableInterior({ name: 'Airport Terminal Lounge (Inside)', cx: 108, cz: 16, w: 10, d: 12, h: 4.6, doorSide: 'east', doorW: 3.8, wallColor: 0xe9eef2, floorColor: 0x5c6873, accentColor: 0x255b8a });
  // 4. Register Americana existing open interiors so HUD recognizes them
  interiors.push({ name: 'Route 66 Diner (Inside)', minX: -192, maxX: -181, minZ: -35, maxZ: -21 });
  interiors.push({ name: 'Service Bay Garage (Inside)', minX: -196, maxX: -187, minZ: 11, maxZ: 21 });
  interiors.push({ name: 'Covered Market Hall (Inside)', minX: -12, maxX: 12, minZ: 4, maxZ: 20 });
  interiors.push({ name: 'Central Train Station (Inside)', minX: -6, maxX: 18, minZ: -128, maxZ: -112 });

  // 5. Custom Low-Poly City Hospital (South Blvd, x=30, z=130, facing North toward road z=112)
  // Solid exterior hospital matching the reference: mint-teal walls, cobalt blue trim, white quoin corners,
  // projecting HOSPITAL canopy porch with steps + side ramps, Red Cross medallion, red H helipad,
  // 4 rooftop AC/HVAC units on left wing, and striped antenna mast on right wing.
  function buildHospital(cx, cz) {
    const hs = new THREE.Group();
    hs.position.set(cx, GROUND_Y, cz);
    hs.rotation.y = Math.PI;
    hs.updateMatrixWorld(true);
    scene.add(hs);

    const wallM = new THREE.MeshStandardMaterial({ color: 0xa6c2c5, roughness: 0.88 });
    const blueM = new THREE.MeshStandardMaterial({ color: 0x1e56a6, roughness: 0.65 });
    const whiteM = new THREE.MeshStandardMaterial({ color: 0xf1f3f6, roughness: 0.72 });
    const roofM = new THREE.MeshStandardMaterial({ color: 0xc2c8d2, roughness: 0.9 });
    const glassM = new THREE.MeshStandardMaterial({ color: 0x3b4958, roughness: 0.25, metalness: 0.25 });
    const stepM = new THREE.MeshStandardMaterial({ color: 0x9aa2ad, roughness: 0.9 });
    const grassM = new THREE.MeshStandardMaterial({ color: 0x459a38, roughness: 0.9 });
    const curbM = new THREE.MeshStandardMaterial({ color: 0x9c3d35, roughness: 0.85 });
    const leafM = new THREE.MeshStandardMaterial({ color: 0x52ab44, roughness: 0.85, flatShading: true });
    const trunkM = new THREE.MeshStandardMaterial({ color: 0x6f4f37, roughness: 0.9 });
    const redM = new THREE.MeshStandardMaterial({ color: 0xc83228, roughness: 0.68 });
    const darkM = new THREE.MeshStandardMaterial({ color: 0x2e343c, roughness: 0.8 });

    const part = (lx, ly, lz, sx, sy, sz, mat, coll = false, snd = 'hit_wall') => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      m.position.set(lx, ly, lz);
      m.castShadow = m.receiveShadow = true;
      hs.add(m);
      if (coll) {
        const wx = cx - lx, wz = cz - lz, wy = GROUND_Y + ly;
        staticColliders.push(createOBBFromBox(new THREE.Box3(
          new V(wx - sx / 2, wy - sy / 2, wz - sz / 2),
          new V(wx + sx / 2, wy + sy / 2, wz + sz / 2)
        ), snd));
      }
      return m;
    };

    // Solid building volumes (no interior)
    part(0, 4.4, 0.2, 10.4, 8.8, 10.0, wallM, true);       // Center block
    part(-8.8, 3.6, -0.5, 7.2, 7.2, 9.6, wallM, true);    // Left wing
    part(8.8, 3.6, -0.5, 7.2, 7.2, 9.6, wallM, true);     // Right wing
    // Blue base plinths
    part(0, 0.45, 0.2, 10.5, 0.9, 10.1, blueM, false);
    part(-8.8, 0.45, -0.5, 7.3, 0.9, 9.7, blueM, false);
    part(8.8, 0.45, -0.5, 7.3, 0.9, 9.7, blueM, false);

    // Roofs & blue/white striped parapet cornices (register top deck slabs + helipad in roofMeshes for flush landing & walking!)
    const centerRoof = part(0, 8.85, 0.6, 10.4, 0.32, 11.2, roofM, false);
    const leftRoof = part(-8.8, 7.22, -0.5, 7.2, 0.28, 9.6, roofM, false);
    const rightRoof = part(8.8, 7.22, -0.5, 7.2, 0.28, 9.6, roofM, false);
    hs.updateMatrixWorld(true);
    roofMeshes.push(centerRoof, leftRoof, rightRoof);
    for (const [bx, by, bz, bw, bd] of [
      [0, 9.08, 0.6, 10.6, 11.4],
      [-8.8, 7.42, -0.5, 7.4, 9.8],
      [8.8, 7.42, -0.5, 7.4, 9.8],
    ]) {
      const topSlab = part(bx, by, bz, bw, 0.18, bd, blueM, false);
      hs.updateMatrixWorld(true);
      roofMeshes.push(topSlab);
      part(bx, by - 0.24, bz, bw + 0.05, 0.10, bd + 0.05, whiteM, false);
      part(bx, by - 0.40, bz, bw + 0.05, 0.12, bd + 0.05, blueM, false);
    }

    // Front Porch Base, Steps & Sloped Side Ramps + Projecting HOSPITAL Canopy
    for (let s = 0; s < 4; s++) {
      const step = part(0, 0.06 + s * 0.11, 8.15 - s * 0.30, 7.2, 0.11, 0.36, stepM, false);
      hs.updateMatrixWorld(true);
      groundMeshes.push(step);
      landMeshes.push(step);
    }
    const porchDeck = part(0, 0.22, 6.25, 9.2, 0.44, 2.2, stepM, false);
    hs.updateMatrixWorld(true);
    groundMeshes.push(porchDeck);
    landMeshes.push(porchDeck);
    // Side wheelchair/ambulance ramps flanking the front steps
    for (const sx of [-4.4, 4.4]) {
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.44, 2.4), stepM);
      ramp.position.set(sx, 0.18, 7.15);
      ramp.rotation.x = 0.18;
      ramp.castShadow = ramp.receiveShadow = true;
      hs.add(ramp);
    }
    // Two front canopy pillars
    for (const px of [-4.25, 4.25]) {
      part(px, 0.45, 7.85, 0.56, 0.9, 0.56, blueM, true);
      part(px, 1.85, 7.85, 0.44, 2.1, 0.44, whiteM, true);
      part(px, 2.95, 7.85, 0.54, 0.28, 0.54, blueM, false);
    }
    // Overhanging Canopy Roof + Striped Blue/White Fascia
    part(0, 3.22, 6.70, 9.6, 0.22, 3.2, roofM, false);
    part(0, 3.45, 6.70, 9.7, 0.16, 3.3, blueM, false);
    part(0, 3.26, 6.70, 9.74, 0.10, 3.34, whiteM, false);
    part(0, 3.12, 6.70, 9.74, 0.12, 3.34, blueM, false);

    // Crisp "HOSPITAL" Red-on-White Sign Plaque on Canopy Front
    const hSignCan = document.createElement('canvas');
    hSignCan.width = 512; hSignCan.height = 128;
    const hsCtx = hSignCan.getContext('2d');
    hsCtx.fillStyle = '#eff2f6';
    hsCtx.fillRect(0, 0, 512, 128);
    hsCtx.fillStyle = '#c82d25';
    hsCtx.font = 'bold 80px system-ui, sans-serif';
    hsCtx.textAlign = 'center';
    hsCtx.textBaseline = 'middle';
    hsCtx.fillText('HOSPITAL', 256, 66);
    const hSignBoard = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 0.86, 0.16),
      [whiteM, whiteM, whiteM, whiteM, new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(hSignCan), roughness: 0.7 }), whiteM]
    );
    hSignBoard.position.set(0, 3.28, 8.38);
    hs.add(hSignBoard);

    // White Quoin Corner Stones along vertical edges
    for (let y = 1.05; y < 7.0; y += 0.52) {
      for (const [qx, qz] of [[-12.35, 4.3], [-12.35, -5.2], [12.35, 4.3], [12.35, -5.2]]) {
        part(qx, y, qz, 0.28, 0.24, 0.28, whiteM, false);
      }
    }
    for (let y = 1.05; y < 8.4; y += 0.52) {
      part(-5.15, y, 5.15, 0.28, 0.24, 0.28, whiteM, false);
      part(5.15, y, 5.15, 0.28, 0.24, 0.28, whiteM, false);
    }

    // Framed Glass Windows helper
    const addWin = (wx, wy, wz, w = 1.35, h = 1.75, side = false) => {
      if (!side) {
        part(wx, wy, wz, w, h, 0.12, blueM, false);
        part(wx, wy, wz + 0.03, w - 0.16, h - 0.16, 0.10, glassM, false);
        part(wx, wy, wz + 0.06, 0.06, h - 0.16, 0.06, whiteM, false);
        part(wx, wy + 0.25, wz + 0.06, w - 0.16, 0.06, 0.06, whiteM, false);
        part(wx, wy - 0.25, wz + 0.06, w - 0.16, 0.06, 0.06, whiteM, false);
      } else {
        part(wx, wy, wz, 0.12, h, w, blueM, false);
        part(wx + Math.sign(wx) * 0.03, wy, wz, 0.10, h - 0.16, w - 0.16, glassM, false);
        part(wx + Math.sign(wx) * 0.06, wy, wz, 0.06, h - 0.16, 0.06, whiteM, false);
        part(wx + Math.sign(wx) * 0.06, wy, wz, 0.06, 0.06, w - 0.16, whiteM, false);
      }
    };
    for (const wx of [-2.75, 2.75]) {
      addWin(wx, 4.75, 5.22, 1.35, 1.7);
      addWin(wx, 6.85, 5.22, 1.35, 1.7);
    }
    for (const wx of [-10.2, -7.2]) {
      addWin(wx, 2.35, 4.32, 1.35, 1.7);
      addWin(wx, 5.15, 4.32, 1.35, 1.7);
    }
    for (const wz of [-2.2, 1.2]) {
      addWin(-12.42, 2.35, wz, 1.6, 1.7, true);
      addWin(-12.42, 5.15, wz, 1.6, 1.7, true);
      addWin(12.42, 2.35, wz, 1.6, 1.7, true);
      addWin(12.42, 5.15, wz, 1.6, 1.7, true);
    }
    for (const wx of [7.2, 10.2]) addWin(wx, 5.15, 4.32, 1.35, 1.7);

    // Closed 3-Bay Glass Front Entrance under Canopy + Closed Right-Wing Double Door
    part(0, 1.65, 5.22, 6.8, 2.35, 0.14, whiteM, false);
    for (const gx of [-2.2, -0.75, 0.75, 2.2]) part(gx, 1.60, 5.25, 1.25, 2.05, 0.10, glassM, false);
    part(8.9, 1.35, 4.32, 2.1, 2.55, 0.14, whiteM, false);
    part(8.42, 1.30, 4.35, 0.78, 2.05, 0.10, glassM, false);
    part(9.38, 1.30, 4.35, 0.78, 2.05, 0.10, glassM, false);
    part(8.9, 0.02, 5.1, 2.0, 0.04, 1.7, stepM, false);

    // White Circular Medallion + Red Cross (+) above Canopy
    const med = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.14, 24), whiteM);
    med.rotation.x = Math.PI / 2;
    med.position.set(0, 5.65, 5.24);
    hs.add(med);
    part(0, 5.65, 5.34, 1.15, 0.36, 0.10, redM, false);
    part(0, 5.65, 5.34, 0.36, 1.15, 0.10, redM, false);

    // Center Roof Red "H" Helipad inside White Circle
    const hpCan = document.createElement('canvas');
    hpCan.width = 256; hpCan.height = 256;
    const hpCtx = hpCan.getContext('2d');
    hpCtx.fillStyle = '#c2c8d2';
    hpCtx.fillRect(0, 0, 256, 256);
    hpCtx.fillStyle = '#f4f6f8';
    hpCtx.beginPath();
    hpCtx.arc(128, 128, 102, 0, Math.PI * 2);
    hpCtx.fill();
    hpCtx.strokeStyle = '#c83228';
    hpCtx.lineWidth = 14;
    hpCtx.beginPath();
    hpCtx.arc(128, 128, 94, 0, Math.PI * 2);
    hpCtx.stroke();
    hpCtx.fillStyle = '#c83228';
    hpCtx.fillRect(82, 66, 22, 124);
    hpCtx.fillRect(152, 66, 22, 124);
    hpCtx.fillRect(82, 117, 92, 22);
    const helipad = new THREE.Mesh(new THREE.PlaneGeometry(8.0, 8.0), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(hpCan), roughness: 0.9 }));
    helipad.rotation.x = -Math.PI / 2;
    helipad.position.set(0, 9.18, 0.6);
    hs.add(helipad);

    // Left Wing Rooftop HVAC / Fan Units (4 units in 2x2 grid)
    for (const [fx, fz] of [[-10.2, -1.8], [-7.4, -1.8], [-10.2, 1.0], [-7.4, 1.0]]) {
      part(fx, 7.55, fz, 2.0, 0.36, 2.0, whiteM, false);
      const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.08, 14), darkM);
      fan.position.set(fx, 7.75, fz);
      hs.add(fan);
    }

    // Right Wing Rooftop Radio Mast (red & white bands + 4 guy wires + blinking red beacon)
    for (let s = 0; s < 6; s++) {
      part(8.8, 7.65 + s * 0.55, -0.5, 0.22, 0.55, 0.22, s % 2 ? whiteM : redM, false);
    }
    const mastTop = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.08, 2.2, 6), whiteM);
    mastTop.position.set(8.8, 11.75, -0.5);
    hs.add(mastTop);
    const wireMat = new THREE.LineBasicMaterial({ color: 0x333840 });
    for (const [gx, gz] of [[6.4, 2.2], [11.2, 2.2], [6.4, -3.2], [11.2, -3.2]]) {
      const wg = new THREE.BufferGeometry().setFromPoints([new V(8.8, 10.6, -0.5), new V(gx, 7.42, gz)]);
      hs.add(new THREE.Line(wg, wireMat));
    }
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3322 }));
    beacon.position.set(8.8, 12.9, -0.5);
    hs.add(beacon);
    animatedProps.push({ update(t) { beacon.visible = Math.sin(t * 7 + 1.5) > -0.2; } });

    // Front Grass Planters with Low-Poly Tree & Bushes
    const addPlanter = (px, pz, pw, pd, tree = false) => {
      part(px, 0.14, pz, pw + 0.3, 0.24, pd + 0.3, curbM, true, 'hit_wall');
      part(px, 0.20, pz, pw, 0.22, pd, grassM, false);
      if (tree) {
        part(px, 1.0, pz, 0.22, 1.6, 0.22, trunkM, false);
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.85, 0), leafM);
        crown.position.set(px, 2.1, pz);
        crown.castShadow = true;
        hs.add(crown);
      } else {
        const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 0), leafM);
        bush.position.set(px, 0.62, pz);
        bush.scale.set(0.9, 1.25, 0.9);
        bush.castShadow = true;
        hs.add(bush);
      }
    };
    addPlanter(-9.8, 5.4, 3.6, 1.4, true);
    addPlanter(6.8, 5.1, 1.4, 1.2, false);
    addPlanter(11.0, 5.1, 1.4, 1.2, false);
  }
  buildHospital(30, 130);

  // Glowing 3D Hospital Heart Pickup in front of City Hospital steps (refills player health bar!)
  const heartGroup = new THREE.Group();
  heartGroup.position.set(30, GROUND_Y + 1.25, 120.8);
  const hShape = new THREE.Shape();
  hShape.moveTo(0, -0.45);
  hShape.bezierCurveTo(0.08, -0.40, 0.56, -0.05, 0.56, 0.28);
  hShape.bezierCurveTo(0.56, 0.55, 0.22, 0.65, 0, 0.36);
  hShape.bezierCurveTo(-0.22, 0.65, -0.56, 0.55, -0.56, 0.28);
  hShape.bezierCurveTo(-0.56, -0.05, -0.08, -0.40, 0, -0.45);
  const hGeo = new THREE.ExtrudeGeometry(hShape, { depth: 0.24, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 2 });
  hGeo.center();
  const heartMat = new THREE.MeshStandardMaterial({
    color: 0xff2850,
    emissive: 0xff1644,
    emissiveIntensity: 0.95,
    roughness: 0.25,
    metalness: 0.15,
  });
  const heartMesh = new THREE.Mesh(hGeo, heartMat);
  heartMesh.castShadow = true;
  const heartRingMat = new THREE.MeshBasicMaterial({ color: 0xff4d75, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  const heartRing = new THREE.Mesh(new THREE.RingGeometry(0.65, 0.88, 24), heartRingMat);
  heartRing.rotation.x = -Math.PI / 2;
  heartRing.position.y = -1.18;
  const heartLight = new THREE.PointLight(0xff3366, 2.8, 10, 1.5);
  heartGroup.add(heartMesh, heartRing, heartLight);
  scene.add(heartGroup);
  const hospitalHeart = {
    group: heartGroup,
    mesh: heartMesh,
    mat: heartMat,
    ringMat: heartRingMat,
    light: heartLight,
    pos: new V(30, GROUND_Y + 1.25, 120.8),
    cool: 0,
  };

  // 6. Custom Low-Poly Police Station (South Blvd, x=76, z=130, facing North toward road z=112)
  // Solid exterior civic building matching the reference: 2-wing layout, white portico columns, POLICE fascia,
  // rooftop Helipad (H), shield+star badges, quoin corners, rooftop striped antenna mast, planters, and closed doors.
  function buildPoliceStation(cx, cz) {
    const ps = new THREE.Group();
    ps.position.set(cx, GROUND_Y, cz);
    ps.rotation.y = Math.PI; // local +Z faces world -Z (North toward South Blvd)
    ps.updateMatrixWorld(true);
    scene.add(ps);

    const wallM = new THREE.MeshStandardMaterial({ color: 0xb4bcc8, roughness: 0.88 });
    const blueM = new THREE.MeshStandardMaterial({ color: 0x26427c, roughness: 0.65 });
    const whiteM = new THREE.MeshStandardMaterial({ color: 0xf1f3f6, roughness: 0.72 });
    const roofM = new THREE.MeshStandardMaterial({ color: 0xc2c8d2, roughness: 0.9 });
    const glassM = new THREE.MeshStandardMaterial({ color: 0x3b4958, roughness: 0.25, metalness: 0.25 });
    const woodM = new THREE.MeshStandardMaterial({ color: 0xa6896e, roughness: 0.75 });
    const stepM = new THREE.MeshStandardMaterial({ color: 0x9aa2ad, roughness: 0.9 });
    const grassM = new THREE.MeshStandardMaterial({ color: 0x459a38, roughness: 0.9 });
    const curbM = new THREE.MeshStandardMaterial({ color: 0x9c3d35, roughness: 0.85 });
    const leafM = new THREE.MeshStandardMaterial({ color: 0x52ab44, roughness: 0.85, flatShading: true });
    const trunkM = new THREE.MeshStandardMaterial({ color: 0x6f4f37, roughness: 0.9 });
    const redM = new THREE.MeshStandardMaterial({ color: 0xc8372b, roughness: 0.7 });

    const part = (lx, ly, lz, sx, sy, sz, mat, coll = false, snd = 'hit_wall') => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      m.position.set(lx, ly, lz);
      m.castShadow = m.receiveShadow = true;
      ps.add(m);
      if (coll) {
        const wx = cx - lx, wz = cz - lz, wy = GROUND_Y + ly;
        staticColliders.push(createOBBFromBox(new THREE.Box3(
          new V(wx - sx / 2, wy - sy / 2, wz - sz / 2),
          new V(wx + sx / 2, wy + sy / 2, wz + sz / 2)
        ), snd));
      }
      return m;
    };

    // Front porch steps (4 treads in front of center columns) + right wing entry pad
    for (let s = 0; s < 4; s++) {
      const step = part(0, 0.06 + s * 0.11, 7.15 - s * 0.34, 10.0, 0.11, 0.42, stepM, false);
      ps.updateMatrixWorld(true);
      groundMeshes.push(step);
      landMeshes.push(step);
    }
    const porchFloor = part(0, 0.24, 5.4, 10.0, 0.48, 1.6, stepM, false);
    ps.updateMatrixWorld(true);
    groundMeshes.push(porchFloor);
    landMeshes.push(porchFloor);
    part(8.9, 0.02, 5.1, 2.0, 0.04, 1.7, stepM, false);

    // Solid building volumes (no interior)
    part(0, 4.4, 0.2, 10.4, 8.8, 10.0, wallM, true);       // Center block
    part(-8.8, 3.6, -0.5, 7.2, 7.2, 9.6, wallM, true);    // Left wing
    part(8.8, 3.6, -0.5, 7.2, 7.2, 9.6, wallM, true);     // Right wing
    // Blue base plinths
    part(0, 0.45, 0.2, 10.5, 0.9, 10.1, blueM, false);
    part(-8.8, 0.45, -0.5, 7.3, 0.9, 9.7, blueM, false);
    part(8.8, 0.45, -0.5, 7.3, 0.9, 9.7, blueM, false);

    // Roofs & blue/white striped parapet cornices (register top deck slabs + helipad in roofMeshes for flush landing & walking!)
    const centerRoof = part(0, 8.85, 0.6, 10.4, 0.32, 11.6, roofM, false);
    const leftRoof = part(-8.8, 7.22, -0.5, 7.2, 0.28, 9.6, roofM, false);
    const rightRoof = part(8.8, 7.22, -0.5, 7.2, 0.28, 9.6, roofM, false);
    ps.updateMatrixWorld(true);
    roofMeshes.push(centerRoof, leftRoof, rightRoof);
    for (const [bx, by, bz, bw, bd] of [
      [0, 9.08, 0.6, 10.6, 11.8],
      [-8.8, 7.42, -0.5, 7.4, 9.8],
      [8.8, 7.42, -0.5, 7.4, 9.8],
    ]) {
      const topSlab = part(bx, by, bz, bw, 0.18, bd, blueM, false);
      ps.updateMatrixWorld(true);
      roofMeshes.push(topSlab);
      part(bx, by - 0.24, bz, bw + 0.05, 0.10, bd + 0.05, whiteM, false);
      part(bx, by - 0.40, bz, bw + 0.05, 0.12, bd + 0.05, blueM, false);
    }

    // Two tall white portico columns at front corners of center block
    for (const sx of [-4.65, 4.65]) {
      part(sx, 0.55, 6.0, 0.72, 0.65, 0.72, blueM, true);
      part(sx, 4.45, 6.0, 0.58, 7.2, 0.58, whiteM, true);
      part(sx, 8.20, 6.0, 0.72, 0.42, 0.72, blueM, false);
    }

    // Blue quoin corner stones along vertical edges
    for (let y = 1.1; y < 7.0; y += 0.52) {
      for (const [qx, qz] of [[-12.35, 4.3], [-12.35, -5.2], [12.35, 4.3], [12.35, -5.2]]) {
        part(qx, y, qz, 0.28, 0.24, 0.28, blueM, false);
      }
    }
    for (let y = 1.1; y < 8.4; y += 0.52) {
      part(-5.15, y, 5.15, 0.28, 0.24, 0.28, blueM, false);
      part(5.15, y, 5.15, 0.28, 0.24, 0.28, blueM, false);
    }

    // Framed glass windows helper
    const addWin = (wx, wy, wz, w = 1.35, h = 1.75, side = false) => {
      if (!side) {
        part(wx, wy, wz, w, h, 0.12, blueM, false);
        part(wx, wy, wz + 0.03, w - 0.16, h - 0.16, 0.10, glassM, false);
        part(wx, wy, wz + 0.06, 0.06, h - 0.16, 0.06, whiteM, false);
        part(wx, wy + 0.25, wz + 0.06, w - 0.16, 0.06, 0.06, whiteM, false);
        part(wx, wy - 0.25, wz + 0.06, w - 0.16, 0.06, 0.06, whiteM, false);
      } else {
        part(wx, wy, wz, 0.12, h, w, blueM, false);
        part(wx + Math.sign(wx) * 0.03, wy, wz, 0.10, h - 0.16, w - 0.16, glassM, false);
        part(wx + Math.sign(wx) * 0.06, wy, wz, 0.06, h - 0.16, 0.06, whiteM, false);
        part(wx + Math.sign(wx) * 0.06, wy, wz, 0.06, 0.06, w - 0.16, whiteM, false);
      }
    };
    // Center windows (2 stacked left & right)
    for (const wx of [-2.75, 2.75]) {
      addWin(wx, 4.15, 5.22, 1.35, 1.7);
      addWin(wx, 6.25, 5.22, 1.35, 1.7);
    }
    // Left wing front & side windows (2x2 grid)
    for (const wx of [-10.2, -7.2]) {
      addWin(wx, 2.35, 4.32, 1.35, 1.7);
      addWin(wx, 5.15, 4.32, 1.35, 1.7);
    }
    for (const wz of [-2.2, 1.2]) {
      addWin(-12.42, 2.35, wz, 1.6, 1.7, true);
      addWin(-12.42, 5.15, wz, 1.6, 1.7, true);
      addWin(12.42, 2.35, wz, 1.6, 1.7, true);
      addWin(12.42, 5.15, wz, 1.6, 1.7, true);
    }
    // Right wing upper front windows
    for (const wx of [7.2, 10.2]) addWin(wx, 5.15, 4.32, 1.35, 1.7);

    // Closed 3-Bay Main Entrance Doors (tan frames + twin glass panels per bay)
    part(0, 3.05, 5.24, 5.9, 0.24, 0.18, woodM, false);
    for (const bx of [-2.05, 0, 2.05]) {
      part(bx, 1.72, 5.22, 1.82, 2.45, 0.14, woodM, false);
      part(bx - 0.42, 1.72, 5.25, 0.68, 2.0, 0.10, glassM, false);
      part(bx + 0.42, 1.72, 5.25, 0.68, 2.0, 0.10, glassM, false);
    }
    // Closed Right-Wing Secondary Door
    part(8.9, 2.65, 4.34, 2.0, 0.22, 0.16, woodM, false);
    part(8.9, 1.32, 4.32, 1.82, 2.45, 0.14, woodM, false);
    part(8.48, 1.32, 4.35, 0.68, 2.0, 0.10, glassM, false);
    part(9.32, 1.32, 4.35, 0.68, 2.0, 0.10, glassM, false);

    // Heraldic Blue Police Shield + White Star Badge helper
    function addBadge(bx, by, bz, scale = 1) {
      const shShape = new THREE.Shape();
      shShape.moveTo(0, 0.72);
      shShape.lineTo(0.62, 0.55);
      shShape.lineTo(0.55, -0.15);
      shShape.lineTo(0, -0.78);
      shShape.lineTo(-0.55, -0.15);
      shShape.lineTo(-0.62, 0.55);
      shShape.closePath();
      const shield = new THREE.Mesh(new THREE.ExtrudeGeometry(shShape, { depth: 0.12, bevelEnabled: false }), blueM);
      shield.position.set(bx, by, bz);
      shield.scale.setScalar(scale);
      ps.add(shield);

      const stShape = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const ang = (i * Math.PI) / 5 + Math.PI / 2;
        const r = i % 2 === 0 ? 0.34 : 0.15;
        if (i === 0) stShape.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
        else stShape.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
      }
      stShape.closePath();
      const star = new THREE.Mesh(new THREE.ExtrudeGeometry(stShape, { depth: 0.05, bevelEnabled: false }), whiteM);
      star.position.set(bx, by - 0.03 * scale, bz + 0.11 * scale);
      star.scale.setScalar(scale);
      ps.add(star);
    }
    addBadge(0, 5.15, 5.22, 1.05);
    addBadge(8.9, 3.45, 4.35, 0.65);

    // Crisp "POLICE" Sign Plaque on Center Parapet
    const pCan = document.createElement('canvas');
    pCan.width = 512; pCan.height = 128;
    const pCtx = pCan.getContext('2d');
    pCtx.fillStyle = '#eff2f6';
    pCtx.fillRect(0, 0, 512, 128);
    pCtx.fillStyle = '#233f78';
    pCtx.font = 'bold 88px system-ui, sans-serif';
    pCtx.textAlign = 'center';
    pCtx.textBaseline = 'middle';
    pCtx.fillText('POLICE', 256, 68);
    const pTex = new THREE.CanvasTexture(pCan);
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.0, 0.18), [whiteM, whiteM, whiteM, whiteM, new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.7 }), whiteM]);
    signBoard.position.set(0, 8.22, 6.22);
    ps.add(signBoard);

    // Rooftop Helipad ("H" inside white circle) on Center Roof
    const hCan = document.createElement('canvas');
    hCan.width = 256; hCan.height = 256;
    const hCtx = hCan.getContext('2d');
    hCtx.fillStyle = '#c2c8d2';
    hCtx.fillRect(0, 0, 256, 256);
    hCtx.strokeStyle = '#f8f9fa';
    hCtx.lineWidth = 14;
    hCtx.beginPath();
    hCtx.arc(128, 128, 96, 0, Math.PI * 2);
    hCtx.stroke();
    hCtx.fillStyle = '#f8f9fa';
    hCtx.fillRect(82, 66, 22, 124);
    hCtx.fillRect(152, 66, 22, 124);
    hCtx.fillRect(82, 117, 92, 22);
    const helipad = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 8.2), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(hCan), roughness: 0.9 }));
    helipad.rotation.x = -Math.PI / 2;
    helipad.position.set(0, 9.18, 0.6);
    ps.add(helipad);

    // Right Wing Rooftop Radio Mast (red & white bands + 4 guy wires + blinking beacon)
    for (let s = 0; s < 6; s++) {
      part(8.8, 7.65 + s * 0.55, -0.5, 0.22, 0.55, 0.22, s % 2 ? whiteM : redM, false);
    }
    const mastTop = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.08, 2.2, 6), whiteM);
    mastTop.position.set(8.8, 11.75, -0.5);
    ps.add(mastTop);
    const wireMat = new THREE.LineBasicMaterial({ color: 0x333840 });
    for (const [gx, gz] of [[6.4, 2.2], [11.2, 2.2], [6.4, -3.2], [11.2, -3.2]]) {
      const wg = new THREE.BufferGeometry().setFromPoints([new V(8.8, 10.6, -0.5), new V(gx, 7.42, gz)]);
      ps.add(new THREE.Line(wg, wireMat));
    }
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshBasicMaterial({ color: 0x2299ff }));
    beacon.position.set(8.8, 12.9, -0.5);
    ps.add(beacon);
    animatedProps.push({ update(t) { beacon.visible = Math.sin(t * 7) > -0.2; } });

    // Front Grass Planters with Low-Poly Tree & Bushes
    const addPlanter = (px, pz, pw, pd, tree = false) => {
      part(px, 0.14, pz, pw + 0.3, 0.24, pd + 0.3, curbM, true, 'hit_wall');
      part(px, 0.20, pz, pw, 0.22, pd, grassM, false);
      if (tree) {
        part(px, 1.0, pz, 0.22, 1.6, 0.22, trunkM, false);
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.85, 0), leafM);
        crown.position.set(px, 2.1, pz);
        crown.castShadow = true;
        ps.add(crown);
      } else {
        const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 0), leafM);
        bush.position.set(px, 0.62, pz);
        bush.scale.set(0.9, 1.25, 0.9);
        bush.castShadow = true;
        ps.add(bush);
      }
    };
    addPlanter(-9.8, 5.4, 3.6, 1.4, true);
    addPlanter(6.8, 5.1, 1.4, 1.2, false);
    addPlanter(11.0, 5.1, 1.4, 1.2, false);
  }
  buildPoliceStation(76, 130);

  // New South-East Civic & Residential District buildings along South Boulevard (z = 112)
  placeExt('terrace', 4, 0.13, 130, 0, { addCollider: true });
  placeExt('aptTower', 116, 0.13, 132, 0, { addCollider: true });
  placeExt('officeBlock', 148, 0.13, 132, 0, { addCollider: true });
  placeExt('house', 176, 0.13, 130, 0, { addCollider: true });
  for (const x of [0, 12, 40, 62, 102, 132, 162]) {
    placeExt('lamp', x, 0.13, 118, 0, { isDyn: true });
    placeExt('tree', x + 5, 0.13, 119, 0, { addCollider: true, sound: 'hit_tree' });
  }
  placeExt('bench', 14, 0.13, 120, 0, { isDyn: true });
  placeExt('bench', 61, 0.13, 120, 0, { isDyn: true });

  // Sidewalk promenade connecting South Blvd (z = 112) to all houses, apartments, Hospital & Police Station
  for (let px = 0; px <= 180; px += 4) placeExt('pave', px, GROUND_Y, 118, 0, { addGround: true, addLand: true });

  /* South Suburbs (front yards linked to z = 72 street + West Residential links to x = -36 street) */
  placeExt('terrace', -28, 0.13, 82, 180, { addCollider: true });
  placeExt('house', 10, 0.13, 82, 180, { addCollider: true });
  placeExt('house', 32, 0.13, 82, 180, { addCollider: true });
  for (const hx of [-28, 10, 32]) placeExt('pave', hx, GROUND_Y, 77, 0, { addGround: true, addLand: true });
  placeExt('pave', -30, GROUND_Y, 44, 0, { addGround: true, addLand: true });
  placeExt('pave', -30, GROUND_Y, 56, 0, { addGround: true, addLand: true });

  /* Expanded Far-East Suburbs & Horizon District (x = 200..240) + South Civic Estates */
  placeExt('mcpOsaka', 214, 0.13, -74, 0, { addCollider: true });
  placeExt('house', 232, 0.13, -74, 0, { addCollider: true });
  placeExt('house', 212, 0.13, 22, 180, { addCollider: true });
  placeExt('terrace', 228, 0.13, 22, 180, { addCollider: true });
  placeExt('house', 208, 0.13, 60, -90, { addCollider: true });
  placeExt('house', 208, 0.13, 86, -90, { addCollider: true });
  placeExt('terrace', 232, 0.13, 60, 90, { addCollider: true });
  placeExt('house', 232, 0.13, 86, 90, { addCollider: true });
  placeExt('terrace', 208, 0.13, 132, -90, { addCollider: true });
  placeExt('house', 232, 0.13, 132, 90, { addCollider: true });
  placeExt('carPark', 172, 0.13, 66, 0, { addCollider: true });
  for (const lz of [-54, 8, 72, 132]) {
    placeExt('lamp', 238, 0.13, lz, 0, { isDyn: true });
    placeExt('tree', 202, 0.13, lz + 4, 0, { addCollider: true, sound: 'hit_tree' });
  }

  /* Fill Americana North & South Desert along z = -64 and z = 48 streets */
  placeExt('house', -214, 0.13, -76, 0, { addCollider: true });
  placeExt('mcpOsaka', -192, 0.13, -75, 0, { addCollider: true });
  placeExt('house', -196, 0.13, 60, 0, { addCollider: true });
  placeExt('terrace', -214, 0.13, 60, 0, { addCollider: true });
  placeExt('shed', -144, 0.13, 58, -90, { addCollider: true });
  placeExt('petrol', -152, 0.13, 34, 90, { addCollider: false });
  for (const lx of [-184, -208, -224]) {
    placeExt('lamp', lx, 0.13, 53, 0, { isDyn: true });
    placeExt('lamp', lx, 0.13, -69, 0, { isDyn: true });
    placeExt('tree', lx + 6, 0.13, 72, 0, { addCollider: true, sound: 'hit_tree' });
  }

  /* Gun Shop (Outdoor Western 2-Story + Open Enterable Interior) after River Bridge at (-180, 62) */
  const gunShops = [];
  function buildGunShop(cx, cz) {
    const gs = new THREE.Group();
    gs.position.set(cx, 0.13, cz);
    scene.add(gs);

    const timberM = new THREE.MeshStandardMaterial({ color: 0xa7a093, roughness: 0.9 });
    const darkSlateM = new THREE.MeshStandardMaterial({ color: 0x35414f, roughness: 0.85 });
    const darkTrimM = new THREE.MeshStandardMaterial({ color: 0x262e38, roughness: 0.8 });
    const deckM = new THREE.MeshStandardMaterial({ color: 0x67625c, roughness: 0.92 });
    const interiorWallM = new THREE.MeshStandardMaterial({ color: 0xe6e3dc, roughness: 0.85 });
    const woodFloorM = new THREE.MeshStandardMaterial({ color: 0x8f6b47, roughness: 0.82 });
    const counterM = new THREE.MeshStandardMaterial({ color: 0xb96a33, roughness: 0.72 });
    const glassM = new THREE.MeshStandardMaterial({ color: 0x88cbe8, roughness: 0.15, metalness: 0.25, transparent: true, opacity: 0.45 });
    const slatGreenM = new THREE.MeshStandardMaterial({ color: 0x7cb342, roughness: 0.75 });
    const crateM = new THREE.MeshStandardMaterial({ color: 0x5c6b4d, roughness: 0.85 });
    const lightPanelM = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d0, emissiveIntensity: 0.95 });

    const part = (lx, ly, lz, sx, sy, sz, mat, collide = false, sound = 'hit_wall', roof = false) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      m.position.set(lx, ly, lz);
      m.castShadow = !mat.transparent;
      m.receiveShadow = true;
      gs.add(m);
      if (collide) {
        staticColliders.push(createOBBFromBox(new THREE.Box3(
          new V(cx + lx - sx / 2, 0.13 + ly - sy / 2, cz + lz - sz / 2),
          new V(cx + lx + sx / 2, 0.13 + ly + sy / 2, cz + lz + sz / 2)
        ), sound, true));
      }
      if (roof) {
        m.updateMatrixWorld(true);
        groundMeshes.push(m);
        landMeshes.push(m);
        roofMeshes.push(m);
      }
      return m;
    };

    // Raised wooden boardwalk deck + front steps facing North (z = 48 street)
    part(0, 0.12, -0.4, 15.2, 0.24, 13.0, deckM, false, 'hit_wood', true);
    part(0, 0.06, -7.15, 4.2, 0.12, 0.7, deckM, false, 'hit_wood', true);
    part(0, 0.26, 0, 12.2, 0.06, 10.2, woodFloorM, false, 'hit_wood', true);

    // Ground-floor outer/inner walls with 2.8m open front doorway at lx=0, lz=-5.0
    part(-3.8, 2.1, -5.0, 4.6, 3.8, 0.35, timberM, true, 'hit_wall');
    part(3.8, 2.1, -5.0, 4.6, 3.8, 0.35, timberM, true, 'hit_wall');
    part(0, 3.45, -5.0, 3.2, 1.1, 0.35, timberM, false); // lintel above doorway
    part(0, 2.1, 5.0, 12.2, 3.8, 0.35, timberM, true, 'hit_wall'); // back wall
    part(-6.0, 2.1, 0, 0.35, 3.8, 10.2, timberM, true, 'hit_wall'); // west wall
    part(6.0, 2.1, 0, 0.35, 3.8, 10.2, timberM, true, 'hit_wall'); // east wall

    // Interior ceiling, glowing light panels & lime-green slatted gun wall
    part(0, 3.92, 0, 11.8, 0.16, 9.8, interiorWallM, false, 'hit_wall', true);
    for (const [lx, lz] of [[-2.8, -1.6], [2.8, -1.6], [-2.8, 2.0], [2.8, 2.0]]) {
      part(lx, 3.82, lz, 1.6, 0.06, 1.2, lightPanelM, false);
    }
    part(0, 2.25, 4.68, 9.6, 2.2, 0.14, slatGreenM, false);
    for (let ry = 1.3; ry <= 3.1; ry += 0.36) {
      part(0, ry, 4.60, 9.6, 0.04, 0.06, darkTrimM, false);
    }
    part(0, 3.55, 4.55, 9.2, 0.08, 0.08, lightPanelM, false);

    // Interior wooden counter, glass display cases & ammo crates
    part(-3.4, 0.85, 1.5, 2.2, 1.0, 1.1, counterM, true, 'hit_wood');
    part(3.4, 0.85, 1.5, 2.2, 1.0, 1.1, counterM, true, 'hit_wood');
    part(0, 0.60, 1.5, 4.4, 0.52, 1.0, counterM, true, 'hit_wood');
    part(0, 1.08, 1.5, 4.3, 0.44, 0.92, glassM, false);
    part(-3.4, 1.52, 1.5, 0.75, 0.32, 0.46, crateM, false);
    part(3.4, 1.52, 1.5, 0.75, 0.32, 0.46, crateM, false);

    // Front & side covered porch awnings + posts matching reference
    const frontAwning = part(0, 3.2, -5.85, 4.4, 0.16, 1.9, darkSlateM, false, 'hit_wood', true);
    frontAwning.rotation.x = 0.22;
    part(-1.9, 1.65, -6.55, 0.18, 2.9, 0.18, darkTrimM, true, 'hit_wood');
    part(1.9, 1.65, -6.55, 0.18, 2.9, 0.18, darkTrimM, true, 'hit_wood');
    const sideAwning = part(6.85, 3.05, 0.2, 1.9, 0.16, 5.4, darkSlateM, false, 'hit_wood', true);
    sideAwning.rotation.z = -0.22;
    part(7.45, 1.55, -2.1, 0.18, 2.8, 0.18, darkTrimM, true, 'hit_wood');
    part(7.45, 1.55, 2.5, 0.18, 2.8, 0.18, darkTrimM, true, 'hit_wood');

    // Second-story rear dark-slate gable wing + balcony railing
    part(0, 5.5, 2.2, 11.4, 3.0, 5.0, darkSlateM, false, 'hit_wall', true);
    part(0, 7.25, 2.2, 11.8, 0.45, 5.4, darkTrimM, false, 'hit_wall', true);
    // Balcony parapet posts along front terrace roof
    part(0, 4.45, -4.75, 11.8, 0.14, 0.14, timberM, false);
    for (let px = -5.6; px <= 5.6; px += 1.4) part(px, 4.2, -4.75, 0.14, 0.55, 0.14, timberM, false);
    part(-5.85, 4.45, -2.2, 0.14, 0.14, 5.0, timberM, false);
    part(5.85, 4.45, -2.2, 0.14, 0.14, 5.0, timberM, false);

    // Bold "GUNS" sign above front entrance
    const sCan = document.createElement('canvas');
    sCan.width = 256; sCan.height = 96;
    const sCtx = sCan.getContext('2d');
    sCtx.fillStyle = '#33291f';
    sCtx.fillRect(0, 0, 256, 96);
    sCtx.strokeStyle = '#d6b47a';
    sCtx.lineWidth = 8;
    sCtx.strokeRect(6, 6, 244, 84);
    sCtx.fillStyle = '#ffd21f';
    sCtx.font = 'bold 58px sans-serif';
    sCtx.textAlign = 'center';
    sCtx.textBaseline = 'middle';
    sCtx.fillText('GUNS', 128, 50);
    const signMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 1.25),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sCan) })
    );
    signMesh.position.set(0, 4.35, -5.22);
    signMesh.rotation.y = Math.PI;
    gs.add(signMesh);

    // Glowing Gun Shop pickup/buy marker in front of the counter
    const ringGeo = new THREE.RingGeometry(0.65, 0.85, 24);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd21f, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.34, 0.1);
    gs.add(ring);
    const pLight = new THREE.PointLight(0xfff0c8, 1.5, 14);
    pLight.position.set(0, 3.2, 0.5);
    gs.add(pLight);
    animatedProps.push({
      update(t) {
        ring.rotation.z = t * 1.4;
        ringMat.opacity = 0.55 + Math.sin(t * 4) * 0.3;
      }
    });

    interiors.push({ name: 'Americana Gun Shop (Inside)', minX: cx - 6.0, maxX: cx + 6.0, minZ: cz - 5.2, maxZ: cz + 5.1 });
    gunShops.push({ name: 'Americana Gun Shop', x: cx, z: cz, counterX: cx, counterZ: cz + 0.1, rackZ: cz + 4.52 });
  }
  buildGunShop(-180, 62);

  /* Level crossing warning signs */
  for (const [sx, sz] of [[-17, -100], [-7, -108], [-17, 100], [-7, 92], [47, 92], [57, 100], [75, -13], [85, -3], [75, 35], [85, 45], [75, 67], [85, 77]]) {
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
    roofMeshes,
    staticColliders,
    dynProps,
    animatedProps,
    interiors,
    bridges,
    hospitalHeart,
    gunShops,
    waterMesh,
    trackSpline,
    getGroundHeight,
    getLandHeight,
  };
}
