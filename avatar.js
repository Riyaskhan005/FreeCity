import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export const CHAR_BASES = [
  { id: 'teen', label: 'Teen Streetwear' },
  { id: 'casual', label: 'Casual City Man' },
  { id: 'office', label: 'Office Worker' },
  { id: 'woman', label: 'City Woman' },
  { id: 'elderly', label: 'Senior Gent' },
  { id: 'elderlyWoman', label: 'Elder Lady' },
  { id: 'police', label: 'Police Chief' },
  { id: 'police2', label: 'Patrol Officer' },
  { id: 'uncle', label: 'Singapore Uncle' },
  { id: 'trucker', label: 'Highway Trucker' },
  { id: 'farmWorker', label: 'Ranch Hand' },
];

export const SKIN_PRESETS = {
  original: null,
  fair: '#f0cbb0',
  warm: '#dfa883',
  tan: '#c68652',
  olive: '#b9936c',
  brown: '#8d5524',
  deep: '#563218',
};

export const EYE_PRESETS = {
  natural: null,
  brown: '#4a2810',
  blue: '#1e78d6',
  green: '#2a9952',
  hazel: '#9a7428',
  amber: '#d4861e',
  violet: '#7a42c8',
  red: '#cc2222',
};

export const HAIR_COLORS = {
  original: null,
  black: '#1a1a1d',
  darkbrown: '#3b2416',
  chestnut: '#754122',
  blonde: '#d6b25c',
  ginger: '#b94b22',
  silver: '#cfd4db',
  blue: '#2678d9',
  pink: '#d45a9a',
};

export const CLOTH_COLORS = {
  original: null,
  charcoal: '#2d3138',
  white: '#e6e9ee',
  navy: '#203b6b',
  cobalt: '#2864b8',
  crimson: '#b42c2c',
  forest: '#2b6e49',
  gold: '#cfa028',
  purple: '#6a3ca3',
  khaki: '#b89f72',
  teal: '#227c85',
};

export const CUSTOM_DEFAULTS = {
  name: 'Player',
  face: 'teen',
  skin: 'original',
  eye: 'natural',
  hair: 'teen',
  hairColor: 'original',
  hat: 'teen',
  facial: 'none',
  top: 'teen',
  topColor: 'original',
  bottom: 'teen',
  bottomColor: 'original',
  shoes: 'teen',
};

const TOP_RE = /garment-(hoodie|jacket|coat|blazer|shirt|top|tee|tshirt|cardigan|vest|jersey|undershirt|gilet|drawstrings|lanyard|radio|belt|holster)/i;
const BOTTOM_RE = /garment-(trousers|jeans|shorts)/i;
const SHOES_RE = /garment-(shoes|boots|sandals|socks)/i;
const HAIR_RE = /^garment-hair$/i;
const HAT_RE = /^garment-(hat|cap|helmet)$/i;
const FACIAL_RE = /^garment-(beard|moustache|sunglasses)$/i;
const ALL_SWAP_RE = new RegExp(
  `${TOP_RE.source}|${BOTTOM_RE.source}|${SHOES_RE.source}|${HAIR_RE.source}|${HAT_RE.source}|${FACIAL_RE.source}`,
  'i'
);

const _tmpC = new THREE.Color();
const _targetC = new THREE.Color();
const _baseC = new THREE.Color();
const _hsl = { h: 0, s: 0, l: 0 };

function measureRig(scene) {
  scene.updateMatrixWorld(true);
  // Measure FULL unstripped character (clothes + shoes + head), because on clothed models `body` only holds head/hands!
  const box = new THREE.Box3().setFromObject(scene);
  const headBone = scene.getObjectByName('Head');
  const headPos = new THREE.Vector3();
  if (headBone) headBone.getWorldPosition(headPos);
  else headPos.set(0, box.max.y * 0.88, 0);
  const minY = Math.min(0, box.min.y);
  return { box, height: Math.max(1.0, box.max.y - minY), headPos };
}

