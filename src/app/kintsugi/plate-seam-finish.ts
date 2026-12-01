import type { SeamGeometrySource } from "./seams";
import type { SurfaceSample, VesselSurfaces } from "./vessel-profile";

// The shared bead crests at relief * (1 - 0.28). seams.ts sinks every sample by
// `baseSink = relief * 0.28` before the smoothstep, and the smoothstep tops out
// at 1. Plate wall corners that stand above this are fins, not the cap.
const capCrestFraction = 0.72;

type SkinHit = {
  gap: number;
  lift: number;
  nx: number;
  ny: number;
  nz: number;
};

function considerSkin(
  best: SkinHit | null,
  sample: SurfaceSample,
  x: number,
  y: number,
  z: number,
): SkinHit {
  const dx = x - sample.x;
  const dy = y - sample.y;
  const dz = z - sample.z;
  const gap = Math.hypot(dx, dy, dz);
  const lift = dx * sample.nx + dy * sample.ny + dz * sample.nz;

  if (best && gap >= best.gap) {
    return best;
  }

  return { gap, lift, nx: sample.nx, ny: sample.ny, nz: sample.nz };
}

function nearestOnSkin(
  x: number,
  y: number,
  z: number,
  sampleAt: (s: number) => SurfaceSample,
): SkinHit & { s: number } {
  let bestS = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  const steps = 16;

  for (let index = 0; index <= steps; index += 1) {
    const s = index / steps;
    const sample = sampleAt(s);
    const distance = Math.hypot(x - sample.x, y - sample.y, z - sample.z);

    if (distance < bestDistance) {
      bestDistance = distance;
      bestS = s;
    }
  }

  let span = 1 / steps;

  for (let refine = 0; refine < 6; refine += 1) {
    span *= 0.5;
    const left = Math.max(0, bestS - span);
    const right = Math.min(1, bestS + span);
    const candidates = [left, bestS, right];

    for (const candidate of candidates) {
      const sample = sampleAt(candidate);
      const distance = Math.hypot(x - sample.x, y - sample.y, z - sample.z);

      if (distance < bestDistance) {
        bestDistance = distance;
        bestS = candidate;
      }
    }
  }

  return { ...considerSkin(null, sampleAt(bestS), x, y, z), s: bestS };
}

function nearestSkin(
  surfaces: VesselSurfaces,
  x: number,
  y: number,
  z: number,
): SkinHit | null {
  if (Math.hypot(x, z) < 0.02) {
    return null;
  }

  const theta = Math.atan2(z, x);
  const skins = [
    (s: number) => surfaces.innerFast(theta, s),
    (s: number) => surfaces.outerFast(theta, s),
    (s: number) => surfaces.rimAt(theta, s),
  ];
  let best: SkinHit | null = null;

  for (const sampleAt of skins) {
    const hit = nearestOnSkin(x, y, z, sampleAt);

    best = considerSkin(best, sampleAt(hit.s), x, y, z);
  }

  if (!best || best.gap > 0.04) {
    return null;
  }

  return best;
}

function skinHit(surfaces: VesselSurfaces, source: SeamGeometrySource, index: number): SkinHit | null {
  const vertex = index * 3;

  return nearestSkin(
    surfaces,
    source.positions[vertex],
    source.positions[vertex + 1],
    source.positions[vertex + 2],
  );
}

