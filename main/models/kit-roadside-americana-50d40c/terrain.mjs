// Roadside Americana — procedural high-desert highway terrain.
//
// The ground under this kit is a stretch of high desert that a two-lane highway
// was surveyed across, and the brief names every piece of it: "flat high desert
// with the highway's level corridor, a dry wash, scattered rock and a line of
// mesas on the horizon, stepped to the 4 m module." Five features, and only one
// of them was made by people:
//
//   desert-floor   the open flat: low sand hummocks where the creosote holds the
//                  drift, and dead-flat hardpan pans where sheet water stands for
//                  a day and dries to cracked clay. Two tails of one field with a
//                  dead band between them, so it roughens the plain without
//                  lifting it.
//   rock-scatter   boulders and the odd low tor lying out on the flat, PLACED a
//                  cluster per cell rather than grown from noise, because a
//                  boulder is a thing with an outline and noise makes bumps.
//   mesa-line      the line of mesas on the horizon: flat-capped blocks with a
//                  sheer rim and a talus apron, a butte or a spire between them,
//                  all on one escarpment line with gaps where the road goes
//                  through. The signature backdrop of the kit's dusk shot.
//   dry-wash       the arroyo that comes off the foot of the mesas and crosses
//                  the plain: flat pale bed between steep cut banks, dry 360 days
//                  a year. It is trained square under the highway, which crosses
//                  it on fill; the culvert is a part.
//   highway        the right-of-way: a 16 m formation — the 8 m highway tile
//                  down the middle and a 4 m gravel-shoulder tile either side —
//                  held DEAD LEVEL along each 128 m section, with the desert
//                  clamped into a cut batter where it stands above the grade and
//                  a fill batter where it falls below. It is the one thing on
//                  this ground laid out with a level, and it is what lets the
//                  kit's flat 6 cm road slabs lie on it at all. On an island it
//                  runs out to a straight cut at a tile joint at both ends.
//
// THE HIGHWAY IS AXIS-ALIGNED, which is the grid rule rather than a lapse of the
// catalogue's bearing rule: every highway tile in this kit is an 8 x 8 m slab
// with its tiling-edge vertices at +/-4 m, so a formation on a bearing is one no
// straight run can be laid along. Its centreline sits on a 4 m module line, so
// the tile edges (+/-4) and the shoulder edges (+/-8) all land on module lines
// and on vertex lines at every pitch. The two features that cross it have their
// own bearings well clear of it: the mesa line at 55 degrees and the wash on a
// wandering 45 degree course that squares up only where it goes under the road.
//
// SCALE. One chunk is 64 x 64 m, which is 16 of the kit's 4 m modules, so the
// highway and shoulder tiles land on chunk edges rather than half a tile over
// the seam. `terrace` snaps relief to the kit's 3 m storey (style.floor), and
// `pad` levels a roadside lot a whole number of 4 m modules square AT HIGHWAY
// LEVEL beside the formation, which is where a gas station, a diner or a motel
// court is put down off a desert road.
//
// NO WATER, and that is a statement about this ground rather than an omission.
// The wash runs a few hours a year; the kit's water is the water tower and the
// motel pool, and both are parts.
//
// Everything between the core markers is shared with every other kit's terrain
// and must not be edited here: it is vendored by tools/terrain-sync.mjs and its
// sha256 is checked by bin/terrain-check.mjs. That shared arithmetic is the only
// reason a desert highway chunk and a New York City or Retro Cars block can sit
// side by side without a crack.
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

/* Four hours and places on one road, not four moods. The pumps, the diner car
 * and the motel are the same paint whenever you look at them, so the ground is
 * what says where on Route 66 you have stopped. Every tone is a literal hex
 * from the kit palette, and the saturated half of it — turquoise, cherry red,
 * sunflower and the neon — is left out of all four, because it belongs to paint
 * and tubes standing ON this ground, not to dirt. */
const COLORWAYS = {
  /* The concept's own ground, sampled off it rather than picked: orange sand,
   * a warm pale tan in the wash bed, and mesas a step darker than the first cut
   * had them — at #ae724b they rendered lighter and more orange than the
   * concept's lit faces, which sit between #865942 and #956347. */
  'high-desert':    { sand: '#cea070', hardpan: '#c2a98a', washbed: '#c2a98a', rock: '#956346', boulder: '#b88d64', roadbed: '#4f4643', gravel: '#928277' },
  'red-rock':       { sand: '#b88d64', hardpan: '#c2a98a', washbed: '#a89991', rock: '#894e3c', boulder: '#ae724b', roadbed: '#343339', gravel: '#6c5b54' },
  'painted-desert': { sand: '#b4aea8', hardpan: '#e4dee3', washbed: '#c6c4c2', rock: '#9a7590', boulder: '#a89991', roadbed: '#343339', gravel: '#897364' },
  'sun-bleached':   { sand: '#c2a98a', hardpan: '#e4dee3', washbed: '#c6c4c2', rock: '#b88d64', boulder: '#cea070', roadbed: '#6c5b54', gravel: '#b4aea8' },
};
export const presets = COLORWAYS;

const ZONES = ['sand', 'hardpan', 'washbed', 'rock', 'boulder', 'roadbed', 'gravel'];

/* ------------------------------------------------------------------- params */

/* Terrain is a horizontal surface and the house 18 degrees barely sees one: the
 * level corridor, which is the whole point of this ground, compresses into a
 * line and the mesas stand in front of nothing. 28 shows the road running off
 * between the mesas and still reads as a three-quarter view, not a map. */
export const view = { heroEl: 28 };

/* Ground does not hinge, unbolt or light up, and the contract wants that said
 * out loud rather than inferred from a module with no exports.
 *
 * RIG: nothing here moves; the dry wind this kit runs through its creosote and
 * awning valances has nothing to take hold of on bare sand. DETACH: nothing lifts
 * off — every piece of this asset is the landform. NIGHT: the ground emits
 * nothing. The kit's light is its neon, its lit panes and its pump globes, and
 * every one of them earns it by standing on dark desert. */
export const rig = {};
export const detach = [];
export const night = {};

