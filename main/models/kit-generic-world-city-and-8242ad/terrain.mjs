// Generic World City and Countryside — procedural town-edge-and-farmland terrain.
//
// The ground under this kit is the ordinary edge of an ordinary town: the place
// where a built-up grid runs out into fields. Two hands made it. The town's
// builders levelled each plot they built on, so the built-up ground is MADE
// ground, flat on whole storeys with a retaining step where one terrace meets
// the next. The farmers divided the rest into fields, each its own crop, with
// hedge banks on the boundaries. Water and weather made the rest: a brook that
// wanders across both at its own angle, and the grazing knolls the plough goes
// round. Those are the five landforms here:
//
//   town-terrace   built-up plots levelled flat at whole 3 m storeys of world
//                  height, with a steep retaining bank where two levels meet
//                  and an embankment where the town stops at a field
//   field-patch    the patchwork: every country plot grows its own crop (wheat,
//                  barley, stubble, ley, pasture, plough), and no two that share
//                  a boundary grow the same
//   hedge-bank     low earth banks along the field boundaries, a ridge of
//                  vertices on the module line for a hedgerow run to stand on
//   knoll          gated grazing swells in the open country, 3 m high, whose
//                  plots are left as pasture
//   brook          a meandering stream in a cut channel with a water sheet, on
//                  a 45 degree bearing so it crosses the plot grid rather than
//                  running along it; the kit's small road bridge spans it
//
// THE PLOTS ARE THE GRID. Town plots and fields are the same cells: an aligned
// grid of plots 16, 24 or 32 m wide and 16 or 24 m deep, every edge on a 4 m
// module line (and so on a vertex line at every pitch), axis aligned because
// the kit's field tiles run their furrows along x and its buildings butt along
// module lines. Whether a plot is built up or farmed is decided by a broad field
// read at the plot's middle, so the town edge is a staircase of whole plots, the
// way a planned town actually stops, and a built-up plot is dead level for a
// 16 x 12 m apartment block to stand on without a pad.
//
// Everything between the core markers is shared with every other kit's terrain
// and must not be edited here: it is vendored by tools/terrain-sync.mjs and its
// sha256 is checked by bin/terrain-check.mjs. That shared arithmetic is why this
// block meets the New York kit, Tokyo or a forest without a crack.
//
// SCALE. One chunk is 64 x 64 m, 16 of the kit's 4 m modules. `terrace` snaps
// relief to the kit's 3 m storey (style.floor) and `pad` levels a whole number
// of 4 m modules whose edges land on module lines.
//
// MEASURED (default block (12, 5), tile, interior 8..120 m, 1 m samples),
// relief above the shared field: min -1.85, p05 -1.55 (brook bed), p25 -0.15,
// p50 0.00, p75 0.00, p95 +0.70 (hedge banks, knoll), max +3.20. The median is
// on the floor: the country is left on the world's own tilt and the landforms
// stand out of it or are cut into it. Town plots, probed 2 m inside their
// edges: 0.000 m off their level, island and tile. Plan share of the top by
// zone (re-measured 2026-12-21 after the per-quad paint, tile): made ground
// 18%, six crops 60% (stubble 14, ley 14, pasture 10, plough 10, barley 9,
// wheat 4), retaining stone, kerbs and brook bed 10%, hedge banks 7%, grass
// 5%. Over four other blocks the median stays at 0.00, made ground runs
// 13-31% and knoll pasture 4-32%, so the default is not a lucky cut.
// Triangles, water included: island 18,708; the 128 m tile is the core's own
// mesh, unchanged by the island's edge.
//
// Things tried and wrong, kept so they are not re-invented:
//   - Crops stopped at a fixed 10 m from the brook: a 20 m meadow corridor with
//     a staircase edge that out-shouted the channel. Now they run to the top of
//     the bank, which is computed from the depth.
//   - Built-up plots on one level with nothing between them: one undivided grey
//     slab that read as a car park. Now a kerb line marks each shared boundary.
//   - Knolls held back from the brook over 3 m: 45 degree faces that painted as
//     grey retaining stone in the pasture. Now over 12 m.
//   - The core's default island slab (2.5 m): it planes anything deeper than
//     2.1 m under the field, which took the brook's bed and its water at high
//     relief and tilted the lowest town plots. skirtDepth follows the cut now.
//   - Colour decided per triangle (the core's default): every gate that
//     crossed a quad, the cliff angle above all, split it into one tooth of
//     each colour, so the front rim, the pad ramps round the farmyard, the
//     field edges and the bluff all carried a sawtooth of large green
//     triangles in the composition (kit judge, 2026-12-21). Every paint is now
//     asked once per quad at its middle, steepness included (see quadAt).
//   - The core's island rim: whole quads kept or dropped, so a staircase of 2 m
//     notches at span 3, with a thin tongue off the west side (kit judge,
//     2026-12-22). The edge is cut along straight facets now, see THE ISLAND'S
//     EDGE. Two ways of choosing those facets failed first: offsetting the mask's
//     field instead of measuring metres moved the shore 10 m where the field is
//     shallow, and thinning corners greedily bridged one inlet or another at
//     random. The corners are the cheapest walk round the curve instead.
//   - Stubble at #c4803e: a saturated orange that, beside the kit's ripe-grain
//     field tile, read as two clashing oranges. Now the palette earth #ae714f.

import * as THREE from 'three';

/* === TERRAIN CORE v1 === (canonical copy; tools/terrain-sync.mjs vendors this
 * block verbatim into every kit's terrain module, and bin/terrain-check.mjs
 * refuses a build where any copy has drifted.)
 *
 * WHY A SHARED CORE AT ALL.
 *
 * A terrain generator per kit is easy. Terrain generators that JOIN are not,
 * and the joining cannot be bolted on later: it is a property of how every
 * generator computes its heights, so it has to be true of the first one.
 *
 * The contract is three fixed numbers and one rule.
 *
 *   CHUNK = 64 m.  One chunk is one square of world. 64 divides evenly by every
 *     kit module in the catalogue (4 m for NYC / Space Base / Retro Cars /
 *     Little Tokyo / Steampunk Farm / Coral Reef, 2 m for Medieval, 1 m for the
 *     farm kits), so a grid kit's floor tiles land exactly on chunk edges
 *     instead of half a tile over the seam. It is also about one kit diorama
 *     wide, which is what COMPOSE.md already asks for.
 *
 *   SKIRT = 4 m.  The band inside each edge where a kit's own character has to
 *     fade out. At the boundary itself the kit contributes exactly nothing.
 *
 *   res in {1, 2, 4} m.  Vertex pitch. Two chunks may only be joined at equal
 *     res: differing pitch means differing vertex counts along the seam, and no
 *     height rule can close that gap. The check tool tests every res and the
 *     assembler refuses a mismatch rather than emitting a crack.
 *
 * THE RULE: every generator's height is `baseHeight(worldX, worldZ, seed)` plus
 * its own displacement multiplied by a weight that is 0 on the boundary. So two
 * chunks from two different kits, placed side by side, agree vertex for vertex
 * along the seam, because both are evaluating the SAME pure function at the
 * same world coordinates. There is no registry, no neighbour handshake and no
 * runtime negotiation: joinability is a consequence of arithmetic.
 *
 * A consequence worth knowing: baseHeight already says where ocean is and where
 * land is, so a reef chunk is only placeable where the base is below zero. The
 * shared field sorts underwater kits from land kits instead of needing a rule.
 *
 * NO THREE.JS IN HERE. The core is pure arithmetic over plain arrays, so it can
 * be imported and diffed by a node test with no renderer, and so the kit module
 * above it owns every three.js decision. It also uses only +, -, *, /, floor
 * and sqrt: no sin, cos or pow, whose last bits are implementation-defined and
 * would let node and the browser disagree about a seam.
 */

export const TERRAIN_CORE_VERSION = 1;
export const CHUNK = 64;         // metres, square
export const SKIRT = 4;          // metres, taper band at each edge
/* Vertex pitches, finest first. 0.5 m exists for a SMALL block: a 64 m chunk at
 * half-metre pitch is the same 32k triangles a 256 m block spends at 2 m, so the
 * detail a buyer can have is a budget they spend on either size or sharpness. */
export const RESOLUTIONS = [0.5, 1, 2, 4];

/* ------------------------------------------------------------------ math */

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

/** Integer hash -> [0,1). Math.imul keeps this exact in 32-bit across engines. */
function hash2(ix, iz, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise, smoothstep-interpolated. Pure function of world position. */
function vnoise(x, z, seed) {
  const x0 = Math.floor(x), z0 = Math.floor(z);
  const fx = smooth(x - x0), fz = smooth(z - z0);
  const a = hash2(x0, z0, seed), b = hash2(x0 + 1, z0, seed);
  const c = hash2(x0, z0 + 1, seed), d = hash2(x0 + 1, z0 + 1, seed);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fz);
}

/** Fractal sum of value noise, SPREAD to fill [0,1].
 *
 *  The spread is not cosmetic. A plain octave sum piles up around its own mean —
 *  measured here, 3 octaves put 90% of all values between 0.27 and 0.73 — so
 *  every threshold written against it means something far narrower than it
 *  looks, and a feature gated at "> 0.62" fires nearly everywhere instead of on
 *  the crests. That produced a first reef whose outcrops, cracks and channels
 *  all came out as one flat blanket 2 m above the seabed.
 *
 *  Summing octaves of independent noise shrinks the deviation by
 *  sqrt(sum of amp^2) / sum of amp, so dividing it back out gives the same
 *  spread at any octave count and lets callers treat 0.5 as the true middle. */
function fbm(x, z, seed, octaves = 3) {
  let sum = 0, amp = 1, norm = 0, sq = 0, f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += vnoise(x * f, z * f, (seed | 0) + i * 7919) * amp;
    norm += amp;
    sq += amp * amp;
    amp *= 0.5;
    f *= 2;
  }
  const gain = 1.3 * norm / Math.sqrt(sq);   // 1.3 puts one octave's p05/p95 on 0.05/0.95
  return clamp((sum / norm - 0.5) * gain + 0.5, 0, 1);
}

/** Value noise WITH its analytic derivative: [n, dn/dx, dn/dz].
 *
 *  Needed by erode(). The smoothstep weights are polynomials, so their
 *  derivatives are exact and cheap — no finite differences, which would be both
 *  slower and only approximately right at the lattice lines. */
function vnoiseD(x, z, seed) {
  const x0 = Math.floor(x), z0 = Math.floor(z);
  const tx = x - x0, tz = z - z0;
  const ux = smooth(tx), uz = smooth(tz);
  const dux = 6 * tx * (1 - tx), duz = 6 * tz * (1 - tz);   // d/dt of 3t^2-2t^3
  const a = hash2(x0, z0, seed), b = hash2(x0 + 1, z0, seed);
  const c = hash2(x0, z0 + 1, seed), d = hash2(x0 + 1, z0 + 1, seed);
  const k1 = b - a, k2 = c - a, k3 = a - b - c + d;
  return [a + k1 * ux + k2 * uz + k3 * ux * uz,
          dux * (k1 + k3 * uz),
          duz * (k2 + k3 * ux)];
}

/** EROSION-SHAPED noise: fbm whose octaves are damped by the slope accumulated
 *  so far, so detail dies on steep faces and survives in the flats.
 *
 *  Real hydraulic erosion is a grid simulation, and a grid simulation cannot be
 *  a pure function of (x, z) — which every height in this core has to be, or
 *  heightAt() stops working at arbitrary points and the join contract loses the
 *  one property it rests on. This is the standard analytic stand-in: dividing
 *  each octave by 1 + |accumulated gradient|^2 carves smooth valleys and leaves
 *  sharp crests, which is what erosion looks like from a distance and is free.
 *
 *  The paper that prompted it (arXiv:2608.05248) lists erosion beside peaks,
 *  dunes and terraces as a geomorphic operator over noise, which is exactly the
 *  shape this takes. */