function detectAverageSkinRGB(bodyMesh, baseHeight) {
  let avgR = 0, avgG = 0, avgB = 0, skinCount = 0;
  const posAttr = bodyMesh?.geometry?.attributes?.position;
  const colAttr = bodyMesh?.geometry?.attributes?.color;
  if (posAttr && colAttr) {
    // Prefer below-head skin (hands/neck), fallback to bright cheek/jaw face tones
    for (const minY of [0, baseHeight * 0.72]) {
      for (let i = 0; i < colAttr.count; i++) {
        const y = posAttr.getY(i);
        if (minY === 0 ? y < baseHeight * 0.82 : y >= minY) {
          _tmpC.fromBufferAttribute(colAttr, i);
          _tmpC.getHSL(_hsl);
          if (_hsl.l > 0.14 && _hsl.l < 0.85 && _hsl.s > 0.12) {
            avgR += _tmpC.r; avgG += _tmpC.g; avgB += _tmpC.b; skinCount++;
          }
        }
      }
      if (skinCount > 0) break;
    }
  }
  if (skinCount > 0) return new THREE.Color(avgR / skinCount, avgG / skinCount, avgB / skinCount);
  return new THREE.Color(0.76, 0.50, 0.34);
}

/* Recolor vertex-colored low-poly body mesh for skin tone + eye iris without clobbering brows or sclera */
function applyBodyColors(model, eyeKey, skinKey, baseHeight) {
  const eyeHex = EYE_PRESETS[eyeKey];
  const skinHex = SKIN_PRESETS[skinKey];
  const body = model.getObjectByName('body');
  const detectedBase = detectAverageSkinRGB(body, baseHeight);
  if (!eyeHex && !skinHex) return detectedBase;

  if (!body || !body.geometry?.attributes?.color) return skinHex ? new THREE.Color(skinHex) : detectedBase;

  body.geometry = body.geometry.clone();
  const posAttr = body.geometry.attributes.position;
  const colAttr = body.geometry.attributes.color;
  const n = colAttr.count;

  if (skinHex) {
    _baseC.copy(detectedBase);
    _targetC.set(skinHex);
  }

  const eyeC = eyeHex ? new THREE.Color(eyeHex) : null;
  const eyeMinY = baseHeight * 0.865;
  const eyeMaxY = baseHeight * 0.965;

  for (let i = 0; i < n; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    _tmpC.fromBufferAttribute(colAttr, i);
    _tmpC.getHSL(_hsl);

    const inEyeRegion =
      vy > eyeMinY && vy < eyeMaxY &&
      Math.abs(vx) > 0.014 && Math.abs(vx) < 0.056 &&
      vz > 0.095;

    if (eyeC && inEyeRegion && _hsl.l < 0.065) {
      colAttr.setXYZ(i, eyeC.r, eyeC.g, eyeC.b);
      continue;
    }

    if (skinHex) {
      const isEyeWhite = vy > eyeMinY && _hsl.s < 0.15 && _hsl.l > 0.32;
      const isDarkFeature = vy > eyeMinY && _hsl.l < 0.09;
      if (!isEyeWhite && !isDarkFeature) {
        const nr = Math.min(1, _tmpC.r * (_targetC.r / Math.max(0.03, _baseC.r)));
        const ng = Math.min(1, _tmpC.g * (_targetC.g / Math.max(0.03, _baseC.g)));
        const nb = Math.min(1, _tmpC.b * (_targetC.b / Math.max(0.03, _baseC.b)));
        colAttr.setXYZ(i, nr, ng, nb);
      }
    }
  }
  colAttr.needsUpdate = true;
  return skinHex ? _targetC.clone() : detectedBase;
}

