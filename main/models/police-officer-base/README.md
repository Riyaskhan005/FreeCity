# Police officer

https://polyfork.dev/asset/police-officer-base

A parametric low-poly model for three.js. One import, no loader, no textures,
one draw call. `createAsset()` returns a ready `THREE.Group`.

## What is in this folder

| file | what it is |
| --- | --- |
| `index.html` | a complete working page: **double-click it** |
| `police-officer-base.mjs` | the model as an ES module, with every option below |
| `police-officer-base.glb` | the same model baked, for Unity, Godot, Blender and glTF loaders |
| `LICENSE.txt` | the terms, file by file: which licence each file is under |

## Run it

Double-click `index.html`. It needs an internet connection the first time,
because three.js is pulled from unpkg.com.

It carries its own copy of the model code so that it works from a `file://`
URL, where browsers refuse to load ES modules. If you would rather edit
`police-officer-base.mjs` and see the page pick up your changes, serve the folder
and it will import the file instead of the copy:

```
python3 -m http.server     # then open http://localhost:8000
```

## Use it in your own scene

```js
import { createAsset } from './police-officer-base.mjs';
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

Prefer the GLB? `new GLTFLoader().load('police-officer-base.glb', g => scene.add(g.scene))`.
The module is the smaller and more flexible of the two: it carries the options
below, the GLB is one frozen configuration of them.

## Options

```js
createAsset({
  skin: '#e2c3ad',
  lip: '#c99c8c',
  lowlip: '#d4aa98',
  mouth: '#6e4c44',
  eye: '#1c1512',
  eyewhite: '#dcd5cb',
  hair: '#26231f',
  brow: '#1d1a17',
  shirt: '#94b8d6',
  tab: '#5e8dc0',
  vest: '#46536f',
  strap: '#1f2126',
  zip: '#7c8088',
  patch: '#262d41',
  cap: '#3a4259',
  band: '#2f312f',
  trousers: '#37445c',
  visor: '#1a1b1e',
  belt: '#25272c',
  holster: '#2b2a28',
  radio: '#34373c',
  shoe: '#222326',
  sole: '#141518',
  gold: '#c4a35a',
  silver: '#b8b6b1',
  buckle: '#8a8a88',
  height: 1.76,
  build: 0.5,
  headSize: 1,
  grip: 'open',
  shading: 'low-poly',
});
```

| option | type | default | accepts | what it does |
| --- | --- | --- | --- | --- |
| `skin` | color | `'#e2c3ad'` | any hex or `THREE.Color` | albedo of the skin zone |
| `lip` | color | `'#c99c8c'` | any hex or `THREE.Color` | albedo of the lip zone |
| `lowlip` | color | `'#d4aa98'` | any hex or `THREE.Color` | albedo of the lowlip zone |
| `mouth` | color | `'#6e4c44'` | any hex or `THREE.Color` | albedo of the mouth zone |
| `eye` | color | `'#1c1512'` | any hex or `THREE.Color` | albedo of the eye zone |
| `eyewhite` | color | `'#dcd5cb'` | any hex or `THREE.Color` | albedo of the eyewhite zone |
| `hair` | color | `'#26231f'` | any hex or `THREE.Color` | albedo of the mane, forelock and tail, two rungs off the coat in either direction |
| `brow` | color | `'#1d1a17'` | any hex or `THREE.Color` | albedo of the brow zone |
| `shirt` | color | `'#94b8d6'` | any hex or `THREE.Color` | albedo of the shirt zone |
| `tab` | color | `'#5e8dc0'` | any hex or `THREE.Color` | albedo of the tab zone |
| `vest` | color | `'#46536f'` | any hex or `THREE.Color` | albedo of the vest zone |
| `strap` | color | `'#1f2126'` | any hex or `THREE.Color` | albedo of the strap zone |
| `zip` | color | `'#7c8088'` | any hex or `THREE.Color` | albedo of the zip zone |
| `patch` | color | `'#262d41'` | any hex or `THREE.Color` | albedo of the patch zone |
| `cap` | color | `'#3a4259'` | any hex or `THREE.Color` | albedo of the cap zone |
| `band` | color | `'#2f312f'` | any hex or `THREE.Color` | albedo of the band zone |
| `trousers` | color | `'#37445c'` | any hex or `THREE.Color` | albedo of the trousers zone |
| `visor` | color | `'#1a1b1e'` | any hex or `THREE.Color` | albedo of the visor zone |
| `belt` | color | `'#25272c'` | any hex or `THREE.Color` | albedo of the belt zone |
| `holster` | color | `'#2b2a28'` | any hex or `THREE.Color` | albedo of the holster zone |
| `radio` | color | `'#34373c'` | any hex or `THREE.Color` | albedo of the radio zone |
| `shoe` | color | `'#222326'` | any hex or `THREE.Color` | albedo of the shoe zone |
| `sole` | color | `'#141518'` | any hex or `THREE.Color` | albedo of the sole zone |
| `gold` | color | `'#c4a35a'` | any hex or `THREE.Color` | albedo of the gold zone |
| `silver` | color | `'#b8b6b1'` | any hex or `THREE.Color` | albedo of the silver zone |
| `buckle` | color | `'#8a8a88'` | any hex or `THREE.Color` | albedo of the buckle zone |
| `height` | range | `1.76` | `1.62` to `1.9` | the man from his soles to the crown of his head; the cap stands on top |
| `build` | range | `0.5` | `0` to `1` | girth of the trunk and arms, lean to sturdy |
| `headSize` | range | `1` | `0.94` to `1.08` |  |
| `grip` | choice | `'open'` | `'open'`, `'right'`, `'left'`, `'both'` | close the right, left or both hands into a fist that can hold an item |
| `shading` | choice | `'low-poly'` | `'smooth'`, `'low-poly'` | low-poly: every facet shows as a crisp plane; smooth: soft shading across rounded forms (heads, limbs, cloth). The geometry is the same. |

## Specs

4,994 triangles, 1 material, 1.83 × 1.87 × 0.4 m, real-world scale.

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
   Police officer by Polyfork (https://polyfork.dev/asset/police-officer-base), CC BY 4.0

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
