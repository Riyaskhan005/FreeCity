# Helicopter

https://polyfork.dev/asset/helicopter-9d1986

A parametric low-poly model for three.js. One import, no loader, no textures,
one draw call. `createAsset()` returns a ready `THREE.Group`.

## What is in this folder

| file | what it is |
| --- | --- |
| `index.html` | a complete working page: **double-click it** |
| `helicopter-9d1986.mjs` | the model as an ES module, with every option below |
| `helicopter-9d1986.glb` | the same model baked, for Unity, Godot, Blender and glTF loaders |
| `LICENSE.txt` | the terms, file by file: which licence each file is under |

## Run it

Double-click `index.html`. It needs an internet connection the first time,
because three.js is pulled from unpkg.com.

It carries its own copy of the model code so that it works from a `file://`
URL, where browsers refuse to load ES modules. If you would rather edit
`helicopter-9d1986.mjs` and see the page pick up your changes, serve the folder
and it will import the file instead of the copy:

```
python3 -m http.server     # then open http://localhost:8000
```

## Use it in your own scene

```js
import { createAsset } from './helicopter-9d1986.mjs';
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

Prefer the GLB? `new GLTFLoader().load('helicopter-9d1986.glb', g => scene.add(g.scene))`.
The module is the smaller and more flexible of the two: it carries the options
below, the GLB is one frozen configuration of them.

## Options

```js
createAsset({
  colorway: 'charter-blue',
  doors: 'closed',
  rotor: 'stopped',
  wear: 0.2,
  body: '#8fa5b1',
  accent: '#497aa2',
  belly: '#e5e3e3',
  glass: '#282f3f',
  frame: '#696568',
  trim: '#4c3a43',
  interior: '#696568',
  blades: '#575451',
  metal: '#7b787c',
  skids: '#948f8f',
  exhaust: '#9b855d',
  tailBlades: '#eeeded',
  navRed: '#b94c34',
  navGreen: '#8baa52',
  navWhite: '#f5f3f4',
  beacon: '#ae6051',
});
```

| option | type | default | accepts | what it does |
| --- | --- | --- | --- | --- |
| `colorway` | choice | `'charter-blue'` | `'charter-blue'`, `'executive-navy'`, `'survey-green'`, `'tour-yellow'` | Livery preset for the three paint zones (upper body, cheat line and tail, lower body). charter-blue: blue-grey over white with a blue tail; executive-navy: white over dark navy with a mid-blue tail; survey-green: pale grey over olive with a dark green tail; tour-yellow: yellow over white with a navy tail. |
| `doors` | choice | `'closed'` | `'closed'`, `'left-open'`, `'both-open'` | The sliding cabin doors. closed: both shut flush over their openings; left-open: the port (left) door slid 0.95 m aft along its rails showing the empty cabin; both-open: both doors slid back. |
| `rotor` | choice | `'stopped'` | `'stopped'`, `'running'` | stopped: blades parked in an X, tips drooping about 12 cm, nothing turns. running: blades coned up 3 degrees and both rotors spin in the viewer (main rotor 2 rev/s, tail rotor 6 rev/s). |
| `wear` | range | `0.2` | `0` to `1` | 0 freshly painted and clean, 1 old and weathered: faded paint, exhaust soot, rubber marks, grime and small chips; the object itself never changes. |
| `body` | color | `'#8fa5b1'` | any hex or `THREE.Color` | Livery paint on the cabin top, roof and engine cowl. |
| `accent` | color | `'#497aa2'` | any hex or `THREE.Color` | Livery stripe round the nose, the swoosh, tail boom, fin and stabiliser. |
| `belly` | color | `'#e5e3e3'` | any hex or `THREE.Color` | Livery paint below the cheat line and the fin tip. |
| `glass` | color | `'#282f3f'` | any hex or `THREE.Color` | Windshield, chin and cabin windows. |
| `frame` | color | `'#696568'` | any hex or `THREE.Color` | Seals and reveals round the windshield, chin and cabin windows. |
| `trim` | color | `'#4c3a43'` | any hex or `THREE.Color` | Door seams, grille recess, exhaust mouth (window seals are Window frames). |
| `interior` | color | `'#696568'` | any hex or `THREE.Color` | Cabin lining seen through an open door. |
| `blades` | color | `'#575451'` | any hex or `THREE.Color` | Main rotor blades and tail rotor tip bands. |
| `metal` | color | `'#7b787c'` | any hex or `THREE.Color` | Mast, hub, swashplate, links, door rails, handles. |
| `skids` | color | `'#948f8f'` | any hex or `THREE.Color` | Skid tubes, cross tubes and steps. |
| `exhaust` | color | `'#9b855d'` | any hex or `THREE.Color` | Heat-stained exhaust stack. |
| `tailBlades` | color | `'#eeeded'` | any hex or `THREE.Color` | Tail rotor blade paint. |
| `navRed` | color | `'#b94c34'` | any hex or `THREE.Color` | Red lens on the left stabiliser endplate (lit at night). |
| `navGreen` | color | `'#8baa52'` | any hex or `THREE.Color` | Green lens on the right stabiliser endplate (lit at night). |
| `navWhite` | color | `'#f5f3f4'` | any hex or `THREE.Color` | White lens at the tail (lit at night). |
| `beacon` | color | `'#ae6051'` | any hex or `THREE.Color` | Red anti-collision beacon on the cowl (lit at night). |

## Specs

4,429 triangles, 1 material, 7.97 × 3.89 × 11.4 m, real-world scale.

Animatable parts (pivots sit at the hinge or axle): rotor-main, rotor-tail, door-left, door-right.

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
   Helicopter by Polyfork (https://polyfork.dev/asset/helicopter-9d1986), CC BY 4.0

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
