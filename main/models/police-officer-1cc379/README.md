# Police Officer

https://polyfork.dev/asset/police-officer-1cc379

A parametric low-poly model for three.js. One import, no loader, no textures,
one draw call. `createAsset()` returns a ready `THREE.Group`.

## What is in this folder

| file | what it is |
| --- | --- |
| `index.html` | a complete working page: **double-click it** |
| `police-officer-1cc379.mjs` | the model as an ES module, with every option below |
| `police-officer-1cc379.glb` | the same model baked, for Unity, Godot, Blender and glTF loaders |
| `LICENSE.txt` | the terms, file by file: which licence each file is under |

## Run it

Double-click `index.html`. It needs an internet connection the first time,
because three.js is pulled from unpkg.com.

It carries its own copy of the model code so that it works from a `file://`
URL, where browsers refuse to load ES modules. If you would rather edit
`police-officer-1cc379.mjs` and see the page pick up your changes, serve the folder
and it will import the file instead of the copy:

```
python3 -m http.server     # then open http://localhost:8000
```

## Use it in your own scene

```js
import { createAsset } from './police-officer-1cc379.mjs';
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

Prefer the GLB? `new GLTFLoader().load('police-officer-1cc379.glb', g => scene.add(g.scene))`.
The module is the smaller and more flexible of the two: it carries the options
below, the GLB is one frozen configuration of them.

## Options

```js
createAsset({
  skin: '#ebbaa2',
  stubble: '#b89a88',
  lip: '#df9f8e',
  mouth: '#7c4334',
  nostril: '#96604b',
  lid: '#3a2820',
  sclera: '#d6c9bf',
  iris: '#241a15',
  hair: '#6c564c',
  brow: '#55423a',
  cap: '#444e68',
  shirt: '#4c5671',
  seam: '#272c3c',
  button: '#5f667a',
  trousers: '#434b66',
  leather: '#3e4243',
  belt: '#383c3d',
  gear: '#33363b',
  plate: '#5a5f66',
  badge: '#bcc3cb',
  buckle: '#9ea4ab',
  stud: '#8c9298',
  shoe: '#3b3f40',
  sole: '#2a2c2d',
  height: 1.85,
  build: 0.5,
  headSize: 1,
  wearCap: true,
  dutyBelt: true,
  grip: 'open',
  shading: 'low-poly',
});
```

| option | type | default | accepts | what it does |
| --- | --- | --- | --- | --- |
| `skin` | color | `'#ebbaa2'` | any hex or `THREE.Color` | albedo of the skin zone |
| `stubble` | color | `'#b89a88'` | any hex or `THREE.Color` | albedo of the stubble zone |
| `lip` | color | `'#df9f8e'` | any hex or `THREE.Color` | albedo of the lip zone |
| `mouth` | color | `'#7c4334'` | any hex or `THREE.Color` | albedo of the mouth zone |
| `nostril` | color | `'#96604b'` | any hex or `THREE.Color` | albedo of the nostril zone |
| `lid` | color | `'#3a2820'` | any hex or `THREE.Color` | albedo of the lid zone |
| `sclera` | color | `'#d6c9bf'` | any hex or `THREE.Color` | albedo of the sclera zone |
| `iris` | color | `'#241a15'` | any hex or `THREE.Color` | albedo of the iris zone |
| `hair` | color | `'#6c564c'` | any hex or `THREE.Color` | albedo of the mane, forelock and tail, two rungs off the coat in either direction |
| `brow` | color | `'#55423a'` | any hex or `THREE.Color` | albedo of the brow zone |
| `cap` | color | `'#444e68'` | any hex or `THREE.Color` | albedo of the cap zone |
| `shirt` | color | `'#4c5671'` | any hex or `THREE.Color` | albedo of the shirt zone |
| `seam` | color | `'#272c3c'` | any hex or `THREE.Color` | albedo of the seam zone |
| `button` | color | `'#5f667a'` | any hex or `THREE.Color` | albedo of the button zone |
| `trousers` | color | `'#434b66'` | any hex or `THREE.Color` | albedo of the trousers zone |
| `leather` | color | `'#3e4243'` | any hex or `THREE.Color` | albedo of the leather zone |
| `belt` | color | `'#383c3d'` | any hex or `THREE.Color` | albedo of the belt zone |
| `gear` | color | `'#33363b'` | any hex or `THREE.Color` | albedo of the gear zone |
| `plate` | color | `'#5a5f66'` | any hex or `THREE.Color` | albedo of the plate zone |
| `badge` | color | `'#bcc3cb'` | any hex or `THREE.Color` | albedo of the badge zone |
| `buckle` | color | `'#9ea4ab'` | any hex or `THREE.Color` | albedo of the buckle zone |
| `stud` | color | `'#8c9298'` | any hex or `THREE.Color` | albedo of the stud zone |
| `shoe` | color | `'#3b3f40'` | any hex or `THREE.Color` | albedo of the shoe zone |
| `sole` | color | `'#2a2c2d'` | any hex or `THREE.Color` | albedo of the sole zone |
| `height` | range | `1.85` | `1.66` to `2.02` | standing height to the top of his cap |
| `build` | range | `0.5` | `0` to `1` | girth of the chest, belly and hips; the clothes and the belt follow |
| `headSize` | range | `1` | `0.94` to `1.06` | the head with its hair and cap |
| `wearCap` | toggle | true | `true`, `false` | the peaked cap; off, his short brown hair shows |
| `dutyBelt` | toggle | true | `true`, `false` | the pouches, radio and holster on the belt; off, the plain belt and buckle stay |
| `grip` | choice | `'open'` | `'open'`, `'right'`, `'left'`, `'both'` | close the right, left or both hands into a fist that can hold an item |
| `shading` | choice | `'low-poly'` | `'smooth'`, `'low-poly'` | low-poly: every facet shows as a crisp plane; smooth: soft shading across rounded forms (heads, limbs, cloth). The geometry is the same. |

## Specs

4,969 triangles, 1 material, 1.91 × 1.85 × 0.47 m, real-world scale.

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
   Police Officer by Polyfork (https://polyfork.dev/asset/police-officer-1cc379), CC BY 4.0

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