export function erode(x, z, seed, octaves = 5) {
  let sum = 0, amp = 1, norm = 0, f = 1, dx = 0, dz = 0;
  for (let i = 0; i < octaves; i++) {
    const [n, nx, nz] = vnoiseD(x * f, z * f, (seed | 0) + i * 6151);
    dx += nx * f;
    dz += nz * f;
    sum += (amp * n) / (1 + 0.7 * (dx * dx + dz * dz));
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  /* SPREAD, for the same reason fbm is spread: the damping drags everything
   * down, so raw output sits around 0.33 with 90% of it between 0.15 and 0.54.
   * A caller writing "> 0.6 is a ridge" against that would be describing the top
   * 2% of the terrain rather than its crests. Measured across 3 to 6 octaves the
   * centre moves 0.357 to 0.324 and the gain 2.11 to 2.35, so one pair of
   * constants is honest across the useful range. */
  return clamp((sum / norm - 0.335) * 2.25 + 0.5, 0, 1);
}

/** Ridged noise: the |1 - 2n| fold that turns smooth hills into crests and
 *  gullies. Kits use it for rock formations and channel walls. */
function ridge(x, z, seed, octaves = 3) {
  const n = fbm(x, z, seed, octaves);
  const r = 1 - Math.abs(1 - 2 * n);
  return r * r;
}

/* ------------------------------------------------------- the shared field */

/** THE contract. Elevation of the world at (x, z) in metres, relative to sea
 *  level at y = 0. Every kit's terrain equals this exactly on its boundary.
 *
 *  Two scales only, deliberately: continent-scale masses that decide land from
 *  ocean, plus broad relief so a seam is never a dead-flat line. Everything
 *  finer is the kit's job, and the kit's job stops at the skirt.
 *
 *  Amplitudes are chosen so a chunk-sized window spans a workable 8-14 m of
 *  relief: enough that a seam is never a dead-flat line, little enough that a
 *  kit's own features are still the thing you look at. */
export function baseHeight(x, z, seed = 1) {
  const continent = fbm(x / 380, z / 380, seed, 4);
  const relief = fbm(x / 88, z / 88, (seed | 0) + 7717, 3);
  return (continent - 0.5) * 46 + (relief - 0.5) * 7;
}

/* ============================================================== RIVERS ==
 *
 * A river is a PROGRAM, not a blue stripe.
 *
 * The first stream here was a noise contour: wherever a warped fbm crossed 0.5,
 * cut a groove and paint it blue. That has two defects you cannot patch. It runs
 * uphill as happily as down, because a contour of noise knows nothing about
 * elevation; and its "water" was a colour on the sloping faceted bed, so it read
 * as a jagged blue sawtooth catching the light at a different angle on every
 * facet.
 *
 * This traces an actual watercourse. Sources sit on a coarse world lattice,
 * every one of them somewhere the shared field is above sea level, and each is
 * walked DOWNHILL along the gradient of baseHeight with a meander term added,
 * until it reaches the sea or runs out of steps. What comes back is a polyline
 * with an elevation that decreases monotonically, which gives three things a
 * contour cannot:
 *
 *   - the channel always descends, so the water in it is going somewhere;
 *   - it WIDENS and DEEPENS downstream, because a river gathers;
 *   - the water surface is the traced elevation, so it is level across the
 *     channel and falling along it, which is what water looks like.
 *
 * It is a pure function of the world seed, and the lattice is in WORLD
 * coordinates, so two neighbouring blocks trace the same river and it crosses
 * the seam instead of stopping at it.
 */

const RIVER_CELL = 380;      // metres between potential sources
const RIVER_STEP = 7;        // metres per traced step
const RIVER_MAX = 260;       // steps before a course gives up
const _riverCache = new Map();

/** Gradient of the shared field, by central difference. */
function baseGrad(x, z, seed, e = 6) {
  return [(baseHeight(x + e, z, seed) - baseHeight(x - e, z, seed)) / (2 * e),
          (baseHeight(x, z + e, seed) - baseHeight(x, z - e, seed)) / (2 * e)];
}

/** Every river course whose lattice cell touches the given world rectangle. */
function riverCourses(seed, x0, z0, x1, z1) {
  const c0 = Math.floor(x0 / RIVER_CELL) - 2, c1 = Math.floor(x1 / RIVER_CELL) + 2;
  const d0 = Math.floor(z0 / RIVER_CELL) - 2, d1 = Math.floor(z1 / RIVER_CELL) + 2;
  const out = [];
  for (let d = d0; d <= d1; d++) {
    for (let c = c0; c <= c1; c++) {
      const key = `${seed}:${c}:${d}`;
      let course = _riverCache.get(key);
      if (course === undefined) {
        course = traceRiver(seed, c, d);
        _riverCache.set(key, course);
      }
      if (course) out.push(course);
    }
  }
  return out;
}

/** Walk one source downhill. Returns null when the cell has no river in it. */
function traceRiver(seed, c, d) {
  let x = (c + 0.15 + 0.7 * hash2(c, d, seed + 61)) * RIVER_CELL;
  let z = (d + 0.15 + 0.7 * hash2(c, d, seed + 62)) * RIVER_CELL;
  /* CLIMB TO A SOURCE FIRST. Dropped straight onto the lattice point, a course
   * starts wherever that point happens to sit — which is usually most of the way
   * down already, so it reaches the sea in thirty steps and the whole river is
   * 90 m long with a 6 m drop. Walking UP the gradient first finds the local
   * high ground that a real catchment drains from, and the course that follows
   * is long because it has the whole hillside to come down. */
  for (let i = 0; i < 60; i++) {
    const [gx, gz] = baseGrad(x, z, seed);
    const len = Math.sqrt(gx * gx + gz * gz);
    if (len < 0.004) break;                    // a summit, or flat: stop climbing
    x += (gx / len) * RIVER_STEP;
    z += (gz / len) * RIVER_STEP;
  }
  // A river starts in high ground. Below this the catchment is a coastal flat,
  // and tracing it produces a puddle that wanders the shoreline.
  if (baseHeight(x, z, seed) < 8) return null;
  const pts = [];
  let stalled = 0, bestY = Infinity;
  for (let i = 0; i < RIVER_MAX; i++) {
    const y = baseHeight(x, z, seed);
    pts.push([x, z, y]);
    if (y < -1.5) break;                       // reached the sea
    /* A course that stops descending is going round a basin, not flowing. Left
     * unguarded it spends its whole step budget circling: measured, one course
     * walked 1,820 m of steps inside a 44 m box. */
    if (y < bestY - 0.05) { bestY = y; stalled = 0; } else if (++stalled > 12) break;
    const [gx, gz] = baseGrad(x, z, seed);
    const len = Math.sqrt(gx * gx + gz * gz);
    /* No fall line, no river. Water does not flow across flat ground, it pools,
     * and a course that keeps walking anyway is steered entirely by its meander
     * term — which is a constant turn, so it goes round in a circle. Measured
     * with the meander at +-40 degrees: courses spending 28 steps inside a 9 m
     * box. Ending the course here is both cheaper and more truthful. */
    if (len < 0.004) break;
    const fx = -gx / len, fz = -gz / len;
    /* And the meander stays small enough that the fall line always wins. At
     * +-17 degrees the course is sinuous; past about 30 it starts to spiral on
     * any ground gentle enough to let it. */
    const m = (fbm(x / 90, z / 90, seed + 811, 2) - 0.5) * 0.6;
    /* A ROTATION of the fall line, so the course bends without ever turning back
     * uphill. Written in place as `dx += -dz*m; dz += dx*m` it is not a rotation
     * at all: the second line reads the dx the first line just changed, which
     * compounds the turn every step and spirals the river. */
    let dx = fx - fz * m, dz = fz + fx * m;
    const dl = Math.sqrt(dx * dx + dz * dz) || 1;
    x += (dx / dl) * RIVER_STEP;
    z += (dz / dl) * RIVER_STEP;
  }
  if (pts.length < 8) return null;
  /* Elevation is forced MONOTONIC. The traced ground can rise slightly through a
   * meander or a noise bump, and water that climbs even 20 cm ruins the whole
   * illusion, so the surface only ever falls. */
  let run = pts[0][2];
  for (const p of pts) { run = Math.min(run, p[2]); p[2] = run; }
  return pts;
}

/** Distance from a point to ONE segment of a course, plus how far down the
 *  course that is. Null when the point is out of reach of this segment. */
function segNear(pts, i, x, z, reach) {
  const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
  const vx = bx - ax, vz = bz - az;
  const vv = vx * vx + vz * vz;
  let t = vv > 0 ? ((x - ax) * vx + (z - az) * vz) / vv : 0;
  t = clamp(t, 0, 1);
  const px = ax + vx * t, pz = az + vz * t;
  const dd = (x - px) * (x - px) + (z - pz) * (z - pz);
  if (dd > reach * reach) return null;
  return { d2: dd, i, t, px, pz, y: lerp(pts[i][2], pts[i + 1][2], t), frac: (i + t) / (pts.length - 1) };
}

/**
 * The river system over one block. Hand the result to buildChunk:
 *
 *   const river = makeRiver({ seed, x0, z0, x1, z1, width: 6, depth: 2.6 });
 *   features: [{ name: 'river', height: river.carve }]
 *   water: { levelAt: river.levelAt, color: [...] }
 *
 * `width` and `depth` are the values at the MOUTH; upstream is narrower and
 * shallower in proportion, because that is the one thing everybody notices when
 * it is missing.
 */
export function makeRiver(o = {}) {
  const seed = (o.seed ?? 1) | 0;
  const wMax = o.width ?? 6;
  const dMax = o.depth ?? 2.6;
  const bank = o.bank ?? 3.5;                   // metres of graded bank each side
  /* Reach is a HALF width plus the bank, not a full width plus the bank. Using
   * the full width made the wetted area about 30 m across for a 7 m river,
   * because everything lower than the water line within reach of the course
   * counts as wet. */
  const reach = wMax / 2 + bank + 1;
  /* Keep only the courses that actually reach this block, and only the biggest
   * couple of those. Every traced course within two lattice cells used to be
   * carved, which put thirteen of them through one 128 m block: the water came
   * out as a braided marsh rather than a river, because that is what thirteen
   * overlapping channels at slightly different levels look like. A landscape
   * gets one river and maybe a tributary. */
  const x0 = o.x0 ?? -1e4, z0 = o.z0 ?? -1e4, x1 = o.x1 ?? 1e4, z1 = o.z1 ?? 1e4;
  const near = riverCourses(seed, x0, z0, x1, z1).filter((pts) => {
    for (const [px, pz] of pts) {
      if (px > x0 - reach && px < x1 + reach && pz > z0 - reach && pz < z1 + reach) return true;
    }
    return false;
  });
  near.sort((a, b) => b.length - a.length);
  const courses = near.slice(0, o.maxCourses ?? 2);

  /* A SPATIAL INDEX over the segments, because the naive version is unusable:
   * every height sample would test every segment of every course, which at 16
   * courses of 260 points against a 128 m block at 1 m pitch is about 65 million
   * segment tests for one build. Bucketed by cell, a sample tests the handful of
   * segments that could possibly be within reach. */
  const CELL = 24;
  const grid = new Map();
  const put = (cx2, cz2, seg) => {
    const k = cx2 + ',' + cz2;
    const a = grid.get(k);
    if (a) a.push(seg); else grid.set(k, [seg]);
  };
  for (const pts of courses) {
    for (let i = 0; i + 1 < pts.length; i++) {
      const x0s = Math.min(pts[i][0], pts[i + 1][0]) - reach;
      const x1s = Math.max(pts[i][0], pts[i + 1][0]) + reach;
      const z0s = Math.min(pts[i][1], pts[i + 1][1]) - reach;
      const z1s = Math.max(pts[i][1], pts[i + 1][1]) + reach;
      for (let cz2 = Math.floor(z0s / CELL); cz2 <= Math.floor(z1s / CELL); cz2++) {
        for (let cx2 = Math.floor(x0s / CELL); cx2 <= Math.floor(x1s / CELL); cx2++) {
          put(cx2, cz2, [pts, i]);
        }
      }
    }
  }

  /** The nearest course at this point, or null. */
  function at(x, z) {
    const segs = grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
    if (!segs) return null;
    let best = null;
    for (const [pts, i] of segs) {
      const n = segNear(pts, i, x, z, reach);
      if (n && (!best || n.d2 < best.d2)) best = n;
    }
    return best;
  }

  /** Height displacement: the cut. Negative inside the channel, tapering up
   *  through the bank to nothing. */
  function carve(x, z) {
    const n = at(x, z);
    if (!n) return 0;
    // Downstream growth: a quarter of full at the source, full at the mouth.
    const grow = 0.25 + 0.75 * n.frac;
    const half = wMax * grow / 2;
    const dist = Math.sqrt(n.d2);
    if (dist > half + bank) return 0;
    const t = dist <= half ? 1 : 1 - (dist - half) / bank;
    return -smooth(clamp(t, 0, 1)) * dMax * grow;
  }

  /* The water line is measured on the COURSE, at the nearest point on it, which
   * is what makes the surface flat across the channel however lumpy the bed is.
   *
   * And it is measured from the surface the kit actually built, not from the
   * bare shared field. The channel is cut as a displacement on top of whatever
   * else the kit raised there, so a hillock lifts the bed with it; measuring the
   * water from the bare field then leaves the river running dry across every
   * rise. Measured: 6 wet quads in a whole 128 m block that should have had
   * about 600. `surfaceAt` is the kit's dry terrain height. */
  const surf = typeof o.surfaceAt === 'function' ? o.surfaceAt : null;
  function levelAt(x, z) {
    const n = at(x, z);
    if (!n) return -1e6;                        // never wet
    const grow = 0.25 + 0.75 * n.frac;
    const bed = surf ? surf(n.px, n.pz) : n.y;
    return bed - dMax * grow * 0.45;            // below the bank lip, above the bed
  }

  return { carve, levelAt, courses, count: courses.length };
}

/** 0 on the block boundary, 1 once you are SKIRT metres inside it. `w` is the
 *  block's width in metres: one chunk, or several when `span` is up. Only the
 *  OUTER edge of a block is a seam with anybody; the chunk lines inside it are
 *  not boundaries at all, because one continuous height function crosses them. */
function skirtWeight(lx, lz, w) {
  const d = Math.min(lx, lz, w - lx, w - lz);
  return smooth(clamp(d / SKIRT, 0, 1));
}

/** Island rim mask: 1 in the middle, 0 outside an irregular noise-warped
 *  outline. This is what makes the store presentation a floating island rather
 *  than a square of ground, and it is a KNOB (edges: 'island'), not a separate
 *  program: the same features, palette and pads run underneath either edge. */
function islandMask(lx, lz, seed, w) {
  // Sampled in a normalised 64 m space, so the silhouette keeps the same shape
  // at any block size instead of a 128 m island growing twice the wobble.
  const u = lx * CHUNK / w, v = lz * CHUNK / w;
  const dx = u - CHUNK / 2, dz = v - CHUNK / 2;
  const r = Math.sqrt(dx * dx + dz * dz) / (CHUNK / 2);
  const wob = fbm(u / 17, v / 17, (seed | 0) + 4241, 3);
  const rim = 0.48 + wob * 0.34;          // 0.48..0.82 of the half-width
  return clamp((rim - r) / 0.09, 0, 1);
}

/** 1 inside a pad rect, ramping to 0 `blend` metres outside it. */
function padWeight(wx, wz, p, blend) {
  const dx = Math.abs(wx - p.x) - p.w / 2;
  const dz = Math.abs(wz - p.z) - p.d / 2;
  const d = Math.max(dx, dz);
  if (d <= 0) return 1;
  if (d >= blend) return 0;
  return smooth(1 - d / blend);
}

/* ------------------------------------------------------------- the build */

/**
 * Build one chunk.
 *
 *   buildChunk({
 *     cx, cz,          // chunk coordinates in the world grid (integers)
 *     seed,            // world seed; chunks only join if they share it
 *     res,             // 1 | 2 | 4 metres per quad
 *     edges,           // 'tile' (joins) | 'island' (floats, store presentation)
 *     features,        // [{ name, height(x,z,ctx), paint(x,z,h,ny,ctx) }]
 *     bands,           // [{ upTo, color:[r,g,b] }] ascending, last is catch-all
 *     cliff,           // [r,g,b] used where the face is steeper than cliffAngle
 *     cliffAngle,      // degrees from horizontal
 *     pads,            // [{ x, z, w, d, y? }] flattened buildable areas
 *     padBlend,        // metres of ramp around each pad
 *     skirtDepth,      // island only: how far the sides fall before stopping
 *   })
 *
 * Returns plain arrays plus the query functions a composer needs. Nothing here
 * knows what a Mesh is.
 */
export function buildChunk(o = {}) {
  const cx = o.cx | 0, cz = o.cz | 0;
  const seed = (o.seed ?? 1) | 0;
  let res = o.res ?? 2;
  if (!RESOLUTIONS.includes(res)) {
    throw new Error(`terrain: res must be one of ${RESOLUTIONS.join(', ')}, got ${res}`);
  }
  const edges = o.edges === 'island' ? 'island' : 'tile';
  /* SPAN: how many chunks across this block is. The join contract is unchanged,
   * because a block's outer edge still falls on chunk lines and still equals
   * baseHeight() there — so a 1-chunk block and a 2-chunk block join each other
   * as happily as two singles. The chunk lines INSIDE a block are not seams at
   * all: one continuous height function crosses them, with no taper. */
  const span = clamp(Math.round(o.span ?? 1), 1, 4);
  const W = CHUNK * span;                      // block width in metres
  /* Size and detail MULTIPLY, so the two knobs together decide the triangle
   * count and either one alone looks harmless. A 256 m block at 1 m pitch is
   * 131,072 triangles, four times the store's ceiling. The block is capped at
   * 128 quads a side and the pitch coarsens to hold it, which is what a buyer
   * dragging the size slider expects anyway: more ground, not more detail. */
  const MAX_QUADS = 128;
  const features = o.features ?? [];
  const bands = (o.bands ?? [{ upTo: Infinity, color: [0.5, 0.5, 0.5] }]).slice()
    .sort((a, b) => a.upTo - b.upTo);
  const cliff = o.cliff ?? null;
  const cliffCos = Math.cos(((o.cliffAngle ?? 38) * Math.PI) / 180);
  const padBlend = o.padBlend ?? 3;
  const skirtDepth = o.skirtDepth ?? 3.5;

  /* Coarsen to the next pitch ON THE LADDER, never to an arbitrary number. The
   * first version divided W by the cap, which handed a 192 m block a pitch of
   * 1.5 m: not a value any other block can be built at, so nothing could join
   * it. Joins need both sides on the same rung. */
  while (W / res > MAX_QUADS) {
    const next = RESOLUTIONS.filter((r) => r > res).sort((a, b) => a - b)[0];
    if (!next) break;
    res = next;
  }

  const ox = cx * CHUNK, oz = cz * CHUNK;
  const ctx = { CHUNK, SKIRT, seed, cx, cz, ox, oz, res, hash2, vnoise, vnoiseD, fbm, ridge, erode, baseHeight, clamp, smooth, lerp };

  /* Pads are resolved once, here, because a pad whose height depended on where
   * you sampled it would not be flat. An explicit y wins; otherwise the pad
   * takes the untouched terrain height at its centre, snapped to 25 cm so a
   * building sits on a round number. */
  const pads = (o.pads ?? []).map((p) => {
    const pad = { x: p.x, z: p.z, w: p.w, d: p.d, y: p.y };
    if (edges === 'tile') {
      // A pad that reached the boundary would flatten the seam and break the
      // join for every neighbour. Refuse loudly rather than ship a bad edge.
      const lx = pad.x - ox, lz = pad.z - oz;
      const near = Math.min(lx - pad.w / 2, lz - pad.d / 2, W - (lx + pad.w / 2), W - (lz + pad.d / 2));
      if (near - padBlend < SKIRT) {
        throw new Error(`terrain: pad at (${p.x}, ${p.z}) reaches inside the ${SKIRT}m skirt; move it or shrink it`);
      }
    }
    return pad;
  });

  /** Height with features but WITHOUT pads: what a pad's own level is read from.
   *
   *  `shape` runs after the features and sees the ACCUMULATED height, which is
   *  what terracing needs: snapping relief to a kit's step height is a statement
   *  about the total, not a displacement you can add. It is blended by the same
   *  skirt weight, so it cannot disturb the seam either. */
  /* FLATTEN clears a LEVEL AREA IN THE MIDDLE, for a town to stand on.
   *
   * Not a global level. Levelling the whole block gives you a plain, and a plain
   * is not what a scene needs: what it needs is somewhere buildable with real
   * landscape around it, so the village sits in a valley floor or on a shelf
   * rather than on a table (owner, 2026-08-11).
   *
   * The knob is the SIZE of that clearing, as a fraction of the block's
   * half-width, with a soft rim so the ground rises out of it instead of
   * stepping. It reaches the shared field's own slope, not just the kit's
   * features: that slope runs 8 to 14 m across a block and is most of what makes
   * ground unbuildable, so a clearing that skipped it would still be a hillside.
   *
   * THE EDGES ARE NEVER TOUCHED, twice over. The clearing plus its rim is capped
   * so it cannot reach within SKIRT of the boundary, and the pull is multiplied
   * by the skirt weight anyway, which is zero there. A block with a town levelled
   * into it still meets its neighbours on the shared field exactly, which
   * bin/terrain-check.mjs keeps proving at delta 0.
   */
  const erosion = clamp(o.erosion ?? 0, 0, 1);
  const erosionDepth = o.erosionDepth ?? 3.2;      // metres at full strength
  const erosionScale = o.erosionScale ?? 34;       // metres per cycle of the coarsest octave
  const flatten = clamp(o.flatten ?? 0, 0, 1);
  const FEATHER = 0.22;                       // rim width, in the same fraction units
  // Cap so the clearing plus its rim stays clear of the skirt band.
  const flatMax = Math.max(0, (W / 2 - SKIRT - 2) / (W / 2)) - FEATHER;
  const flatR = Math.min(flatten * 0.95, flatMax);
  const fcx = ox + W / 2, fcz = oz + W / 2;

  /** 1 inside the clearing, 0 outside its rim. */
  function flatMask(wx, wz) {
    if (flatR <= 0) return 0;
    const dx = (wx - fcx) / (W / 2), dz = (wz - fcz) / (W / 2);
    const r = Math.sqrt(dx * dx + dz * dz);
    return smooth(clamp((flatR + FEATHER - r) / FEATHER, 0, 1));
  }

  /** The surface BEFORE the clearing is cut into it. Separated because the
   *  clearing's own level is read off it: a level derived from a height that
   *  already includes the clearing would chase itself. */
  function preFlat(wx, wz) {
    const base = baseHeight(wx, wz, seed);
    const w = edges === 'tile' ? skirtWeight(wx - ox, wz - oz, W) : 1;
    if (w <= 0) return base;
    let h = base;
    for (const f of features) if (f.height) h += w * f.height(wx, wz, ctx);
    if (o.shape) h = lerp(h, o.shape(h, wx, wz, ctx), w);
    /* EROSION, applied after the kit has built its landforms, because erosion
     * acts on what is there rather than being one more thing that is there.
     * Symmetric about the operator's midpoint, so crests go up and valleys go
     * down rather than the whole block sinking. It does not come out exactly
     * balanced — measured on one chunk, full strength moves the median relief to
     * about -1m — because the operator's own median sits near 0.46 rather than
     * 0.5 and varies by region. That residue is erosion removing material, which
     * is what it is for, and a metre at full strength is small against the 8-14m
     * a block spans.
     * Multiplied by the skirt weight like everything else, so an eroded block
     * still meets its neighbours on the shared field exactly. */
    if (erosion > 0) h += w * erosion * erosionDepth * (erode(wx / erosionScale, wz / erosionScale, seed + 4457, 5) - 0.5) * 2;
    return h;
  }

  /* The clearing sits at the MEAN of the ground it replaces, so it beds into the
   * landscape instead of cutting a step. Snapped to a whole 25 cm, because a
   * building put down on it should land on a round number. */
  let flatY = 0;
  if (flatR > 0) {
    let sum = 0, n = 0;
    const rad = flatR * (W / 2);
    for (let j = -2; j <= 2; j++) {
      for (let i = -2; i <= 2; i++) {
        if (i * i + j * j > 4) continue;                 // stay inside the circle
        sum += preFlat(fcx + (i * rad) / 2, fcz + (j * rad) / 2);
        n++;
      }
    }
    flatY = Math.round((sum / n) * 4) / 4;
  }

  function rawHeight(wx, wz) {
    const h = preFlat(wx, wz);
    if (flatR <= 0) return h;
    const w = edges === 'tile' ? skirtWeight(wx - ox, wz - oz, W) : 1;
    return lerp(h, flatY, flatMask(wx, wz) * w);
  }
  /* AUTOMATIC FLAT AREAS.
   *
   * The rest of the catalogue is FLAT-BOTTOMED. A building, a road tile, a
   * plaza slab and a wall module all assume they are put down on level ground,
   * because that is what a floor tile is. Procedural terrain that is level
   * nowhere is terrain none of those parts can stand on: one corner floats, or
   * the near edge buries itself, and the buyer is left levelling ground by hand
   * for every piece they place. That makes the generator a liability rather
   * than the thing the kit sits on.
   *
   * So flat areas are not an optional extra, they are part of what terrain owes
   * the kit. They are FOUND rather than placed: the flattest low-slope spots
   * the terrain already has get levelled the rest of the way, so a building
   * site looks like somewhere a builder would have chosen instead of a rectangle
   * stamped through a hillside.
   *
   * Snapped to the kit's own module where it has one, so a 4 m tile run lands on
   * the pad edge rather than half a tile over it.
   */
  const flatN = Math.max(0, Math.round(o.flats ?? 0));
  if (flatN > 0) {
    const snap = o.flatSnap || 4;                       // the kit's module, usually
    const size = Math.max(snap, Math.round((o.flatSize ?? 16) / snap) * snap);
    // Stay clear of the seam: the pad plus its ramp must not reach the skirt.
    const lo = SKIRT + padBlend + size / 2;
    const hi = W - lo;
    const cand = [];
    if (hi > lo) {
      for (let k = 0; k < 160; k++) {
        // Snapped candidate centres, so the pad's EDGES land on module lines.
        const cxl = Math.round((lo + hash2(k, 17, seed) * (hi - lo)) / snap) * snap + (size / 2) % snap;
        const czl = Math.round((lo + hash2(k, 83, seed + 5) * (hi - lo)) / snap) * snap + (size / 2) % snap;
        if (cxl < lo || cxl > hi || czl < lo || czl > hi) continue;
        const wx = ox + cxl, wz = oz + czl;
        if (edges === 'island' && islandMask(cxl, czl, seed, W) < 0.9) continue;  // not on the rim
        /* And not in the river. A pad levels the ground it covers, so one laid
         * across a watercourse flattens the channel and the water spreads out
         * over the whole pad as a rectangular lagoon. */
        if (o.flatAvoid && o.flatAvoid(ox + cxl, oz + czl, size / 2 + padBlend)) continue;
        // Roughness: how far the ground already departs from its own mean here.
        let sum = 0, n = 0, mn = Infinity, mx = -Infinity;
        for (let a = -1; a <= 1; a++) {
          for (let b = -1; b <= 1; b++) {
            const h = rawHeight(wx + a * size / 2, wz + b * size / 2);
            sum += h; n++;
            if (h < mn) mn = h;
            if (h > mx) mx = h;
          }
        }
        cand.push({ x: wx, z: wz, mean: sum / n, spread: mx - mn });
      }
    }
    cand.sort((a, b) => a.spread - b.spread);
    const gap = size + padBlend * 2;
    for (const c of cand) {
      if (pads.length >= flatN) break;
      if (pads.some((p) => Math.abs(p.x - c.x) < gap && Math.abs(p.z - c.z) < gap)) continue;
      pads.push({ x: c.x, z: c.z, w: size, d: size, y: Math.round(c.mean * 4) / 4, auto: true });
    }
  }

  for (const p of pads) {
    if (p.y === undefined || p.y === null) p.y = Math.round(rawHeight(p.x, p.z) * 4) / 4;
  }

  /** The full height field, pads included. The mesh and heightAt() share it, so
   *  a part placed with heightAt() sits on the ground and not near it. */
  function sampleHeight(wx, wz) {
    let h = rawHeight(wx, wz);
    for (const p of pads) {
      const w = padWeight(wx, wz, p, padBlend);
      if (w > 0) h = lerp(h, p.y, w);
    }
    return h;
  }

  /* The FINISHED ground, handed to whoever computes a water line.
   *
   * A water level worked out from the kit's own feature functions is a level
   * measured against a surface that does not exist: terrace snapping, erosion,
   * the clearing and the pads all move the ground afterwards, by metres. A pool
   * whose level was read off the pre-shape height then stands proud of the
   * ground beside it, which is exactly what the owner photographed. Anything
   * that has to compare water against land must compare it against THIS. */
  ctx.groundAt = sampleHeight;

  /* --------------------------------------------------------- vertex grid */

  const N = W / res;                          // quads per side
  const S = N + 1;                            // vertices per side
  const hs = new Float64Array(S * S);
  const mask = edges === 'island' ? new Float64Array(S * S) : null;
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const wx = ox + i * res, wz = oz + j * res;
      hs[j * S + i] = sampleHeight(wx, wz);
      if (mask) mask[j * S + i] = islandMask(i * res, j * res, seed, W);
    }
  }

  /* --------------------------------------------------------------- mesh */

  const pos = [];
  const col = [];
  const vx = (i) => ox + i * res;
  const vz = (j) => oz + j * res;
  const vy = (i, j) => hs[j * S + i];

  /* What the height bands are measured against.
   *
   *  'relief' (the default) bands by height ABOVE THE NATURAL FLOOR, so sand is
   *  wherever the kit added nothing, crust is on what it raised and the dark
   *  band is what it cut. Absolute height cannot express that: the same chunk
   *  slopes 10 m across its own width, so a fixed set of world heights paints
   *  one half of it as summit and the other as trench regardless of what the
   *  kit actually built there. 'height' stays available for a kit whose colour
   *  really is depth (a snow line, a tide mark). */
  const byRelief = (o.bandBy ?? 'relief') === 'relief';

  /* EDGE COLOUR BLENDING between neighbouring kits.
   *
   * Height must match exactly at a seam; colour must not. Two kits meeting on a
   * hard line reads as a biome border, which is often right, but a reef running
   * into a beach wants to fade. Colour has no geometric consequence, so unlike
   * height it is free to know about its neighbour: the assembler passes the tone
   * on the other side and each block blends toward it.
   *
   * THE WEIGHT REACHES 0.5 AT THE SEAM, NOT 1, and that is the whole trick. At 1
   * each block would paint the seam entirely in its NEIGHBOUR's colour, which
   * swaps the two rather than blending them and leaves a hard line in exactly
   * the same place. At 0.5 both sides arrive at the same half-and-half mix, so
   * the colour is continuous across the join without either block knowing what
   * the other actually computed.
   *
   * A side may be given either a TONE or the neighbour's own colour FUNCTION:
   *
   *   blend: { east: [r,g,b],                 width: 14 }   // approximate
   *   blend: { east: neighbour.colorAt,       width: 14 }   // exact
   *
   * The tone is cheap and gets most of the way (measured on a reef meeting a
   * forest: the seam difference drops from 0.575 to 0.078). It cannot reach zero
   * because each side blends toward the OTHER's average ground rather than
   * toward what the other actually painted at that spot, and at the seam the
   * local colour is often a cliff or a crack rather than ground.
   *
   * The function is exact. Both sides then compute lerp(mine, theirs, 0.5) from
   * the same two values and land on the same colour to the bit.
   */
  const blend = o.blend ?? null;
  const blendW = blend ? (blend.width ?? 14) : 0;
  function blended(c, wx, wz, hy, ny) {
    if (!blend || blendW <= 0) return c;
    const lx = wx - ox, lz = wz - oz;
    let out = c;
    /* The neighbour is asked about the MIRRORED point, not this one.
     *
     * Colour is decided per face from its centroid, and the two blocks' edge
     * faces have centroids on opposite sides of the line: 127.5 here, 128.5
     * there. Asking the neighbour about 127.5 and letting it ask us about 128.5
     * compares two different places, and the seam stayed 0.024 apart however
     * exact the rest of the arithmetic was. Mirroring makes both sides mix the
     * SAME pair of points at the same weight, so they agree exactly. */
    const sides = [
      ['west', lx, [2 * ox - wx, wz]],
      ['east', W - lx, [2 * (ox + W) - wx, wz]],
      ['north', lz, [wx, 2 * oz - wz]],
      ['south', W - lz, [wx, 2 * (oz + W) - wz]],
    ];
    for (const [side, d, mirror] of sides) {
      const other = blend[side];
      if (!other || d >= blendW || d < 0) continue;
      const t = typeof other === 'function' ? other(mirror[0], mirror[1]) : other;
      if (!t) continue;
      const w = 0.5 * smooth(1 - d / blendW);
      out = [lerp(out[0], t[0], w), lerp(out[1], t[1], w), lerp(out[2], t[2], w)];
    }
    return out;
  }

  function faceColor(cxw, czw, hy, ny) {
    // Features paint last-wins, so a crack drawn after a rock formation reads as
    // a crack. A feature that returns nothing leaves the height bands alone.
    for (let k = features.length - 1; k >= 0; k--) {
      const c = features[k].paint?.(cxw, czw, hy, ny, ctx);
      if (c) return blended(c, cxw, czw, hy, ny);
    }
    if (cliff && ny < cliffCos) return blended(cliff, cxw, czw, hy, ny);
    /* Relief is measured against the ground the CLEARING REPLACED, not against
     * the bare world field. Levelling moves the surface away from that field by
     * design, so banding on the raw difference paints the clearing as trench on
     * one side and summit on the other: a village site came out as a brown mud
     * pit ringed in meadow. Adding back how far the clearing moved the ground
     * restores the colour the terrain had there, which is what a levelled site
     * should look like. Outside the clearing the correction is exactly zero. */
    const lift = flatR > 0 ? preFlat(cxw, czw) - rawHeight(cxw, czw) : 0;
    const v = byRelief ? hy - baseHeight(cxw, czw, seed) + lift : hy;
    for (const b of bands) if (v <= b.upTo) return blended(b.color, cxw, czw, hy, ny);
    return blended(bands[bands.length - 1].color, cxw, czw, hy, ny);
  }

  function emitTri(ax, ay, az, bx, by, bz, cxx, cy, cz2) {
    /* Flat shading is the house look, and the colour is part of it: one tone per
     * FACE, decided from its own centroid and normal.
     *
     * Per-VERTEX colour was tried, so that height bands would blend across a
     * triangle instead of stepping at its edge. It is worse. The gradients read
     * as low quality against a catalogue of crisp flat facets — the whole look
     * depends on every face being one flat colour, and a terrain that softens
     * them stops matching the models standing on it (owner, 2026-08-11). The
     * banding staircase it was meant to fix is better fixed with the bands
     * themselves, or with a finer pitch.
     *
     * REVISITED 2026-09-20, and the two decisions do not conflict. What failed
     * above was a gradient inside a FLAT-shaded triangle. Shown three renders of
     * the Space Base ground side by side (/bench.php, "Look tests", 3a-3c), the
     * owner chose smooth NORMALS with colour blended at the vertex, never across
     * a crease: with smooth shading it is a colour per FACE that looks wrong (it
     * reads as tiles), and ground is the one thing here that is not an object,
     * so its facets are tessellation showing rather than style. The parts keep
     * theirs. That treatment is applied AFTER this function, at run time, by
     * softenTerrain() in public/stage.mjs (buildKit does it to a kit's terrain
     * by default), so this core still emits one flat colour per face and every
     * published terrain, seam check and store render is unchanged. Moving it in
     * here means regenerating and re-rendering every kit's terrain and teaching
     * bin/terrain-check.mjs that seam colours now agree per vertex: a job to do
     * on purpose, not as a side effect. */
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const wx2 = cxx - ax, wy = cy - ay, wz2 = cz2 - az;
    let nx = uy * wz2 - uz * wy, ny = uz * wx2 - ux * wz2, nz = ux * wy - uy * wx2;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    ny /= len;
    const c = faceColor((ax + bx + cxx) / 3, (az + bz + cz2) / 3, (ay + by + cy) / 3, ny);
    pos.push(ax, ay, az, bx, by, bz, cxx, cy, cz2);
    for (let k = 0; k < 3; k++) col.push(c[0], c[1], c[2]);
  }

  const kept = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (mask) {
        // A quad survives if any corner is inside the rim; that keeps the
        // outline ragged at quad scale instead of eroding it to a soft circle.
        const m = Math.max(mask[j * S + i], mask[j * S + i + 1], mask[(j + 1) * S + i], mask[(j + 1) * S + i + 1]);
        if (m <= 0) continue;
      }
      kept[j * N + i] = 1;
    }
  }

  /* The outline, needed BEFORE any face is emitted because it is what sets how
   * deep the island goes. A directed edge is on the outline when its reverse is
   * not owned by any kept quad; using DIRECTED edges also hands us the outward
   * side for free, so the wall never comes out inside-out. */
  const key = (i0, j0, i1, j1) => `${i0},${j0},${i1},${j1}`;
  const dir = new Set();
  const outline = [];
  let floorAt = null;
  if (edges === 'island') {
    /* Trim spurs: quads hanging off the body by a single edge, plus quads that
     * are alone entirely. They look like stray teeth on the silhouette, and they
     * are also unbuildable — a one-quad tab makes the outline run out and back
     * along the same line, which is a polygon with no area, and no triangulation
     * of it exists that is not degenerate. Two passes clears the tabs a radial
     * mask actually produces without eating into the landmass. */
    const nbrs = (i, j) =>
      (i > 0 && kept[j * N + i - 1] ? 1 : 0) + (i < N - 1 && kept[j * N + i + 1] ? 1 : 0) +
      (j > 0 && kept[(j - 1) * N + i] ? 1 : 0) + (j < N - 1 && kept[(j + 1) * N + i] ? 1 : 0);
    for (let pass = 0; pass < 2; pass++) {
      const drop = [];
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        if (kept[j * N + i] && nbrs(i, j) < 2) drop.push(j * N + i);
      }
      if (!drop.length) break;
      for (const k of drop) kept[k] = 0;
    }

    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        if (!kept[j * N + i]) continue;
        dir.add(key(i, j, i, j + 1));
        dir.add(key(i, j + 1, i + 1, j + 1));
        dir.add(key(i + 1, j + 1, i + 1, j));
        dir.add(key(i + 1, j, i, j));
      }
    }
    for (const e of dir) {
      const [i0, j0, i1, j1] = e.split(',').map(Number);
      if (dir.has(key(i1, j1, i0, j0))) continue;   // interior: shared by two quads
      outline.push([i0, j0, i1, j1]);
    }
    /* The underside is a constant-thickness slab following the SHARED FIELD, not
     * a flat plate at one height.
     *
     * Two earlier tries were worse. Measured from the lowest point anywhere in
     * the chunk, a single 11 m fissure dragged the base down with it and the
     * island rendered as a tall grey block with terrain on the lid. Measured
     * from the lowest point on the RIM, that fixed the reef but not the forest,
     * whose chunk slopes 11 m across its own width: the plate sat under the low
     * corner, so the wall under the high corner was 11 m tall and the skirt was
     * still 60% of the picture.
     *
     * Hanging the base off baseHeight() instead gives a slab of even thickness
     * that tilts with the ground, which is what a piece of world cut out of the
     * world actually looks like. It also gives features a well-defined floor:
     * they may cut into the slab but not through it. */
    /* The slab follows the FLATTENED surface, not the bare field. Hung off
     * baseHeight alone, a fully flattened island came out as a wedge: a level
     * lawn on top of an underside still tilting with the world. */
    floorAt = (wx, wz) => baseHeight(wx, wz, seed) - skirtDepth;
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        const lo = floorAt(ox + i * res, oz + j * res) + 0.4;
        if (hs[j * S + i] < lo) hs[j * S + i] = lo;
      }
    }
  }

  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (!kept[j * N + i]) continue;
      const a = [vx(i), vy(i, j), vz(j)];
      const b = [vx(i), vy(i, j + 1), vz(j + 1)];
      const c = [vx(i + 1), vy(i + 1, j + 1), vz(j + 1)];
      const d = [vx(i + 1), vy(i + 1, j), vz(j)];
      emitTri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      emitTri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    }
  }

  /* ------------------------------------------------------------- water */

  /* A WATER SURFACE, not a blue stripe painted on the bed.
   *
   * The stream used to be a colour returned by the feature's paint(), which put
   * the water tone on the sloping, faceted floor of the cut. That reads as a
   * jagged blue sawtooth, because it IS the terrain: every facet of the bank
   * catches the light at a different angle and the "water" zigzags with them.
   * Real water is a separate surface with its own plane, and that is the whole
   * fix — it is not a triangles-versus-quads problem. Every renderer draws
   * triangles in the end, and two triangles of a flat quad shade identically;
   * what made it look bad was the surface being the wrong shape, not the wrong
   * primitive.
   *
   * `water.levelAt(x, z, ctx)` returns the water SURFACE height, which for a
   * stream is the valley floor it would have had without the cut. So the surface
   * runs downhill with the valley and stays dead level across it, which is what
   * water does.
   */
  const wpos = [], wcol = [];
  if (o.water) {
    const wcolor = o.water.color ?? [0.2, 0.5, 0.6];
    /* SWELL. A sea at one exact height is a sheet of glass, and the giveaway is
     * that it reads as a lid rather than as water. A few centimetres of noise on
     * the level is enough for the facets to catch the light unevenly, which is
     * all a low-poly sea needs. It is on the LEVEL, not on the mesh, so the
     * shoreline moves with it and the surface stays continuous. */
    const swell = o.water.swell ?? 0;
    const swellScale = o.water.swellScale ?? 9;
    const base = typeof o.water.levelAt === 'function'
      ? (x, z) => o.water.levelAt(x, z, ctx)
      : () => Number(o.water.level ?? 0);
    const levelAt = swell > 0
      ? (x, z) => base(x, z) + (fbm(x / swellScale, z / swellScale, seed + 9091, 2) - 0.5) * 2 * swell
      : base;
    const drop = o.water.drop ?? 0.04;   // sit a hair under the surface line

    /* The water level lives on the VERTEX GRID, not per quad.
     *
     * Both other ways were tried and both are visibly wrong. Sampling a level
     * per CORNER of each quad independently lets neighbouring quads tilt
     * opposite ways wherever the level function steps, and throws bright
     * vertical shards out of the surface. Sampling ONE level per quad fixes the
     * shards and breaks the sheet instead: adjacent quads sit at slightly
     * different heights with nothing joining them, so the river renders as a
     * checkerboard of floating tiles with the bed showing through the gaps.
     *
     * A shared vertex grid is the only arrangement that is both continuous and
     * flat: two quads meeting at an edge use the same two heights for it, by
     * construction.
     */
    const SENT = -1e5;
    const wl = new Float64Array(S * S);
    const blocked = new Uint8Array(S * S);   // ground water may never reach
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        /* No water inside the CLEARING. Levelling a town site raises the ground
         * through whatever watercourse ran across it, and the water surface,
         * which follows the river's own traced elevation, is then left perched
         * over the new ground as a bright sheet standing on edge. Filling the
         * channel is what levelling a site does anyway. Faded with the same mask
         * as the clearing, so the river thins out as it reaches it rather than
         * being chopped. */
        const dry = flatR > 0 ? flatMask(vx(i), vz(j)) : 0;
        if (dry > 0.5) blocked[j * S + i] = 1;
        const L = dry > 0.5 ? SENT : levelAt(vx(i), vz(j)) - drop;
        wl[j * S + i] = L <= SENT ? SENT : L;
      }
    }
    /* THE DRAIN — the guarantee, as opposed to the good intention.
     *
     * Everything above trusts `levelAt` to hand back a level the ground can
     * hold. A kit can measure that carefully (this one caps each pool at its
     * crater's own spill point) and still be wrong, because a level function
     * only ever looks at its own feature: terracing steps the whole block by
     * 4 m, a pad levels twenty metres of it, the clearing drops the middle, and
     * the barrier that actually decides where a pool drains can be further away
     * than any of them looked.
     *
     * So the surface is drained here, against the finished vertex grid, where
     * there is nothing left to be wrong about. Each pool is flooded outward at
     * its own level, THROUGH ground the level covers and without caring whether
     * the level function claimed water there — because that is precisely how a
     * pool escapes: over ground its author never sampled. The flood stops on
     * ground that stands above the level, and the LOWEST of those stopping
     * points is where the pool would really run out; the surface drops to just
     * under it. Lowering a level shrinks the body, which can expose a lower rim
     * still, so it runs to a fixed point — two or three passes in practice.
     *
     * AND THE BODY KEEPS THE GROUND IT FLOODED. This is the half that actually
     * removes the wall, and it took a measurement to see: lowering alone leaves
     * the SURFACE where the level function drew it, which on the terraced block
     * was the crater's own bowl, while the ground it covers carries on past that
     * at the same height. The sheet then ends in mid air a metre and a half over
     * a level bench that is plainly under it. Water fills what it reaches, so
     * every flooded vertex gets the level, and the sheet can only end where the
     * ground has risen through it — which is what a shoreline is.
     *
     * A pool that escapes further than `spread` metres is not standing water at
     * all, it is a sheet lying across the countryside, and it is emptied rather
     * than lowered. That case is a level measured against ground that has since
     * been terraced or levelled out from under it.
     *
     * A pool is the case this is right for and a RIVER is the case it is wrong
     * for: a watercourse is one connected body from source to mouth and flatting
     * it to its lowest point would empty the whole valley. `pools: true` is how
     * a kit says its water is standing water. */
    if (o.water.pools) {
      const reach = Math.ceil((o.water.spread ?? 30) / res);
      const cap = reach * reach * 4;
      const stack = [];
      /* Where the ground itself STOPS — the block boundary, and on an island the
       * ragged rim where quads were thrown away. A pool that reaches one of
       * these has nothing holding it in: it pours off the cut edge. There is no
       * level low enough to fix that, so the pool is emptied rather than
       * lowered, which is also what stops a sheet from ending in the air over
       * the skirt. */
      const spillsOff = new Uint8Array(S * S);
      for (let j = 0; j < S; j++) {
        for (let i = 0; i < S; i++) {
          let open = 0;
          for (const [a, b] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) {
            if (a < 0 || b < 0 || a >= N || b >= N || !kept[b * N + a]) open = 1;
          }
          spillsOff[j * S + i] = open;
        }
      }
      for (let iter = 0; iter < 8; iter++) {
        const seen = new Int32Array(S * S).fill(-1);
        let changed = false, comp = 0;
        for (let s0 = 0; s0 < S * S; s0++) {
          if (seen[s0] >= 0 || wl[s0] <= SENT || hs[s0] >= wl[s0]) continue;
          const level = wl[s0];
          const cells = [];
          let barrier = Infinity, deepest = Infinity, escaped = false;
          seen[s0] = comp; stack.length = 0; stack.push(s0);
          while (stack.length) {
            const c = stack.pop();
            cells.push(c);
            if (hs[c] < deepest) deepest = hs[c];
            if (cells.length > cap || spillsOff[c]) { escaped = true; break; }
            const i = c % S, j = (c - i) / S;
            for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
              if (a < 0 || b < 0 || a >= S || b >= S) continue;
              const d = b * S + a;
              if (blocked[d]) continue;                         // a wall, not a rim
              if (hs[d] < level) {
                if (seen[d] < 0) { seen[d] = comp; stack.push(d); }
              } else if (hs[d] < barrier) barrier = hs[d];      // the dry rim
            }
          }
          comp++;
          /* maxDepth belongs on the LEVEL, not on the individual quad. Rejecting
           * quads for being too deep cuts a hole in the middle of a surface that
           * carries on around it, and the cut edge stands over the deep ground it
           * refused to cover — a wall of water, which is the very thing this
           * whole pass is about. Lowering the body until it is nowhere deeper
           * than the cap shrinks it from its own shoreline instead. */
          const target = escaped ? SENT
            : Math.min(level, barrier - 0.05, deepest + (o.water.maxDepth ?? 4));
          for (const c of cells) {
            const now = target <= SENT ? SENT : target;
            if (wl[c] !== now && (wl[c] > now || wl[c] <= SENT)) { wl[c] = now; changed = true; }
          }
        }
        if (!changed) break;
      }
    }

    /* A vertex just outside the water's reach still belongs to a quad that is
     * half under water, and it needs a height. Grown from its wet neighbours,
     * a couple of rings out, which is enough for the shoreline fringe.
     *
     * A GROWN LEVEL IS A HEIGHT, NOT A CLAIM THAT THERE IS WATER HERE, and the
     * two were being conflated. The grown value is the pool's own level carried
     * outward past the last place the level function said anything, so on the
     * downhill side of a bowl it lands on ground that is lower still — and the
     * wetness test, which only asks "is the ground under the level", then
     * counted those vertices as open water. The pool crawled two rings out over
     * the lip and stopped in mid air, a flat sheet standing above the field
     * beside it (the owner's screenshot). Grown vertices are recorded and are
     * allowed to CLOSE a quad, never to flood one. */
    const grown = new Uint8Array(S * S);
    for (let pass = 0; pass < 2; pass++) {
      const next = wl.slice();
      for (let j = 0; j < S; j++) {
        for (let i = 0; i < S; i++) {
          if (wl[j * S + i] > SENT) continue;
          let sum = 0, n = 0;
          for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
            if (a < 0 || b < 0 || a >= S || b >= S) continue;
            const v = wl[b * S + a];
            if (v > SENT) { sum += v; n++; }
          }
          if (n) { next[j * S + i] = sum / n; grown[j * S + i] = 1; }
        }
      }
      wl.set(next);
    }
    /* One smoothing pass over the finished level field. A water surface that
     * changes height quickly between neighbouring vertices renders as a steep
     * facet, and a steep facet in a smooth material catches the key light as a
     * white shard — which is exactly what the outside of the bends looked like.
     * Averaging with the valid neighbours costs nothing and the shoreline moves
     * by centimetres. */
    {
      const sm = wl.slice();
      for (let j = 0; j < S; j++) {
        for (let i = 0; i < S; i++) {
          if (wl[j * S + i] <= SENT) continue;
          let sum = wl[j * S + i], n = 1;
          for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
            if (a < 0 || b < 0 || a >= S || b >= S) continue;
            const v = wl[b * S + a];
            if (v > SENT) { sum += v; n++; }
          }
          sm[j * S + i] = sum / n;
        }
      }
      wl.set(sm);
    }

    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        if (!kept[j * N + i]) continue;
        const corner = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
        let wet = 0, known = 0, leaks = 0;
        for (const [a, b] of corner) {
          const L = wl[b * S + a];
          if (L <= SENT) continue;
          known++;
          if (vy(a, b) >= L) continue;
          // Under the level. Where the level was MEASURED that is open water;
          // where it was only grown outward it is the surface running past its
          // own shore onto lower ground, which is the perch the owner caught.
          if (grown[b * S + a]) leaks++; else wet++;
        }
        /* Two of four is the shoreline: fewer and the quad is bank, more and it
         * is open water. Taking any-corner-wet floods the bank instead.
         *
         * EXCEPT ON A DRAINED POOL, where one is enough and two leaves a hole.
         * The two-corner rule assumes a shore shallow enough that the quad
         * before the waterline is half wet, and a terraced or cut bank is not:
         * the ground climbs four metres in one quad, so the last cell has a
         * single submerged corner, fails the test, and the sheet stops a metre
         * short of the bank with its edge standing over ground that is plainly
         * under water. Extending it costs nothing — over the dry corners the
         * surface is below the ground and the terrain draws over it — and it is
         * only safe here because the drain has already proved the level is one
         * the ground can hold. */
        if (wet < (o.water.pools ? 1 : 2) || known < 4 || leaks) continue;
        /* And no perched water. A hollow that happens to sit near the course but
         * well below it would otherwise fill to the channel's level and read as
         * a flooded field rather than a river. */
        let deepest = 0;
        for (const [a, b] of corner) deepest = Math.max(deepest, wl[b * S + a] - vy(a, b));
        /* A SEA is unbounded: the seabed can be twenty metres down and the
         * surface is still the surface. maxDepth exists for a river, where water
         * perched in a hollow far from the channel reads as a flooded field. */
        if (deepest > (o.water.maxDepth ?? 4)) continue;
        const P = corner.map(([a, b]) => [vx(a), wl[b * S + a], vz(b)]);
        wpos.push(...P[0], ...P[1], ...P[2]);
        wpos.push(...P[0], ...P[2], ...P[3]);
        for (let q = 0; q < 6; q++) wcol.push(wcolor[0], wcolor[1], wcolor[2]);
      }
    }
  }

  /* ------------------------------------------------------- island skirt */

  if (edges === 'island') {
    const side = o.skirtColor ?? bands[0].color;
    /* The base ring is pulled INWARD, so the sides lean under the landmass
     * instead of dropping as a vertical extrusion. A straight prism reads as a
     * cookie cutter no matter how good the terrain on its lid is; the batter is
     * most of what makes this look like a piece of ground that was lifted out.
     * For a directed outline edge, (dz, -dx) is the inward perpendicular. */
    /* WALLS drop straight down from the outline to the slab floor.
     *
     * They used to lean inward, which looked better on a tall skirt and stopped
     * mattering once the slab became a constant thickness that follows the
     * ground: a 2.5 m rim reads as a slice cut out of the world whether or not
     * it is battered. What the batter cost was the underside. A tapered ring no
     * longer matches the quad grid, so the cap had to be triangulated from the
     * ring itself, and every triangulation of a 128 m blob from its own boundary
     * produces slivers — a centroid fan makes them 60 m long and 1 m wide, which
     * is what the owner found radiating out of the bottom of the reef.
     *
     * Straight walls keep the bottom ON THE GRID, so the cap is just quads.
     */
    for (const [i0, j0, i1, j1] of outline) {
      const ax = vx(i0), az = vz(j0), ay = vy(i0, j0), aby = floorAt(ax, az);
      const bx = vx(i1), bz = vz(j1), by = vy(i1, j1), bby = floorAt(bx, bz);
      // (a, aDown, bDown) + (a, bDown, b) faces outward for this winding.
      pos.push(ax, ay, az, ax, aby, az, bx, bby, bz);
      pos.push(ax, ay, az, bx, bby, bz, bx, by, bz);
      for (let k = 0; k < 6; k++) col.push(side[0], side[1], side[2]);
    }

    /* The underside, on the same grid as the top, ONE QUAD PER CELL.
     *
     * Merging each row into runs is the obvious saving and it is wrong here: the
     * slab floor follows the world, so a run's single long edge does not lie
     * along the per-cell edges the walls were built from. It measured 374
     * unpaired edges, which is 374 hairline gaps around the rim. Runs would only
     * be safe under a dead-flat plate, and a flat plate is what made the island
     * read as a block sitting on sloping ground in the first place. */
    const under = o.underColor ?? side;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        if (!kept[j * N + i]) continue;
        const x0 = vx(i), x1 = vx(i + 1), z0 = vz(j), z1 = vz(j + 1);
        const h = (x, z) => floorAt(x, z);
        // Reversed against the top faces, so the normal points down.
        pos.push(x0, h(x0, z0), z0, x1, h(x1, z1), z1, x0, h(x0, z1), z1);
        pos.push(x0, h(x0, z0), z0, x1, h(x1, z0), z0, x1, h(x1, z1), z1);
        for (let k = 0; k < 6; k++) col.push(under[0], under[1], under[2]);
      }
    }
  }

  /* ------------------------------------------------------------ queries */

  /** The height a caller should place something at. Identical to the mesh,
   *  including the island's base-plate clamp: a query that disagreed with the
   *  geometry would drop a prop through the floor of a fissure. */
  const groundAt = floorAt
    ? (wx, wz) => Math.max(sampleHeight(wx, wz), floorAt(wx, wz) + 0.4)
    : sampleHeight;

  function slopeAt(wx, wz) {
    const e = res / 2;
    const hx = groundAt(wx + e, wz) - groundAt(wx - e, wz);
    const hz = groundAt(wx, wz + e) - groundAt(wx, wz - e);
    const nx = -hx, nz = -hz, ny = 2 * e;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    return Math.acos(clamp(ny / len, -1, 1)) * (180 / Math.PI);
  }

  /** Deterministic placement points, so a composition that scatters 40 rocks
   *  puts them in the same 40 places on every build. */
  function scatter(n, opt = {}) {
    const maxSlope = opt.maxSlope ?? 18;
    const minSlope = opt.minSlope ?? 0;
    const inset = opt.inset ?? 2;
    const avoidPads = opt.avoidPads !== false;
    const sseed = (opt.seed ?? seed) | 0;
    const out = [];
    for (let k = 0; k < n * 60 && out.length < n; k++) {
      const wx = ox + inset + hash2(k, 91, sseed) * (W - 2 * inset);
      const wz = oz + inset + hash2(k, 173, sseed + 31) * (W - 2 * inset);
      if (mask && islandMask(wx - ox, wz - oz, seed, W) <= 0.35) continue;
      if (avoidPads && pads.some((p) => padWeight(wx, wz, p, padBlend) > 0)) continue;
      const s = slopeAt(wx, wz);
      if (s < minSlope || s > maxSlope) continue;
      const y = groundAt(wx, wz);
      if (opt.minY !== undefined && y < opt.minY) continue;
      if (opt.maxY !== undefined && y > opt.maxY) continue;
      out.push({ x: wx, y, z: wz, slope: s, rot: hash2(k, 407, sseed + 77) * Math.PI * 2 });
    }
    return out;
  }

  /* ---------------------------------------------------- placement queries */

  /* WHERE CAN I BUILD? The question a town, a farm or a depot actually asks, and
   * the one a height field answers badly on its own: sampling heightAt() a few
   * times tells you nothing about whether a 20 m building will sit level.
   *
   * Scans the block for square footprints whose ground varies less than
   * `maxDrop` from corner to corner, largest first, and returns the ones that do
   * not overlap. A caller gets somewhere to put a village without knowing
   * anything about noise, features or how this kit builds its relief.
   *
   * Cached coarse grid, because the honest version is unusable: four footprint
   * sizes scanned at 2 m over a 128 m block is about 400,000 height samples, and
   * a height sample here runs the kit's features and its river. Sampling once
   * into a grid and scanning THAT is the same answer for a thousandth of the
   * work.
   */
  function flatAreas(opt = {}) {
    const maxDrop = opt.maxDrop ?? 0.75;
    const want = opt.count ?? 12;
    const minSize = opt.minSize ?? 8;
    const step = Math.max(res, 2);
    const G = Math.floor(W / step) + 1;
    const grid = new Float64Array(G * G);
    for (let j = 0; j < G; j++) {
      for (let i = 0; i < G; i++) grid[j * G + i] = groundAt(ox + i * step, oz + j * step);
    }
    const at = (i, j) => grid[clamp(j, 0, G - 1) * G + clamp(i, 0, G - 1)];

    const sizes = [];
    for (let sz = Math.min(48, Math.floor(W / 3)); sz >= minSize; sz = Math.floor(sz / 1.5)) sizes.push(sz);
    const found = [];
    for (const size of sizes) {
      const half = size / 2 / step;
      for (let j = half; j + half < G; j += 1) {
        for (let i = half; i + half < G; i += 1) {
          let lo = Infinity, hi = -Infinity;
          // 5x5 over the footprint: corners and middle are what decide level.
          for (let b = -2; b <= 2; b++) {
            for (let a = -2; a <= 2; a++) {
              const h = at(Math.round(i + (a * half) / 2), Math.round(j + (b * half) / 2));
              if (h < lo) lo = h;
              if (h > hi) hi = h;
            }
          }
          const drop = hi - lo;
          if (drop > maxDrop) continue;
          const x = ox + i * step, z = oz + j * step;
          // Never straddle the seam: the outer band belongs to the neighbours.
          if (x - size / 2 < ox + SKIRT || x + size / 2 > ox + W - SKIRT) continue;
          if (z - size / 2 < oz + SKIRT || z + size / 2 > oz + W - SKIRT) continue;
          if (mask && islandMask(x - ox, z - oz, seed, W) < 0.95) continue;
          if (opt.avoidWater !== false && o.water) {
            const lv = typeof o.water.levelAt === 'function'
              ? o.water.levelAt(x, z, ctx) : Number(o.water.level ?? 0);
            if (lo < lv) continue;                     // partly under water
          }
          found.push({ x, z, size, y: Math.round(((lo + hi) / 2) * 4) / 4, drop: +drop.toFixed(3) });
        }
      }
    }
    found.sort((a, b) => (b.size - a.size) || (a.drop - b.drop));
    const kept = [];
    for (const f of found) {
      if (kept.length >= want) break;
      const clash = kept.some((k) => Math.abs(k.x - f.x) < (k.size + f.size) / 2
                                  && Math.abs(k.z - f.z) < (k.size + f.size) / 2);
      if (!clash) kept.push(f);
    }
    return kept;
  }

  /** Ground along a straight line, for laying a road, a wall or a bridge: the
   *  heights, the slope between consecutive samples, and whether each point is
   *  under water. A road is chosen by looking at this, not by hoping. */
  function profile(x0, z0, x1, z1, n = 32) {
    const out = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const x = lerp(x0, x1, t), z = lerp(z0, z1, t);
      const y = groundAt(x, z);
      const wet = o.water
        ? y < (typeof o.water.levelAt === 'function' ? o.water.levelAt(x, z, ctx) : Number(o.water.level ?? 0))
        : false;
      const prev = out[out.length - 1];
      const run = prev ? Math.sqrt((x - prev.x) ** 2 + (z - prev.z) ** 2) : 0;
      out.push({ x: +x.toFixed(2), z: +z.toFixed(2), y: +y.toFixed(2),
                 grade: prev && run > 0 ? +(((y - prev.y) / run) * 100).toFixed(1) : 0, wet });
    }
    return out;
  }

  /** The heights along one boundary, in order. The join test compares these
   *  between neighbours; in tile mode they are baseHeight() by construction. */
  function seam(side) {
    const out = new Float64Array(S);
    for (let k = 0; k < S; k++) {
      if (side === 'north') out[k] = hs[0 * S + k];
      else if (side === 'south') out[k] = hs[(S - 1) * S + k];
      else if (side === 'west') out[k] = hs[k * S + 0];
      else out[k] = hs[k * S + (S - 1)];
    }
    return out;
  }

  return {
    positions: new Float32Array(pos),
    colors: new Float32Array(col),
    tris: pos.length / 9,
    // Water is its own surface so the kit can give it its own material, and so
    // it never lands in the terrain's palette measurement as if it were ground.
    waterPositions: new Float32Array(wpos),
    waterColors: new Float32Array(wcol),
    waterTris: wpos.length / 9,
    chunk: CHUNK, span, width: W, res, edges, seed, cx, cz,
    /* The tone a NEIGHBOUR should blend toward: the band covering ordinary
     * ground, which is the one a viewer reads as "what this kit's floor is". */
    groundColor: (bands.find((b) => b.upTo > 0) ?? bands[bands.length - 1]).color,
    /* What this kit paints at a point, BEFORE any edge blending. A neighbour
     * asks this to blend toward; handing back the blended colour instead would
     * make two neighbours each chase the other. */
    colorAt: (wx, wz) => {
      /* Takes ONLY a position, and works out the height and the slope itself. It
       * has to be a pure function of (x, z): a neighbour calls it while shading
       * its own faces, and if the answer depended on the height THAT block
       * happens to have there, the two sides would mix different values and the
       * seam would not close. */
      const hy = groundAt(wx, wz);
      const ny = Math.cos((slopeAt(wx, wz) * Math.PI) / 180);
      for (let k = features.length - 1; k >= 0; k--) {
        const c = features[k].paint?.(wx, wz, hy, ny, ctx);
        if (c) return c;
      }
      if (cliff && ny < cliffCos) return cliff;
      const lift = flatR > 0 ? preFlat(wx, wz) - rawHeight(wx, wz) : 0;   // see faceColor
      const v = byRelief ? hy - baseHeight(wx, wz, seed) + lift : hy;
      for (const b of bands) if (v <= b.upTo) return b.color;
      return bands[bands.length - 1].color;
    },
    pads,
    heightAt: groundAt,
    flatAreas,
    profile,
    slopeAt,
    scatter,
    seam,
  };
}
/* === END TERRAIN CORE === */

