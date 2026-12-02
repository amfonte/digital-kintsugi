import type { SeamGeometrySource } from "./seams";
import { firstWallVertex } from "./vase-seam-fins";
import type { VesselSurfaces } from "./vessel-profile";

// Bowl-only port of the vase seat (vase-seam-fins.ts). The bowl is not a pure
// revolution: its handmade wobble moves the outer skin up to ~0.024 around
// theta, so one meridian is not a valid nearest-point lookup. Every query here
// searches the meridian at the vertex's own theta instead. The wobble is a few
// low harmonics, so the nearest point sits at (almost exactly) that theta.
// Nothing outside the bowl branch of scene.ts calls this file.

const coarseSamples = 512;
const coarseCell = 0.02;
const refineWindow = 2 / coarseSamples;
const refineSteps = 24;

// Base-rim band the clay seat touches. The foot ring turns sharply between
// s ~0.10 and ~0.20; every measured clay flake was inside this band.
const clayBandMin = 0.04;
const clayBandMax = 0.3;
// Theta-0 lookup is off by at most the wobble (~0.024), so anything deeper
// than this below the theta-0 skin cannot be outside the real one.
const deepInside = -0.03;
const wallPasses = 3;
// Wall seat stops short of the lip, whose rim crossing is tuned on its own.
const wallMaxS = 0.85;

type Projection = {
  lift: number;
  nx: number;
  ny: number;
  nz: number;
  px: number;
  py: number;
  pz: number;
  s: number;
};