// The crack wall's outer row is built to sit just under the cap (the same
// wallDisp the shared builder uses). Across the plate foot, T × (inner − outer)
// swings through the fillet, so that row lands ~0.016 inside the clay on one
// side of the bead and the same distance outside it on the other. The cap is
// already on the skin; these vertices are the holes and the spikes. Slide each
// one along the outer-skin normal until it is back at wallDisp, and keep the
// sideways offset so the bead does not collapse to the centerline.
function seatFootOuterWall(
  source: SeamGeometrySource,
  surfaces: VesselSurfaces,
  relief: number,
): Uint8Array {
  const moved = new Uint8Array(source.totalVertexCount);
  const goldFill = 1.1;
  const wallFill = 0.85;
  const wallT = (goldFill - wallFill) / goldFill;
  const shaped = wallT * wallT * (3 - 2 * wallT);
  const baseSink = Math.max(0, relief) * 0.28;
  const wallDisp = Math.min(Math.max(0, relief) - baseSink, Math.max(-baseSink, relief * shaped - baseSink));
  const footS0 = 0.38;
  const footS1 = 0.56;

  for (let index = 0; index < source.totalVertexCount; index += 1) {
    const along = source.uvs[index * 2 + 1];

    if (source.faces[index] !== 0 || along > 1e-4) {
      continue;
    }

    const vertex = index * 3;
    const x = source.positions[vertex];
    const y = source.positions[vertex + 1];
    const z = source.positions[vertex + 2];

    if (!nearFootRing(x, y, z)) {
      continue;
    }

    const theta = Math.atan2(z, x);
    const hit = nearestOnSkin(x, y, z, (s) => surfaces.outerFast(theta, s));

    if (hit.s < footS0 || hit.s > footS1 || hit.gap > 0.03 || Math.abs(hit.lift - wallDisp) < 0.0015) {
      continue;
    }

    const delta = wallDisp - hit.lift;

    source.positions[vertex] += hit.nx * delta;
    source.positions[vertex + 1] += hit.ny * delta;
    source.positions[vertex + 2] += hit.nz * delta;
    source.offsets[vertex] += hit.nx * delta;
    source.offsets[vertex + 1] += hit.ny * delta;
    source.offsets[vertex + 2] += hit.nz * delta;
    moved[index] = 1;
  }

  return moved;
}

// Most negative lift of the crack wall's outer row across the foot, including
// the midpoint of each outer edge. Negative means the gold tunnels through the
// ridge instead of riding on it.
export function plateFootOuterTunnel(source: SeamGeometrySource, surfaces: VesselSurfaces): number {
  let worst = 0;

  const consider = (x: number, y: number, z: number): void => {
    if (!nearFootRing(x, y, z)) {
      return;
    }

    const theta = Math.atan2(z, x);
    const hit = nearestOnSkin(x, y, z, (s) => surfaces.outerFast(theta, s));

    if (hit.s < 0.38 || hit.s > 0.56 || hit.gap > 0.03) {
      return;
    }

    worst = Math.min(worst, hit.lift);
  };

  const outer = (index: number): boolean => source.faces[index] === 0 && source.uvs[index * 2 + 1] <= 1e-4;

  for (let index = 0; index < source.totalVertexCount; index += 1) {
    if (!outer(index)) {
      continue;
    }

    consider(source.positions[index * 3], source.positions[index * 3 + 1], source.positions[index * 3 + 2]);
  }

  for (let item = 0; item < source.index.length; item += 3) {
    const ids = [source.index[item], source.index[item + 1], source.index[item + 2]];

    for (let edge = 0; edge < 3; edge += 1) {
      const a = ids[edge];
      const b = ids[(edge + 1) % 3];

      if (!outer(a) || !outer(b)) {
        continue;
      }

      consider(
        (source.positions[a * 3] + source.positions[b * 3]) * 0.5,
        (source.positions[a * 3 + 1] + source.positions[b * 3 + 1]) * 0.5,
        (source.positions[a * 3 + 2] + source.positions[b * 3 + 2]) * 0.5,
      );
    }
  }

  return worst;
}


// Highest lift of a vertex sitting directly outside the plate skin, above the
// round cap. Zero means the visible gold is the cap.
export function plateSeamFinLift(
  source: SeamGeometrySource,
  surfaces: VesselSurfaces,
  relief: number,
): number {
  const crest = Math.max(0, relief) * capCrestFraction;
  const limit = crest + 0.0008;
  let maxLift = 0;

  for (let index = 0; index < source.totalVertexCount; index += 1) {
    const vertex = index * 3;
    const offset = Math.hypot(
      source.offsets[vertex],
      source.offsets[vertex + 1],
      source.offsets[vertex + 2],
    );

    // The cap's own displacement never exceeds the crest. Fins are wall
    // corners, and their offset includes the sideways reach, so it is longer.
    if (offset <= crest) {
      continue;
    }

    const hit = skinHit(surfaces, source, index);

    if (!hit || hit.lift <= limit || hit.gap > hit.lift + 0.003) {
      continue;
    }

    maxLift = Math.max(maxLift, hit.lift);
  }

  return maxLift;
}