/* ------------------------------------------------------------------ palette */

/* Four regions and seasons of the same ordinary place. The kit is neutral by
 * brief, and the regional choice is a knob: a temperate summer, the harvest, a
 * green spring sowing, and a dry southern country of pale dust and red soil. */
const COLORWAYS = {
  'summer-day': {
    town: '#b5b3ad', grass: '#8ba25a', hedge: '#4a5f2c',
    wheat: '#d3a543', barley: '#ecd27a', stubble: '#ae714f', ley: '#adb54a', pasture: '#5f8a36', plough: '#755940',
    bank: '#87827b', water: '#4f7c86',
  },
  'harvest': {
    town: '#afaca4', grass: '#93a05a', hedge: '#52592a',
    wheat: '#c99a3c', barley: '#e3d09a', stubble: '#9f6b4e', ley: '#bcae52', pasture: '#76943e', plough: '#643d31',
    bank: '#87827b', water: '#4f7280',
  },
  'spring-sown': {
    town: '#b5b3ad', grass: '#7ea64a', hedge: '#3e5a26',
    wheat: '#4a7536', barley: '#b9c27a', stubble: '#e3cf3c', ley: '#9cc24e', pasture: '#5aa032', plough: '#5e4630',
    bank: '#87827b', water: '#4f7c86',
  },
  'dry-south': {
    town: '#d8cdb5', grass: '#a59a5a', hedge: '#5a6a3a',
    wheat: '#d8b45a', barley: '#ecdca6', stubble: '#a8805e', ley: '#9fa04e', pasture: '#7f8a46', plough: '#9f553e',
    bank: '#b59f6f', water: '#47729b',
  },
};
export const presets = COLORWAYS;