/* Fill missing calf/ankle and forearm skin when mixing shorts/cropped trousers/short sleeves onto clothed character bases */
function graftMissingLimbSkin(baseModel, baseBody, baseSkel, baseMetrics, donorGltf, skinColor, prep = null) {
  if (!baseBody || !baseSkel || !donorGltf) return;
  const bPos = baseBody.geometry?.attributes?.position;
  if (!bPos) return;

  let calfVerts = 0, forearmVerts = 0;
  const calfLo = baseMetrics.height * 0.12, calfHi = baseMetrics.height * 0.28;
  for (let i = 0; i < bPos.count; i++) {
    const x = Math.abs(bPos.getX(i)), y = bPos.getY(i);
    if (y > calfLo && y < calfHi) calfVerts++;
    if (x > 0.32 && x < 0.56 && y > baseMetrics.height * 0.62 && y < baseMetrics.height * 0.85) forearmVerts++;
  }
  const needCalves = calfVerts < 12;
  const needForearms = forearmVerts < 12;
  if (!needCalves && !needForearms) return;

  const donorMetrics = measureRig(donorGltf.scene);
  const donorBody = donorGltf.scene.getObjectByName('body');
  if (!donorBody?.geometry?.attributes?.position) return;

  const nonIdx = donorBody.geometry.index ? donorBody.geometry.toNonIndexed() : donorBody.geometry.clone();
  const posAttr = nonIdx.attributes.position;
  const triCount = Math.floor(posAttr.count / 3);
  const keepIndices = [];
  const dH = donorMetrics.height;
  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3, i1 = t * 3 + 1, i2 = t * 3 + 2;
    const avgY = (posAttr.getY(i0) + posAttr.getY(i1) + posAttr.getY(i2)) / 3;
    const avgX = Math.abs((posAttr.getX(i0) + posAttr.getX(i1) + posAttr.getX(i2)) / 3);
    const isCalf = needCalves && avgY < dH * 0.36;
    const isForearm = needForearms && avgY > dH * 0.64 && avgY < dH * 0.86 && avgX > 0.28 && avgX < 0.62;
    if (isCalf || isForearm) keepIndices.push(i0, i1, i2);
  }
  if (!keepIndices.length) return;

  const limbGeo = new THREE.BufferGeometry();
  for (const attrName of ['position', 'normal', 'color', 'skinIndex', 'skinWeight']) {
    const srcAttr = nonIdx.attributes[attrName];
    if (!srcAttr) continue;
    const itemSize = srcAttr.itemSize;
    const ArrType = srcAttr.array.constructor;
    const out = new ArrType(keepIndices.length * itemSize);
    for (let k = 0; k < keepIndices.length; k++) {
      const si = keepIndices[k] * itemSize;
      for (let c = 0; c < itemSize; c++) out[k * itemSize + c] = srcAttr.array[si + c];
    }
    limbGeo.setAttribute(attrName, new THREE.BufferAttribute(out, itemSize, srcAttr.normalized));
  }

  const ratio = baseMetrics.height / dH;
  if (Math.abs(ratio - 1) > 0.001) limbGeo.scale(ratio, ratio, ratio);

  // Recolor grafted skin cleanly to match base face/hands skin tone
  if (skinColor && limbGeo.attributes.color) {
    const cAttr = limbGeo.attributes.color;
    const dSkin = detectAverageSkinRGB(donorBody, dH);
    for (let i = 0; i < cAttr.count; i++) {
      cAttr.setXYZ(
        i,
        Math.min(1, cAttr.getX(i) * (skinColor.r / Math.max(0.03, dSkin.r))),
        Math.min(1, cAttr.getY(i) * (skinColor.g / Math.max(0.03, dSkin.g))),
        Math.min(1, cAttr.getZ(i) * (skinColor.b / Math.max(0.03, dSkin.b)))
      );
    }
    cAttr.needsUpdate = true;
  }

  const limbMesh = new THREE.SkinnedMesh(limbGeo, donorBody.material);
  limbMesh.name = 'body-limbs';
  limbMesh.castShadow = limbMesh.receiveShadow = true;
  limbMesh.frustumCulled = false;
  if (prep) prep(limbMesh);
  baseModel.add(limbMesh);
  limbMesh.bind(baseSkel, new THREE.Matrix4());
}