// Pull wall corners that stab out of the skin back under the cap and mark
// them in `moved`. The shared builder offsets those corners along
// T × (inner - outer). Where that chord slants off the surface normal (the
// plate well, the vase shoulder) the corner stands up through the bead as a
// ridge. The cap mesh is left where the builder put it.
export function buryCapFins(
  source: SeamGeometrySource,
  surfaces: VesselSurfaces,
  relief: number,
  moved: Uint8Array,
): void {
  const crest = Math.max(0, relief) * capCrestFraction;
  const limit = crest + 0.0008;
  const bury = crest * 0.45;

  for (let index = 0; index < source.totalVertexCount; index += 1) {
    const vertex = index * 3;
    const offset = Math.hypot(
      source.offsets[vertex],
      source.offsets[vertex + 1],
      source.offsets[vertex + 2],
    );

    if (offset <= crest) {
      continue;
    }

    const hit = skinHit(surfaces, source, index);

    if (!hit || hit.lift <= limit || hit.gap > hit.lift + 0.003) {
      continue;
    }

    const delta = hit.lift - bury;

    source.positions[vertex] -= hit.nx * delta;
    source.positions[vertex + 1] -= hit.ny * delta;
    source.positions[vertex + 2] -= hit.nz * delta;
    source.offsets[vertex] -= hit.nx * delta;
    source.offsets[vertex + 1] -= hit.ny * delta;
    source.offsets[vertex + 2] -= hit.nz * delta;
    source.normals[vertex] = hit.nx;
    source.normals[vertex + 1] = hit.ny;
    source.normals[vertex + 2] = hit.nz;
    moved[index] = 1;
  }
}

// Pull plate wall corners that stab out of the skin back under the cap.
// The shared builder offsets those corners along T × (inner - outer). On the
// bowl that chord follows the surface normal, so the corner stays in the
// crack. On the plate the chord slants and the same corner stands up through
// the flat well as a ridge, and as a peak where seams meet. The cap mesh is
// left where the builder put it.
export function finishPlateSeam(
  source: SeamGeometrySource,
  surfaces: VesselSurfaces,
  relief: number,
): void {
  // The crack wall steps ~0.025 across a corner only ~0.006 wide, so one edge
  // chords through the ridge. Split, seat the outer row back on the skin, then
  // split again: seating a folded vertex moves it by up to the fillet depth
  // and the edge it leaves behind has to be split onto the fillet too.
  // Chord-fairing that row pulls it further into the clay.
  subdivideFootWall(source);
  const firstSeat = seatFootOuterWall(source, surfaces, relief);

  subdivideFootWall(source);
  const seated = seatFootOuterWall(source, surfaces, relief);

  for (let index = 0; index < firstSeat.length; index += 1) {
    if (firstSeat[index]) {
      seated[index] = 1;
    }
  }
  buryCapFins(source, surfaces, relief, seated);

  // The cap already follows the foot. Smooth its shading across the fillet
  // without moving it; moving it toward the chord is what opens the holes.
  const guide = Float32Array.from(source.normals);

  shadeFootNormals(source, seated, guide);
  smoothFairNormals(
    source,
    footFairTargets(source).filter((target) => target.axis === 1),
    guide,
  );
}

// The foot ring is a tight convex corner. The crack wall is sampled along the
// seam, so one segment jumps the corner and its outer corners stand off the
// skin as spikes; the quads beside them stretch open into holes. Fair those
// vertices onto the chord of their along-seam neighbours. The top of the
// plate, and every other vessel, keep the shared bead.
const footSigma = 0.012;
const footReach = 0.02;
const footFrameCount = 240;

type FootFrame = {
  nx: number;
  ny: number;
  r: number;
  rawR: number;
  rawY: number;
  y: number;
};