const ZONES = ['town', 'grass', 'hedge', 'wheat', 'barley', 'stubble', 'ley', 'pasture', 'plough', 'bank', 'water'];

/* ------------------------------------------------------------------- params */

/* Terrain is a horizontal surface and the house 18 degrees barely sees one: the
 * patchwork compresses into stripes and the town terraces into a line. 28 shows
 * the fields as fields and still reads as a three-quarter view. */
export const view = { heroEl: 28 };

export const params = {
  colorway: {
    type: 'choice', default: 'summer-day', label: 'Colorway',
    options: Object.keys(COLORWAYS),
    describe: 'Region and season of the same ground; the geometry is identical in all four. summer-day is a temperate summer with gold wheat, pale barley, muted earth-brown stubble and green ley and pasture round grey made ground; harvest browns the plough and dulls the greens; spring-sown turns the cereals green and puts a yellow flowering crop where the stubble was; dry-south is a southern country of pale dusty made ground, olive hedges and red-brown ploughed soil.',
  },
  edges: {
    type: 'choice', default: 'island', label: 'Edges', affects: 'geometry',
    options: ['island', 'tile'],
    describe: 'island cuts the block to an irregular floating landmass with a clean faceted rim (straight runs of about 6 to 20 m) whose sides drop to a flat-cut underside, which is how one piece of town edge is presented on its own; the brook then ends in a pool about 6 m inside the rim instead of pouring off the cut. tile keeps the full square and forces the outer 4 m to the shared world field, so this block joins any other kit\'s terrain edge to edge with no crack. Switch to tile when you are laying more than one block.',
  },
  res: {
    type: 'choice', default: 1, label: 'Detail', affects: 'geometry',
    options: [4, 2, 1, 0.5],
    describe: 'Metres per quad. 4 is coarse faceted ground, 2 is a mid read, 1 resolves each hedge bank as a ridge and each retaining step between town terraces as a single steep face and is the default; 0.5 is for a single 64 m chunk (a bigger block coarsens back to hold the triangle budget). Two blocks can only be joined at the SAME setting, because differing vertex pitch along a shared edge cannot be closed by any height rule.',
  },
  span: {
    type: 'range', default: 2, min: 1, max: 4, step: 1, label: 'Size', affects: 'geometry',
    describe: 'How many 64 m chunks across the block is: 1 is a single 64 x 64 m chunk (16 x 16 of the kit\'s 4 m modules), 2 is the default 128 m, 4 is 256 x 256 m. Size and detail share one triangle budget, so past 2 the vertex pitch coarsens to hold it. Any size joins any other, because the outer edge still lands on chunk lines and still matches the shared world field there.',
  },
  relief: {
    type: 'range', default: 1, min: 0, max: 1.6, step: 0.05, label: 'Relief', affects: 'geometry',
    describe: 'Overall vertical scale of everything this kit adds over the shared world field. 0 leaves the bare, gently tilted ground with the patchwork painted on it and no terraces, banks, knolls or brook; 1 is the default, knolls 3 m high, the brook 1.6 m deep and hedge banks 0.7 m; 1.6 exaggerates the country landforms by 60%. The town terraces never go beyond dead level, because level is the point of them. Does not move the block edges, which always match the neighbours.',
  },
  town: {
    type: 'range', default: 0.35, min: 0, max: 0.9, step: 0.05, label: 'Built-up share', affects: 'geometry',
    describe: 'Roughly what share of the plots are built-up town rather than fields, averaged over the world (one block can carry more or less, because the town clusters). Each built-up plot is levelled flat at a whole 3 m storey of world height and painted as made ground, with a steep retaining step where it meets a plot on another level. 0 is open country everywhere; 0.35 puts the edge of a town across the default block; 0.9 is nearly all town with a few fields left between.',
  },
  hedges: {
    type: 'range', default: 1, min: 0, max: 1.6, step: 0.05, label: 'Hedge banks', affects: 'geometry',
    describe: 'Height of the earth banks along about three quarters of the field boundaries: 0.7 m high and 3 m across at 1, a ridge of vertices exactly on the module line for the kit\'s hedgerow, fence or stone wall runs, dying away into each field corner where the gate goes. Painted hedge green. 0 removes them and leaves the fields meeting on a painted line.',
  },
  brook: {
    type: 'range', default: 1, min: 0, max: 1.6, step: 0.05, label: 'Brook', affects: 'geometry',
    describe: 'Depth of the meandering stream that crosses the block on a 45 degree bearing to the plot grid: a 5 m flat gravel bed in a channel cut 1.6 m below the ground beside it at 1, with grassed banks and a water sheet 0.5 m deep, the gap the kit\'s 8 to 16 m road bridge spans. Through a raised town plot it cuts deeper, as a walled urban brook. It repeats every 260 m of world on the same bearing. Below about 0.4 it is too shallow to hold water; 0 removes it.',
  },
  knolls: {
    type: 'range', default: 1, min: 0, max: 1.6, step: 0.05, label: 'Knolls', affects: 'geometry',
    describe: 'Height of the grazing knolls in the open country: gated rounded swells about 3 m high at 1 covering roughly a sixth of the country, never inside the town. Any field a knoll reaches is left as pasture, so the hill reads as one green rise through the patchwork. 0 flattens them and those fields go back to the crop draw.',
  },
  terrace: {
    type: 'range', default: 0, min: 0, max: 1, step: 0.05, label: 'Storey stepping', affects: 'geometry',
    describe: 'How hard the COUNTRY ground snaps to the kit\'s 3 m storey, on top of the town plots, which are already level at whole storeys. 0 leaves the fields on the gentle tilt of the world; 1 quantises every height except the brook to whole 3 m levels, so the fields become level shelves too and any part sits dead flat anywhere.',
  },
  pad: {
    type: 'range', default: 0, min: 0, max: 8, step: 1, label: 'Building pad', affects: 'geometry',
    describe: 'Levels one square pad near the middle of the block, in whole 4 m modules of the kit\'s grid: 0 is none, 4 is 16 x 16 m for an apartment tower, 6 is 24 x 24 m for a market hall, 8 is 32 x 32 m for the supermarket. Its edges land on module lines and its level is the ground\'s own height there snapped to 25 cm. It is slid back away from the brook rather than filling it, and capped so its ramp can never reach the 4 m skirt.',
  },
  flatten: {
    type: 'range', default: 0, min: 0, max: 1, step: 0.05, label: 'Level clearing', affects: 'geometry',
    describe: 'Clears a LEVEL AREA IN THE MIDDLE of the block for a whole town centre, and leaves the landscape around it alone. The number is the size: 0 is none, 0.5 is a circle roughly a third of the block across, 1 is as large as it can go without touching the edges. Its rim is soft, it levels the world\'s own slope as well as the kit\'s landforms, and it fills any brook it reaches. The block edges are never touched, so a levelled block still joins its neighbours exactly.',
  },
  erosion: {
    type: 'range', default: 0, min: 0, max: 1, step: 0.05, label: 'Weathering', affects: 'geometry',
    describe: 'Ages the ground: hollows soften and silt up while crests stay sharp, so the knolls slump and the brook banks widen. At 1 it moves the ground by about 3 m either way and lowers the average by around a metre, and it un-levels the town plots, so leave it low under a town. The block edges are untouched at any setting.',
  },
  townGround: {
    type: 'color', default: '#b5b3ad', label: 'Made ground',
    describe: 'Albedo of the levelled built-up plots, compacted grey hardstanding where the kit\'s buildings, roads and pavement tiles go. One flat matte tone; all variation is facet lighting.',
  },
  grass: {
    type: 'color', default: '#8ba25a', label: 'Grass',
    describe: 'Albedo of the ordinary grass that is neither field nor town: brook banks, embankments at the town edge, the occasional town green. The base tone of the countryside.',
  },
  hedge: {
    type: 'color', default: '#4a5f2c', label: 'Hedge bank',
    describe: 'Albedo of the raised hedge banks along the field boundaries, the darkest green on the ground, so the patchwork is outlined from the hero camera.',
  },
  wheat: {
    type: 'color', default: '#d3a543', label: 'Wheat',
    describe: 'Albedo of the fields growing wheat, the ripe deep gold. Never next to a barley field, so the two golds always read as different fields.',
  },
  barley: {
    type: 'color', default: '#ecd27a', label: 'Barley',
    describe: 'Albedo of the barley fields, a pale straw yellow a clear step lighter than the wheat.',
  },
  stubble: {
    type: 'color', default: '#ae714f', label: 'Stubble',
    describe: 'Albedo of the cut stubble fields, a muted earth brown (the palette\'s earth tone), clearly redder and lighter than the ploughed soil and well away from the wheat gold, so a stubble field beside a ripe grain field reads as two fields rather than two clashing oranges; the spring colorway turns it into a yellow flowering crop.',
  },
  ley: {
    type: 'color', default: '#adb54a', label: 'Ley',
    describe: 'Albedo of the sown grass ley, a yellow-green clearly paler than the pasture. Never next to a pasture field.',
  },
  pasture: {
    type: 'color', default: '#5f8a36', label: 'Pasture',
    describe: 'Albedo of the grazed pasture fields and of every field on a knoll, the most vivid green on the ground.',
  },
  plough: {
    type: 'color', default: '#755940', label: 'Ploughed soil',
    describe: 'Albedo of the ploughed fields, bare brown soil, and of the island\'s cut sides and underside, which are the same soil seen from beside.',
  },
  bank: {
    type: 'color', default: '#87827b', label: 'Retaining face',
    describe: 'Albedo of every face steeper than 38 degrees, which is the retaining steps between town terraces and the embankments where the town meets a field, and of the gravel brook bed under the water. Warm grey stone.',
  },
  water: {
    type: 'color', default: '#4f7c86', label: 'Brook water',
    describe: 'Colour of the brook\'s water sheet, level across the channel and falling gently along it with the world.',
  },
};

