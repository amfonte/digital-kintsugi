import { buryCapFins } from "./plate-seam-finish";
import type { SeamGeometrySource } from "./seams";
import type { VesselSurfaces } from "./vessel-profile";

// The vase is a lathe: one meridian profile, revolved. Nearest-point queries
// against that 2D profile are exact and far cheaper than searching the skin.
const profileSamples = 2048;

// Outer meridian length of the bowl, whose cap uv.y (= s) the gold normal map
// repeat was tuned on. Measured from createVesselSurfaces("bowl").
const bowlMeridianLength = 1.3672;

// The builder emits both cap grids first and appends the crack walls after
// them. A wall vertex has coverage 0.03 and faces == uv.y (its depth w). Coverage
// alone is not enough: cap coverage is the clamped field, so the deepest gold
// (junction pools) also sits at 0.03, and seating those sank the junction
// centres into the clay as holes after a few strikes. Walk back from the end
// while both hold; the first vertex of that tail is the first wall vertex.
export function firstWallVertex(source: SeamGeometrySource): number {
  let start = source.totalVertexCount;

  while (
    start > 0 &&
    Math.abs(source.coverages[start - 1] - 0.03) <= 1e-4 &&
    source.faces[start - 1] === source.uvs[(start - 1) * 2 + 1]
  ) {
    start -= 1;
  }

  return start;
}

// The crack wall is meant to stay in the clay: its top row sits at `wallDisp`
// just under the cap and every deeper row is further down. The shared builder
// pushes the rows sideways along T x (outer -> inner chord). On the vase that
// chord slants off the outer normal everywhere and badly through the shoulder,
// so one side of every bead lands up to 0.0045 proud of the clay beside the
// cap: a flat strip of wall gold riding up the neck side of the seam, and loose
// flakes where deeper rows break through near junctions. Slide any wall vertex
// above wallDisp back along the outer normal to it and keep the sideways
// offset, the move finishPlateSeam makes on the plate foot.
function seatWall(
  source: SeamGeometrySource,
  surfaces: VesselSurfaces,
  relief: number,
  wallStart: number,
  claySag?: Float32Array,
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
  const radius = new Float64Array(profileSamples + 1);
  const height = new Float64Array(profileSamples + 1);
  const normalR = new Float64Array(profileSamples + 1);
  const normalY = new Float64Array(profileSamples + 1);

  for (let index = 0; index <= profileSamples; index += 1) {
    const sample = surfaces.outerFast(0, index / profileSamples);

    radius[index] = sample.x;
    height[index] = sample.y;
    normalR[index] = sample.nx;
    normalY[index] = sample.ny;
  }

  for (let index = wallStart; index < source.totalVertexCount; index += 1) {
    const vertex = index * 3;
    const x = source.positions[vertex];
    const y = source.positions[vertex + 1];
    const z = source.positions[vertex + 2];
    const r = Math.hypot(x, z);

    if (r < 1e-6) {
      continue;
    }

    let best = Number.POSITIVE_INFINITY;
    let nearest = 0;

    for (let sample = 0; sample <= profileSamples; sample += 1) {
      const distance = (radius[sample] - r) ** 2 + (height[sample] - y) ** 2;

      if (distance < best) {
        best = distance;
        nearest = sample;
      }
    }

    if (best > 0.03 * 0.03) {
      continue;
    }

    const lift = (r - radius[nearest]) * normalR[nearest] + (y - height[nearest]) * normalY[nearest];
    // Seat under the clay as built, not the ideal profile: where the shard
    // mesh chords a tight bend (the foot ring) it sits millimetres inside it.
    const delta = wallDisp + (claySag ? claySag[nearest] : 0) - lift;

    if (delta >= 0) {
      continue;
    }

    const nx = (normalR[nearest] * x) / r;
    const ny = normalY[nearest];
    const nz = (normalR[nearest] * z) / r;

    source.positions[vertex] += nx * delta;
    source.positions[vertex + 1] += ny * delta;
    source.positions[vertex + 2] += nz * delta;
    source.offsets[vertex] += nx * delta;
    source.offsets[vertex + 1] += ny * delta;
    source.offsets[vertex + 2] += nz * delta;
  }
}