export const params = {
  colorway: {
    type: 'choice', default: 'high-desert', label: 'Colorway',
    options: Object.keys(COLORWAYS),
    describe: 'Where on the road you have stopped. high-desert is the kit concept\'s own ground, sampled off it: orange sand, a warm pale tan in the wash bed and the clay pans, rust mesas, dark roadbed with grey-brown gravel shoulders, the default; red-rock darkens the sand to tan and the mesas to deep oxide for slickrock country; painted-desert turns the sand grey-pink and the mesas mauve over near-white clay pans, for the badlands; sun-bleached is the same road at the end of a long summer, every tone faded a step toward white and the roadbed gone grey. The geometry is identical in all four.',
  },
  edges: {
    type: 'choice', default: 'island', label: 'Edges', affects: 'geometry',
    options: ['island', 'tile'],
    describe: 'island cuts the block to an irregular floating landmass with sides that skirt down and stop, which is how one piece of desert is presented on its own; the mesas at its back keep a whole cap and rim face inside the outline rather than being sliced through, and the highway runs out to the edge at full width and stops on a straight cut at a tile joint at both ends, so whole 8 m tiles run rim to rim. tile keeps the full square and forces the outer 4 m to the shared world field, so this block joins any other kit\'s terrain edge to edge with no crack. Switch to tile when you are laying more than one block, or laying this beside a Retro Cars or New York City block, which share this kit\'s 4 m module; the highway runs along Z, so a column of tile blocks carries it from one into the next.',
  },
  res: {
    type: 'choice', default: 1, label: 'Detail', affects: 'geometry',
    options: [4, 2, 1, 0.5],
    describe: 'Metres per quad. 4 is coarse faceted ground that keeps the highway formation (its edges are module lines) but turns the mesa rims into single steps and each boulder into a facet or two; 2 is a mid read; 1 resolves each mesa\'s sheer 3 m rim face, the wash banks and every boulder as crisp facets and is the default. A block is capped at 128 quads a side, so past Size 2 the pitch coarsens to hold the budget whatever this says. Two blocks can only be joined at the SAME setting, because differing vertex pitch along a shared edge cannot be closed by any height rule.',
  },
  span: {
    type: 'range', default: 2, min: 1, max: 4, step: 1, label: 'Size', affects: 'geometry',
    describe: 'How many 64 m chunks across the block is. A block is anchored at its own corner and grows toward +x and +z, so the sizes do not simply zoom: 2 is 128 x 128 m and is the default, holding the highway on its level formation, a mesa and a butte on the line behind it, the wash coming off the mesa foot and across the road, boulders and clay pans; 1 is the single 64 m chunk the block grew from, which holds the mesa at the head of the wash with the highway running past just beyond its edge, so a roadside lot there falls back to a plot in its middle; 3 and 4 add more of the mesa line (five sites on the 256 m block) and the wash further down its course, still with one highway, because highways are 256 m apart. Size and detail share one triangle budget, so past 2 the pitch coarsens. Any size joins any other, because the outer edge still lands on chunk lines and still matches the shared world field there.',
  },
  relief: {
    type: 'range', default: 1, min: 0, max: 1.8, step: 0.05, label: 'Relief', affects: 'geometry',
    describe: 'Vertical exaggeration of every landform this kit raises or cuts: the mesas, the wash, the boulders and the hummocks and pans of the desert floor. 0 leaves the bare shared field with the highway still level across it and no mesa, wash or rock at all; 1 stands the mesas about 13.5 m over the plain and cuts the wash 1.6 m; 1.8 makes 24 m mesas and a 2.9 m arroyo. It deliberately does NOT scale the highway: laying a road level is not a matter of vertical exaggeration, so at every setting the formation is dead level. Does not move the block edges, which always match the neighbours.',
  },
  highway: {
    type: 'range', default: 1, min: 0, max: 1, step: 0.05, label: 'Highway corridor', affects: 'geometry',
    describe: 'How completely the highway is graded into the desert: a 16 m formation — an 8 m highway tile down the middle in dark roadbed and a 4 m gravel shoulder tile either side, all on 4 m module lines, the centreline at x = 144 + 256k in the world — held DEAD LEVEL along each 128 m section of road, 25 cm over the mean of the ground along its middle 80 m, with a 32 m straight incline between sections. Where the desert stands above the grade it is cut back at 1 in 1.5 (34 degrees), at 72 degrees where the cut is into a mesa\'s apron, and shows rock where the cut is over 1.5 m deep; where it falls below, the grade rides on a sand fill bank at 1 in 2 (27 degrees). On the default block the grade is at 19.25 m, cutting up to 1.1 m where it passes a rise and riding on up to 3.7 m of fill where the desert drops away at the back of the island, and it crosses the wash on fill. On an island the formation and a module either side of it run out to a straight cut across the road at both ends, each on a tile joint (a multiple of 8 m, z 152 and 232 on the composed island), so a run of whole highway tiles lies from rim to rim instead of stopping short of a ragged edge. 1 is a finished grade every flat highway, junction and turnoff tile lies on; 0.5 is a half-built grade following the ground; 0 removes the road and leaves open desert.',
  },
  mesas: {
    type: 'range', default: 1, min: 0, max: 1.6, step: 0.05, label: 'Mesa line', affects: 'geometry',
    describe: 'Height of the line of mesas on the horizon: flat-capped blocks of rust rock with a sheer rim face (about 3 m of plan for the top three quarters of the height, near 73 degrees) and a straight talus apron at 35 degrees easing out onto the flat over its last 3 m. They stand every 22 m along an escarpment line running at 55 degrees to the highway, square to the store camera\'s line of sight, repeating every 112 m across it; each site is a mesa (caps 13 to 19 m long and 9 to 13 m wide), a butte (6 to 10 m square), a spire (3.4 m) or a gap, and any site that would come within 10 m of a highway\'s centreline is left out, so the road threads a gap in the line. Caps are LEVEL, one bed of rock rather than a lid tilted with the country. At 1 the default block carries a mesa with a 17 x 12 m cap standing 13.5 m and, to its left, a butte 13 m high, both on the far side of the road from the store camera; 1.6 takes them to 21 m. 0 leaves open desert where they stand.',
  },
  wash: {
    type: 'range', default: 1, min: 0, max: 1.6, step: 0.05, label: 'Dry wash', affects: 'geometry',
    describe: 'Depth of the dry wash: a flat-floored arroyo 5 to 9 m across the bed between steep cut banks, 1.6 m down in 1.3 m of plan (about 50 degrees) at 1, on a course 45 degrees to the highway that wanders a few metres either side, repeating every 208 m. It HEADS at the foot of the mesa line — nothing feeds it from behind an escarpment — runs out across the flat in front of it, and passes under the highway SQUARE, straight for 16 m either side of the centreline and centred on an 8 m highway tile, so the culvert part lies in line with it; the road crosses on fill. It sinks into the sand again just short of the next line. Its bed is the pale wash tone and its banks the darker boulder tone, both edges cut clean along the bank, and the clay pans stand 2 m or more back from it, so it reads as a channel. It gives way to a mesa\'s apron and to the roadside lot, which is filled level across it. On the default block it comes off the mesa\'s foot, crosses the road 36 m in front of the middle and runs out through the front-right rim. Dry, because this ground runs water a few hours a year. 0 fills it in.',
  },
  rocks: {
    type: 'range', default: 1, min: 0, max: 1.6, step: 0.05, label: 'Scattered rock', affects: 'geometry',
    describe: 'Scattered rock on the flat: one cluster to a 16 m cell in six cells of ten, each either one to three rounded boulders 3.6 to 8 m across and 1 to 3.4 m tall, or, one cluster in five, a low tor 10 to 15 m across and up to 3.8 m tall. They are PLACED rather than grown from noise, so each one is a lump with an outline, ragged rather than compassed, in the boulder tone. Held off the highway land, the wash bed, the mesa caps and rims and an island\'s rim, but allowed out onto the mesa aprons, where rockfall lies. On the default block they cover about 4 per cent of the island. 0 clears them; 1.6 makes them half again as tall.',
  },
  desert: {
    type: 'range', default: 1, min: 0, max: 1.6, step: 0.05, label: 'Desert floor', affects: 'geometry',
    describe: 'Strength of the open desert floor, the ground everything else stands on: low sand hummocks up to 1 m where the creosote holds the drift, dead-flat clay pans sunk 0.6 m where sheet water stands for a day and dries, painted in the hardpan tone, and a wind ripple of about 17 cm either way across the open sand. Two tails of one broad field with a dead band between them, so it roughens the flat without lifting it: on its own its median relief is exactly 0, with about 7 per cent of the default island raised into hummock and a twentieth of it in pan. It is held back from the wash and off the mesa caps, and the highway grade is read from the ground it makes. 0 leaves the world\'s own slope as bare sand.',
  },
  terrace: {
    type: 'range', default: 0, min: 0, max: 1, step: 0.05, label: 'Storey stepping', affects: 'geometry',
    describe: 'Snaps the desert either side of the highway to whole 3 m levels, the kit\'s own storey height, so a motel run, a diner or a garage can stand on a level shelf with a storey of bank behind it. 0 is natural ground; 1 quantises every height outside the highway land to whole storeys, which stacks the mesa rim faces into 3 m ledges. It is held OFF the highway land — the formation and 10 m either side — because a stepped grade is a staircase, and off the wash, because a stepped arroyo is a flight of ponds.',
  },
  pad: {
    type: 'range', default: 0, min: 0, max: 8, step: 1, label: 'Roadside lot', affects: 'geometry',
    describe: 'Levels a square roadside lot in whole 4 m modules AT HIGHWAY LEVEL beside the formation, its road-side edge on the shoulder\'s outer edge, so a turnoff tile runs straight off the highway onto it and a gas station, a diner or a motel court on whole 4 m footprints sits flush: 3 is 12 x 12 m, 6 is 24 x 24 m, 8 is 32 x 32 m. It is FOUND, not stamped — the nearest place to the block\'s middle on either side of the road whose footprint is clear of the wash, of every mesa apron and, on an island, of the rim — and it comes down a module at a time where the asked-for size does not fit: on the default island that is 12 m, on a tile 24 to 32 m. It is graded gravel, the shoulder\'s own tone, to module-line edges. On a block the highway does not cross it falls back to a plot in the middle at the ground\'s own level. Clamped clear of the 4 m skirt rather than refused, because flattening the seam would break the join for every neighbour.',
  },
  flatten: {
    type: 'range', default: 0, min: 0, max: 1, step: 0.05, label: 'Level clearing', affects: 'geometry',
    describe: 'Clears a LEVEL AREA IN THE MIDDLE of the block for a whole roadside town to stand on, and leaves the desert around it alone. The number is the size of that clearing: 0 is none, 0.5 is a circle roughly a third of the block across, 1 is as large as it can go without touching the edges. Its rim is soft. It levels the WORLD\'s own slope as well as this kit\'s landforms, and pushed far it takes the mesa and butte behind the road down into the clearing, so it is the knob for laying the kit out flat rather than on a road past a mesa. The block\'s edges are never touched at any setting, so a levelled block still joins its neighbours exactly.',
  },
  erosion: {
    type: 'range', default: 0, min: 0, max: 1, step: 0.05, label: 'Weathering', affects: 'geometry',
    describe: 'Ages the desert after the road crew leaves: hollows soften and silt up while crests stay sharp, so the mesa rims ravel, the wash banks slump and the boulders sink into their own scree. It works on the highway grade as well, so past about 0.3 the formation stops being level and the roadbed breaks up into sand, which is a defect on a highway in service and exactly right on a stretch of the old road bypassed in 1970. At 1 it moves the ground by about 3 m either way and lowers the average by around a metre, because weathering removes material. The block edges are untouched at any setting.',
  },
  sand: {
    type: 'color', default: '#cea070', label: 'Desert sand',
    describe: 'Albedo of the open desert sand, the hummocks and the highway\'s fill banks, the largest area in the model. One flat matte tone; all apparent variation is the facet lighting.',
  },
  hardpan: {
    type: 'color', default: '#c2a98a', label: 'Hardpan',
    describe: 'Albedo of the dead-flat clay pans on the desert floor, about a twentieth of the default island, where sheet water stands for a day and dries to cracked clay. By default the same warm pale tan as the wash bed, because it is the same fine sediment the water leaves.',
  },
  washbed: {
    type: 'color', default: '#c2a98a', label: 'Wash bed',
    describe: 'Albedo of the floor of the dry wash, its flat bed only, from the foot of one bank to the foot of the other. A warm pale tan in the default scheme, sampled off the kit concept\'s own arroyo.',
  },
  rock: {
    type: 'color', default: '#956346', label: 'Mesa rock',
    describe: 'Albedo of the mesas, from the cap through the sheer rim face to the toe of the apron, one tone as the kit concept draws them; also any other face steeper than 50 degrees, a highway cut more than 1.5 m deep, and the cut sides of the island, which are the same rock in section.',
  },
  boulder: {
    type: 'color', default: '#b88d64', label: 'Boulders and banks',
    describe: 'Albedo of the boulders and tors scattered on the flat, of the cut banks of the dry wash, and of ground sunk more than 1.3 m below the natural floor that nothing else claims. A step lighter than the mesa rock, the way loose rock that has sat in the sun reads against a cliff. It is also the underside of the island.',
  },
  roadbed: {
    type: 'color', default: '#4f4643', label: 'Roadbed',
    describe: 'Albedo of the 8 m down the middle of the highway formation where the kit\'s highway tile lies: the compacted, oiled roadbed, dark so the road reads as a road from the store camera even with no tiles laid on it.',
  },
  gravel: {
    type: 'color', default: '#928277', label: 'Shoulder gravel',
    describe: 'Albedo of the 4 m gravel shoulder either side of the roadbed, where the kit\'s shoulder tile lies, and of the roadside lot. It stops dead on the formation edge, a module line.',
  },
};

/* ------------------------------------------------------------------ helpers */

const MODULE = 4;             // the kit's plan grid, in metres
const FLOOR = 3;              // the kit's storey (style.floor): the terrace step

/* THE HIGHWAY is placed on a world period rather than grown from noise, because a
 * road is not a landform that happens. Its centreline sits on a module line, so
 * an 8 m highway tile centred on it has its tiling edges on module lines and a
 * 4 m shoulder tile either side lands flush. 256 m between highways means a
 * block of any size up to the largest carries one.
 *
 * THE PHASE IS SET BY THE ISLAND, NOT BY THE BLOCK. The island outline is the
 * same for every kit, and behind the middle as the store camera sees it, it is
 * narrow: about 40 m out at bearing 210, and notched to 32 to 34 m at 240 to
 * 255. The road through the middle left no room on its far side for a mesa big
 * enough to read, and every mesa near it had to step back so far for the grade
 * that the rim took it. 16 m right of the middle, the road runs from the near
 * left to the far right as the kit concept draws it, and the back of the island
 * on its far side holds a mesa and a butte whole. */
const ROAD_PERIOD = 256;
const ROAD_X0 = 144;          // 400 mod 256: the highway through the default block
const HW = 8;                 // formation half width: the tile plus a shoulder
const LANES = 4;              // the 8 m highway tile, half width