function tintGarmentMesh(mesh, hex) {
  if (!hex || !mesh) return;
  const target = new THREE.Color(hex);
  if (mesh.geometry?.attributes?.color) {
    mesh.geometry = mesh.geometry.clone();
    const colAttr = mesh.geometry.attributes.color;
    let sumL = 0;
    for (let i = 0; i < colAttr.count; i++) {
      _tmpC.fromBufferAttribute(colAttr, i);
      _tmpC.getHSL(_hsl);
      sumL += _hsl.l;
    }
    const avgL = Math.max(0.18, sumL / Math.max(1, colAttr.count));
    for (let i = 0; i < colAttr.count; i++) {
      _tmpC.fromBufferAttribute(colAttr, i);
      _tmpC.getHSL(_hsl);
      const shade = THREE.MathUtils.clamp(0.55 + (_hsl.l / avgL) * 0.45, 0.35, 1.35);
      colAttr.setXYZ(i, Math.min(1, target.r * shade), Math.min(1, target.g * shade), Math.min(1, target.b * shade));
    }
    colAttr.needsUpdate = true;
  } else if (mesh.material) {
    mesh.material = mesh.material.clone();
    mesh.material.color.copy(target);
  }
}

/* Transfer matching SkinnedMesh parts from donorGLTF onto baseModel's shared 22-bone Skeleton */
function graftParts(baseModel, baseSkeleton, baseMetrics, donorGltf, matchRe, { isHeadPart = false, tintHex = null, prep = null } = {}) {
  if (!donorGltf) return;
  // Measure donor BEFORE cloning/filtering so donorMetrics.height uses the donor's full outfit + shoes height
  const donorMetrics = measureRig(donorGltf.scene);
  const donorScene = cloneSkinned(donorGltf.scene);
  const scaleRatio = baseMetrics.height / donorMetrics.height;
  const headDelta = isHeadPart
    ? new THREE.Vector3(
        baseMetrics.headPos.x - donorMetrics.headPos.x * scaleRatio,
        baseMetrics.headPos.y - donorMetrics.headPos.y * scaleRatio,
        baseMetrics.headPos.z - donorMetrics.headPos.z * scaleRatio
      )
    : null;

  const picked = [];
  donorScene.traverse(o => {
    if (o.isMesh && matchRe.test(o.name || '')) picked.push(o);
  });

  for (const src of picked) {
    const cloned = src.isSkinnedMesh
      ? new THREE.SkinnedMesh(src.geometry.clone(), src.material)
      : new THREE.Mesh(src.geometry.clone(), src.material);
    cloned.name = src.name;
    cloned.castShadow = cloned.receiveShadow = true;
    cloned.frustumCulled = false;

    if (Math.abs(scaleRatio - 1) > 0.001) cloned.geometry.scale(scaleRatio, scaleRatio, scaleRatio);
    if (headDelta) cloned.geometry.translate(headDelta.x, headDelta.y, headDelta.z);
    if (tintHex) tintGarmentMesh(cloned, tintHex);
    if (prep) prep(cloned);

    baseModel.add(cloned);
    if (cloned.isSkinnedMesh) cloned.bind(baseSkeleton, new THREE.Matrix4());
  }
}

