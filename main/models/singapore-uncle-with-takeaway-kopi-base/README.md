# Singapore uncle with takeaway kopi

https://polyfork.dev/asset/singapore-uncle-with-takeaway-kopi-base

A parametric low-poly model for three.js. One import, no loader, no textures,
one draw call. `createAsset()` returns a ready `THREE.Group`.

## What is in this folder

| file | what it is |
| --- | --- |
| `index.html` | a complete working page: **double-click it** |
| `singapore-uncle-with-takeaway-kopi-base.mjs` | the model as an ES module, with every option below |
| `singapore-uncle-with-takeaway-kopi-base.glb` | the same model baked, for Unity, Godot, Blender and glTF loaders |
| `LICENSE.txt` | the terms, file by file: which licence each file is under |

## Run it

Double-click `index.html`. It needs an internet connection the first time,
because three.js is pulled from unpkg.com.

It carries its own copy of the model code so that it works from a `file://`
URL, where browsers refuse to load ES modules. If you would rather edit
`singapore-uncle-with-takeaway-kopi-base.mjs` and see the page pick up your changes, serve the folder
and it will import the file instead of the copy:

```
python3 -m http.server     # then open http://localhost:8000
```

## Use it in your own scene

```js
import { createAsset } from './singapore-uncle-with-takeaway-kopi-base.mjs';
scene.add(createAsset());
```

The bare `three` specifiers resolve through any bundler (Vite, webpack, esbuild),
or through an importmap in your page:

```html
<script type="importmap">
{ "imports": { "three": "https://unpkg.com/three@0.180.0/build/three.module.js",
               "three/addons/": "https://unpkg.com/three@0.180.0/examples/jsm/" } }
</script>
```

Prefer the GLB? `new GLTFLoader().load('singapore-uncle-with-takeaway-kopi-base.glb', g => scene.add(g.scene))`.
The module is the smaller and more flexible of the two: it carries the options
below, the GLB is one frozen configuration of them.

## Options

```js
createAsset({
  skin: '#e4b89c',
  blush: '#e7ad96',
  blushSoft: '#e6b39a',
  lip: '#dc9c8a',
  lipUp: '#d08c7c',
  lipLine: '#a8604f',
  nostril: '#945546',
  sclera: '#ece3db',
  iris: '#5a3a2a',
  pupil: '#120c0a',
  lid: '#5a3a30',
  brow: '#5d534e',
  hair: '#a4a19f',
  stripe: '#a8c5d9',
  shirt: '#d6eaee',
  collar: '#abcbde',
  lining: '#86a1b5',
  seam: '#7f9fb5',
  shorts: '#bcaa8c',
  fly: '#9c8763',
  strap: '#826658',
  sole: '#6b5245',
  watchBand: '#55514e',
  watchCase: '#686868',
  watchFace: '#a9aeb2',
  kopi: '#9c7852',
  foam: '#dcc19c',
  plastic: '#e9eff0',
  pleat: '#a98761',
  straw: '#f8dedc',
  height: 1.68,
  build: 0.5,
  headSize: 1,
  shortsLength: 0.5,
  shading: 'low-poly',
  kopiBag: true,
  drinkingStraw: true,
  watch: true,
  grip: 'open',
});
```