/* ------------------------------------------------------------------ helpers */

const STEP = 4;              // the kit's grid module, metres
const STOREY = 3;            // the kit's housing storey (style.floor), metres

/* THE PLOT GRID. Columns repeat in 72 m super-columns of 16, 24 and 32 m, the
 * order drawn per super-column, so the field widths vary without any column
 * edge leaving a 8 m line. Rows repeat in 40 m pairs of 16 and 24 m. Aligned,
 * not bricked: across a corner four plots meet, so the blend between levels is
 * an exact bilinear one, and the chessboard rule that keeps neighbouring crops
 * apart holds for every shared boundary. Numbered across the whole world, so a
 * plot has one identity on both sides of any seam. */
const COL_SUPER = 72;
const COL_W = [16, 24, 32];
const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const ROW_SUPER = 40;
const ROW_D = [16, 24];

function colAt(x, c) {
  const s = Math.floor(x / COL_SUPER);
  const perm = PERMS[Math.floor(c.hash2(s, 3, c.seed + 601) * 6) % 6];
  let x0 = s * COL_SUPER;
  for (let k = 0; k < 3; k++) {
    const w = COL_W[perm[k]];
    if (x < x0 + w || k === 2) return { i: s * 3 + k, x0, x1: x0 + w };
    x0 += w;
  }
  return null;
}
function rowAt(z, c) {
  const s = Math.floor(z / ROW_SUPER);
  const flip = c.hash2(s, 5, c.seed + 607) < 0.5;
  const d0 = ROW_D[flip ? 1 : 0];
  const z0 = s * ROW_SUPER;
  if (z < z0 + d0) return { j: s * 2, z0, z1: z0 + d0 };
  return { j: s * 2 + 1, z0: z0 + d0, z1: z0 + ROW_SUPER };
}
function plotAt(x, z, c) {
  const a = colAt(x, c), b = rowAt(z, c);
  return { col: a.i, row: b.j, x0: a.x0, x1: a.x1, z0: b.z0, z1: b.z1 };
}

/* Town share -> gate on the urban field. fbm is spread back out by the core, but
 * not perfectly uniform, so the knob is mapped through the measured quantiles of
 * the 2-octave field (90,000 samples) and a share of 0.35 really means about a
 * third of the plots. */
const FBM_Q = [[0, 0], [0.05, 0.039], [0.1, 0.129], [0.2, 0.248], [0.3, 0.343], [0.4, 0.425], [0.5, 0.505],
  [0.6, 0.584], [0.7, 0.667], [0.8, 0.757], [0.9, 0.876], [0.95, 0.963], [1, 1]];