/* SECTIONS. The formation is DEAD LEVEL along a section rather than following a
 * grade, because every highway, junction and turnoff piece in this kit is a
 * flat-bottomed 6 cm slab: on a formation falling even 1 per cent an 8 m tile
 * floats at one end by more than its own thickness. Sections meet on a 32 m
 * straight incline, and the phase puts the default block's edges on section
 * boundaries, so the whole of its 128 m is one level and the inclines are in
 * the skirt. */
const SEC = 128;
const SEC_Z0 = 0;
const INCL = 16;
/* And the grade rides a little OVER the desert, not on it, which is how a
 * highway is built across a flat that sheet-floods: the water crosses in the
 * culverts, and the road stays above it. */
const ROAD_LIFT = 0.25;

/* THE BATTERS. A cut face at 1 in 1.5 (34 degrees) and a fill bank at 1 in 2
 * (27 degrees), both under the cliff rule on purpose: the road paints its own
 * earthworks, and the cliff tone is kept for the mesa rims, where it means
 * standing rock. Where the grade cuts into a mesa's apron it is a ROCK cut, and
 * a rock cut stands at 1 in 0.33 (72 degrees) — at the sand batter a road
 * passing a mesa would plane the whole talus off it, and the gap in the line
 * would have to be twice as wide as anything the island can hold. */
const S_CUT = 0.667;
const S_ROCK = 3;
const S_FILL = 0.5;
const CLIFF_COS = 0.64279;    // cos 50 degrees, the same threshold cliffAngle uses

/* THE MESA LINE. An escarpment running at 55 degrees to the highway, which is
 * also square to the hero camera's line of sight, so from the store shot it is
 * the HORIZON: a row of flat-capped blocks standing across the back of the
 * island. Sites stand on it every 22 m, each a mesa, a butte, a spire or a
 * gap, so the line breaks up the way an eroded escarpment does. Written as
 * literal cosine and sine rather than Math.cos(0.61): two constants say the
 * same thing and cannot drift between node and a browser. */
const MESA_R = [0.81915, -0.57358];   // along the line: the hero's screen-right
const MESA_N = [0.57358, 0.81915];    // across it: toward the hero camera
/* 112 m between lines, not the 224 the first cut used: at 224 the 192 m and
 * 256 m islands fell midway between two lines, both out at their rims, and the
 * Size knob's top two settings showed no mesa at all. At 112 one line runs
 * within 5 m of the 256 m island's middle, and the next line in front of the
 * default island is 94 m out, beyond its rim. The phase keeps the default line
 * at index 1, so it carries the sites scanned for it below. */
const MESA_PERIOD = 112;
const MESA_A0 = 247.5;        // across-phase: a line 18 m behind the default middle
const MESA_STEP = 22;
const MESA_S0 = 0;            // along-phase
/* WHICH SITES THE DEFAULT ISLAND GETS was scanned, not left to the hash: every
 * along-phase against 200 seed offsets, keeping those that put a real mesa (a
 * cap at least 16 m long) within 28 m of the island's middle and a second site
 * inside the rim beside it, both clear of the road. No phase fits more than two
 * — the notch in the rim at the back left takes the third — and of the 211 that
 * fit two, this one gives a mesa and a smaller butte with apron between them,
 * which reads as a LINE of mesas; two big mesas side by side merged into one
 * massif, and a spire beside the mesa read as one mesa with a pinnacle. */
const MESA_SEED = 1371;
const MESA_A = 15;            // cap height over the plain at relief 1, knob 1
const CLIFF_W = 3;            // plan width of the sheer rim face
const TALUS_F = 0.28;         // the share of the height the talus apron carries
/* The apron is STRAIGHT, at 35 degrees, which is the angle loose rock stands at
 * and so the one slope a talus has: its width is set by the height it carries,
 * so a taller mesa throws a wider apron rather than a steeper one, and the
 * apron never crosses the cliff rule into the rim's tone. */
const TALUS_SLOPE = 0.7;
const TALUS_FOOT = 3;         // metres over which the apron eases out onto the flat
const ROAD_CLEAR = HW + 2;    // how near a mesa's toe may come to the centreline

/* THE WASH. A course on a 45 degree bearing that wanders a few metres either
 * side of it, repeating every 208 m across: 45 degrees to the highway and 80 to
 * the mesa line, so it reads as the thing that crosses both rather than as a
 * third stripe beside them.
 *
 * IT GOES UNDER THE ROAD SQUARE. A culvert is a straight barrel laid across a
 * formation, so for WASH_SQ metres either side of the centreline the course runs
 * at right angles to the road, through the middle of an 8 m highway tile, and
 * eases back onto its own bearing over the next WASH_EASE. The first cut crossed
 * on the slant, so a culvert's mouth opened onto the side of a bank and the
 * channel went by beside it (kit review, 2026-12-25). */
const WASH_D = [0.70711, 0.70711];
const WASH_N = [-0.70711, 0.70711];
const WASH_PERIOD = 208;
const WASH_A0 = 76.5;         // across-phase: off the mesa foot, over the road in front
const WASH_SQ = 16;           // half length of the square reach under the road
const WASH_EASE = 24;
const WASH_HALF = 2.9;        // half width of the flat bed, before it varies
/* The banks are CUT, 1.6 m down in 1.3 m of plan, about 50 degrees: a graded 3 m
 * slope in the sand's own tone was a dip in the ground, not a channel. */
const WASH_BANK = 1.3;
const WASH_A = 1.6;           // metres of cut at relief 1, knob 1

/* THE ROCK. One candidate cluster per 16 m cell, six cells in ten filled. At
 * one in three of 17 m cells, the first cut, rock covered 1.4 per cent of the
 * island and the hero showed two lumps: a feature that rare is a knob nobody
 * can see move. */
const ROCK_CELL = 16;
const ROCK_P = 0.6;           // share of cells with a cluster in them

/** A paint gate is sampled at the middle of the QUAD a face belongs to, not at
 *  the face's own centroid. A quad's two triangles have centroids a third of a
 *  quad apart in both axes, so a gate read per face flips between them along
 *  any boundary and comes back as a one-quad sawtooth. Read per quad, a colour
 *  edge can only fall on a quad edge. Geometry (the face normal) stays per face. */
function qc(v, c) { return (Math.floor(v / c.res) + 0.5) * c.res; }

/** Signed distance from a rounded rectangle centred on the origin: negative
 *  inside. Every contour is the rectangle pushed out by a constant, which is
 *  what a caprock rim is — a block with its corners weathered round — where a
 *  plain radius would make every mesa a drum. */
function boxD(dx, dz, hx, hz, r) {
  const qx = Math.abs(dx) - (hx - r), qz = Math.abs(dz) - (hz - r);
  const ax = qx > 0 ? qx : 0, az = qz > 0 ? qz : 0;
  return Math.sqrt(ax * ax + az * az) + Math.min(qx > qz ? qx : qz, 0) - r;
}

/** The highway nearest to x: its index and its centreline. */
function roadOf(x) {
  const i = Math.round((x - ROAD_X0) / ROAD_PERIOD);
  return { i, xc: ROAD_X0 + i * ROAD_PERIOD };
}

/** Remember the last point asked about. Height, paint and the cut lines all want
 *  the same landform at the same place, one after another. */
function memo(f) {
  let px = NaN, pz = NaN, v = null;
  return (x, z, c) => {
    if (x !== px || z !== pz) { v = f(x, z, c); px = x; pz = z; }
    return v;
  };
}

function secIndex(z) { return Math.floor((z - SEC_Z0) / SEC); }

/** THE DESERT FLOOR: two tails of one broad field — hummocks where it runs
 *  high, pans where it runs low, and a dead band between them where the ground
 *  is exactly what the world made it. One tail alone lifts a third of the block
 *  and walks the median off zero; two tails roughen it and leave it where it
 *  was, which is what a flat is. */
function floorAt(x, z, c) {
  const n = c.fbm(x / 21, z / 21, c.seed + 907, 3);
  return {
    up: c.smooth(c.clamp((n - 0.71) / 0.20, 0, 1)),
    /* The pans saturate FAST, so their floors are dead flat: a playa is the
     * flattest ground there is, and a dish with a rounded bottom is a hollow. */
    dn: c.smooth(c.clamp((0.29 - n) / 0.09, 0, 1)),
  };
}

/** Wind ripple over the open sand: long across the wind and short along it,
 *  signed and mean-zero, so it gives the facets something to catch the light on
 *  without lifting the plain. */
function rippleAt(x, z, c) {
  const u = (x * 0.8 + z * 0.6) / 7;
  const v = (z * 0.8 - x * 0.6) / 19;
  return c.fbm(u, v, c.seed + 977, 2) - 0.5;
}

/** One site on the mesa line, or null where the line has a gap. Knob-free and
 *  cached per site, because it is asked for at every vertex and every face. */
const _mesas = new Map();
function mesaSite(i, k, c) {
  const key = c.seed + ':' + i + ':' + k;
  const hit = _mesas.get(key);
  if (hit !== undefined) return hit;
  const h = (n) => c.hash2(i * 131 + 7, k, c.seed + MESA_SEED + n);
  const kind = h(0);
  let site = null;
  if (kind >= 0.15) {
    let hl, hw, hk;
    if (kind < 0.58) {               // a mesa: a block standing along the line
      hl = 6.5 + 3 * h(1); hw = 4.5 + 2 * h(2); hk = 0.9 + 0.2 * h(3);
    } else if (kind < 0.86) {        // a butte: square, a little lower
      hl = 3 + 1.8 * h(1); hw = 2.8 + 1.4 * h(2); hk = 0.75 + 0.3 * h(3);
    } else {                         // a spire: a pinnacle, the tallest thing on the line
      hl = 1.7; hw = 1.7; hk = 1.05 + 0.2 * h(3);
    }
    const s = MESA_S0 + k * MESA_STEP + (h(4) - 0.5) * 8;
    const a = MESA_A0 + i * MESA_PERIOD + (h(5) - 0.5) * 10;
    const x = s * MESA_R[0] + a * MESA_N[0];
    const z = s * MESA_R[1] + a * MESA_N[1];
    /* Held clear of the highway, so the road threads a GAP in the line rather
     * than running through a mesa: a site whose apron, at the default height,
     * would come within ROAD_CLEAR of a centreline is not there. Measured on the
     * default talus, because where a site stands must not depend on a knob. */
    const toe = CLIFF_W + MESA_A * hk * TALUS_F / TALUS_SLOPE + 1;
    const ex = hl * Math.abs(MESA_R[0]) + hw * Math.abs(MESA_N[0]) + toe;
    const L = roadOf(x);
    if (Math.abs(x - L.xc) >= ex + ROAD_CLEAR) {
      site = { i, k, s, a, x, z, hl, hw, hk, kind: kind < 0.58 ? 'mesa' : kind < 0.86 ? 'butte' : 'spire',
               cr: Math.min(hl, hw) * 0.6, base: c.baseHeight(x, z, c.seed) };
    }
  }
  _mesas.set(key, site);
  return site;
}