function createProjector(surfaces: VesselSurfaces) {
  const radius = new Float64Array(coarseSamples + 1);
  const height = new Float64Array(coarseSamples + 1);
  const normalR = new Float64Array(coarseSamples + 1);
  const normalY = new Float64Array(coarseSamples + 1);
  const buckets = new Map<string, number[]>();

  for (let index = 0; index <= coarseSamples; index += 1) {
    const sample = surfaces.outerFast(0, index / coarseSamples);
    const key = `${Math.floor(sample.x / coarseCell)}|${Math.floor(sample.y / coarseCell)}`;

    radius[index] = sample.x;
    height[index] = sample.y;
    normalR[index] = sample.nx;
    normalY[index] = sample.ny;

    let bucket = buckets.get(key);

    if (!bucket) {
      bucket = [];
      buckets.set(key, bucket);
    }

    bucket.push(index);
  }

  // Rough (theta-0) nearest sample and lift, from the spatial hash.
  const rough = (r: number, y: number): { index: number; lift: number } => {
    const cellR = Math.floor(r / coarseCell);
    const cellY = Math.floor(y / coarseCell);
    let best = Number.POSITIVE_INFINITY;
    let nearest = -1;

    for (let dr = -2; dr <= 2; dr += 1) {
      for (let dy = -2; dy <= 2; dy += 1) {
        const bucket = buckets.get(`${cellR + dr}|${cellY + dy}`);

        if (!bucket) {
          continue;
        }

        for (const sample of bucket) {
          const distance = (radius[sample] - r) ** 2 + (height[sample] - y) ** 2;

          if (distance < best) {
            best = distance;
            nearest = sample;
          }
        }
      }
    }

    if (nearest < 0) {
      return { index: -1, lift: Number.NEGATIVE_INFINITY };
    }

    return {
      index: nearest,
      lift: (r - radius[nearest]) * normalR[nearest] + (y - height[nearest]) * normalY[nearest],
    };
  };

  // Exact projection onto the meridian at the vertex's own theta.
  const project = (x: number, y: number, z: number, sGuess: number): Projection => {
    const theta = Math.atan2(z, x);
    const distanceAt = (s: number): number => {
      const p = surfaces.outerFast(theta, s);

      return (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2;
    };
    // The guess came from theta 0; widen by the wobble before refining.
    let bestS = sGuess;
    let best = distanceAt(sGuess);

    for (let step = -16; step <= 16; step += 1) {
      const s = Math.min(1, Math.max(0, sGuess + (step * 0.003)));
      const distance = distanceAt(s);

      if (distance < best) {
        best = distance;
        bestS = s;
      }
    }

    let lo = Math.max(0, bestS - refineWindow);
    let hi = Math.min(1, bestS + refineWindow);

    for (let step = 0; step < refineSteps; step += 1) {
      const a = lo + (hi - lo) / 3;
      const b = hi - (hi - lo) / 3;

      if (distanceAt(a) < distanceAt(b)) {
        hi = b;
      } else {
        lo = a;
      }
    }

    const s = (lo + hi) / 2;
    // outerFast's normal is the ideal arc's; outerAt differentiates the
    // displaced skin, so it follows the wobble and the foot ring's turn.
    const p = surfaces.outerAt(theta, s);

    return {
      lift: (x - p.x) * p.nx + (y - p.y) * p.ny + (z - p.z) * p.nz,
      nx: p.nx,
      ny: p.ny,
      nz: p.nz,
      px: p.x,
      py: p.y,
      pz: p.z,
      s,
    };
  };

  return { project, rough };
}

// Clay flakes on the foot ring: fracture.ts retreats shard edges in the face's
// tangent plane, and near the ring's tight convex turn that overshoots and
// leaves cream clay up to ~0.0026 outside the bowl. Put any shard vertex in the
// base-rim band that is outside the skin onto its nearest skin point.
// A pure function of position, so shared edges move together (watertight).
export function seatBowlShards(
  shards: readonly { bisquePositions: number[]; glazePositions: number[] }[],
  surfaces: VesselSurfaces,
): void {
  const { project, rough } = createProjector(surfaces);
  const seat = (positions: number[]): void => {
    for (let vertex = 0; vertex < positions.length; vertex += 3) {
      const x = positions[vertex];
      const y = positions[vertex + 1];
      const z = positions[vertex + 2];
      const guess = rough(Math.hypot(x, z), y);
      const sGuess = guess.index / coarseSamples;

      if (guess.index < 0 || guess.lift < deepInside || sGuess < clayBandMin || sGuess > clayBandMax) {
        continue;
      }

      const hit = project(x, y, z, sGuess);

      if (hit.lift <= 0 || hit.s < clayBandMin || hit.s > clayBandMax) {
        continue;
      }

      positions[vertex] = hit.px;
      positions[vertex + 1] = hit.py;
      positions[vertex + 2] = hit.pz;
    }
  };

  for (const shard of shards) {
    seat(shard.glazePositions);
    seat(shard.bisquePositions);
  }
}

// Crack-wall rows that ride up out of the clay beside the cap (the shared
// builder offsets them along a chord that slants off the outer normal). Slide
// any wall vertex above wallDisp back along the skin normal to wallDisp, the
// vase/plate seatWall move. The cap is never touched. Seated to the ideal
// skin, no clay sag, as on the plate.
export function seatBowlWall(
  source: SeamGeometrySource,
  surfaces: VesselSurfaces,
  relief: number,
): void {
  const goldFill = 1.1;
  const wallFill = 0.85;
  const wallT = (goldFill - wallFill) / goldFill;
  const shaped = wallT * wallT * (3 - 2 * wallT);
  const baseSink = Math.max(0, relief) * 0.28;
  const wallDisp = Math.min(
    Math.max(0, relief) - baseSink,
    Math.max(-baseSink, relief * shaped - baseSink),
  );
  const { project, rough } = createProjector(surfaces);

  for (let index = firstWallVertex(source); index < source.totalVertexCount; index += 1) {
    const vertex = index * 3;
    const guess = rough(
      Math.hypot(source.positions[vertex], source.positions[vertex + 2]),
      source.positions[vertex + 1],
    );

    if (guess.index < 0 || guess.lift < deepInside) {
      continue;
    }

    // On the foot ring's sharp flank one step along the normal can leave the
    // vertex still proud, so re-project a few times.
    for (let pass = 0; pass < wallPasses; pass += 1) {
      const hit = project(
        source.positions[vertex],
        source.positions[vertex + 1],
        source.positions[vertex + 2],
        guess.index / coarseSamples,
      );
      const delta = wallDisp - hit.lift;

      // The lip and rim crossing are tuned separately; leave them alone.
      if (delta >= -1e-6 || hit.s > wallMaxS) {
        break;
      }

      source.positions[vertex] += hit.nx * delta;
      source.positions[vertex + 1] += hit.ny * delta;
      source.positions[vertex + 2] += hit.nz * delta;
      source.offsets[vertex] += hit.nx * delta;
      source.offsets[vertex + 1] += hit.ny * delta;
      source.offsets[vertex + 2] += hit.nz * delta;
    }
  }
}

// Grid layout of the shared cap builder (seams.ts buildGrid): 1024 columns,
// rows at s = j / faceRows, row 0 on the pole.
const capColumns = 1024;
const defaultFaceRows = 224;
// Base band whose cap is re-aimed. The ideal-arc normal is exact at the pole
// and from s ~0.185 up the wall; between them it is off by up to ~50 deg.
const capBandMax = 0.2;
const capBandFade = 0.03;
// Half-window (in s) of the true-normal average. The foot ring's flank ends
// in a crease at s ~0.18 where the true normal swings ~40 deg in one row.
const capAimTaps = 2;
const capAimStep = 0.003;
// The cap's edge is sunk baseSink (0.0014) under the skin so the clay cut
// hides it. On the foot ring's two creases (s ~0.11 and ~0.18) the shards'
// flat facets stand up to 0.0023 proud of the curved skin, cut through that
// sunken edge, and the gold outline follows the facet edges: the jagged,
// straight-sided lobes. Lift the edge there, tapering to nothing at the crest
// so the bead keeps its height.
const capEdgeLift = 0.0025;
const capLiftMin = 0.085;
const capLiftMax = 0.205;
const capLiftFade = 0.015;

const smooth01 = (value: number): number => {
  const t = Math.min(1, Math.max(0, value));

  return t * t * (3 - 2 * t);
};

type Vec3 = { x: number; y: number; z: number };

// The bowl's gold cap at the base. seams.ts offsets each cap vertex from the
// true (wobbled, foot-ringed) skin point along the IDEAL arc's normal, which
// across the foot ring is 25-50 deg off the real one, so rows slide different
// distances along the meridian and the bead kinks where it crosses the ring.
// Re-aim every base-band outer cap vertex along a smoothed true normal,
// keeping its displacement, lift its edge clear of the foot ring's clay facets,
// and rebuild the cap normals with the builder's own stencil. Bowl only.
//
// `stencilCheck` (tests only) re-aims along the ideal normal with no lift,
// which must reproduce the builder's positions and normals exactly.
export function seatBowlCap(
  source: SeamGeometrySource,
  surfaces: VesselSurfaces,
  relief: number,
  stencilCheck = false,
): void {
  const faceRows = surfaces.metrics.seamRowCount ?? defaultFaceRows;
  const rowLimit = Math.ceil(Math.max(capBandMax + capBandFade, capLiftMax + capLiftFade) * faceRows) + 2;
  const dTheta = (Math.PI * 2) / capColumns;
  const baseSink = relief * 0.28;
  const capEnd = firstWallVertex(source);
  const key = (i: number, j: number): number => j * capColumns + i;
  const vertexAt = new Map<number, number>();

  for (let index = 0; index < capEnd; index += 1) {
    if (source.faces[index] !== 0) {
      continue;
    }

    const j = Math.round(source.uvs[index * 2 + 1] * faceRows);

    if (j > rowLimit + 1) {
      continue;
    }

    vertexAt.set(key(Math.round(source.uvs[index * 2] * capColumns) % capColumns, j), index);
  }

  const aimCache = new Map<number, Vec3>();
  const aimAt = (i: number, j: number): Vec3 => {
    const k = key(i, j);
    const cached = aimCache.get(k);

    if (cached) {
      return cached;
    }

    const theta = i * dTheta;
    const s = j / faceRows;
    const ideal = surfaces.outerFast(theta, s);
    const weight = stencilCheck ? 0 : 1 - smooth01((s - capBandMax) / capBandFade);
    let x = 0;
    let y = 0;
    let z = 0;

    if (weight > 0) {
      for (let tap = -capAimTaps; tap <= capAimTaps; tap += 1) {
        const sample = surfaces.outerAt(theta, Math.min(1, Math.max(0, s + tap * capAimStep)));

        x += sample.nx;
        y += sample.ny;
        z += sample.nz;
      }

      x /= capAimTaps * 2 + 1;
      y /= capAimTaps * 2 + 1;
      z /= capAimTaps * 2 + 1;
    }

    x = ideal.nx + (x - ideal.nx) * weight;
    y = ideal.ny + (y - ideal.ny) * weight;
    z = ideal.nz + (z - ideal.nz) * weight;

    const length = Math.hypot(x, y, z) || 1;
    const aim = { x: x / length, y: y / length, z: z / length };

    aimCache.set(k, aim);

    return aim;
  };

  // New position of any grid point. Emitted vertices keep their displacement
  // (recovered along the ideal normal they were pushed out on); grid points
  // the builder never emitted lie past the edge margin, at -baseSink.
  const moved = new Map<number, Vec3>();
  const positionAt = (i: number, j: number): Vec3 => {
    const k = key(i, j);
    const cached = moved.get(k);

    if (cached) {
      return cached;
    }

    const s = j / faceRows;
    const sample = surfaces.outerFast(i * dTheta, s);
    const vertex = vertexAt.get(k);
    let disp = -baseSink;

    if (vertex !== undefined) {
      const at = vertex * 3;

      disp =
        (source.positions[at] - sample.x) * sample.nx +
        (source.positions[at + 1] - sample.y) * sample.ny +
        (source.positions[at + 2] - sample.z) * sample.nz;
    }

    if (!stencilCheck && relief > 0) {
      const band =
        smooth01((s - capLiftMin) / capLiftFade + 1) * (1 - smooth01((s - capLiftMax) / capLiftFade));
      const edge = 1 - Math.min(1, Math.max(0, (disp + baseSink) / relief));

      disp += capEdgeLift * band * edge;
    }

    const aim = aimAt(i, j);
    const point = {
      x: sample.x + aim.x * disp,
      y: sample.y + aim.y * disp,
      z: sample.z + aim.z * disp,
    };

    moved.set(k, point);

    return point;
  };

  // The builder's per-row stencil width and pole normal blend (seams.ts).
  const normalStep = new Int32Array(rowLimit + 2);
  const poleBlend = new Float32Array(rowLimit + 2);
  const halfCols = Math.floor((capColumns - 1) / 2);

  for (let j = 0; j <= rowLimit + 1; j += 1) {
    const here = surfaces.outerPoint(0, j / faceRows);
    const next = surfaces.outerPoint(0, (j + 1) / faceRows);
    const rowRadius = Math.max(1e-4, Math.hypot(here.x, here.z));
    const rowArc = Math.max(1e-4, Math.hypot(next.x - here.x, next.y - here.y, next.z - here.z));
    const angularArm = rowArc / rowRadius;

    normalStep[j] = Math.max(1, Math.min(halfCols, Math.round(angularArm / dTheta)));
    poleBlend[j] = smooth01((angularArm - 0.03) / 0.12);
  }

  const updates: { index: number; normal: Vec3; position: Vec3; skin: Vec3 }[] = [];

  for (const [k, index] of vertexAt) {
    const j = Math.floor(k / capColumns);
    const i = k - j * capColumns;

    if (j > rowLimit) {
      continue;
    }

    const aim = aimAt(i, j);
    let normal = aim;

    // Row 0 is the pole fan vertex: the builder gives it the surface normal.
    if (j > 0) {
      const step = normalStep[j];
      const right = positionAt((i + step) % capColumns, j);
      const left = positionAt((i - step + capColumns) % capColumns, j);
      const up = positionAt(i, j + 1);
      const down = positionAt(i, j - 1);
      const ax = right.x - left.x;
      const ay = right.y - left.y;
      const az = right.z - left.z;
      const bx = up.x - down.x;
      const by = up.y - down.y;
      const bz = up.z - down.z;
      let nx = ay * bz - az * by;
      let ny = az * bx - ax * bz;
      let nz = ax * by - ay * bx;
      const length = Math.hypot(nx, ny, nz) || 1;
      const flip = nx * aim.x + ny * aim.y + nz * aim.z < 0 ? -1 : 1;

      nx = (nx / length) * flip;
      ny = (ny / length) * flip;
      nz = (nz / length) * flip;
      nx += (aim.x - nx) * poleBlend[j];
      ny += (aim.y - ny) * poleBlend[j];
      nz += (aim.z - nz) * poleBlend[j];

      const blended = Math.hypot(nx, ny, nz) || 1;

      normal = { x: nx / blended, y: ny / blended, z: nz / blended };
    }

    updates.push({ index, normal, position: positionAt(i, j), skin: surfaces.outerFast(i * dTheta, j / faceRows) });
  }

  // Apply after every normal is computed, so the stencil reads one state.
  for (const { index, normal, position, skin } of updates) {
    const at = index * 3;

    source.positions[at] = position.x;
    source.positions[at + 1] = position.y;
    source.positions[at + 2] = position.z;
    // capSpineDepth is 0: the reveal offset is position minus skin point.
    source.offsets[at] = position.x - skin.x;
    source.offsets[at + 1] = position.y - skin.y;
    source.offsets[at + 2] = position.z - skin.z;
    source.normals[at] = normal.x;
    source.normals[at + 1] = normal.y;
    source.normals[at + 2] = normal.z;
  }
}