function quantile(p) {
  for (let k = 1; k < FBM_Q.length; k++) {
    if (p <= FBM_Q[k][0]) {
      const [p0, v0] = FBM_Q[k - 1], [p1, v1] = FBM_Q[k];
      return v0 + (v1 - v0) * (p - p0) / (p1 - p0);
    }
  }
  return 1;
}

/* THE BROOK is placed, not grown: a meander about a straight axis on a 45 degree
 * bearing (along x = -z), repeating every 260 m across it. Two sines of
 * different length so a bend never repeats inside a block, both under 64 m so a
 * block always sees one. The phase is chosen so it crosses the default block
 * about 14 m in front of the middle, leaving the town side behind clear. */
const R2 = Math.SQRT1_2;
const BROOK_PERIOD = 260;
const BROOK_U0 = 872.7;       // across-axis offset of one course, see SITE below
const BROOK_A1 = 6, BROOK_L1 = 58;
const BROOK_A2 = 2.5, BROOK_L2 = 23;
const BROOK_BED = 2.5;       // half width of the flat bed, metres
const BROOK_SLOPE = 0.65;    // bank rise per metre, about 33 degrees: grass holds
const BROOK_DEPTH = 1.6;     // metres below the centreline ground at relief 1
const BROOK_WATER = 0.5;     // depth of water over the bed
const BROOK_KEEP = 7;        // band from the centreline where hedges, knolls and terraces stand back

function brookMeander(a) {
  return BROOK_A1 * Math.sin((2 * Math.PI * a) / BROOK_L1) + BROOK_A2 * Math.sin((2 * Math.PI * a) / BROOK_L2 + 1.3);
}
function brookSlope(a) {
  return BROOK_A1 * (2 * Math.PI / BROOK_L1) * Math.cos((2 * Math.PI * a) / BROOK_L1)
    + BROOK_A2 * (2 * Math.PI / BROOK_L2) * Math.cos((2 * Math.PI * a) / BROOK_L2 + 1.3);
}
/** Distance from the nearest course's centreline, and that centreline point. */
function brookNear(x, z) {
  const a = (x - z) * R2, u = (x + z) * R2;
  const m = brookMeander(a);
  const k = Math.round((u - BROOK_U0 - m) / BROOK_PERIOD);
  const uc = BROOK_U0 + k * BROOK_PERIOD + m;
  const s = brookSlope(a);
  const d = Math.abs(u - uc) / Math.sqrt(1 + s * s);
  return { d, cx: (a + uc) * R2, cz: (uc - a) * R2 };
}

/** Metres INSIDE the core's island mask at a world point (negative outside). The same
 *  arithmetic as the core's islandMask before its clamp, so the brook can end in
 *  a pool short of the cut instead of hanging its water over the skirt. */
function rimInside(wx, wz, c, W) {
  const u = (wx - c.ox) * CHUNK / W, v = (wz - c.oz) * CHUNK / W;
  const dx = u - CHUNK / 2, dz = v - CHUNK / 2;
  const r = Math.sqrt(dx * dx + dz * dz) / (CHUNK / 2);
  const wob = c.fbm(u / 17, v / 17, (c.seed | 0) + 4241, 3);
  return (0.48 + wob * 0.34 - r) * (W / 2);
}

/* THE ISLAND'S EDGE (kit judge, 2026-12-22).
 *
 * The core keeps or drops WHOLE QUADS against its mask, so its rim is a staircase
 * at the vertex pitch and every wall under it a one-pitch notch turned 90 degrees
 * from the next: at span 3, where the budget holds the pitch at 2 m, the island
 * read as cut from voxels in every view. The core block cannot be edited, so the
 * edge is made here, in two steps.
 *
 * islandOutline() is the plan: one closed run of straight facets, 6 to 20 m each,
 * that follows the core's own mask. Necks and tongues narrower than two NECK_R are
 * opened out of it first (a disc of that radius has to fit; what is left over is
 * dropped if it sticks out more than NUB), and it stands RIM_OUT outside the mask,
 * because the core kept any quad with a corner inside and a composition has parts
 * standing on that ground.
 *
 * cutIsland() is the mesh: the core's own top triangles, heights and paint, cut
 * along that plan, with vertical walls down to the core's slab floor and an
 * underside whose edge is the walls' foot. EVERY FACET CORNER IS A GRID VERTEX, so
 * no triangle ever holds a corner in its middle and each is cut by one straight
 * line at most; the wall under a facet is then one true plane, and inside or
 * outside is exact integer arithmetic rather than a tolerance. */
const RIM_OUT = 2.5;         // metres the outline stands outside the mask (less on a single chunk)
const NECK_R = 12;           // metres: radius of the disc a neck or tongue must hold to be kept (less on a small block)
const NUB = 2;               // metres: a bump no longer than this is a corner, not a tongue
const FACET_MIN = 2.8, FACET_MAX = 20;     // facet length: lattice steps, metres
const FACET_COST = 2;        // price of one more facet against following the curve closer
const UNDER_CELL = 8;        // metres: the underside's facets away from the rim

const _outlines = new Map();
/** The island's plan for a block W metres across at vertex pitch R, block-local. */
function islandOutline(W, seed, R) {
  const U = Math.max(R, W > CHUNK ? 2 : 1);          // lattice the corners sit on, metres
  const id = `${W},${seed},${U}`;
  let got = _outlines.get(id);
  if (got) return got;
  const h = W > 2 * CHUNK ? 1 : 0.5, n = Math.round(W / h);
  const c0 = { ox: 0, oz: 0, seed, fbm };
  const land = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    land[j * n + i] = rimInside((i + 0.5) * h, (j + 0.5) * h, c0, W) >= 0 ? 1 : 0;
  }
  const flood = (set, q0, seen) => {
    const st = [q0], list = [];
    seen[q0] = 1;
    while (st.length) {
      const q = st.pop(), i = q % n;
      list.push(q);
      for (const d of [i > 0 ? q - 1 : -1, i < n - 1 ? q + 1 : -1, q - n, q + n]) {
        if (d >= 0 && d < n * n && set[d] && !seen[d]) { seen[d] = 1; st.push(d); }
      }
    }
    return list;
  };
  const pieces = (set) => {
    const seen = new Uint8Array(n * n), out = [];
    for (let q = 0; q < n * n; q++) if (set[q] && !seen[q]) out.push(flood(set, q, seen));
    return out.sort((a, b) => b.length - a.length);
  };
  const only = (list) => { const s = new Uint8Array(n * n); for (const q of list) s[q] = 1; return s; };
  /* Metres from every cell to the nearest cell of `set`: exact, one pass down the
   * columns and one lower envelope of parabolas along the rows. */
  const distTo = (set) => {
    const g = new Float64Array(n * n), out = new Float64Array(n * n), BIG = 4 * n;
    for (let i = 0; i < n; i++) {
      let d = BIG;
      for (let j = 0; j < n; j++) { d = set[j * n + i] ? 0 : d + 1; g[j * n + i] = d; }
      d = BIG;
      for (let j = n - 1; j >= 0; j--) { d = set[j * n + i] ? 0 : d + 1; if (d < g[j * n + i]) g[j * n + i] = d; }
    }
    const v = new Int32Array(n), z = new Float64Array(n + 1);
    for (let j = 0; j < n; j++) {
      const f = (i) => g[j * n + i] * g[j * n + i];
      let k = 0;
      v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
      for (let q = 1; q < n; q++) {
        let s = ((f(q) + q * q) - (f(v[k]) + v[k] * v[k])) / (2 * (q - v[k]));
        while (s <= z[k]) { k--; s = ((f(q) + q * q) - (f(v[k]) + v[k] * v[k])) / (2 * (q - v[k])); }
        k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
      }
      k = 0;
      for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; out[j * n + q] = Math.sqrt((q - v[k]) ** 2 + f(v[k])) * h; }
    }
    return out;
  };
  const not = (s) => Uint8Array.from(s, (x) => (x ? 0 : 1));
  // One landmass, no holes in it.
  let set = only(pieces(land)[0]);
  set = not(only(pieces(not(set))[0]));
  const near = Math.min(NECK_R, W / 16), grow = Math.min(RIM_OUT, W / 76);
  // Open it with a disc: `core` is everywhere a disc of that radius fits.
  const toAir = distTo(not(set));
  const core = only(pieces(toAir.map((d) => (d > near ? 1 : 0)))[0]);
  const toCore = distTo(core);
  const keep = set.map((s, q) => (s && toCore[q] <= near + h ? 1 : 0));
  const nub = NUB * near / NECK_R;
  for (const list of pieces(set.map((s, q) => (s && !keep[q] ? 1 : 0)))) {
    let far = 0;
    for (const q of list) if (toCore[q] - near > far) far = toCore[q] - near;
    if (far <= nub) for (const q of list) keep[q] = 1;
  }
  // The core kept a quad with any corner inside, so the ground it stood on ran on past the mask.
  const toLand = distTo(only(pieces(keep)[0]));
  set = not(only(pieces(not(toLand.map((d) => (d <= grow ? 1 : 0))))[0]));

  // The outline of the cells, walked once round with the land on its left-hand side.
  const at = (i, j) => i >= 0 && j >= 0 && i < n && j < n && set[j * n + i] === 1;
  let q0 = 0;
  while (!set[q0]) q0++;
  const path = [];
  let x = q0 % n, y = (q0 - q0 % n) / n, dx = 1, dy = 0;      // top-left corner of the first cell, heading +x
  const x0 = x, y0 = y;
  do {
    path.push([x * h, y * h]);
    x += dx; y += dy;
    const R1 = [-dy, dx], L1 = [dy, -dx];
    const ra = at(Math.floor(x + (dx + R1[0]) / 2), Math.floor(y + (dy + R1[1]) / 2));
    const la = at(Math.floor(x + (dx + L1[0]) / 2), Math.floor(y + (dy + L1[1]) / 2));
    if (!ra) [dx, dy] = R1; else if (la) [dx, dy] = L1;
  } while (x !== x0 || y !== y0);
  /* Facets. The corners are lattice points beside the curve, and the set of them
   * is the cheapest closed walk round it: each facet pays for the square of how
   * far the curve strays from it, land cut off at six times land added, plus a
   * flat FACET_COST for being there. The best walk from a few starts, exactly, so
   * no inlet is bridged and no bump shaved because of the order corners fell in. */
  const m = path.length, cand = [];
  for (let q = 0; q < m; q++) {
    const gx = Math.round(path[q][0] / U), gy = Math.round(path[q][1] / U);
    const last = cand[cand.length - 1];
    if (last && last.x === gx && last.y === gy) continue;
    cand.push({ x: gx, y: gy, q });
  }
  if (cand.length > 1 && cand[0].x === cand[cand.length - 1].x && cand[0].y === cand[cand.length - 1].y) cand.pop();
  const k = cand.length;
  const facets = [];           // facets[a] = [[steps on, cost], ...]
  for (let a = 0; a < k; a++) {
    const A = cand[a], list = [];
    for (let s = 1; s < k / 3; s++) {
      const B = cand[(a + s) % k], ex = B.x - A.x, ey = B.y - A.y, l = Math.sqrt(ex * ex + ey * ey);
      if (l < FACET_MIN) continue;
      if (l * U > FACET_MAX) break;
      let cost = FACET_COST * U * U;
      for (let q = A.q; q !== B.q; q = (q + 1) % m) {
        const d = ((path[q][1] - A.y * U) * ex - (path[q][0] - A.x * U) * ey) / l;     // > 0 on the land side
        cost += d * d * h * (d < 0 ? 6 : 1);
      }
      list.push([s, cost]);
    }
    facets.push(list);
  }
  let walk = null, low = Infinity;
  for (let s0 = 0; s0 < 16; s0++) {
    const a0 = Math.floor((s0 * k) / 16);
    const sum = new Float64Array(k + 1).fill(Infinity), from = new Int32Array(k + 1).fill(-1);
    sum[0] = 0;
    for (let a = 0; a < k; a++) {
      if (sum[a] === Infinity) continue;
      for (const [s, cost] of facets[(a0 + a) % k]) {
        if (a + s <= k && sum[a] + cost < sum[a + s]) { sum[a + s] = sum[a] + cost; from[a + s] = a; }
      }
    }
    if (sum[k] >= low) continue;
    low = sum[k];
    walk = [];
    for (let a = from[k]; a >= 0; a = from[a]) walk.push(cand[(a0 + a) % k]);
    walk.reverse();
  }
  const pts = walk.map((c) => [c.x * U, c.y * U]), E = pts.length;
  got = {
    pts,
    /** Metres inside the outline at a block-local point, negative outside it. */
    inside: (lx, lz) => {
      let d2 = Infinity, odd = false;
      for (let a = 0; a < E; a++) {
        const [ax, az] = pts[a], [bx, bz] = pts[(a + 1) % E];
        const ex = bx - ax, ez = bz - az;
        const s = clamp(((lx - ax) * ex + (lz - az) * ez) / (ex * ex + ez * ez), 0, 1);
        const d = (lx - ax - ex * s) ** 2 + (lz - az - ez * s) ** 2;
        if (d < d2) d2 = d;
        if ((az > lz) !== (bz > lz) && lx < ax + (ex * (lz - az)) / ez) odd = !odd;
      }
      return odd ? Math.sqrt(d2) : -Math.sqrt(d2);
    },
  };
  _outlines.set(id, got);
  return got;
}

/** The block's ground mesh cut along `out`, from the core's build `t`. */
function cutIsland(t, k) {
  const { ox, oz, out, floorAt, side, under } = k;
  const R = t.res, N = Math.round(t.width / R), S = N + 1, P = t.positions, C = t.colors;

  /* The core's top, read back as it was emitted: two faces a quad, first in the
   * array, the walls after them. Its colour is one per quad (see quadAt). */
  const H = new Float64Array(S * S).fill(NaN), tone = new Map();
  for (let q = 0; q < P.length; q += 18) {
    const ux = P[q + 3] - P[q], uz = P[q + 5] - P[q + 2], wx = P[q + 6] - P[q], wz = P[q + 8] - P[q + 2];
    if (uz * wx - ux * wz <= 1e-9) break;
    for (let v = 0; v < 18; v += 3) {
      H[Math.round((P[q + v + 2] - oz) / R) * S + Math.round((P[q + v] - ox) / R)] = P[q + v + 1];
    }
    tone.set(Math.round((P[q + 2] - oz) / R) * N + Math.round((P[q] - ox) / R), [C[q], C[q + 1], C[q + 2]]);
  }

  // Which side of the outline each grid vertex is: 1 inside, 0 on it, -1 outside.
  const ring = out.pts.map(([x, z]) => [Math.round(x / R), Math.round(z / R)]), E = ring.length;
  const sideOf = (x, z) => {
    let odd = false;
    for (let a = 0; a < E; a++) {
      const [ax, az] = ring[a], [bx, bz] = ring[(a + 1) % E];
      const cr = (bx - ax) * (z - az) - (bz - az) * (x - ax);
      if (cr === 0 && (x - ax) * (x - bx) <= 0 && (z - az) * (z - bz) <= 0) return 0;
      if ((az > z) !== (bz > z) && (cr < 0) === (bz < az)) odd = !odd;
    }
    return odd ? 1 : -1;
  };
  const sg = new Int8Array(S * S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) sg[j * S + i] = sideOf(i, j);

  const VX = [], VY = [], VZ = [];
  const addV = (x, y, z) => { VX.push(x); VY.push(y); VZ.push(z); return VX.length - 1; };
  const top = new Int32Array(S * S).fill(-1);
  const gv = (q) => {
    if (top[q] < 0) {
      const i = q % S, x = ox + i * R, z = oz + ((q - i) / S) * R;
      top[q] = addV(x, H[q] === H[q] ? H[q] : Math.fround(t.heightAt(x, z)), z);
    }
    return top[q];
  };
  // Where the outline crosses a grid edge, once per edge, so both faces share it.
  const cuts = new Map();
  const cutAt = (p, q) => {
    const lo = Math.min(p, q), hi = Math.max(p, q), id = lo * S * S + hi;
    let v = cuts.get(id);
    if (v !== undefined) return v;
    const x0 = lo % S, z0 = (lo - x0) / S, dx = (hi % S) - x0, dz = (hi - (hi % S)) / S - z0;
    let s = 0.5;
    for (let a = 0; a < E; a++) {
      const [ax, az] = ring[a], ex = ring[(a + 1) % E][0] - ax, ez = ring[(a + 1) % E][1] - az;
      const den = dx * ez - dz * ex;
      if (den === 0) continue;
      const u = ((ax - x0) * ez - (az - z0) * ex) / den, w = ((ax - x0) * dz - (az - z0) * dx) / den;
      if (u > 0 && u < 1 && w >= 0 && w <= 1) { s = u; break; }
    }
    const A = gv(lo), B = gv(hi);
    v = addV(VX[A] + (VX[B] - VX[A]) * s, VY[A] + (VY[B] - VY[A]) * s, VZ[A] + (VZ[B] - VZ[A]) * s);
    cuts.set(id, v);
    return v;
  };
  const d2 = (a, b) => (VX[a] - VX[b]) ** 2 + (VZ[a] - VZ[b]) ** 2;

  const F = [], FC = [], full = new Uint8Array(N * N), partial = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * S + i, b = a + S, c = b + 1, d = a + 1, from = FC.length;
      if (Math.max(sg[a], sg[b], sg[c], sg[d]) < 0) continue;
      let col = tone.get(j * N + i), whole = 0;
      if (!col) col = t.colorAt(ox + (i + 0.5) * R, oz + (j + 0.5) * R);
      for (const tri of [[a, b, c], [a, c, d]]) {
        if (sg[tri[0]] === 0 && sg[tri[1]] === 0 && sg[tri[2]] === 0) {
          let mx = 0, mz = 0;
          for (const q of tri) { mx += (q % S) / 3; mz += (q - (q % S)) / S / 3; }
          if (sideOf(mx, mz) < 0) continue;
        }
        const poly = [];
        let cut = false;
        for (let e = 0; e < 3; e++) {
          const p = tri[e], q = tri[(e + 1) % 3];
          if (sg[p] >= 0) poly.push(gv(p)); else cut = true;
          if (sg[p] * sg[q] < 0) poly.push(cutAt(p, q));
        }
        if (poly.length < 3) continue;
        if (!cut) whole++;
        const [p0, p1, p2, p3] = poly;
        if (poly.length === 3) F.push(p0, p1, p2);
        else if (d2(p0, p2) <= d2(p1, p3)) F.push(p0, p1, p2, p0, p2, p3);
        else F.push(p0, p1, p3, p1, p2, p3);
        while (FC.length < F.length / 3) FC.push(col);
      }
      if (whole === 2) full[j * N + i] = 1;
      else for (let f = from; f < FC.length; f++) partial.push(f);
    }
  }

  const pos = [], colr = [];
  const put = (a, b, c, rgb) => {
    for (const v of [a, b, c]) { pos.push(VX[v], VY[v], VZ[v]); colr.push(rgb[0], rgb[1], rgb[2]); }
  };
  for (let f = 0; f < FC.length; f++) put(F[3 * f], F[3 * f + 1], F[3 * f + 2], FC[f]);

  // Walls: every top edge no other face shares, straight down to the slab floor.
  const KEY = 4194304, has = new Set(), feet = new Map();
  const foot = (v) => {
    let w = feet.get(v);
    if (w === undefined) { w = addV(VX[v], Math.fround(floorAt(VX[v], VZ[v])), VZ[v]); feet.set(v, w); }
    return w;
  };
  for (let e = 0; e < F.length; e++) has.add(F[e] * KEY + F[e % 3 === 2 ? e - 2 : e + 1]);
  for (let e = 0; e < F.length; e++) {
    const u = F[e], v = F[e % 3 === 2 ? e - 2 : e + 1];
    if (has.has(v * KEY + u)) continue;
    put(u, foot(u), foot(v), side);
    put(u, foot(v), v, side);
  }

  /* THE UNDERSIDE. It was the grid again, a face for every quad of the top: eight
   * thousand small near-level triangles whose shared edges the renderer dotted
   * with pale specks, one long seam of them down a grid line (kit judge,
   * 2026-12-22). Away from the rim it is UNDER_CELL facets now, each a fan round
   * its middle; a side that meets another such cell is one edge and a side that
   * meets the finer ground beside the rim keeps every vertex, so it still closes. */
  const K = Math.max(2, Math.round(UNDER_CELL / R)), M = Math.floor(N / K);
  const big = new Uint8Array(M * M);
  for (let J = 0; J < M; J++) {
    for (let I = 0; I < M; I++) {
      let ok = 1;
      for (let j = J * K; j < (J + 1) * K && ok; j++) for (let i = I * K; i < (I + 1) * K && ok; i++) ok = full[j * N + i];
      big[J * M + I] = ok;
    }
  }
  const isBig = (I, J) => I >= 0 && J >= 0 && I < M && J < M && big[J * M + I] === 1;
  const fg = (i, j) => foot(gv(j * S + i));
  for (let J = 0; J < M; J++) {
    for (let I = 0; I < M; I++) {
      if (!isBig(I, J)) continue;
      const i0 = I * K, j0 = J * K, i1 = i0 + K, j1 = j0 + K, loop = [];
      const run = (ia, ja, ib, jb, whole) => {
        const n = whole ? 1 : K;
        for (let s = 0; s < n; s++) loop.push(fg(ia + ((ib - ia) * s) / n, ja + ((jb - ja) * s) / n));
      };
      run(i0, j0, i1, j0, isBig(I, J - 1));
      run(i1, j0, i1, j1, isBig(I + 1, J));
      run(i1, j1, i0, j1, isBig(I, J + 1));
      run(i0, j1, i0, j0, isBig(I - 1, J));
      const mid = fg(i0 + K / 2, j0 + K / 2);
      for (let s = 0; s < loop.length; s++) put(mid, loop[s], loop[(s + 1) % loop.length], under);
    }
  }
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (!full[j * N + i] || isBig(Math.floor(i / K), Math.floor(j / K))) continue;
      put(fg(i, j), fg(i + 1, j + 1), fg(i, j + 1), under);
      put(fg(i, j), fg(i + 1, j), fg(i + 1, j + 1), under);
    }
  }
  for (const f of partial) put(foot(F[3 * f]), foot(F[3 * f + 2]), foot(F[3 * f + 1]), under);
  return { positions: new Float32Array(pos), colors: new Float32Array(colr) };
}