/** The mesa line at a point: how far up the profile it is (1 on the cap, the
 *  talus share at the foot of the rim, 0 at the toe), metres inside the cap
 *  edge, and which site. `top` is the build's cap height, which sets how wide
 *  each apron runs; `lim` caps the inset, which is how island mode keeps a mesa
 *  inside the rim instead of cutting it in section. */
function mesaAt(x, z, c, lim, top) {
  const s = x * MESA_R[0] + z * MESA_R[1];
  const a = x * MESA_N[0] + z * MESA_N[1];
  const i = Math.round((a - MESA_A0) / MESA_PERIOD);
  const k0 = Math.round((s - MESA_S0) / MESA_STEP);
  let best = null, wob = null;
  for (let k = k0 - 2; k <= k0 + 2; k++) {
    const m = mesaSite(i, k, c);
    if (!m) continue;
    const talus = Math.max(2, top * m.hk * TALUS_F / TALUS_SLOPE);
    const reach = CLIFF_W + talus + 5;
    const ls = s - m.s, la = a - m.a;
    if (Math.abs(ls) > m.hl + reach || Math.abs(la) > m.hw + reach) continue;
    /* The rim wanders at two scales: a few metres over twenty, so the block is
     * not a ruled box, and a metre and a half over eight, so the arris is
     * broken. Both are well over a quad, so the outline stays a cliff line and
     * not a row of teeth. */
    if (wob === null) {
      wob = 3 * (c.fbm(x / 19, z / 19, c.seed + 613, 2) - 0.5) * 2
          + 1.5 * (c.fbm(x / 8, z / 8, c.seed + 611, 2) - 0.5) * 2;
    }
    let e = -boxD(ls, la, m.hl, m.hw, m.cr) + wob;
    /* On an island the CAP stops 5 m inside the rim and the rim face drops
     * from there, so a mesa at the back of the island is a whole mesa with its
     * back to the edge, never a plateau sliced through. The apron may run off
     * the edge: what that shows in section is a few metres of the same rust rock
     * as the rim face, and asking for the whole apron inside left the back-left
     * mesa, the one the hero sees beside the road, as a two-metre mound. */
    if (lim) e = Math.min(e, lim(x, z) - (CLIFF_W + 2));
    /* The apron is straight at its own repose angle, with a 3 m SOFT FOOT where
     * it runs out onto the flat: a straight apron meets the plain on a crease,
     * and the rock-to-sand colour edge sat on that crease and came back as a row
     * of teeth in the close shot. Out on the foot the ground is within a degree
     * of level, so the edge is a quiet staircase on flat sand. C1 at the join,
     * and the rim face starts from wherever the apron tops out. */
    const g = TALUS_F / talus;                   // apron slope, in profile units
    const top0 = g * (talus - TALUS_FOOT / 2);   // where the apron meets the rim face
    const t = e + CLIFF_W + talus;                // metres in from the toe
    let p;
    if (e >= 0) p = 1;
    else if (e > -CLIFF_W) p = top0 + (1 - top0) * (1 + e / CLIFF_W);
    else if (t > TALUS_FOOT) p = g * (t - TALUS_FOOT / 2);
    else if (t > 0) p = g * t * t / (2 * TALUS_FOOT);
    else p = 0;
    if (p > 0 && (!best || p * m.hk > best.p * best.m.hk)) best = { p, e, m };
  }
  return best;
}

/** THE WASH: metres off its own wandering centreline (`d`), the bed half width on
 *  this side (`half`) and how much of itself the channel is here (`w`, 1 along
 *  its run, easing to 0 at the head and where it sinks away). Null well clear of
 *  the course. What the channel gives way to is the factory's business (washW). */
function washAt(x, z, c) {
  const a = x * WASH_N[0] + z * WASH_N[1];
  const i = Math.round((a - WASH_A0) / WASH_PERIOD);
  const C0 = WASH_A0 + i * WASH_PERIOD;
  if (Math.abs(a - C0) > 48) return null;
  const s = x * WASH_D[0] + z * WASH_D[1];
  /* Two scales of wander, and a 1-D field sampled ALONG the course, so the bed
   * meanders without ever doubling back or splitting the way a 2-D contour does. */
  const m = 6 * (c.fbm(s / 47, i * 3.7 + 0.5, c.seed + 51, 2) - 0.5) * 2
          + 1.5 * (c.fbm(s / 17, i * 3.7 + 9.5, c.seed + 52, 2) - 0.5) * 2;
  /* The course as a line z(u), u metres from the highway's centreline: `far` is
   * its own bearing, `zX` the square reach, taken where the bearing leaves the
   * road's downstream side and centred on a highway tile (8k + 4). */
  const u = x - roadOf(x).xc, au = Math.abs(u);
  const z0 = x - u + C0 / WASH_N[1];
  const zX = Math.round((z0 + WASH_SQ - 4) / 8) * 8 + 4;
  const q = c.clamp((au - WASH_SQ) / WASH_EASE, 0, 1), b = c.smooth(q);
  const zc = c.lerp(zX, z0 + u + m / WASH_N[1], b);
  const slope = b + (z0 + u - zX) * 6 * q * (1 - q) / WASH_EASE * (u < 0 ? -1 : 1);
  const dz = (z - zc) / Math.sqrt(1 + slope * slope);
  /* IT HEADS AT THE ESCARPMENT. A wash is water coming off high ground, so it
   * starts at the foot of the mesa line and runs out across the flat in front of
   * it; behind the line there is nothing to feed it. It sinks into the flat again
   * just short of the NEXT line, which keeps the field continuous where the
   * period wraps. It used to give out 24 to 44 m short, which on the composed
   * island was the last 10 m before the rim. */
  const am = x * MESA_N[0] + z * MESA_N[1];
  const ar = am - (MESA_A0 + Math.floor((am - MESA_A0) / MESA_PERIOD) * MESA_PERIOD);
  const w = c.smooth(c.clamp((ar - 2) / 12, 0, 1)) * c.smooth(c.clamp((MESA_PERIOD - 3 - ar) / 14, 0, 1));
  if (w <= 0) return null;
  /* Each bank wanders on its own, so the channel pinches and opens the way water
   * leaves one rather than running as a ditch of one width. */
  const half = WASH_HALF * (0.75 + 0.5 * c.fbm(s / 31, i * 3.7 + 4.5, c.seed + 53, 2))
    + 1.1 * (c.fbm(s / 7, i * 3.7 + (dz < 0 ? 21.5 : 33.5), c.seed + 54, 2) - 0.5);
  return { d: Math.abs(dz), half, w };
}

/** THE ROCK in one cell: a cluster of one to three boulders round a hashed
 *  centre, or in one cell in eight a low tor. Knob-free and cached per cell. */
const _rocks = new Map();
function rockCell(gx, gz, c) {
  const key = c.seed + ':' + gx + ':' + gz;
  const hit = _rocks.get(key);
  if (hit !== undefined) return hit;
  const h = (n) => c.hash2(gx, gz, c.seed + 701 + n);
  let out = null;
  if (h(0) < ROCK_P) {
    const px = (gx + 0.2 + 0.6 * h(1)) * ROCK_CELL;
    const pz = (gz + 0.2 + 0.6 * h(2)) * ROCK_CELL;
    out = [];
    if (h(3) < 0.2) {
      out.push({ x: px, z: pz, r: 5 + 2.5 * h(4), h: 2.4 + 1.4 * h(5) });
    } else {
      /* Nothing under 3.6 m across: smaller than that a boulder is two quads at
       * the default pitch and reads as litter, not rock. */
      const n = 1 + Math.floor(h(4) * 3);
      for (let b = 0; b < n; b++) {
        const g = (m) => c.hash2(gx * 7 + b, gz, c.seed + 721 + m);
        const r = 1.8 + 2.2 * g(0);
        out.push({ x: px + (g(1) - 0.5) * 7, z: pz + (g(2) - 0.5) * 7, r, h: r * (0.55 + 0.3 * g(3)) });
      }
    }
  }
  _rocks.set(key, out);
  return out;
}

/* ---------------------------------------------------------------- the ground
 *
 * THE OUTLINE IS A LINE, NOT A SET OF QUADS. The core keeps or drops whole grid
 * cells, so every curve on an island came back as a one-metre staircase with a
 * wall face on each tread (kit review, 2026-12-25). Here the island is the ground
 * where one signed field is positive, and each grid triangle the zero line crosses
 * is cut along it. Colour edges are cut the same way: the wash's bed and the lip
 * of its banks, the clay pans, the boulders and the toe of a mesa.
 *
 * It is watertight by construction rather than by care. A point is made once per
 * grid edge and shared by both triangles on it; the walls stand on whichever top
 * edges end up with one owner; and the underside is the top's own triangles turned
 * over. The heights are the core's own heightAt() at every point, so a part
 * placed by it still stands on the mesh. */
const JOINT = 8;              // the highway tile's length: where a cut may fall
const RIM_OUT = 0.7;          // metres the outline stands outside the core's rim line
const BELLY = 4.5;            // how much deeper the island is inside than at its rim
const BELLY_RUN = 16;         // metres in from the rim over which it gets there
const T_MIN = 0.08;           // a cut stays this share of an edge clear of its ends

/** THE ISLAND'S OUTLINE as a signed field, metres-like, > 0 on the island: the
 *  core's own ragged rim, SQUARED OFF ACROSS THE ROAD at a tile joint at both ends
 *  so whole 8 m tiles run rim to rim. Which joint: the one nearest where the rim
 *  crosses the formation (the median over its columns), so the cut takes back or
 *  adds at most half a tile. The band beside the road is faired into the rim, and
 *  ground that ran out past a cut is chamfered back at 45 degrees, because a
 *  finger of desert standing out beside a road end reads as a broken piece. Where
 *  the road does not cross the island the rim is left alone. */