export function buildCustomizedModel(charBank, profile = CUSTOM_DEFAULTS, prep = null) {
  const p = { ...CUSTOM_DEFAULTS, ...profile };
  const baseGltf = charBank[p.face] || charBank.teen || Object.values(charBank).find(Boolean);
  if (!baseGltf) return null;

  // Measure full unstripped base character height BEFORE removing garments
  const baseMetrics = measureRig(baseGltf.scene);
  const model = cloneSkinned(baseGltf.scene);
  model.updateMatrixWorld(true);

  // Locate shared 22-bone skeleton from base body mesh
  const baseBody = model.getObjectByName('body');
  const baseSkel = baseBody?.skeleton || null;

  // Strip base character's existing swappable garments (keep body + bones)
  const toRemove = [];
  model.traverse(o => {
    if (o.isMesh && ALL_SWAP_RE.test(o.name || '')) toRemove.push(o);
  });
  for (const rem of toRemove) rem.removeFromParent();

  const skinColor = applyBodyColors(model, p.eye, p.skin, baseMetrics.height);

  if (baseSkel) {
    graftMissingLimbSkin(model, baseBody, baseSkel, baseMetrics, charBank.uncle, skinColor, prep);
    // 1. Hair (any donor) + Hair Color
    if (p.hair && p.hair !== 'none') {
      graftParts(model, baseSkel, baseMetrics, charBank[p.hair], HAIR_RE, {
        isHeadPart: true,
        tintHex: HAIR_COLORS[p.hairColor] || null,
        prep,
      });
    }
    // 2. Hat / Cap / Helmet
    if (p.hat && p.hat !== 'none') {
      graftParts(model, baseSkel, baseMetrics, charBank[p.hat], HAT_RE, {
        isHeadPart: true,
        prep,
      });
    }
    // 3. Facial hair & Sunglasses (from trucker / farmWorker GLBs)
    if (p.facial && p.facial !== 'none') {
      if (p.facial === 'sunglasses' || p.facial === 'moustache_shades' || p.facial === 'beard_shades') {
        graftParts(model, baseSkel, baseMetrics, charBank.trucker, /^garment-sunglasses$/i, { isHeadPart: true, prep });
      }
      if (p.facial === 'moustache' || p.facial === 'moustache_shades') {
        graftParts(model, baseSkel, baseMetrics, charBank.trucker, /^garment-moustache$/i, {
          isHeadPart: true,
          tintHex: HAIR_COLORS[p.hairColor] || null,
          prep,
        });
      }
      if (p.facial === 'beard' || p.facial === 'beard_shades') {
        graftParts(model, baseSkel, baseMetrics, charBank.farmWorker, /^garment-beard$/i, {
          isHeadPart: true,
          tintHex: HAIR_COLORS[p.hairColor] || null,
          prep,
        });
      }
    }
    // 4. Dress / Outfit: Mix Top, Bottom, and Shoes independently across ALL character models!
    if (p.top && p.top !== 'none') {
      graftParts(model, baseSkel, baseMetrics, charBank[p.top], TOP_RE, {
        isHeadPart: false,
        tintHex: CLOTH_COLORS[p.topColor] || null,
        prep,
      });
    }
    if (p.bottom && p.bottom !== 'none') {
      graftParts(model, baseSkel, baseMetrics, charBank[p.bottom], BOTTOM_RE, {
        isHeadPart: false,
        tintHex: CLOTH_COLORS[p.bottomColor] || null,
        prep,
      });
    }
    if (p.shoes && p.shoes !== 'none') {
      graftParts(model, baseSkel, baseMetrics, charBank[p.shoes], SHOES_RE, {
        isHeadPart: false,
        prep,
      });
    }
  }

  model.scale.multiplyScalar(1.7 / baseMetrics.height);
  return { model, sourceGltf: baseGltf };
}

/* Crisp Canvas-Sprite Floating Overhead Nameplate */
export function makeNameplateSprite(name = 'Player', accent = '#ffd21f') {
  const can = document.createElement('canvas');
  can.width = 320;
  can.height = 72;
  const ctx = can.getContext('2d');
  ctx.clearRect(0, 0, 320, 72);
  ctx.fillStyle = 'rgba(12, 28, 44, 0.82)';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(12, 12, 296, 48, 20);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(name || 'Player').slice(0, 18), 160, 37);
  const tex = new THREE.CanvasTexture(can);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(1.9, 0.43, 1);
  sp.position.set(0, 2.08, 0);
  sp.userData.updateLabel = (newName, newAccent = accent) => {
    ctx.clearRect(0, 0, 320, 72);
    ctx.fillStyle = 'rgba(12, 28, 44, 0.82)';
    ctx.strokeStyle = newAccent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(12, 12, 296, 48, 20);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText(String(newName || 'Player').slice(0, 18), 160, 37);
    tex.needsUpdate = true;
  };
  return sp;
}