/** KNOLLS: gated so the open country is mostly the shared field and a few
 *  rounded rises stand out of it, rather than every field heaving by a metre. */
function knollAt(x, z, c) {
  const mass = c.smooth(c.clamp((c.fbm(x / 34, z / 34, c.seed + 701, 2) - 0.62) / 0.3, 0, 1));
  if (mass <= 0) return 0;
  return mass * (0.6 + 0.4 * c.fbm(x / 12, z / 12, c.seed + 709, 2));
}

/* HEDGE BANKS on the plot edges. */
const HEDGE_A = 0.7;         // metres at relief 1
const HEDGE_W = 1.5;         // half width of the bank's base
const HEDGE_GATE = 0.76;     // share of boundaries with a hedge on them
const HEDGE_END = 3;         // the bank runs out over this into each corner

/* TOWN TERRACES. */
const RAMP = 1.5;            // metres each side of a plot edge over which levels meet: 45 degrees for a storey

/* ROTATIONS: two sets of three crops, alternated like the squares of a
 * chessboard, so two fields that share a boundary can never grow the same thing.
 * The two golds (wheat, barley) share one set and the two greens (ley, pasture)
 * the other, so neither pair is ever edge to edge. The draw inside a set is the
 * plot's own hash, so no regular pattern shows. The same rule as the Countryside
 * Railway kit, whose patchwork the owner approved. */
const ROTATIONS = [
  [['wheat', 0.4], ['barley', 0.32], ['plough', 0.28]],
  [['stubble', 0.34], ['ley', 0.33], ['pasture', 0.33]],
];

/* SITE. Chunk (12, 5) of the shared field: mean +12.5 m and falling 9.5 m
 * across the 128 m default block, flat dry land like the two city kits this one
 * stands beside. The urban field puts a cluster of built-up plots behind the
 * middle (north-west of it, away from the hero camera), the fields wrap round
 * the front and sides, a knoll stands in the country, and the brook's phase
 * (BROOK_U0) is set so it crosses about 14 m in front of the middle. */
const SITE = [12, 5];

/* -------------------------------------------------------------- the factory */