function islandOutline(o) {
  const { ox, oz, W, res, rimIn, xc } = o;
  const N = Math.round(W / res), S = N + 1;
  /* One landmass, no holes: the rim is noise against a radius, and nothing in it
   * promises a single piece. Anything not joined to the biggest one is dropped and
   * a pond of nothing inside it is filled, on the vertex grid the mesh is cut on. */
  const raw = (x, z) => rimIn(x, z) + RIM_OUT;
  let ends = null;
  if (xc !== null) {
    const los = [], his = [], zm = oz + W / 2;
    for (let dx = -HW + 0.5; dx < HW; dx++) {
      if (xc + dx < ox || xc + dx > ox + W || raw(xc + dx, zm) <= 0) { los.length = 0; break; }
      let lo = zm, hi = zm;
      while (lo > oz && raw(xc + dx, lo) > 0) lo -= 0.5;
      while (hi < oz + W && raw(xc + dx, hi) > 0) hi += 0.5;
      los.push(lo); his.push(hi);
    }
    if (los.length) {
      const median = (a) => { a.sort((p, q) => p - q); return a[a.length >> 1]; };
      const zS = Math.round(median(los) / JOINT) * JOINT, zN = Math.round(median(his) / JOINT) * JOINT;
      if (zS < zm && zm < zN && zS >= oz && zN <= oz + W) ends = [zS, zN];
    }
  }
  const BAND = HW + MODULE;     // a module beside the formation, so no shoulder tile meets a notch
  const field = (x, z) => {
    const r = raw(x, z);
    if (!ends) return r;
    const du = Math.abs(x - xc) - BAND;
    const b = -du, h = Math.max(8 - Math.abs(r - b), 0) / 8;
    const joined = Math.max(r, b) + h * h * 2;          // smooth union, 8 m of fairing
    const past = Math.min(z - ends[0], ends[1] - z) + Math.max(0, du);
    /* Dead straight across the band; beyond it the corner the chamfer makes with
     * the rim is rounded off, or it stands out beside the road end as a spike. */
    const k = 10 * clamp(du / 5, 0, 1);
    const g = k > 0 ? Math.max(k - Math.abs(joined - past), 0) / k : 0;
    return Math.min(joined, past) - g * g * k / 4;
  };
  /** How deep the underside bellies here, 0 at the rim to 1 inside. Its own
   *  function, because the outline's folds — where the road's cut meets the rim —
   *  came out as creases right across the bottom. */
  const belly = (x, z) => {
    const e = (v) => smooth(clamp(v / BELLY_RUN, 0, 1));
    const r = raw(x, z);
    if (!ends) return e(r);
    const b = BAND - Math.abs(x - xc), h = Math.max(16 - Math.abs(r - b), 0) / 16;
    return e(Math.max(r, b) + h * h * 4) * e(z - ends[0]) * e(ends[1] - z);
  };
  const grid = new Float64Array(S * S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const edge = Math.min(i, j, N - i, N - j) * res;    // never past the block itself
    grid[j * S + i] = Math.min(field(ox + i * res, oz + j * res), edge);
  }
  const flood = (seeds, ok) => {
    const seen = new Uint8Array(S * S), st = [];
    for (const k of seeds) if (ok(k) && !seen[k]) { seen[k] = 1; st.push(k); }
    while (st.length) {
      const k = st.pop(), i = k % S, j = (k - i) / S;
      for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
        if (a < 0 || b < 0 || a >= S || b >= S) continue;
        const q = b * S + a;
        if (!seen[q] && ok(q)) { seen[q] = 1; st.push(q); }
      }
    }
    return seen;
  };
  let main = null, most = 0;
  const done = new Uint8Array(S * S);
  for (let k = 0; k < S * S; k++) {
    if (grid[k] <= 0 || done[k]) continue;
    const f = flood([k], (q) => grid[q] > 0);
    let n = 0;
    for (let q = 0; q < S * S; q++) if (f[q]) { n++; done[q] = 1; }
    if (n > most) { most = n; main = f; }
  }
  const rim = [];
  for (let k = 0; k < S; k++) rim.push(k, (S - 1) * S + k, k * S, k * S + S - 1);
  const sea = flood(rim, (q) => !main[q]);
  const fix = new Map();
  for (let k = 0; k < S * S; k++) {
    if (grid[k] > 0 && !main[k]) fix.set(k, -0.5);
    else if (grid[k] <= 0 && !sea[k]) fix.set(k, 0.5);
  }
  const at = (x, z) => {
    const i = Math.round((x - ox) / res), j = Math.round((z - oz) / res);
    if (i >= 0 && j >= 0 && i < S && j < S) {
      const k = j * S + i;
      if (fix.has(k)) return fix.get(k);
      if (Math.abs(ox + i * res - x) < 1e-9 && Math.abs(oz + j * res - z) < 1e-9) return grid[k];
    }
    return field(x, z);
  };
  return { at, ends, belly };
}

/** The mesh for either edge mode. `zones` are painted last-wins, each a signed
 *  field and a colour; `over` (the road) paints by the face above them all, `base`
 *  what none of them claims. */
function buildGround(k) {
  const { t, ox, oz, W, seed, outline, zones } = k;
  const res = t.res, N = Math.round(W / res), S = N + 1, NZ = zones.length;
  const X = [], Y = [], Z = [], F = [], V = zones.map(() => []);
  /* The grid's heights are read back off the core's own mesh where it has them:
   * heightAt() gives the same number for a hundred times the work. */
  const known = new Map(), P = t.positions;
  for (let n = 0; n < P.length; n += 3) {
    const g = Math.round((P[n + 2] - oz) / res) * S + Math.round((P[n] - ox) / res);
    if (!known.has(g)) known.set(g, P[n + 1]);
  }
  const addPoint = (x, z, onLine, g) => {
    // A colour cut along the rim itself can fall a hair outside the true line; it
    // is still on the island, because the edge it was made on is.
    const id = X.length, f = outline ? (onLine ? 0 : g === undefined ? Math.max(0, outline(x, z)) : outline(x, z)) : 1;
    X.push(x); Z.push(z); F.push(f);
    if (f < -1e-9) {                         // off the island: never in a face
      Y.push(0);
      for (let n = 0; n < NZ; n++) V[n].push(-1);
      return id;
    }
    const y = known.get(g) ?? t.heightAt(x, z);
    Y.push(y);
    /* On a tile no colour edge reaches the block's boundary, because a point there
     * that the neighbour does not have is a crack waiting for a rounding. */
    const seam = !outline && Math.min(x - ox, z - oz, ox + W - x, oz + W - z) < 1e-6;
    for (let n = 0; n < NZ; n++) V[n].push(seam ? -1 : zones[n].s(x, z, y));
    return id;
  };
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) addPoint(ox + i * res, oz + j * res, false, j * S + i);

  // The point where field `A` crosses the edge a-b, made once and shared.
  const cuts = new Map();
  const cross = (A, tag, a, b) => {
    const p = a < b ? a : b, q = a < b ? b : a;
    const key = tag + ':' + p + ':' + q;
    let id = cuts.get(key);
    if (id === undefined) {
      const f = clamp(A[p] / (A[p] - A[q]), T_MIN, 1 - T_MIN);
      id = addPoint(X[p] + (X[q] - X[p]) * f, Z[p] + (Z[q] - Z[p]) * f, tag < 0);
      if (tag >= 0) V[tag][id] = 0;
      cuts.set(key, id);
    }
    return id;
  };
  /** Split a triangle by the sign of A: [inside pieces, outside pieces]. A corner
   *  exactly on the line belongs to both sides, so a cut along a grid line falls
   *  on it exactly. */
  const split = (tri, A, tag) => {
    const g = tri.map((v) => (A[v] > 1e-9 ? 1 : A[v] < -1e-9 ? -1 : 0));
    if (!g.includes(-1)) return [[tri], []];
    if (!g.includes(1)) return [[], [tri]];
    const pos = [], neg = [];
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3], ga = g[e], gb = g[(e + 1) % 3];
      if (ga >= 0) pos.push(a);
      if (ga <= 0) neg.push(a);
      if (ga * gb < 0) { const m = cross(A, tag, a, b); pos.push(m); neg.push(m); }
    }
    // A four-sided piece folds on its shorter diagonal.
    const tris = (P) => {
      if (P.length < 4) return [P];
      const d = (a, b) => (X[a] - X[b]) ** 2 + (Z[a] - Z[b]) ** 2;
      return d(P[0], P[2]) <= d(P[1], P[3]) ? [[P[0], P[1], P[2]], [P[0], P[2], P[3]]] : [[P[0], P[1], P[3]], [P[1], P[2], P[3]]];
    };
    return [tris(pos), tris(neg)];
  };

  /** A zone too fine for this pitch (a boulder is two quads across at 2 m) takes or
   *  leaves whole triangles, and the triangles go where they show. */
  const whole = (tri, A) => (A[tri[0]] + A[tri[1]] + A[tri[2]] > 0 ? [[tri], []] : [[], [tri]]);

  /* [a, b, c, top zone or -1]. Every piece is cut by every zone, even one already
   * claimed by a zone above: a cut made on one side of a shared edge and not the
   * other is a crack. */
  const top = [];
  const paintSplit = (tri) => {
    let pieces = [[tri, -1]];
    for (let n = NZ - 1; n >= 0; n--) {
      const next = [];
      for (const [q, z] of pieces) {
        const [ins, out] = zones[n].cut === false ? whole(q, V[n]) : split(q, V[n], n);
        for (const r of ins) next.push([r, z < 0 ? n : z]);
        for (const r of out) next.push([r, z]);
      }
      pieces = next;
    }
    for (const [q, z] of pieces) top.push([q[0], q[1], q[2], z]);
  };
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * S + i, b = a + S, c = b + 1, d = a + 1;
      for (const tri of [[a, b, c], [a, c, d]]) {
        if (!outline) { paintSplit(tri); continue; }
        for (const q of split(tri, F, -1)[0]) paintSplit(q);
      }
    }
  }

  const pos = [], col = [];
  const face = (ax, ay, az, bx, by, bz, cx, cy, cz, c) => {
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    for (let m = 0; m < 3; m++) col.push(c[0], c[1], c[2]);
  };
  const edges = new Map();
  for (const [a, b, c, n] of top) {
    const ux = X[b] - X[a], uy = Y[b] - Y[a], uz = Z[b] - Z[a];
    const wx = X[c] - X[a], wy = Y[c] - Y[a], wz = Z[c] - Z[a];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const mx = (X[a] + X[b] + X[c]) / 3, my = (Y[a] + Y[b] + Y[c]) / 3, mz = (Z[a] + Z[b] + Z[c]) / 3;
    const c0 = k.over(mx, mz, my)
      ?? (n >= 0 ? zones[n].color : ny / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1) < k.steepCos ? k.steep : k.base(mx, mz));
    face(X[a], Y[a], Z[a], X[b], Y[b], Z[b], X[c], Y[c], Z[c], k.blend ? blendEdge(c0, mx, mz, ox, oz, W, k.blend) : c0);
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      if (!edges.delete(q + ',' + p)) edges.set(p + ',' + q, [p, q]);
    }
  }
  if (!outline) return { positions: new Float32Array(pos), colors: new Float32Array(col) };

  /* THE UNDERSIDE. The shared field less a constant slab at the rim, as the core
   * hangs it, bellying down inside. The slab alone was thinner than some of what
   * stands on it is deep: the foot of a wide part bedded into sloping ground came
   * out through the bottom, an orange sliver in every view from below. */
  const floorY = X.map((x, i) => (F[i] < -1e-9 ? 0 : baseHeight(x, Z[i], seed) - k.skirtDepth - BELLY * k.belly(x, Z[i])));
  for (const [p, q] of edges.values()) {
    face(X[p], Y[p], Z[p], X[p], floorY[p], Z[p], X[q], floorY[q], Z[q], k.side);
    face(X[p], Y[p], Z[p], X[q], floorY[q], Z[q], X[q], Y[q], Z[q], k.side);
  }
  for (const [a, b, c] of top) face(X[a], floorY[a], Z[a], X[c], floorY[c], Z[c], X[b], floorY[b], Z[b], k.under);
  return { positions: new Float32Array(pos), colors: new Float32Array(col) };
}