function buildFootFrames(surfaces: VesselSurfaces): FootFrame[] {
  const raw: Array<{ r: number; y: number }> = [];

  for (let index = 0; index <= footFrameCount; index += 1) {
    const point = surfaces.outerPoint(0, index / footFrameCount);

    raw.push({ r: point.x, y: point.y });
  }

  const blurred: Array<{ r: number; y: number }> = raw.map((_sample, index) => {
    const sigmaIndex = footSigma * footFrameCount;
    const window = Math.ceil(sigmaIndex * 4);
    let r = 0;
    let y = 0;
    let weight = 0;

    for (
      let other = Math.max(0, index - window);
      other <= Math.min(footFrameCount, index + window);
      other += 1
    ) {
      const ds = (other - index) / footFrameCount;
      const sampleWeight = Math.exp(-(ds * ds) / (2 * footSigma * footSigma));

      r += raw[other].r * sampleWeight;
      y += raw[other].y * sampleWeight;
      weight += sampleWeight;
    }

    return { r: r / weight, y: y / weight };
  });

  return blurred.map((sample, index) => {
    const before = blurred[Math.max(0, index - 1)];
    const after = blurred[Math.min(footFrameCount, index + 1)];
    const tr = after.r - before.r;
    const ty = after.y - before.y;
    const length = Math.hypot(tr, ty) || 1;

    return {
      nx: ty / length,
      ny: -tr / length,
      r: sample.r,
      rawR: raw[index].r,
      rawY: raw[index].y,
      y: sample.y,
    };
  });
}

function nearestFootFrame(
  frames: readonly FootFrame[],
  x: number,
  y: number,
  z: number,
): { frame: number; gap: number; s: number } | null {
  const radius = Math.hypot(x, z);

  if (radius < 0.02) {
    return null;
  }

  let best = 0;
  let bestGap = Number.POSITIVE_INFINITY;

  for (let index = 0; index <= footFrameCount; index += 1) {
    const frame = frames[index];
    const gap = Math.hypot(radius - frame.rawR, y - frame.rawY);

    if (gap < bestGap) {
      bestGap = gap;
      best = index;
    }
  }

  if (bestGap > footReach) {
    return null;
  }

  return { frame: best, gap: bestGap, s: best / footFrameCount };
}

function shadeFootNormals(source: SeamGeometrySource, moved: Uint8Array, guide: Float32Array): void {
  const count = source.totalVertexCount;
  const faceX = new Float32Array(count);
  const faceY = new Float32Array(count);
  const faceZ = new Float32Array(count);
  const faceCount = new Uint16Array(count);

  for (let index = 0; index < source.index.length; index += 3) {
    const a = source.index[index];
    const b = source.index[index + 1];
    const c = source.index[index + 2];

    if (!moved[a] && !moved[b] && !moved[c]) {
      continue;
    }

    const ax = source.positions[a * 3];
    const ay = source.positions[a * 3 + 1];
    const az = source.positions[a * 3 + 2];
    const bx = source.positions[b * 3] - ax;
    const by = source.positions[b * 3 + 1] - ay;
    const bz = source.positions[b * 3 + 2] - az;
    const cx = source.positions[c * 3] - ax;
    const cy = source.positions[c * 3 + 1] - ay;
    const cz = source.positions[c * 3 + 2] - az;
    const nx = by * cz - bz * cy;
    const ny = bz * cx - bx * cz;
    const nz = bx * cy - by * cx;

    for (const vertex of [a, b, c]) {
      if (!moved[vertex]) {
        continue;
      }

      faceX[vertex] += nx;
      faceY[vertex] += ny;
      faceZ[vertex] += nz;
      faceCount[vertex] += 1;
    }
  }

  for (let index = 0; index < count; index += 1) {
    if (!moved[index] || faceCount[index] === 0) {
      continue;
    }

    let nx = faceX[index];
    let ny = faceY[index];
    let nz = faceZ[index];
    const length = Math.hypot(nx, ny, nz);

    if (length < 1e-12) {
      continue;
    }

    nx /= length;
    ny /= length;
    nz /= length;

    const vertex = index * 3;

    if (nx * guide[vertex] + ny * guide[vertex + 1] + nz * guide[vertex + 2] < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }

    source.normals[vertex] = nx;
    source.normals[vertex + 1] = ny;
    source.normals[vertex + 2] = nz;
  }
}