// The cap's uv.y is the meridian coord s. The gold normal map repeat was tuned
// on the bowl, whose s spans 1.37 world. The vase's spans 3.8, and s is not
// arc length: the shoulder runs ~7.2 world per unit s. The hammer pattern was
// stretched up to ~5x along the meridian into stripes across every bead that
// climbs it. Re-measure uv.y as arc length in bowl units so the hammer has the
// bowl's texel density everywhere. Past s = 1 (the lip half) keep the slope.
function remapCapUv(
  source: SeamGeometrySource,
  surfaces: VesselSurfaces,
  wallStart: number,
): void {
  const arc = new Float64Array(profileSamples + 1);
  let previous = surfaces.outerPoint(0, 0);

  for (let index = 1; index <= profileSamples; index += 1) {
    const point = surfaces.outerPoint(0, index / profileSamples);

    arc[index] =
      arc[index - 1] +
      Math.hypot(point.x - previous.x, point.y - previous.y, point.z - previous.z);
    previous = point;
  }

  const lipRate = (arc[profileSamples] - arc[profileSamples - 1]) * profileSamples;

  for (let index = 0; index < wallStart; index += 1) {
    const slot = index * 2 + 1;
    const coord = source.uvs[slot];
    let length: number;

    if (coord >= 1) {
      length = arc[profileSamples] + (coord - 1) * lipRate;
    } else {
      const position = Math.max(0, coord) * profileSamples;
      const low = Math.floor(position);
      const high = Math.min(profileSamples, low + 1);

      length = arc[low] + (arc[high] - arc[low]) * (position - low);
    }

    source.uvs[slot] = length / bowlMeridianLength;
  }
}

// fracture.ts retreats each shard edge from the crack by the gap (~0.02) in the
// face's tangent plane. On a smooth wall that stays on the skin, but the vase
// foot turns ~90 degrees inside 0.01 of profile, so an edge retreated near it
// overshoots the corner and stands up to 0.013 outside the vase: cream clay
// flakes past the base silhouette wherever a crack crosses the foot, more of
// them with every strike. Clay never belongs outside the outer profile, so put
// any shard vertex that is back onto the nearest profile point. It is a pure
// function of position, so a skin edge and the wall edge it shares move
// together and the shards stay watertight. fracture.ts stays frozen.
const shardCell = 0.02;
const sagReach = 6;