/** The core's own edge blend (it keeps the function to itself): toward each
 *  neighbour's tone at the mirrored point, half and half at the seam. */
function blendEdge(c, x, z, ox, oz, W, blend) {
  const width = blend.width ?? 14;
  let out = c;
  for (const [side, d, mx, mz] of [
    ['west', x - ox, 2 * ox - x, z], ['east', ox + W - x, 2 * (ox + W) - x, z],
    ['north', z - oz, x, 2 * oz - z], ['south', oz + W - z, x, 2 * (oz + W) - z],
  ]) {
    const other = blend[side];
    if (!other || d >= width || d < 0) continue;
    const n = typeof other === 'function' ? other(mx, mz) : other;
    if (!n) continue;
    const w = 0.5 * smooth(1 - d / width);
    out = [lerp(out[0], n[0], w), lerp(out[1], n[1], w), lerp(out[2], n[2], w)];
  }
  return out;
}

/* -------------------------------------------------------------- the factory */

export function createAsset(o = {}) {
  const p = {};
  for (const k of Object.keys(params)) p[k] = o[k] !== undefined ? o[k] : params[k].default;
  // A colorway sets the zones the caller did not name, so picking a scheme and
  // then overriding one colour both work.
  const cw = COLORWAYS[p.colorway] ?? COLORWAYS['high-desert'];
  for (const z of ZONES) if (o[z] === undefined) p[z] = cw[z];

  // Vertex colour is LINEAR; the hex above is sRGB. THREE.Color converts on
  // construction, so read .r/.g/.b and never convert again.
  const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  const col = {};
  for (const z of ZONES) col[z] = rgb(p[z]);

  const cx = o.cx ?? 5, cz = o.cz ?? 2;
  const seed = o.seed ?? 1;
  const res = Number(p.res);
  const relief = Number(p.relief);
  const span = Number(p.span);
  const W = CHUNK * clampNum(Math.round(span), 1, 4);
  const ox = cx * CHUNK, oz = cz * CHUNK;

  const kH = Number(p.highway), kM = Number(p.mesas), kW = Number(p.wash);
  const kR = Number(p.rocks), kD = Number(p.desert), kT = Number(p.terrace);

  const MESA_H = MESA_A * relief * kM;
  const WASH_H = WASH_A * relief * kW;
  const ROCK_K = relief * kR;
  const HUMMOCK_H = 1.0 * relief * kD;
  const PAN_D = 0.6 * relief * kD;
  const RIPPLE_H = 0.35 * relief * kD;

  const c01 = (v) => clamp(v, 0, 1);

  // The feature helpers only reach for the shared noise, so a minimal context is
  // enough to evaluate them before buildChunk hands its own back (the lot needs
  // the formation level before the chunk is built).
  const ctx0 = { seed, fbm, ridge, vnoise, hash2, baseHeight, clamp, smooth, lerp };

  /* THE RIM, ISLAND ONLY. Metres inside the island outline, by the core's own
   * rim formula. A tile is untouched, so its seams are exactly what they were. */
  const rimIn = p.edges !== 'island' ? null : (x, z) => {
    const u = (x - ox) * CHUNK / W, v = (z - oz) * CHUNK / W;
    const du = u - CHUNK / 2, dv = v - CHUNK / 2;
    const r = Math.sqrt(du * du + dv * dv) / (CHUNK / 2);
    const rim = 0.48 + fbm(u / 17, v / 17, (seed | 0) + 4241, 3) * 0.34;
    return (rim - r) * (W / 2);
  };

  /* ---------------------------------------------------------- the mesas */

  /** The mesa line as THIS build has it: aprons sized to its cap height and,
   *  on an island, every mesa kept inside the rim. */
  const mesa = memo((x, z, c) => mesaAt(x, z, c, rimIn, MESA_H));

  /** Metres of mesa over the plain here. The CAP IS LEVEL — it stands at the
   *  site's own ground plus its height, not at the local ground plus its height,
   *  because a caprock is one bed and a mesa whose top tilts with the country
   *  under it reads as a ramp. The levelling fades in with the height, so a
   *  low setting of the knob does not dig a mesa-shaped pit where the field
   *  runs high. */
  const mesaH = (x, z, c) => {
    if (MESA_H <= 0.05) return 0;
    const f = mesa(x, z, c);
    if (!f) return 0;
    const H = MESA_H * f.m.hk;
    const lev = clamp(H / 4, 0, 1);
    return f.p * (H + (f.m.base - c.baseHeight(x, z, c.seed)) * lev);
  };

  /* ------------------------------------------------------------ the wash */

  /** The wash after it gives way to the things it must not run through: the
   *  mesas, which are standing because the water went round them, and the
   *  roadside lot, which was filled level across it. `lip` is metres inside the
   *  top of the bank and `bed` metres inside its foot, both signed, so the mesh is
   *  cut along them; `cut` is the share of the full depth, a straight batter
   *  between the two. Giving way narrows the channel as it shallows it, so it
   *  runs out to a point. Null where there is no channel within 9 m. */
  const washW = memo((x, z, c) => {
    const a = washAt(x, z, c);
    if (!a || a.d > a.half + WASH_BANK + 9) return null;
    let w = a.w;
    const f = mesa(x, z, c);
    if (f) w *= 1 - clamp(f.p * 6, 0, 1);
    for (const pd of ownPads) {
      const d = boxD(x - pd.x, z - pd.z, pd.w / 2, pd.d / 2, 0);
      if (d < 8) w *= clamp(d / 8, 0, 1);
    }
    const lip = w * (a.half + WASH_BANK) - (1 - w) * 0.5 - a.d;
    return { lip, bed: lip - WASH_BANK, cut: clamp(lip / WASH_BANK, 0, 1) };
  });

  /** How far the open desert's pans and hummocks stand back from the channel: 0
   *  on it, 1 from 8 m off. A pan is the bed's own pale tone, and one lying
   *  against the bank is what made the channel read as mottled sand. */
  const offWash = (w) => (w ? 1 - c01((w.lip + 8) / 6) : 1);

  /* ------------------------------------------------------------- the rock */

  /** Boulders, as a height fraction and the share of a boulder's own height
   *  the point is at. Held off the highway land (a boulder the formation cut in
   *  half is a cut face, not a rock), off the wash bed, off the mesa caps and
   *  rims, and in island mode off the rim. */
  const rockAt = (x, z, c) => {
    const gx0 = Math.floor(x / ROCK_CELL), gz0 = Math.floor(z / ROCK_CELL);
    let best = 0, top = 0;
    for (let b = -1; b <= 1; b++) {
      for (let a = -1; a <= 1; a++) {
        const cell = rockCell(gx0 + a, gz0 + b, c);
        if (!cell) continue;
        for (const r of cell) {
          const dx = x - r.x, dz = z - r.z;
          if (dx * dx + dz * dz > r.r * r.r * 1.6) continue;
          if (!rockOk(r, c)) continue;
          let d = Math.sqrt(dx * dx + dz * dz) / r.r;
          // Ragged, not compassed: a boulder drawn with a compass is a dome.
          d *= 0.86 + 0.28 * c.fbm(x / 3, z / 3, c.seed + 731, 2);
          if (d >= 1) continue;
          const v = c.smooth(c.clamp((1 - d) / 0.6, 0, 1)) * r.h;
          if (v > best) { best = v; top = (1 - d); }
        }
      }
    }
    return { h: best, w: top };
  };
  const _rockOk = new Map();
  function rockOk(r, c) {
    const key = r.x + ':' + r.z;
    let ok = _rockOk.get(key);
    if (ok !== undefined) return ok;
    ok = true;
    if (Math.abs(r.x - roadOf(r.x).xc) < HW + 4 + r.r) ok = false;
    else if (rimIn && rimIn(r.x, r.z) < r.r + 3) ok = false;
    else {
      const w = washAt(r.x, r.z, c);
      if (w && w.d < w.half + WASH_BANK + r.r + 1) ok = false;
      const f = mesa(r.x, r.z, c);
      if (f && f.p > TALUS_F * 0.6) ok = false;   // on a cap or a rim: no
    }
    _rockOk.set(key, ok);
    return ok;
  }

  /* --------------------------------------------------------- the desert */

  /** Everything this kit grows out of noise on the open flat, held off the wash
   *  — a graded arroyo floor with hummocks in it is a dune field — and off the
   *  mesas, whose caps are one level bed of rock. */
  const desertH = (x, z, c) => {
    if (HUMMOCK_H === 0) return 0;
    const f = floorAt(x, z, c);
    const w = washW(x, z, c);
    const off = offWash(w), dn = f.dn * off;
    let keep = w ? 1 - w.cut : 1;
    if (MESA_H > 0.05) {
      const m = mesa(x, z, c);
      if (m) keep *= 1 - clamp(m.p * 2, 0, 1);
    }
    return (f.up * off * HUMMOCK_H - dn * PAN_D + rippleAt(x, z, c) * RIPPLE_H * (1 - dn)) * keep;
  };

  /* ---------------------------------------------------------- the highway */

  /* THE LEVEL OF A SECTION is the mean of the ground along the middle 80 m of
   * it, snapped to 25 cm, plus the lift. The ground AS THE KNOBS BUILT IT — the
   * shared field plus the desert floor — so a pan lying across the road does not
   * put the grade in a cutting; the mesas, the wash and the rock are left out on
   * purpose, because none of them should be able to move the level a road was
   * surveyed at. One value per section per build, because a level that varied
   * with where it was sampled would not be a level. */
  const _levels = new Map();
  const levelOf = (i, j) => {
    const key = i + ':' + j;
    let y = _levels.get(key);
    if (y === undefined) {
      const xc = ROAD_X0 + i * ROAD_PERIOD, z0 = SEC_Z0 + j * SEC;
      let s = 0, n = 0;
      for (let z = z0 + 24; z <= z0 + SEC - 24; z += 4) {
        s += baseHeight(xc, z, seed) + desertH(xc, z, ctx0);
        n++;
      }
      y = Math.round((s / n) * 4) / 4 + ROAD_LIFT;
      _levels.set(key, y);
    }
    return y;
  };

  /** The formation level at z on highway i: one level per section, with a
   *  straight incline across each section boundary. LINEAR, because an incline
   *  is a plane: a smoothstepped one is flat at both ends and twice as steep in
   *  the middle. */
  const formationAt = (i, z) => {
    const j = secIndex(z);
    const u = z - (SEC_Z0 + j * SEC);
    if (u < INCL) return lerp(levelOf(i, j - 1), levelOf(i, j), (u + INCL) / (2 * INCL));
    if (u > SEC - INCL) return lerp(levelOf(i, j), levelOf(i, j + 1), (u - (SEC - INCL)) / (2 * INCL));
    return levelOf(i, j);
  };

  /** THE EARTHWORK. The ground, clamped into a wedge around the formation:
   *  never higher than a cut batter rising from its edge, never lower than a
   *  fill batter falling from it, and exactly the formation level across its
   *  16 m. Run in `shape`, on the ACCUMULATED height, because a cutting is a
   *  statement about the ground that is there, not one more displacement added
   *  to it. Where the desert already lies inside the wedge it does nothing. */
  const earthwork = (h, x, z, c) => {
    const L = roadOf(x);
    const dx = Math.abs(x - L.xc);
    if (dx > HW + 48) return h;
    const F = formationAt(L.i, z);
    const e = dx > HW ? dx - HW : 0;
    const t = clamp(h, F - S_FILL * e, F + cutSlope(x, z, c) * e);
    return kH >= 1 ? t : lerp(h, t, kH);
  };

  /** How steep the cut stands here: the sand batter on the open desert, a rock
   *  cut once the grade is into a mesa's apron. Continuous in the apron's own
   *  profile, so the batter turns from one to the other without a step. */
  const cutSlope = (x, z, c) => {
    if (MESA_H <= 0.05) return S_CUT;
    const f = mesa(x, z, c);
    return f ? lerp(S_CUT, S_ROCK, clamp(f.p / (TALUS_F * 0.5), 0, 1)) : S_CUT;
  };

  /** The ground as the desert made it, before the highway: the shared field and
   *  every landform of this kit. The paint asks it whether the earthwork cut a
   *  point down or built it up. */
  const natural = (x, z, c) => {
    const w = washW(x, z, c);
    return baseHeight(x, z, seed) + desertH(x, z, c) + rockAt(x, z, c).h * ROCK_K
      + mesaH(x, z, c) - (w ? w.cut * WASH_H : 0);
  };

  /* THE ROADSIDE LOT. A whole number of 4 m modules, levelled AT HIGHWAY LEVEL
   * beside the formation rather than in the middle of the block: the middle of
   * the block is the road's business, and a lot levelled to the ground's own
   * mean would sit a few centimetres off the grade the turnoff tile has to meet.
   * Its road-side edge is the formation edge. It is FOUND rather than stamped:
   * the nearest place to the block's middle, on either side of the road, whose
   * footprint is clear of the wash (a lot levelled across a gully fills it),
   * clear of a mesa's apron (a lot levelled into one is a quarry), and on an
   * island inside the rim. The first cut only slid off the wash, and on the
   * default block that walked it straight up the road onto the mesa's apron and
   * half off the back of the island. If nothing of the asked-for size fits, it
   * comes down a module at a time. Clamped clear of the skirt, because the core
   * refuses a pad that reaches it and a knob a buyer can reach should not throw.
   * Measured against the mesas at their DEFAULT height, so where the lot goes
   * does not change because a slider moved. */
  const padBlend = 3;
  const ownPads = [];
  const nPad = Math.round(Number(p.pad));
  const L0 = roadOf(ox + W / 2);
  if (nPad > 0) {
    const near = ox + W / 2 >= L0.xc ? 1 : -1;
    const zm = oz + W / 2;
    const clearOf = (x0, x1, z0, z1) => {
      for (let x = x0 - 6; x <= x1 + 6; x += 2) {
        for (let z = z0 - 6; z <= z1 + 6; z += 2) {
          if (washAt(x, z, ctx0)) return false;
          const f = mesaAt(x, z, ctx0, null, MESA_A);
          if (f && f.p > 0) return false;
          const rim = x >= x0 && x <= x1 && z >= z0 && z <= z1 && rimIn;
          if (rim && rimIn(x, z) < 2) return false;
        }
      }
      return true;
    };
    for (let w = nPad * MODULE; w > 0 && !ownPads.length; w -= MODULE) {
      // Edges on module lines: an even count of modules centres on a module
      // line, an odd one on a cell middle.
      const off = (w / MODULE) % 2 === 0 ? 0 : MODULE / 2;
      const zc = Math.round((zm - off) / MODULE) * MODULE + off;
      for (let step = 0; step <= 14 && !ownPads.length; step++) {
        for (const side of [near, -near]) {
          for (const sg of step ? [1, -1] : [1]) {
            if (ownPads.length) break;
            const pz = zc + sg * step * MODULE;
            const x0 = side > 0 ? L0.xc + HW : L0.xc - HW - w, x1 = x0 + w;
            if (pz - w / 2 - padBlend - 1 < oz + SKIRT || pz + w / 2 + padBlend + 1 > oz + W - SKIRT) continue;
            if (x0 - padBlend - 1 < ox + SKIRT || x1 + padBlend + 1 > ox + W - SKIRT) continue;
            if (!clearOf(x0, x1, pz - w / 2, pz + w / 2)) continue;
            ownPads.push({ x: x0 + w / 2, z: pz, w, d: w, y: formationAt(L0.i, pz) });
          }
        }
      }
    }
    /* A block the highway does not cross — a single chunk is one — still gets
     * its plot, in the middle and at the ground's own mean (the core reads it),
     * because a knob that silently does nothing on some blocks is a broken knob. */
    if (!ownPads.length) {
      const padMax = Math.max(0, Math.floor((W - 2 * (SKIRT + padBlend) - 2) / MODULE)) * MODULE;
      const w = Math.min(nPad * MODULE, padMax);
      if (w > 0) ownPads.push({ x: ox + W / 2, z: oz + W / 2, w, d: w, roadside: false });
    }
  }

  /* WHERE EACH ZONE ENDS, as a signed distance-like number: >= 0 inside. The paint
   * reads the sign, and the mesh is cut along the zero line (see buildGround), so
   * a colour edge is a line on the ground and not a staircase of quads. */
  const panS = (x, z, c) => (kD <= 0.15 ? -1 : floorAt(x, z, c).dn * offWash(washW(x, z, c)) - 0.55);
  const rockS = (x, z, c) => (kR <= 0.15 || ROCK_K <= 0.1 ? -1 : rockAt(x, z, c).h - 0.25);
  const mesaS = (x, z, c) => {
    if (kM <= 0.1 || MESA_H <= 0.5) return -1;
    const f = mesa(x, z, c);
    return f ? f.p - 0.01 : -0.01;
  };
  const rimS = (x, z, out) => {
    if (kM <= 0.1 || MESA_H <= 0.5) return -1;
    const f = mesa(x, z, ctx0);
    return f ? f.e + out : -9;
  };
  const NO_WASH = { lip: -1, bed: -1 };
  const washS = (x, z, h, c) => {
    if (kW <= 0.15 || WASH_H <= 0.3) return NO_WASH;
    const w = washW(x, z, c);
    if (!w || w.lip < -2) return NO_WASH;
    /* Only where the channel is really open: the road's fill, a lot or a building
     * pad laid across it is not a wash bed however the course runs. Weathering
     * moves the whole ground, so it widens what still counts. */
    const open = (natural(x, z, c) + 0.45 + 4 * Number(p.erosion) - h) * 2;
    return { lip: Math.min(w.lip, open), bed: Math.min(w.bed, open) };
  };

  let openGround = false;       // true while only the bands are being asked for
  const features = [
    /* The desert floor first: everything else lies on it. Its PANS are the one
     * paint it owns — the dead-flat clay where sheet water stood and dried — and
     * that paint survives `relief` 0, because whether ground is hardpan is not a
     * question about vertical exaggeration. The hummocks show by their shading. */
    {
      name: 'desert-floor',
      height: desertH,
      paint: (x, z, h, ny, c) => (panS(x, z, c) >= 0 ? col.hardpan : null),
    },
    {
      name: 'rock-scatter',
      height: (x, z, c) => (ROCK_K <= 0 ? 0 : rockAt(x, z, c).h * ROCK_K),
      paint: (x, z, h, ny, c) => (rockS(x, z, c) >= 0 ? col.boulder : null),
    },
    /* The mesas after the rock, so a boulder fallen onto an apron is part of
     * the apron. ONE TONE from the cap to the toe, which is how the kit's concept
     * draws them and was not the first cut: with the apron a lighter tan, the
     * colour edge sat on the crease at the foot of the rim — a curve across the
     * vertex grid, decided per face by slope — and the close shot showed a row of
     * rust teeth biting down into the tan the whole way round every mesa. One
     * tone puts the only colour edge at the toe, where the ground is all but
     * flat, and the mesh is cut along it. */
    {
      name: 'mesa-line',
      height: mesaH,
      paint: (x, z, h, ny, c) => (mesaS(x, z, c) >= 0 ? col.rock : null),
    },
    {
      name: 'dry-wash',
      height: (x, z, c) => {
        if (WASH_H === 0) return 0;
        const w = washW(x, z, c);
        return w ? -w.cut * WASH_H : 0;
      },
      /* Two tones, a pale bed between darker cut banks, both edges cut into the
       * mesh along the line itself. An earlier cut left the banks in the sand's
       * own tone to hide the teeth a per-face edge drew down them, and with that
       * the whole channel went missing from the store camera. */
      paint: (x, z, h, ny, c) => {
        const w = washS(x, z, h, c);
        return w.bed >= 0 ? col.washbed : w.lip >= 0 ? col.boulder : null;
      },
    },
    /* THE HIGHWAY LAST, because paint is last-wins and a road across a wash or
     * past a boulder is still the road. It has no height of its own — the
     * earthwork runs in `shape` — so what lives here is the paint: the 8 m of
     * roadbed down the middle where the highway tile goes, a 4 m gravel shoulder
     * either side, the lot, and beside the formation, the earthworks: where the
     * desert stood above the cut batter the road dug it away, and that face is
     * the cutting; where it lay below the fill batter the road built it up. */
    {
      name: 'highway',
      paint: (x, z, h, ny, c) => {
        const qx = qc(x, c), qz = qc(z, c);
        /* The lot is graded and rolled gravel, the shoulder's own tone, so it
         * reads as part of the road it was cut off rather than as one more pan.
         * Its edges are module lines, so the colour stops on a row of vertices. */
        for (const pd of ownPads) {
          if (Math.abs(qx - pd.x) < pd.w / 2 && Math.abs(qz - pd.z) < pd.d / 2) return col.gravel;
        }
        if (kH <= 0.15) return null;
        const L = roadOf(qx);
        const dx = Math.abs(qx - L.xc);
        if (dx > HW + 48) return null;
        const F = formationAt(L.i, qz);
        if (dx <= HW) {
          if (Math.abs(h - F) > 0.25) return null;       // a weathered bed
          return dx <= LANES ? col.roadbed : col.gravel;
        }
        const e = dx - HW;
        const G = natural(qx, qz, c);
        /* A cut shows rock only where it is a real cut. Through a half-metre
         * hummock the face is sand either side of the line it was dug on, and
         * painted as rock it drew a dark kerb down the whole road edge. */
        if (G > F + cutSlope(qx, qz, c) * e + 0.1) return G - F > 1.5 ? col.rock : null;
        /* And a fill bank is the desert's own sand pushed up, so it keeps the
         * sand: painted as shoulder gravel it doubled the grey band to 24 m and
         * left a sawtooth where the bank's toe wandered across the grid. The
         * grey now stops dead on the shoulder tile's own edge, a module line. */
        return null;
      },
    },
  ];

  /* Bands are metres of relief above the natural desert, not absolute height.
   * Everything this kit shapes paints itself above, so what is left for the
   * bands is the open sand, and the one fact about it worth a tone: ground sunk
   * well below the flat that nothing else claimed. */
  const datum = baseHeight((cx + 0.5) * CHUNK, (cz + 0.5) * CHUNK, seed);
  const bands = [
    { upTo: -1.3, color: col.boulder },
    { upTo: Infinity, color: col.sand },
  ];

  /* The slab under an island is hung off the shared field and anything cut below
   * it is clamped back up, so it has to be thicker than the deepest thing dug
   * into this ground — the wash bed at its deepest, or the cut the formation
   * takes through a rise — and no thicker, because every centimetre of slab is
   * rim wall in the picture. */
  const skirtDepth = Math.max(3.2, WASH_H * 1.15 + 1.4);

  // While the bands alone are wanted, every feature's paint stands aside.
  for (const f of features) { const pt = f.paint; f.paint = (...a) => (openGround ? null : pt(...a)); }

  const t = buildChunk({
    /* PADS ARE ALSO THE COMPOSITION'S CALL. The `pad` knob puts one roadside lot
     * beside the highway; anything a diorama places itself is appended, and
     * `flats` still finds the flattest spots automatically when asked. */
    pads: [...ownPads, ...(o.pads ?? [])],
    flats: o.flats ?? 0,
    flatSize: o.flatSize,
    flatSnap: o.flatSnap ?? MODULE,
    cx, cz, seed, res,
    span,
    edges: p.edges,
    flatten: Number(p.flatten),
    erosion: Number(p.erosion),
    features,
    /* THE EARTHWORK, then storey stepping, both on the ACCUMULATED height.
     * Stepping is held off the highway land, because a stepped formation is a
     * staircase, and off the wash, because a stepped arroyo is a flight of
     * ponds. */
    shape: (kH > 0 || kT > 0) ? (h, x, z, c) => {
      let y = kH > 0 ? earthwork(h, x, z, c) : h;
      if (kT > 0) {
        const dx = Math.abs(x - roadOf(x).xc);
        let w = kT * c.smooth(c.clamp((dx - (HW + 10)) / 6, 0, 1));
        if (w > 0 && WASH_H > 0) {
          const ww = washW(x, z, c);
          if (ww) w *= 1 - c.clamp(ww.cut * 3, 0, 1);
        }
        if (w > 0) y = c.lerp(y, Math.round(y / FLOOR) * FLOOR, w);
      }
      return y;
    } : null,
    bands,
    bandBy: 'relief',
    blend: o.blend ?? null,   // neighbour tones, wired by whoever lays the blocks
    /* 50 degrees, and the slopes on this ground are sized against it rather than
     * the other way round: the mesa rim faces stand near 73 and paint as rock
     * whatever else claims them, the aprons lie at 35 and the road batters at
     * 34 and 27, so on open ground the rock tone means a cliff. The mesas and
     * the wash paint themselves in any case: a cut bank stands at about 50 and
     * keeps its own tone either side of the line. */
    cliff: col.rock,
    cliffAngle: 50,
    water: null,
    padBlend,
    skirtDepth,
    skirtColor: col.rock,
    underColor: col.boulder,
  });

  /* The mesh: the core's heights on the core's grid, with the island's outline and
   * every colour edge cut along its own line (see buildGround). */
  const outline = p.edges === 'island'
    ? islandOutline({ ox, oz, W, res: t.res, rimIn, xc: kH > 0.15 ? L0.xc : null }) : null;
  const roadEnds = outline ? outline.ends : null;
  const onIsland = outline ? (x, z) => outline.at(x, z) > 0.3 : null;
  const built = buildGround({
    t, ox, oz, W, seed, skirtDepth, outline: outline ? outline.at : null, belly: outline ? outline.belly : null, blend: o.blend ?? null,
    zones: [
      { s: (x, z) => panS(x, z, ctx0), color: col.hardpan },
      { s: (x, z) => rockS(x, z, ctx0), color: col.boulder, cut: t.res <= 1 },
      { s: (x, z) => mesaS(x, z, ctx0), color: col.rock },
      // The mesa's arris and the foot of its rim face: no colour change, only the
      // crease cut where it lies, so a cliff line is a line and not a row of teeth.
      { s: (x, z) => rimS(x, z, CLIFF_W), color: col.rock, cut: t.res <= 1 },
      { s: (x, z) => rimS(x, z, 0), color: col.rock, cut: t.res <= 1 },
      { s: (x, z, y) => washS(x, z, y, ctx0).lip, color: col.boulder },
      { s: (x, z, y) => washS(x, z, y, ctx0).bed, color: col.washbed },
    ],
    /* The road and the lot lie on module lines and paint by the face, over
     * everything; what no zone claims takes the bands. */
    over: (x, z, y) => features[features.length - 1].paint(x, z, y, 1, { ...ctx0, res: t.res }),
    base: (x, z) => {
      openGround = true;
      const k = t.colorAt(x, z);
      openGround = false;
      return k === col.rock ? col.sand : k;
    },
    steep: col.rock, steepCos: CLIFF_COS, side: col.rock, under: col.boulder,
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(built.positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(built.colors, 3));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true, roughness: 0.96, metalness: 0,
  }));
  mesh.name = 'high-desert';

  const g = new THREE.Group();
  g.name = 'roadside-americana-terrain';
  g.add(mesh);

  /* A lone island presents like every other asset in the catalogue: centred on
   * the origin, its middle on y = 0. A TILE keeps its true world position,
   * because that position IS the contract with its neighbours. */
  if (p.edges === 'island') {
    const mid = t.width / 2;
    g.position.set(-(cx * CHUNK + mid), -t.heightAt(cx * CHUNK + mid, cz * CHUNK + mid), -(cz * CHUNK + mid));
  }

  /* WHERE THE MESAS ARE, in world coordinates, with the height of each cap: the
   * composition puts the kit's tall mesa backdrop piece and its rock outcrops
   * against these rather than on top of them. Only sites whose middle is on the
   * block, and on an island, inside the rim. */
  const mesas = [];
  if (MESA_H > 0.05) {
    const cs = [[ox, oz], [ox + W, oz], [ox, oz + W], [ox + W, oz + W]];
    const ss = cs.map(([x, z]) => x * MESA_R[0] + z * MESA_R[1]);
    const as = cs.map(([x, z]) => x * MESA_N[0] + z * MESA_N[1]);
    const i0 = Math.round((Math.min(...as) - MESA_A0) / MESA_PERIOD), i1 = Math.round((Math.max(...as) - MESA_A0) / MESA_PERIOD);
    const k0 = Math.floor((Math.min(...ss) - MESA_S0) / MESA_STEP), k1 = Math.ceil((Math.max(...ss) - MESA_S0) / MESA_STEP);
    for (let i = i0; i <= i1; i++) {
      for (let k = k0; k <= k1; k++) {
        const m = mesaSite(i, k, ctx0);
        if (!m || m.x < ox || m.x > ox + W || m.z < oz || m.z > oz + W) continue;
        if (rimIn && rimIn(m.x, m.z) < 0) continue;
        mesas.push({ kind: m.kind, x: +m.x.toFixed(2), z: +m.z.toFixed(2), top: +t.heightAt(m.x, m.z).toFixed(2) });
      }
    }
  }

  /* WHERE THE ROAD IS, for whoever lays highway tiles on it. The formation is
   * the one thing on this ground a composition has to hit to the centimetre: a
   * highway tile goes down at x = highway.x (world), y = highway.levelAt(z),
   * running along Z, with shoulder tiles at x +/- 6. In ISLAND mode the group is
   * translated, so subtract its position as for heightAt. */
  g.userData.terrain = {
    chunk: CHUNK, span: t.span, width: t.width, groundColor: t.groundColor, colorAt: t.colorAt, res, cx, cz, seed, edges: p.edges, datum,
    /* The RESOLVED knobs this block was built from, so a composition standing on
     * this ground can reproduce exactly the ground it was laid out on. */
    params: { ...p },
    module: MODULE, storey: FLOOR,
    heightAt: t.heightAt, slopeAt: t.slopeAt, seam: t.seam, pads: t.pads,
    /* The core scatters by its own rim; where the road cut took ground off the
     * island, a point there would stand in the air. Same points, same order. */
    scatter: onIsland ? (n, opt) => t.scatter(n + 64, opt).filter((s) => onIsland(s.x, s.z)).slice(0, n) : t.scatter,
    // Placement queries: where can I build, and what does the ground do along a line.
    flatAreas: t.flatAreas, profile: t.profile,
    highway: {
      axis: 'z',
      x: L0.xc,
      halfWidth: HW,
      lanesHalfWidth: LANES,
      levelAt: (z) => formationAt(L0.i, z),
      /* ISLAND ONLY: world z of the straight cuts the road runs out to, both on
       * tile joints (multiples of 8), so whole highway tiles fill
       * ends[0]..ends[1] exactly. null on a tile, which runs on into its
       * neighbours, or where the road does not cross the island. */
      ends: roadEnds,
      lot: ownPads[0] ?? null,
    },
    mesas,
  };
  return g;
}

/** The core keeps its own `clamp` private, and the lot cap needs one before
 *  buildChunk has handed a context back. */
function clampNum(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

export default createAsset;