// Max turn, in radians, of the outer bead's crest normal as it crosses the
// foot ring. A kinked bead is near the profile's own half-radian corner.
export function plateFootBeadTurn(source: SeamGeometrySource, surfaces: VesselSurfaces): number {
  const frames = buildFootFrames(surfaces);
  const bins = 10;
  const start = 0.435;
  const end = 0.495;
  const radialX = new Float64Array(bins);
  const radialY = new Float64Array(bins);
  const counts = new Uint32Array(bins);

  for (let index = 0; index < source.totalVertexCount; index += 1) {
    if (source.faces[index] !== 0) {
      continue;
    }

    const vertex = index * 3;
    const x = source.positions[vertex];
    const y = source.positions[vertex + 1];
    const z = source.positions[vertex + 2];
    const hit = nearestFootFrame(frames, x, y, z);

    if (!hit || hit.s < start || hit.s > end || hit.gap > 0.012) {
      continue;
    }

    const theta = Math.atan2(z, x);
    const circumferential = -source.normals[vertex] * Math.sin(theta) + source.normals[vertex + 2] * Math.cos(theta);

    if (Math.abs(circumferential) > 0.5) {
      continue;
    }

    const bin = Math.min(bins - 1, Math.floor(((hit.s - start) / (end - start)) * bins));

    radialX[bin] += source.normals[vertex] * Math.cos(theta) + source.normals[vertex + 2] * Math.sin(theta);
    radialY[bin] += source.normals[vertex + 1];
    counts[bin] += 1;
  }

  let previousX = 0;
  let previousY = 0;
  let previousReady = false;
  let maxTurn = 0;

  for (let bin = 0; bin < bins; bin += 1) {
    if (counts[bin] < 3) {
      previousReady = false;
      continue;
    }

    const length = Math.hypot(radialX[bin], radialY[bin]) || 1;
    const nx = radialX[bin] / length;
    const ny = radialY[bin] / length;

    if (previousReady) {
      const dot = Math.min(1, Math.max(-1, previousX * nx + previousY * ny));

      maxTurn = Math.max(maxTurn, Math.acos(dot));
    }

    previousX = nx;
    previousY = ny;
    previousReady = true;
  }

  return maxTurn;
}

const footSplitLength = 0.006;
const footSplitPasses = 3;