export function seatVaseShards(
  shards: readonly { bisquePositions: number[]; glazePositions: number[] }[],
  surfaces: VesselSurfaces,
): Float32Array {
  const radius = new Float64Array(profileSamples + 1);
  const height = new Float64Array(profileSamples + 1);
  const normalR = new Float64Array(profileSamples + 1);
  const normalY = new Float64Array(profileSamples + 1);
  const buckets = new Map<string, number[]>();

  for (let index = 0; index <= profileSamples; index += 1) {
    const sample = surfaces.outerFast(0, index / profileSamples);
    const key = `${Math.floor(sample.x / shardCell)}|${Math.floor(sample.y / shardCell)}`;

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

  const nearestSample = (r: number, y: number): number => {
    const cellR = Math.floor(r / shardCell);
    const cellY = Math.floor(y / shardCell);
    let best = Number.POSITIVE_INFINITY;
    let nearest = -1;

    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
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

    return nearest;
  };

  const seat = (positions: number[]): void => {
    for (let vertex = 0; vertex < positions.length; vertex += 3) {
      const x = positions[vertex];
      const y = positions[vertex + 1];
      const z = positions[vertex + 2];
      const r = Math.hypot(x, z);
      const nearest = nearestSample(r, y);

      if (nearest < 0) {
        continue;
      }

      const lift = (r - radius[nearest]) * normalR[nearest] + (y - height[nearest]) * normalY[nearest];

      if (lift <= 0) {
        continue;
      }

      const scale = r > 1e-9 ? radius[nearest] / r : 0;

      positions[vertex] = x * scale;
      positions[vertex + 1] = height[nearest];
      positions[vertex + 2] = z * scale;
    }
  };

  // How far the seated clay skin sits inside the profile, per profile sample.
  // Only faces lying along the skin count (the shard crack walls slant through
  // the wall and would read as sag). Sampled at each face's centroid and edge
  // midpoints, where a chord sags most, then widened by a few samples so a
  // wall vertex between two measured faces still gets the deeper figure.
  const sag = new Float32Array(profileSamples + 1);
  const probe = (x: number, y: number, z: number, fnx: number, fny: number, fnz: number): void => {
    const r = Math.hypot(x, z);
    const nearest = nearestSample(r, y);

    if (nearest < 0 || r < 1e-6) {
      return;
    }

    const along = Math.abs(((fnx * x + fnz * z) / r) * normalR[nearest] + fny * normalY[nearest]);

    if (along < 0.97) {
      return;
    }

    const lift = (r - radius[nearest]) * normalR[nearest] + (y - height[nearest]) * normalY[nearest];

    if (lift < 0 && lift > -0.012 && lift < sag[nearest]) {
      sag[nearest] = lift;
    }
  };
  const measure = (p: number[]): void => {
    for (let t = 0; t + 8 < p.length; t += 9) {
      const ux = p[t + 3] - p[t];
      const uy = p[t + 4] - p[t + 1];
      const uz = p[t + 5] - p[t + 2];
      const vx = p[t + 6] - p[t];
      const vy = p[t + 7] - p[t + 1];
      const vz = p[t + 8] - p[t + 2];
      let fnx = uy * vz - uz * vy;
      let fny = uz * vx - ux * vz;
      let fnz = ux * vy - uy * vx;
      const length = Math.hypot(fnx, fny, fnz);

      if (length < 1e-12) {
        continue;
      }

      fnx /= length;
      fny /= length;
      fnz /= length;
      probe((p[t] + p[t + 3] + p[t + 6]) / 3, (p[t + 1] + p[t + 4] + p[t + 7]) / 3, (p[t + 2] + p[t + 5] + p[t + 8]) / 3, fnx, fny, fnz);
      probe((p[t] + p[t + 3]) / 2, (p[t + 1] + p[t + 4]) / 2, (p[t + 2] + p[t + 5]) / 2, fnx, fny, fnz);
      probe((p[t + 3] + p[t + 6]) / 2, (p[t + 4] + p[t + 7]) / 2, (p[t + 5] + p[t + 8]) / 2, fnx, fny, fnz);
      probe((p[t] + p[t + 6]) / 2, (p[t + 1] + p[t + 7]) / 2, (p[t + 2] + p[t + 8]) / 2, fnx, fny, fnz);
    }
  };

  for (const shard of shards) {
    seat(shard.glazePositions);
    seat(shard.bisquePositions);
    measure(shard.glazePositions);
    measure(shard.bisquePositions);
  }

  const widened = new Float32Array(profileSamples + 1);

  for (let index = 0; index <= profileSamples; index += 1) {
    let deepest = 0;

    for (let near = Math.max(0, index - sagReach); near <= Math.min(profileSamples, index + sagReach); near += 1) {
      deepest = Math.min(deepest, sag[near]);
    }

    widened[index] = deepest;
  }

  return widened;
}

// Plate follow-up to finishPlateSeam. The plate is an exact revolution too, and
// its foot pass only seats the outermost wall row inside the foot band: deeper
// rows there, and wall rows elsewhere on the underside, still stood up to
// ~0.0046 proud of the clay beside the cap. This is the vase's whole-wall seat,
// run last so it only moves what the plate pass left above wallDisp. It seats
// to the ideal profile, not the as-built clay: plate shards chord ~0.004 inside
// at the foot and ~0.01 at the lip, and sinking the wall that far tunnels the
// foot's outer row away from the cap (plateFootOuterTunnel) and drags the lip.
export function seatPlateWall(
  source: SeamGeometrySource,
  surfaces: VesselSurfaces,
  relief: number,
): void {
  seatWall(source, surfaces, relief, firstWallVertex(source));
}

// On the vase shoulder the wall thickens and turns into the neck, so the
// outer-to-inner chord the crack wall is offset along slants well off the
// outer normal. Three things made the shoulder run read as a ridged strip
// instead of the bowl's bead: wall corners 0.015-0.03 proud of a cap that
// crests at ~0.004 (buried the way the plate well does), wall rows riding
// beside the cap (seated above), and the hammer normal map stretched along the
// meridian (remapped above). The cap's shape is untouched.
export function finishVaseSeam(
  source: SeamGeometrySource,
  surfaces: VesselSurfaces,
  relief: number,
  claySag?: Float32Array,
): void {
  const wallStart = firstWallVertex(source);

  // Bury fins first: its coarse skin search can land on the wrong side of the
  // tight foot ring and park a wall vertex at bury depth, above the clay there.
  // seatWall measures against the exact profile, so it gets the last word.
  buryCapFins(source, surfaces, relief, new Uint8Array(source.totalVertexCount));
  seatWall(source, surfaces, relief, wallStart, claySag);
  remapCapUv(source, surfaces, wallStart);
}