export function createAsset(o = {}) {
  const p = {};
  for (const k of Object.keys(params)) p[k] = o[k] !== undefined ? o[k] : params[k].default;
  // A colorway sets the zones the caller did not name, so picking a scheme and
  // then overriding one colour both work. The town zone's knob is `townGround`,
  // because `town` is the built-up share.
  const cw = COLORWAYS[p.colorway] ?? COLORWAYS['summer-day'];
  for (const z of ZONES) {
    const key = z === 'town' ? 'townGround' : z;
    if (o[key] === undefined) p[key] = cw[z];
  }

  // Vertex colour is LINEAR; the hex above is sRGB. THREE.Color converts on
  // construction, so read .r/.g/.b and never convert again.
  const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  const C = {};
  for (const z of ZONES) C[z] = rgb(p[z === 'town' ? 'townGround' : z]);

  const cx = o.cx ?? SITE[0], cz = o.cz ?? SITE[1];
  const seed = o.seed ?? 1;
  const res = Number(p.res);
  const relief = Number(p.relief);
  const island = p.edges === 'island';
  const W = CHUNK * clamp(Math.round(Number(p.span)), 1, 4);

  // The pitch the core will settle on (it coarsens to hold 128 quads a side).
  let pitch = res;
  while (W / pitch > 128) pitch *= 2;
  const out = island ? islandOutline(W, seed, pitch) : null;

  const share = clamp(Number(p.town), 0, 1);
  const townGate = share <= 0 ? 2 : quantile(1 - share);
  const aT = Math.min(1, relief);                     // town levelling: up to dead level, never past it
  const aH = relief * Number(p.hedges);
  const aK = relief * Number(p.knolls);
  const kB = Number(p.brook);
  const brookD = BROOK_DEPTH * relief * kB;
  const brookOn = brookD > 0.05;
  const wetBrook = brookD >= 0.65;
  const terrace = Number(p.terrace);
  const cliffCos = Math.cos((38 * Math.PI) / 180);

  /* Per-plot decisions, cached: each is asked several times per vertex. Keyed by
   * the plot's world cell and by the knobs that decide it, never by anything
   * local to this block, so a plot decides the same in every block it falls in. */
  const townMemo = new Map(), levelMemo = new Map(), cropMemo = new Map(), knollMemo = new Map();
  const key = (pl) => pl.col + ':' + pl.row;

  const isTown = (pl, c) => {
    const k = key(pl);
    let v = townMemo.get(k);
    if (v === undefined) {
      v = c.fbm((pl.x0 + pl.x1) / 2 / 88, (pl.z0 + pl.z1) / 2 / 88, c.seed + 611, 2) > townGate;
      townMemo.set(k, v);
    }
    return v;
  };
  /** The plot's level: the world's own height at its middle, to the nearest
   *  whole storey. Absolute, so neighbouring plots usually agree and the town is
   *  one continuous flat until the world has fallen half a storey under it. */
  const levelOf = (pl, c) => {
    const k = key(pl);
    let v = levelMemo.get(k);
    if (v === undefined) {
      v = Math.round(c.baseHeight((pl.x0 + pl.x1) / 2, (pl.z0 + pl.z1) / 2, c.seed) / STOREY) * STOREY;
      levelMemo.set(k, v);
    }
    return v;
  };
  /** A plot is a TOWN GREEN about one time in six: levelled with the rest of the
   *  town but grassed, the gap a school yard, a park or a ball court goes in. */
  const isGreen = (pl, c) => c.hash2(pl.col, pl.row, c.seed + 619) < 0.2;

  /** On a knoll if its middle or any inset corner is on one. Knob-free shape,
   *  so a field does not change crop because a slider moved. */
  const KPROBE = [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]];
  const onKnoll = (pl, c) => {
    const k = key(pl);
    let v = knollMemo.get(k);
    if (v === undefined) {
      v = false;
      for (const [fx, fz] of KPROBE) {
        if (knollAt(pl.x0 + fx * (pl.x1 - pl.x0), pl.z0 + fz * (pl.z1 - pl.z0), c) > 0.3) { v = true; break; }
      }
      knollMemo.set(k, v);
    }
    return v;
  };
  const cropOf = (pl, c) => {
    const k = key(pl);
    let v = cropMemo.get(k);
    if (v !== undefined) return v;
    if (aK > 0.15 && onKnoll(pl, c)) v = 'pasture';
    else {
      let opts = ROTATIONS[(pl.col + pl.row) & 1];
      /* A knoll's fields are pasture by rule rather than by the draw, so the
       * chessboard does not keep them apart from their neighbours: a field beside
       * one does not draw pasture, or the two would merge across the hedge. */
      if (aK > 0.15 && opts.some(([n]) => n === 'pasture')) {
        const xm = (pl.x0 + pl.x1) / 2, zm = (pl.z0 + pl.z1) / 2;
        for (const [nx, nz] of [[pl.x0 - 1, zm], [pl.x1 + 1, zm], [xm, pl.z0 - 1], [xm, pl.z1 + 1]]) {
          const nb = plotAt(nx, nz, c);
          if (!isTown(nb, c) && onKnoll(nb, c)) { opts = opts.filter(([n]) => n !== 'pasture'); break; }
        }
      }
      let h = c.hash2(pl.col, pl.row, c.seed + 529) * opts.reduce((s, [, w]) => s + w, 0);
      v = opts[opts.length - 1][0];
      for (const [n, w] of opts) {
        if (h < w) { v = n; break; }
        h -= w;
      }
    }
    cropMemo.set(k, v);
    return v;
  };

  /** THE TOWN, as a weight (1 on a built-up plot) and a displacement (to the
   *  plot's level). Bilinear across the four plots round the nearest corner, each
   *  edge blended over RAMP metres either side, so two built-up plots on one
   *  level are one continuous flat, two on different levels meet in a 45 degree
   *  retaining face exactly on their module line, and a built-up plot beside a
   *  field ends in an embankment shared half and half across the boundary. The
   *  grid is aligned, so this is exactly continuous everywhere. */
  const townAt = (x, z, c) => {
    if (share <= 0) return [0, 0];
    const P = plotAt(x, z, c);
    const dl = x - P.x0, dr = P.x1 - x, dn = z - P.z0, ds = P.z1 - z;
    const nx = dl < dr ? P.x0 - 0.5 : P.x1 + 0.5;
    const nz = dn < ds ? P.z0 - 0.5 : P.z1 + 0.5;
    const ax = 0.5 * c.smooth(c.clamp(1 - Math.min(dl, dr) / RAMP, 0, 1));
    const az = 0.5 * c.smooth(c.clamp(1 - Math.min(dn, ds) / RAMP, 0, 1));
    const base = c.baseHeight(x, z, c.seed);
    let w = 0, d = 0;
    const add = (px, pz, wt) => {
      if (wt <= 0) return;
      const pl = px === x && pz === z ? P : plotAt(px, pz, c);
      if (!isTown(pl, c)) return;
      w += wt;
      d += wt * (levelOf(pl, c) - base);
    };
    add(x, z, (1 - ax) * (1 - az));
    add(nx, z, ax * (1 - az));
    add(x, nz, (1 - ax) * az);
    add(nx, nz, ax * az);
    return [w, d];
  };

  /** HEDGE BANK profile, 0..1: a ridge on the plot edges (module lines, so the
   *  crest is a row of vertices), each boundary with its own draw, dying away
   *  into the corners. MAX of the two directions so a corner is not a lump. Not
   *  between two built-up plots, which is a street, not a hedge. */
  const hedgeAt = (x, z, c) => {
    const P = plotAt(x, z, c);
    let best = 0;
    const dl = x - P.x0, dr = P.x1 - x, dn = z - P.z0, ds = P.z1 - z;
    const dx = Math.min(dl, dr), dz = Math.min(dn, ds);
    if (dx < HEDGE_W) {
      const left = dl < dr;
      const Q = plotAt(left ? P.x0 - 0.5 : P.x1 + 0.5, z, c);
      const edgeCol = left ? P.col : P.col + 1;
      if (c.hash2(edgeCol, P.row, c.seed + 531) < HEDGE_GATE && !(isTown(P, c) && isTown(Q, c))) {
        const end = c.smooth(c.clamp(dz / HEDGE_END, 0, 1));
        best = Math.max(best, c.smooth(1 - dx / HEDGE_W) * end);
      }
    }
    if (dz < HEDGE_W) {
      const up = dn < ds;
      const Q = plotAt(x, up ? P.z0 - 0.5 : P.z1 + 0.5, c);
      const edgeRow = up ? P.row : P.row + 1;
      if (c.hash2(P.col, edgeRow, c.seed + 537) < HEDGE_GATE && !(isTown(P, c) && isTown(Q, c))) {
        const end = c.smooth(c.clamp(dx / HEDGE_END, 0, 1));
        best = Math.max(best, c.smooth(1 - dz / HEDGE_W) * end);
      }
    }
    return best;
  };

  /** How much of the brook is here: 1 along its run, falling to 0 over the last
   *  8 m before a point 6 m inside the island rim, so on an island it ends in a
   *  pool with a sloping head rather than pouring off the cut. */
  const brookReach = (x, z, c) => {
    if (!brookOn) return 0;
    if (!island) return 1;
    // Inside the finished outline too, where that drops a tongue the mask had.
    const r = Math.min(rimInside(x, z, c, W), out.inside(x - c.ox, z - c.oz) + 1);
    return c.smooth(c.clamp((r - 6) / 8, 0, 1));
  };
  /** Half width of the channel at the top of its banks, metres: where the cut
   *  meets the ground beside it. Crops run right up to it, so the brook reads
   *  as a channel through the fields rather than a strip of meadow. */
  const brookTop = BROOK_BED + brookD / BROOK_SLOPE + 0.6;
  /** How hard everything else stands back from the brook, 0..1. */
  const brookHold = (x, z, c) => {
    if (!brookOn) return 0;
    const { d } = brookNear(x, z);
    if (d >= BROOK_KEEP + 3) return 0;
    return c.smooth(c.clamp((BROOK_KEEP + 3 - d) / 3, 0, 1)) * brookReach(x, z, c);
  };
  /** The bed level: the world's own height at the nearest centreline point, less
   *  the depth, so the bed is level ACROSS the channel and falls with the world
   *  along it. */
  const bedAt = (x, z, c) => {
    const n = brookNear(x, z);
    return [c.baseHeight(n.cx, n.cz, c.seed) - brookD, n.d];
  };

  /* The other landforms, summed, for the brook to cut down from. */
  /* Knolls give way to the brook over a WIDE band, 6 to 18 m out: a 3 m swell
   * dropped over the 3 m hold ramp was a 45 degree face, and every one of those
   * painted as grey retaining stone in the middle of a pasture. */
  const knollHold = (x, z, c) => {
    if (!brookOn) return 0;
    const { d } = brookNear(x, z);
    if (d >= 18) return 0;
    return c.smooth(c.clamp((18 - d) / 12, 0, 1));
  };
  const knollH = (x, z, c, tw) => (aK > 0 ? knollAt(x, z, c) * 3.2 * aK * (1 - tw) * (1 - knollHold(x, z, c)) : 0);
  const hedgeH = (x, z, c) => (aH > 0 ? hedgeAt(x, z, c) * HEDGE_A * aH * (1 - brookHold(x, z, c)) : 0);
  /** The brook's cut, [metres (negative), the ground it cuts down from]. Its
   *  height is a MIN against everything above it, not a fixed depth. */
  const brookCut = (x, z, c) => {
    if (!brookOn) return [0, 0];
    const [bed, d] = bedAt(x, z, c);
    if (d > BROOK_KEEP + 2) return [0, 0];
    const r = brookReach(x, z, c);
    if (r <= 0) return [0, 0];
    const base = c.baseHeight(x, z, c.seed);
    const tw = townAt(x, z, c);
    const ground = base + tw[1] * aT + knollH(x, z, c, tw[0]) + hedgeH(x, z, c);
    const cut = bed + Math.max(0, d - BROOK_BED) * BROOK_SLOPE;
    return [Math.min(0, cut - ground) * r, ground];
  };

  /* On an island the core holds the ground at least skirtDepth - 0.4 m above
   * the slab's bottom, so the slab has to be deeper than the deepest cut or
   * that cut is planed flat. The brook bites 4.1 m at relief 1.6 and a town
   * plot can sit 2.5 m under the field it was levelled from (half a storey of
   * rounding plus the world's slope across the plot). At 2.5 the brook lost
   * 2 m of its bed and its water with it. */
  const skirtDepth = Math.max(3.2, brookD + 1.2);

  /* ONE COLOUR PER QUAD, decided at the quad's middle from the FINISHED ground.
   *
   * The core colours each triangle from its own centroid and its own normal, and
   * the two triangles of a quad sit a third of a quad apart on both axes. So any
   * colour gate that crosses a quad — a hedge threshold, the top of the brook
   * bank, and above all the cliff angle on a pad ramp, the clearing's rim, the
   * island's edge or the bluff — came back true for one triangle and false for
   * the other all along the line, and every such edge rendered as a row of large
   * green teeth (kit judge, 2026-12-21: along the front rim, round the fields and
   * the farmyard, and down the east bluff). Asked once per quad, both faces get
   * one answer, so a colour edge can only fall on a quad edge: dead straight on
   * the plot and module lines, which is where nearly every edge on this ground
   * is, and a clean step of whole quads on a curve.
   *
   * Steepness is the quad's, from its four corner heights read off the ground
   * the mesh is actually built from (pads, clearing and island floor included),
   * averaged over the core's two faces (a,b,c) and (a,c,d). The core's own cliff
   * and band fallbacks are per face, so they are never reached: the first
   * feature's paint answers for the base ground too. The Countryside Railway
   * kit's ground was fixed the same way. One-entry cache: the core asks every
   * feature about one face, then the next face of the same quad. */
  let qKey = null, qS = null;
  const quadAt = (x, z, c) => {
    const r = c.res;
    const i = Math.floor((x - c.ox) / r), j = Math.floor((z - c.oz) / r);
    const k = i + ':' + j + ':' + r;
    if (k === qKey) return qS;
    const x0 = c.ox + i * r, z0 = c.oz + j * r;
    const G = (wx, wz) => {
      const h = c.groundAt ? c.groundAt(wx, wz) : c.baseHeight(wx, wz, c.seed);
      return island ? Math.max(h, c.baseHeight(wx, wz, c.seed) - skirtDepth + 0.4) : h;
    };
    const a = G(x0, z0), b = G(x0, z0 + r), cc = G(x0 + r, z0 + r), d = G(x0 + r, z0);
    const n1 = r / Math.hypot(cc - b, a - b, r), n2 = r / Math.hypot(d - a, cc - d, r);
    qKey = k;
    qS = { x: x0 + r / 2, z: z0 + r / 2, h: (a + b + cc + d) / 4, steep: (n1 + n2) / 2 < cliffCos };
    return qS;
  };
  const perQuad = (fn) => (x, z, h, ny, c) => fn(quadAt(x, z, c), c);

  /** Is a hedge bank STANDING on the boundary nearest (x, z)? Its crest above the
   *  mean of the ground 2.5 m either side. A pad or the clearing levels the bank
   *  away, and the hedge-green line it left painted across a farmyard was a strip
   *  with nothing under it. */
  const bankStands = (ex, ez, px, pz, c) => {
    if (!c.groundAt) return true;
    const s = HEDGE_W + 1;
    const mid = 0.5 * (c.groundAt(ex - px * s, ez - pz * s) + c.groundAt(ex + px * s, ez + pz * s));
    return c.groundAt(ex, ez) - mid > 0.3 * HEDGE_A * aH;
  };
  /** True within `lim` of a boundary that carries a hedge (the same draw as
   *  hedgeAt), clear of the corner where it runs out, with its bank standing. */
  const hedgeLine = (x, z, c, lim) => {
    const P = plotAt(x, z, c);
    const dl = x - P.x0, dr = P.x1 - x, dn = z - P.z0, ds = P.z1 - z;
    const dx = Math.min(dl, dr), dz = Math.min(dn, ds);
    if (dx < lim && dz > 0.3 * HEDGE_END) {
      const left = dl < dr;
      const Q = plotAt(left ? P.x0 - 0.5 : P.x1 + 0.5, z, c);
      if (c.hash2(left ? P.col : P.col + 1, P.row, c.seed + 531) < HEDGE_GATE && !(isTown(P, c) && isTown(Q, c))
        && bankStands(left ? P.x0 : P.x1, z, 1, 0, c)) return true;
    }
    if (dz < lim && dx > 0.3 * HEDGE_END) {
      const up = dn < ds;
      const Q = plotAt(x, up ? P.z0 - 0.5 : P.z1 + 0.5, c);
      if (c.hash2(P.col, up ? P.row : P.row + 1, c.seed + 537) < HEDGE_GATE && !(isTown(P, c) && isTown(Q, c))
        && bankStands(x, up ? P.z0 : P.z1, 0, 1, c)) return true;
    }
    return false;
  };
  const inBrook = (x, z, c) => brookOn && brookNear(x, z).d < brookTop && brookReach(x, z, c) > 0.3;

  const features = [
    {
      name: 'town-terrace',
      height: (x, z, c) => {
        if (aT <= 0) return 0;
        return townAt(x, z, c)[1] * aT;
      },
      /* Made ground on the built-up plots, a town green on one in five, and the
       * retaining faces left to the stone grey. Painted only where the plot
       * itself is built up, not on the shared embankment beyond its edge.
       *
       * Where two built-up plots meet on one level, a kerb line in the stone
       * grey runs along their shared module line. Without it a cluster of plots
       * at one level was one undivided grey slab from the hero, with nothing to
       * say it was a town of separate plots rather than a car park. One quad
       * wide either side of the line at every pitch, because `lim` always
       * reaches the middle of the quad beside it.
       *
       * Asked LAST, so it also paints the base ground nothing else claimed:
       * stone on any steep quad, stone in the brook channel below 1.1 m of cut
       * (where a pad or the clearing has not filled it), grass everywhere else. */
      paint: perQuad((q, c) => {
        const { x, z } = q;
        if (share > 0 && !q.steep && !inBrook(x, z, c)) {
          const pl = plotAt(x, z, c);
          if (isTown(pl, c)) {
            const lim = Math.max(0.6, 0.72 * c.res);
            const dl = x - pl.x0, dr = pl.x1 - x, dn = z - pl.z0, ds = pl.z1 - z;
            if (Math.min(dl, dr) < lim && isTown(plotAt(dl < dr ? pl.x0 - 0.5 : pl.x1 + 0.5, z, c), c)) return C.bank;
            if (Math.min(dn, ds) < lim && isTown(plotAt(x, dn < ds ? pl.z0 - 0.5 : pl.z1 + 0.5, c), c)) return C.bank;
            return isGreen(pl, c) ? C.grass : C.town;
          }
        }
        if (q.steep) return C.bank;
        const [cut, from] = brookCut(x, z, c);
        if (cut <= -1.1 && q.h < from + cut + 0.6) return C.bank;
        return C.grass;
      }),
    },
    {
      name: 'knoll',
      height: (x, z, c) => knollH(x, z, c, townAt(x, z, c)[0]),
      paint: null,                 // its fields are pasture by the crop rule below
    },
    {
      /* THE PATCHWORK. Paint only: a field is level farmland on the world's own
       * tilt. Crops stop at the brook banks and on steep faces. */
      name: 'field-patch',
      height: null,
      paint: perQuad((q, c) => {
        if (q.steep) return null;
        const pl = plotAt(q.x, q.z, c);
        if (isTown(pl, c)) return null;
        if (inBrook(q.x, q.z, c)) return null;
        return C[cropOf(pl, c)];
      }),
    },
    {
      name: 'hedge-bank',
      height: (x, z, c) => hedgeH(x, z, c),
      /* Hedge green on the bank itself: the quad either side of the crest line,
       * at every pitch, since `lim` always reaches the middle of the quad beside
       * the line and never the next one. Only where the bank still stands. */
      paint: perQuad((q, c) => {
        if (aH <= 0.1 || q.steep) return null;
        if (brookHold(q.x, q.z, c) > 0.5) return null;
        return hedgeLine(q.x, q.z, c, Math.max(0.9, 0.72 * c.res)) ? C.hedge : null;
      }),
    },
    /* THE BROOK LAST: paint is last-wins, and the cut channel is the sharpest
     * line on this ground. Its height is a MIN against everything above it, not
     * a fixed depth: the surface it cuts to is the level bed and a 33 degree
     * bank, so it bites deeper through a raised town plot and leaves a hedge
     * bank's end as a clean cut. */
    {
      name: 'brook',
      height: (x, z, c) => brookCut(x, z, c)[0],
      /* The gravel bed in the retaining-face grey, ON THE BED ONLY and only
       * below the water line, so the grassed banks stay grass. */
      paint: perQuad((q, c) => {
        if (!brookOn || kB < 0.15) return null;
        const [bed, d] = bedAt(q.x, q.z, c);
        if (d > BROOK_BED + 0.5 || brookReach(q.x, q.z, c) < 0.6) return null;
        return q.h < bed + 0.35 ? C.bank : null;
      }),
    },
  ];

  // Bands are metres of relief above the natural field. The kit's ground tone
  // everywhere it neither raised nor painted; the bed colour on what it cut.
  const datum = baseHeight(cx * CHUNK + W / 2, cz * CHUNK + W / 2, seed);
  const bands = [
    { upTo: -1.1, color: C.bank },
    { upTo: Infinity, color: C.grass },
  ];

  /* THE PAD. A whole number of the kit's 4 m modules, levelled near the middle
   * with its edges on module lines, slid back diagonally away from the brook
   * (one module at a time, toward the town side) until its ramp clears the
   * channel. Capped so the pad plus its ramp cannot reach the 4 m skirt. */
  const padBlend = 3;
  const padMax = Math.max(0, Math.floor((W - 2 * (SKIRT + padBlend) - 2) / STEP)) * STEP;
  const padSize = Math.min(Math.round(Number(p.pad)) * STEP, padMax);
  const ownPads = [];
  if (padSize > 0) {
    const lo = SKIRT + padBlend + 1, hi = W - SKIRT - padBlend - 1 - padSize;
    let x0 = Math.round((W / 2 - padSize / 2) / STEP) * STEP;
    let z0 = x0;
    const clear = (a, b) => {
      if (!brookOn) return true;
      const r = padSize / 2 + padBlend + 1;
      const { d } = brookNear(cx * CHUNK + a + padSize / 2, cz * CHUNK + b + padSize / 2);
      return d > BROOK_BED + 2 + r * 1.42;
    };
    for (let k = 0; k < 16 && !clear(x0, z0); k++) {
      if (x0 - STEP >= lo && z0 - STEP >= lo) { x0 -= STEP; z0 -= STEP; } else break;
    }
    x0 = clamp(x0, Math.ceil(lo / STEP) * STEP, Math.floor(hi / STEP) * STEP);
    z0 = clamp(z0, Math.ceil(lo / STEP) * STEP, Math.floor(hi / STEP) * STEP);
    ownPads.push({ x: cx * CHUNK + x0 + padSize / 2, z: cz * CHUNK + z0 + padSize / 2, w: padSize, d: padSize });
  }

  const t = buildChunk({
    /* PADS ARE ALSO THE COMPOSITION'S CALL. The `pad` knob puts one near the
     * middle for the store shot and for a buyer who wants somewhere to build;
     * anything a diorama places itself is appended, and `flats` still finds the
     * flattest spots automatically when asked to. */
    pads: [...ownPads, ...(o.pads ?? [])],
    flats: o.flats ?? 0,
    flatSize: o.flatSize,
    flatSnap: o.flatSnap ?? STEP,
    flatAvoid: brookOn ? (x, z, r) => brookNear(x, z).d < BROOK_BED + 2 + r * 1.42 : undefined,
    cx, cz, seed, res,
    span: Number(p.span),
    edges: p.edges,
    flatten: Number(p.flatten),
    erosion: Number(p.erosion),
    features,
    /* Storey stepping: snap the accumulated height to the 3 m storey, except at
     * the brook, where a quantised bank would step the water's edge. Town plots
     * are already on whole storeys, so this only moves the country. */
    shape: (h, x, z, c) => {
      if (terrace <= 0) return h;
      return c.lerp(h, Math.round(h / STOREY) * STOREY, terrace * (1 - brookHold(x, z, c)));
    },
    bands,
    bandBy: 'relief',
    blend: o.blend ?? null,   // neighbour tones, wired by whoever lays the blocks
    cliff: C.bank,
    cliffAngle: 38,
    /* THE WATER is the brook's own sheet, level across the channel because it is
     * read off the field at the centreline, falling with the world along it. A
     * river, not a pool: one connected body, so it is not drained to its lowest
     * point. Only where the channel is cut and deep enough to hold it. */
    water: wetBrook ? {
      levelAt: (x, z, c) => {
        const [bed, d] = bedAt(x, z, c);
        if (d > BROOK_BED + 1.5) return -1e6;
        if (brookReach(x, z, c) <= 0.3) return -1e6;
        return bed + BROOK_WATER;
      },
      color: C.water, swell: 0.02, swellScale: 7, drop: 0.02, maxDepth: 3,
    } : null,
    padBlend,
    skirtDepth,                // see its definition: deeper than the deepest cut
    skirtColor: C.plough,
    underColor: C.plough,
  });

  const ox = cx * CHUNK, oz = cz * CHUNK;
  // A tile is the core's own mesh, seam and all; an island has its edge re-cut.
  const ground = island ? cutIsland(t, {
    ox, oz, out, floorAt: (x, z) => baseHeight(x, z, seed) - skirtDepth, side: C.plough, under: C.plough,
  }) : t;
  const onLand = (x, z, m) => !out || out.inside(x - ox, z - oz) >= m;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(ground.positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(ground.colors, 3));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true, roughness: 0.94, metalness: 0,
  }));
  mesh.name = 'ground';

  const g = new THREE.Group();
  g.name = 'generic-world-city-and-countryside-terrain';
  g.add(mesh);

  if (t.waterPositions && t.waterPositions.length) {
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(t.waterPositions, 3));
    wg.setAttribute('color', new THREE.Float32BufferAttribute(t.waterColors, 3));
    wg.computeVertexNormals();
    const wm = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({
      vertexColors: true, flatShading: true, roughness: 0.4, metalness: 0.05,
      transparent: true, opacity: 0.86,
    }));
    wm.name = 'water';
    g.add(wm);
  }

  /* A lone island presents like every other asset in the catalogue: centred on
   * the origin, its middle on y = 0. A TILE keeps its true world position,
   * because that position IS the contract with its neighbours. */
  const mid = t.width / 2;
  const midY = t.heightAt(cx * CHUNK + mid, cz * CHUNK + mid);
  if (island) g.position.set(-(cx * CHUNK + mid), -midY, -(cz * CHUNK + mid));

  /* Where the plots are, for a composition: every plot that overlaps the block,
   * in WORLD coordinates, with whether it is built up, its level if so, and its
   * crop if not. On an island subtract the group offset to get scene
   * coordinates. A building goes on a town plot at `y`; a field tile run goes on
   * a field plot, whose edges are module lines. */
  const ctx0 = { seed, hash2: (i, j, s) => hash2(i, j, s), fbm, baseHeight, clamp, smooth };
  const plots = [];
  {
    for (let z = oz; z < oz + W;) {
      const r = rowAt(z + 0.01, ctx0);
      for (let x = ox; x < ox + W;) {
        const pl = plotAt(x + 0.01, z + 0.01, ctx0);
        const town = isTown(pl, ctx0);
        plots.push({
          x0: pl.x0, x1: pl.x1, z0: pl.z0, z1: pl.z1, town,
          green: town ? isGreen(pl, ctx0) : false,
          y: town ? levelOf(pl, ctx0) : null,
          crop: town ? null : cropOf(pl, ctx0),
        });
        x = pl.x1;
      }
      z = r.z1;
    }
  }

  g.userData.terrain = {
    chunk: CHUNK, span: t.span, width: t.width, groundColor: t.groundColor, colorAt: t.colorAt, res, cx, cz, seed, edges: p.edges, datum,
    module: STEP, storey: STOREY,
    /* The RESOLVED knobs this block was built from, so a composition standing on
     * this ground can reproduce exactly the ground it was laid out on. */
    params: { ...p },
    plots,
    /* The brook: distance from its centreline and its water level at any world
     * point, for placing the bridge square across it. */
    brook: brookOn ? {
      distance: (x, z) => brookNear(x, z).d,
      centre: (x, z) => { const n = brookNear(x, z); return [n.cx, n.cz]; },
      bed: BROOK_BED * 2, depth: brookD,
      waterAt: wetBrook ? (x, z) => { const n = brookNear(x, z); return baseHeight(n.cx, n.cz, seed) - brookD + BROOK_WATER; } : null,
    } : null,
    heightAt: t.heightAt, slopeAt: t.slopeAt, 
    /* The core places by its own mask, which still has the tongues the outline
     * drops: ask for enough to spare and keep what stands on the finished land. */
    scatter: (n, opt = {}) => (out
      ? t.scatter(n + 24, opt).filter((s) => onLand(s.x, s.z, 1)).slice(0, n) : t.scatter(n, opt)),
    /* The island's plan in WORLD coordinates (null on a tile), and metres inside it
     * at any point: what to test a footprint near the rim against. */
    outline: out ? out.pts.map(([x, z]) => [ox + x, oz + z]) : null,
    insideRim: out ? (x, z) => out.inside(x - ox, z - oz) : null,
    seam: t.seam, pads: t.pads,
    // Placement queries: where can I build, and what does the ground do along a line.
    flatAreas: (opt = {}) => (out
      ? t.flatAreas({ ...opt, count: (opt.count ?? 12) + 8 })
        .filter((f) => onLand(f.x, f.z, f.size / 2)).slice(0, opt.count ?? 12) : t.flatAreas(opt)), profile: t.profile,
  };
  return g;
}

export default createAsset;