function subdivideFootWall(source: SeamGeometrySource): void {
  for (let pass = 0; pass < footSplitPasses; pass += 1) {
    const count = source.totalVertexCount;
    const mids = new Map<string, number>();
    let nextCount = count;
    const positions = Array.from(source.positions);
    const normals = Array.from(source.normals);
    const offsets = Array.from(source.offsets);
    const reveals = Array.from(source.reveals);
    const coverages = Array.from(source.coverages);
    const faces = Array.from(source.faces);
    const uvs = Array.from(source.uvs);

    const midpoint = (a: number, b: number): number => {
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      const existing = mids.get(key);

      if (existing !== undefined) {
        return existing;
      }

      const index = nextCount;

      nextCount += 1;
      mids.set(key, index);

      for (let channel = 0; channel < 3; channel += 1) {
        positions.push((source.positions[a * 3 + channel] + source.positions[b * 3 + channel]) * 0.5);
        normals.push((source.normals[a * 3 + channel] + source.normals[b * 3 + channel]) * 0.5);
        offsets.push((source.offsets[a * 3 + channel] + source.offsets[b * 3 + channel]) * 0.5);
      }

      const normalLength = Math.hypot(
        normals[index * 3],
        normals[index * 3 + 1],
        normals[index * 3 + 2],
      ) || 1;

      normals[index * 3] /= normalLength;
      normals[index * 3 + 1] /= normalLength;
      normals[index * 3 + 2] /= normalLength;
      reveals.push((source.reveals[a] + source.reveals[b]) * 0.5);
      coverages.push((source.coverages[a] + source.coverages[b]) * 0.5);
      faces.push((source.faces[a] + source.faces[b]) * 0.5);
      uvs.push((source.uvs[a * 2] + source.uvs[b * 2]) * 0.5, (source.uvs[a * 2 + 1] + source.uvs[b * 2 + 1]) * 0.5);

      return index;
    };

    const crossesFoot = (a: number, b: number): boolean => {
      const ax = source.positions[a * 3];
      const ay = source.positions[a * 3 + 1];
      const az = source.positions[a * 3 + 2];
      const bx = source.positions[b * 3];
      const by = source.positions[b * 3 + 1];
      const bz = source.positions[b * 3 + 2];

      if (Math.hypot(ax - bx, ay - by, az - bz) < footSplitLength) {
        return false;
      }

      return (
        nearFootRing(ax, ay, az) ||
        nearFootRing(bx, by, bz) ||
        nearFootRing((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5)
      );
    };

    const indices: number[] = [];
    let splits = 0;

    const push = (a: number, b: number, c: number): void => {
      indices.push(a, b, c);
    };

    for (let item = 0; item < source.index.length; item += 3) {
      const a = source.index[item];
      const b = source.index[item + 1];
      const c = source.index[item + 2];
      const ab = crossesFoot(a, b);
      const bc = crossesFoot(b, c);
      const ca = crossesFoot(c, a);

      if (!ab && !bc && !ca) {
        push(a, b, c);
        continue;
      }

      splits += 1;
      const mAB = ab ? midpoint(a, b) : -1;
      const mBC = bc ? midpoint(b, c) : -1;
      const mCA = ca ? midpoint(c, a) : -1;
      const mask = (ab ? 1 : 0) + (bc ? 2 : 0) + (ca ? 4 : 0);

      if (mask === 1) {
        push(a, mAB, c);
        push(mAB, b, c);
      } else if (mask === 2) {
        push(a, b, mBC);
        push(a, mBC, c);
      } else if (mask === 4) {
        push(a, b, mCA);
        push(mCA, b, c);
      } else if (mask === 3) {
        push(a, mAB, c);
        push(mAB, mBC, c);
        push(mAB, b, mBC);
      } else if (mask === 5) {
        push(a, mAB, mCA);
        push(mAB, b, c);
        push(mAB, c, mCA);
      } else if (mask === 6) {
        push(a, b, mBC);
        push(a, mBC, mCA);
        push(mCA, mBC, c);
      } else {
        push(a, mAB, mCA);
        push(mAB, b, mBC);
        push(mCA, mBC, c);
        push(mAB, mBC, mCA);
      }
    }

    if (splits === 0) {
      return;
    }

    source.positions = new Float32Array(positions);
    source.normals = new Float32Array(normals);
    source.offsets = new Float32Array(offsets);
    source.reveals = new Float32Array(reveals);
    source.coverages = new Float32Array(coverages);
    source.faces = new Float32Array(faces);
    source.uvs = new Float32Array(uvs);
    source.index = new Uint32Array(indices);
    source.totalVertexCount = nextCount;
  }
}

const footFairS0 = 0.428;
const footFairS1 = 0.5;
const footFairPasses = 6;
const footFairBlend = 0.75;
const footFairSpike = 0.0032;

type FairTarget = {
  ahead: number;
  axis: 0 | 1;
  behind: number;
  index: number;
};

function linkNeighbors(index: Uint32Array, count: number): number[][] {
  const lists: number[][] = Array.from({ length: count }, () => []);

  const link = (a: number, b: number): void => {
    const list = lists[a];

    for (let item = 0; item < list.length; item += 1) {
      if (list[item] === b) {
        return;
      }
    }

    list.push(b);
  };

  for (let item = 0; item < index.length; item += 3) {
    const a = index[item];
    const b = index[item + 1];
    const c = index[item + 2];

    link(a, b);
    link(a, c);
    link(b, a);
    link(b, c);
    link(c, a);
    link(c, b);
  }

  return lists;
}

function nearFootRing(x: number, y: number, z: number): boolean {
  const radius = Math.hypot(x, z);

  return radius > 0.44 && radius < 0.56 && y > -0.012 && y < 0.045;
}

// Cap columns fair along meridian v. Crack-wall rows fair along the run, which
// is u. The outer wall row shares the cap's face tag, so the foot position is
// what keeps the pole out of the wall pass.
function fairAxis(source: SeamGeometrySource, index: number): 0 | 1 | null {
  const vertex = index * 3;
  const along = source.uvs[index * 2 + 1];
  const face = source.faces[index];

  if (face === 0 && along >= footFairS0 && along <= footFairS1) {
    return 1;
  }

  if (!nearFootRing(source.positions[vertex], source.positions[vertex + 1], source.positions[vertex + 2])) {
    return null;
  }

  const wallOuter = face === 0 && along <= 1e-4;
  const wallMiddle = face > 0.2 && face < 0.8;
  const wallInner = face > 0.99 && along > 0.99;

  return wallOuter || wallMiddle || wallInner ? 0 : null;
}

function alongPair(
  source: SeamGeometrySource,
  neighbors: readonly number[],
  index: number,
  axis: 0 | 1,
): [number, number] | null {
  let ahead = -1;
  let behind = -1;
  let aheadDelta = 0;
  let behindDelta = 0;
  const origin = source.uvs[index * 2 + axis];

  for (const neighbor of neighbors) {
    const delta = source.uvs[neighbor * 2 + axis] - origin;

    if (delta > aheadDelta) {
      aheadDelta = delta;
      ahead = neighbor;
    }

    if (delta < behindDelta) {
      behindDelta = delta;
      behind = neighbor;
    }
  }

  if (ahead < 0 || behind < 0 || aheadDelta < 1e-5 || behindDelta > -1e-5) {
    return null;
  }

  const span = Math.hypot(
    source.positions[ahead * 3] - source.positions[behind * 3],
    source.positions[ahead * 3 + 1] - source.positions[behind * 3 + 1],
    source.positions[ahead * 3 + 2] - source.positions[behind * 3 + 2],
  );

  // A real foot segment is a few millimeters. Longer than that, the pair is
  // not a neighbour on the ridge and pulling toward it would open a new gap.
  if (span > 0.045 || span < 1e-5) {
    return null;
  }

  return [ahead, behind];
}

function footFairTargets(source: SeamGeometrySource): FairTarget[] {
  const neighbors = linkNeighbors(source.index, source.totalVertexCount);
  const targets: FairTarget[] = [];

  for (let index = 0; index < source.totalVertexCount; index += 1) {
    const axis = fairAxis(source, index);

    if (axis === null) {
      continue;
    }

    const pair = alongPair(source, neighbors[index], index, axis);

    if (!pair) {
      continue;
    }

    targets.push({ ahead: pair[0], axis, behind: pair[1], index });
  }

  return targets;
}

// How far a foot-band vertex sits off the chord of its along-seam neighbours.
// A spike on the ridge is a large deviation; a faired bead sits close to it.
export function plateFootChordDeviation(source: SeamGeometrySource): number {
  let maxDeviation = 0;

  for (const target of footFairTargets(source)) {
    const ahead = target.ahead * 3;
    const behind = target.behind * 3;
    const vertex = target.index * 3;
    const deviation = Math.hypot(
      source.positions[vertex] - (source.positions[ahead] + source.positions[behind]) * 0.5,
      source.positions[vertex + 1] - (source.positions[ahead + 1] + source.positions[behind + 1]) * 0.5,
      source.positions[vertex + 2] - (source.positions[ahead + 2] + source.positions[behind + 2]) * 0.5,
    );

    maxDeviation = Math.max(maxDeviation, deviation);
  }

  return maxDeviation;
}

function smoothFairNormals(source: SeamGeometrySource, targets: readonly FairTarget[], guide: Float32Array): void {
  const next = new Float32Array(source.normals);

  for (let pass = 0; pass < 8; pass += 1) {
    for (const target of targets) {
      const vertex = target.index * 3;
      const ahead = target.ahead * 3;
      const behind = target.behind * 3;
      let nx = source.normals[vertex] + source.normals[ahead] + source.normals[behind];
      let ny = source.normals[vertex + 1] + source.normals[ahead + 1] + source.normals[behind + 1];
      let nz = source.normals[vertex + 2] + source.normals[ahead + 2] + source.normals[behind + 2];
      const length = Math.hypot(nx, ny, nz);

      if (length < 1e-8) {
        continue;
      }

      nx /= length;
      ny /= length;
      nz /= length;

      if (nx * guide[vertex] + ny * guide[vertex + 1] + nz * guide[vertex + 2] < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }

      next[vertex] = nx;
      next[vertex + 1] = ny;
      next[vertex + 2] = nz;
    }

    for (const target of targets) {
      const vertex = target.index * 3;

      source.normals[vertex] = next[vertex];
      source.normals[vertex + 1] = next[vertex + 1];
      source.normals[vertex + 2] = next[vertex + 2];
    }
  }
}

export function roundPlateFootSeam(
  source: SeamGeometrySource,
  surfaces: VesselSurfaces,
  maxLift: number,
): Uint8Array {
  const targets = footFairTargets(source);
  const moved = new Uint8Array(source.totalVertexCount);

  if (targets.length === 0) {
    return moved;
  }

  const original = Float32Array.from(source.positions);
  const guide = Float32Array.from(source.normals);

  for (let pass = 0; pass < footFairPasses; pass += 1) {
    const next = Float32Array.from(source.positions);

    for (const target of targets) {
      const vertex = target.index * 3;
      const ahead = target.ahead * 3;
      const behind = target.behind * 3;
      const midX = (source.positions[ahead] + source.positions[behind]) * 0.5;
      const midY = (source.positions[ahead + 1] + source.positions[behind + 1]) * 0.5;
      const midZ = (source.positions[ahead + 2] + source.positions[behind + 2]) * 0.5;
      const deltaX = midX - source.positions[vertex];
      const deltaY = midY - source.positions[vertex + 1];
      const deltaZ = midZ - source.positions[vertex + 2];
      const deviation = Math.hypot(deltaX, deltaY, deltaZ);
      let x = source.positions[vertex];
      let y = source.positions[vertex + 1];
      let z = source.positions[vertex + 2];

      // Only the vertices standing off the seam slide toward the chord. The
      // rest of the bead, including its width variation, stays put.
      if (deviation >= footFairSpike) {
        x += deltaX * footFairBlend;
        y += deltaY * footFairBlend;
        z += deltaZ * footFairBlend;
      }

      // A whole run can stand off the skin together, so the chord fair never
      // sees it. Seat that run back to the cap height, and don't let the chord
      // fair lift a sunk corner past it again.
      const hit = nearestSkin(surfaces, x, y, z);

      if (hit && hit.lift > maxLift && hit.gap <= hit.lift + 0.003) {
        const drop = hit.lift - maxLift;

        x -= hit.nx * drop;
        y -= hit.ny * drop;
        z -= hit.nz * drop;
      }

      if (
        Math.hypot(x - source.positions[vertex], y - source.positions[vertex + 1], z - source.positions[vertex + 2]) <
        1e-8
      ) {
        continue;
      }

      next[vertex] = x;
      next[vertex + 1] = y;
      next[vertex + 2] = z;
      moved[target.index] = 1;
    }

    source.positions.set(next);
  }

  for (let index = 0; index < source.totalVertexCount; index += 1) {
    if (!moved[index]) {
      continue;
    }

    const vertex = index * 3;

    source.offsets[vertex] += source.positions[vertex] - original[vertex];
    source.offsets[vertex + 1] += source.positions[vertex + 1] - original[vertex + 1];
    source.offsets[vertex + 2] += source.positions[vertex + 2] - original[vertex + 2];
  }

  shadeFootNormals(source, moved, guide);
  smoothFairNormals(source, targets, guide);

  return moved;
}