| option | type | default | accepts | what it does |
| --- | --- | --- | --- | --- |
| `skin` | color | `'#e4b89c'` | any hex or `THREE.Color` | albedo of the skin zone |
| `blush` | color | `'#e7ad96'` | any hex or `THREE.Color` | albedo of the blush zone |
| `blushSoft` | color | `'#e6b39a'` | any hex or `THREE.Color` | albedo of the blushSoft zone |
| `lip` | color | `'#dc9c8a'` | any hex or `THREE.Color` | albedo of the lip zone |
| `lipUp` | color | `'#d08c7c'` | any hex or `THREE.Color` | albedo of the lipUp zone |
| `lipLine` | color | `'#a8604f'` | any hex or `THREE.Color` | albedo of the lipLine zone |
| `nostril` | color | `'#945546'` | any hex or `THREE.Color` | albedo of the nostril zone |
| `sclera` | color | `'#ece3db'` | any hex or `THREE.Color` | albedo of the sclera zone |
| `iris` | color | `'#5a3a2a'` | any hex or `THREE.Color` | albedo of the iris zone |
| `pupil` | color | `'#120c0a'` | any hex or `THREE.Color` | albedo of the pupil zone |
| `lid` | color | `'#5a3a30'` | any hex or `THREE.Color` | albedo of the lid zone |
| `brow` | color | `'#5d534e'` | any hex or `THREE.Color` | albedo of the brow zone |
| `hair` | color | `'#a4a19f'` | any hex or `THREE.Color` | albedo of the mane, forelock and tail, two rungs off the coat in either direction |
| `stripe` | color | `'#a8c5d9'` | any hex or `THREE.Color` | albedo of the stripe zone |
| `shirt` | color | `'#d6eaee'` | any hex or `THREE.Color` | albedo of the shirt zone |
| `collar` | color | `'#abcbde'` | any hex or `THREE.Color` | albedo of the collar zone |
| `lining` | color | `'#86a1b5'` | any hex or `THREE.Color` | albedo of the lining zone |
| `seam` | color | `'#7f9fb5'` | any hex or `THREE.Color` | albedo of the seam zone |
| `shorts` | color | `'#bcaa8c'` | any hex or `THREE.Color` | albedo of the shorts zone |
| `fly` | color | `'#9c8763'` | any hex or `THREE.Color` | albedo of the fly zone |
| `strap` | color | `'#826658'` | any hex or `THREE.Color` | albedo of the strap zone |
| `sole` | color | `'#6b5245'` | any hex or `THREE.Color` | albedo of the sole zone |
| `watchBand` | color | `'#55514e'` | any hex or `THREE.Color` | albedo of the watchBand zone |
| `watchCase` | color | `'#686868'` | any hex or `THREE.Color` | albedo of the watchCase zone |
| `watchFace` | color | `'#a9aeb2'` | any hex or `THREE.Color` | albedo of the watchFace zone |
| `kopi` | color | `'#9c7852'` | any hex or `THREE.Color` | albedo of the kopi zone |
| `foam` | color | `'#dcc19c'` | any hex or `THREE.Color` | albedo of the foam zone |
| `plastic` | color | `'#e9eff0'` | any hex or `THREE.Color` | albedo of the plastic zone |
| `pleat` | color | `'#a98761'` | any hex or `THREE.Color` | albedo of the pleat zone |
| `straw` | color | `'#f8dedc'` | any hex or `THREE.Color` | albedo of the straw zone |
| `height` | range | `1.68` | `1.5` to `1.88` | standing height to the crown |
| `build` | range | `0.5` | `0` to `1` | girth of the chest, belly and hips; the shirt and shorts follow |
| `headSize` | range | `1` | `0.94` to `1.06` | the head with its hair |
| `shortsLength` | range | `0.5` | `0` to `1` | from the middle of the thigh to the top of the knee |
| `shading` | choice | `'low-poly'` | `'smooth'`, `'low-poly'` | low-poly: every facet shows as a crisp plane; smooth: soft shading across rounded forms (heads, limbs, cloth). The geometry is the same. |
| `kopiBag` | toggle | true | `true`, `false` | the bag of coffee in his left hand; off, that hand is open and the arm moves with the clip |
| `drinkingStraw` | toggle | true | `true`, `false` | the pink straw standing out of the bag |
| `watch` | toggle | true | `true`, `false` | the black watch on his left wrist |
| `grip` | choice | `'open'` | `'open'`, `'right'`, `'left'`, `'both'` | close the free hands into a fist that can hold an item (the left one is always closed on the bag) |

## Specs

4,134 triangles, 2 material, 1.96 × 1.67 × 0.4 m, real-world scale.

Detachable parts (the surface behind stays closed): attach-lefthand.

## Animating this character

It is a **skinned humanoid**: 22 bones, Mixamo names (`Hips`, `Spine`, `Spine1`,
`Spine2`, `Neck`, `Head`, `Left`/`RightShoulder`, `Arm`, `ForeArm`, `Hand`,
`Left`/`RightUpLeg`, `Leg`, `Foot`, `ToeBase`), rigidly bound one bone per vertex
so the flat-shaded facets stay crisp. Rest pose is a T-pose with identity local
rotations, facing +Z, feet at y=0.

The GLB carries 3 clip(s): `gltf.animations`.

## Building this with an AI agent?

Point it at https://polyfork.dev/prompt.txt: the whole catalogue as working
instructions, no key needed to browse. There is an MCP server too, at https://polyfork.dev/mcp.

## License

```
Licence

THE MESH FILES (.glb, .fbx, .usdz, .usda, .obj, .mtl) are yours under
either licence, your choice:

1. CC BY 4.0, https://creativecommons.org/licenses/by/4.0/
   Use, share, modify, re-upload and sell them, commercially too, as long as you
   credit Polyfork and say if you changed them. The credit line:
   Singapore uncle with takeaway kopi by Polyfork (https://polyfork.dev/asset/singapore-uncle-with-takeaway-kopi-base), CC BY 4.0

2. The Polyfork licence, below: no credit needed, but no redistributing the files.

EVERYTHING ELSE here, the ES modules (.mjs) above all, is under the
Polyfork licence only. CC BY does not cover it.

The Polyfork licence

Use these files in personal and commercial projects: games, apps, websites, client
work, products you sell. Modify freely. No attribution required. Do not resell or
redistribute the files themselves as assets, or use them to build or train a
COMMERCIAL 3D asset generator: a model, service or pipeline that produces 3D assets
and that you sell or offer to others. Personal experiments, research and learning
are fine. Breaking these terms can end your licence and your access, without a
refund.

Full terms: https://polyfork.dev/licensing
```
